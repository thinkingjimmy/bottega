/**
 * [INPUT]: Server secret store state, the session store, the pairing grant store, the managed endpoint runtime, and the CLI's stored link wish.
 * [OUTPUT]: The three states of a computer's remote control (on, off, paused) and the predicates every local entrance shares, the Connect access revocation a computer that is not on runs, the local off state and its confirmation, the local paused state and its confirmation, the link guard a start runs, the turn-on a command asks for, the shared state check, and the exchange guard.
 * [POS]: Bottega's host-side remote control logic, kept out of inherited auth and cloud modules. bottega/connectPlan.ts decides when a computer pauses and when it comes back.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT, type EnvironmentRemoteControlState } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { HttpClient } from "effect/http";

import {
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

const isRelayRequestError = Schema.is(RelayRequestError);
type TunnelLimitRefusal = RelayRequestError & { readonly tunnelLimit: number };
const isTunnelLimitRefusal = (error: unknown): error is TunnelLimitRefusal =>
  isRelayRequestError(error) && error.tunnelLimit !== undefined;

/**
 * Set while the computer waits for the account's plan: the plan ended, or it has no place
 * for this computer. The user's choice is still "on", so the CLI's link wish stays as it is
 * and the computer asks for its tunnel again by itself. A new link starts without the mark.
 */
export const CLOUD_REMOTE_CONTROL_PAUSED = "cloud-remote-control-paused";

/**
 * The remote control of this computer. "on": linked, without a revoked mark, with a runtime
 * config. "paused": linked, without a revoked mark, with the paused mark; the mark decides
 * over a runtime config that a stopped server left. Everything else is "off".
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
 * A paused computer publishes no agent activity: the relay sends none to the account's
 * phones while the plan has ended, and no phone can open the computer.
 */
export const publishesUnlessPaused = (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
  enabled: boolean,
) =>
  enabled ? Effect.map(isRemoteControlPaused(secrets), (paused) => !paused) : Effect.succeed(false);

/**
 * A member of the account without a tunnel: linked, without a revoked mark and without a
 * runtime config, so off or paused. Revocation of its Connect access is resumable: a sync or
 * a startup that reads this shape closes the sessions an interrupted revocation left behind.
 */
export const isRemoteControlOffMember = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  Effect.all(
    [
      secrets.get(CLOUD_LINKED_USER_ID),
      secrets.get(CLOUD_LINK_REVOKED),
      secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG),
    ],
    { concurrency: 3 },
  ).pipe(
    Effect.map(
      ([linkedUserId, linkRevoked, runtimeConfig]) =>
        Option.isSome(linkedUserId) && Option.isNone(linkRevoked) && Option.isNone(runtimeConfig),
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
}) => {
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, deps.secrets);
  return Effect.gen(function* () {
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
 * The local half of a refusal by the account's plan, for the credential that was sent. The
 * mark is written first, so every entrance closes before the tunnel stops; the link, the
 * credential and the CLI's tunnel wish stay. A computer that is off stays off.
 * Returns whether the computer is paused now.
 */
export const makePauseRemoteControl = <E>(deps: {
  readonly endpointRuntime: Pick<
    CloudManagedEndpointRuntime["Service"],
    "applyConfig" | "withLinkStateLock"
  >;
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  /** Runs inside the link-state lock; the caller decides how its errors surface. */
  readonly revokeConnectAccess: Effect.Effect<unknown, E>;
}) => {
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, deps.secrets);
  return (credential: string) =>
    deps.endpointRuntime.withLinkStateLock(
      Effect.gen(function* () {
        const current = yield* deps.secrets.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET);
        if (Option.isNone(current) || bytesToString(current.value) !== credential) {
          return false;
        }
        if ((yield* readRemoteControlState(deps.secrets)) === "paused") return true;
        if (Option.isNone(yield* deps.secrets.get(CLOUD_LINKED_USER_ID))) return false;
        const wantsTunnel =
          Option.isSome(yield* deps.secrets.get(CLOUD_ENDPOINT_RUNTIME_CONFIG)) ||
          ((yield* readCliDesiredCloudLink.pipe(withSecrets)) &&
            (yield* readCliDesiredLinkMode.pipe(withSecrets)) === "managed");
        if (!wantsTunnel) return false;
        yield* deps.secrets.set(CLOUD_REMOTE_CONTROL_PAUSED, new TextEncoder().encode("true"));
        yield* deps.endpointRuntime.applyConfig(null);
        yield* Effect.all(
          [
            deps.secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG),
            deps.secrets.remove(CLOUD_ENDPOINT_CONFIRMED_ORIGIN),
            // The relay answered for this credential, so a revoked mark is stale.
            deps.secrets.remove(CLOUD_LINK_REVOKED),
          ],
          { concurrency: 3 },
        );
        yield* deps.revokeConnectAccess;
        yield* Effect.logWarning(
          "Remote control is paused for this computer: the plan of its Bottega account does not allow it now. It turns on again by itself when the plan does.",
        );
        return true;
      }),
    );
};

/**
 * The local half of a turn-off the relay confirmed. The answer is about the credential that
 * was sent; a newer link holds another one and is left alone.
 */
export const makeConfirmRemoteControlOff = <E>(deps: {
  readonly endpointRuntime: Pick<
    CloudManagedEndpointRuntime["Service"],
    "applyConfig" | "withLinkStateLock"
  >;
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  /** Runs inside the link-state lock on every confirmation; the caller decides how its errors surface. */
  readonly revokeConnectAccess: Effect.Effect<unknown, E>;
}) => {
  const close = closeRemoteControlLocally({
    secrets: deps.secrets,
    stopTunnel: deps.endpointRuntime.applyConfig(null),
    revokeConnectAccess: deps.revokeConnectAccess,
  });
  return (credential: string) =>
    deps.endpointRuntime.withLinkStateLock(
      Effect.gen(function* () {
        const current = yield* deps.secrets.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET);
        if (Option.isNone(current) || bytesToString(current.value) !== credential) {
          return false;
        }
        yield* close;
        return true;
      }),
    );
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
  /**
   * The account's plan refused the link of the computer with this credential. Returns
   * whether the computer is paused now.
   */
  readonly refusedByPlan: (
    credential: string,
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
  });
  // A paused computer is on for the account: its link is refused until the plan allows it.
  // The refusal pauses a computer that holds a link, whose tunnel the recovery brings back.
  const pauseWhenPlanRefuses = Effect.fn("remoteControl.pauseWhenPlanRefuses")(function* <E, R>(
    link: Effect.Effect<CliDesiredLinkMode, E, R>,
  ) {
    const credential = yield* deps.secrets.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET);
    const attempt = yield* Effect.result(link);
    if (Result.isSuccess(attempt)) return attempt.success;
    const failure = attempt.failure;
    const paused =
      Option.isSome(credential) && isRelayRequestError(failure) && failure.planRefusal
        ? yield* deps.refusedByPlan(bytesToString(credential.value), failure.planRefusal)
        : false;
    return paused ? null : yield* Effect.fail(failure);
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
  /** A turn-off raced the link, and the tunnel is gone again. */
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
      // On: the recovery started the tunnel. Off: the relay said so, and the user's turn-on
      // is a link like any other.
      if (yield* isRemoteControlOn(deps.secrets).pipe(Effect.catch(deps.internalError))) {
        return { status: "on" } as const;
      }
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
