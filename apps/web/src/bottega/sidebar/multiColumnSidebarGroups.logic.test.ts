/**
 * [INPUT]: Synthetic thread shells, folder groups, and multiColumnSidebarGroups.logic pure functions.
 * [OUTPUT]: Unit tests covering gating, non-splitting section priority, status ranking, wake time, group navigation, action targets, project-folder placement, and rendered thread lookup merging.
 * [POS]: Unit test suite beside apps/web/src/bottega/sidebar/multiColumnSidebarGroups.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "~/test-fixtures";
import {
  groupHasAvailableMember,
  isMultiColumnSidebarGroupsActive,
  mergeMultiColumnThreadByKey,
  projectMultiColumnSidebar,
  resolveMultiColumnGroupActionTargets,
  resolveMultiColumnGroupHeadingStatus,
  resolveMultiColumnGroupSection,
  resolveMultiColumnGroupWakeAt,
  type MultiColumnFolderGroupInput,
  type MultiColumnGroupThreadInput,
} from "./multiColumnSidebarGroups.logic";

const NOW = "2026-06-10T12:00:00.000Z";
const ENV_LOCAL = EnvironmentId.make("local");
const ENV_REMOTE = EnvironmentId.make("remote");
const PROJECT_A = ProjectId.make("proj-a");
const PROJECT_B = ProjectId.make("proj-b");

function makeThread(
  id: string,
  overrides: Partial<MultiColumnGroupThreadInput> = {},
): MultiColumnGroupThreadInput {
  const base = makeThreadFixture({
    id: ThreadId.make(id),
    projectId: PROJECT_A,
    title: `Thread ${id}`,
    createdAt: "2026-06-10T09:00:00.000Z",
    updatedAt: "2026-06-10T10:00:00.000Z",
  });
  return {
    ...base,
    environmentId: ENV_LOCAL,
    archivedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedAt: null,
    snoozedUntil: null,
    lastVisitedAt: null,
    latestUserMessageAt: null,
    latestUserAuthoredMessageAt: null,
    latestRun: null,
    runtime: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    pendingBackgroundTasks: [],
    goal: null,
    group: null,
    pullRequests: [],
    linkedPullRequest: null,
    branchPullRequest: null,
    ...overrides,
  };
}

function makeFolder(
  projectKey: string,
  refs: ReadonlyArray<{ readonly environmentId: EnvironmentId; readonly projectId: ProjectId }>,
): MultiColumnFolderGroupInput {
  return { projectKey, memberProjectRefs: refs };
}

function projectWithDefaults(
  threads: readonly MultiColumnGroupThreadInput[],
  overrides: Partial<
    Parameters<
      typeof projectMultiColumnSidebar<MultiColumnFolderGroupInput, MultiColumnGroupThreadInput>
    >[0]
  > = {},
) {
  const folderGroups = overrides.folderGroups ?? null;
  const partition = partitionThreadList({
    threads: threads.map((t) => ({
      ...t,
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: t.id },
      handoff: null,
      hasActionableProposedPlan: false,
      interactionMode: "default" as const,
    })),
    now: overrides.now ?? NOW,
    sortActiveBySend: folderGroups !== null,
  });
  return projectMultiColumnSidebar({
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
    isMobile: false,
    compactSheet: false,
    isThreadGroupsEnabled: () => true,
    allVisibleThreads: threads,
    scopedVisibleThreads: threads,
    pinnedThreads: partition.pinnedThreads,
    activeThreads: partition.activeThreads,
    workingThreads: partition.workingThreads,
    visibleWorkingThreads: partition.workingThreads,
    snoozedThreads: partition.snoozedThreads,
    settledThreads: partition.settledThreads,
    now: NOW,
    localLastVisitedAtById: {},
    routeRowThreadKey: null,
    parkedRouteThreadKey: null,
    snoozedShelfExpanded: true,
    settledShelfExpanded: true,
    settledLimit: 10,
    folderGroups: null,
    crossProjectGroupPlacement: "primary-project",
    ...overrides,
  });
}

describe("isMultiColumnSidebarGroupsActive", () => {
  const group: ThreadGroup = { id: "g1", name: "Launch" };
  const groupedThread = makeThread("t1", { group });

  it("activates only for desktop wide multi-column with an enabled grouped thread", () => {
    expect(
      isMultiColumnSidebarGroupsActive({
        desktopWorkspaceLayout: "multi-column",
        topTabBarEnabled: false,
        isMobile: false,
        compactSheet: false,
        isThreadGroupsEnabled: () => true,
        threads: [groupedThread],
      }),
    ).toBe(true);

    // Non-multi-column layouts stay off
    for (const desktopWorkspaceLayout of ["default", "top-tab-bar"] as const) {
      expect(
        isMultiColumnSidebarGroupsActive({
          desktopWorkspaceLayout,
          topTabBarEnabled: desktopWorkspaceLayout === "top-tab-bar",
          isMobile: false,
          compactSheet: false,
          isThreadGroupsEnabled: () => true,
          threads: [groupedThread],
        }),
      ).toBe(false);
    }

    // Mobile and narrow compactSheet stay off
    expect(
      isMultiColumnSidebarGroupsActive({
        desktopWorkspaceLayout: "multi-column",
        topTabBarEnabled: false,
        isMobile: true,
        compactSheet: false,
        isThreadGroupsEnabled: () => true,
        threads: [groupedThread],
      }),
    ).toBe(false);
    expect(
      isMultiColumnSidebarGroupsActive({
        desktopWorkspaceLayout: "multi-column",
        topTabBarEnabled: false,
        isMobile: false,
        compactSheet: true,
        isThreadGroupsEnabled: () => true,
        threads: [groupedThread],
      }),
    ).toBe(false);

    // Environment with threadGroupsEnabled === false stays off
    expect(
      isMultiColumnSidebarGroupsActive({
        desktopWorkspaceLayout: "multi-column",
        topTabBarEnabled: false,
        isMobile: false,
        compactSheet: false,
        isThreadGroupsEnabled: () => false,
        threads: [groupedThread],
      }),
    ).toBe(false);

    // No grouped threads stays off
    expect(
      isMultiColumnSidebarGroupsActive({
        desktopWorkspaceLayout: "multi-column",
        topTabBarEnabled: false,
        isMobile: false,
        compactSheet: false,
        isThreadGroupsEnabled: () => true,
        threads: [makeThread("solo")],
      }),
    ).toBe(false);
  });
});

describe("non-splitting single-row section ownership", () => {
  const group: ThreadGroup = { id: "g-split", name: "Checkout Flow" };

  it("places a group with pinned + settled/snoozed members exclusively in Pinned", () => {
    const members = [
      makeThread("m1", { group, pinnedAt: "2026-06-10T10:00:00.000Z" }),
      makeThread("m2", {
        group,
        settledOverride: "settled",
        settledAt: "2026-06-10T11:00:00.000Z",
      }),
      makeThread("m3", { group, snoozedUntil: "2026-06-11T09:00:00.000Z" }),
    ];
    expect(resolveMultiColumnGroupSection(members, NOW)).toBe("pinned");

    const projected = projectWithDefaults(members);
    expect(projected.active).toBe(true);
    expect(projected.pinnedGroups).toHaveLength(1);
    expect(projected.activeGroups).toHaveLength(0);
    expect(projected.snoozedGroups).toHaveLength(0);
    expect(projected.settledGroups).toHaveLength(0);
    expect(projected.snoozedCount).toBe(0);
    expect(projected.settledCount).toBe(0);
    expect(projected.pinnedGroups[0]!.members).toHaveLength(3);
  });

  it("places a group with active + settled + snoozed members exclusively in Active without leaking to Settled or Snoozed", () => {
    const members = [
      makeThread("m1", { group }),
      makeThread("m2", {
        group,
        settledOverride: "settled",
        settledAt: "2026-06-10T11:00:00.000Z",
      }),
      makeThread("m3", { group, snoozedUntil: "2026-06-11T09:00:00.000Z" }),
    ];
    expect(resolveMultiColumnGroupSection(members, NOW)).toBe("active");

    const projected = projectWithDefaults(members);
    expect(projected.activeGroups).toHaveLength(1);
    expect(projected.pinnedGroups).toHaveLength(0);
    expect(projected.snoozedGroups).toHaveLength(0);
    expect(projected.settledGroups).toHaveLength(0);
    expect(projected.ungroupedSettledThreads).toHaveLength(0);
    expect(projected.ungroupedSnoozedThreads).toHaveLength(0);
    expect(projected.snoozedCount).toBe(0);
    expect(projected.settledCount).toBe(0);
  });

  it("places a group with snoozed + settled members (no active) exclusively in Snoozed with nearest wake time", () => {
    const members = [
      makeThread("m1", { group, snoozedUntil: "2026-06-12T09:00:00.000Z" }),
      makeThread("m2", { group, snoozedUntil: "2026-06-10T15:00:00.000Z" }),
      makeThread("m3", {
        group,
        settledOverride: "settled",
        settledAt: "2026-06-10T11:00:00.000Z",
      }),
    ];
    expect(resolveMultiColumnGroupSection(members, NOW)).toBe("snoozed");
    expect(resolveMultiColumnGroupWakeAt(members, NOW)).toBe("2026-06-10T15:00:00.000Z");

    const projected = projectWithDefaults(members);
    expect(projected.snoozedGroups).toHaveLength(1);
    expect(projected.snoozedGroups[0]!.wakeAt).toBe("2026-06-10T15:00:00.000Z");
    expect(projected.settledGroups).toHaveLength(0);
    expect(projected.snoozedCount).toBe(1);
    expect(projected.settledCount).toBe(0);
  });

  it("places a group in Settled only when all non-archived members are settled", () => {
    const members = [
      makeThread("m1", {
        group,
        settledOverride: "settled",
        settledAt: "2026-06-10T10:00:00.000Z",
      }),
      makeThread("m2", {
        group,
        settledOverride: "settled",
        settledAt: "2026-06-10T11:00:00.000Z",
      }),
    ];
    expect(resolveMultiColumnGroupSection(members, NOW)).toBe("settled");

    const projected = projectWithDefaults(members);
    expect(projected.settledGroups).toHaveLength(1);
    expect(projected.activeGroups).toHaveLength(0);
    expect(projected.settledCount).toBe(1);
  });

  it("places a fully settled group in Settled even when members retain stale pinnedAt", () => {
    const allSettledWithStalePins = [
      makeThread("m1", { group, pinnedAt: "2026-06-10T10:00:00.000Z", settledOverride: "settled" }),
      makeThread("m2", { group, pinnedAt: "2026-06-10T10:05:00.000Z", settledOverride: "settled" }),
    ];
    expect(resolveMultiColumnGroupSection(allSettledWithStalePins, NOW)).toBe("settled");

    const partialStalePin = [
      makeThread("m1", { group, pinnedAt: "2026-06-10T10:00:00.000Z", settledOverride: "settled" }),
      makeThread("m2", { group, settledOverride: "settled" }),
    ];
    expect(resolveMultiColumnGroupSection(partialStalePin, NOW)).toBe("settled");
  });
});

describe("status aggregation, PR count, and action targets", () => {
  const group: ThreadGroup = {
    id: "g-meta",
    name: "Release",
    icon: { kind: "emoji", emoji: "🚀" },
  };

  it("picks highest urgency status by HEADING_STATUS_RANK and ignores stale settled unread done", () => {
    const working = makeThread("t-work", {
      group,
      runtime: {
        status: "running",
        activeTurnId: null,
        lastError: null,
        providerName: "codex",
        runtimeMode: "auto",
        updatedAt: NOW,
      } as unknown as MultiColumnGroupThreadInput["runtime"],
    });
    const approval = makeThread("t-approval", {
      group,
      hasPendingApprovals: true,
    });
    const input = makeThread("t-input", {
      group,
      hasPendingUserInput: true,
    });
    const settledUnread = makeThread("t-settled-unread", {
      group,
      settledOverride: "settled",
      lastVisitedAt: "2026-06-10T08:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-06-10T09:00:00.000Z",
      } as unknown as MultiColumnGroupThreadInput["latestRun"],
    });
    const idleActive = makeThread("t-idle", { group });

    expect(
      resolveMultiColumnGroupHeadingStatus([working, approval], "active", {}, NOW)?.status,
    ).toBe("approval");
    expect(
      resolveMultiColumnGroupHeadingStatus([working, approval, input], "active", {}, NOW)?.status,
    ).toBe("input");
    // Settled member's unread completion must not light up an active group
    expect(
      resolveMultiColumnGroupHeadingStatus([idleActive, settledUnread], "active", {}, NOW),
    ).toBeNull();
  });

  it("deduplicates shared PR links across members and keeps one stable navigation key", () => {
    const sharedPr: ThreadPullRequestLink = {
      host: "github.com",
      repository: "acme/repo",
      number: 42,
      url: "https://github.com/acme/repo/pull/42",
      source: "manual",
      linkedAt: NOW,
      snapshot: null,
      stack: null,
    };
    const t1 = makeThread("t1", {
      group,
      createdAt: "2026-06-10T08:00:00.000Z",
      lastVisitedAt: "2026-06-10T10:00:00.000Z",
      pullRequests: [sharedPr],
    });
    const t2 = makeThread("t2", {
      group,
      createdAt: "2026-06-10T09:00:00.000Z",
      lastVisitedAt: "2026-06-10T11:30:00.000Z",
      pullRequests: [sharedPr],
    });
    const t3 = makeThread("t3", {
      group,
      createdAt: "2026-06-10T07:00:00.000Z",
      settledOverride: "settled",
      lastVisitedAt: "2026-06-10T11:55:00.000Z",
    });

    const projected = projectWithDefaults([t1, t2, t3]);
    const g = projected.activeGroups[0]!;
    expect(g.pullRequestCount).toBe(1);
    expect(projected.orderedRowThreadKeys).toEqual([g.id]);
    const viewed = projectWithDefaults([t1, t2, t3], { routeRowThreadKey: g.id });
    expect(viewed.activeGroups[0]?.isActive).toBe(true);
    expect(viewed.orderedRowThreadKeys).toEqual([g.id]);
    const leaving = new Set([t1.environmentId + ":" + t1.id]);
    expect(groupHasAvailableMember(group.id, g.members, NOW, leaving)).toBe(true);
    leaving.add(t2.environmentId + ":" + t2.id);
    expect(groupHasAvailableMember(group.id, g.members, NOW, leaving)).toBe(false);

    // Whole-group action targets exclude already-settled members for pin/settle/snooze
    const targets = resolveMultiColumnGroupActionTargets(g, NOW);
    expect(targets.settle.map((m) => m.id).toSorted()).toEqual([t1.id, t2.id]);
    expect(targets.snooze.map((m) => m.id).toSorted()).toEqual([t1.id, t2.id]);
    expect(targets.pin.map((m) => m.id).toSorted()).toEqual([t1.id, t2.id]);
  });
});

describe("Project folders (boringSidebarEnabled) cross-project group placement", () => {
  const singleProjectGroup: ThreadGroup = { id: "g-single", name: "Single Repo Task" };
  const crossProjectGroup: ThreadGroup = { id: "g-cross", name: "Full-Stack Feature" };
  const folders = [
    makeFolder("folder-a", [{ environmentId: ENV_LOCAL, projectId: PROJECT_A }]),
    makeFolder("folder-b", [
      { environmentId: ENV_LOCAL, projectId: PROJECT_B },
      { environmentId: ENV_REMOTE, projectId: PROJECT_B },
    ]),
  ];

  const singleA1 = makeThread("single-a1", {
    projectId: PROJECT_A,
    group: singleProjectGroup,
    createdAt: "2026-06-10T08:00:00.000Z",
    updatedAt: "2026-06-10T10:00:00.000Z",
  });
  const singleA2 = makeThread("single-a2", {
    projectId: PROJECT_A,
    group: singleProjectGroup,
    createdAt: "2026-06-10T08:30:00.000Z",
    updatedAt: "2026-06-10T10:10:00.000Z",
  });
  // Cross-project group: earliest member is in PROJECT_B (folder-b), second member in PROJECT_A
  const crossB1 = makeThread("cross-b1", {
    projectId: PROJECT_B,
    group: crossProjectGroup,
    createdAt: "2026-06-10T07:00:00.000Z",
    updatedAt: "2026-06-10T09:00:00.000Z",
  });
  const crossA2 = makeThread("cross-a2", {
    projectId: PROJECT_A,
    group: crossProjectGroup,
    createdAt: "2026-06-10T09:30:00.000Z",
    updatedAt: "2026-06-10T11:00:00.000Z",
  });
  const soloA = makeThread("solo-a", {
    projectId: PROJECT_A,
    updatedAt: "2026-06-10T10:30:00.000Z",
  });

  const threads = [singleA1, singleA2, crossB1, crossA2, soloA];

  it("places single-project groups in their project folder and cross-project groups in primary-project folder", () => {
    const projected = projectWithDefaults(threads, {
      folderGroups: folders,
      crossProjectGroupPlacement: "primary-project",
    });

    expect(projected.topSectionGroups).toHaveLength(0);
    expect(projected.projectFolders).toHaveLength(2);

    const folderA = projected.projectFolders!.find((f) => f.group.projectKey === "folder-a")!;
    const folderB = projected.projectFolders!.find((f) => f.group.projectKey === "folder-b")!;

    expect(
      folderA.entries.map((e) => (e.kind === "group" ? e.group.group.id : e.thread.id)),
    ).toEqual(expect.arrayContaining(["g-single", soloA.id]));
    expect(folderA.entries.some((e) => e.kind === "group" && e.group.group.id === "g-cross")).toBe(
      false,
    );
    // Cross-project group belongs to folder-b because crossB1 is its earliest-created member
    expect(folderB.entries).toHaveLength(1);
    expect(folderB.entries[0]).toMatchObject({
      kind: "group",
      group: { group: { id: "g-cross" }, isCrossProject: true, folderProjectKey: "folder-b" },
    });
  });

  it("places cross-project groups in top Groups section when placement is top-section, keeping single-project groups in folders", () => {
    const projected = projectWithDefaults(threads, {
      folderGroups: folders,
      crossProjectGroupPlacement: "top-section",
    });

    expect(projected.topSectionGroups.map((g) => g.group.id)).toEqual(["g-cross"]);
    // folder-b has no remaining threads or groups and keepEmptyFolders is false, so only folder-a shows
    expect(projected.projectFolders!.map((f) => f.group.projectKey)).toEqual(["folder-a"]);
    const folderA = projected.projectFolders![0]!;
    expect(
      folderA.entries.map((e) => (e.kind === "group" ? e.group.group.id : e.thread.id)),
    ).toEqual(expect.arrayContaining(["g-single", soloA.id]));
  });

  it("treats two checkouts in the same grouped project folder as a single-project group", () => {
    const sameFolderGroup: ThreadGroup = { id: "g-multi-env-same-repo", name: "Same Repo" };
    const m1 = makeThread("env1", {
      environmentId: ENV_LOCAL,
      projectId: PROJECT_B,
      group: sameFolderGroup,
    });
    const m2 = makeThread("env2", {
      environmentId: ENV_REMOTE,
      projectId: PROJECT_B,
      group: sameFolderGroup,
    });
    const projected = projectWithDefaults([m1, m2], {
      folderGroups: folders,
      crossProjectGroupPlacement: "top-section",
    });

    expect(projected.topSectionGroups).toHaveLength(0);
    expect(projected.projectFolders).toHaveLength(1);
    expect(projected.projectFolders![0]!.group.projectKey).toBe("folder-b");
    expect(projected.projectFolders![0]!.entries[0]).toMatchObject({
      kind: "group",
      group: { group: { id: "g-multi-env-same-repo" }, isCrossProject: false },
    });
  });

  it("filters grouped working members out of visibleUngroupedWorkingThreads when an ungrouped working thread exists", () => {
    const group: ThreadGroup = { id: "g-working", name: "Grouped Work" };
    const groupedWorking = makeThread("w-grouped", { group });
    const ungroupedWorking = makeThread("w-solo");
    const projected = projectWithDefaults([groupedWorking, ungroupedWorking], {
      workingThreads: [groupedWorking, ungroupedWorking],
      visibleWorkingThreads: [groupedWorking, ungroupedWorking],
    });

    expect(projected.activeGroups.map((entry) => entry.group.id)).toEqual(["g-working"]);
    expect(projected.ungroupedWorkingThreads.map((thread) => thread.id)).toEqual([
      ungroupedWorking.id,
    ]);
    expect(projected.visibleUngroupedWorkingThreads.map((thread) => thread.id)).toEqual([
      ungroupedWorking.id,
    ]);
  });

  it("merges visible ungrouped folder threads omitted by upstream preview cutoffs into threadByKey", () => {
    const folder = makeFolder("folder-a", [{ environmentId: ENV_LOCAL, projectId: PROJECT_A }]);
    const group: ThreadGroup = { id: "g-folder", name: "Grouped Feature" };
    // 2 grouped active threads + 6 ungrouped active threads: upstream's 6-item folder preview
    // stops at u4, while multi-column collapses the group to 1 row so u5 fits (and u6 stays hidden).
    const g1 = makeThread("g1", { group, updatedAt: "2026-06-10T11:59:00.000Z" });
    const g2 = makeThread("g2", { group, updatedAt: "2026-06-10T11:58:00.000Z" });
    const u1 = makeThread("u1", { updatedAt: "2026-06-10T11:50:00.000Z" });
    const u2 = makeThread("u2", { updatedAt: "2026-06-10T11:49:00.000Z" });
    const u3 = makeThread("u3", { updatedAt: "2026-06-10T11:48:00.000Z" });
    const u4 = makeThread("u4", { updatedAt: "2026-06-10T11:47:00.000Z" });
    const u5 = makeThread("u5", { updatedAt: "2026-06-10T11:46:00.000Z" });
    const u6 = makeThread("u6", { updatedAt: "2026-06-10T11:45:00.000Z" });
    const allThreads = [g1, g2, u1, u2, u3, u4, u5, u6];

    const baseThreadByKey = new Map(
      [g1, g2, u1, u2, u3, u4].map((thread) => [`${thread.environmentId}:${thread.id}`, thread]),
    );
    const projected = projectWithDefaults(allThreads, {
      folderGroups: [folder],
      crossProjectGroupPlacement: "primary-project",
    });
    const merged = mergeMultiColumnThreadByKey(baseThreadByKey, projected);

    expect(merged.get(`${ENV_LOCAL}:${u5.id}`)?.id).toBe(u5.id);
    expect(merged.has(`${ENV_LOCAL}:${u6.id}`)).toBe(false);

    const inactive = projectWithDefaults(allThreads, { desktopWorkspaceLayout: "default" });
    expect(mergeMultiColumnThreadByKey(baseThreadByKey, inactive)).toBe(baseThreadByKey);
  });
});
