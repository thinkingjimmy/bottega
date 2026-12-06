import { describe, expect, it } from "vite-plus/test";

import {
  TOP_TAB_GROUP_VISIBLE_LIMIT,
  buildTopTabBarModel,
  resolveNextTabKeyAfterSettle,
  resolveProjectGroupTabs,
  summarizeThreadsAttention,
  type TopTabAttentionKind,
} from "./topTabBar.logic";

interface FakeThread {
  readonly key: string;
  readonly status?: TopTabAttentionKind;
}

const keyOf = (thread: FakeThread) => thread.key;
const classify = (thread: FakeThread): TopTabAttentionKind => thread.status ?? "idle";

describe("resolveProjectGroupTabs", () => {
  const threads: FakeThread[] = [
    { key: "t1" },
    { key: "t2" },
    { key: "t3" },
    { key: "t4" },
    { key: "t5" },
  ];

  it("folds every thread into hiddenThreads when the project group is collapsed", () => {
    const result = resolveProjectGroupTabs({
      threads,
      collapsed: true,
      keyOf,
      activeThreadKey: "t2",
    });

    expect(result.visibleThreads).toEqual([]);
    expect(result.hiddenThreads).toEqual(threads);
    expect(result.hasActiveThread).toBe(true);
  });

  it("caps expanded groups at the visible limit and folds the tail", () => {
    const result = resolveProjectGroupTabs({
      threads,
      collapsed: false,
      keyOf,
      activeThreadKey: "t1",
    });

    expect(result.visibleThreads.map(keyOf)).toEqual(["t1", "t2", "t3"]);
    expect(result.hiddenThreads.map(keyOf)).toEqual(["t4", "t5"]);
    expect(result.visibleThreads).toHaveLength(TOP_TAB_GROUP_VISIBLE_LIMIT);
    expect(result.hasActiveThread).toBe(true);
  });

  it("keeps an active thread past the limit visible without exceeding the group cap", () => {
    const result = resolveProjectGroupTabs({
      threads,
      collapsed: false,
      visibleLimit: 3,
      keyOf,
      activeThreadKey: "t5",
    });

    expect(result.visibleThreads.map(keyOf)).toEqual(["t1", "t2", "t5"]);
    expect(result.hiddenThreads.map(keyOf)).toEqual(["t3", "t4"]);
    expect(result.hasActiveThread).toBe(true);
  });

  it("shows all threads without overflow when count is within the limit", () => {
    const shortList = threads.slice(0, 2);
    const result = resolveProjectGroupTabs({
      threads: shortList,
      collapsed: false,
      visibleLimit: 3,
      keyOf,
      activeThreadKey: null,
    });

    expect(result.visibleThreads.map(keyOf)).toEqual(["t1", "t2"]);
    expect(result.hiddenThreads).toEqual([]);
    expect(result.hasActiveThread).toBe(false);
  });
});

describe("summarizeThreadsAttention", () => {
  it("prioritizes attention > failed > working > unread > idle and counts buckets", () => {
    expect(
      summarizeThreadsAttention(
        [
          { key: "1", status: "idle" },
          { key: "2", status: "unread" },
          { key: "3", status: "working" },
        ],
        classify,
      ),
    ).toEqual({ kind: "working", attentionCount: 1, workingCount: 1, totalCount: 3 });

    expect(
      summarizeThreadsAttention(
        [
          { key: "1", status: "working" },
          { key: "2", status: "failed" },
          { key: "3", status: "attention" },
        ],
        classify,
      ),
    ).toEqual({ kind: "attention", attentionCount: 2, workingCount: 1, totalCount: 3 });
  });
});

describe("buildTopTabBarModel", () => {
  it("surfaces a viewed settled thread transiently at the end and keeps ordered keys intact", () => {
    const model = buildTopTabBarModel({
      mode: "inbox",
      pinnedThreads: [{ key: "pin-1" }],
      activeThreads: [{ key: "act-1" }],
      workingThreads: [{ key: "work-1", status: "working" }],
      snoozedThreads: [{ key: "snz-1" }],
      settledThreads: [{ key: "set-1" }],
      projectGroups: [],
      routeThreadKey: "set-1",
      keyOf,
      classifyAttention: classify,
    });

    expect(model.orderedActiveKeys).toEqual(["pin-1", "act-1", "work-1"]);
    expect(model.orderedNavigationKeys).toEqual(["pin-1", "act-1", "work-1", "set-1"]);
    expect(model.transientRouteThread).toEqual({
      thread: { key: "set-1" },
      section: "settled",
    });
  });

  it("builds folded project groups with hidden attention summaries in projects mode", () => {
    const model = buildTopTabBarModel({
      mode: "projects",
      pinnedThreads: [{ key: "pin-1" }],
      activeThreads: [],
      workingThreads: [],
      snoozedThreads: [],
      settledThreads: [],
      projectGroups: [
        {
          group: { id: "p1" },
          collapsed: false,
          threads: [
            { key: "a1" },
            { key: "a2" },
            { key: "a3" },
            { key: "a4", status: "attention" },
          ],
        },
        {
          group: { id: "p2" },
          collapsed: true,
          threads: [{ key: "b1", status: "working" }],
        },
      ],
      routeThreadKey: "b1",
      projectGroupLimit: 3,
      keyOf,
      classifyAttention: classify,
    });

    expect(model.projectGroups).toHaveLength(2);
    expect(model.projectGroups[0]?.visibleThreads.map(keyOf)).toEqual(["a1", "a2", "a3"]);
    expect(model.projectGroups[0]?.hiddenSummary.kind).toBe("attention");
    expect(model.projectGroups[1]?.visibleThreads).toEqual([]);
    expect(model.projectGroups[1]?.hasActiveThread).toBe(true);
    expect(model.projectGroups[1]?.groupSummary.kind).toBe("working");
    expect(model.orderedNavigationKeys).toEqual(["pin-1", "a1", "a2", "a3"]);
    expect(model.transientRouteThread).toBeNull();
  });
});

describe("resolveNextTabKeyAfterSettle", () => {
  it("stays put when settling a background tab and advances right then left for the active tab", () => {
    expect(
      resolveNextTabKeyAfterSettle({
        orderedActiveKeys: ["a", "b", "c"],
        settlingKey: "b",
        currentRouteKey: "a",
      }),
    ).toBeNull();

    expect(
      resolveNextTabKeyAfterSettle({
        orderedActiveKeys: ["a", "b", "c"],
        settlingKey: "b",
        currentRouteKey: "b",
      }),
    ).toBe("c");

    expect(
      resolveNextTabKeyAfterSettle({
        orderedActiveKeys: ["a", "b", "c"],
        settlingKey: "c",
        currentRouteKey: "c",
      }),
    ).toBe("b");

    expect(
      resolveNextTabKeyAfterSettle({
        orderedActiveKeys: ["only"],
        settlingKey: "only",
        currentRouteKey: "only",
      }),
    ).toBeNull();
  });
});
