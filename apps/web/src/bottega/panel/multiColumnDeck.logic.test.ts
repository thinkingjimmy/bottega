/**
 * [INPUT]: Synthetic RightPanelSurface arrays, preview snapshots, minimized IDs, and client settings.
 * [OUTPUT]: Unit tests for multi-column card derivation, container collapsing, quotas, reordering, and mutually exclusive layout resolution.
 * [POS]: Unit test suite beside apps/web/src/bottega/panel/multiColumnDeck.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ProjectId,
  ThreadId,
  TurnItemId,
  resolveDesktopWorkspaceLayout,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { RightPanelSurface } from "~/rightPanelStore";

import {
  canRevealMultiColumnCard,
  deriveMultiColumnDeck,
  reorderMultiColumnColumnIds,
  reorderMultiColumnSurfaces,
  resolveAddMenuState,
} from "./multiColumnDeck.logic";

function previewSnapshot(
  tabId: string,
  options: {
    readonly artifactItemId?: string;
    readonly url?: string;
    readonly title?: string;
  } = {},
): PreviewSessionSnapshot {
  return {
    threadId: ThreadId.make("parent-thread"),
    tabId,
    runtime: "server",
    ...(options.artifactItemId ? { artifactItemId: TurnItemId.make(options.artifactItemId) } : {}),
    navStatus: {
      _tag: "Success",
      url: options.url ?? `https://example.com/${tabId}`,
      title: options.title ?? tabId,
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
}

describe("resolveDesktopWorkspaceLayout", () => {
  it("resolves mutually exclusive layouts and preserves legacy topTabBarEnabled", () => {
    expect(resolveDesktopWorkspaceLayout(DEFAULT_CLIENT_SETTINGS)).toBe("default");
    expect(
      resolveDesktopWorkspaceLayout({
        desktopWorkspaceLayout: "default",
        topTabBarEnabled: true,
      }),
    ).toBe("top-tab-bar");
    expect(
      resolveDesktopWorkspaceLayout({
        desktopWorkspaceLayout: "top-tab-bar",
        topTabBarEnabled: false,
      }),
    ).toBe("top-tab-bar");
    expect(
      resolveDesktopWorkspaceLayout({
        desktopWorkspaceLayout: "multi-column",
        topTabBarEnabled: true,
      }),
    ).toBe("multi-column");
  });
});

describe("multiColumnDeck.logic", () => {
  it("collapses singleton container surfaces while keeping entity cards separate", () => {
    const surfaces: RightPanelSurface[] = [
      { id: "thread:side-1", kind: "thread", threadId: ThreadId.make("side-1") },
      { id: "thread:side-2", kind: "thread", threadId: ThreadId.make("side-2") },
      {
        id: "file:src/a.ts",
        kind: "file",
        relativePath: "src/a.ts",
        revealLine: null,
        revealRequestId: 1,
      },
      {
        id: "file:src/b.ts",
        kind: "file",
        relativePath: "src/b.ts",
        revealLine: null,
        revealRequestId: 2,
      },
      { id: "browser:art-1", kind: "preview", resourceId: "art-1" },
      { id: "browser:web-1", kind: "preview", resourceId: "web-1" },
      {
        id: "app:p1:base",
        kind: "app",
        projectId: ProjectId.make("p1"),
        appId: "base",
        name: "Base",
      },
      { id: "diff", kind: "diff" },
    ];
    const previewSessions = {
      "art-1": previewSnapshot("art-1", { artifactItemId: "item-1", title: "Checkout" }),
      "web-1": previewSnapshot("web-1", { url: "https://getbottega.app", title: "Bottega" }),
    };

    const deck = deriveMultiColumnDeck({
      surfaces,
      minimizedSurfaceIds: [],
      activeSurfaceId: "file:src/a.ts",
      previewSessions,
      sideChatThreadIds: new Set(["side-1", "side-2"]),
    });

    expect(deck.shelfActive).toBe(true);
    expect(deck.minimizedCards).toEqual([]);
    expect(deck.visibleCards.map((card) => [card.id, card.category, card.surface.id])).toEqual([
      ["thread:side-1", "chat", "thread:side-1"],
      ["thread:side-2", "chat", "thread:side-2"],
      ["container:files", "files", "file:src/a.ts"],
      ["browser:art-1", "artifact", "browser:art-1"],
      ["browser:web-1", "browser", "browser:web-1"],
      ["app:p1:base", "app", "app:p1:base"],
      ["diff", "diff", "diff"],
    ]);
    expect(deck.visibleCards[2]?.surfaceIds).toEqual(["file:src/a.ts", "file:src/b.ts"]);
    expect(deck.visibleCards[2]?.surfaces.map((entry) => entry.id)).toEqual([
      "file:src/a.ts",
      "file:src/b.ts",
    ]);

    // Focusing another card preserves the container's previously selected child instead of snapping back to the last file.
    const afterFocusDiff = deriveMultiColumnDeck({
      surfaces,
      minimizedSurfaceIds: [],
      selectedSurfaceIdByContainer: { "container:files": "file:src/a.ts" },
      activeSurfaceId: "diff",
      previewSessions,
      sideChatThreadIds: new Set(["side-1", "side-2"]),
    });
    expect(afterFocusDiff.visibleCards[2]?.surface.id).toBe("file:src/a.ts");
  });

  it("enforces the same visible quota across add, restore after refilling, and collapsed retained panels", () => {
    const surfaces: RightPanelSurface[] = [
      { id: "thread:s1", kind: "thread", threadId: ThreadId.make("s1") },
      { id: "thread:s2", kind: "thread", threadId: ThreadId.make("s2") },
      { id: "thread:s3", kind: "thread", threadId: ThreadId.make("s3") },
      { id: "browser:art-1", kind: "preview", resourceId: "art-1" },
      { id: "browser:art-2", kind: "preview", resourceId: "art-2" },
      { id: "browser:web-1", kind: "preview", resourceId: "web-1" },
      { id: "browser:web-2", kind: "preview", resourceId: "web-2" },
      { id: "diff", kind: "diff" },
    ];
    const previewSessions = {
      "art-1": previewSnapshot("art-1", { artifactItemId: "item-1" }),
      "art-2": previewSnapshot("art-2", { artifactItemId: "item-2" }),
      "web-1": previewSnapshot("web-1"),
      "web-2": previewSnapshot("web-2"),
      "web-3": previewSnapshot("web-3"),
    };

    const fullDeck = deriveMultiColumnDeck({
      surfaces,
      minimizedSurfaceIds: ["diff", "thread:s2"],
      activeSurfaceId: "browser:art-1",
      previewSessions,
      sideChatThreadIds: new Set(["s1", "s2", "s3"]),
    });

    expect(fullDeck.minimizedCards.map((card) => card.id)).toEqual(["diff", "thread:s2"]);
    const fullMenu = resolveAddMenuState(fullDeck);
    expect(fullMenu.chat).toMatchObject({
      visibleCount: 2,
      minimizedCount: 1,
      limit: null,
      canAddNew: true,
    });
    expect(fullMenu.artifact).toMatchObject({ visibleCount: 2, limit: 2, canAddNew: false });
    expect(fullMenu.browser).toMatchObject({ visibleCount: 2, limit: 2, canAddNew: false });
    expect(fullMenu.diff.state).toBe("minimized");

    // Minimizing web-1 frees a slot; refilling with web-3 blocks restoring web-1.
    const refilledDeck = deriveMultiColumnDeck({
      surfaces: [...surfaces, { id: "browser:web-3", kind: "preview", resourceId: "web-3" }],
      minimizedSurfaceIds: ["browser:web-1"],
      activeSurfaceId: "browser:web-3",
      previewSessions,
      sideChatThreadIds: new Set(["s1", "s2", "s3"]),
    });
    expect(canRevealMultiColumnCard(refilledDeck, "browser")).toEqual({
      allowed: false,
      visibleCount: 2,
      limit: 2,
    });

    // Collapsing the workspace still counts retained non-minimized surfaces against quotas.
    const collapsedDeck = deriveMultiColumnDeck({
      surfaces,
      minimizedSurfaceIds: [],
      activeSurfaceId: "browser:web-1",
      rightPanelOpen: false,
      previewSessions,
      sideChatThreadIds: new Set(["s1", "s2", "s3"]),
    });
    expect(collapsedDeck.visibleCards).toEqual([]);
    expect(collapsedDeck.collapsedWithRetained).toBe(true);
    expect(resolveAddMenuState(collapsedDeck).browser).toMatchObject({
      visibleCount: 2,
      limit: 2,
      canAddNew: false,
    });

    // An open PR detail card inside container:pull-requests must not mark Linked items as already open.
    const prDetailOnlyDeck = deriveMultiColumnDeck({
      surfaces: [
        {
          id: "pull-request:env-1:proj-1:github.com:acme/bottega#42",
          kind: "pull-request",
          projectId: "proj-1" as never,
          repository: "acme/bottega",
          number: 42,
        },
      ],
      minimizedSurfaceIds: [],
      activeSurfaceId: "pull-request:env-1:proj-1:github.com:acme/bottega#42",
      previewSessions: {},
    });
    expect(resolveAddMenuState(prDetailOnlyDeck).pullRequests).toEqual({
      state: "none",
      card: null,
    });
  });

  it("reorders visible cards accurately even when container children are interleaved", () => {
    const surfaces: RightPanelSurface[] = [
      { id: "browser:web-1", kind: "preview", resourceId: "web-1" },
      { id: "file:a.ts", kind: "file", relativePath: "a.ts", revealLine: null, revealRequestId: 1 },
      { id: "diff", kind: "diff" },
      { id: "file:b.ts", kind: "file", relativePath: "b.ts", revealLine: null, revealRequestId: 2 },
    ];
    const previewSessions = { "web-1": previewSnapshot("web-1") };
    const deck = deriveMultiColumnDeck({
      surfaces,
      minimizedSurfaceIds: [],
      activeSurfaceId: "browser:web-1",
      previewSessions,
    });
    expect(deck.visibleCards.map((card) => card.id)).toEqual([
      "browser:web-1",
      "container:files",
      "diff",
    ]);

    const orderedIds = reorderMultiColumnSurfaces(
      surfaces,
      deck.visibleCards,
      "browser:web-1",
      "container:files",
    );
    expect(orderedIds).toEqual(["file:a.ts", "file:b.ts", "browser:web-1", "diff"]);

    const byId = new Map<string, RightPanelSurface>(surfaces.map((entry) => [entry.id, entry]));
    const nextSurfaces = orderedIds!.map((id) => byId.get(id)!);
    const rederived = deriveMultiColumnDeck({
      surfaces: nextSurfaces,
      minimizedSurfaceIds: [],
      activeSurfaceId: "browser:web-1",
      previewSessions,
    });
    expect(rederived.visibleCards.map((card) => card.id)).toEqual([
      "container:files",
      "browser:web-1",
      "diff",
    ]);
    expect(reorderMultiColumnSurfaces(surfaces, deck.visibleCards, "diff", "diff")).toBeNull();
  });

  it("exposes all cards, keeps inactive Apps mounted, and disables quotas in compact sheet mode", () => {
    const surfaces: RightPanelSurface[] = [
      { id: "browser:web-1", kind: "preview", resourceId: "web-1" },
      { id: "browser:web-2", kind: "preview", resourceId: "web-2" },
      { id: "browser:web-3", kind: "preview", resourceId: "web-3" },
      {
        id: "app:project-1:ledger",
        kind: "app",
        projectId: ProjectId.make("project-1"),
        appId: "ledger",
        name: "Ledger",
      },
    ];
    const previewSessions = {
      "web-1": previewSnapshot("web-1"),
      "web-2": previewSnapshot("web-2"),
      "web-3": previewSnapshot("web-3"),
    };

    const sheetDeck = deriveMultiColumnDeck({
      surfaces,
      minimizedSurfaceIds: ["browser:web-1"],
      activeSurfaceId: "browser:web-2",
      rightPanelOpen: true,
      compactSheet: true,
      previewSessions,
    });
    expect(sheetDeck.shelfActive).toBe(false);
    expect(sheetDeck.allCards.map((card) => card.id)).toEqual([
      "browser:web-1",
      "browser:web-2",
      "browser:web-3",
      "app:project-1:ledger",
    ]);
    expect(sheetDeck.visibleCards.map((card) => card.id)).toEqual(["browser:web-2"]);
    expect(sheetDeck.mountedCards).toEqual([
      expect.objectContaining({
        card: expect.objectContaining({ id: "browser:web-2" }),
        hidden: false,
      }),
      expect.objectContaining({
        card: expect.objectContaining({ id: "app:project-1:ledger" }),
        hidden: true,
      }),
    ]);

    const menuWithoutQuotas = resolveAddMenuState(sheetDeck, { enforceQuotas: false });
    expect(menuWithoutQuotas.browser).toMatchObject({ limit: null, canAddNew: true });
    expect(menuWithoutQuotas.app).toMatchObject({ limit: null, canAddNew: true });
    expect(menuWithoutQuotas.device).toMatchObject({ limit: null, canAddNew: true });
  });

  it("keeps shelfActive always on in group mode, classifies group-thread cards separately, and reorders column IDs", () => {
    const envId = EnvironmentId.make("env-1");
    const emptyGroupDeck = deriveMultiColumnDeck({
      surfaces: [],
      minimizedSurfaceIds: [],
      activeSurfaceId: null,
      rightPanelOpen: false,
      groupMode: true,
      activeEnvironmentId: envId,
      previewSessions: {},
    });
    expect(emptyGroupDeck.shelfActive).toBe(true);
    expect(emptyGroupDeck.visibleCards).toEqual([]);
    expect(emptyGroupDeck.minimizedCards).toEqual([]);

    const groupDeck = deriveMultiColumnDeck({
      surfaces: [
        { id: "thread:peer-1", kind: "thread", threadId: ThreadId.make("peer-1"), groupPeer: true },
        { id: "thread:side-1", kind: "thread", threadId: ThreadId.make("side-1") },
        { id: "diff", kind: "diff" },
      ],
      minimizedSurfaceIds: ["thread:peer-1", "diff"],
      activeSurfaceId: "thread:side-1",
      rightPanelOpen: true,
      groupMode: true,
      groupMemberThreadKeys: new Set(["env-1:peer-1"]),
      activeEnvironmentId: envId,
      previewSessions: {},
      sideChatThreadIds: new Set(["side-1"]),
    });
    expect(groupDeck.allCards.map((card) => [card.id, card.category])).toEqual([
      ["thread:peer-1", "group-thread"],
      ["thread:side-1", "chat"],
      ["diff", "diff"],
    ]);
    // Group threads stay off the right-side minimized tool dock.
    expect(groupDeck.minimizedCards.map((card) => card.id)).toEqual(["diff"]);
    expect(canRevealMultiColumnCard(groupDeck, "group-thread")).toEqual({
      allowed: true,
      visibleCount: 0,
      limit: null,
    });

    expect(reorderMultiColumnColumnIds(["chat", "thread:peer-1", "diff"], "chat", "diff")).toEqual([
      "thread:peer-1",
      "diff",
      "chat",
    ]);
    expect(reorderMultiColumnColumnIds(["chat", "diff"], "chat", "chat")).toBeNull();
  });
});
