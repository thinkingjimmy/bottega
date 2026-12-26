/**
 * [INPUT]: Synthetic Connect machines, PeerLink summaries, AuthAccessSnapshots, and same-account Connect discovery maps.
 * [OUTPUT]: Unit tests for unified Connect delegation row resolution (Hosted Web without primary, offline server revocation, Desktop remote-to-remote incoming revocation, receiver reconciliation, and incomplete unlink reporting).
 * [POS]: Verifies pure delegation state and revocation rules shared by ConnectSettingsPage and ConnectDeviceDetailPanel.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AuthAccessSnapshot } from "@t3tools/contracts/auth";
import { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it, vi } from "vite-plus/test";
import * as features from "@t3tools/shared/bottegaFeatures";

import {
  extractIncomingPeerLinkSessionsFromSnapshot,
  resolveConnectDelegationDirection,
  resolveConnectDelegationRows,
  runConnectDelegationTurnOff,
  runConnectDisconnectDelegationCleanup,
  type ConnectDelegationMachineInfo,
} from "./connectDelegation.logic";

const NOW = DateTime.makeUnsafe("2026-12-12T00:00:00Z");
const envId = (id: string) => EnvironmentId.make(id);

function discovered(id: string) {
  return {
    environment: {
      environmentId: envId(id),
      label: id,
      endpoint: {
        providerKind: "cloudflare",
        httpBaseUrl: `https://${id}.relay.example.test`,
        wsBaseUrl: `wss://${id}.relay.example.test`,
      },
    } as never,
    availability: "online" as const,
    status: Option.none(),
    error: Option.none(),
  };
}

function makeMachine(
  id: string,
  overrides: Partial<ConnectDelegationMachineInfo> = {},
): ConnectDelegationMachineInfo {
  return {
    environmentId: envId(id),
    name: id,
    role: "computer",
    online: true,
    connected: true,
    compatible: true,
    pendingApproval: false,
    direction: "both",
    offersLinks: true,
    canWriteAccess: true,
    hasReachableUrls: true,
    ...overrides,
  };
}

function makeLink(
  environmentId: string,
  overrides: Partial<PeerLinkSummary> = {},
): PeerLinkSummary {
  return {
    environmentId: envId(environmentId),
    label: environmentId,
    urls: ["https://peer.example.test"],
    access: "approval-required",
    linkedAt: DateTime.makeUnsafe("2026-12-01T00:00:00Z"),
    expiresAt: DateTime.makeUnsafe("2027-02-01T00:00:00Z"),
    lastReachedAt: NOW,
    lastError: null,
    status: "reachable",
    ...overrides,
  };
}

describe("extractIncomingPeerLinkSessionsFromSnapshot", () => {
  it("groups active mcp-client bot sessions by linking computer environmentId and ignores regular sessions", () => {
    const miniId = envId("env-mini");
    const snapshot = {
      pairingLinks: [],
      clientSessions: [
        {
          sessionId: AuthSessionId.make("sess-peer-1"),
          subject: "mcp-client",
          method: "bearer-session-token",
          client: { label: "Bottega · Mac mini", deviceType: "bot", environmentId: miniId },
        },
        {
          sessionId: AuthSessionId.make("sess-connect"),
          subject: "cloud-connect",
          method: "bearer-session-token",
          client: { label: "Mac mini", deviceType: "desktop", environmentId: miniId },
        },
        {
          sessionId: AuthSessionId.make("sess-claude"),
          subject: "mcp-client",
          method: "bearer-session-token",
          client: { label: "Claude Desktop", deviceType: "bot" },
        },
      ],
    } as unknown as AuthAccessSnapshot;

    const map = extractIncomingPeerLinkSessionsFromSnapshot(snapshot);
    expect(map.get(miniId)).toEqual([AuthSessionId.make("sess-peer-1")]);
    expect(map.size).toBe(1);
  });
});

describe("resolveConnectDelegationDirection", () => {
  it("keeps explicit authorization available when retry is disabled", () => {
    const hidden = vi
      .spyOn(features, "isHidden")
      .mockImplementation((key) => key === "connect-delegation-retry");
    try {
      expect(
        resolveConnectDelegationDirection({
          link: makeLink("peer", { authorization: "unverified", status: "unreachable" }),
          now: NOW,
          canCreateLink: true,
          canUnlinkSource: true,
          receiverSessionsLoaded: false,
          receiverSessionIds: [],
          canRevokeAtReceiver: false,
        }),
      ).toMatchObject({ canRetry: false, canRenew: true });
    } finally {
      hidden.mockRestore();
    }
  });
  it.each([
    ["unresponsive", "unreachable", true],
    ["timeout", "unverified", true],
    ["unsupported", "unverified", true],
    ["forbidden", "forbidden", true],
    ["invalid", "invalid", false],
    ["revoked", "revoked", false],
    ["verified", "ready", false],
  ] as const)(
    "uses a %s result even without receiver access",
    (authorization, health, canRetry) => {
      const state = resolveConnectDelegationDirection({
        link: makeLink("env-host", {
          authorization,
          previousRevoked: false,
          lastError: "Old grant still active",
          status: authorization === "verified" ? "reachable" : "unreachable",
          access: "read-only",
        }),
        now: NOW,
        canCreateLink: false,
        canUnlinkSource: true,
        receiverSessionsLoaded: false,
        receiverSessionIds: [],
        canRevokeAtReceiver: false,
      });
      expect(state).toMatchObject({
        health,
        canRetry,
        canEnable: false,
        access: "read-only",
        revocationPending: true,
      });
    },
  );

  it("does not infer authorization or revocation from a descriptor or an empty session snapshot", () => {
    const link = makeLink("env-host", { status: "reachable", access: "auto" });

    const beforeLoad = resolveConnectDelegationDirection({
      link,
      now: NOW,
      canCreateLink: true,
      canUnlinkSource: true,
      receiverSessionsLoaded: false,
      receiverSessionIds: [],
      canRevokeAtReceiver: true,
    });
    expect(beforeLoad.health).toBe("unverified");

    const afterLoad = resolveConnectDelegationDirection({
      link,
      now: NOW,
      canCreateLink: true,
      canUnlinkSource: true,
      receiverSessionsLoaded: true,
      receiverSessionIds: [],
      canRevokeAtReceiver: true,
    });
    expect(afterLoad.health).toBe("unverified");
    expect(afterLoad.enabled).toBe(true);
    expect(afterLoad.canEnable).toBe(true);
    expect(afterLoad.canDisable).toBe(true);
  });
});

describe("resolveConnectDelegationRows", () => {
  it("allows an authenticated withdrawal of the last route without allowing a new grant", () => {
    const primary = makeMachine("host", { role: "host" });
    const selected = makeMachine("peer", { hasReachableUrls: false });
    const input = {
      primary,
      selected,
      peers: [selected],
      hostControllerOnly: false,
      now: NOW,
      sameAccountScope: {
        primarySameAccountId: primary.environmentId,
        connect: new Map([["peer", discovered("peer")]]),
      },
      primaryLinks: [makeLink("peer")],
      selectedLinks: [],
      incomingSessionsByHost: new Map(),
    };
    const first = (source: ConnectDelegationMachineInfo) =>
      resolveConnectDelegationRows({ ...input, primary: source }).find(
        (row) => row.relation === "host-to-peer",
      );
    expect(first(primary)?.state).toMatchObject({ canManageRoutes: true, canEnable: false });
    expect(first({ ...primary, canWriteAccess: false })?.state).toMatchObject({
      canManageRoutes: false,
    });
  });

  it("supports managing peer-to-peer delegation without a primary and reconciles peer-to-peer links against receiver snapshots", () => {
    const mini = makeMachine("env-mini", { name: "Mac mini" });
    const studio = makeMachine("env-studio", { name: "Studio Mac" });
    const connect = new Map([
      ["env-mini", discovered("env-mini")],
      ["env-studio", discovered("env-studio")],
    ]);

    // The source has confirmed the revocation.
    const rows = resolveConnectDelegationRows({
      selected: mini,
      primary: null,
      peers: [mini, studio],
      hostControllerOnly: true,
      now: NOW,
      sameAccountScope: { connect },
      primaryLinks: [],
      selectedLinks: [makeLink("env-studio", { status: "unreachable", authorization: "revoked" })],
      incomingSessionsByHost: new Map([[studio.environmentId, new Map()]]),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      relation: "peer-to-peer",
      sourceEnvironmentId: mini.environmentId,
      targetEnvironmentId: studio.environmentId,
      state: {
        enabled: true,
        health: "revoked",
        canEnable: true,
        canDisable: true,
      },
    });
  });

  it("reconciles primary-selected outgoing links against each peer receiver snapshot", () => {
    const primary = makeMachine("env-host", { name: "MacBook Pro", role: "host" });
    const mini = makeMachine("env-mini", { name: "Mac mini" });
    const connect = new Map([
      ["env-host", discovered("env-host")],
      ["env-mini", discovered("env-mini")],
    ]);

    const rows = resolveConnectDelegationRows({
      selected: primary,
      primary,
      peers: [mini],
      hostControllerOnly: false,
      now: NOW,
      sameAccountScope: { connect, primarySameAccountId: primary.environmentId },
      primaryLinks: [makeLink("env-mini", { status: "unreachable", authorization: "revoked" })],
      selectedLinks: [],
      incomingSessionsByHost: new Map([[mini.environmentId, new Map()]]),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.state.health).toBe("revoked");
  });

  it("surfaces incoming remote-to-remote bot sessions from an offline peer on Desktop with a primary and deduplicates existing rows", () => {
    const primary = makeMachine("env-host", { name: "MacBook Pro", role: "host" });
    const offlineRemoteA = makeMachine("env-remote-a", {
      name: "Offline Mac",
      online: false,
      connected: false,
      direction: "disconnected",
      offersLinks: false,
      canWriteAccess: false,
    });
    const onlineRemoteB = makeMachine("env-remote-b", { name: "Studio Mac" });
    const connect = new Map([
      ["env-host", discovered("env-host")],
      ["env-remote-b", discovered("env-remote-b")],
    ]);
    const hostBotSess = AuthSessionId.make("sess-host-to-b");
    const remoteABotSess = AuthSessionId.make("sess-a-to-b");

    const rows = resolveConnectDelegationRows({
      selected: onlineRemoteB,
      primary,
      peers: [offlineRemoteA, onlineRemoteB],
      hostControllerOnly: false,
      now: NOW,
      sameAccountScope: { connect, primarySameAccountId: primary.environmentId },
      primaryLinks: [makeLink("env-remote-b", { status: "reachable" })],
      selectedLinks: [],
      incomingSessionsByHost: new Map([
        [primary.environmentId, new Map()],
        [
          onlineRemoteB.environmentId,
          new Map([
            [primary.environmentId, [hostBotSess]],
            [offlineRemoteA.environmentId, [remoteABotSess]],
          ]),
        ],
      ]),
    });

    // primary -> B appears once (deduplicated), and offline remote A -> B is surfaced for revocation.
    const ids = rows.map((row) => row.id);
    expect(
      ids.filter((id) => id === `${primary.environmentId}->${onlineRemoteB.environmentId}`),
    ).toHaveLength(1);
    const offlineIncoming = rows.find(
      (row) => row.id === `${offlineRemoteA.environmentId}->${onlineRemoteB.environmentId}`,
    );
    expect(offlineIncoming).toMatchObject({
      relation: "peer-to-peer",
      sourceEnvironmentId: offlineRemoteA.environmentId,
      targetEnvironmentId: onlineRemoteB.environmentId,
      state: {
        enabled: true,
        health: "linked-offline",
        canDisable: true,
        revocableSessionIds: [remoteABotSess],
      },
    });
  });

  it("allows revoking incoming bot sessions from an offline server role independently of machine role", () => {
    const primary = makeMachine("env-host", { name: "MacBook Pro", role: "host" });
    const offlineServer = makeMachine("env-vps", {
      name: "Build VPS",
      role: "server",
      online: false,
      connected: false,
      direction: "disconnected",
      offersLinks: false,
      canWriteAccess: false,
    });
    const sessionId = AuthSessionId.make("sess-vps-bot");

    const rows = resolveConnectDelegationRows({
      selected: offlineServer,
      primary,
      peers: [offlineServer],
      hostControllerOnly: false,
      now: NOW,
      sameAccountScope: {
        connect: new Map([["env-host", discovered("env-host")]]),
        primarySameAccountId: primary.environmentId,
      },
      primaryLinks: [],
      selectedLinks: [],
      incomingSessionsByHost: new Map([
        [primary.environmentId, new Map([[offlineServer.environmentId, [sessionId]]])],
      ]),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      relation: "peer-to-host",
      sourceEnvironmentId: offlineServer.environmentId,
      targetEnvironmentId: primary.environmentId,
      state: {
        enabled: true,
        health: "linked-offline",
        canEnable: false,
        canDisable: true,
        revocableSessionIds: [sessionId],
      },
    });
  });

  it("blocks new link creation to direct-only non-account machines while preserving revocation of existing links", () => {
    const primary = makeMachine("env-host", { name: "MacBook Pro", role: "host" });
    const directOnly = makeMachine("env-other", {
      name: "Other Account Box",
      role: "computer",
    });
    const sameAccount = makeMachine("env-studio", { name: "Studio Mac", role: "computer" });
    const connect = new Map([
      ["env-host", discovered("env-host")],
      ["env-studio", discovered("env-studio")],
    ]);

    const unlinkedRows = resolveConnectDelegationRows({
      selected: directOnly,
      primary,
      peers: [directOnly, sameAccount],
      hostControllerOnly: false,
      now: NOW,
      sameAccountScope: { connect, primarySameAccountId: primary.environmentId },
      primaryLinks: [],
      selectedLinks: [],
      incomingSessionsByHost: new Map([
        [primary.environmentId, new Map()],
        [directOnly.environmentId, new Map()],
      ]),
    });
    expect(unlinkedRows).toEqual([]);

    const existingRows = resolveConnectDelegationRows({
      selected: directOnly,
      primary,
      peers: [directOnly, sameAccount],
      hostControllerOnly: false,
      now: NOW,
      sameAccountScope: { connect, primarySameAccountId: primary.environmentId },
      primaryLinks: [makeLink("env-other", { label: "Other Account Box" })],
      selectedLinks: [],
      incomingSessionsByHost: new Map([
        [primary.environmentId, new Map()],
        [directOnly.environmentId, new Map()],
      ]),
    });
    expect(existingRows).toHaveLength(1);
    expect(existingRows[0]?.state).toMatchObject({
      enabled: true,
      canEnable: false,
      canDisable: true,
    });
  });
});

describe("runConnectDisconnectDelegationCleanup & runConnectDelegationTurnOff", () => {
  it("unlinks idempotently and revokes host sessions by environment ID without waiting on client snapshots, and surfaces partial failures", async () => {
    const primaryId = envId("env-host");
    const serverId = envId("env-vps");
    const unlinks: Array<string> = [];
    const revokes: Array<string> = [];
    const disabled: Array<string> = [];

    const result = await runConnectDisconnectDelegationCleanup({
      primaryId,
      hostOffersLinks: true,
      canWritePrimaryAccess: true,
      device: {
        environmentId: serverId,
        role: "server",
        connected: true,
        hasEnvironmentEntry: true,
        offersLinks: true,
        canWriteAccess: true,
      },
      wantOutgoing: false,
      wantIncoming: false,
      hostSessionsLoaded: false,
      fallbackHostIncomingSessionIds: [],
      deviceSessionsLoaded: false,
      fallbackDeviceIncomingSessionIds: [],
      peerUnlink: async (env, target) => {
        unlinks.push(`${env}->${target}`);
        return { ok: true, removed: true, endedThere: false };
      },
      revokePeerLinkSessionsOnHost: async (hostEnv, sourceEnv) => {
        revokes.push(`${hostEnv}:${sourceEnv}`);
        return { ok: false, failure: new Error("host unreachable") };
      },
      revokeClientSession: async () => true,
      disableOutgoingEntry: async (id) => {
        disabled.push(id);
      },
    });

    expect(disabled).toEqual([serverId]);
    expect(unlinks).toEqual([`${serverId}->${primaryId}`, `${primaryId}->${serverId}`]);
    expect(revokes).toEqual([`${serverId}:${primaryId}`, `${primaryId}:${serverId}`]);
    expect(result.partialFailure).toBe(true);
  });

  it("reports incomplete revocation when unlink returns { removed: true, endedThere: false } and receiver cleanup cannot confirm revocation", async () => {
    const sourceId = envId("env-a");
    const targetId = envId("env-b");

    // Receiver is offline -> endedThere is false and receiver-side revoke cannot run -> partialFailure: true.
    const offlineTarget = await runConnectDelegationTurnOff({
      sourceEnvironmentId: sourceId,
      targetEnvironmentId: targetId,
      canUnlinkSource: true,
      canRevokeAtReceiver: false,
      receiverSessionsLoaded: false,
      fallbackReceiverSessionIds: [],
      peerUnlink: async () => ({ ok: true, removed: true, endedThere: false }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: true }),
      revokeClientSession: async () => true,
    });
    expect(offlineTarget.partialFailure).toBe(true);

    // Receiver is online and confirms host-side revocation -> partialFailure: false even when endedThere was false.
    const onlineTargetConfirmed = await runConnectDelegationTurnOff({
      sourceEnvironmentId: sourceId,
      targetEnvironmentId: targetId,
      canUnlinkSource: true,
      canRevokeAtReceiver: true,
      receiverSessionsLoaded: false,
      fallbackReceiverSessionIds: [],
      peerUnlink: async () => ({ ok: true, removed: true, endedThere: false }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: true }),
      revokeClientSession: async () => true,
    });
    expect(onlineTargetConfirmed.partialFailure).toBe(false);

    // Older host returns 404 for revokePeerLinkSessions and client has no loaded snapshot -> partialFailure: true.
    const olderHostUnloaded = await runConnectDelegationTurnOff({
      sourceEnvironmentId: sourceId,
      targetEnvironmentId: targetId,
      canUnlinkSource: true,
      canRevokeAtReceiver: true,
      receiverSessionsLoaded: false,
      fallbackReceiverSessionIds: [],
      peerUnlink: async () => ({ ok: true, removed: true, endedThere: false }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async () => true,
    });
    expect(olderHostUnloaded.partialFailure).toBe(true);
  });

  it("falls back to revoking loaded session IDs when a host predates /api/auth/peer-link-sessions/revoke (HTTP 404)", async () => {
    const primaryId = envId("env-host");
    const miniId = envId("env-mini");
    const sessId = AuthSessionId.make("sess-fallback-1");
    const revokedClients: Array<string> = [];

    const result = await runConnectDisconnectDelegationCleanup({
      primaryId,
      hostOffersLinks: true,
      canWritePrimaryAccess: true,
      device: {
        environmentId: miniId,
        role: "computer",
        connected: false,
        hasEnvironmentEntry: true,
        offersLinks: false,
        canWriteAccess: false,
      },
      wantOutgoing: false,
      wantIncoming: false,
      hostSessionsLoaded: true,
      fallbackHostIncomingSessionIds: [sessId],
      hostUnattributedBotSessionCount: 0,
      deviceSessionsLoaded: false,
      fallbackDeviceIncomingSessionIds: [],
      peerUnlink: async () => ({ ok: true, removed: false, endedThere: false }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async (_host, id) => {
        revokedClients.push(id);
        return true;
      },
      disableOutgoingEntry: async () => {},
    });

    expect(revokedClients).toEqual([sessId]);
    expect(result.partialFailure).toBe(false);
  });

  it("always revokes on a writable receiver before disconnecting even when the local link is already gone or its latest token ended there", async () => {
    const primaryId = envId("env-host");
    const miniId = envId("env-mini");
    const revokedPairs: Array<string> = [];

    const alreadyGone = await runConnectDisconnectDelegationCleanup({
      primaryId,
      hostOffersLinks: true,
      canWritePrimaryAccess: true,
      device: {
        environmentId: miniId,
        role: "computer",
        connected: true,
        hasEnvironmentEntry: true,
        offersLinks: true,
        canWriteAccess: true,
      },
      wantOutgoing: false,
      wantIncoming: true,
      hostSessionsLoaded: true,
      fallbackHostIncomingSessionIds: [],
      hostUnattributedBotSessionCount: 0,
      deviceSessionsLoaded: true,
      fallbackDeviceIncomingSessionIds: [],
      deviceUnattributedBotSessionCount: 0,
      peerUnlink: async () => ({ ok: true, removed: false, endedThere: false }),
      revokePeerLinkSessionsOnHost: async (hostEnv, sourceEnv) => {
        revokedPairs.push(`${hostEnv}:${sourceEnv}`);
        return { ok: true };
      },
      revokeClientSession: async () => true,
      disableOutgoingEntry: async () => {},
    });
    expect(revokedPairs).toEqual([`${miniId}:${primaryId}`]);
    expect(alreadyGone.partialFailure).toBe(false);

    // Even when peerUnlink returns endedThere: true, a receiver failure must surface partialFailure
    // so older grants on the receiver cannot survive silently.
    const olderGrantFailure = await runConnectDisconnectDelegationCleanup({
      primaryId,
      hostOffersLinks: true,
      canWritePrimaryAccess: true,
      device: {
        environmentId: miniId,
        role: "computer",
        connected: true,
        hasEnvironmentEntry: true,
        offersLinks: true,
        canWriteAccess: true,
      },
      wantOutgoing: false,
      wantIncoming: true,
      hostSessionsLoaded: true,
      fallbackHostIncomingSessionIds: [],
      hostUnattributedBotSessionCount: 0,
      deviceSessionsLoaded: true,
      fallbackDeviceIncomingSessionIds: [
        AuthSessionId.make("sess-old"),
        AuthSessionId.make("sess-current"),
      ],
      deviceUnattributedBotSessionCount: 0,
      peerUnlink: async () => ({ ok: true, removed: true, endedThere: true }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 500 } }),
      revokeClientSession: async () => true,
      disableOutgoingEntry: async () => {},
    });
    expect(olderGrantFailure.partialFailure).toBe(true);
  });

  it("requires receiver confirmation when turning off with multiple known grants or an older host omitting environmentId", async () => {
    const sourceId = envId("env-a");
    const targetId = envId("env-b");
    const sess1 = AuthSessionId.make("sess-1");
    const sess2 = AuthSessionId.make("sess-2");

    // Multiple known grants on receiver + endedThere: true + failing receiver revoke -> partialFailure: true.
    const multiGrantFailed = await runConnectDelegationTurnOff({
      sourceEnvironmentId: sourceId,
      targetEnvironmentId: targetId,
      canUnlinkSource: true,
      canRevokeAtReceiver: true,
      receiverSessionsLoaded: true,
      fallbackReceiverSessionIds: [sess1, sess2],
      receiverUnattributedBotSessionCount: 0,
      peerUnlink: async () => ({ ok: true, removed: true, endedThere: true }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async (_host, id) => id === sess1,
    });
    expect(multiGrantFailed.partialFailure).toBe(true);

    // Older host returns 404 with a loaded snapshot and empty attributable IDs while endedThere is false -> partialFailure: true.
    const olderHostLoadedEmpty = await runConnectDelegationTurnOff({
      sourceEnvironmentId: sourceId,
      targetEnvironmentId: targetId,
      canUnlinkSource: true,
      canRevokeAtReceiver: true,
      receiverSessionsLoaded: true,
      fallbackReceiverSessionIds: [],
      receiverUnattributedBotSessionCount: 1,
      peerUnlink: async () => ({ ok: true, removed: true, endedThere: false }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async () => true,
    });
    expect(olderHostLoadedEmpty.partialFailure).toBe(true);

    // Upgraded host returns 200 OK with unattributedRemaining: 1 while disconnecting an offline peer ->
    // sourceEndedThere is false, so uncertainty is preserved (partialFailure: true).
    const offlineDisconnectWithLegacySession = await runConnectDisconnectDelegationCleanup({
      primaryId: targetId,
      hostOffersLinks: true,
      canWritePrimaryAccess: true,
      device: {
        environmentId: sourceId,
        role: "computer",
        connected: false,
        hasEnvironmentEntry: true,
        offersLinks: false,
        canWriteAccess: false,
      },
      wantOutgoing: false,
      wantIncoming: false,
      hostSessionsLoaded: false,
      fallbackHostIncomingSessionIds: [],
      deviceSessionsLoaded: false,
      fallbackDeviceIncomingSessionIds: [],
      peerUnlink: async () => ({ ok: true, removed: false, endedThere: false }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: true, unattributedRemaining: 1 }),
      revokeClientSession: async () => true,
      disableOutgoingEntry: async () => {},
    });
    expect(offlineDisconnectWithLegacySession.partialFailure).toBe(true);
  });
});

it("keeps an interrupted outgoing removal pending when the receiver is unavailable", async () => {
  expect(
    await runConnectDelegationTurnOff({
      sourceEnvironmentId: EnvironmentId.make("source"),
      targetEnvironmentId: EnvironmentId.make("target"),
      canUnlinkSource: true,
      canRevokeAtReceiver: false,
      receiverSessionsLoaded: false,
      fallbackReceiverSessionIds: [],
      peerUnlink: async () => ({ ok: false, interrupted: true }),
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: "offline" }),
      revokeClientSession: async () => false,
    }),
  ).toEqual({ partialFailure: true });
});
