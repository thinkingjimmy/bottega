/**
 * [INPUT]: Synthetic RightPanelSurface arrays, preview snapshots, minimized IDs, and client settings.
 * [OUTPUT]: Checks card derivation, container grouping, quotas and reordering around shelved cards.
 * [POS]: Unit test suite beside apps/web/src/bottega/panel/multiColumnDeck.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import {
  DEFAULT_CLIENT_SETTINGS,
  resolveDesktopWorkspaceLayout,
} from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

import {
  canRevealMultiColumnCard,
  deriveMultiColumnDeck,
  explicitUserRevealedColumnId,
  reorderMultiColumnColumnIds,
  surfaceIdsInColumnOrder,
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

    const columns = ["chat", ...deck.visibleCards.map((card) => card.id)];
    const next = reorderMultiColumnColumnIds(columns, "container:files", "chat")!;
    expect(next).toEqual(["container:files", "chat", "browser:web-1", "diff"]);
    const orderedIds = surfaceIdsInColumnOrder(surfaces, deck.visibleCards, next);
    expect(orderedIds).toEqual(["file:a.ts", "file:b.ts", "browser:web-1", "diff"]);

    const byId = new Map<string, RightPanelSurface>(surfaces.map((entry) => [entry.id, entry]));
    const nextSurfaces = orderedIds.map((id) => byId.get(id)!);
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

    // Moving two visible cards around a shelved Files card keeps its original slot.
    const reordered = reorderMultiColumnColumnIds(
      ["chat", "browser:web-1", "diff"],
      "diff",
      "browser:web-1",
      columns,
    );
    expect(reordered).toEqual(["chat", "diff", "container:files", "browser:web-1"]);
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

  it("keeps shelfActive always on in group mode, keeps ownership of side chats, and reorders column IDs", () => {
    const emptyGroupDeck = deriveMultiColumnDeck({
      surfaces: [],
      minimizedSurfaceIds: [],
      activeSurfaceId: null,
      rightPanelOpen: false,
      groupMode: true,
      previewSessions: {},
    });
    expect(emptyGroupDeck.shelfActive).toBe(true);
    expect(emptyGroupDeck.visibleCards).toEqual([]);
    expect(emptyGroupDeck.minimizedCards).toEqual([]);

    const groupDeck = deriveMultiColumnDeck({
      surfaces: [
        { id: "thread:side-1", kind: "thread", threadId: ThreadId.make("side-1") },
        { id: "diff", kind: "diff" },
      ],
      minimizedSurfaceIds: ["diff"],
      activeSurfaceId: "thread:side-1",
      rightPanelOpen: true,
      groupMode: true,
      previewSessions: {},
      sideChatThreadIds: new Set(["side-1"]),
    });
    expect(groupDeck.allCards.map((card) => [card.id, card.category])).toEqual([
      ["thread:side-1", "chat"],
      ["diff", "diff"],
    ]);
    expect(groupDeck.minimizedCards.map((card) => card.id)).toEqual(["diff"]);
    expect(reorderMultiColumnColumnIds(["chat", "thread:peer-1", "diff"], "chat", "diff")).toEqual([
      "thread:peer-1",
      "diff",
      "chat",
    ]);
    expect(reorderMultiColumnColumnIds(["chat", "diff"], "chat", "chat")).toBeNull();
  });

  it("distinguishes explicit user reveals from background arrivals, closes, minimizes, and metadata edits", () => {
    const diffSurface: RightPanelSurface = { id: "diff", kind: "diff" };
    const fileSurface: RightPanelSurface = {
      id: "file:src/a.ts",
      kind: "file",
      relativePath: "src/a.ts",
      revealLine: null,
      revealRequestId: 1,
    };
    const deviceSurface: RightPanelSurface = {
      id: "device:h1:d1",
      kind: "device",
      target: { hostId: "h1", deviceId: "d1", platform: "ios", name: "iPhone" },
      title: "iPhone",
    };
    const baseOpen: ThreadRightPanelState = {
      isOpen: true,
      activeSurfaceId: "diff",
      surfaces: [diffSurface],
    };

    // Explicit open/reopen/file reveal returns the target card ID.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 0,
        nextUserActionRevision: 1,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: baseOpen,
        nextPanel: {
          isOpen: true,
          activeSurfaceId: "file:src/a.ts",
          surfaces: [diffSurface, fileSurface],
        },
      }),
    ).toBe("container:files");

    // Re-opening/focusing an already-active surface still returns its card ID (e.g. Diff hidden behind maximized Chat).
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 2,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: baseOpen,
        nextPanel: { ...baseOpen },
        columnIdForCard: (cardId) => `group-tool:env%3Aa:${cardId}`,
      }),
    ).toBe("group-tool:env%3Aa:diff");

    // Automatic/background arrival (userActionRevision unchanged) returns null.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 1,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: baseOpen,
        nextPanel: {
          isOpen: true,
          activeSurfaceId: "file:src/a.ts",
          surfaces: [diffSurface, fileSurface],
        },
      }),
    ).toBeNull();

    // markUserAction (same panel reference) returns null.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 2,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: baseOpen,
        nextPanel: baseOpen,
      }),
    ).toBeNull();

    // Explicit close action (closeRevision incremented) returns null.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 2,
        prevCloseRevision: 0,
        nextCloseRevision: 1,
        prevPanel: {
          isOpen: true,
          activeSurfaceId: "file:src/a.ts",
          surfaces: [diffSurface, fileSurface],
        },
        nextPanel: baseOpen,
      }),
    ).toBeNull();

    // minimizeSurfaces (same surfaces reference, minimized set grew) returns null.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 2,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: baseOpen,
        nextPanel: { ...baseOpen, activeSurfaceId: null, minimizedSurfaceIds: ["diff"] },
      }),
    ).toBeNull();

    // Quota-blocked open (minimized set grew while activeSurfaceId stayed unchanged) returns null.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 2,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: baseOpen,
        nextPanel: {
          isOpen: true,
          activeSurfaceId: "diff",
          surfaces: [diffSurface, { id: "browser:web-3", kind: "preview", resourceId: "web-3" }],
          minimizedSurfaceIds: ["browser:web-3"],
        },
      }),
    ).toBeNull();

    // In-place renameDevice returns null.
    expect(
      explicitUserRevealedColumnId({
        prevUserActionRevision: 1,
        nextUserActionRevision: 2,
        prevCloseRevision: 0,
        nextCloseRevision: 0,
        prevPanel: { isOpen: true, activeSurfaceId: "device:h1:d1", surfaces: [deviceSurface] },
        nextPanel: {
          isOpen: true,
          activeSurfaceId: "device:h1:d1",
          surfaces: [{ ...deviceSurface, title: "Work iPhone" }],
        },
      }),
    ).toBeNull();
  });
});
