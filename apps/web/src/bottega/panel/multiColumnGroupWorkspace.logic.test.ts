/**
 * [INPUT]: Synthetic EnvironmentThreadShell members, group layouts, tool keys, and projects.
 * [OUTPUT]: Checks group layout, reversible shelf positions, automatic opening, settlement and checkout targets.
 * [POS]: Unit test suite beside apps/web/src/bottega/panel/multiColumnGroupWorkspace.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  __resetMultiColumnGroupLayoutsForTests,
  buildMultiColumnGroupCheckoutTargets,
  getMultiColumnGroupLayoutSnapshot,
  groupThreadColumnKey,
  groupToolColumnKey,
  groupMemberKey,
  focusedGroupColumn,
  planCloseColumnFromGroupLayout,
  planCloseGroupThreadInLayout,
  planHideColumnFromGroupLayout,
  planOpenGroupThreadInLayout,
  planReorderGroupLayoutColumns,
  planSettleGroupThreadInLayout,
  reconcileMultiColumnGroupLayout,
  resetMultiColumnGroupWeights,
  setMultiColumnGroupLayout,
  updateMultiColumnGroupWeights,
} from "./multiColumnGroupWorkspace.logic";

const ENV_LOCAL = EnvironmentId.make("env-local");
const ENV_REMOTE = EnvironmentId.make("env-remote");
const PROJECT_A = ProjectId.make("proj-a");
const PROJECT_B = ProjectId.make("proj-b");

interface MemberTestOverrides extends Omit<Partial<EnvironmentThreadShell>, "source"> {
  readonly createdBy?: "user" | "agent" | "system";
  readonly creationSource?: "web" | "mcp" | "provider" | "server" | "mobile";
}

function makeMember(id: string, overrides: MemberTestOverrides = {}): EnvironmentThreadShell {
  const { createdBy = "user", creationSource = "web", ...rest } = overrides;
  return {
    id: ThreadId.make(id),
    environmentId: ENV_LOCAL,
    projectId: PROJECT_A,
    title: `Thread ${id}`,
    modelSelection: { provider: "codex", model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    session: null,
    runtime: null,
    latestRun: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    settledOverride: null,
    createdAt: "2026-12-21T01:00:00.000Z",
    archivedAt: null,
    updatedAt: "2026-12-21T01:00:00.000Z",
    branch: "main",
    worktreePath: null,
    source: {
      createdBy,
      creationSource,
    },
    group: { id: "grp-1", name: "Checkout Flow" },
    ...rest,
  } as unknown as EnvironmentThreadShell;
}

function makeProject(
  id: ProjectId,
  title: string,
  workspaceRoot: string,
  environmentId: EnvironmentId = ENV_LOCAL,
): EnvironmentProject {
  return {
    id,
    environmentId,
    title,
    workspaceRoot,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    archivedAt: null,
  };
}

describe("multiColumnGroupWorkspace.logic", () => {
  beforeEach(() => {
    __resetMultiColumnGroupLayoutsForTests();
  });

  const a = makeMember("a"),
    b = makeMember("b"),
    c = makeMember("c"),
    d = makeMember("d");
  const ref = (m: EnvironmentThreadShell) => scopeThreadRef(m.environmentId, m.id);
  const column = (m: EnvironmentThreadShell) => groupThreadColumnKey(ref(m));
  const input = {
    members: [b, a, c, d],
    existingLayout: null,
    sidebarExpanded: true,
    visibleToolKeys: [],
    live: true,
  };
  const initial = reconcileMultiColumnGroupLayout(input);

  it("opens a fresh group in stable order without ranking members by activity", () => {
    expect(initial.visibleColumnKeys).toEqual([column(a), column(b), column(c)]);
    const refreshed = reconcileMultiColumnGroupLayout({
      ...input,
      existingLayout: initial,
      members: [d, c, b, { ...a, updatedAt: "2026-12-23T01:00:00.000Z" }],
    });
    expect(refreshed).toBe(initial);
    expect(
      reconcileMultiColumnGroupLayout({ ...input, sidebarExpanded: false }).visibleColumnKeys,
    ).toHaveLength(4);
  });
  it("uses a direct member link once, preserves tool ownership, and never evicts an open column", () => {
    const ta = groupToolColumnKey(ref(a), "diff"),
      tb = groupToolColumnKey(ref(b), "diff");
    const first = reconcileMultiColumnGroupLayout({
      ...input,
      visibleToolKeys: [ta, tb],
      reveal: groupMemberKey(b),
    });
    expect(first.visibleColumnKeys).toEqual([column(b), ta, tb]);
    const opened = planOpenGroupThreadInLayout(first, ref(a)).layout;
    expect(planOpenGroupThreadInLayout(opened, ref(b)).layout).toBe(opened);
    expect(
      reconcileMultiColumnGroupLayout({ ...input, existingLayout: opened, visibleToolKeys: [tb] })
        .visibleColumnKeys,
    ).toEqual([column(b), tb, column(a)]);
    expect(planOpenGroupThreadInLayout(initial, ref(d)).layout.visibleColumnKeys).toHaveLength(4);
  });
  it("keeps the order and widths after hiding any conversation and reopening the group", () => {
    const reordered = planReorderGroupLayoutColumns(initial, column(a), column(c))!;
    expect(reordered.visibleColumnKeys).toEqual([column(b), column(c), column(a)]);
    setMultiColumnGroupLayout("g", reordered);
    updateMultiColumnGroupWeights("g", { [column(a)]: 0.7, [column(c)]: 1.3 });
    const stored = getMultiColumnGroupLayoutSnapshot("g")!;
    const hidden = planHideColumnFromGroupLayout(stored, column(a))!;
    const returned = reconcileMultiColumnGroupLayout({ ...input, existingLayout: hidden });
    expect(returned.visibleColumnKeys).toEqual([column(b), column(c)]);
    expect(returned.weightsByColumnKey[column(a)]).toBe(0.7);
    const oneLeft = planHideColumnFromGroupLayout(returned, column(b))!;
    const firstBack = planOpenGroupThreadInLayout(oneLeft, ref(a)).layout;
    const restored = planOpenGroupThreadInLayout(firstBack, ref(b)).layout;
    expect(restored.visibleColumnKeys).toEqual(stored.visibleColumnKeys);
    expect(restored.weightsByColumnKey).toEqual(stored.weightsByColumnKey);
    resetMultiColumnGroupWeights("g", [column(c)]);
    expect(getMultiColumnGroupLayoutSnapshot("g")?.weightsByColumnKey).toEqual({
      [column(a)]: 0.7,
    });
    expect(
      planHideColumnFromGroupLayout(planHideColumnFromGroupLayout(hidden, column(c))!, column(b)),
    ).toBeNull();
  });
  it("keeps a shelved tool in its slot but gives a newly opened tool a new slot", () => {
    const files = groupToolColumnKey(ref(a), "container:files");
    const withFiles = reconcileMultiColumnGroupLayout({
      ...input,
      existingLayout: initial,
      visibleToolKeys: [files],
    });
    const moved = planReorderGroupLayoutColumns(withFiles, files, column(b))!;
    const hidden = reconcileMultiColumnGroupLayout({
      ...input,
      existingLayout: moved,
      retainedToolKeys: [files],
    });
    expect(hidden.visibleColumnKeys).toEqual(initial.visibleColumnKeys);
    const restore = (existingLayout: typeof initial) =>
      reconcileMultiColumnGroupLayout({ ...input, existingLayout, visibleToolKeys: [files] });
    expect(restore(hidden).visibleColumnKeys).toEqual(moved.visibleColumnKeys);
    const closed = reconcileMultiColumnGroupLayout({ ...input, existingLayout: hidden });
    expect(restore(closed).visibleColumnKeys).toEqual(withFiles.visibleColumnKeys);
  });
  it("auto-opens new live agent work within the limit and does not reopen hidden members", () => {
    const first = reconcileMultiColumnGroupLayout({ ...input, members: [a] });
    const added = {
      ...input,
      existingLayout: first,
      members: [
        a,
        makeMember("b", { createdBy: "agent" }),
        makeMember("c", { creationSource: "mcp" }),
        makeMember("d", { creationSource: "server" }),
      ],
    };
    expect(reconcileMultiColumnGroupLayout({ ...added, live: false }).visibleColumnKeys).toEqual([
      column(a),
    ]);
    const fresh = { ...added, existingLayout: null, reveal: groupMemberKey(a) };
    expect(reconcileMultiColumnGroupLayout(fresh).visibleColumnKeys).toEqual([column(a)]);
    expect(
      reconcileMultiColumnGroupLayout({ ...fresh, fromUngrouped: true }).visibleColumnKeys,
    ).toEqual([column(a), column(b), column(c)]);
    const live = reconcileMultiColumnGroupLayout(added);
    expect(live.visibleColumnKeys).toEqual([column(a), column(b), column(c)]);
    const hidden = planHideColumnFromGroupLayout(live, column(b))!;
    expect(reconcileMultiColumnGroupLayout({ ...added, existingLayout: hidden })).toBe(hidden);
  });
  it("drops removed or archived members without moving the surviving columns", () => {
    const next = reconcileMultiColumnGroupLayout({
      ...input,
      existingLayout: initial,
      members: [{ ...c, archivedAt: c.createdAt }, d, b],
    });
    expect(next.visibleColumnKeys).toEqual([column(b)]);
    expect(next.knownMemberKeys).toEqual([groupMemberKey(b), groupMemberKey(d)]);
    expect(
      reconcileMultiColumnGroupLayout({ ...input, existingLayout: next, members: [d] })
        .visibleColumnKeys,
    ).toEqual([column(d)]);
  });
  it("hides newly settled conversations, keeps reopened history visible and advances only on the last settlement", () => {
    const settled = { ...a, settledOverride: "settled" as const };
    const next = reconcileMultiColumnGroupLayout({
      ...input,
      existingLayout: initial,
      members: [settled, b],
    });
    expect(next.visibleColumnKeys).toEqual([column(b)]);
    const history = planOpenGroupThreadInLayout(next, ref(a)).layout;
    expect(
      reconcileMultiColumnGroupLayout({ ...input, existingLayout: history, members: [settled, b] }),
    ).toBe(history);
    const last = planSettleGroupThreadInLayout({
      layout: next,
      settledThreadRef: ref(b),
      members: [settled, b],
    });
    expect(last.isLastActiveThread).toBe(true);
    const another = planSettleGroupThreadInLayout({
      layout: next,
      settledThreadRef: ref(b),
      members: [a, b],
    });
    expect(another.isLastActiveThread).toBe(false);
    expect(another.nextLayout.visibleColumnKeys).toEqual([column(a)]);
  });
  it("keeps focus on a visible column and chooses a survivor after removal", () => {
    expect(focusedGroupColumn(initial.visibleColumnKeys, column(c))).toBe(column(c));
    expect(focusedGroupColumn([column(b)], column(c))).toBe(column(b));
  });
  it("deduplicates cross-worktree and cross-project checkout targets with focused checkout first", () => {
    const focusedRef = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-main"));
    const refSameWt = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-same-wt"));
    const refWt2 = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-wt2"));
    const refProjB = scopeThreadRef(ENV_REMOTE, ThreadId.make("t-proj-b"));

    const members = [
      makeMember("t-same-wt", {
        title: "Same worktree peer",
        worktreePath: "/repo/wt-1",
        branch: "feat/a",
        createdAt: "2026-12-21T01:00:00.000Z",
      }),
      makeMember("t-main", {
        title: "Active checkout",
        worktreePath: "/repo/wt-1",
        branch: "feat/a",
        createdAt: "2026-12-21T01:05:00.000Z",
      }),
      makeMember("t-wt2", {
        title: "Second worktree",
        worktreePath: "/repo/wt-2",
        branch: "feat/b",
        createdAt: "2026-12-21T01:06:00.000Z",
      }),
      makeMember("t-proj-b", {
        environmentId: ENV_REMOTE,
        projectId: PROJECT_B,
        title: "Backend API",
        worktreePath: null,
        branch: "main",
        createdAt: "2026-12-21T01:07:00.000Z",
      }),
    ];

    const projectByKey = new Map<string, EnvironmentProject>([
      [`${ENV_LOCAL}:${PROJECT_A}`, makeProject(PROJECT_A, "Web App", "/repo")],
      [`${ENV_REMOTE}:${PROJECT_B}`, makeProject(PROJECT_B, "API", "/api", ENV_REMOTE)],
    ]);

    const targets = buildMultiColumnGroupCheckoutTargets({
      members,
      focusedThreadRef: focusedRef,
      projectByKey,
      terminalHidden: false,
      canOperateTerminal: (envId) => envId === ENV_LOCAL,
      isCheckoutGitRepo: (_envId, cwd) => cwd !== "/api",
    });

    expect(targets).toEqual([
      {
        key: `${ENV_LOCAL}:${PROJECT_A}:/repo/wt-1`,
        threadRef: focusedRef,
        label: "Active checkout",
        sublabel: "Web App · feat/a",
        filesAvailable: true,
        diffAvailable: true,
        terminalAvailable: true,
      },
      {
        key: `${ENV_LOCAL}:${PROJECT_A}:/repo/wt-2`,
        threadRef: refWt2,
        label: "Second worktree",
        sublabel: "Web App · feat/b",
        filesAvailable: true,
        diffAvailable: true,
        terminalAvailable: true,
      },
      {
        key: `${ENV_REMOTE}:${PROJECT_B}:`,
        threadRef: refProjB,
        label: "Backend API",
        sublabel: "API · main",
        filesAvailable: true,
        diffAvailable: false,
        terminalAvailable: false,
      },
    ]);
    expect(refSameWt.threadId).toBe("t-same-wt");
  });

  it("closes group thread columns without settling, reopens cleanly, and auto-surfaces closed threads needing attention", () => {
    const t1 = makeMember("t-1", { createdAt: "2026-12-21T01:00:00.000Z" });
    const t2 = makeMember("t-2", { createdAt: "2026-12-21T02:00:00.000Z" });
    const t3 = makeMember("t-3", { createdAt: "2026-12-21T03:00:00.000Z" });
    const ref1 = scopeThreadRef(t1.environmentId, t1.id);
    const ref2 = scopeThreadRef(t2.environmentId, t2.id);
    const ref3 = scopeThreadRef(t3.environmentId, t3.id);
    const key1 = groupMemberKey(t1);
    const key2 = groupMemberKey(t2);
    const key3 = groupMemberKey(t3);
    const col1 = groupThreadColumnKey(ref1);
    const col2 = groupThreadColumnKey(ref2);
    const col3 = groupThreadColumnKey(ref3);

    const initialLayout = reconcileMultiColumnGroupLayout({
      existingLayout: null,
      members: [t1, t2, t3],
      visibleToolKeys: [],
      sidebarExpanded: true,
      live: true,
    });
    expect(initialLayout.visibleColumnKeys).toEqual([col1, col2, col3]);

    // Closing an open thread column records its memberKey in closedMemberKeys
    // and keeps the remaining visible columns without settling t2.
    const afterCloseCol = planCloseColumnFromGroupLayout(initialLayout, col2);
    expect(afterCloseCol).not.toBeNull();
    expect(afterCloseCol!.visibleColumnKeys).toEqual([col1, col3]);
    expect(afterCloseCol!.closedMemberKeys).toEqual([key2]);

    // Minimize t3 to the top shelf, then close it from the shelf into closedMemberKeys.
    const afterHideT3 = planHideColumnFromGroupLayout(afterCloseCol!, col3)!;
    expect(afterHideT3.visibleColumnKeys).toEqual([col1]);
    expect(afterHideT3.closedMemberKeys).toEqual([key2]);

    const afterCloseShelf = planCloseGroupThreadInLayout(afterHideT3, ref3);
    expect(afterCloseShelf).not.toBeNull();
    expect(afterCloseShelf!.closedMemberKeys).toEqual([key3, key2]);

    // Cannot close the last visible column on the canvas.
    expect(planCloseColumnFromGroupLayout(afterCloseShelf!, col1)).toBeNull();

    // Auto-surface: if t2 later enters an attention/working state, reconcile removes it
    // from closedMemberKeys while keeping still-idle closed thread t3 closed.
    const t2NeedsAttention = makeMember("t-2", {
      createdAt: "2026-12-21T02:00:00.000Z",
      hasPendingApprovals: true,
    });
    const reconciled = reconcileMultiColumnGroupLayout({
      existingLayout: afterCloseShelf!,
      members: [t1, t2NeedsAttention, t3],
      visibleToolKeys: [],
      sidebarExpanded: true,
      live: true,
    });
    expect(reconciled.closedMemberKeys).toEqual([key3]);

    // Reopening closed thread t3 clears closedMemberKeys and puts it back on canvas.
    const reopened = planOpenGroupThreadInLayout(reconciled, ref3);
    expect(reopened.alreadyVisible).toBe(false);
    expect(reopened.layout.visibleColumnKeys).toContain(col3);
    expect(reopened.layout.closedMemberKeys).toEqual([]);

    // Settling a closed thread removes it from closedMemberKeys so it only lives in Settled.
    const reclosed = planCloseGroupThreadInLayout(reopened.layout, ref3)!;
    expect(reclosed.closedMemberKeys).toEqual([key3]);
    const settled = planSettleGroupThreadInLayout({
      layout: reclosed,
      settledThreadRef: ref3,
      members: [t1, t2NeedsAttention, t3],
    });
    expect(settled.nextLayout.closedMemberKeys).toEqual([]);
    expect(key1).toBeTruthy();
  });
});
