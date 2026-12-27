/**
 * [INPUT]: Synthetic mobile thread shells, groups, project maps, permissions, and swipe preferences.
 * [OUTPUT]: Unit coverage for non-splitting group sectioning, urgent subtitle extraction, anchor/project resolution, whole-group actions, and list projection.
 * [POS]: Logic tests beside mobileGroupList.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { scopedProjectKey } from "../../../lib/scopedEntities";
import { makeThreadShellFixture } from "../../../test-fixtures";
import {
  buildThreadListItems,
  buildThreadListListItems,
  threadListListItemsAreEqual,
  type ThreadListGroupListItem,
} from "../../threads/threadList";
import {
  buildMobileGroupMenuActions,
  formatMobileGroupSubtitle,
  MOBILE_GROUP_MENU_IDS,
  mobileThreadGroupModelsEqual,
  resolveMobileGroupActionTargets,
  resolveMobileGroupAnchorThread,
  resolveMobileGroupNewThreadDestinations,
  resolveMobileGroupPrimaryProjectRef,
  resolveMobileGroupSection,
  resolveMobileGroupSwipeButtons,
  resolveMobileGroupUrgentSummary,
  resolveMobileGroupWakeTimes,
} from "./mobileGroupList.logic";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");
const PROJ_A = ProjectId.make("proj-a");
const PROJ_B = ProjectId.make("proj-b");
const PROVIDER_ID = ProviderInstanceId.make("codex");
const NOW = "2026-06-01T12:00:00.000Z";

const RUNNING_RUNTIME = {
  status: "running" as const,
  activeRunId: null,
  providerInstanceId: PROVIDER_ID,
  providerName: "Codex",
  lastError: null,
  updatedAt: "2026-06-01T11:55:00.000Z",
};

function makeThread(
  overrides: Partial<EnvironmentThreadShell> & Pick<EnvironmentThreadShell, "id">,
): EnvironmentThreadShell {
  return makeThreadShellFixture({
    environmentId: ENV_A,
    projectId: PROJ_A,
    title: String(overrides.id),
    modelSelection: { instanceId: PROVIDER_ID, model: "gpt-5.4" },
    createdAt: "2026-06-01T10:00:00.000Z",
    updatedAt: "2026-06-01T10:05:00.000Z",
    lastVisitedAt: "2026-06-01T10:10:00.000Z",
    latestRun: {
      runId: RunId.make(`run-${overrides.id}`),
      status: "completed",
      requestedAt: "2026-06-01T10:00:00.000Z",
      startedAt: "2026-06-01T10:00:00.000Z",
      completedAt: "2026-06-01T10:05:00.000Z",
      assistantMessageId: null,
    },
    ...overrides,
  });
}

function makeProject(
  input: Partial<EnvironmentProject> & Pick<EnvironmentProject, "environmentId" | "id" | "title">,
): EnvironmentProject {
  return {
    workspaceRoot: `/workspaces/${input.id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...input,
  };
}

describe("resolveMobileGroupSection (non-splitting priority)", () => {
  const group: ThreadGroup = { id: "grp-1", name: "Release" };

  it("places a group in Pinned when a pinned member exists and not all members are settled, or when whole group is pinned", () => {
    const pinnedActive = makeThread({ id: ThreadId.make("t1"), group, pinnedAt: NOW });
    const active = makeThread({ id: ThreadId.make("t2"), group });
    const snoozed = makeThread({
      id: ThreadId.make("t3"),
      group,
      snoozedUntil: "2026-06-02T12:00:00.000Z",
    });
    const settled = makeThread({ id: ThreadId.make("t4"), group, settledOverride: "settled" });
    const pinnedSettledA = makeThread({
      id: ThreadId.make("t5"),
      group,
      pinnedAt: NOW,
      settledOverride: "settled",
    });
    const pinnedSettledB = makeThread({
      id: ThreadId.make("t6"),
      group,
      pinnedAt: NOW,
      settledOverride: "settled",
    });

    expect(resolveMobileGroupSection([pinnedActive, active, snoozed, settled], { now: NOW })).toBe(
      "pinned",
    );
    expect(resolveMobileGroupSection([pinnedActive, settled], { now: NOW })).toBe("pinned");
    expect(resolveMobileGroupSection([pinnedSettledA, active], { now: NOW })).toBe("pinned");
    // Whole-group pinned stays in Pinned even if settled
    expect(resolveMobileGroupSection([pinnedSettledA, pinnedSettledB], { now: NOW })).toBe(
      "pinned",
    );
    // Partial stale pin on an otherwise all-settled group settles cleanly
    expect(resolveMobileGroupSection([pinnedSettledA, settled], { now: NOW })).toBe("settled");
  });

  it("moves a snoozed pinned group to Snoozed when all non-settled members are snoozed", () => {
    const pinnedSnoozed = makeThread({
      id: ThreadId.make("t1"),
      group,
      pinnedAt: NOW,
      snoozedUntil: "2026-06-02T12:00:00.000Z",
    });
    const settled = makeThread({ id: ThreadId.make("t2"), group, settledOverride: "settled" });

    expect(resolveMobileGroupSection([pinnedSnoozed, settled], { now: NOW })).toBe("snoozed");
  });

  it("places a group in Active when at least one member is active (or queued), never splitting settled or snoozed siblings", () => {
    const active = makeThread({ id: ThreadId.make("t1"), group });
    const snoozed = makeThread({
      id: ThreadId.make("t2"),
      group,
      snoozedUntil: "2026-06-02T12:00:00.000Z",
    });
    const settled = makeThread({ id: ThreadId.make("t3"), group, settledOverride: "settled" });

    expect(resolveMobileGroupSection([active, settled], { now: NOW })).toBe("active");
    expect(resolveMobileGroupSection([active, snoozed, settled], { now: NOW })).toBe("active");
    // Queued message overrides settledOverride so the group stays Active
    expect(
      resolveMobileGroupSection([settled], {
        now: NOW,
        queuedThreadKeys: new Set([`${ENV_A}:${settled.id}`]),
      }),
    ).toBe("active");
  });

  it("places a group in Snoozed when no member is active and at least one is snoozed, and Settled when all are settled", () => {
    const snoozed = makeThread({
      id: ThreadId.make("t1"),
      group,
      snoozedUntil: "2026-06-02T12:00:00.000Z",
    });
    const settledA = makeThread({ id: ThreadId.make("t2"), group, settledOverride: "settled" });
    const settledB = makeThread({ id: ThreadId.make("t3"), group, settledOverride: "settled" });

    expect(resolveMobileGroupSection([snoozed, settledA], { now: NOW })).toBe("snoozed");
    expect(resolveMobileGroupSection([settledA, settledB], { now: NOW })).toBe("settled");
  });
});

describe("resolveMobileGroupUrgentSummary & formatMobileGroupSubtitle", () => {
  const group: ThreadGroup = { id: "grp-urgency", name: "Workspace" };

  it("ranks input > approval > request/limited > failed > preparing/working > waiting > unread done > idle", () => {
    const idle = makeThread({ id: ThreadId.make("idle"), group, title: "Idle chat" });
    const unread = makeThread({
      id: ThreadId.make("unread"),
      group,
      title: "API audit",
      lastVisitedAt: "2026-06-01T10:01:00.000Z",
    });
    const waiting = makeThread({
      id: ThreadId.make("waiting"),
      group,
      title: "Wait build",
      runtime: { ...RUNNING_RUNTIME, status: "idle" },
    });
    const working = makeThread({
      id: ThreadId.make("working"),
      group,
      title: "Tests",
      runtime: RUNNING_RUNTIME,
    });
    const preparing = makeThread({
      id: ThreadId.make("preparing"),
      group,
      title: "Setup",
      runtime: { ...RUNNING_RUNTIME, status: "preparing" },
    });
    const unseenFailed = makeThread({
      id: ThreadId.make("failed"),
      group,
      title: "Deploy",
      lastVisitedAt: "2026-06-01T10:01:00.000Z",
      runtime: { ...RUNNING_RUNTIME, status: "failed", lastError: "boom" },
      latestRun: {
        runId: RunId.make("run-fail"),
        status: "failed",
        requestedAt: "2026-06-01T10:00:00.000Z",
        startedAt: "2026-06-01T10:00:00.000Z",
        completedAt: "2026-06-01T10:05:00.000Z",
        assistantMessageId: null,
      },
    });
    const seenFailed = makeThread({
      ...unseenFailed,
      id: ThreadId.make("seen-failed"),
      lastVisitedAt: "2026-06-01T10:06:00.000Z",
    });
    const limited = makeThread({
      id: ThreadId.make("limited"),
      group,
      title: "Rate hit",
      runtime: { ...RUNNING_RUNTIME, status: "failed", lastErrorClass: "usage_limit" },
    });
    const request = makeThread({
      id: ThreadId.make("request"),
      group,
      title: "Guest ping",
      pendingGuestMessageCount: 1,
    });
    const approval = makeThread({
      id: ThreadId.make("approval"),
      group,
      title: "Space folders",
      hasPendingApprovals: true,
    });
    const input = makeThread({
      id: ThreadId.make("input"),
      group,
      title: "Schema choice",
      hasPendingUserInput: true,
    });

    const summaryOf = (members: EnvironmentThreadShell[]) =>
      resolveMobileGroupUrgentSummary(members, "active", { now: NOW });

    expect(summaryOf([idle, seenFailed]).kind).toBe("idle");
    expect(summaryOf([idle, unread]).kind).toBe("unread");
    expect(summaryOf([unread, waiting]).kind).toBe("waiting");
    expect(summaryOf([waiting, working]).kind).toBe("working");
    expect(summaryOf([waiting, preparing]).kind).toBe("working");
    expect(summaryOf([working, unseenFailed]).kind).toBe("failed");
    expect(summaryOf([unseenFailed, limited]).kind).toBe("limited");
    expect(summaryOf([unseenFailed, request]).kind).toBe("request");
    expect(summaryOf([request, limited, approval]).kind).toBe("approval");
    expect(summaryOf([approval, input]).kind).toBe("input");

    // Settled approval/failed member does not pollute active group urgency
    const settledApproval = { ...approval, settledOverride: "settled" as const };
    expect(summaryOf([idle, settledApproval]).kind).toBe("idle");
  });

  it("formats single urgent child title, multi-working counts, idle, snoozed, and settled subtitles", () => {
    const approval = makeThread({
      id: ThreadId.make("a"),
      group,
      title: "Space folders",
      hasPendingApprovals: true,
    });
    const idleA = makeThread({
      id: ThreadId.make("b"),
      group,
      title: "Docs",
      updatedAt: "2026-06-01T11:00:00.000Z",
    });
    const settled = makeThread({
      id: ThreadId.make("c"),
      group,
      title: "Old",
      settledOverride: "settled",
    });

    const approvalSummary = resolveMobileGroupUrgentSummary([approval, idleA, settled], "active", {
      now: NOW,
    });
    expect(formatMobileGroupSubtitle(approvalSummary, "active")).toEqual({
      highlightTitle: "Space folders",
      statusLabel: "Needs approval",
      countLabel: "3 threads",
      text: "Space folders · Needs approval · 3 threads",
    });

    const workingA = makeThread({
      id: ThreadId.make("w1"),
      group,
      title: "Lint",
      runtime: RUNNING_RUNTIME,
    });
    const workingB = makeThread({
      id: ThreadId.make("w2"),
      group,
      title: "Build",
      runtime: { ...RUNNING_RUNTIME, status: "preparing" },
    });
    const multiWorking = resolveMobileGroupUrgentSummary([workingA, workingB, settled], "active", {
      now: NOW,
    });
    expect(formatMobileGroupSubtitle(multiWorking, "active")).toEqual({
      highlightTitle: null,
      statusLabel: "2 working",
      countLabel: "3 threads",
      text: "2 working · 3 threads",
    });

    // Deduplicates highlightTitle when the highlighted child shares the group's own name.
    const sameNameGroup: ThreadGroup = { id: "grp-same", name: "Selection Flow" };
    const sameNameWorking = makeThread({
      id: ThreadId.make("same-w"),
      group: sameNameGroup,
      title: "Selection Flow",
      runtime: RUNNING_RUNTIME,
    });
    const sameNameIdle = makeThread({
      id: ThreadId.make("same-i"),
      group: sameNameGroup,
      title: "Other chat",
    });
    const sameNameSummary = resolveMobileGroupUrgentSummary(
      [sameNameWorking, sameNameIdle],
      "active",
      { now: NOW },
    );
    expect(
      formatMobileGroupSubtitle(sameNameSummary, "active", { groupName: sameNameGroup.name }),
    ).toEqual({
      highlightTitle: null,
      statusLabel: "Working",
      countLabel: "2 threads",
      text: "Working · 2 threads",
    });

    const sameNameIdleOnly = resolveMobileGroupUrgentSummary(
      [
        makeThread({ id: ThreadId.make("si1"), group: sameNameGroup, title: "  selection flow " }),
        makeThread({
          id: ThreadId.make("si2"),
          group: sameNameGroup,
          title: "Older chat",
          updatedAt: "2026-06-01T09:00:00.000Z",
        }),
      ],
      "active",
      { now: NOW },
    );
    expect(
      formatMobileGroupSubtitle(sameNameIdleOnly, "active", { groupName: sameNameGroup.name }),
    ).toEqual({
      highlightTitle: null,
      statusLabel: null,
      countLabel: "2 threads",
      text: "2 threads",
    });

    const idleSummary = resolveMobileGroupUrgentSummary([idleA, settled], "active", { now: NOW });
    expect(formatMobileGroupSubtitle(idleSummary, "active")).toEqual({
      highlightTitle: "Docs",
      statusLabel: null,
      countLabel: "2 threads",
      text: "Docs · 2 threads",
    });

    const snoozedSummary = resolveMobileGroupUrgentSummary([settled], "snoozed", { now: NOW });
    expect(formatMobileGroupSubtitle(snoozedSummary, "snoozed").text).toBe("1 thread");
  });
});

describe("anchor thread, primary project, wake times, and non-splitting layout", () => {
  const group: ThreadGroup = {
    id: "grp-main",
    name: "Release 2.0",
    icon: { kind: "emoji", emoji: "🚀" },
  };

  it("picks anchor thread by selected > urgent blocker > most recent active > soonest wake > latest settled", () => {
    const older = makeThread({
      id: ThreadId.make("older"),
      group,
      createdAt: "2026-06-01T08:00:00.000Z",
      latestUserMessageAt: "2026-06-01T08:05:00.000Z",
    });
    const recent = makeThread({
      id: ThreadId.make("recent"),
      group,
      createdAt: "2026-06-01T09:00:00.000Z",
      latestUserMessageAt: "2026-06-01T11:30:00.000Z",
    });
    const approval = makeThread({
      id: ThreadId.make("approval"),
      group,
      hasPendingApprovals: true,
      createdAt: "2026-06-01T08:30:00.000Z",
      latestUserMessageAt: "2026-06-01T08:35:00.000Z",
    });

    // Selected member wins when open
    expect(
      resolveMobileGroupAnchorThread([older, recent, approval], "active", {
        now: NOW,
        selectedThreadKey: `${ENV_A}:older`,
      }).id,
    ).toBe("older");
    // Urgent blocker wins over a more recent idle member
    expect(
      resolveMobileGroupAnchorThread([older, recent, approval], "active", { now: NOW }).id,
    ).toBe("approval");
    // Most recent active member wins when no blocker exists
    expect(resolveMobileGroupAnchorThread([older, recent], "active", { now: NOW }).id).toBe(
      "recent",
    );
  });

  it("resolves primary project ref from single project or earliest-created cross-project member", () => {
    const single = [
      makeThread({
        id: ThreadId.make("s1"),
        projectId: PROJ_B,
        createdAt: "2026-06-01T09:00:00.000Z",
      }),
      makeThread({
        id: ThreadId.make("s2"),
        projectId: PROJ_B,
        createdAt: "2026-06-01T10:00:00.000Z",
      }),
    ];
    expect(resolveMobileGroupPrimaryProjectRef(single)).toEqual({
      environmentId: ENV_A,
      projectId: PROJ_B,
    });

    const cross = [
      makeThread({
        id: ThreadId.make("later"),
        environmentId: ENV_A,
        projectId: PROJ_A,
        createdAt: "2026-06-01T11:00:00.000Z",
      }),
      makeThread({
        id: ThreadId.make("origin"),
        environmentId: ENV_B,
        projectId: PROJ_B,
        createdAt: "2026-06-01T07:00:00.000Z",
        settledOverride: "settled",
      }),
    ];
    expect(resolveMobileGroupPrimaryProjectRef(cross)).toEqual({
      environmentId: ENV_B,
      projectId: PROJ_B,
    });
  });

  it("computes shared and earliest wake times for snoozed groups", () => {
    const sameA = makeThread({
      id: ThreadId.make("a"),
      group,
      snoozedUntil: "2026-06-02T09:00:00.000Z",
    });
    const sameB = makeThread({
      id: ThreadId.make("b"),
      group,
      snoozedUntil: "2026-06-02T09:00:00.000Z",
    });
    expect(resolveMobileGroupWakeTimes([sameA, sameB], "snoozed", NOW)).toEqual({
      sharedWakeAt: "2026-06-02T09:00:00.000Z",
      earliestWakeAt: "2026-06-02T09:00:00.000Z",
      wakeAt: "2026-06-02T09:00:00.000Z",
    });

    const earlier = makeThread({
      id: ThreadId.make("c"),
      group,
      snoozedUntil: "2026-06-01T15:00:00.000Z",
    });
    expect(resolveMobileGroupWakeTimes([sameA, earlier], "snoozed", NOW)).toEqual({
      sharedWakeAt: null,
      earliestWakeAt: "2026-06-01T15:00:00.000Z",
      wakeAt: "2026-06-01T15:00:00.000Z",
    });
  });

  it("never splits partially settled or snoozed groups across sections in buildThreadListItems / buildThreadListListItems", () => {
    const activeMember = makeThread({
      id: ThreadId.make("m-active"),
      group: { id: group.id, name: group.name },
      title: "Fix crash",
      hasPendingApprovals: true,
      linkedPullRequest: {
        projectId: PROJ_A,
        repository: "org/repo",
        number: 42,
        url: "https://github.com/org/repo/pull/42",
      },
    });
    const settledMember = makeThread({
      id: ThreadId.make("m-settled"),
      group,
      title: "Done task",
      settledOverride: "settled",
      settledAt: "2026-06-01T11:00:00.000Z",
      linkedPullRequest: {
        projectId: PROJ_A,
        repository: "org/repo",
        number: 42,
        url: "https://github.com/org/repo/pull/42",
      },
    });
    const snoozedMember = makeThread({
      id: ThreadId.make("m-snoozed"),
      group,
      title: "Later task",
      snoozedUntil: "2026-06-02T09:00:00.000Z",
    });
    const standalone = makeThread({
      id: ThreadId.make("standalone"),
      title: "Solo chat",
    });

    const layout = buildThreadListItems({
      threads: [activeMember, settledMember, snoozedMember, standalone],
      environmentId: null,
      searchQuery: "",
      now: NOW,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
    });

    // No tree child rows for group members, no split into Snoozed or Settled shelves!
    expect(layout.items.map((entry) => entry.thread.id)).toEqual(["standalone"]);
    expect(layout.snoozedCount).toBe(0);
    expect(layout.settledCount).toBe(0);
    // Snooze wake deadline is still tracked even when snoozed member lives inside an Active group.
    expect(layout.nextSnoozeWakeAt).toBe("2026-06-02T09:00:00.000Z");

    const listItems = buildThreadListListItems({
      items: layout.items,
      pendingTasks: [],
      snoozedCount: layout.snoozedCount,
      snoozedShelfExpanded: true,
      snoozedShelfHeaderIndex: layout.snoozedShelfHeaderIndex,
      settledCount: layout.settledCount,
      settledShelfExpanded: true,
      settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
      snoozeLabelNow: NOW,
      groupHeadings: layout.groupHeadings,
    });

    const groupRows = listItems.filter(
      (item): item is ThreadListGroupListItem => item.type === "group",
    );
    expect(groupRows).toHaveLength(1);
    const groupRow = groupRows[0]!;
    expect(groupRow.mobileGroup).toMatchObject({
      group,
      section: "active",
      dot: "attention",
      pullRequestCount: 1,
      anchorThread: activeMember,
      subtitle: {
        highlightTitle: "Fix crash",
        statusLabel: "Needs approval",
        countLabel: "3 threads",
      },
    });
    expect(threadListListItemsAreEqual(groupRow, { ...groupRow })).toBe(true);
    expect(
      mobileThreadGroupModelsEqual(groupRow.mobileGroup, {
        ...groupRow.mobileGroup!,
        dot: "working",
      }),
    ).toBe(false);
  });
});

describe("whole-group targets, destinations, swipe buttons, and menu actions", () => {
  const group: ThreadGroup = { id: "grp-ops", name: "Ops" };

  it("resolves live targets for pin, unpin, settle, reopen, snooze, and wake", () => {
    const pinnedActive = makeThread({ id: ThreadId.make("pa"), group, pinnedAt: NOW });
    const active = makeThread({ id: ThreadId.make("ac"), group });
    const snoozed = makeThread({
      id: ThreadId.make("sn"),
      group,
      snoozedUntil: "2026-06-02T09:00:00.000Z",
    });
    const settled = makeThread({ id: ThreadId.make("se"), group, settledOverride: "settled" });
    const archived = makeThread({ id: ThreadId.make("ar"), group, archivedAt: NOW });
    const all = [pinnedActive, active, snoozed, settled, archived];

    expect(
      resolveMobileGroupActionTargets(all, group.id, "pin", { now: NOW }).map((t) => t.id),
    ).toEqual(["pa", "ac"]);
    expect(
      resolveMobileGroupActionTargets(all, group.id, "unpin", { now: NOW }).map((t) => t.id),
    ).toEqual(["pa"]);
    expect(
      resolveMobileGroupActionTargets(all, group.id, "settle", { now: NOW }).map((t) => t.id),
    ).toEqual(["pa", "ac", "sn"]);
    expect(
      resolveMobileGroupActionTargets(all, group.id, "reopen", { now: NOW }).map((t) => t.id),
    ).toEqual(["se"]);
    expect(
      resolveMobileGroupActionTargets(all, group.id, "snooze", { now: NOW }).map((t) => t.id),
    ).toEqual(["pa", "ac"]);
    expect(
      resolveMobileGroupActionTargets(all, group.id, "wake", { now: NOW }).map((t) => t.id),
    ).toEqual(["sn"]);
  });

  it("deduplicates new-thread destinations and attaches machine labels across environments", () => {
    const projA = makeProject({ environmentId: ENV_A, id: PROJ_A, title: "Web" });
    const projB = makeProject({ environmentId: ENV_B, id: PROJ_B, title: "API" });
    const archivedProj = makeProject({
      environmentId: ENV_A,
      id: ProjectId.make("proj-old"),
      title: "Archived",
      archivedAt: NOW,
    });
    const projectByKey = new Map([
      [scopedProjectKey(ENV_A, PROJ_A), projA],
      [scopedProjectKey(ENV_B, PROJ_B), projB],
      [scopedProjectKey(ENV_A, archivedProj.id), archivedProj],
    ]);
    const members = [
      makeThread({ id: ThreadId.make("1"), group, environmentId: ENV_A, projectId: PROJ_A }),
      makeThread({ id: ThreadId.make("2"), group, environmentId: ENV_A, projectId: PROJ_A }),
      makeThread({ id: ThreadId.make("3"), group, environmentId: ENV_B, projectId: PROJ_B }),
      makeThread({
        id: ThreadId.make("4"),
        group,
        environmentId: ENV_A,
        projectId: archivedProj.id,
      }),
    ];

    const destinations = resolveMobileGroupNewThreadDestinations({
      members,
      projectByKey,
      environmentLabelById: new Map([
        [ENV_A, "MacBook"],
        [ENV_B, "Studio"],
      ]),
      canGroupOnEnvironment: () => true,
    });
    expect(destinations).toEqual([
      { project: projA, projectLabel: "Web", environmentLabel: "MacBook" },
      { project: projB, projectLabel: "API", environmentLabel: "Studio" },
    ]);
  });

  it("resolves whole-group swipe buttons for active, pinned, snoozed, settled, and custom preferences", () => {
    expect(
      resolveMobileGroupSwipeButtons({
        section: "active",
        settlementSupported: true,
        snoozeSupported: true,
        canSnooze: true,
        pinningSupported: true,
        canOperate: true,
        canTriage: true,
      }),
    ).toMatchObject({ primary: "settle", secondary: "snooze", fullSwipeAction: "primary" });

    // When snooze is blocked (e.g. approval pending), secondary falls back to Pin/Unpin
    expect(
      resolveMobileGroupSwipeButtons({
        section: "pinned",
        settlementSupported: true,
        snoozeSupported: true,
        canSnooze: false,
        pinningSupported: true,
        canOperate: true,
        canTriage: true,
      }),
    ).toMatchObject({ primary: "settle", secondary: "unpin", fullSwipeAction: "primary" });

    // Custom preferences map pin slot to Pin/Unpin group
    expect(
      resolveMobileGroupSwipeButtons({
        section: "active",
        settlementSupported: true,
        snoozeSupported: true,
        canSnooze: true,
        pinningSupported: true,
        canOperate: true,
        canTriage: true,
        threadSwipes: { full: "pin", secondary: "settle" },
      }),
    ).toMatchObject({ primary: "pin", secondary: "settle", fullSwipeAction: "primary" });

    expect(
      resolveMobileGroupSwipeButtons({
        section: "snoozed",
        settlementSupported: true,
        snoozeSupported: true,
        canSnooze: false,
        pinningSupported: true,
        canOperate: true,
        canTriage: true,
      }),
    ).toMatchObject({ primary: "unsnooze", secondary: "settle", fullSwipeAction: "primary" });

    expect(
      resolveMobileGroupSwipeButtons({
        section: "settled",
        settlementSupported: true,
        snoozeSupported: true,
        canSnooze: false,
        pinningSupported: true,
        canOperate: true,
        canTriage: true,
      }),
    ).toMatchObject({ primary: "unsettle", secondary: null, fullSwipeAction: "primary" });
  });

  it("builds whole-group context menu actions across sections and triage-only mode", () => {
    const projA = makeProject({ environmentId: ENV_A, id: PROJ_A, title: "Web" });
    const projB = makeProject({ environmentId: ENV_B, id: PROJ_B, title: "API" });
    const activeMenu = buildMobileGroupMenuActions({
      section: "active",
      destinations: [
        { project: projA, projectLabel: "Web", environmentLabel: "MacBook" },
        { project: projB, projectLabel: "API", environmentLabel: "Studio" },
      ],
      canOperate: true,
      triageOnly: false,
      canPin: true,
      canSettle: true,
      canSnooze: true,
      canWake: false,
      canEdit: true,
    });
    expect(activeMenu.map((item) => item.id)).toEqual([
      MOBILE_GROUP_MENU_IDS.newThreadMenu,
      MOBILE_GROUP_MENU_IDS.pin,
      MOBILE_GROUP_MENU_IDS.settle,
      MOBILE_GROUP_MENU_IDS.snooze,
      MOBILE_GROUP_MENU_IDS.edit,
      MOBILE_GROUP_MENU_IDS.ungroup,
    ]);
    expect(activeMenu[0]?.subactions).toHaveLength(2);
    const snooze = activeMenu.find((item) => item.id === MOBILE_GROUP_MENU_IDS.snooze);
    expect(snooze?.attributes?.disabled).toBeFalsy();
    expect(snooze?.subactions).toBeUndefined();

    const snoozedMenu = buildMobileGroupMenuActions({
      section: "snoozed",
      destinations: [{ project: projA, projectLabel: "Web", environmentLabel: null }],
      canOperate: true,
      triageOnly: false,
      canPin: false,
      canSettle: true,
      canSnooze: false,
      canWake: true,
      canEdit: true,
    });
    expect(snoozedMenu.map((item) => item.id)).toEqual([
      `${MOBILE_GROUP_MENU_IDS.newThreadPrefix}${ENV_A}:${PROJ_A}`,
      MOBILE_GROUP_MENU_IDS.settle,
      MOBILE_GROUP_MENU_IDS.wake,
      MOBILE_GROUP_MENU_IDS.edit,
      MOBILE_GROUP_MENU_IDS.ungroup,
    ]);

    const triageMenu = buildMobileGroupMenuActions({
      section: "settled",
      destinations: [],
      canOperate: false,
      triageOnly: true,
      canPin: false,
      canSettle: true,
      canSnooze: false,
      canWake: false,
      canEdit: false,
    });
    expect(triageMenu.map((item) => item.id)).toEqual([MOBILE_GROUP_MENU_IDS.reopen]);
  });

  it("keeps complete visible membership when a project filter matches only one member of a cross-project group", () => {
    const group: ThreadGroup = { id: "grp-cross-filter", name: "Cross Filter" };
    const activeProjA = makeThread({
      id: ThreadId.make("t-proj-a"),
      environmentId: ENV_A,
      projectId: PROJ_A,
      group,
      title: "Active API",
    });
    const settledProjB = makeThread({
      id: ThreadId.make("t-proj-b"),
      environmentId: ENV_A,
      projectId: PROJ_B,
      group,
      title: "Settled Web",
      settledOverride: "settled",
    });
    const unrelatedProjA = makeThread({
      id: ThreadId.make("t-other"),
      environmentId: ENV_A,
      projectId: PROJ_A,
      group: { id: "grp-other", name: "Other" },
      title: "Unmatched group",
    });

    const layout = buildThreadListItems({
      threads: [activeProjA, settledProjB, unrelatedProjA],
      environmentId: null,
      projectRefs: [{ environmentId: ENV_A, projectId: PROJ_B }],
      searchQuery: "",
      now: NOW,
      settledShelfExpanded: true,
    });

    expect(layout.settledCount).toBe(0);
    expect(layout.groupHeadings).toHaveLength(1);
    expect(layout.groupHeadings?.[0]?.heading.group.id).toBe(group.id);
    expect(layout.groupHeadings?.[0]?.heading.section).toBe("active");
    expect(layout.groupHeadings?.[0]?.heading.mobileGroup?.members.map((m) => m.id)).toEqual([
      "t-proj-a",
      "t-proj-b",
    ]);
  });
});
