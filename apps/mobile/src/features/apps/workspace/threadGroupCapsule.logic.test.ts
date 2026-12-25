/**
 * [INPUT]: Synthetic grouped thread shells, side-chat items, capsule width/crowding states, and settle/header scenarios.
 * [OUTPUT]: Unit tests for member order and switch direction, capsule presentation, side-chat coexistence, settle transitions, group header state, and destinations.
 * [POS]: Verifies threadGroupCapsule.logic.ts without mounting native iOS/Android views.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeModule from "node:module";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { buildProjectThreadStartTurnInput } from "../../../lib/projectThreadStartTurn";
import { scopedThreadKey } from "../../../lib/scopedEntities";
import {
  selectWorkspaceDetail,
  workspaceDetailRouter,
} from "../../layout/workspace/workspace-detail-selection";
import { draftRouteIdentity } from "../../threads/thread-route-state";
import {
  buildGroupDraftNavigationDetail,
  buildGroupMemberNavigationDetail,
  canRevealGroupFeed,
  deriveMobileGroupMembers,
  executeSettleGroupMember,
  resolveGroupNewThreadDestinations,
  resolveGroupSheetInitialDetent,
  resolveGroupSlide,
  resolveGroupSwitchDirection,
  resolveGroupWorkspaceCapsulePresentation,
  resolveMobileGroupHeaderState,
  resolveSettleCurrentGroupMemberOutcome,
} from "./threadGroupCapsule.logic";
import type { MobileSideChatItem } from "./threadSideChatsCapsule.logic";

const requireNavigation = NodeModule.createRequire(
  NodeModule.createRequire(import.meta.url).resolve("@react-navigation/native/package.json"),
);
const { StackRouter } = requireNavigation("@react-navigation/routers") as {
  StackRouter: typeof import("@react-navigation/native").StackRouter;
};

const ENV_LOCAL = EnvironmentId.make("env-local");
const ENV_REMOTE = EnvironmentId.make("env-remote");
const PROJECT_A = ProjectId.make("project-a");
const PROJECT_B = ProjectId.make("project-b");
const NOW = "2026-12-21T10:00:00.000Z";
const GROUP_ALPHA: ThreadGroup = { id: "group-alpha", name: "Checkout Redesign" };

function makeGroupShell(overrides: {
  readonly id: string;
  readonly title: string;
  readonly environmentId?: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly group?: ThreadGroup | null;
  readonly archivedAt?: string | null;
  readonly settledOverride?: "settled" | "active" | null;
  readonly settledAt?: string | null;
  readonly pinnedAt?: string | null;
  readonly snoozedUntil?: string | null;
  readonly snoozedAt?: string | null;
  readonly updatedAt?: string;
  readonly lastVisitedAt?: string | null;
  readonly latestRun?: EnvironmentThreadShell["latestRun"];
  readonly runtime?: EnvironmentThreadShell["runtime"];
  readonly hasPendingApprovals?: boolean;
  readonly hasPendingUserInput?: boolean;
  readonly pendingSubagentRequest?: EnvironmentThreadShell["pendingSubagentRequest"];
  readonly pendingGuestMessageCount?: number;
  readonly connectionPhase?: EnvironmentThreadShell["connectionPhase"];
  readonly blockedOnThreadWait?: boolean;
  readonly remoteWorking?: boolean;
}): EnvironmentThreadShell {
  const id = ThreadId.make(overrides.id);
  const environmentId = overrides.environmentId ?? ENV_LOCAL;
  const projectId = overrides.projectId ?? PROJECT_A;
  const updatedAt = overrides.updatedAt ?? "2026-12-21T09:00:00.000Z";
  return {
    environmentId,
    id,
    projectId,
    title: overrides.title,
    group: overrides.group === undefined ? GROUP_ALPHA : overrides.group,
    archivedAt: overrides.archivedAt ?? null,
    settledOverride: overrides.settledOverride ?? null,
    settledAt: overrides.settledAt ?? null,
    pinnedAt: overrides.pinnedAt ?? null,
    snoozedUntil: overrides.snoozedUntil ?? null,
    snoozedAt: overrides.snoozedAt ?? null,
    updatedAt,
    createdAt: updatedAt,
    lastVisitedAt: overrides.lastVisitedAt ?? null,
    latestRun: overrides.latestRun ?? null,
    latestUserMessageAt: null,
    runtime: overrides.runtime ?? null,
    hasPendingApprovals: overrides.hasPendingApprovals ?? false,
    hasPendingUserInput: overrides.hasPendingUserInput ?? false,
    pendingSubagentRequest: overrides.pendingSubagentRequest ?? null,
    pendingGuestMessageCount: overrides.pendingGuestMessageCount ?? 0,
    pendingBackgroundTasks: [],
    connectionPhase: overrides.connectionPhase,
    blockedOnThreadWait: overrides.blockedOnThreadWait,
    remoteWorking: overrides.remoteWorking,
    source: {
      id,
      title: overrides.title,
      createdAt: DateTime.makeUnsafe(updatedAt),
      updatedAt: DateTime.makeUnsafe(updatedAt),
      pendingRuntimeRequest: null,
      lineage: { parentThreadId: null, sideChat: false },
    },
  } as unknown as EnvironmentThreadShell;
}

function makeSideChatItem(overrides: {
  readonly id: string;
  readonly title: string;
  readonly status: MobileSideChatItem["status"];
}): MobileSideChatItem {
  const shell = makeGroupShell({ id: overrides.id, title: overrides.title, group: null });
  return {
    id: ThreadId.make(overrides.id),
    title: overrides.title,
    status: overrides.status,
    updatedAt: shell.updatedAt,
    shell,
  };
}

describe("threadGroupCapsule.logic", () => {
  it("sorts group members by attention > working > other and isolates settled history at the bottom", () => {
    const current = makeGroupShell({
      id: "t-current",
      title: "Current idle",
      updatedAt: "2026-12-21T09:30:00.000Z",
    });
    const archived = makeGroupShell({
      id: "t-archived",
      title: "Archived member",
      archivedAt: "2026-12-21T08:00:00.000Z",
    });
    const otherGroup = makeGroupShell({
      id: "t-other-group",
      title: "Other group",
      group: { id: "group-beta", name: "Other" },
    });
    const limited = makeGroupShell({
      id: "t-limited",
      title: "Usage limited",
      runtime: { status: "failed", lastErrorClass: "usage_limit" } as never,
    });
    const failed = makeGroupShell({
      id: "t-failed",
      title: "Failed build",
      runtime: { status: "failed" } as never,
    });
    const approval = makeGroupShell({
      id: "t-approval",
      title: "Needs approval",
      hasPendingApprovals: true,
    });
    const input = makeGroupShell({
      id: "t-input",
      title: "Needs input",
      hasPendingUserInput: true,
    });
    const working = makeGroupShell({
      id: "t-working",
      title: "Running tests",
      runtime: { status: "running" } as never,
    });
    const preparing = makeGroupShell({
      id: "t-preparing",
      title: "Preparing worktree",
      runtime: { status: "preparing" } as never,
    });
    const idleOther = makeGroupShell({
      id: "t-idle-other",
      title: "Idle remote",
      environmentId: ENV_REMOTE,
      projectId: PROJECT_B,
      group: { ...GROUP_ALPHA, icon: { kind: "emoji", emoji: "🚀" } },
      updatedAt: "2026-12-21T09:45:00.000Z",
    });
    const settledOld = makeGroupShell({
      id: "t-settled-old",
      title: "Settled older",
      settledOverride: "settled",
      settledAt: "2026-12-21T07:00:00.000Z",
    });
    const settledNew = makeGroupShell({
      id: "t-settled-new",
      title: "Settled newer",
      settledOverride: "settled",
      settledAt: "2026-12-21T09:50:00.000Z",
    });

    const projection = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [
        archived,
        otherGroup,
        idleOther,
        settledOld,
        working,
        failed,
        current,
        preparing,
        limited,
        approval,
        input,
        settledNew,
      ],
      now: NOW,
    });

    expect(projection).not.toBeNull();
    expect(projection!.group.icon).toEqual({ kind: "emoji", emoji: "🚀" });
    expect(projection!.hasMultipleProjects).toBe(true);
    expect(projection!.hasMultipleEnvironments).toBe(true);
    expect(
      projection!.activeMembers.map((member) => [member.id, member.bucket, member.status]),
    ).toEqual([
      ["t-input", "attention", "input"],
      ["t-approval", "attention", "approval"],
      ["t-limited", "attention", "limited"],
      ["t-failed", "attention", "failed"],
      ["t-working", "working", "working"],
      ["t-preparing", "working", "preparing"],
      ["t-idle-other", "other", "ready"],
      ["t-current", "other", "ready"],
    ]);
    expect(projection!.otherActiveMembers.map((member) => member.id)).toEqual([
      "t-input",
      "t-approval",
      "t-limited",
      "t-failed",
      "t-working",
      "t-preparing",
      "t-idle-other",
    ]);
    expect(projection!.settledMembers.map((member) => [member.id, member.bucket])).toEqual([
      ["t-settled-new", "settled"],
      ["t-settled-old", "settled"],
    ]);
  });

  it("applies 3-tier adaptive widths and merges coexisting side chats into a single sheet trigger", () => {
    const current = makeGroupShell({ id: "t-current", title: "Current" });
    const siblingA = makeGroupShell({
      id: "t-a",
      title: "API migration",
      runtime: { status: "running" } as never,
    });
    const siblingB = makeGroupShell({
      id: "t-b",
      title: "Mobile polish",
      hasPendingApprovals: true,
    });
    const settled = makeGroupShell({
      id: "t-settled",
      title: "Old spike",
      settledOverride: "settled",
    });

    const oneActiveOnly = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [current, siblingA],
      now: NOW,
    })!;
    // 1 other active member, no history, no side chats, ample width -> single direct-switch mode.
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: oneActiveOnly.otherActiveMembers,
        otherSettledMembers: oneActiveOnly.otherSettledMembers,
        sideChats: [],
        crowded: false,
        availableWidth: 220,
      }),
    ).toMatchObject({
      mode: "single",
      action: "open-group-member",
      count: 1,
      priorityStatus: "working",
      titleMaxWidth: 152,
    });

    // Narrow pane or crowded capsule compacts the single member while preserving direct-switch action.
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: oneActiveOnly.otherActiveMembers,
        otherSettledMembers: oneActiveOnly.otherSettledMembers,
        sideChats: [],
        crowded: false,
        availableWidth: 110,
      }),
    ).toMatchObject({
      mode: "compact",
      action: "open-group-member",
      count: 1,
      priorityStatus: "working",
    });
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: oneActiveOnly.otherActiveMembers,
        otherSettledMembers: oneActiveOnly.otherSettledMembers,
        sideChats: [],
        crowded: true,
        availableWidth: 260,
      }),
    ).toMatchObject({
      mode: "compact",
      action: "open-group-member",
      count: 1,
    });

    // 1 other active member + settled history forces count mode (opens sheet instead of single switch).
    const activeWithHistory = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [current, siblingA, settled],
      now: NOW,
    })!;
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: activeWithHistory.otherActiveMembers,
        otherSettledMembers: activeWithHistory.otherSettledMembers,
        sideChats: [],
        crowded: false,
        availableWidth: 240,
      }),
    ).toMatchObject({
      mode: "count",
      action: "open-sheet",
      count: 2,
      otherGroupCount: 2,
      sideChatCount: 0,
      priorityStatus: "working",
    });

    // 1 other active member + 1 coexisting side chat with approval merges into one sheet trigger
    // and surfaces the side chat's higher-urgency approval status on the shared capsule dot.
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: oneActiveOnly.otherActiveMembers,
        otherSettledMembers: [],
        sideChats: [makeSideChatItem({ id: "sc-1", title: "Quick check", status: "approval" })],
        crowded: false,
        availableWidth: 240,
      }),
    ).toMatchObject({
      mode: "count",
      action: "open-sheet",
      count: 2,
      otherGroupCount: 1,
      sideChatCount: 1,
      priorityStatus: "approval",
    });

    // 2+ active members compact cleanly at large font scale or crowded capsule.
    const twoActive = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [current, siblingA, siblingB],
      now: NOW,
    })!;
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: twoActive.otherActiveMembers,
        otherSettledMembers: [],
        sideChats: [],
        crowded: false,
        availableWidth: 210,
        fontScale: 1.5,
      }),
    ).toMatchObject({
      mode: "compact",
      action: "open-sheet",
      count: 2,
      priorityStatus: "approval",
    });

    // 0 other group members -> returns null so caller keeps plain ThreadSideChatsCapsule behavior.
    expect(
      resolveGroupWorkspaceCapsulePresentation({
        otherActiveMembers: [],
        otherSettledMembers: [],
        sideChats: [makeSideChatItem({ id: "sc-1", title: "Side", status: "idle" })],
        crowded: false,
        availableWidth: 240,
      }),
    ).toBeNull();
  });

  it("switches to the highest-urgency remaining active member on settle, or returns home when settling the last active member", () => {
    const current = makeGroupShell({ id: "t-current", title: "Current" });
    const idleSibling = makeGroupShell({ id: "t-idle", title: "Idle sibling" });
    const urgentSibling = makeGroupShell({
      id: "t-urgent",
      title: "Approval sibling",
      hasPendingApprovals: true,
    });
    const settledSibling = makeGroupShell({
      id: "t-settled",
      title: "Already settled",
      settledOverride: "settled",
    });

    const multiActive = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [current, idleSibling, urgentSibling, settledSibling],
      now: NOW,
    })!;
    expect(
      resolveSettleCurrentGroupMemberOutcome({
        currentThreadKey: scopedThreadKey(current.environmentId, current.id),
        activeMembers: multiActive.activeMembers,
      }),
    ).toMatchObject({
      kind: "switch",
      target: { id: "t-urgent" },
    });

    const lastActive = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [current, settledSibling],
      now: NOW,
    })!;
    expect(
      resolveSettleCurrentGroupMemberOutcome({
        currentThreadKey: scopedThreadKey(current.environmentId, current.id),
        activeMembers: lastActive.activeMembers,
      }),
    ).toEqual({ kind: "return-home" });
  });

  it("computes group-level header triage states (Pinned > Active > Snoozed > Settled) and cross-host destinations", () => {
    const activeA = makeGroupShell({
      id: "t-a",
      title: "Active A",
      pinnedAt: "2026-12-21T08:00:00.000Z",
    });
    const activeB = makeGroupShell({
      id: "t-b",
      title: "Active B",
      environmentId: ENV_REMOTE,
      projectId: PROJECT_B,
    });
    const activeState = resolveMobileGroupHeaderState({
      currentThread: activeA,
      members: [activeA, activeB],
      now: NOW,
    })!;
    expect(activeState).toMatchObject({
      isAllSettled: false,
      isGroupPinned: true,
      isGroupSnoozed: false,
      canPin: false,
      canUnpin: true,
      canSnoozeGroup: true,
      canWakeGroup: false,
      canSettleGroup: true,
      canReopenGroup: false,
      canSettleCurrent: true,
      canReopenCurrent: false,
    });

    // Mixed active + snoozed + settled group pins ONLY active members, never reopening settled or waking snoozed.
    const mixedActive = makeGroupShell({ id: "t-mix-a", title: "Mixed Active" });
    const mixedSnoozed = makeGroupShell({
      id: "t-mix-sn",
      title: "Mixed Snoozed",
      snoozedUntil: "2026-12-21T14:00:00.000Z",
      snoozedAt: "2026-12-21T09:00:00.000Z",
    });
    const mixedSettled = makeGroupShell({
      id: "t-mix-done",
      title: "Mixed Settled",
      settledOverride: "settled",
    });
    const mixedState = resolveMobileGroupHeaderState({
      currentThread: mixedActive,
      members: [mixedActive, mixedSnoozed, mixedSettled],
      now: NOW,
    })!;
    expect(mixedState.canPin).toBe(true);
    expect(mixedState.pinnableMembers.map((m) => m.id)).toEqual(["t-mix-a"]);

    // Mixed-permission group disables whole-group actions when ANY intended target lacks capability.
    const readonlyRemote = makeGroupShell({
      id: "t-ro",
      title: "Read-only remote",
      environmentId: ENV_REMOTE,
      projectId: PROJECT_B,
    });
    const mixedPermState = resolveMobileGroupHeaderState({
      currentThread: mixedActive,
      members: [mixedActive, readonlyRemote],
      now: NOW,
      canPinMember: (member) => member.environmentId === ENV_LOCAL,
      canSnoozeMember: (member) => member.environmentId === ENV_LOCAL,
      canSettleMember: (member) => member.environmentId === ENV_LOCAL,
    })!;
    expect(mixedPermState).toMatchObject({
      canPin: false,
      canSnoozeGroup: false,
      canSettleGroup: false,
      canSettleCurrent: true,
    });

    // Partially snoozable group (one active member awaiting approval) disables Snooze group.
    const approvalMember = makeGroupShell({
      id: "t-approval",
      title: "Awaiting approval",
      hasPendingApprovals: true,
    });
    const partialSnoozeState = resolveMobileGroupHeaderState({
      currentThread: mixedActive,
      members: [mixedActive, approvalMember],
      now: NOW,
    })!;
    expect(partialSnoozeState.canSnoozeGroup).toBe(false);

    // All unsettled members snoozed -> group is Snoozed, offers Wake group and hides Pin/Snooze.
    const snoozedA = makeGroupShell({
      id: "t-sa",
      title: "Snoozed A",
      snoozedUntil: "2026-12-21T14:00:00.000Z",
      snoozedAt: "2026-12-21T09:00:00.000Z",
    });
    const snoozedState = resolveMobileGroupHeaderState({
      currentThread: snoozedA,
      members: [snoozedA],
      now: NOW,
    })!;
    expect(snoozedState).toMatchObject({
      isGroupSnoozed: true,
      canWakeGroup: true,
      canSnoozeGroup: false,
      canPin: false,
      canSettleGroup: true,
    });

    // All members settled -> offers Reopen group and Reopen this thread.
    const settledOnly = makeGroupShell({
      id: "t-done",
      title: "Done",
      settledOverride: "settled",
    });
    const settledState = resolveMobileGroupHeaderState({
      currentThread: settledOnly,
      members: [settledOnly],
      now: NOW,
    })!;
    expect(settledState).toMatchObject({
      isAllSettled: true,
      canReopenGroup: true,
      canSettleGroup: false,
      canReopenCurrent: true,
      canSettleCurrent: false,
      canSnoozeGroup: false,
    });

    // Cross-machine destinations deduplicate (env, project) and attach machine labels only when >1 host.
    const crossHost = resolveGroupNewThreadDestinations({
      members: [activeA, activeB, activeA],
      projectLabel: (ref) => (ref.projectId === PROJECT_A ? "Bottega" : "Relay"),
      environmentLabel: (envId) => (envId === ENV_LOCAL ? "MacBook" : "Mac mini"),
    });
    expect(crossHost).toEqual([
      {
        projectRef: { environmentId: ENV_LOCAL, projectId: PROJECT_A },
        projectLabel: "Bottega",
        environmentLabel: "MacBook",
      },
      {
        projectRef: { environmentId: ENV_REMOTE, projectId: PROJECT_B },
        projectLabel: "Relay",
        environmentLabel: "Mac mini",
      },
    ]);

    const singleHost = resolveGroupNewThreadDestinations({
      members: [activeA],
      projectLabel: () => "Bottega",
      environmentLabel: () => "MacBook",
    });
    expect(singleHost).toEqual([
      {
        projectRef: { environmentId: ENV_LOCAL, projectId: PROJECT_A },
        projectLabel: "Bottega",
        environmentLabel: null,
      },
    ]);

    expect(
      resolveGroupSheetInitialDetent({
        activeCount: 2,
        settledCount: 0,
        sideChatCount: 0,
        hasNewThreadAction: true,
        hasNewSideChatAction: false,
      }),
    ).toBe(0.42);
    expect(
      resolveGroupSheetInitialDetent({
        activeCount: 3,
        settledCount: 2,
        sideChatCount: 1,
        hasNewThreadAction: true,
        hasNewSideChatAction: true,
      }),
    ).toBe(0.72);
  });

  it("slides in sheet order, including jumps across computers with identical thread IDs", () => {
    const first = makeGroupShell({ id: "same", title: "First", hasPendingApprovals: true });
    const middle = makeGroupShell({ id: "other", title: "Middle" });
    const last = makeGroupShell({
      id: "same",
      title: "Last",
      environmentId: ENV_REMOTE,
      settledOverride: "settled",
    });
    const { allMembers } = deriveMobileGroupMembers({
      currentThread: middle,
      allShells: [last, middle, first],
      now: NOW,
    })!;
    const a = scopedThreadKey(first.environmentId, first.id);
    const b = scopedThreadKey(middle.environmentId, middle.id);
    const c = scopedThreadKey(last.environmentId, last.id);
    expect(resolveGroupSwitchDirection(allMembers, a, c)).toBe(1);
    expect(resolveGroupSwitchDirection(allMembers, c, a)).toBe(-1);
    expect(resolveGroupSwitchDirection(allMembers, b, c)).toBe(1);
    expect(resolveGroupSwitchDirection(allMembers, b, b)).toBe(0);
    expect(resolveGroupSwitchDirection(allMembers, b, "removed")).toBe(0);
    expect(resolveGroupSwitchDirection(allMembers, "removed", a)).toBe(0);
  });

  it("keeps the visible source when the user switches back before the next list appears", () => {
    const forward = { from: "a", to: "b", direction: 1 };
    const back = { from: "b", to: "a", direction: -1 };
    expect(resolveGroupSlide(forward, 0.04, back)).toEqual({ ...forward, returning: true });
    expect(resolveGroupSlide(forward, 0.9, back)).toEqual(back);
    expect(resolveGroupSlide(null, 1, forward)).toEqual(forward);
    const unrelated = { from: "x", to: "y", direction: 1 };
    expect(resolveGroupSlide(forward, 0.04, unrelated)).toEqual(unrelated);
  });

  it("waits for short conversations to clear the composer without delaying long ones", () => {
    const short = { contentLength: 827.4, scrollLength: 827.4 };
    expect(canRevealGroupFeed(short, 675.8, 152, "unavailable")).toBe(false);
    expect(canRevealGroupFeed(short, 675.8, 152, "loading")).toBe(false);
    expect(canRevealGroupFeed(null, 0, 152, "unavailable")).toBe(false);
    expect(canRevealGroupFeed(null, 0, 152, "ready")).toBe(true);
    expect(canRevealGroupFeed(short, 737.5, 152, "ready")).toBe(false);
    expect(canRevealGroupFeed(short, 675.8, 152, "ready")).toBe(true);
    expect(canRevealGroupFeed({ ...short, contentLength: 2340 }, 2200, 152, "ready")).toBe(true);
    expect(canRevealGroupFeed(short, 827.4, 0, "ready")).toBe(true);
  });

  it("replaces Thread in place without stacking so Back always returns directly to Home", () => {
    const baseRouter = StackRouter({});
    const router = { ...baseRouter, ...workspaceDetailRouter(baseRouter) };
    const options = { routeNames: ["Home", "Thread"], routeParamList: {}, routeGetIdList: {} };
    const initial = router.getInitialState(options);

    const threadA = makeGroupShell({ id: "t-a", title: "Thread A" });
    const threadB = makeGroupShell({ id: "t-b", title: "Thread B" });
    const threadC = makeGroupShell({ id: "t-c", title: "Thread C", environmentId: ENV_REMOTE });

    const onA = router.getStateForAction(
      initial,
      selectWorkspaceDetail(buildGroupMemberNavigationDetail(threadA)) as never,
      options,
    );
    if (!onA || onA.stale !== false) throw new Error("Expected live stack state on A");
    const onB = router.getStateForAction(
      onA,
      selectWorkspaceDetail(buildGroupMemberNavigationDetail(threadB)) as never,
      options,
    );
    if (!onB || onB.stale !== false) throw new Error("Expected live stack state on B");
    const onC = router.getStateForAction(
      onB,
      selectWorkspaceDetail(buildGroupMemberNavigationDetail(threadC)) as never,
      options,
    );
    if (!onC || onC.stale !== false) throw new Error("Expected live stack state on C");

    expect(onC.routes.map((route) => route.name)).toEqual(["Home", "Thread"]);
    expect(onC.index).toBe(1);
    // Reusing the Thread route key ensures in-place replacement with zero stack accumulation.
    expect(onC.routes[1]!.key).toBe(onA.routes[1]!.key);
    expect(onC.routes[1]!.params).toEqual({
      environmentId: String(ENV_REMOTE),
      threadId: "t-c",
    });
  });

  it("executes single-thread settle with next-active switch, last-member Home return, and failure safety", async () => {
    const current = makeGroupShell({ id: "t-current", title: "Current" });
    const urgent = makeGroupShell({
      id: "t-urgent",
      title: "Needs Approval",
      hasPendingApprovals: true,
    });
    const idle = makeGroupShell({ id: "t-idle", title: "Idle" });
    const projection = deriveMobileGroupMembers({
      currentThread: current,
      allShells: [current, idle, urgent],
      now: NOW,
    })!;
    const currentKey = scopedThreadKey(ENV_LOCAL, current.id);
    const currentItem = projection.activeMembers.find((member) => member.isCurrent)!;
    const siblingItem = projection.otherActiveMembers.find((member) => member.id === idle.id)!;

    // Settling a sibling keeps current view intact.
    const switched: string[] = [];
    let returnedHome = 0;
    await executeSettleGroupMember({
      member: siblingItem,
      currentThreadKey: currentKey,
      activeMembers: projection.activeMembers,
      settleThread: async () => true,
      switchToMember: (shell) => switched.push(String(shell.id)),
      returnHome: () => {
        returnedHome += 1;
      },
    });
    expect(switched).toEqual([]);
    expect(returnedHome).toBe(0);

    // Settling the current thread switches to the highest-urgency active sibling.
    await executeSettleGroupMember({
      member: currentItem,
      currentThreadKey: currentKey,
      activeMembers: projection.activeMembers,
      settleThread: async () => true,
      switchToMember: (shell) => switched.push(String(shell.id)),
      returnHome: () => {
        returnedHome += 1;
      },
    });
    expect(switched).toEqual(["t-urgent"]);
    expect(returnedHome).toBe(0);

    // Failed settle never navigates away.
    const failed = await executeSettleGroupMember({
      member: currentItem,
      currentThreadKey: currentKey,
      activeMembers: [currentItem],
      settleThread: async () => false,
      switchToMember: (shell) => switched.push(String(shell.id)),
      returnHome: () => {
        returnedHome += 1;
      },
    });
    expect(failed).toBe(false);
    expect(returnedHome).toBe(0);

    // Settling the last active member returns Home.
    await executeSettleGroupMember({
      member: currentItem,
      currentThreadKey: currentKey,
      activeMembers: [currentItem],
      settleThread: async () => true,
      switchToMember: (shell) => switched.push(String(shell.id)),
      returnHome: () => {
        returnedHome += 1;
      },
    });
    expect(returnedHome).toBe(1);
  });

  it("carries group membership through draft route params, draft identity, and thread bootstrap", () => {
    const draftDetail = buildGroupDraftNavigationDetail({
      requestId: "req-1",
      projectRef: { environmentId: ENV_REMOTE, projectId: PROJECT_B },
      group: GROUP_ALPHA,
    });
    expect(draftDetail).toEqual({
      name: "Thread",
      params: {
        draft: {
          requestId: "req-1",
          environmentId: String(ENV_REMOTE),
          projectId: String(PROJECT_B),
          group: GROUP_ALPHA,
        },
      },
    });

    const otherGroup: ThreadGroup = { id: "group-beta", name: "Other" };
    expect(draftRouteIdentity(draftDetail.params.draft)).not.toBe(
      draftRouteIdentity({ ...draftDetail.params.draft, group: otherGroup }),
    );
    expect(draftRouteIdentity(draftDetail.params.draft)).not.toBe(
      draftRouteIdentity({ ...draftDetail.params.draft, group: undefined }),
    );

    const turnInput = buildProjectThreadStartTurnInput({
      projectId: PROJECT_B,
      projectCwd: "/workspace/api",
      threadId: "thread-in-group",
      commandId: "cmd-1",
      messageId: "msg-1",
      createdAt: NOW,
      text: "Wire group payment endpoint",
      uploadedAttachments: [],
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.6-sol" },
      runtimeMode: "full-access",
      interactionMode: "default",
      workspaceMode: "local",
      branch: null,
      worktreePath: null,
      startFromOrigin: false,
      group: GROUP_ALPHA,
    });
    expect(turnInput.bootstrap.createThread.group).toEqual(GROUP_ALPHA);
  });
});
