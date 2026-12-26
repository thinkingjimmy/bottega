/**
 * [INPUT]: Synthetic Connect discovery maps, linkable machines (including direct-only and multi-route machines), and linked-thread error/gate states.
 * [OUTPUT]: Behavioral tests for same-account Connect delegation filtering, mint-failure recovery, linked-thread pairing gating, and 403 linked_environments_off refusal mapping.
 * [POS]: Regression suite for Bottega Connect delegation boundaries across Web, Desktop, and Mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { PeerLinkThreadReadError } from "@t3tools/contracts/peerLink";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { linkableMachines, linkPairing } from "../linkRequest.ts";
import { linkedThreadFailure } from "../linkedThread.ts";
import type { RelayDiscoveredEnvironment } from "../relay/discovery.ts";
import {
  delegationRouteUpdate,
  connectHandoffLinkCandidates,
  filterLinkableMachinesForConnect,
  isReceiverRevocationConfirmed,
  resolveConnectLinkedThreadGate,
  revokePeerLinkSessionsWithFallback,
  shouldFallbackToManualCodeAfterMintFailure,
} from "./connectDelegation.ts";

const envId = (id: string) => EnvironmentId.make(id);

function discovered(id: string, label: string, url: string): RelayDiscoveredEnvironment {
  return {
    environment: {
      environmentId: envId(id),
      label,
      endpoint: {
        providerKind: "cloudflare",
        httpBaseUrl: url,
        wsBaseUrl: url.replace(/^https:/u, "wss:"),
      },
    } as never,
    availability: "online",
    status: Option.none(),
    error: Option.none(),
  };
}

function makeSavedEnvironment(input: {
  readonly id: string;
  readonly label: string;
  readonly directUrl?: string;
  readonly relayManaged?: boolean;
}) {
  return {
    environmentId: envId(input.id),
    label: input.label,
    relayManaged: input.relayManaged ?? false,
    connection: { phase: "connected" },
    serverConfig: {
      environment: {
        environmentId: envId(input.id),
        label: input.label,
        platform: { os: "darwin", arch: "arm64", machine: "mac" },
      },
      directEndpoints: input.directUrl ? [{ kind: "https", httpBaseUrl: input.directUrl }] : [],
    },
    entry: {
      enabled: true,
      target: {
        _tag: input.relayManaged ? "RelayConnectionTarget" : "DirectConnectionTarget",
        environmentId: envId(input.id),
        label: input.label,
        ...(input.directUrl ? { host: input.directUrl } : {}),
      },
      profile: input.directUrl
        ? Option.some({
            _tag: "BearerConnectionProfile",
            httpBaseUrl: input.directUrl,
          })
        : Option.none(),
      routes: [],
    },
  } as never;
}

describe("Bottega Connect same-account delegation eligibility", () => {
  it("excludes writable direct-only machines while allowing same-account machines with multiple routes and preserving existing links", () => {
    const sourceId = envId("env-macbook");
    const sameAccountMultiRouteId = envId("env-studio");
    const otherAccountDirectId = envId("env-other-direct");
    const legacyLinkedDirectId = envId("env-legacy-linked");

    const connect = new Map<string, RelayDiscoveredEnvironment>([
      [sourceId, discovered(sourceId, "MacBook", "https://macbook.relay.example.test")],
      [
        sameAccountMultiRouteId,
        discovered(sameAccountMultiRouteId, "Studio", "https://studio.relay.example.test"),
      ],
    ]);

    const machines = linkableMachines({
      environments: [
        makeSavedEnvironment({
          id: sameAccountMultiRouteId,
          label: "Studio",
          directUrl: "https://studio.lan.example.test",
          relayManaged: true,
        }),
        makeSavedEnvironment({
          id: otherAccountDirectId,
          label: "Other Account Box",
          directUrl: "https://other.example.test",
          relayManaged: false,
        }),
        makeSavedEnvironment({
          id: legacyLinkedDirectId,
          label: "Legacy Linked Box",
          directUrl: "https://legacy.example.test",
          relayManaged: false,
        }),
      ],
      threadEnvironmentId: sourceId,
      links: [{ environmentId: legacyLinkedDirectId, status: "reachable" }],
      connect,
    });

    // Handoff creation candidates include only same-account machines (preserving both direct + relay URLs),
    // never a writable direct-only machine outside Connect discovery.
    const handoffCandidates = connectHandoffLinkCandidates({
      sourceEnvironmentId: sourceId,
      machines,
      scope: { connect },
    });
    expect(handoffCandidates.map((m) => m.environmentId)).toEqual([sameAccountMultiRouteId]);
    expect(handoffCandidates[0]?.urls).toEqual([
      "https://studio.lan.example.test",
      "https://studio.relay.example.test",
    ]);

    // Link picker filtering keeps existing links (for use-existing / revocation) while hiding
    // unlinked direct-only machines outside Connect discovery.
    const pickerMachines = filterLinkableMachinesForConnect({
      sourceEnvironmentId: sourceId,
      machines,
      scope: { connect },
    });
    expect(pickerMachines.map((m) => m.environmentId)).toEqual([
      sameAccountMultiRouteId,
      legacyLinkedDirectId,
    ]);

    // A non-Connect source environment cannot auto-create new Connect links at all.
    expect(
      connectHandoffLinkCandidates({
        sourceEnvironmentId: otherAccountDirectId,
        machines,
        scope: { connect },
      }),
    ).toEqual([]);
  });
});

describe("Bottega Connect linked-thread pairing gate and refusal mapping", () => {
  it("gates linked-thread opening without requesting direct pairing when non-account pairing is hidden", () => {
    expect(
      resolveConnectLinkedThreadGate({
        environment: { enabled: true, connected: true },
        label: "Studio",
      }),
    ).toEqual({ kind: "already-connected" });

    expect(
      resolveConnectLinkedThreadGate({
        environment: { enabled: false, connected: false },
        label: "Studio",
      }),
    ).toEqual({ kind: "route-to-connect", label: "Studio" });

    expect(
      resolveConnectLinkedThreadGate({
        environment: null,
        label: "Studio",
      }),
    ).toEqual({ kind: "route-to-connect", label: "Studio" });
  });

  it("maps real 403 linked_environments_off rejected errors to Connect / policy recovery instead of Settings → Labs", () => {
    const error = new PeerLinkThreadReadError({
      reason: "rejected",
      label: "Studio",
      message:
        "Studio has linked environments turned off. If it runs an older Bottega version, update it or turn them on in its Settings → Labs.",
    });
    const mapped = linkedThreadFailure(error, { via: "MacBook", label: "Studio" });
    expect(mapped.title).toContain("Studio");
    expect(mapped.detail).toContain("Settings → Connect");
    expect(mapped.detail).not.toContain("Settings → Labs");
  });

  it("keeps automatic mint retry available after a transient mint failure when non-account pairing hides manual code entry", () => {
    const machine = {
      environmentId: envId("env-studio"),
      label: "Studio",
      machine: "mac" as const,
      connected: true,
      connectOnly: false,
      linked: false,
      saved: {
        enabled: true,
        connection: {
          phase: "connected" as const,
          error: null,
          traceId: null,
        },
      },
      urls: ["https://studio.relay.example.test"],
    };

    const nextMintFailed = shouldFallbackToManualCodeAfterMintFailure();
    expect(nextMintFailed).toBe(false);

    // Setting mintFailed: true would switch to manual mode (unreachable when non-account pairing is hidden).
    expect(
      linkPairing({
        machine,
        needsAddress: false,
        prepared: true,
        access: "granted",
        mintFailed: true,
        pasted: false,
        pasteChosen: false,
      }),
    ).toEqual({ kind: "manual", denied: false });

    // Keeping mintFailed false preserves automatic `mint` mode so the user can retry after a transient failure.
    const pairing = linkPairing({
      machine,
      needsAddress: false,
      prepared: true,
      access: "granted",
      mintFailed: nextMintFailed,
      pasted: false,
      pasteChosen: false,
    });
    expect(pairing).toEqual({ kind: "mint" });
  });

  it("revokes individual fallback sessions on HTTP 404 and fails closed on unloaded snapshots, unattributed legacy sessions, or failed multi-grant cleanup", async () => {
    const receiverId = envId("env-studio");
    const sourceId = envId("env-macbook");
    const sessionA = AuthSessionId.make("sess-a");
    const sessionB = AuthSessionId.make("sess-b");
    const revoked: Array<AuthSessionId> = [];

    const fallbackStatus = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: receiverId,
      sourceEnvironmentId: sourceId,
      receiverSessionsLoaded: true,
      fallbackSessionIds: [sessionA],
      unattributedBotSessionCount: 0,
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async (_hostId, sessionId) => {
        revoked.push(sessionId);
        return true;
      },
    });
    expect(fallbackStatus).toBe("confirmed");
    expect(revoked).toEqual([sessionA]);

    // Older host returns 404 with a loaded snapshot whose bot sessions omit client.environmentId ->
    // fallbackSessionIds is empty, so cleanup is unconfirmed when endedThere is false.
    const olderHostEmptyIds = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: receiverId,
      sourceEnvironmentId: sourceId,
      receiverSessionsLoaded: true,
      fallbackSessionIds: [],
      unattributedBotSessionCount: 1,
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async () => true,
    });
    expect(olderHostEmptyIds).toBe("unsupported-unconfirmed");
    expect(
      isReceiverRevocationConfirmed({
        status: olderHostEmptyIds,
        sourceEndedThere: false,
        sourceRemoved: true,
        receiverSessionsLoaded: true,
        fallbackSessionCount: 0,
        unattributedBotSessionCount: 1,
      }),
    ).toBe(false);

    // Unloaded snapshot on 404 fails closed even if endedThere is true.
    const unloaded404 = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: receiverId,
      sourceEnvironmentId: sourceId,
      receiverSessionsLoaded: false,
      fallbackSessionIds: [],
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 404 } }),
      revokeClientSession: async () => true,
    });
    expect(unloaded404).toBe("unsupported-unconfirmed");
    expect(
      isReceiverRevocationConfirmed({
        status: unloaded404,
        sourceEndedThere: true,
        sourceRemoved: true,
        receiverSessionsLoaded: false,
        fallbackSessionCount: 0,
      }),
    ).toBe(false);

    // Failed receiver revoke with multiple known grants is never suppressed by endedThere: true.
    const multiGrantFailed = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: receiverId,
      sourceEnvironmentId: sourceId,
      receiverSessionsLoaded: true,
      fallbackSessionIds: [sessionA, sessionB],
      unattributedBotSessionCount: 0,
      revokePeerLinkSessionsOnHost: async () => ({ ok: false, failure: { status: 500 } }),
      revokeClientSession: async () => true,
    });
    expect(multiGrantFailed).toBe("failed");
    expect(
      isReceiverRevocationConfirmed({
        status: multiGrantFailed,
        sourceEndedThere: true,
        sourceRemoved: true,
        receiverSessionsLoaded: true,
        fallbackSessionCount: 2,
        unattributedBotSessionCount: 0,
      }),
    ).toBe(false);

    // Upgraded host reports unattributedRemaining > 0 (pre-upgrade / legacy bot sessions without
    // client.environmentId): preserve uncertainty unless source-side revocation proved endedThere.
    const unattributedOnUpgradedHost = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: receiverId,
      sourceEnvironmentId: sourceId,
      receiverSessionsLoaded: false,
      fallbackSessionIds: [],
      revokePeerLinkSessionsOnHost: async () => ({ ok: true, unattributedRemaining: 1 }),
      revokeClientSession: async () => true,
    });
    expect(unattributedOnUpgradedHost).toBe("unattributed-remaining");
    expect(
      isReceiverRevocationConfirmed({
        status: unattributedOnUpgradedHost,
        sourceEndedThere: false,
        sourceRemoved: false,
        receiverSessionsLoaded: false,
        fallbackSessionCount: 0,
      }),
    ).toBe(false);
    expect(
      isReceiverRevocationConfirmed({
        status: unattributedOnUpgradedHost,
        sourceEndedThere: true,
        sourceRemoved: true,
        receiverSessionsLoaded: false,
        fallbackSessionCount: 0,
      }),
    ).toBe(true);
  });
});

describe("delegationRouteUpdate", () => {
  const source = envId("source");
  const target = envId("target");
  const scope = {
    connect: new Map([["target", discovered("target", "Target", "https://relay.example")]]),
    primarySameAccountId: source,
  };
  const input = {
    sourceEnvironmentId: source,
    scope,
    canManage: true,
    link: {
      environmentId: target,
      status: "reachable" as const,
      authorization: "verified" as const,
      urls: ["https://old.example"],
      routeRevision: "v1",
    },
    reportedUrls: [
      "https://new.example/path",
      "http://192.168.1.2",
      "http://localhost:3773",
      "https://relay.example",
    ],
  };
  it("refreshes only the advertised protected addresses of a managed peer", () => {
    expect(delegationRouteUpdate(input)).toEqual({
      environmentId: target,
      revision: "v1",
      urls: ["https://new.example", "https://relay.example"],
    });
    expect(delegationRouteUpdate({ ...input, reportedUrls: ["http://192.168.1.2"] })?.urls).toEqual(
      [],
    );
    expect(delegationRouteUpdate({ ...input, reportedUrls: ["https://old.example"] })).toBeNull();
    expect(
      delegationRouteUpdate({
        ...input,
        link: {
          ...input.link,
          urls: ["https://new.example"],
          candidateUrls: ["https://relay.example"],
        },
      }),
    ).toBeNull();
  });
  it("never treats missing discovery, an expired grant or insufficient permissions as an address change", () => {
    expect(delegationRouteUpdate({ ...input, reportedUrls: undefined })).toBeNull();
    expect(delegationRouteUpdate({ ...input, canManage: false })).toBeNull();
    expect(delegationRouteUpdate({ ...input, scope: { connect: new Map() } })).toBeNull();
    expect(
      delegationRouteUpdate({ ...input, link: { ...input.link, status: "expired" } }),
    ).toBeNull();
    expect(
      delegationRouteUpdate({ ...input, link: { ...input.link, authorization: "invalid" } }),
    ).toBeNull();
  });
});
