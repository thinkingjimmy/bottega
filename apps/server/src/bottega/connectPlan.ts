/**
 * [INPUT]: The server secret store, the managed endpoint runtime, the relay requests and the tunnel activation of the link service, the remote control states and the link generation of bottega/remoteControl.ts, the CLI's stored link wish, and the timers of bottega/connectPlanTimers.ts.
 * [OUTPUT]: makeConnectPlan, what the link service does about the account's plan: the read of the plan with the computer's own credential, what each refusal of the relay changes on the computer (off, paused, or only waiting), the request that brings the tunnel of a paused computer back, "try now" for a client and for the manual switch, the state sync of a paused computer, the turn-off of a paused computer on the user's word, the last check before the ordinary recovery installs a tunnel, and what the server's start wires (ConnectPlanStartup).
 * [POS]: Bottega Connect plans on the computer. A computer pauses remote control by itself when the account's plan ends, and gets it back by itself after a payment. The user's choice wins over the plan. The window, the agents and the command line on the computer are never touched, and neither is a pairing that does not go through the account. cloud/CloudLink.ts calls in here.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RelayEnvironmentPlanResponse } from "@t3tools/contracts/bottega";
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
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { readCliDesiredCloudLink, readCliDesiredLinkMode } from "../cloud/CliState.ts";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  decodeRuntimeConfig,
  encodeEndpointRuntimeConfigJson,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import type { CloudManagedEndpointRuntime } from "../cloud/ManagedEndpointRuntime.ts";
import {
  filterRelayResponse,
  isRelayUnavailable,
  relayRequestError,
  RelayRequestError,
} from "../cloud/relayResponse.ts";
import type { PlanRefusal } from "./connectPlanRefusal.ts";
import { makeConnectPlanTimers, type PlanRecoveryGate } from "./connectPlanTimers.ts";
import {
  type LinkGeneration,
  makeConfirmRemoteControlOff,
  makePauseRemoteControl,
  readRemoteControlState,
} from "./remoteControl.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControlMark.ts";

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
  /** For the tunnel recovery: what a pause changes in its cool-down. */
  readonly recoveryGate: PlanRecoveryGate;
  /**
   * Takes the tunnel recovery, through which a paused computer asks for its tunnel. Then a
   * paused computer asks now, and any other linked computer reads its plan. Ends when the
   * relay answered.
   */
  readonly start: (recover: TunnelRecovery) => Effect.Effect<void>;
}

const namesPlanTime = (answer: unknown) =>
  typeof answer === "object" &&
  answer !== null &&
  "planNextCheckAt" in answer &&
  typeof answer.planNextCheckAt === "string";

/** A refusal of the relay that changes this computer's remote control. */
const isRemoteControlRefusal = (error: RelayRequestError) =>
  error.rejection === "remote_control_off" || error.planRefusal !== undefined;

export const makeConnectPlan = <
  EnvironmentId extends string,
  RevocationError,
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
  readonly generation: LinkGeneration;
  readonly environmentId: Effect.Effect<EnvironmentId>;
  readonly httpClient: HttpClient.HttpClient;
  readonly revokeConnectAccess: Effect.Effect<unknown, RevocationError>;
  /**
   * The state check of the relay's notice, which registers the tunnel: a "remote control
   * off" answer turns the computer off. It reads no plan, so a plan read can run it.
   */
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
    readonly dnsMissing: boolean;
  }) => Effect.Effect<string, ProofError>;
  readonly request: <A>(input: {
    readonly url: string;
    readonly token: string;
    readonly payload: unknown;
    readonly schema: Schema.Decoder<A>;
    readonly timeout?: Duration.Input;
  }) => Effect.Effect<A, RelayRequestError>;
  /** Marks the link the relay rejected, when it is still the link of this generation. */
  readonly markLinkRevoked: (
    credential: string,
    cause: RelayRequestError,
    generation: string | null,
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
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, secrets);
  const withLinkStateLock = deps.endpointRuntime.withLinkStateLock;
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

  // A state or a link that cannot be read changes nothing: nothing is paused for it.
  const state = readRemoteControlState(secrets).pipe(Effect.orElseSucceed(() => "off" as const));
  const generation = deps.generation.read.pipe(Effect.orElseSucceed(() => null));
  const isCurrent = (asked: string) => Effect.map(generation, (current) => current === asked);

  const logFailure = (message: string) => (cause: Cause.Cause<unknown>) =>
    Cause.hasInterrupts(cause)
      ? Effect.interrupt
      : Effect.logWarning(message, {
          errors: Cause.prettyErrors(cause).map((error) => error.message),
        });

  const pausing = makePauseRemoteControl({
    endpointRuntime: deps.endpointRuntime,
    secrets,
    revokeConnectAccess: deps.revokeConnectAccess,
    generation: deps.generation,
  });
  const turningOff = makeConfirmRemoteControlOff({
    endpointRuntime: deps.endpointRuntime,
    secrets,
    revokeConnectAccess: deps.revokeConnectAccess,
    generation: deps.generation,
  });

  // Not a relay that cannot be asked: nothing is asked again for it.
  const noLink = Effect.fail(
    new RelayRequestError({
      rejection: "rejected",
      description: "This computer holds no link that Bottega Connect accepts.",
    }),
  );

  const readPlan = Effect.gen(function* () {
    const link = yield* readLink;
    if (link === null) return yield* noLink;
    const environmentId = yield* deps.environmentId;
    const response = yield* HttpClientRequest.get(
      `${link.relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/plan`,
    ).pipe(HttpClientRequest.bearerToken(link.credential), deps.httpClient.execute);
    // A relay without the endpoint has no plans.
    if (response.status === 404) return "unsupported" as const;
    return yield* filterRelayResponse(response).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(RelayEnvironmentPlanResponse)),
    );
  }).pipe(Effect.timeout(PLAN_READ_TIMEOUT), Effect.mapError(relayRequestError));

  /** The user's wish for a link without a tunnel, which a `connect link --publish-only` stores. */
  const wishesNoTunnel = Effect.gen(function* () {
    return (
      (yield* readCliDesiredCloudLink.pipe(withSecrets)) &&
      (yield* readCliDesiredLinkMode.pipe(withSecrets)) === "publish_only"
    );
  });

  /** The request for the tunnel that a timer or "try now" starts, by the computer's state. */
  const recover = Effect.fn("connectPlan.recover")(function* () {
    if (recovery === undefined) return;
    const current = yield* state;
    if (current === "paused") return yield* recovery(NO_TUNNEL);
    // A computer that keeps its tunnel while its plan is full asks as its connector does.
    const stored = yield* readSecret(CLOUD_ENDPOINT_RUNTIME_CONFIG).pipe(
      Effect.orElseSucceed(() => null),
    );
    const config = stored === null ? null : Option.getOrNull(decodeRuntimeConfig(stored));
    if (current !== "on" || config === null) return;
    // The user's choice wins over the plan: a wish for no tunnel asks for none.
    if (yield* wishesNoTunnel.pipe(Effect.orElseSucceed(() => true))) return;
    yield* recovery(config);
  });

  const timers = makeConnectPlanTimers({
    scope: deps.scope,
    generation,
    state,
    readPlan,
    isUnavailable: isRelayUnavailable,
    pause: (asked) =>
      pausing.pause(asked).pipe(
        Effect.map((paused) => (paused?.paused === true ? paused.generation : null)),
        Effect.catchCause((cause) =>
          logFailure("Failed to pause remote control after the account's plan ended")(cause).pipe(
            // The mark is written first, so a pause that failed half-way still counts.
            Effect.andThen(state),
            Effect.flatMap((current) => (current === "paused" ? generation : Effect.succeed(null))),
          ),
        ),
      ),
    turnOff: (asked) =>
      turningOff
        .confirm(asked)
        .pipe(
          Effect.catchCause(
            logFailure("Failed to turn off a paused computer the relay holds as off"),
          ),
          Effect.asVoid,
        ),
    confirmOff: deps.checkState.pipe(
      Effect.catchCause(logFailure("Failed to check the remote control state the plan named")),
      Effect.asVoid,
    ),
    recover: () => Effect.asVoid(recover()),
  });

  const waitWhenPaused = Effect.fn("connectPlan.waitWhenPaused")(function* (
    retryAt: string | undefined,
  ) {
    const now = yield* generation;
    if (now !== null && (yield* state) === "paused") yield* timers.waiting(now, retryAt);
  });

  /**
   * What a refusal by the account's plan changes, for the link generation that was asked
   * for. An ended plan pauses the computer. A plan without a place only waits: a computer
   * with a tunnel keeps it, with its sessions and a switch that can still confirm, and a
   * computer without one has nothing to stop. Both ask again at the relay's time.
   */
  const refusedByPlan = (pause: typeof pausing.pause | typeof pausing.locked) =>
    Effect.fn("connectPlan.refusedByPlan")(function* (asked: string, refusal: PlanRefusal) {
      const waits = yield* pause(asked, { keepTunnel: refusal.reason === "plan_full" }).pipe(
        // The mark is written first, so a pause whose cleanup failed still counts and still
        // asks again. The next start or registration finishes the cleanup.
        Effect.onError(() => waitWhenPaused(refusal.retryAt)),
      );
      if (waits === null) return null;
      yield* timers.waiting(waits.generation, refusal.retryAt);
      return waits;
      // A client that goes away must not leave a pause without its timer.
    }, Effect.uninterruptible);
  const refusedByPlanUnlocked = refusedByPlan(pausing.pause);
  const refusedByPlanLocked = refusedByPlan(pausing.locked);

  /**
   * What a refusal of the relay changes: "closed" when the computer holds no tunnel config
   * afterwards (off or paused), "kept" when it keeps its tunnel and waits, and "superseded"
   * when the answer was for another link.
   */
  const refused = Effect.fn("connectPlan.refused")(function* (
    asked: string | null,
    error: RelayRequestError,
  ) {
    if (asked === null) return "superseded" as const;
    if (error.planRefusal === undefined) {
      return (yield* turningOff.confirm(asked)) ? ("closed" as const) : ("superseded" as const);
    }
    const waits = yield* refusedByPlanUnlocked(asked, error.planRefusal);
    return waits === null ? ("superseded" as const) : waits.paused ? ("closed" as const) : "kept";
  });

  /**
   * One request of a paused computer for its tunnel, up to the stored tunnel config. `null`
   * when no tunnel was installed: the plan refused, the relay holds the computer as off, the
   * relay could not be asked, or the answer was for a link generation that has moved, as
   * after a turn-off.
   */
  const askForTunnel = Effect.fn("connectPlan.askForTunnel")(function* (
    asked: string,
    link: { readonly relayUrl: string; readonly cloudUserId: string; readonly credential: string },
    localOrigin: string,
  ) {
    // The user's choice wins over the plan: a wish for no tunnel ends the wait.
    if (yield* wishesNoTunnel) {
      yield* turningOff.confirm(asked);
      return null;
    }
    const origin = yield* deps.parseLocalOrigin(localOrigin);
    const environmentId = yield* deps.environmentId;
    const proof = yield* deps.recoveryProof({
      action: "recover",
      environmentId,
      cloudUserId: link.cloudUserId,
      relayUrl: link.relayUrl,
      origin,
      dnsMissing: false,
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
      if (error.planRefusal !== undefined) {
        // A refusal by the plan keeps a paused computer paused, whatever its reason.
        yield* timers.waiting(asked, error.planRefusal.retryAt);
        return null;
      }
      if (error.rejection === "remote_control_off") {
        yield* turningOff.confirm(asked);
        return null;
      }
      if (isRelayUnavailable(error)) return yield* error;
      if (error.rejection === "unauthorized") {
        yield* deps.markLinkRevoked(link.credential, error, asked);
      }
      // Not worth a minute's retry: the computer asks again at the time for a wait without one.
      yield* Effect.logWarning("Bottega Connect refused the tunnel of a paused computer", {
        rejection: error.rejection,
      });
      return null;
    }
    const config = answer.success.endpointRuntime;
    if (config.providerKind !== "cloudflare_tunnel") {
      yield* Effect.logWarning("Bottega Connect returned a tunnel this computer cannot run");
      return null;
    }
    const configJson = yield* encodeEndpointRuntimeConfigJson(config);
    const installed = yield* withLinkStateLock(
      Effect.gen(function* () {
        if (!(yield* isCurrent(asked)) || (yield* state) !== "paused") return false;
        if (yield* wishesNoTunnel) {
          yield* turningOff.locked(asked);
          return false;
        }
        yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, stringToBytes(configJson));
        yield* secrets.remove(CLOUD_ENDPOINT_CONFIRMED_ORIGIN);
        // Last: a server that stops in between is still paused and asks again.
        yield* secrets.remove(CLOUD_REMOTE_CONTROL_PAUSED);
        yield* deps.generation.move;
        return true;
      }),
    );
    return installed ? { config, configJson, origin } : null;
  });

  /**
   * The request of a paused computer for its tunnel, which the tunnel recovery runs under
   * its lock. The request itself never fails, so the recovery holds its lock for one
   * request and does not retry inside it: a refusal by the plan says when to ask again,
   * and anything that kept the relay from answering is asked again after a minute.
   */
  const recoverPaused = Effect.fn("connectPlan.recoverPaused")(function* (
    localOrigin: string,
    options?: { readonly retryRuntimeFailures?: boolean },
  ) {
    const asked = yield* generation;
    const link = yield* readLink;
    if (asked === null || link === null || (yield* state) !== "paused") return false;
    const tunnel = yield* askForTunnel(asked, link, localOrigin).pipe(
      Effect.catchCause((cause) =>
        logFailure("Could not ask for the tunnel of a paused computer")(cause).pipe(
          Effect.andThen(timers.unavailable(asked)),
          Effect.as(null),
        ),
      ),
    );
    if (tunnel === null) return false;
    yield* Effect.logInfo(
      "Remote control is on again for this computer: the plan of its Bottega account allows it.",
    );
    // The link is new to the timers: they read its plan once, beside the tunnel's start.
    yield* timers.check("link").pipe(Effect.forkIn(deps.scope));
    const status = yield* deps.activate(tunnel, options?.retryRuntimeFailures === true);
    yield* deps.requestAwarenessCatchUp();
    return status !== null;
  });

  /** A paused computer asks for its tunnel now, and this waits a moment for the answer. */
  const resumeWithin = (wait: Duration.Input) =>
    timers.tryNow.pipe(Effect.flatMap(Effect.timeoutOption(wait)), Effect.asVoid);

  let started = false;

  return {
    state,
    /** The link generation a request to the relay is made for; its answer is bound to it. */
    generation,
    isRemoteControlRefusal,
    /**
     * For the recovery registration: a computer that is off or paused afterwards reads as
     * not linked for recovery, and one that keeps its tunnel and waits fails as before.
     */
    registrationRefused: (asked: string | null, error: RelayRequestError) =>
      refused(asked, error).pipe(
        Effect.flatMap((outcome) =>
          outcome === "kept"
            ? Effect.fail(error)
            : Effect.succeed(
                outcome === "closed" ? ("remote_control_off" as const) : ("superseded" as const),
              ),
        ),
      ),
    /** For the tunnel recovery: the recovery ends instead of retrying. */
    recoveryRefused: (asked: string | null, error: RelayRequestError) =>
      Effect.as(refused(asked, error), false as const),
    /**
     * For the start-up link, which holds the link-state lock. Returns whether the computer
     * waits for its plan without a tunnel now, so that no link is made.
     */
    linkRefused: (asked: string, refusal: PlanRefusal) =>
      Effect.map(refusedByPlanLocked(asked, refusal), (waits) => waits?.paused === true),
    recoverPaused,
    /**
     * For the ordinary tunnel recovery, inside the link-state lock, right before it installs
     * the tunnel the relay made: only for the link generation the request was made for, and
     * not against a wish for a link without a tunnel.
     */
    mayInstallTunnel: Effect.fn("connectPlan.mayInstallTunnel")(
      function* (asked: string | null) {
        return asked !== null && (yield* isCurrent(asked)) && !(yield* wishesNoTunnel);
      },
      Effect.orElseSucceed(() => false),
    ),
    /**
     * Around a registration, a link or a recovery: an answer that names a time to read the
     * plan says that a plan matters now, also to a computer that knew of no billing.
     */
    notingPlanTime: <A, E, R>(request: Effect.Effect<A, E, R>) =>
      Effect.flatMap(generation, (asked) =>
        Effect.tap(request, (answer) =>
          asked !== null && namesPlanTime(answer) ? timers.planMatters(asked) : Effect.void,
        ),
      ),
    /**
     * Finishes a pause whose mark is set, and says whether the mark is set: then no tunnel is
     * registered or started for the computer, whatever else it still stores.
     */
    holdsPause: pausing.finish,
    /**
     * A new link is not paused, and nothing that was asked for the link before it applies.
     * Once the server has started, the plan of the new link is read once: the read waits
     * for the link-state lock that the link holds.
     */
    linking: Effect.gen(function* () {
      yield* secrets.remove(CLOUD_REMOTE_CONTROL_PAUSED);
      yield* deps.generation.move;
      if (!started) return;
      yield* withLinkStateLock(Effect.void).pipe(
        Effect.andThen(timers.check("link")),
        Effect.forkIn(deps.scope),
      );
    }),
    /**
     * The relay's check-state notice: one read of the plan, within the rate limit, and none
     * from a relay that is known to have no billing.
     */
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
    /**
     * The state sync, around the state check it runs. A computer that was paused before the
     * check holds no tunnel to register, so it reads its plan: the answer says whether it is
     * off, still paused, or may have its tunnel back. A computer that the check itself
     * paused keeps the time the relay gave it.
     */
    sync: Effect.fn("connectPlan.sync")(function* <A, E, R>(stateCheck: Effect.Effect<A, E, R>) {
      const asked = yield* generation;
      const wasPaused = asked !== null && (yield* state) === "paused";
      const result = yield* stateCheck;
      if (wasPaused && (yield* isCurrent(asked))) {
        yield* timers.check("sync");
        // A plan that allows the computer started a request for its tunnel. A refusal
        // arrives at once; a new tunnel takes longer and goes on by itself.
        if ((yield* state) === "paused") {
          yield* timers.awaitAttempt.pipe(Effect.timeoutOption(TRY_NOW_ANSWER_WAIT));
        }
      }
      return result;
    }),
    /** For the manual switch: waits for the relay's answer, and for the new tunnel. */
    resumeForTurnOn: resumeWithin(RECOVERY_TIMEOUT),
    /**
     * The user withdraws the choice on this computer while it is paused: it is off, and
     * what was asked for its tunnel installs nothing. The relay is not asked.
     */
    turnOffPaused: Effect.gen(function* () {
      const asked = yield* generation;
      if (asked !== null && (yield* state) === "paused") yield* turningOff.confirm(asked);
    }),
    startup: {
      recoveryGate: timers.recoveryGate,
      start: Effect.fn("connectPlan.start")(function* (recover) {
        recovery = recover;
        started = true;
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
