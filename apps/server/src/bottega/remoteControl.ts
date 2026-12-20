/**
 * [INPUT]: Server secret store state, the session store, the pairing grant store, the managed endpoint runtime, and the CLI's stored link wish.
 * [OUTPUT]: The remote-control predicates shared by every local entrance, the Connect access revocation a turned-off computer runs, the local off state and its confirmation, the turn-on request an explicit command leaves, the link guard a restart runs, the shared state check, and the exchange guard.
 * [POS]: Bottega's host-side remote control logic, kept out of inherited auth and cloud modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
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
import { isRemoteControlOffForAccount } from "./remoteControlAccount.ts";

/**
 * Remote control is on while the computer is linked, carries no revoked mark, and still holds
 * a runtime config. Renewal, exchange, and minting all read this one shape so an account that
 * turns a computer off closes every entrance at once, including same-network clients that
 * never cross the relay.
 */
export const isRemoteControlOn = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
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
        Option.isSome(linkedUserId) && Option.isNone(linkRevoked) && Option.isSome(runtimeConfig),
    ),
  );

/**
 * The mirror of isRemoteControlOn for a computer that stays a member of the account: linked,
 * without a revoked mark, and without a runtime config. Revocation of its Connect access is
 * resumable — a sync or a startup that reads this shape closes whatever sessions an interrupted
 * first revocation left behind, so an off member never keeps Connect access.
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
      yield* Effect.logInfo("Revoked Connect access after remote control turned off.", {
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
 * Present from an explicit turn-on on this computer until a link is installed. A stopped
 * computer that was on and one that was turned off elsewhere hold the same local state, so
 * this is the only record that the user asked for the tunnel after the relay last answered.
 */
export const REMOTE_CONTROL_TURN_ON_REQUESTED = "bottega-remote-control-turn-on-requested";

/** Records an explicit turn-on. A computer that is on has nothing to ask for. */
export const requestRemoteControlOn = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  if (yield* isRemoteControlOn(secrets)) return;
  yield* secrets.set(REMOTE_CONTROL_TURN_ON_REQUESTED, new TextEncoder().encode("true"));
});

const isRemoteControlTurnOnRequested = (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
  secrets.get(REMOTE_CONTROL_TURN_ON_REQUESTED).pipe(Effect.map(Option.isSome));

/** Every installed link answers the request, and a turn-off withdraws it. */
export const clearRemoteControlTurnOnRequest = (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
) => secrets.remove(REMOTE_CONTROL_TURN_ON_REQUESTED);

/**
 * The local state of a computer whose remote control is off: the link, the credential and the
 * account stay; the tunnel, the CLI's tunnel wish, a pending turn-on and remote access go.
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
        clearRemoteControlTurnOnRequest(deps.secrets),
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
 * same local state, so a restart reads the relay's decision before it provisions. An explicit
 * turn-on, a wish without a tunnel and a computer without a link have nothing to ask.
 */
export const makeLinkUnlessTurnedOff = <TokenError, RelayUrlError, RevocationError>(deps: {
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  readonly endpointRuntime: Pick<CloudManagedEndpointRuntime["Service"], "applyConfig">;
  readonly revokeConnectAccess: Effect.Effect<unknown, RevocationError>;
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
  // The caller holds the link-state lock, as the link it guards needs.
  return <E, R>(link: Effect.Effect<CliDesiredLinkMode, E, R>) =>
    Effect.gen(function* () {
      if ((yield* readCliDesiredLinkMode.pipe(withSecrets)) !== "managed") return yield* link;
      if (yield* isRemoteControlTurnOnRequested(deps.secrets)) return yield* link;
      // A revoked mark does not change the question: a clock-skew 401 can set it on a live link.
      if (Option.isNone(yield* deps.secrets.get(CLOUD_LINKED_USER_ID))) return yield* link;
      if (!(yield* isOffForAccount)) return yield* link;
      yield* close;
      yield* Effect.logInfo(
        "Remote control was turned off for this computer while Bottega was stopped; it stays off.",
      );
      return "publish_only" as const;
    });
};

/** Sync applies a turn-on the command line asked for, with the link the next start would make. */
export const makeApplyRequestedTurnOn = (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
) => {
  const withSecrets = Effect.provideService(ServerSecretStore.ServerSecretStore, secrets);
  return <E, R>(link: Effect.Effect<unknown, E, R>) =>
    Effect.gen(function* () {
      // A wish changed to publish-only since the request no longer asks for a tunnel.
      if (
        (yield* isRemoteControlTurnOnRequested(secrets)) &&
        (yield* readCliDesiredLinkMode.pipe(withSecrets)) === "managed"
      ) {
        yield* link;
      }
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
