/**
 * [INPUT]: The server secret store, the managed endpoint runtime, the relay requests and the tunnel activation of the link service, the remote control states of bottega/remoteControl.ts, and the timers of bottega/connectPlanTimers.ts.
 * [OUTPUT]: makeConnectPlan, what the link service does about the account's plan: the read of the plan with the computer's own credential, the pause a refusal by the plan asks for, the request that brings the tunnel of a paused computer back, "try now" for a client, for the manual switch and for the state sync, and what the server's start wires (ConnectPlanStartup).
 * [POS]: Bottega Connect plans on the computer. A computer pauses remote control by itself when the account's plan ends, and gets it back by itself after a payment. The window, the agents and the command line on the computer are never touched, and neither is a pairing that does not go through the account. cloud/CloudLink.ts calls in here.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RelayEnvironmentPlanResponse } from "@t3tools/contracts";
import {
  type RelayManagedEndpointOrigin,
  RelayManagedEndpointRecoveryResponse,
  type RelayManagedEndpointRuntimeConfig,
} from "@t3tools/contracts/relay";
import * as Cause from "effect/Cause";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { type HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  encodeEndpointRuntimeConfigJson,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import type { CloudManagedEndpointRuntime } from "../cloud/ManagedEndpointRuntime.ts";
import {
  filterRelayResponse,
  isRelayUnavailable,
  relayRequestError,
  type RelayRequestError,
} from "../cloud/relayResponse.ts";
import type { PlanRefusal } from "./connectPlanRefusal.ts";
import { makeConnectPlanTimers, type PlanRecoveryGate } from "./connectPlanTimers.ts";
import {
  CLOUD_REMOTE_CONTROL_PAUSED,
  makePauseRemoteControl,
  readRemoteControlState,
} from "./remoteControl.ts";

const PLAN_READ_TIMEOUT = "10 seconds";
// The relay makes a new tunnel before it answers.
const RECOVERY_TIMEOUT = "2 minutes";
// How long a client's request and the state sync wait for the relay's answer about a paused
// computer. A refusal arrives at once; a new tunnel takes longer and goes on by itself.
const TRY_NOW_ANSWER_WAIT = "10 seconds";

/**
 * A paused computer has no tunnel to name. Its request goes through the recovery that the
 * connector uses, which takes the tunnel a request is about.
 */
const NO_TUNNEL: RelayManagedEndpointRuntimeConfig = {
  providerKind: "cloudflare_tunnel",
  connectorToken: "paused",
};

const bytesToString = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const stringToBytes = (value: string) => new TextEncoder().encode(value);

type Secrets = ServerSecretStore.ServerSecretStore["Service"];

/**
 * The recovery of cloud/managedTunnelStartup.ts: one request at a time, under its lock. The
 * server logs a recovery that failed, so nothing fails here.
 */
type TunnelRecovery = (config: RelayManagedEndpointRuntimeConfig) => Effect.Effect<unknown>;

/** What the server's start wires, once its tunnel recovery exists. */
export interface ConnectPlanStartup {
  /** For the tunnel recovery: what a wait for a plan changes in its cool-down. */
  readonly recoveryGate: PlanRecoveryGate;
  /**
   * Takes the tunnel recovery, through which a paused computer asks for its tunnel. Then a
   * paused computer asks now, and any other linked computer reads its plan. Ends when the
   * relay answered.
   */
  readonly start: (recover: TunnelRecovery) => Effect.Effect<void>;
}

export const makeConnectPlan = <
  EnvironmentId extends string,
  RevocationError,
  OffError,
  CheckError,
  OriginError,
  ProofError,
  RevokedError,
  ActivateError,
>(deps: {
  readonly secrets: Secrets;
  readonly endpointRuntime: Pick<
    CloudManagedEndpointRuntime["Service"],
    "applyConfig" | "withLinkStateLock" | "tunnelUnregistered"
  >;
  /** The timers and the requests they start end with the link service. */
  readonly scope: Scope.Scope;
  readonly environmentId: Effect.Effect<EnvironmentId>;
  readonly httpClient: HttpClient.HttpClient;
  readonly revokeConnectAccess: Effect.Effect<unknown, RevocationError>;
  /** The local half of a "remote control off" answer for the link with this credential. */
  readonly confirmRemoteControlOff: (credential: string) => Effect.Effect<boolean, OffError>;
  /** The state check of the relay's notice: a "remote control off" answer turns the computer off. */
  readonly checkState: Effect.Effect<unknown, CheckError>;
  readonly parseLocalOrigin: (
    localOrigin: string,
  ) => Effect.Effect<RelayManagedEndpointOrigin, OriginError>;
  /** The link service's signed tunnel recovery request, and what follows the relay's answer. */
  readonly recoveryProof: (input: {
    readonly action: "recover";
    readonly environmentId: EnvironmentId;
    readonly cloudUserId: string;
    readonly relayUrl: string;
    readonly origin: RelayManagedEndpointOrigin;
  }) => Effect.Effect<string, ProofError>;
  readonly request: <A>(input: {
    readonly url: string;
    readonly token: string;
    readonly payload: unknown;
    readonly schema: Schema.Decoder<A>;
    readonly timeout?: Duration.Input;
  }) => Effect.Effect<A, RelayRequestError>;
  readonly markLinkRevoked: (
    credential: string,
    cause: RelayRequestError,
  ) => Effect.Effect<unknown, RevokedError>;
  /** Starts the connector for a stored tunnel; `null` when another tunnel was stored meanwhile. */
  readonly activate: (
    input: {
      readonly config: RelayManagedEndpointRuntimeConfig;
      readonly configJson: string;
      readonly origin: RelayManagedEndpointOrigin;
    },
    retryRuntimeFailures: boolean,
  ) => Effect.Effect<unknown, ActivateError>;
  /** Agent activity that was not published while the computer was paused is published again. */
  readonly requestAwarenessCatchUp: () => Effect.Effect<void>;
}) => {
  const { secrets } = deps;
  let recovery: TunnelRecovery | undefined;

  const readSecret = (name: string) =>
    secrets
      .get(name)
      .pipe(Effect.map((bytes) => (Option.isSome(bytes) ? bytesToString(bytes.value) : null)));

  /** The link the computer asks the relay with, or `null`: no link, or one the relay rejected. */
  const readLink = Effect.gen(function* () {
    const [relayUrl, cloudUserId, credential, revoked] = yield* Effect.all([
      readSecret(RELAY_URL_SECRET),
      readSecret(CLOUD_LINKED_USER_ID),
      readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
      readSecret(CLOUD_LINK_REVOKED),
    ]);
    return relayUrl === null || cloudUserId === null || credential === null || revoked !== null
      ? null
      : { relayUrl, cloudUserId, credential };
  });

  // A state that cannot be read changes nothing: the computer is not paused for it.
  const state = readRemoteControlState(secrets).pipe(Effect.orElseSucceed(() => "off" as const));

  const logFailure = (message: string) => (cause: Cause.Cause<unknown>) =>
    Cause.hasInterrupts(cause)
      ? Effect.interrupt
      : Effect.logWarning(message, {
          errors: Cause.prettyErrors(cause).map((error) => error.message),
        });

  const pause = makePauseRemoteControl({
    endpointRuntime: deps.endpointRuntime,
    secrets,
    revokeConnectAccess: deps.revokeConnectAccess,
  });

  const readPlan = Effect.gen(function* () {
    const link = yield* readLink;
    if (link === null) return null;
    const environmentId = yield* deps.environmentId;
    const answer = yield* HttpClientRequest.get(
      `${link.relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/plan`,
    ).pipe(
      HttpClientRequest.bearerToken(link.credential),
      deps.httpClient.execute,
      Effect.flatMap(filterRelayResponse),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayEnvironmentPlanResponse)),
      Effect.timeout(PLAN_READ_TIMEOUT),
    );
    return { answer, credential: link.credential };
  }).pipe(Effect.mapError(relayRequestError));

  const timers = makeConnectPlanTimers({
    scope: deps.scope,
    state,
    readPlan,
    isUnavailable: isRelayUnavailable,
    pause: (credential) =>
      pause(credential).pipe(
        Effect.catchCause((cause) =>
          logFailure("Failed to pause remote control after the account's plan ended")(cause).pipe(
            // The mark is written first, so a pause that failed half-way still counts.
            Effect.andThen(Effect.map(state, (current) => current === "paused")),
          ),
        ),
      ),
    confirmOff: deps.checkState.pipe(
      Effect.catchCause(logFailure("Failed to check the remote control state the plan named")),
      Effect.asVoid,
    ),
    recover: Effect.suspend(() => recovery?.(NO_TUNNEL) ?? Effect.void).pipe(Effect.asVoid),
  });

  /**
   * The account's plan refused the tunnel of the link with this credential: the computer
   * pauses and asks again at the relay's time. Returns whether it is paused now.
   */
  const refusedByPlan = (credential: string, refusal: PlanRefusal) =>
    pause(credential).pipe(
      Effect.tap((paused) => (paused ? timers.waiting(refusal.retryAt) : Effect.void)),
      // A client that goes away must not leave a pause without its timer.
      Effect.uninterruptible,
    );

  /**
   * The request of a paused computer for its tunnel, which the tunnel recovery runs under
   * its lock. A new tunnel turns remote control on, a refusal by the plan waits for the
   * relay's time, and "remote control off" turns it off. An answer for a computer that is
   * no longer paused, or that holds another link, changes nothing.
   */
  const recoverPaused = Effect.fn("connectPlan.recoverPaused")(function* (
    localOrigin: string,
    options?: { readonly retryRuntimeFailures?: boolean },
  ) {
    const link = yield* readLink;
    if (link === null || (yield* readRemoteControlState(secrets)) !== "paused") return false;
    const origin = yield* deps.parseLocalOrigin(localOrigin);
    const environmentId = yield* deps.environmentId;
    const proof = yield* deps.recoveryProof({
      action: "recover",
      environmentId,
      cloudUserId: link.cloudUserId,
      relayUrl: link.relayUrl,
      origin,
    });
    const answer = yield* deps
      .request({
        url: `${link.relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/tunnel`,
        token: link.credential,
        payload: { cloudUserId: link.cloudUserId, origin, proof },
        schema: RelayManagedEndpointRecoveryResponse,
        timeout: RECOVERY_TIMEOUT,
      })
      .pipe(Effect.result);
    if (Result.isFailure(answer)) {
      const error = answer.failure;
      if (error.rejection === "remote_control_off") {
        yield* deps.confirmRemoteControlOff(link.credential);
        return false;
      }
      if (error.planRefusal !== undefined) {
        yield* refusedByPlan(link.credential, error.planRefusal);
        return false;
      }
      if (error.rejection === "unauthorized") yield* deps.markLinkRevoked(link.credential, error);
      return yield* error;
    }
    const config = answer.success.endpointRuntime;
    if (config.providerKind !== "cloudflare_tunnel") {
      yield* Effect.logWarning("Bottega Connect returned a tunnel this computer cannot run");
      return false;
    }
    const configJson = yield* encodeEndpointRuntimeConfigJson(config);
    const stored = yield* deps.endpointRuntime.withLinkStateLock(
      Effect.gen(function* () {
        const credential = yield* readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET);
        if (
          credential !== link.credential ||
          (yield* readRemoteControlState(secrets)) !== "paused"
        ) {
          return false;
        }
        yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, stringToBytes(configJson));
        yield* secrets.remove(CLOUD_ENDPOINT_CONFIRMED_ORIGIN);
        // Last: a server that stops in between is still paused and asks again.
        yield* secrets.remove(CLOUD_REMOTE_CONTROL_PAUSED);
        return true;
      }),
    );
    if (!stored) return false;
    yield* Effect.logInfo(
      "Remote control is on again for this computer: the plan of its Bottega account allows it.",
    );
    const status = yield* deps.activate(
      { config, configJson, origin },
      options?.retryRuntimeFailures === true,
    );
    yield* deps.requestAwarenessCatchUp();
    return status !== null;
  });

  /** A paused computer asks for its tunnel now, and this waits a moment for the answer. */
  const resumeWithin = (wait: Duration.Input) =>
    timers.tryNow.pipe(Effect.flatMap(Effect.timeoutOption(wait)), Effect.asVoid);

  return {
    state,
    refusedByPlan,
    recoverPaused,
    /** Every relay answer that names the time to read the plan again replaces the timer. */
    noteAnswer: (answer: unknown) =>
      typeof answer === "object" &&
      answer !== null &&
      "planNextCheckAt" in answer &&
      (answer.planNextCheckAt === null || typeof answer.planNextCheckAt === "string")
        ? timers.nextCheckAt(answer.planNextCheckAt)
        : Effect.void,
    /** The relay's check-state notice: one read of the plan, within the rate limit. */
    checkOnNotice: timers.check("notice"),
    /**
     * What a client asks for when its window opens, when it saw the plan change, and after
     * it asked for a purchase link: a paused computer asks for its tunnel now, and any other
     * reads its plan.
     */
    checkNow: timers.checkNow.pipe(
      Effect.flatMap(Effect.timeoutOption(TRY_NOW_ANSWER_WAIT)),
      Effect.asVoid,
    ),
    /** For the state sync: the relay's answer decides whether a paused computer is on or off. */
    resumeForSync: resumeWithin(TRY_NOW_ANSWER_WAIT),
    /** For the manual switch: waits for the relay's answer, and for the new tunnel. */
    resumeForTurnOn: resumeWithin(RECOVERY_TIMEOUT),
    startup: {
      recoveryGate: timers.recoveryGate,
      start: Effect.fn("connectPlan.start")(function* (recover) {
        recovery = recover;
        // A connection that the connector lost can mean that the relay took the tunnel.
        yield* (deps.endpointRuntime.tunnelUnregistered ?? Stream.empty).pipe(
          Stream.runForEach(() => timers.check("connector")),
          Effect.forkIn(deps.scope),
        );
        if ((yield* state) === "paused") yield* Effect.flatten(timers.tryNow);
        else yield* timers.check("start");
      }),
    } satisfies ConnectPlanStartup,
  };
};
