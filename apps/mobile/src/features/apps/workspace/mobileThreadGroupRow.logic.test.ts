/**
 * [INPUT]: Synthetic mobile group row models, environment capabilities/permissions, snooze presets, and whole-group callbacks.
 * [OUTPUT]: Zero-mock unit coverage for MobileThreadGroupRow presentation, live target resolution, menu event dispatch, and whole-group swipe action descriptors.
 * [POS]: Companion logic tests beside MobileThreadGroupRow.tsx and mobileThreadGroupRow.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type ThreadGroup,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { scopedProjectKey } from "../../../lib/scopedEntities";
import type { ThreadRowPermissions } from "../../../state/thread-row-permissions";
import { makeThreadShellFixture } from "../../../test-fixtures";
import {
  buildThreadListItems,
  buildThreadListListItems,
  type ThreadListGroupListItem,
} from "../../threads/threadList";
import {
  MOBILE_GROUP_MENU_IDS,
  resolveMobileGroupNewThreadDestinations,
  type MobileThreadGroupRowModel,
} from "./mobileGroupList.logic";
import {
  buildMobileGroupSnoozePresetActions,
  buildMobileGroupSwipeDescriptors,
  executeMobileGroupAction,
  MOBILE_GROUP_DEFAULT_ICON_SYMBOL,
  resolveLiveMobileGroupTargets,
  resolveMobileGroupMenuDispatch,
  resolveMobileGroupRowCapabilities,
  resolveMobileGroupRowPresentation,
} from "./mobileThreadGroupRow.logic";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");
const PROJ_A = ProjectId.make("proj-a");
const PROJ_B = ProjectId.make("proj-b");
const PROVIDER_ID = ProviderInstanceId.make("codex");
const NOW = "2026-06-01T12:00:00.000Z";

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
  input: {
    readonly environmentId?: EnvironmentId;
    readonly id?: ProjectId;
    readonly title?: string;
  } = {},
): EnvironmentProject {
  const id = input.id ?? PROJ_A;
  return {
    environmentId: input.environmentId ?? ENV_A,
    id,
    title: input.title ?? "Bottega",
    workspaceRoot: `/workspaces/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
  };
}

function projectSingleGroup(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): MobileThreadGroupRowModel {
  const layout = buildThreadListItems({
    threads,
    environmentId: null,
    searchQuery: "",
    now: NOW,
    snoozedShelfExpanded: true,
    settledShelfExpanded: true,
  });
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
  const groupItem = listItems.find(
    (item): item is ThreadListGroupListItem => item.type === "group",
  );
  if (!groupItem?.mobileGroup) throw new Error("Expected a mobile group row");
  return groupItem.mobileGroup;
}

const FULL_PERMISSIONS: ThreadRowPermissions = {
  canOperateThread: true,
  triageOnly: false,
  canShareWithGuest: false,
  canMoveThreads: false,
  canGroupThreads: true,
};

const TRIAGE_PERMISSIONS: ThreadRowPermissions = {
  canOperateThread: false,
  triageOnly: true,
  canShareWithGuest: false,
  canMoveThreads: false,
  canGroupThreads: false,
};

describe("mobileThreadGroupRow.logic", () => {
  it("computes single-row presentation without disclosure state, including PR badge visibility and accessibility hints", () => {
    const group: ThreadGroup = {
      id: "grp-ui",
      name: "Space Launch",
      icon: { kind: "emoji", emoji: "🚀" },
    };
    const urgent = makeThread({
      id: ThreadId.make("urgent"),
      group,
      title: "Space folders",
      hasPendingApprovals: true,
      linkedPullRequest: {
        projectId: PROJ_A,
        repository: "org/repo",
        number: 101,
        url: "https://github.com/org/repo/pull/101",
      },
    });
    const idle = makeThread({ id: ThreadId.make("idle"), group, title: "Copy polish" });
    const settled = makeThread({
      id: ThreadId.make("settled"),
      group,
      title: "Initial spec",
      settledOverride: "settled",
    });

    const model = projectSingleGroup([urgent, idle, settled]);
    const presentation = resolveMobileGroupRowPresentation({
      groupItem: model,
      pullRequestsHidden: false,
      primarySwipeLabel: "Settle",
      secondarySwipeLabel: "Pin",
      swipeResetKeySuffix: "settle:pin",
    });

    expect(presentation).toMatchObject({
      rowIdentity: "group:active:grp-ui",
      slim: false,
      defaultIconSymbol: MOBILE_GROUP_DEFAULT_ICON_SYMBOL,
      countLabel: "3",
      showPullRequests: true,
      pullRequestLabel: "1",
      trailingBadgeText: "3",
      showSubtitleCount: true,
    });
    expect(presentation.accessibilityLabel).toContain("Space Launch");
    expect(presentation.accessibilityLabel).toContain("Space folders · Needs approval · 3 threads");
    expect(presentation.accessibilityLabel).toContain("Pull requests: 1");
    expect(presentation.accessibilityHint).toContain("Swipe left for Settle, Pin.");

    const hiddenPrs = resolveMobileGroupRowPresentation({
      groupItem: model,
      pullRequestsHidden: true,
      primarySwipeLabel: null,
      secondarySwipeLabel: null,
      swipeResetKeySuffix: "none:none",
    });
    expect(hiddenPrs.showPullRequests).toBe(false);
    expect(hiddenPrs.accessibilityHint).toBe("Opens the group workspace.");
  });

  it("derives multi-environment capabilities, falling back to triage-only when any member environment is triage-only", () => {
    const group: ThreadGroup = { id: "grp-cross", name: "Cross Env" };
    const threadA = makeThread({ id: ThreadId.make("a"), group, environmentId: ENV_A });
    const threadB = makeThread({ id: ThreadId.make("b"), group, environmentId: ENV_B });
    const model = projectSingleGroup([threadA, threadB]);

    const capabilities = resolveMobileGroupRowCapabilities({
      groupItem: model,
      rowPermissionsByEnvironmentId: new Map([
        [ENV_A, FULL_PERMISSIONS],
        [ENV_B, TRIAGE_PERMISSIONS],
      ]),
      settlementEnvironmentIds: new Set([ENV_A, ENV_B]),
      snoozeEnvironmentIds: new Set([ENV_A, ENV_B]),
      pinningEnvironmentIds: new Set([ENV_A]),
      snoozeGateNow: NOW,
    });

    expect(capabilities).toEqual({
      canOperateAll: false,
      canTriageAll: true,
      triageOnly: true,
      settlementSupported: true,
      snoozeSupported: true,
      pinningSupported: false,
      canSnoozeNow: true,
    });
  });

  it("dispatches every whole-group menu action and executes fan-out across live group targets", () => {
    const group: ThreadGroup = { id: "grp-ops", name: "Core Track" };
    const activeA = makeThread({ id: ThreadId.make("a1"), group, title: "One" });
    const activeB = makeThread({ id: ThreadId.make("a2"), group, title: "Two" });
    const hiddenActiveC = makeThread({
      id: ThreadId.make("a3"),
      group,
      projectId: PROJ_B,
      title: "Three (filtered out in row)",
    });
    const settledD = makeThread({
      id: ThreadId.make("s4"),
      group,
      title: "Four",
      settledOverride: "settled",
    });

    const projectA = makeProject({ id: PROJ_A, title: "Web" });
    const projectB = makeProject({ id: PROJ_B, title: "API" });
    const destinations = resolveMobileGroupNewThreadDestinations({
      members: [activeA, hiddenActiveC],
      projectByKey: new Map([
        [scopedProjectKey(ENV_A, PROJ_A), projectA],
        [scopedProjectKey(ENV_A, PROJ_B), projectB],
      ]),
      canGroupOnEnvironment: () => true,
    });
    const displayedSnoozePresets = [
      {
        id: "later",
        label: "Later today",
        whenLabel: "6:00 PM",
        snoozedUntil: "2026-06-01T18:00:00.000Z",
      },
    ];
    expect(buildMobileGroupSnoozePresetActions(displayedSnoozePresets).map((a) => a.id)).toEqual([
      "snooze:later",
      "snooze:custom",
    ]);

    const dispatch = (event: string, nowIso = NOW) =>
      resolveMobileGroupMenuDispatch({
        event,
        group,
        destinations,
        displayedSnoozePresets,
        now: new Date(nowIso),
      });

    expect(dispatch(`${MOBILE_GROUP_MENU_IDS.newThreadPrefix}${ENV_A}:${PROJ_B}`)).toEqual({
      kind: "new-thread",
      project: projectB,
      group,
    });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.pin)).toEqual({ kind: "group-action", action: "pin" });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.unpin)).toEqual({
      kind: "group-action",
      action: "unpin",
    });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.settle)).toEqual({
      kind: "group-action",
      action: "settle",
    });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.reopen)).toEqual({
      kind: "group-action",
      action: "reopen",
    });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.wake)).toEqual({ kind: "group-action", action: "wake" });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.edit)).toEqual({ kind: "edit", group });
    expect(dispatch(MOBILE_GROUP_MENU_IDS.ungroup)).toEqual({ kind: "ungroup", group });
    expect(dispatch("snooze:custom")).toEqual({ kind: "open-custom-snooze" });
    expect(dispatch("snooze:later")).toEqual({
      kind: "group-action",
      action: "snooze",
      snoozedUntil: "2026-06-01T18:00:00.000Z",
    });
    expect(dispatch("snooze:later", "2026-06-01T19:00:00.000Z")).toEqual({
      kind: "snooze-expired",
    });

    // Live thread pool includes hiddenActiveC even if the row only saw [activeA, activeB]
    const liveTargets = resolveLiveMobileGroupTargets({
      liveThreads: [activeA, activeB, hiddenActiveC, settledD],
      fallbackMembers: [activeA, activeB, settledD],
      groupId: group.id,
      action: "settle",
      now: NOW,
    });
    expect(liveTargets.map((t) => t.id)).toEqual(["a1", "a2", "a3"]);

    // Falls back cleanly to snapshot members when live pool does not contain the group
    const fallbackTargets = resolveLiveMobileGroupTargets({
      liveThreads: [],
      fallbackMembers: [activeA, activeB, settledD],
      groupId: group.id,
      action: "reopen",
      now: NOW,
    });
    expect(fallbackTargets.map((t) => t.id)).toEqual(["s4"]);

    const callbacks = {
      onPinThread: vi.fn(async () => true),
      onUnpinThread: vi.fn(async () => true),
      onSettleThread: vi.fn(async () => true),
      onUnsettleThread: vi.fn(async () => true),
      onSnoozeThread: vi.fn(async () => true),
      onUnsnoozeThread: vi.fn(async () => true),
    };
    expect(executeMobileGroupAction({ targets: liveTargets, action: "pin", callbacks })).toBe(3);
    expect(callbacks.onPinThread).toHaveBeenCalledTimes(3);
    expect(
      executeMobileGroupAction({
        targets: liveTargets,
        action: "snooze",
        snoozedUntil: "2026-06-01T18:00:00.000Z",
        callbacks,
      }),
    ).toBe(3);
    expect(callbacks.onSnoozeThread).toHaveBeenCalledWith(
      hiddenActiveC,
      "2026-06-01T18:00:00.000Z",
    );
  });

  it("builds whole-group swipe descriptors across active, pinned, snoozed, settled, and custom preferences, and wakes at boundary", () => {
    const group: ThreadGroup = { id: "grp-swipe", name: "Swipe Group" };
    const onRunGroupAction = vi.fn();
    const onOpenSnoozeChoices = vi.fn();
    const fullCaps = {
      canOperateAll: true,
      canTriageAll: true,
      triageOnly: false,
      settlementSupported: true,
      snoozeSupported: true,
      pinningSupported: true,
      canSnoozeNow: true,
    };

    const activeSwipes = buildMobileGroupSwipeDescriptors({
      group,
      section: "active",
      capabilities: fullCaps,
      onRunGroupAction,
      onOpenSnoozeChoices,
    });
    expect(activeSwipes.primary).toMatchObject({ id: "settle", label: "Settle" });
    expect(activeSwipes.secondary).toMatchObject({
      id: "snooze",
      label: "Snooze",
      hasSnoozeMenu: true,
    });
    activeSwipes.primary?.onPress();
    activeSwipes.secondary?.onPress();
    expect(onRunGroupAction).toHaveBeenCalledWith("settle");
    expect(onOpenSnoozeChoices).toHaveBeenCalledTimes(1);

    // Custom swipe full=pin on pinned group -> Unpin group
    onRunGroupAction.mockClear();
    const pinnedCustom = buildMobileGroupSwipeDescriptors({
      group,
      section: "pinned",
      capabilities: fullCaps,
      threadSwipes: { full: "pin", secondary: "settle" },
      onRunGroupAction,
      onOpenSnoozeChoices,
    });
    expect(pinnedCustom.primary).toMatchObject({ id: "unpin", label: "Unpin" });
    pinnedCustom.primary?.onPress();
    expect(onRunGroupAction).toHaveBeenCalledWith("unpin");

    // Snoozed group -> Wake primary + Settle secondary, resilient even after snoozedUntil elapses
    onRunGroupAction.mockClear();
    const snoozedSwipes = buildMobileGroupSwipeDescriptors({
      group,
      section: "snoozed",
      capabilities: { ...fullCaps, canSnoozeNow: false },
      onRunGroupAction,
      onOpenSnoozeChoices,
    });
    expect(snoozedSwipes.primary).toMatchObject({ id: "unsnooze", label: "Wake" });
    expect(snoozedSwipes.secondary).toMatchObject({ id: "settle", label: "Settle" });
    snoozedSwipes.primary?.onPress();
    expect(onRunGroupAction).toHaveBeenCalledWith("wake");

    const boundarySnoozed = makeThread({
      id: ThreadId.make("sn1"),
      group,
      snoozedUntil: "2026-06-01T11:59:59.000Z",
    });
    expect(
      resolveLiveMobileGroupTargets({
        fallbackMembers: [boundarySnoozed],
        groupId: group.id,
        action: "wake",
        now: NOW,
      }).map((t) => t.id),
    ).toEqual(["sn1"]);

    // Settled group -> Reopen primary only
    onRunGroupAction.mockClear();
    const settledSwipes = buildMobileGroupSwipeDescriptors({
      group,
      section: "settled",
      capabilities: { ...fullCaps, canSnoozeNow: false },
      onRunGroupAction,
      onOpenSnoozeChoices,
    });
    expect(settledSwipes.primary).toMatchObject({ id: "unsettle", label: "Reopen" });
    expect(settledSwipes.secondary).toBeNull();
    settledSwipes.primary?.onPress();
    expect(onRunGroupAction).toHaveBeenCalledWith("reopen");
  });
});
