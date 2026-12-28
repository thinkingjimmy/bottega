/**
 * [INPUT]: multiColumnClosed.logic store and projection helpers with synthetic closed views, terminals, and panel states.
 * [OUTPUT]: Unit tests for closed non-thread scoping, deduplication, open-surface exclusion, group member filtering, and terminal tracking.
 * [POS]: Unit coverage beside apps/web/src/bottega/panel/multiColumnClosed.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { describe, expect, it } from "vite-plus/test";

import type { ClosedViewEntry } from "~/closedViewStore";
import type { ThreadRightPanelState } from "~/rightPanelStore";

import {
  __resetMultiColumnClosedTerminalStoreForTests,
  closedArtifactEntryIdsInScope,
  closedArtifactIdentityKey,
  deriveMultiColumnClosedNonThreadItems,
  useMultiColumnClosedTerminalStore,
} from "./multiColumnClosed.logic";

const ENV = EnvironmentId.make("env-local");
const THREAD_A = scopeThreadRef(ENV, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV, ThreadId.make("thread-b"));
const THREAD_OTHER = scopeThreadRef(ENV, ThreadId.make("thread-other"));

function makeSnapshot(
  tabId: string,
  options: { readonly url: string; readonly title?: string; readonly artifactItemId?: string },
): PreviewSessionSnapshot {
  return {
    threadId: THREAD_A.threadId,
    tabId,
    runtime: "server",
    ...(options.artifactItemId ? { artifactItemId: TurnItemId.make(options.artifactItemId) } : {}),
    navStatus: {
      _tag: "Success",
      url: options.url,
      title: options.title ?? tabId,
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-27T00:00:00.000Z",
  };
}

describe("multiColumnClosed.logic", () => {
  it("scopes closed non-thread views to the workspace, filters retained surfaces and group member threads, and classifies artifacts vs browsers", () => {
    const scopeKeys = new Set([scopedThreadKey(THREAD_A), scopedThreadKey(THREAD_B)]);
    const groupKeys = new Set([scopedThreadKey(THREAD_A), scopedThreadKey(THREAD_B)]);

    const closedViews: ClosedViewEntry[] = [
      {
        id: "c-art",
        kind: "browser",
        threadRef: THREAD_A,
        snapshot: makeSnapshot("tab-art", {
          url: "http://127.0.0.1:4321/a/art_abcdefghij1234",
          title: "Hero Redesign",
          artifactItemId: "item-1",
        }),
      },
      {
        id: "c-web",
        kind: "browser",
        threadRef: THREAD_B,
        snapshot: makeSnapshot("tab-web", {
          url: "http://localhost:4321/docs",
          title: "Docs",
        }),
      },
      {
        id: "c-diff-open",
        kind: "panel-tab",
        threadRef: THREAD_A,
        surface: { id: "diff", kind: "diff" },
      },
      {
        id: "c-files",
        kind: "panel-tab",
        threadRef: THREAD_A,
        surface: { id: "files", kind: "files" },
      },
      {
        id: "c-group-member-thread",
        kind: "panel-tab",
        threadRef: THREAD_A,
        surface: { id: `thread:${THREAD_B.threadId}`, kind: "thread", threadId: THREAD_B.threadId },
      },
      {
        id: "c-side-chat",
        kind: "panel-tab",
        threadRef: THREAD_A,
        surface: { id: "thread:side-1", kind: "thread", threadId: ThreadId.make("side-1") },
      },
      {
        id: "c-other-thread",
        kind: "panel-tab",
        threadRef: THREAD_OTHER,
        surface: { id: "diff", kind: "diff" },
      },
      {
        id: "c-app",
        kind: "panel-tab",
        threadRef: THREAD_B,
        surface: {
          id: "app:proj-1:base",
          kind: "app",
          projectId: ProjectId.make("proj-1"),
          appId: "base",
          name: "Base",
        },
      },
    ];

    const panelsByThreadKey: Record<string, ThreadRightPanelState> = {
      [scopedThreadKey(THREAD_A)]: {
        isOpen: true,
        activeSurfaceId: "diff",
        surfaces: [{ id: "diff", kind: "diff" }],
      },
    };

    const items = deriveMultiColumnClosedNonThreadItems({
      closedViews,
      closedTerminals: [],
      scopeThreadKeys: scopeKeys,
      groupMemberThreadKeys: groupKeys,
      panelsByThreadKey,
    });

    expect(items.map((item) => [item.id, item.category, item.statusKind])).toEqual([
      ["view:c-art", "artifact", "artifact-closed"],
      ["view:c-web", "browser", "browser-closed"],
      ["view:c-files", "files", "closed"],
      ["view:c-side-chat", "chat", "closed"],
      ["view:c-app", "app", "closed"],
    ]);
    expect(items[0]?.artifactId).toBe("art_abcdefghij1234");
    expect(items[1]?.hostLabel).toBe("localhost:4321");
  });

  it("tracks closed terminals and hides them while a terminal is open on the owning thread", () => {
    __resetMultiColumnClosedTerminalStoreForTests();
    const store = useMultiColumnClosedTerminalStore.getState();
    const id1 = store.rememberTerminal(THREAD_A, "pnpm dev", 100);
    store.rememberTerminal(THREAD_A, "pnpm dev", 200);
    expect(useMultiColumnClosedTerminalStore.getState().terminals).toHaveLength(1);
    expect(useMultiColumnClosedTerminalStore.getState().terminals[0]?.id).not.toBe(id1);

    const scopeKeys = new Set([scopedThreadKey(THREAD_A)]);
    const closedItems = deriveMultiColumnClosedNonThreadItems({
      closedViews: [],
      closedTerminals: useMultiColumnClosedTerminalStore.getState().terminals,
      scopeThreadKeys: scopeKeys,
      panelsByThreadKey: {},
    });
    expect(closedItems).toHaveLength(1);
    expect(closedItems[0]?.category).toBe("terminal");

    const hiddenWhileOpen = deriveMultiColumnClosedNonThreadItems({
      closedViews: [],
      closedTerminals: useMultiColumnClosedTerminalStore.getState().terminals,
      scopeThreadKeys: scopeKeys,
      panelsByThreadKey: {
        [scopedThreadKey(THREAD_A)]: {
          isOpen: true,
          activeSurfaceId: "terminal:t1",
          surfaces: [
            {
              id: "terminal:t1",
              kind: "terminal",
              resourceId: "t1",
              activeTerminalId: "t1",
              terminalIds: ["t1"],
            },
          ],
        },
      },
    });
    expect(hiddenWhileOpen).toEqual([]);
  });

  it("includes inherited artifacts closed from a fork via panelHostThreadRef and filters environment-scoped open artifacts", () => {
    const forkRef = scopeThreadRef(ENV, ThreadId.make("fork-1"));
    const forkScope = new Set([scopedThreadKey(forkRef)]);
    const inheritedArtifact: ClosedViewEntry = {
      id: "c-inherited",
      kind: "browser",
      threadRef: THREAD_OTHER,
      panelHostThreadRef: forkRef,
      snapshot: makeSnapshot("tab-inherited", {
        url: "http://127.0.0.1:4321/a/art_inherited12345",
        title: "Inherited Design",
        artifactItemId: "item-inherited",
      }),
    };

    const visibleInFork = deriveMultiColumnClosedNonThreadItems({
      closedViews: [inheritedArtifact],
      closedTerminals: [],
      scopeThreadKeys: forkScope,
      panelsByThreadKey: {},
    });
    expect(visibleInFork).toHaveLength(1);
    expect(visibleInFork[0]?.threadRef).toEqual(forkRef);
    expect(visibleInFork[0]?.artifactId).toBe("art_inherited12345");

    // Closing an inherited artifact in a fork must not leak into the original owner's Closed menu.
    const hiddenInOwner = deriveMultiColumnClosedNonThreadItems({
      closedViews: [inheritedArtifact],
      closedTerminals: [],
      scopeThreadKeys: new Set([scopedThreadKey(THREAD_OTHER)]),
      panelsByThreadKey: {},
    });
    expect(hiddenInOwner).toEqual([]);

    const filteredWhenOpenElsewhere = deriveMultiColumnClosedNonThreadItems({
      closedViews: [inheritedArtifact],
      closedTerminals: [],
      scopeThreadKeys: forkScope,
      panelsByThreadKey: {},
      openArtifactKeys: new Set([
        closedArtifactIdentityKey(ENV, "http://127.0.0.1:4321/a/art_inherited12345"),
      ]),
    });
    expect(filteredWhenOpenElsewhere).toEqual([]);
  });

  it("deduplicates the same artifact closed by multiple group members and collects all in-scope duplicate ids for reopen cleanup", () => {
    const scopeKeys = new Set([scopedThreadKey(THREAD_A), scopedThreadKey(THREAD_B)]);
    const sharedUrl = "http://127.0.0.1:4321/a/art_shared123456";
    const closedByB: ClosedViewEntry = {
      id: "c-shared-b",
      kind: "browser",
      threadRef: THREAD_B,
      snapshot: makeSnapshot("tab-shared-b", {
        url: sharedUrl,
        title: "Shared Canvas",
        artifactItemId: "item-shared-b",
      }),
    };
    const closedByA: ClosedViewEntry = {
      id: "c-shared-a",
      kind: "browser",
      threadRef: THREAD_A,
      snapshot: makeSnapshot("tab-shared-a", {
        url: `${sharedUrl}#page-2`,
        title: "Shared Canvas",
        artifactItemId: "item-shared-a",
      }),
    };
    const closedOutsideGroup: ClosedViewEntry = {
      id: "c-shared-other",
      kind: "browser",
      threadRef: THREAD_OTHER,
      snapshot: makeSnapshot("tab-shared-other", {
        url: sharedUrl,
        title: "Shared Canvas",
        artifactItemId: "item-shared-other",
      }),
    };
    const differentArtifact: ClosedViewEntry = {
      id: "c-other-art",
      kind: "browser",
      threadRef: THREAD_A,
      snapshot: makeSnapshot("tab-other-art", {
        url: "http://127.0.0.1:4321/a/art_different1234",
        title: "Other Canvas",
        artifactItemId: "item-other-art",
      }),
    };

    const closedViews = [closedByB, closedByA, closedOutsideGroup, differentArtifact];
    const items = deriveMultiColumnClosedNonThreadItems({
      closedViews,
      closedTerminals: [],
      scopeThreadKeys: scopeKeys,
      groupMemberThreadKeys: scopeKeys,
      panelsByThreadKey: {},
    });

    expect(items.map((item) => item.id)).toEqual(["view:c-shared-b", "view:c-other-art"]);
    expect(
      closedArtifactEntryIdsInScope({
        closedViews,
        scopeThreadKeys: scopeKeys,
        entry: closedByB,
      }),
    ).toEqual(["c-shared-b", "c-shared-a"]);
  });
});
