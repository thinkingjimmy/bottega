/**
 * [INPUT]: Partitioned sidebar thread lists, project folder groups, active route key, and status metadata.
 * [OUTPUT]: Pure layout, group-limit folding, attention summary, and settle-advance selectors for TopTabBar.
 * [POS]: apps/web/src/bottega/topTabs's pure view-model layer shared by TopTabBar and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

export const TOP_TAB_GROUP_VISIBLE_LIMIT = 3;

export type TopTabAttentionKind = "attention" | "failed" | "working" | "unread" | "idle";

export interface TopTabAttentionSummary {
  readonly kind: TopTabAttentionKind;
  readonly attentionCount: number;
  readonly workingCount: number;
  readonly totalCount: number;
}

export interface ProjectGroupTabsResult<TThread> {
  readonly visibleThreads: ReadonlyArray<TThread>;
  readonly hiddenThreads: ReadonlyArray<TThread>;
  readonly hasActiveThread: boolean;
}

export interface TopTabProjectGroupInput<TGroup, TThread> {
  readonly group: TGroup;
  readonly collapsed: boolean;
  readonly threads: ReadonlyArray<TThread>;
}

export interface TopTabProjectGroupView<TGroup, TThread> extends ProjectGroupTabsResult<TThread> {
  readonly group: TGroup;
  readonly collapsed: boolean;
  readonly allThreads: ReadonlyArray<TThread>;
  readonly hiddenSummary: TopTabAttentionSummary;
  readonly groupSummary: TopTabAttentionSummary;
}

const ATTENTION_PRIORITY: Readonly<Record<TopTabAttentionKind, number>> = {
  idle: 0,
  unread: 1,
  working: 2,
  failed: 3,
  attention: 4,
};

/**
 * Splits a project group's threads into inline visible tabs and overflow threads.
 * Collapsed groups fold all threads into the capsule; expanded groups show at most
 * `visibleLimit` threads while ensuring the active route thread is always visible.
 */
export function resolveProjectGroupTabs<TThread>(input: {
  readonly threads: ReadonlyArray<TThread>;
  readonly collapsed: boolean;
  readonly visibleLimit?: number | undefined;
  readonly keyOf: (thread: TThread) => string;
  readonly activeThreadKey: string | null;
}): ProjectGroupTabsResult<TThread> {
  const limit = Math.max(1, input.visibleLimit ?? TOP_TAB_GROUP_VISIBLE_LIMIT);
  const activeIndex =
    input.activeThreadKey === null
      ? -1
      : input.threads.findIndex((thread) => input.keyOf(thread) === input.activeThreadKey);
  const hasActiveThread = activeIndex !== -1;

  if (input.collapsed) {
    return {
      visibleThreads: [],
      hiddenThreads: input.threads,
      hasActiveThread,
    };
  }

  if (input.threads.length <= limit) {
    return {
      visibleThreads: input.threads,
      hiddenThreads: [],
      hasActiveThread,
    };
  }

  if (activeIndex >= limit) {
    const leadingCount = Math.max(0, limit - 1);
    const activeThread = input.threads[activeIndex]!;
    const visibleThreads = [...input.threads.slice(0, leadingCount), activeThread];
    const hiddenThreads = [
      ...input.threads.slice(leadingCount, activeIndex),
      ...input.threads.slice(activeIndex + 1),
    ];
    return {
      visibleThreads,
      hiddenThreads,
      hasActiveThread: true,
    };
  }

  return {
    visibleThreads: input.threads.slice(0, limit),
    hiddenThreads: input.threads.slice(limit),
    hasActiveThread,
  };
}

/**
 * Aggregates thread attention states so a collapsed project capsule or `+k` overflow
 * chip can surface the highest-priority background status at a glance.
 */
export function summarizeThreadsAttention<TThread>(
  threads: ReadonlyArray<TThread>,
  classify: (thread: TThread) => TopTabAttentionKind,
): TopTabAttentionSummary {
  let highest: TopTabAttentionKind = "idle";
  let attentionCount = 0;
  let workingCount = 0;

  for (const thread of threads) {
    const kind = classify(thread);
    if (ATTENTION_PRIORITY[kind] > ATTENTION_PRIORITY[highest]) {
      highest = kind;
    }
    if (kind === "attention" || kind === "failed" || kind === "unread") {
      attentionCount += 1;
    } else if (kind === "working") {
      workingCount += 1;
    }
  }

  return {
    kind: highest,
    attentionCount,
    workingCount,
    totalCount: threads.length,
  };
}

/**
 * Resolves the transient settled/snoozed route thread to surface at the tail of the bar
 * while the user inspects an archived/settled conversation without unsettling it.
 */
function resolveTransientRouteThread<TThread>(input: {
  readonly routeThreadKey: string | null;
  readonly activeKeys: ReadonlySet<string>;
  readonly snoozedThreads: ReadonlyArray<TThread>;
  readonly settledThreads: ReadonlyArray<TThread>;
  readonly keyOf: (thread: TThread) => string;
}): { readonly thread: TThread; readonly section: "snoozed" | "settled" } | null {
  const { routeThreadKey, activeKeys, snoozedThreads, settledThreads, keyOf } = input;
  if (routeThreadKey === null || activeKeys.has(routeThreadKey)) return null;

  const snoozed = snoozedThreads.find((thread) => keyOf(thread) === routeThreadKey);
  if (snoozed !== undefined) {
    return { thread: snoozed, section: "snoozed" };
  }

  const settled = settledThreads.find((thread) => keyOf(thread) === routeThreadKey);
  if (settled !== undefined) {
    return { thread: settled, section: "settled" };
  }

  return null;
}

/**
 * Computes the complete top tab strip view model for either Inbox or Project Groups mode.
 */
export function buildTopTabBarModel<TGroup, TThread>(input: {
  readonly mode: "inbox" | "projects";
  readonly pinnedThreads: ReadonlyArray<TThread>;
  readonly activeThreads: ReadonlyArray<TThread>;
  readonly workingThreads: ReadonlyArray<TThread>;
  readonly snoozedThreads: ReadonlyArray<TThread>;
  readonly settledThreads: ReadonlyArray<TThread>;
  readonly projectGroups: ReadonlyArray<TopTabProjectGroupInput<TGroup, TThread>>;
  readonly routeThreadKey: string | null;
  readonly projectGroupLimit?: number;
  readonly keyOf: (thread: TThread) => string;
  readonly classifyAttention: (thread: TThread) => TopTabAttentionKind;
}) {
  const {
    mode,
    pinnedThreads,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    projectGroups,
    routeThreadKey,
    projectGroupLimit,
    keyOf,
    classifyAttention,
  } = input;

  const resolvedGroups: ReadonlyArray<TopTabProjectGroupView<TGroup, TThread>> =
    mode === "projects"
      ? projectGroups.map((entry) => {
          const split = resolveProjectGroupTabs({
            threads: entry.threads,
            collapsed: entry.collapsed,
            visibleLimit: projectGroupLimit,
            keyOf,
            activeThreadKey: routeThreadKey,
          });
          return {
            group: entry.group,
            collapsed: entry.collapsed,
            allThreads: entry.threads,
            ...split,
            hiddenSummary: summarizeThreadsAttention(split.hiddenThreads, classifyAttention),
            groupSummary: summarizeThreadsAttention(entry.threads, classifyAttention),
          };
        })
      : [];

  const primaryKeys = new Set<string>();
  const orderedActiveKeys: string[] = [];
  const pushKey = (thread: TThread) => {
    const key = keyOf(thread);
    if (!primaryKeys.has(key)) {
      primaryKeys.add(key);
      orderedActiveKeys.push(key);
    }
  };

  for (const thread of pinnedThreads) pushKey(thread);
  if (mode === "projects") {
    for (const group of resolvedGroups) {
      for (const thread of group.allThreads) pushKey(thread);
    }
  } else {
    for (const thread of activeThreads) pushKey(thread);
    for (const thread of workingThreads) pushKey(thread);
  }

  const transientRouteThread = resolveTransientRouteThread({
    routeThreadKey,
    activeKeys: primaryKeys,
    snoozedThreads,
    settledThreads,
    keyOf,
  });

  const navigationSeen = new Set<string>();
  const orderedNavigationKeys: string[] = [];
  const pushNavigationKey = (thread: TThread) => {
    const key = keyOf(thread);
    if (!navigationSeen.has(key)) {
      navigationSeen.add(key);
      orderedNavigationKeys.push(key);
    }
  };
  for (const thread of pinnedThreads) pushNavigationKey(thread);
  if (mode === "projects") {
    for (const group of resolvedGroups) {
      for (const thread of group.visibleThreads) pushNavigationKey(thread);
    }
  } else {
    for (const thread of activeThreads) pushNavigationKey(thread);
    for (const thread of workingThreads) pushNavigationKey(thread);
  }
  if (transientRouteThread !== null) {
    pushNavigationKey(transientRouteThread.thread);
  }

  return {
    mode,
    pinnedThreads,
    inboxActiveThreads: mode === "inbox" ? activeThreads : [],
    inboxWorkingThreads: mode === "inbox" ? workingThreads : [],
    projectGroups: resolvedGroups,
    transientRouteThread,
    orderedActiveKeys,
    orderedNavigationKeys,
  };
}

/**
 * Picks the next tab key to navigate to after settling a thread from the top tab bar.
 * Returns null when settling a background tab.
 */
export function resolveNextTabKeyAfterSettle(input: {
  readonly orderedActiveKeys: ReadonlyArray<string>;
  readonly settlingKey: string;
  readonly currentRouteKey: string | null;
}): string | null {
  if (input.currentRouteKey !== input.settlingKey) return null;
  const index = input.orderedActiveKeys.indexOf(input.settlingKey);
  if (index === -1) {
    return input.orderedActiveKeys.find((key) => key !== input.settlingKey) ?? null;
  }
  return input.orderedActiveKeys[index + 1] ?? input.orderedActiveKeys[index - 1] ?? null;
}
