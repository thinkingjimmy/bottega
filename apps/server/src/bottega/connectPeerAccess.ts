/**
 * [INPUT]: Server settings, EnvironmentAuth service, and the identity a Connect peer presents on exchange or sign-out.
 * [OUTPUT]: Post-grant Connect peer exchange policy gate and atomic Connect device sign-out orchestration.
 * [POS]: Bottega's Connect peer access and sign-out logic, kept out of inherited auth modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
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
import * as Effect from "effect/Effect";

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
  readonly evaluate: () => Effect.Effect<
    ConnectPeerExchangeDecision,
    ServerAuthConnectDevicesError
  >;
  readonly clearSuperseded: () => Effect.Effect<void>;
}

/**
 * Builds the post-grant Connect peer access policy passed into `EnvironmentAuth`.
 * Adoption, refusal, and exact superseded-rule cleanup only run after `EnvironmentAuth` verifies
 * that the presented bootstrap credential belongs to Connect.
 */
export function connectPeerExchangePolicy(
  serverSettings: ServerSettingsService["Service"],
  peer: {
    readonly proofKeyThumbprint: string | undefined;
    readonly environmentId: string | undefined;
    readonly signInId: string | undefined;
  },
): ConnectPeerExchangePolicy {
  let supersededRule: SupersededSignedOutRule | null = null;

  const evaluate = Effect.fn("connectPeerAccess.evaluate")(
    function* () {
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
  serverAuth: EnvironmentAuth["Service"],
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
export const signOutConnectDeviceOnHost = Effect.fn("connectPeerAccess.signOutConnectDeviceOnHost")(
  function* (
    serverSettings: ServerSettingsService["Service"],
    serverAuth: EnvironmentAuth["Service"],
    currentProofKeyThumbprint: string | undefined,
    input: AuthSignOutConnectDeviceInput,
  ): Effect.fn.Return<
    AuthSignOutConnectDeviceResult,
    ServerAuthInternalError | ServerAuthForbiddenOperationError
  > {
    // Never accept an environmentId echoed back as a proofKeyThumbprint.
    let resolvedProofKey =
      input.proofKeyThumbprint && input.proofKeyThumbprint !== input.environmentId
        ? input.proofKeyThumbprint
        : undefined;
    let resolvedSignInId = input.signInId;

    const [devices, activeSessions, currentSettings] = yield* Effect.all([
      serverAuth.listConnectDevices(),
      serverAuth.listSessions(),
      serverSettings.getSettings.pipe(
        Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })),
      ),
    ]);

    const matchDevice = devices.find(
      (device) =>
        (resolvedProofKey !== undefined && device.proofKeyThumbprint === resolvedProofKey) ||
        (input.environmentId !== undefined && device.client?.environmentId === input.environmentId),
    );
    if (matchDevice) {
      resolvedProofKey ??= matchDevice.proofKeyThumbprint;
      resolvedSignInId ??= matchDevice.client?.signInId;
    }

    const connectSessions = activeSessions.filter(
      (session) => session.subject === CLOUD_CONNECT_SUBJECT,
    );
    const matchSession = connectSessions.find(
      (session) =>
        (resolvedProofKey !== undefined && session.proofKeyThumbprint === resolvedProofKey) ||
        (input.environmentId !== undefined &&
          session.client?.environmentId === input.environmentId),
    );
    if (matchSession) {
      resolvedProofKey ??= matchSession.proofKeyThumbprint;
      resolvedSignInId ??= matchSession.client?.signInId;
    }

    const matchDisconnected = currentSettings.disconnectedConnectDevices.find(
      (entry) =>
        (resolvedProofKey !== undefined && entry.key === resolvedProofKey) ||
        (input.key !== undefined && entry.key === input.key) ||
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
    const matchSignedOut = currentSettings.signedOutConnectDevices.find(
      (entry) =>
        (resolvedProofKey !== undefined && entry.key === resolvedProofKey) ||
        (input.key !== undefined && entry.key === input.key) ||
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

    // Revoke any incoming peer-link MCP sessions belonging to the signed-out computer even if
    // it is offline or never held a direct Connect DPoP client session on this host.
    let revokedPeerLinks = false;
    if (input.environmentId !== undefined) {
      const revokedPeerLinkResult = yield* revokePeerLinkSessionsOnHost(
        serverAuth,
        input.environmentId,
      );
      revokedPeerLinks = revokedPeerLinkResult.revokedCount > 0;
    }

    // Without a resolved Connect proof key we cannot record a signedOutConnectDevices rule;
    // return without touching blockedConnectPeers or disconnectedConnectDevices so an existing
    // disconnect is never accidentally cleared.
    if (resolvedProofKey === undefined) {
      return {
        revoked: revokedPeerLinks,
        ...(resolvedSignInId !== undefined ? { resolvedSignInId } : {}),
      };
    }

    // Commit the sign-out rule under the settings write lock BEFORE revoking live Connect sessions
    // so a still-signed-in device cannot race to mint a replacement session before the rule lands.
    yield* serverSettings
      .adoptSignedOutConnectSignIn({
        signOut: {
          ...(input.key !== undefined ? { key: input.key } : {}),
          proofKeyThumbprint: resolvedProofKey,
          ...(input.environmentId !== undefined ? { environmentId: input.environmentId } : {}),
          ...(resolvedSignInId !== undefined ? { signInId: resolvedSignInId } : {}),
        },
      })
      .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));

    const revoked = yield* serverAuth.revokeConnectDevice(resolvedProofKey, {
      connectSessionsOnly: true,
    });

    return {
      revoked: revoked || revokedPeerLinks,
      resolvedProofKeyThumbprint: resolvedProofKey,
      ...(resolvedSignInId !== undefined ? { resolvedSignInId } : {}),
    };
  },
);
