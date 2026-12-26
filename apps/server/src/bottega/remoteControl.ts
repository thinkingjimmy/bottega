/**
 * [INPUT]: Server secret store state, the session store, the pairing grant store, the managed endpoint runtime, and the CLI's stored link wish.
 * [OUTPUT]: The three states of a computer's remote control (on, off, paused) and the predicates every local entrance shares, the link generation that everything asynchronous is bound to, the Connect access revocation a computer that is not on runs, the local off state and its confirmation, the pause with its locked core, the link guard a start runs, the turn-on a command asks for, the shared state check, and the exchange guard.
 * [POS]: Bottega's host-side remote control logic, kept out of inherited auth and cloud modules. bottega/connectPlan.ts decides when a computer pauses and when it comes back.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import type { EnvironmentRemoteControlState } from "@t3tools/contracts/bottega";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";

import {
  ServerAuthConnectDevicesError,
  ServerAuthInvalidCredentialError,
  ServerAuthLinkedCloudAccountReadError,
  ServerAuthPairingLinkRevocationError,
  ServerAuthPairingLinksListError,
  ServerAuthSessionRevocationError,
  ServerAuthSessionsListError,
  type ServerAuthInternalError,
} from "../auth/EnvironmentAuth.ts";
import type * as PairingGrantStore from "../auth/PairingGrantStore.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import type * as SessionStore from "../auth/SessionStore.ts";
import type { RelayManagedEndpointRuntimeConfig } from "@t3tools/contracts/relay";
import {
  type CliDesiredLinkMode,
  readCliDesiredCloudLink,
  readCliDesiredLinkMode,
  setCliDesiredCloudLink,
} from "../cloud/CliState.ts";
import type { CloudManagedEndpointRuntime } from "../cloud/ManagedEndpointRuntime.ts";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import { RelayRequestError } from "../cloud/relayResponse.ts";
import type { PlanRefusal } from "./connectPlanRefusal.ts";
import { isRemoteControlOffForAccount } from "./remoteControlAccount.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControlMark.ts";

const isRelayRequestError = Schema.is(RelayRequestError);
type TunnelLimitRefusal = RelayRequestError & { readonly tunnelLimit: number };
const isTunnelLimitRefusal = (error: unknown): error is TunnelLimitRefusal =>
  isRelayRequestError(error) && error.tunnelLimit !== undefined;

/**
 * The remote control of this computer. "on": linked, without a revoked mark, with a runtime
 * config. "paused": linked, without a revoked mark, with the paused mark; the mark decides
 * over a runtime config that a stopped server left. Everything else is "off": a link the
 * relay rejected does not come back by itself, also when it holds the paused mark.
 */
export const readRemoteControlState = (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
): Effect.Effect<EnvironmentRemoteControlState, ServerSecretStore.SecretStoreError> =>
  Effect.all(
    [
      secrets.get(CLOUD_LINKED_USER_ID),
      secrets.get(CLOUD_LINK_REVOKED),
      secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG),
      secrets.get(CLOUD_REMOTE_CONTROL_PAUSED),
    ],
    { concurrency: 4 },
  ).pipe(
    Effect.map(([linkedUserId, linkRevoked, runtimeConfig, paused]) => {
      if (Option.isNone(linkedUserId) || Option.isSome(linkRevoked)) return "off";
      if (Option.isSome(paused)) return "paused";
      return Option.isSome(runtimeConfig) ? "on" : "off";
    }),
  );

/**
 * Renewal, exchange, and minting all read this one state, so an account that turns a
 * computer off, and a plan that ends, close every entrance at once, including same-network
 * clients that never cross the relay.
 */
export const isRemoteControlOn = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  readRemoteControlState(secrets).pipe(Effect.map((state) => state === "on"));

export const isRemoteControlPaused = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  readRemoteControlState(secrets).pipe(Effect.map((state) => state === "paused"));

/**
 * The paused mark of a linked computer, whatever else is stored: a tunnel config, sessions,
 * or a revoked mark. While it is set the pause's cleanup is finished and no tunnel starts.
 */
export const holdsPausedMark = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  Effect.all([secrets.get(CLOUD_LINKED_USER_ID), secrets.get(CLOUD_REMOTE_CONTROL_PAUSED)]).pipe(
    Effect.map(([linkedUserId, paused]) => Option.isSome(linkedUserId) && Option.isSome(paused)),
  );

/**
 * Whether the user has chosen remote control for this computer: it holds a tunnel config, or
 * the account's plan paused it. The choice stays while the computer is paused, so a command
 * that withdraws the choice finds one to withdraw.
 */
export const holdsRemoteControlChoice = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  Effect.all([secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG), isRemoteControlPaused(secrets)]).pipe(
    Effect.map(([runtimeConfig, paused]) => Option.isSome(runtimeConfig) || paused),
  );

/**
 * The link the computer holds now, as everything that waits for the relay names it: the
 * credential and a count that moves on every link, turn-off, pause and resume. An unlink
 * takes the credential away. An answer or a timer of another generation changes nothing.
 */
export const makeLinkGeneration = (secrets: ServerSecretStore.ServerSecretStore["Service"]) => {
  let count = 0;
  const read = secrets
    .get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET)
    .pipe(
      Effect.map((credential) =>
        Option.isSome(credential) ? `${count}:${bytesToString(credential.value)}` : null,
      ),
    );
  return {
    read,
    isCurrent: (generation: string) => Effect.map(read, (current) => current === generation),
    /** For the code that writes the change, inside the link-state lock. */
    move: Effect.sync(() => {
      count += 1;
    }),
  };
};
export type LinkGeneration = ReturnType<typeof makeLinkGeneration>;

/**
 * A member of the account whose remote control is not on: linked, without a revoked mark,
 * and off or paused. Revocation of its Connect access is resumable: a sync or a startup that
 * reads this closes the sessions an interrupted turn-off or pause left behind.
 */
export const isRemoteControlOffMember = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  Effect.all([
    secrets.get(CLOUD_LINKED_USER_ID),
    secrets.get(CLOUD_LINK_REVOKED),
    isRemoteControlOn(secrets),
  ]).pipe(
    Effect.map(
      ([linkedUserId, linkRevoked, on]) =>
        Option.isSome(linkedUserId) && Option.isNone(linkRevoked) && !on,
    ),
  );

/**
 * Ends every remote access path a Connect device or a peer-linked computer holds, without
 * touching device trust: a device approved once must not need approval again when the account
 * turns remote control back on. Connect sessions die whether they came through the tunnel or
 * the same network, because both issue from the one Connect subject.
 */
export const revokeConnectAccess = Effect.fn("remoteControl.revokeConnectAccess")(
  function* (stores: {
    readonly sessions: SessionStore.SessionStore["Service"];
    readonly pairingLinks: PairingGrantStore.PairingGrantStore["Service"];
    readonly forgetTrust?: boolean;
  }): Effect.fn.Return<
    { readonly sessions: number; readonly pairingLinks: number },
    ServerAuthInternalError
  > {
    const activeSessions = yield* stores.sessions
      .listActive()
      .pipe(Effect.mapError((cause) => new ServerAuthSessionsListError({ cause })));
    const activeLinks = yield* stores.pairingLinks
      .listActive()
      .pipe(Effect.mapError((cause) => new ServerAuthPairingLinksListError({ cause })));
    const sessionsToRevoke = activeSessions.filter(
      (session) =>
        session.subject === CLOUD_CONNECT_SUBJECT ||
        // A peer-linked computer's session carries its peer-link identity however it is
        // attributed; an ordinary MCP client session does not and survives.
        session.client.peerLink === true ||
        // Sessions issued before the identity was persisted are known only by their attribution.
        (session.client.deviceType === "bot" && session.client.environmentId !== undefined),
    );
    const linksToRevoke = activeLinks.filter((link) => link.subject === CLOUD_CONNECT_SUBJECT);
    let sessions = 0;
    for (const session of sessionsToRevoke) {
      const revoked = yield* stores.sessions
        .revoke(session.sessionId)
        .pipe(Effect.mapError((cause) => new ServerAuthSessionRevocationError({ cause })));
      if (revoked) sessions += 1;
    }
    let pairingLinks = 0;
    for (const link of linksToRevoke) {
      const revoked = yield* stores.pairingLinks
        .revoke(link.id)
        .pipe(Effect.mapError((cause) => new ServerAuthPairingLinkRevocationError({ cause })));
      if (revoked) pairingLinks += 1;
    }
    if (stores.forgetTrust) {
      const devices = yield* stores.pairingLinks
        .listConnectDevices()
        .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
      for (const device of devices) {
        yield* stores.pairingLinks
          .revokeConnectDevice(device.proofKeyThumbprint, true)
          .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
      }
    }
    if (sessions > 0 || pairingLinks > 0) {
      yield* Effect.logInfo("Revoked Connect access after remote control turned off or paused.", {
        sessions,
        pairingLinks,
      });
    }
    return { sessions, pairingLinks };
  },
);

const bytesToString = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/**
 * What the command line reports, and what the next start acts on. The CLI's wish decides when
 * it holds one: the server starts no tunnel for a publish-only wish, even with an old tunnel
 * config. An app's link stores a tunnel config and no wish. A revoked link is off.
 */
export const remoteControlSetting = (link: {
  readonly cliDesired: boolean;
  readonly cliMode: CliDesiredLinkMode;
  readonly managedTunnel: boolean;
  readonly revoked: boolean;
}): "on" | "off" =>
  !link.revoked && (link.cliDesired ? link.cliMode === "managed" : link.managedTunnel)
    ? "on"
    : "off";

/**
 * The local state of a computer whose remote control is off: the link, the credential and the
 * account stay; the tunnel, the CLI's tunnel wish, a wait for a plan and remote access go.
 * The caller holds the link-state lock when a server runs.
 */
export const closeRemoteControlLocally = <E>(deps: {
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  /** Stops the running tunnel. A command without a server has none to stop. */
  readonly stopTunnel: Effect.Effect<unknown>;
  /** The caller decides how its errors surface. */
  readonly revokeConnectAccess: Effect.Effect<unknown, E>;
  /** A running server has one: what was asked of the relay for the link as it was ends here. */
  readonly generation?: Pick<LinkGeneration, "move">;
}) => {
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, deps.secrets);
  return Effect.gen(function* () {
    yield* deps.generation?.move ?? Effect.void;
    yield* deps.stopTunnel;
    yield* Effect.all(
      [
        deps.secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG),
        deps.secrets.remove(CLOUD_ENDPOINT_CONFIRMED_ORIGIN),
        deps.secrets.remove(CLOUD_LINK_REVOKED),
        deps.secrets.remove(CLOUD_REMOTE_CONTROL_PAUSED),
      ],
      { concurrency: 4 },
    );
    if (yield* readCliDesiredCloudLink.pipe(withSecrets)) {
      yield* setCliDesiredCloudLink(true, "publish_only").pipe(withSecrets);
    }
    yield* deps.revokeConnectAccess;
  });
};

/**
 * The local half of a refusal by the account's plan, for the link generation it was asked
 * for. The mark is written first, so every entrance closes before the tunnel stops; the link,
 * the credential and the CLI's tunnel wish stay. A computer that is off stays off, and a wish
 * for no tunnel turns the computer off instead: the user's choice wins over the plan.
 */
export const makePauseRemoteControl = <E>(deps: {
  readonly endpointRuntime: Pick<
    CloudManagedEndpointRuntime["Service"],
    "applyConfig" | "withLinkStateLock"
  >;
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  /** Runs inside the link-state lock; the caller decides how its errors surface. */
  readonly revokeConnectAccess: Effect.Effect<unknown, E>;
  readonly generation: LinkGeneration;
}) => {
  const { secrets } = deps;
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, secrets);
  const close = closeRemoteControlLocally({
    secrets,
    stopTunnel: deps.endpointRuntime.applyConfig(null),
    revokeConnectAccess: deps.revokeConnectAccess,
    generation: deps.generation,
  });
  // What follows the mark. It can run again: a pause that was cut off is finished by the
  // next one, by the next start, and by the next registration.
  const cleanUp = Effect.gen(function* () {
    yield* deps.endpointRuntime.applyConfig(null);
    yield* Effect.all(
      [
        secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG),
        secrets.remove(CLOUD_ENDPOINT_CONFIRMED_ORIGIN),
      ],
      { concurrency: 2 },
    );
    yield* deps.revokeConnectAccess;
  });
  /**
   * The pause itself; the caller holds the link-state lock. With `keepTunnel` a computer
   * that holds a tunnel keeps it and only waits: its plan has no place for it now.
   * Returns the generation the computer has afterwards and whether it is paused, or `null`
   * when the answer was for another link or the computer does not ask for a tunnel.
   */
  const locked = Effect.fn("remoteControl.pause")(function* (
    generation: string,
    options?: { readonly keepTunnel?: boolean },
  ) {
    if (!(yield* deps.generation.isCurrent(generation))) return null;
    if (Option.isNone(yield* secrets.get(CLOUD_LINKED_USER_ID))) return null;
    const marked = Option.isSome(yield* secrets.get(CLOUD_REMOTE_CONTROL_PAUSED));
    if (!marked) {
      const hasTunnel = Option.isSome(yield* secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG));
      const cliDesired = yield* readCliDesiredCloudLink.pipe(withSecrets);
      if (cliDesired && (yield* readCliDesiredLinkMode.pipe(withSecrets)) === "publish_only") {
        if (hasTunnel) yield* close;
        return null;
      }
      if (!hasTunnel && !cliDesired) return null;
      if (hasTunnel && options?.keepTunnel === true) return { generation, paused: false } as const;
      yield* secrets.set(CLOUD_REMOTE_CONTROL_PAUSED, new TextEncoder().encode("true"));
      yield* deps.generation.move;
    }
    // The relay answered for this link, so a revoked mark is stale.
    yield* secrets.remove(CLOUD_LINK_REVOKED);
    // Also for a mark that was set before: the cleanup of that pause may not have finished.
    yield* cleanUp;
    if (!marked) {
      yield* Effect.logWarning(
        "Remote control is paused for this computer: the plan of its Bottega account does not allow it now. It turns on again by itself when the plan does.",
      );
    }
    const now = yield* deps.generation.read;
    return now === null ? null : ({ generation: now, paused: true } as const);
  });
  return {
    locked,
    pause: (generation: string, options?: { readonly keepTunnel?: boolean }) =>
      deps.endpointRuntime.withLinkStateLock(locked(generation, options)),
    /**
     * Finishes a pause whose mark is set: the mark is the truth, whatever tunnel config,
     * sessions or revoked mark a server that stopped half-way left. A revoked mark stays:
     * nobody answered for the link here. Returns whether the mark is set.
     */
    finish: deps.endpointRuntime.withLinkStateLock(
      Effect.gen(function* () {
        if (!(yield* holdsPausedMark(secrets))) return false;
        yield* cleanUp;
        return true;
      }),
    ),
  };
};

/**
 * The local half of a turn-off, for the link generation it was decided for: the relay
 * confirmed it, or the user withdrew the choice on this computer. A newer link, and a
 * computer that was turned off or resumed meanwhile, are left alone.
 */
export const makeConfirmRemoteControlOff = <E>(deps: {
  readonly endpointRuntime: Pick<
    CloudManagedEndpointRuntime["Service"],
    "applyConfig" | "withLinkStateLock"
  >;
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  /** Runs inside the link-state lock on every confirmation; the caller decides how its errors surface. */
  readonly revokeConnectAccess: Effect.Effect<unknown, E>;
  readonly generation: LinkGeneration;
}) => {
  const close = closeRemoteControlLocally({
    secrets: deps.secrets,
    stopTunnel: deps.endpointRuntime.applyConfig(null),
    revokeConnectAccess: deps.revokeConnectAccess,
    generation: deps.generation,
  });
  /** The caller holds the link-state lock. */
  const locked = Effect.fn("remoteControl.confirmOff")(function* (generation: string) {
    if (!(yield* deps.generation.isCurrent(generation))) return false;
    yield* close;
    return true;
  });
  return {
    locked,
    confirm: (generation: string) => deps.endpointRuntime.withLinkStateLock(locked(generation)),
  };
};

/**
 * The start-up link of a CLI host. A clean shutdown and a turn-off made elsewhere leave the
 * same local state, so a start reads the relay's listing before it provisions: only
 * `bottega connect remote on` turns an off computer on. A paused computer keeps its wish and
 * makes no link, and a link the plan refuses pauses the computer: then the answer is `null`.
 */
export const makeLinkUnlessTurnedOff = <
  TokenError,
  RelayUrlError,
  RevocationError,
  PlanError,
>(deps: {
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  readonly endpointRuntime: Pick<CloudManagedEndpointRuntime["Service"], "applyConfig">;
  readonly revokeConnectAccess: Effect.Effect<unknown, RevocationError>;
  readonly generation: LinkGeneration;
  /**
   * The account's plan refused the link that was asked for in this generation. It runs
   * inside the link-state lock that the start-up link holds. Returns whether the computer
   * waits for its plan now.
   */
  readonly refusedByPlan: (
    generation: string,
    refusal: PlanRefusal,
  ) => Effect.Effect<boolean, PlanError>;
  /** The account sign-in the link itself uses; the host's credential cannot read the listing. */
  readonly accountToken: Effect.Effect<Option.Option<{ readonly accessToken: string }>, TokenError>;
  readonly relayUrl: Effect.Effect<string, RelayUrlError>;
  readonly environmentId: Effect.Effect<string>;
  readonly httpClient: HttpClient.HttpClient;
}) => {
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, deps.secrets);
  const isOffForAccount = Effect.gen(function* () {
    const token = yield* deps.accountToken;
    // Without a sign-in the link fails on its own, and nobody can be asked.
    if (Option.isNone(token)) return false;
    return yield* isRemoteControlOffForAccount({
      relayUrl: yield* deps.relayUrl,
      accessToken: token.value.accessToken,
      environmentId: yield* deps.environmentId,
    }).pipe(Effect.provideService(HttpClient.HttpClient, deps.httpClient));
  });
  const close = closeRemoteControlLocally({
    secrets: deps.secrets,
    stopTunnel: deps.endpointRuntime.applyConfig(null),
    revokeConnectAccess: deps.revokeConnectAccess,
    generation: deps.generation,
  });
  // A paused computer is on for the account: its link is refused until the plan allows it.
  // The refusal pauses a computer that holds a link, whose tunnel the recovery brings back.
  const pauseWhenPlanRefuses = Effect.fn("remoteControl.pauseWhenPlanRefuses")(function* <E, R>(
    link: Effect.Effect<CliDesiredLinkMode, E, R>,
  ) {
    const generation = yield* deps.generation.read;
    const attempt = yield* Effect.result(link);
    if (Result.isSuccess(attempt)) return attempt.success;
    const failure = attempt.failure;
    const waits =
      generation !== null && isRelayRequestError(failure) && failure.planRefusal
        ? yield* deps.refusedByPlan(generation, failure.planRefusal)
        : false;
    return waits ? null : yield* Effect.fail(failure);
  });
  // The caller holds the link-state lock, as the link it guards needs.
  return <E, R>(link: Effect.Effect<CliDesiredLinkMode, E, R>) =>
    Effect.gen(function* () {
      if ((yield* readCliDesiredLinkMode.pipe(withSecrets)) !== "managed") return yield* link;
      // A paused computer makes no link: it asks for its tunnel with its own credential, at
      // the time the relay gave it.
      if (yield* isRemoteControlPaused(deps.secrets)) return null;
      if (!(yield* isOffForAccount)) return yield* pauseWhenPlanRefuses(link);
      const holdsLink = Option.isSome(yield* deps.secrets.get(CLOUD_LINKED_USER_ID));
      yield* close;
      yield* Effect.logWarning(
        "Remote control is off for this computer, so Bottega did not turn it on. Run `bottega connect remote on` to turn it on.",
      );
      // The wish asks for no tunnel now, so a computer that dropped its link gets it back
      // without one and stays a member.
      return holdsLink ? ("publish_only" as const) : yield* link;
    });
};

// What the HTTP layer reports as it is; every other failure of the link is internal.
const REPORTED_TURN_ON_FAILURES = [
  "RelayRequestError",
  "CloudLinkAccountMismatchError",
  "CloudLinkAuthorizationMissingError",
  "CloudLinkEndpointUnavailableError",
  "CloudLinkInternalError",
  "CloudLinkOriginInvalidError",
  "CloudLinkRelayConfigInvalidError",
] as const;
type ReportedTurnOnFailure = (typeof REPORTED_TURN_ON_FAILURES)[number];
const isReportedTurnOnFailure = <E extends { readonly _tag: string }>(
  error: E,
): error is Extract<E, { readonly _tag: ReportedTurnOnFailure }> =>
  (REPORTED_TURN_ON_FAILURES as ReadonlyArray<string>).includes(error._tag);

/**
 * `bottega connect remote on`: the managed link a start makes, made now. The wish becomes
 * "managed" only when the relay links; a refusal leaves it as it was, so no later start
 * provisions by itself. The relay's tunnel limit and a tunnel that does not start are answers.
 * A paused computer makes no link: it asks for its tunnel now, and "paused" is an answer too.
 */
export const makeTurnOnRemoteControl = <
  LinkError extends { readonly _tag: string },
  RegisterError,
  OriginError,
  NotOnError,
  InternalError,
>(deps: {
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  /** Asks for the tunnel of a paused computer now, and ends when the relay answered. */
  readonly resumePaused: Effect.Effect<unknown>;
  readonly endpointRuntime: Pick<CloudManagedEndpointRuntime["Service"], "withLinkStateLock">;
  readonly localOrigin: Effect.Effect<string, OriginError>;
  /** The start-up link with a tunnel. It stores the "managed" wish once the relay links. */
  readonly link: (localOrigin: string) => Effect.Effect<unknown, LinkError>;
  /** The state check that follows a link; it takes the link-state lock itself. */
  readonly register: (localOrigin: string) => Effect.Effect<unknown, RegisterError>;
  /** A turn-off raced the turn-on, and the tunnel is gone again or did not come. */
  readonly notOn: Effect.Effect<never, NotOnError>;
  readonly internalError: (cause: unknown) => Effect.Effect<never, InternalError>;
}) => {
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, deps.secrets);
  const readState = Effect.gen(function* () {
    const desired = yield* readCliDesiredCloudLink.pipe(withSecrets);
    const mode = yield* readCliDesiredLinkMode.pipe(withSecrets);
    const tunnel = yield* isRemoteControlOn(deps.secrets);
    return {
      desired,
      mode,
      // A tunnel under a publish-only wish does not start again, so that state still links.
      on:
        tunnel &&
        remoteControlSetting({
          cliDesired: desired,
          cliMode: mode,
          managedTunnel: true,
          revoked: false,
        }) === "on",
    };
  }).pipe(Effect.catch(deps.internalError));
  const reportOrInternal = (
    error: LinkError,
  ): Effect.Effect<
    never,
    Extract<LinkError, { readonly _tag: ReportedTurnOnFailure }> | InternalError
  > => (isReportedTurnOnFailure(error) ? Effect.fail(error) : deps.internalError(error));
  const linkWithTunnel = (localOrigin: string) =>
    deps.endpointRuntime.withLinkStateLock(
      Effect.gen(function* () {
        const before = yield* readState;
        if (before.on) return { status: "on" } as const;
        return yield* deps.link(localOrigin).pipe(
          Effect.as({ status: "on" } as const),
          Effect.catch((error) =>
            Effect.gen(function* () {
              // A stored tunnel config means the relay accepted the link, so remote control
              // is on for the account and the "managed" wish is true. Only a link the relay
              // did not make puts the wish back.
              if (yield* isRemoteControlOn(deps.secrets).pipe(Effect.catch(deps.internalError))) {
                if (error._tag !== "CloudLinkEndpointUnavailableError") {
                  return yield* reportOrInternal(error);
                }
                yield* Effect.logWarning(
                  "Remote control is on for the account, but the tunnel did not start on this computer",
                  { error: error._tag },
                );
                return { status: "connector_not_started" } as const;
              }
              yield* setCliDesiredCloudLink(before.desired, before.mode).pipe(
                withSecrets,
                Effect.ignore,
              );
              if (isTunnelLimitRefusal(error)) {
                return { status: "tunnel_limit", limit: error.tunnelLimit } as const;
              }
              return yield* reportOrInternal(error);
            }),
          ),
        );
      }),
    );
  const readPaused = isRemoteControlPaused(deps.secrets).pipe(Effect.catch(deps.internalError));
  return Effect.fn("remoteControl.turnOn")(function* () {
    if (yield* readPaused) {
      yield* deps.resumePaused;
      // Paused again or still: the plan decides, and the computer keeps asking by itself.
      if (yield* readPaused) return { status: "paused" } as const;
      // On: the recovery started the tunnel. Anything else ended the wait meanwhile, such as
      // a turn-off that came after this turn-on: the later choice wins, and no link is made.
      return (yield* isRemoteControlOn(deps.secrets).pipe(Effect.catch(deps.internalError)))
        ? ({ status: "on" } as const)
        : yield* deps.notOn;
    }
    const localOrigin = yield* deps.localOrigin;
    const result = yield* linkWithTunnel(localOrigin);
    if (result.status !== "on") return result;
    // As at start-up, a failed registration does not undo the link; the recovery loop retries it.
    yield* deps.register(localOrigin).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterrupts(cause)
          ? Effect.interrupt
          : Effect.logWarning("Failed to register the tunnel after remote control turned on", {
              errors: Cause.prettyErrors(cause).map((error) => error.message),
            }),
      ),
    );
    if (!(yield* isRemoteControlOn(deps.secrets).pipe(Effect.catch(deps.internalError)))) {
      return yield* deps.notOn;
    }
    return result;
  });
};

type StateCheckRegistration = {
  readonly status: string;
  readonly config?: RelayManagedEndpointRuntimeConfig | undefined;
};

/**
 * The one state check the foreground sync and the relay's check-state notice share: register
 * the tunnel recovery, start the recovery when the relay asks for one instead, and resume the
 * Connect revocation when the computer reads as off. Secret-store errors stay in the error
 * channel; each caller maps or logs them the way its own context does.
 */
export const makeRemoteControlStateCheck = <RevocationError>(deps: {
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  readonly endpointRuntime: Pick<CloudManagedEndpointRuntime["Service"], "requestRecovery">;
  readonly revokeConnectAccess: Effect.Effect<unknown, RevocationError>;
}) => {
  return <A extends StateCheckRegistration, E, R>(
    registration: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E | RevocationError | ServerSecretStore.SecretStoreError, R> =>
    Effect.gen(function* () {
      const result = yield* registration;
      if (result.status === "recovery_required" && result.config !== undefined) {
        yield* deps.endpointRuntime.requestRecovery(result.config);
      }
      if (yield* isRemoteControlOffMember(deps.secrets)) {
        yield* deps.revokeConnectAccess;
      }
      return result;
    });
};

/**
 * A computer whose remote control is off issues no session, whoever presents the credential.
 * Same-network clients never cross the relay, so only this host can refuse them.
 */
export const refuseConnectExchangeWhileOff = (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
) =>
  Effect.fnUntraced(function* (grant: { readonly subject: string }) {
    if (grant.subject !== CLOUD_CONNECT_SUBJECT) return;
    const remoteControlOn = yield* isRemoteControlOn(secrets).pipe(
      Effect.mapError((cause) => new ServerAuthLinkedCloudAccountReadError({ cause })),
    );
    if (!remoteControlOn) {
      return yield* new ServerAuthInvalidCredentialError({
        diagnostic: "Remote control is off.",
      });
    }
  });
