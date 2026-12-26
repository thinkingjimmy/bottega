/**
 * [INPUT]: Server settings, EnvironmentAuth service, and the identity a Connect peer presents on exchange or sign-out.
 * [OUTPUT]: Connect exchange policy, persistent incoming disconnects and atomic device sign-out.
 * [POS]: Bottega's Connect peer access and sign-out logic, kept out of inherited auth modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DisconnectDeviceNotice,
  AuthRevokePeerLinkSessionsResult,
  AuthSignOutConnectDeviceInput,
  AuthSignOutConnectDeviceResult,
  ConnectPeerRefusalReason,
} from "@t3tools/contracts/bottega";

const MCP_CLIENT_SUBJECT = "mcp-client";
import {
  adoptSignedOutConnectRules,
  findSupersededSignedOutRule,
  resolveConnectPeerAccess,
  type SupersededSignedOutRule,
} from "@t3tools/shared/bottega/connect";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Semaphore from "effect/Semaphore";

import type { PeerLinks } from "../peer/PeerLinks.ts";
import type { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import { CLOUD_LINKED_USER_ID } from "../cloud/config.ts";
import type { ConnectAccessStore } from "./connectAccessStore.ts";

import {
  ServerAuthConnectDevicesError,
  ServerAuthForbiddenOperationError,
  type EnvironmentAuth,
  type ServerAuthInternalError,
} from "../auth/EnvironmentAuth.ts";
import type { ServerSettingsService } from "../serverSettings.ts";

export interface ConnectPeerExchangeDecision {
  readonly refused: boolean;
  readonly refusalReason?: ConnectPeerRefusalReason;
}

export interface ConnectPeerExchangePolicy {
  readonly evaluate: (
    login?: string,
  ) => Effect.Effect<ConnectPeerExchangeDecision, ServerAuthConnectDevicesError>;
  readonly clearSuperseded: () => Effect.Effect<void>;
}

/**
 * Builds the post-grant Connect peer access policy passed into `EnvironmentAuth`.
 * Adoption, refusal, and exact superseded-rule cleanup only run after `EnvironmentAuth` verifies
 * that the presented bootstrap credential belongs to Connect.
 */
export function connectPeerExchangePolicy(
  serverSettings: ServerSettingsService["Service"],
  presented: {
    readonly proofKeyThumbprint: string | undefined;
    readonly environmentId: string | undefined;
    readonly signInId: string | undefined;
  },
): ConnectPeerExchangePolicy {
  let peer = presented;
  let supersededRule: SupersededSignedOutRule | null = null;

  const evaluate = Effect.fn("connectPeerAccess.evaluate")(
    function* (login?: string) {
      peer = login === undefined ? presented : { ...presented, signInId: login };
      let settings = yield* serverSettings.getSettings;
      const rules = {
        blockedConnectPeers: settings.blockedConnectPeers,
        disconnectedConnectDevices: settings.disconnectedConnectDevices,
        signedOutConnectDevices: settings.signedOutConnectDevices,
      };
      if (
        adoptSignedOutConnectRules(rules, peer) !== null &&
        peer.proofKeyThumbprint !== undefined &&
        peer.signInId !== undefined
      ) {
        settings = yield* serverSettings.adoptSignedOutConnectSignIn({
          proofKeyThumbprint: peer.proofKeyThumbprint,
          signInId: peer.signInId,
          environmentId: peer.environmentId,
        });
      }
      const latestRules = {
        blockedConnectPeers: settings.blockedConnectPeers,
        disconnectedConnectDevices: settings.disconnectedConnectDevices,
        signedOutConnectDevices: settings.signedOutConnectDevices,
      };
      const access = resolveConnectPeerAccess(latestRules, peer);
      if (access === "allowed") {
        supersededRule = findSupersededSignedOutRule(latestRules, peer);
        return { refused: false } satisfies ConnectPeerExchangeDecision;
      }
      supersededRule = null;
      return {
        refused: true,
        refusalReason: access === "disconnected" ? "disconnected" : "signed_out",
      } satisfies ConnectPeerExchangeDecision;
    },
    Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })),
  );

  const clearSuperseded = Effect.fn("connectPeerAccess.clearSuperseded")(function* () {
    const expected = supersededRule;
    supersededRule = null;
    if (expected === null || peer.proofKeyThumbprint === undefined || peer.signInId === undefined) {
      return;
    }
    yield* serverSettings
      .adoptSignedOutConnectSignIn({
        proofKeyThumbprint: peer.proofKeyThumbprint,
        signInId: peer.signInId,
        environmentId: peer.environmentId,
        superseded: expected,
      })
      .pipe(Effect.ignore);
  });

  return { evaluate, clearSuperseded };
}

/**
 * Revokes all active incoming peer-link bot sessions on this host whose recorded linking
 * computer environmentId matches `environmentId`, and reports how many active bot sessions
 * without an `environmentId` remain so callers preserve uncertainty for legacy unattributed grants.
 */
export const revokePeerLinkSessionsOnHost = Effect.fn(
  "connectPeerAccess.revokePeerLinkSessionsOnHost",
)(function* (
  serverAuth: Pick<EnvironmentAuth["Service"], "listSessions" | "revokeClient">,
  environmentId: EnvironmentId,
): Effect.fn.Return<AuthRevokePeerLinkSessionsResult, ServerAuthInternalError> {
  const activeSessions = yield* serverAuth.listSessions();
  const peerLinkSessions = activeSessions.filter(
    (session) =>
      session.subject === MCP_CLIENT_SUBJECT &&
      session.client?.deviceType === "bot" &&
      session.client?.environmentId === environmentId,
  );
  const unattributedRemaining = activeSessions.filter(
    (session) =>
      session.subject === MCP_CLIENT_SUBJECT &&
      session.client?.deviceType === "bot" &&
      session.client?.environmentId === undefined,
  ).length;
  let revokedCount = 0;
  for (const session of peerLinkSessions) {
    if (yield* serverAuth.revokeClient(session.sessionId)) {
      revokedCount += 1;
    }
  }
  return { revokedCount, unattributedRemaining };
});

/**
 * Atomically records a Connect device sign-out against the latest host settings under the write
 * lock, resolves any missing proof key / sign-in id from local Connect devices, Connect sessions,
 * or remembered disconnects, and then revokes only Connect trust and Connect sessions for that key.
 */
type SignOutAuth = Pick<
  EnvironmentAuth["Service"],
  "listSessions" | "listConnectDevices" | "revokeClient" | "revokeConnectDevice"
>;

export type DisconnectOnNotice = (
  settings: ServerSettingsService["Service"],
  currentKey: string | undefined,
  input: DisconnectDeviceNotice,
) => Effect.Effect<boolean, ServerAuthInternalError>;

export function makeNoticeDisconnect(
  auth: Pick<SignOutAuth, "listConnectDevices" | "revokeConnectDevice">,
  lock: Semaphore.Semaphore,
): DisconnectOnNotice {
  return Effect.fn("connectPeerAccess.disconnectDeviceNotice")(function* (
    settings: ServerSettingsService["Service"],
    currentKey: string | undefined,
    input: DisconnectDeviceNotice,
  ) {
    const key = input.proofKeyThumbprint;
    if (key === currentKey) return false;
    const device = (yield* auth.listConnectDevices()).find((d) => d.proofKeyThumbprint === key);
    if (
      !device ||
      device.notice?.approved ||
      (device.notice?.eventId ?? null) !== input.eventId ||
      (device.notice?.occurredAt ?? device.approvedAt.epochMilliseconds) !== input.occurredAt
    )
      return false;
    const client = device.client;
    yield* settings
      .adoptSignedOutConnectSignIn({
        disconnect: {
          key,
          label: client?.label ?? client?.browser ?? client?.os ?? device.verificationCode,
          deviceType: client?.deviceType ?? "unknown",
          ...(client?.os && { os: client.os }),
          ...(client?.environmentId && { environmentId: client.environmentId }),
          ...(client?.signInId && { signInId: client.signInId }),
          disconnectedAt: yield* Clock.currentTimeMillis,
        },
      })
      .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
    return yield* auth.revokeConnectDevice(key, { connectSessionsOnly: true });
  }, lock.withPermits(1));
}

// Local enforcement can finish before the receiver acknowledges its retired grant.
type HostSignOutResult = AuthSignOutConnectDeviceResult & { readonly peerPending?: true };

export type SignOutConnectDevice = (
  settings: ServerSettingsService["Service"],
  currentKey: string | undefined,
  target: AuthSignOutConnectDeviceInput,
  relay?: {
    readonly userId: string;
    readonly version: number;
    readonly peers: Pick<PeerLinks["Service"], "retireForSignOut">;
  },
) => Effect.Effect<HostSignOutResult, ServerAuthInternalError | ServerAuthForbiddenOperationError>;

export const makeConnectSignOut = (
  serverAuth: SignOutAuth,
  lock: Semaphore.Semaphore,
  store: ConnectAccessStore,
  secrets: ServerSecretStore["Service"],
): SignOutConnectDevice =>
  Effect.fn("connectPeerAccess.signOutConnectDeviceOnHost")(function* (
    serverSettings: ServerSettingsService["Service"],
    currentProofKeyThumbprint: string | undefined,
    input: AuthSignOutConnectDeviceInput,
    relay?: Parameters<SignOutConnectDevice>[3],
  ): Effect.fn.Return<
    HostSignOutResult,
    ServerAuthInternalError | ServerAuthForbiddenOperationError
  > {
    // Never accept an environmentId echoed back as a proofKeyThumbprint.
    let resolvedProofKey =
      input.proofKeyThumbprint && input.proofKeyThumbprint !== input.environmentId
        ? input.proofKeyThumbprint
        : undefined;
    let resolvedSignInId = input.signInId;
    // A relay receipt is only valid for its exact target. Never infer a replacement key.
    if (relay && (!resolvedProofKey || !resolvedSignInId)) {
      return yield* new ServerAuthForbiddenOperationError({});
    }

    const [devices, activeSessions, currentSettings] = yield* Effect.all([
      serverAuth.listConnectDevices(),
      serverAuth.listSessions(),
      serverSettings.getSettings.pipe(
        Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })),
      ),
    ]);

    const matchDevice = devices.find((device) =>
      resolvedProofKey !== undefined
        ? device.proofKeyThumbprint === resolvedProofKey
        : input.environmentId !== undefined && device.client?.environmentId === input.environmentId,
    );
    if (matchDevice) {
      resolvedProofKey ??= matchDevice.proofKeyThumbprint;
      resolvedSignInId ??= matchDevice.client?.signInId;
    }

    const connectSessions = activeSessions.filter(
      (session) => session.subject === CLOUD_CONNECT_SUBJECT,
    );
    const matchSession = connectSessions.find((session) =>
      resolvedProofKey !== undefined
        ? session.proofKeyThumbprint === resolvedProofKey
        : input.environmentId !== undefined && session.client.environmentId === input.environmentId,
    );
    if (matchSession) {
      resolvedProofKey ??= matchSession.proofKeyThumbprint;
      resolvedSignInId ??= matchSession.client?.signInId;
    }

    const matchDisconnected = currentSettings.disconnectedConnectDevices.find((entry) =>
      resolvedProofKey !== undefined
        ? entry.key === resolvedProofKey
        : (input.key !== undefined && entry.key === input.key) ||
          (input.environmentId !== undefined && entry.environmentId === input.environmentId),
    );
    if (matchDisconnected) {
      if (matchDisconnected.key !== input.environmentId) {
        resolvedProofKey ??= matchDisconnected.key;
      }
      resolvedSignInId ??= matchDisconnected.signInId;
    }

    // Also inspect already-recorded sign-out entries so retrying an incomplete cross-host sign-out
    // still resolves the computer's proof key and sign-in id after its device/session was revoked.
    const matchSignedOut = currentSettings.signedOutConnectDevices.find((entry) =>
      resolvedProofKey !== undefined
        ? entry.key === resolvedProofKey
        : (input.key !== undefined && entry.key === input.key) ||
          (input.environmentId !== undefined && entry.environmentId === input.environmentId),
    );
    if (matchSignedOut) {
      if (matchSignedOut.key !== input.environmentId) {
        resolvedProofKey ??= matchSignedOut.key;
      }
      resolvedSignInId ??= matchSignedOut.signInId;
    }

    if (
      resolvedProofKey !== undefined &&
      currentProofKeyThumbprint !== undefined &&
      resolvedProofKey === currentProofKeyThumbprint
    ) {
      return yield* new ServerAuthForbiddenOperationError({});
    }

    const peerId =
      input.environmentId ??
      matchDevice?.client?.environmentId ??
      matchSession?.client.environmentId ??
      matchDisconnected?.environmentId ??
      matchSignedOut?.environmentId;
    // A replacement key can keep the same environment. Its delegation belongs to the new login.
    const replacement = (
      proofKey?: string,
      client?: { environmentId?: string; signInId?: string },
    ) =>
      peerId !== undefined &&
      client?.environmentId === peerId &&
      resolvedProofKey !== undefined &&
      proofKey !== resolvedProofKey &&
      resolvedSignInId !== undefined &&
      client.signInId !== undefined &&
      client.signInId !== resolvedSignInId;
    const peerReplaced =
      connectSessions.some((session) => replacement(session.proofKeyThumbprint, session.client)) ||
      devices.some((device) => replacement(device.proofKeyThumbprint, device.client));
    const wrap = (cause: unknown) => new ServerAuthConnectDevicesError({ cause });
    const endDelegation = Effect.gen(function* () {
      if (peerId === undefined || peerReplaced) return false;
      const result = yield* revokePeerLinkSessionsOnHost(serverAuth, peerId);
      return result.revokedCount > 0;
    });
    // Without a resolved Connect proof key we cannot record a signedOutConnectDevices rule;
    // return without touching blockedConnectPeers or disconnectedConnectDevices so an existing
    // disconnect is never accidentally cleared.
    if (resolvedProofKey === undefined) {
      return {
        revoked: yield* endDelegation,
        ...(resolvedSignInId !== undefined ? { resolvedSignInId } : {}),
      };
    }

    const key = resolvedProofKey;
    const login = resolvedSignInId;
    const account = yield* secrets.get(CLOUD_LINKED_USER_ID).pipe(
      Effect.map(Option.map((value) => new TextDecoder().decode(value))),
      Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })),
    );
    const owner = Option.getOrUndefined(account);
    if (relay && relay.userId !== owner) return yield* new ServerAuthForbiddenOperationError({});
    const target = login && owner ? { proofKeyThumbprint: key, signInId: login } : undefined;
    if (owner && target) {
      // Replaying a lost receipt must not unlink a newly established delegation.
      const version = yield* store.deniedVersion(owner, key, login).pipe(Effect.mapError(wrap));
      if (relay && version !== undefined && version >= relay.version) {
        const ended = yield* relay.peers.retireForSignOut(relay).pipe(Effect.mapError(wrap));
        return {
          revoked: false,
          ...(!ended && { peerPending: true as const }),
          resolvedProofKeyThumbprint: key,
          resolvedSignInId: target.signInId,
        };
      }
      yield* store.deny(owner, target).pipe(Effect.mapError(wrap));
    }

    const sameKey = connectSessions.filter((session) => session.proofKeyThumbprint === key);
    const otherLogin = (id?: string) => login !== undefined && id !== undefined && id !== login;
    const superseded =
      otherLogin(matchDevice?.client?.signInId) ||
      sameKey.some((session) => otherLogin(session.client.signInId)) ||
      otherLogin(matchDisconnected?.signInId);
    let revoked = false;
    if (superseded) {
      // Trust, outstanding mints, and delegation may now belong to a different login.
      for (const session of sameKey) {
        if (
          !otherLogin(session.client.signInId) &&
          (yield* serverAuth.revokeClient(session.sessionId))
        ) {
          revoked = true;
        }
      }
    } else {
      // Relay denials survive later logins independently of the host's persistent disconnect rules.
      if (!peerReplaced && (!relay || !matchDisconnected)) {
        yield* serverSettings
          .adoptSignedOutConnectSignIn({
            signOut: {
              ...(input.key !== undefined ? { key: input.key } : {}),
              proofKeyThumbprint: resolvedProofKey,
              ...(peerId !== undefined ? { environmentId: peerId } : {}),
              ...(resolvedSignInId !== undefined ? { signInId: resolvedSignInId } : {}),
            },
          })
          .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
      }
      revoked = yield* serverAuth.revokeConnectDevice(key, { connectSessionsOnly: true });
      revoked = (yield* endDelegation) || revoked;
    }
    let peerPending = false;
    if (relay && owner && target) {
      const applied = store.applied(owner, target, relay.version);
      if (!superseded && !peerReplaced && peerId !== undefined) {
        const ended = yield* relay.peers
          .retireForSignOut(relay, {
            environmentId: peerId,
            applied,
          })
          .pipe(Effect.mapError(wrap));
        peerPending = !ended;
      } else yield* applied.pipe(Effect.mapError(wrap));
    }
    return {
      revoked,
      ...(peerPending && { peerPending: true as const }),
      resolvedProofKeyThumbprint: key,
      ...(login !== undefined ? { resolvedSignInId: login } : {}),
    };
  }, lock.withPermits(1));
