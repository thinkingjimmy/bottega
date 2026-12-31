/**
 * [INPUT]: multiColumnClosed.logic store and projection helpers with synthetic closed views, terminals, and panel states.
 * [OUTPUT]: Unit tests for history retention, resource identity, reopening, deletion, group scoping and terminal tracking.
 * [POS]: Unit coverage beside apps/web/src/bottega/panel/multiColumnClosed.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { describe, expect, it } from "vite-plus/test";

import { useClosedViewStore, type ClosedViewEntry } from "~/closedViewStore";
import { applyPreviewServerSnapshot } from "~/previewStateStore";
import {
  pullRequestSurface,
  useRightPanelStore,
  type ThreadRightPanelState,
} from "~/rightPanelStore";

import { forgetDeletedArtifact } from "./closedCardLifecycle";
import { closedResourceKey } from "./closedViewHistory";
import { forgetMissingFiles } from "./closedWorkspaceFiles";
import {
  __resetMultiColumnClosedTerminalStoreForTests,
  closedEntryIdsInScope,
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

const groupScope = new Set([THREAD_A, THREAD_B].map(scopedThreadKey));

function groupEntryIds(closedViews: ClosedViewEntry[], openResourceKeys?: ReadonlySet<string>) {
  return deriveMultiColumnClosedNonThreadItems({
    closedViews,
    closedTerminals: [],
    panelsByThreadKey: {},
    scopeThreadKeys: groupScope,
    openResourceKeys,
  }).map((item) => item.entry.id);
}

describe("multiColumnClosed.logic", () => {
  it("keeps older cards in their own thread through reload, even after many closes elsewhere", async () => {
    useClosedViewStore.setState({ entries: [] });
    const store = useClosedViewStore.getState();
    const original = store.remember({
      kind: "browser",
      threadRef: THREAD_A,
      snapshot: makeSnapshot("canvas", {
        url: "http://127.0.0.1:4321/a/art_retained12345",
        artifactItemId: "canvas",
      }),
    });
    for (let i = 0; i < 25; i++) {
      store.remember({
        kind: "browser",
        threadRef: THREAD_B,
        snapshot: makeSnapshot(`tab-${i}`, { url: `https://example.com/${i}` }),
      });
    }
    await useClosedViewStore.persist.rehydrate();
    const entries = useClosedViewStore.getState().entries;
    expect(entries).toHaveLength(26);
    expect(entries.at(-1)?.id).toBe(original);
    expect(entries[0]).toMatchObject({ snapshot: { tabId: "tab-24" } });
  });

  it("replaces an older close of the same canvas in its host but keeps other hosts and profiles", () => {
    useClosedViewStore.setState({ entries: [] });
    const store = useClosedViewStore.getState();
    const url = "http://127.0.0.1:4321/a/art_samecanvas123";
    const canvas = (tabId: string, panelHostThreadRef: typeof THREAD_A) =>
      store.remember({
        kind: "browser",
        threadRef: THREAD_A,
        panelHostThreadRef,
        snapshot: makeSnapshot(tabId, { url: `${url}#${tabId}`, artifactItemId: tabId }),
      });
    canvas("first", THREAD_A);
    const other = canvas("second", THREAD_B);
    const latest = canvas("third", THREAD_A);
    const tab = (tabId: string, profileId: string) =>
      store.remember({
        kind: "browser",
        threadRef: THREAD_A,
        snapshot: { ...makeSnapshot(tabId, { url: "https://example.com" }), profileId },
      });
    tab("one", "default");
    const work = tab("two", "work");
    const personal = tab("three", "default");
    const closedViews = useClosedViewStore.getState().entries;
    expect(closedViews.map((view) => view.id)).toEqual([personal, work, latest, other]);
    expect(groupEntryIds(closedViews)).toEqual([personal, work, latest]);
  });

  it.each([
    pullRequestSurface({ projectId: "project", repository: "org/repo", number: 42 }),
    {
      kind: "app",
      id: "app:project:editor",
      projectId: ProjectId.make("project"),
      appId: "editor",
      name: "Editor",
    },
    {
      kind: "issue",
      id: "issue:project:linear:scope:DEV-1",
      projectId: "project",
      tracker: "linear",
      scope: "scope",
      key: "DEV-1",
    },
  ] as const)(
    "merges shared $kind cards with implicit and explicit environments in the group",
    (surface) => {
      const explicit =
        surface.kind === "pull-request"
          ? pullRequestSurface({ ...surface, environmentId: ENV })
          : surface.kind === "issue"
            ? {
                ...surface,
                environmentId: ENV,
                id: `issue:${ENV}:project:linear:scope:DEV-1` as const,
              }
            : surface;
      const closedViews = [THREAD_A, THREAD_B, THREAD_OTHER].map((threadRef): ClosedViewEntry => ({
        kind: "panel-tab",
        id: threadRef.threadId,
        threadRef,
        surface: threadRef === THREAD_B ? explicit : surface,
      }));
      expect(groupEntryIds(closedViews)).toEqual([THREAD_A.threadId]);
      expect(
        closedEntryIdsInScope({ closedViews, scopeThreadKeys: groupScope, entry: closedViews[0]! }),
      ).toEqual([THREAD_A.threadId, THREAD_B.threadId]);
    },
  );

  it("shows the latest shared page even when the shortcut deferred its reopen", () => {
    const page = (threadRef: typeof THREAD_A, id: string, closedAt: number): ClosedViewEntry => ({
      kind: "browser",
      threadRef,
      id,
      closedAt,
      snapshot: makeSnapshot(id, { url: "https://example.com/docs" }),
    });
    const closedViews = [page(THREAD_A, "older", 1), page(THREAD_B, "deferred", 2)];
    expect(groupEntryIds(closedViews)).toEqual(["deferred"]);
    expect(closedViews[0]?.id).toBe("older");
  });

  it("hides a directly reopened page with a new tab ID across the group, only for its browser profile", () => {
    const snapshot = makeSnapshot("old", { url: "https://example.com/docs" });
    const page = { kind: "browser" as const, threadRef: THREAD_A, snapshot, id: "old" };
    const work = { ...page, id: "work", snapshot: { ...snapshot, profileId: "work" } };
    const open = closedResourceKey({
      ...page,
      threadRef: THREAD_B,
      snapshot: { ...snapshot, tabId: "new" },
    });
    expect(groupEntryIds([page, work], new Set([open]))).toEqual(["work"]);
  });

  it("clears a directly reopened canvas in its host even when the new preview has a different tab ID", () => {
    useClosedViewStore.setState({ entries: [] });
    const canvas = { url: "open-artifact://artifact/art_localdesign01", artifactItemId: "canvas" };
    const remember = (host: typeof THREAD_A) =>
      useClosedViewStore.getState().remember({
        kind: "browser",
        threadRef: THREAD_A,
        panelHostThreadRef: host,
        snapshot: makeSnapshot("old-tab", canvas),
      });
    const other = remember(THREAD_A);
    remember(THREAD_B);
    applyPreviewServerSnapshot(THREAD_A, makeSnapshot("new-tab", canvas));
    useRightPanelStore.getState().openBrowser(THREAD_B, "new-tab", THREAD_A);
    expect(useClosedViewStore.getState().entries.map((entry) => entry.id)).toEqual([other]);
  });

  it("clears deleted canvases in all hosts without touching the same ID on another machine", () => {
    useClosedViewStore.setState({ entries: [] });
    const id = "art_localdesign01";
    const other = scopeThreadRef(EnvironmentId.make("remote"), THREAD_A.threadId);
    for (const ref of [THREAD_A, THREAD_B, other]) {
      useClosedViewStore.getState().remember({
        kind: "browser",
        threadRef: ref,
        snapshot: makeSnapshot("design", {
          url: `open-artifact://artifact/${id}`,
          artifactItemId: "canvas",
        }),
      });
    }
    forgetDeletedArtifact(ENV, id);
    expect(useClosedViewStore.getState().entries.map((view) => view.threadRef)).toEqual([other]);
  });

  it("prunes missing files only from a complete listing in the matching checkout", () => {
    useClosedViewStore.setState({ entries: [] });
    const file = (path: string, threadRef = THREAD_A) =>
      useClosedViewStore.getState().remember({
        kind: "panel-tab",
        threadRef,
        surface: {
          id: `file:${path}`,
          kind: "file",
          relativePath: path,
          revealLine: null,
          revealRequestId: 0,
        },
      });
    file("src/removed.ts");
    file("src/old/child.ts");
    const present = file("src/present.ts");
    const outside = file("other/removed.ts");
    const otherCheckout = file("src/removed.ts", THREAD_B);
    const listing = { entries: [{ path: "src/present.ts", kind: "file" }] } as const;
    const root = (ref: typeof THREAD_A) => (ref === THREAD_A ? "/a" : "/b");
    forgetMissingFiles(ENV, "/a", "src", { ...listing, truncated: true }, root);
    expect(useClosedViewStore.getState().entries).toHaveLength(5);
    forgetMissingFiles(ENV, "/a", "src", { ...listing, truncated: false }, root);
    expect(useClosedViewStore.getState().entries.map((entry) => entry.id)).toEqual([
      otherCheckout,
      outside,
      present,
    ]);
  });

  it("forgets a directly reopened panel only in its host and removes deleted thread references", () => {
    useClosedViewStore.setState({ entries: [] });
    const panels = useRightPanelStore.getState();
    const store = useClosedViewStore.getState();
    const diff = { kind: "diff", id: "diff" } as const;
    store.remember({ kind: "panel-tab", threadRef: THREAD_A, surface: diff });
    const keep = store.remember({ kind: "panel-tab", threadRef: THREAD_B, surface: diff });
    panels.open(THREAD_A, "diff");
    expect(useClosedViewStore.getState().entries.map((view) => view.id)).toEqual([keep]);
    panels.closeSurface(THREAD_A, "diff");
    store.remember({
      kind: "panel-tab",
      threadRef: THREAD_B,
      surface: { kind: "thread", id: `thread:${THREAD_A.threadId}`, threadId: THREAD_A.threadId },
    });
    store.remember({
      kind: "browser",
      threadRef: THREAD_B,
      snapshot: {
        ...makeSnapshot("side-design", {
          url: "open-artifact://artifact/art_localdesign01",
          artifactItemId: "design",
        }),
        artifactThreadId: THREAD_A.threadId,
      },
    });
    panels.removeThread(THREAD_A);
    expect(useClosedViewStore.getState().entries.map((view) => view.id)).toEqual([keep]);
  });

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
    for (let i = 0; i < 21; i++) store.rememberTerminal(THREAD_B, `task ${i}`, 300 + i);
    const combined = deriveMultiColumnClosedNonThreadItems({
      closedViews: [
        {
          id: "diff",
          closedAt: 100,
          kind: "panel-tab",
          threadRef: THREAD_A,
          surface: { kind: "diff", id: "diff" },
        },
      ],
      closedTerminals: useMultiColumnClosedTerminalStore.getState().terminals,
      scopeThreadKeys: scopeKeys,
      panelsByThreadKey: {},
    });
    expect(combined.map((item) => item.category)).toEqual(["terminal", "diff"]);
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
      openResourceKeys: new Set([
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
      closedEntryIdsInScope({
        closedViews,
        scopeThreadKeys: scopeKeys,
        entry: closedByB,
      }),
    ).toEqual(["c-shared-b", "c-shared-a"]);
  });
});
