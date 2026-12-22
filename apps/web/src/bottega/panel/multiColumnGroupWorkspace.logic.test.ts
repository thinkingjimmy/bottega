/**
 * [INPUT]: Synthetic EnvironmentThreadShell members, group layouts, RightPanelSurfaces, and projects.
 * [OUTPUT]: Unit tests for group-level stable layout persistence, manual-merge initial state, 4-column Agent auto-open rule, peer main-chat reorder/hide safety floor, maximize resolution, single-thread settle, dissolution cleanup, and checkout target deduplication.
 * [POS]: Unit test suite beside apps/web/src/bottega/panel/multiColumnGroupWorkspace.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { RightPanelSurface } from "~/rightPanelStore";

import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";
import {
  __resetMultiColumnGroupLayoutsForTests,
  buildMultiColumnGroupCheckoutTargets,
  canonicalKeyToLocalColumnId,
  createInitialMultiColumnGroupLayout,
  getMultiColumnGroupLayoutSnapshot,
  groupPeerThreadSurface,
  groupThreadColumnKey,
  isAgentCreatedGroupThread,
  isPortableGroupToolSurface,
  planGroupDissolutionSurfaceIds,
  planHideColumnFromGroupLayout,
  planOpenGroupThreadInLayout,
  planReorderGroupLayoutColumns,
  planSettleGroupThreadInLayout,
  reconcileMultiColumnGroupLayout,
  resetMultiColumnGroupWeights,
  resolveMultiColumnWorkspaceColumns,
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

  it("seeds manual-merge groups with only the anchor thread and open tool cards on canvas", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const refC = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-c"));
    const members = [makeMember("t-a"), makeMember("t-b"), makeMember("t-c")];
    const diffSurface: RightPanelSurface = { id: "diff", kind: "diff" };

    const result = reconcileMultiColumnGroupLayout({
      existingLayout: null,
      activeThreadRef: refA,
      members,
      liveToolCardIds: ["diff"],
      liveToolSurfaces: [diffSurface],
      liveMinimizedToolSurfaceIds: [],
      seedWeightsByLocalId: { chat: 1.4, diff: 0.6 },
      sidebarExpanded: true,
      isLiveSameGroup: false,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: false,
      now: 1000,
    });

    expect(result.changed).toBe(true);
    expect(result.autoOpenedThreadRefs).toEqual([]);
    expect(result.layout.visibleColumnKeys).toEqual([groupThreadColumnKey(refA), "diff"]);
    expect(result.layout.knownMemberKeys).toEqual([
      scopedThreadKey(refA),
      scopedThreadKey(refB),
      scopedThreadKey(refC),
    ]);
    expect(result.layout.weightsByColumnKey).toEqual({
      [groupThreadColumnKey(refA)]: 1.4,
      diff: 0.6,
    });
    expect(result.layout.toolSurfaces).toEqual([{ ...diffSurface, targetThreadRef: refA }]);
  });

  it("preserves stable group layout across member switches, returning from Sidebar, and background errors without reordering", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const members = [makeMember("t-a"), makeMember("t-b"), makeMember("t-c")];

    const initial = createInitialMultiColumnGroupLayout({
      activeThreadRef: refA,
      members,
      visibleToolCardIds: ["diff"],
      toolSurfaces: [{ id: "diff", kind: "diff" }],
      seedWeightsByLocalId: { chat: 1.2, diff: 0.8 },
      now: 1000,
    });

    // User opens tB, drags tB before tA, hides tA so [tB, diff] stay on canvas, and adjusts weights.
    const openedB = planOpenGroupThreadInLayout(initial, refB, 1100).layout;
    const reordered = planReorderGroupLayoutColumns(
      openedB,
      groupThreadColumnKey(refB),
      groupThreadColumnKey(refA),
      1200,
    )!;
    expect(reordered.visibleColumnKeys).toEqual([
      groupThreadColumnKey(refB),
      groupThreadColumnKey(refA),
      "diff",
    ]);

    setMultiColumnGroupLayout("grp-1", reordered);
    updateMultiColumnGroupWeights("grp-1", {
      [groupThreadColumnKey(refB)]: 1.5,
      [groupThreadColumnKey(refA)]: 0.75,
      diff: 0.75,
    });

    // Reloading from localStorage preserves the saved group layout.
    const persisted = getMultiColumnGroupLayoutSnapshot("grp-1")!;
    expect(persisted.visibleColumnKeys).toEqual(reordered.visibleColumnKeys);
    expect(persisted.weightsByColumnKey).toEqual({
      [groupThreadColumnKey(refB)]: 1.5,
      [groupThreadColumnKey(refA)]: 0.75,
      diff: 0.75,
    });

    // Switching to member tB maps canonical keys so tB is "chat" at column 0 and tA is a peer card at column 1.
    const peerAId = groupPeerThreadSurface(refA, ENV_LOCAL).id;
    const resolvedOnB = resolveMultiColumnWorkspaceColumns({
      groupMode: true,
      activeThreadRef: refB,
      groupLayout: persisted,
      visibleDeckCardIds: [peerAId, "diff"],
      groupThreadRefByCardId: new Map([[peerAId, refA]]),
      maximizedColumnId: null,
    });
    expect(resolvedOnB.orderedColumnIds).toEqual([MULTI_COLUMN_CHAT_COLUMN_ID, peerAId, "diff"]);
    expect(resolvedOnB.mainChatVisible).toBe(true);
    expect(resolvedOnB.visibleThreadKeys).toEqual(
      new Set([scopedThreadKey(refB), scopedThreadKey(refA)]),
    );
    expect(canonicalKeyToLocalColumnId(groupThreadColumnKey(refB), refB)).toBe(
      MULTI_COLUMN_CHAT_COLUMN_ID,
    );
    expect(canonicalKeyToLocalColumnId(groupThreadColumnKey(refA), refB)).toBe(peerAId);

    // Background errors / timestamp updates on off-canvas member tC never reorder or auto-open tC.
    const erroredMembers = [
      makeMember("t-a"),
      makeMember("t-b"),
      makeMember("t-c", {
        updatedAt: "2026-12-21T02:00:00.000Z",
      }),
    ];
    const afterBackgroundError = reconcileMultiColumnGroupLayout({
      existingLayout: persisted,
      activeThreadRef: refB,
      members: erroredMembers,
      liveToolCardIds: ["diff"],
      liveToolSurfaces: [{ id: "diff", kind: "diff", targetThreadRef: refA }],
      sidebarExpanded: true,
      isLiveSameGroup: true,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
      now: 2000,
    });
    expect(afterBackgroundError.changed).toBe(false);
    expect(afterBackgroundError.layout.visibleColumnKeys).toEqual(persisted.visibleColumnKeys);
    expect(afterBackgroundError.autoOpenedThreadRefs).toEqual([]);

    // Resetting weights clears only the requested keys.
    resetMultiColumnGroupWeights("grp-1", [groupThreadColumnKey(refB)]);
    expect(getMultiColumnGroupLayoutSnapshot("grp-1")?.weightsByColumnKey).toEqual({
      [groupThreadColumnKey(refA)]: 0.75,
      diff: 0.75,
    });
  });

  it("enforces the 4-column rule for live Agent threads without capping manual opens", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const refC = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-c"));
    const refD = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-d"));
    const refE = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-e"));

    const memberA = makeMember("t-a", { createdAt: "2026-12-21T01:00:00.000Z" });
    const agentB = makeMember("t-b", {
      createdAt: "2026-12-21T01:01:00.000Z",
      createdBy: "agent",
      creationSource: "mcp",
    });
    const agentC = makeMember("t-c", {
      createdAt: "2026-12-21T01:02:00.000Z",
      createdBy: "agent",
      creationSource: "provider",
    });
    const agentD = makeMember("t-d", {
      createdAt: "2026-12-21T01:03:00.000Z",
      createdBy: "agent",
      creationSource: "mcp",
    });
    const agentE = makeMember("t-e", {
      createdAt: "2026-12-21T01:04:00.000Z",
      createdBy: "agent",
      creationSource: "mcp",
    });

    expect(isAgentCreatedGroupThread(memberA)).toBe(false);
    expect(isAgentCreatedGroupThread(agentB)).toBe(true);
    expect(isAgentCreatedGroupThread(agentC)).toBe(true);

    // Parent thread transitions from ungrouped -> group when Agent spawns first child (1 + 1 = 2 < 4).
    const firstSpawn = reconcileMultiColumnGroupLayout({
      existingLayout: null,
      activeThreadRef: refA,
      members: [memberA, agentB],
      liveToolCardIds: [],
      sidebarExpanded: true,
      isLiveSameGroup: false,
      isLiveEntryFromUngrouped: true,
      mirrorLiveTools: false,
      now: 1000,
    });
    expect(firstSpawn.layout.visibleColumnKeys).toEqual([
      groupThreadColumnKey(refA),
      groupThreadColumnKey(refB),
    ]);
    expect(firstSpawn.autoOpenedThreadRefs).toEqual([refB]);

    // Batch Agent spawn of C & D with Sidebar expanded (1 sidebar + 2 cards = 3 < 4):
    // C fills slot 4 (3rd canvas card), D stays off-canvas without disturbing [tA, tB, tC].
    const batchSpawn = reconcileMultiColumnGroupLayout({
      existingLayout: firstSpawn.layout,
      activeThreadRef: refA,
      members: [memberA, agentB, agentC, agentD],
      liveToolCardIds: [],
      sidebarExpanded: true,
      isLiveSameGroup: true,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
      now: 1100,
    });
    expect(batchSpawn.layout.visibleColumnKeys).toEqual([
      groupThreadColumnKey(refA),
      groupThreadColumnKey(refB),
      groupThreadColumnKey(refC),
    ]);
    expect(batchSpawn.autoOpenedThreadRefs).toEqual([refC]);
    expect(batchSpawn.layout.knownMemberKeys).toContain(scopedThreadKey(refD));

    // With Sidebar collapsed (0 sidebar + 3 cards = 3 < 4), a new Agent thread E auto-opens to reach 4 columns.
    const collapsedSpawn = reconcileMultiColumnGroupLayout({
      existingLayout: batchSpawn.layout,
      activeThreadRef: refA,
      members: [memberA, agentB, agentC, agentD, agentE],
      liveToolCardIds: [],
      sidebarExpanded: false,
      isLiveSameGroup: true,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
      now: 1200,
    });
    expect(collapsedSpawn.layout.visibleColumnKeys).toEqual([
      groupThreadColumnKey(refA),
      groupThreadColumnKey(refB),
      groupThreadColumnKey(refC),
      groupThreadColumnKey(refE),
    ]);
    expect(collapsedSpawn.autoOpenedThreadRefs).toEqual([refE]);

    // Manual open has no hard 4-column cap: opening D yields 5 cards without evicting any existing column.
    const manuallyOpened = planOpenGroupThreadInLayout(collapsedSpawn.layout, refD, 1300);
    expect(manuallyOpened.alreadyVisible).toBe(false);
    expect(manuallyOpened.layout.visibleColumnKeys).toEqual([
      groupThreadColumnKey(refA),
      groupThreadColumnKey(refB),
      groupThreadColumnKey(refC),
      groupThreadColumnKey(refE),
      groupThreadColumnKey(refD),
    ]);
  });

  it("hides main chat cleanly when other cards are visible and blocks hiding the last visible card", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const layout = planOpenGroupThreadInLayout(
      createInitialMultiColumnGroupLayout({
        activeThreadRef: refA,
        members: [makeMember("t-a"), makeMember("t-b")],
      }),
      refB,
    ).layout;

    // Hide main chat -> only tB remains visible; mainChatVisible becomes false.
    const afterHideMain = planHideColumnFromGroupLayout(layout, groupThreadColumnKey(refA))!;
    expect(afterHideMain.visibleColumnKeys).toEqual([groupThreadColumnKey(refB)]);

    const peerBId = groupPeerThreadSurface(refB, ENV_LOCAL).id;
    const resolved = resolveMultiColumnWorkspaceColumns({
      groupMode: true,
      activeThreadRef: refA,
      groupLayout: afterHideMain,
      visibleDeckCardIds: [peerBId],
      groupThreadRefByCardId: new Map([[peerBId, refB]]),
      maximizedColumnId: null,
    });
    expect(resolved.mainChatVisible).toBe(false);
    expect(resolved.orderedColumnIds).toEqual([peerBId]);
    expect(resolved.visibleThreadKeys).toEqual(new Set([scopedThreadKey(refB)]));

    // Safety floor: refusing to hide the sole remaining card returns null.
    expect(planHideColumnFromGroupLayout(afterHideMain, groupThreadColumnKey(refB))).toBeNull();
  });

  it("resolves single-card maximize only when >= 2 visible columns exist", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const peerBId = groupPeerThreadSurface(refB, ENV_LOCAL).id;
    const layout = planOpenGroupThreadInLayout(
      createInitialMultiColumnGroupLayout({
        activeThreadRef: refA,
        members: [makeMember("t-a"), makeMember("t-b")],
      }),
      refB,
    ).layout;

    const maximized = resolveMultiColumnWorkspaceColumns({
      groupMode: true,
      activeThreadRef: refA,
      groupLayout: layout,
      visibleDeckCardIds: [peerBId],
      groupThreadRefByCardId: new Map([[peerBId, refB]]),
      maximizedColumnId: peerBId,
    });
    expect(maximized.orderedColumnIds).toEqual([MULTI_COLUMN_CHAT_COLUMN_ID, peerBId]);
    expect(maximized.renderedColumnIds).toEqual([peerBId]);
    expect(maximized.effectiveMaximizedColumnId).toBe(peerBId);

    // With only 1 visible column, maximize clears automatically.
    const single = resolveMultiColumnWorkspaceColumns({
      groupMode: false,
      activeThreadRef: refA,
      groupLayout: null,
      visibleDeckCardIds: [],
      groupThreadRefByCardId: new Map(),
      maximizedColumnId: MULTI_COLUMN_CHAT_COLUMN_ID,
    });
    expect(single.effectiveMaximizedColumnId).toBeNull();
    expect(single.renderedColumnIds).toEqual([MULTI_COLUMN_CHAT_COLUMN_ID]);
  });

  it("handles single-thread settle, fallback reveal, last-active detection, and external settle vs history inspection", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const members = [makeMember("t-a"), makeMember("t-b"), makeMember("t-c")];

    // Canvas shows only tA while tB & tC are off-canvas -> settling tA removes tA and reveals tB.
    const singleVisibleLayout = createInitialMultiColumnGroupLayout({
      activeThreadRef: refA,
      members,
    });
    const settleA = planSettleGroupThreadInLayout({
      layout: singleVisibleLayout,
      settledThreadRef: refA,
      members,
      activeThreadRef: refA,
    });
    expect(settleA.isLastActiveThread).toBe(false);
    expect(settleA.revealedFallbackRef).toEqual(refB);
    expect(settleA.nextLayout.visibleColumnKeys).toEqual([groupThreadColumnKey(refB)]);

    // Settling the last active thread flags isLastActiveThread = true.
    const almostDoneMembers = [
      makeMember("t-a", { settledOverride: "settled" }),
      makeMember("t-b"),
      makeMember("t-c", { settledOverride: "settled" }),
    ];
    const settleLast = planSettleGroupThreadInLayout({
      layout: settleA.nextLayout,
      settledThreadRef: refB,
      members: almostDoneMembers,
      activeThreadRef: refA,
    });
    expect(settleLast.isLastActiveThread).toBe(true);

    // External settle transition removes a visible card, while manually reopening a settled history thread stays visible.
    const twoVisible = planOpenGroupThreadInLayout(singleVisibleLayout, refB).layout;
    const afterExternalSettle = reconcileMultiColumnGroupLayout({
      existingLayout: twoVisible,
      activeThreadRef: refA,
      members: [
        makeMember("t-a"),
        makeMember("t-b", { settledOverride: "settled" }),
        makeMember("t-c"),
      ],
      liveToolCardIds: [],
      sidebarExpanded: true,
      isLiveSameGroup: true,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
    });
    expect(afterExternalSettle.layout.visibleColumnKeys).toEqual([groupThreadColumnKey(refA)]);

    const manuallyOpenedHistory = planOpenGroupThreadInLayout(
      afterExternalSettle.layout,
      refB,
    ).layout;
    const afterReconcileHistory = reconcileMultiColumnGroupLayout({
      existingLayout: manuallyOpenedHistory,
      activeThreadRef: refA,
      members: [
        makeMember("t-a"),
        makeMember("t-b", { settledOverride: "settled" }),
        makeMember("t-c"),
      ],
      liveToolCardIds: [],
      sidebarExpanded: true,
      isLiveSameGroup: true,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
    });
    expect(afterReconcileHistory.layout.visibleColumnKeys).toEqual([
      groupThreadColumnKey(refA),
      groupThreadColumnKey(refB),
    ]);
  });

  it("cleans up removed members and group dissolution peer surfaces while keeping side chats, subagents, and tools", () => {
    const refA = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-a"));
    const refB = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-b"));
    const refSide = scopeThreadRef(ENV_LOCAL, ThreadId.make("side-1"));
    const refSub = scopeThreadRef(ENV_LOCAL, ThreadId.make("sub-1"));

    const layout = planOpenGroupThreadInLayout(
      createInitialMultiColumnGroupLayout({
        activeThreadRef: refA,
        members: [makeMember("t-a"), makeMember("t-b")],
      }),
      refB,
    ).layout;

    // Removing tB from the group strips tB from visibleColumnKeys.
    const afterRemove = reconcileMultiColumnGroupLayout({
      existingLayout: layout,
      activeThreadRef: refA,
      members: [makeMember("t-a")],
      liveToolCardIds: [],
      sidebarExpanded: true,
      isLiveSameGroup: true,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
    });
    expect(afterRemove.layout.visibleColumnKeys).toEqual([groupThreadColumnKey(refA)]);
    expect(afterRemove.removedPeerThreadKeys).toEqual([scopedThreadKey(refB)]);

    // Dissolution strips peer thread surfaces while keeping side chats, subagents, and tools.
    const surfaces: RightPanelSurface[] = [
      groupPeerThreadSurface(refB, ENV_LOCAL),
      { id: "thread:side-1", kind: "thread", threadId: refSide.threadId },
      { id: "thread:sub-1", kind: "thread", threadId: refSub.threadId },
      { id: "diff", kind: "diff" },
      { id: `files:${scopedThreadKey(refB)}`, kind: "files", targetThreadRef: refB },
      {
        id: "terminal:term-host",
        kind: "terminal",
        resourceId: "term-host",
        terminalIds: ["term-host"],
        activeTerminalId: "term-host",
      },
    ];
    expect(isPortableGroupToolSurface(surfaces[4]!)).toBe(true);
    expect(isPortableGroupToolSurface(surfaces[5]!)).toBe(true);
    expect(isPortableGroupToolSurface(surfaces[0]!)).toBe(false);

    // Persisting host-owned Files, Diff, and Terminal into group layout stamps refA as owner across route switch to project B.
    const memberA = makeMember("t-a", { projectId: PROJECT_A });
    const memberB = makeMember("t-b", { projectId: PROJECT_B });
    const stamped = reconcileMultiColumnGroupLayout({
      existingLayout: null,
      activeThreadRef: refA,
      members: [memberA, memberB],
      liveToolCardIds: ["diff", "container:files", "container:terminal"],
      liveToolSurfaces: [
        { id: "diff", kind: "diff" },
        { id: "files", kind: "files" },
        {
          id: "terminal:term-host",
          kind: "terminal",
          resourceId: "term-host",
          terminalIds: ["term-host"],
          activeTerminalId: "term-host",
        },
      ],
      liveMinimizedToolSurfaceIds: ["files"],
      sidebarExpanded: true,
      isLiveSameGroup: false,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: true,
    });
    expect(stamped.layout.toolSurfaces).toEqual([
      { id: "diff", kind: "diff", targetThreadRef: refA },
      { id: `files:${scopedThreadKey(refA)}`, kind: "files", targetThreadRef: refA },
      {
        id: "terminal:term-host",
        kind: "terminal",
        resourceId: "term-host",
        terminalIds: ["term-host"],
        activeTerminalId: "term-host",
        targetThreadRef: refA,
      },
    ]);
    expect(stamped.layout.minimizedToolSurfaceIds).toEqual([`files:${scopedThreadKey(refA)}`]);
    // Switching active route to refB preserves refA as the owning checkout on all three cards.
    const afterSwitchToB = reconcileMultiColumnGroupLayout({
      existingLayout: stamped.layout,
      activeThreadRef: refB,
      members: [memberA, memberB],
      liveToolCardIds: [],
      sidebarExpanded: true,
      isLiveSameGroup: false,
      isLiveEntryFromUngrouped: false,
      mirrorLiveTools: false,
    });
    expect(afterSwitchToB.layout.toolSurfaces).toEqual(stamped.layout.toolSurfaces);

    const removed = planGroupDissolutionSurfaceIds({
      surfaces,
      activeThreadRef: refA,
      sideChatThreadIds: new Set(["side-1"]),
      previousGroupMemberKeys: new Set([scopedThreadKey(refA), scopedThreadKey(refB)]),
      isSubagentThread: (ref) => ref.threadId === refSub.threadId,
    });
    expect(removed).toEqual(["thread:t-b"]);
  });

  it("deduplicates cross-worktree and cross-project checkout targets with active thread first", () => {
    const refMain = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-main"));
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
      activeThreadRef: refMain,
      projectByKey,
      terminalHidden: false,
      canOperateTerminal: (envId) => envId === ENV_LOCAL,
      isCheckoutGitRepo: (_envId, cwd) => cwd !== "/api",
    });

    expect(targets).toEqual([
      {
        key: `${ENV_LOCAL}:${PROJECT_A}:/repo/wt-1`,
        threadRef: refMain,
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
});
