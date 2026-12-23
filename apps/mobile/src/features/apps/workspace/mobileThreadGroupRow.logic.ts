/**
 * [INPUT]: Mobile group row models, environment capabilities/permissions, swipe preferences, snooze presets, and whole-group callbacks.
 * [OUTPUT]: Pure capability checks, single-row presentation descriptors, live target resolution, menu event dispatch, and whole-group swipe action descriptors for MobileThreadGroupRow.
 * [POS]: Testable interaction and presentation logic beside MobileThreadGroupRow.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { mSource, msg } from "gt-react-native";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import type { MessageResolver } from "../../../i18n/messages";
import { scopedProjectKey } from "../../../lib/scopedEntities";
import type { ThreadRowPermissions } from "../../../state/thread-row-permissions";
import { resolveThreadListSnoozeMenuSelection } from "../../threads/threadList";
import type { ThreadSwipePreferences } from "../settings/threadSwipeActions.logic";
import {
  canSnoozeMobileGroup,
  MOBILE_GROUP_MENU_IDS,
  resolveMobileGroupActionTargets,
  resolveMobileGroupSwipeButtons,
  type MobileGroupActionKind,
  type MobileGroupDestination,
  type MobileGroupSwipeActionId,
  type MobileThreadGroupRowModel,
} from "./mobileGroupList.logic";

export const MOBILE_GROUP_DEFAULT_ICON_SYMBOL = "square.split.2x1" as const;

export interface MobileGroupRowCapabilities {
  readonly canOperateAll: boolean;
  readonly canTriageAll: boolean;
  readonly triageOnly: boolean;
  readonly settlementSupported: boolean;
  readonly snoozeSupported: boolean;
  readonly pinningSupported: boolean;
  readonly canSnoozeNow: boolean;
}

export interface MobileGroupActionCallbacks {
  readonly onPinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnpinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSettleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnsettleThread: (thread: EnvironmentThreadShell) => void | Promise<boolean>;
  readonly onSnoozeThread: (
    thread: EnvironmentThreadShell,
    snoozedUntil: string,
    // bottega: The picker may attach one private letter.
    snoozeNote?: string,
  ) => Promise<boolean>;
  readonly onUnsnoozeThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
}

export type MobileGroupMenuDispatchResult =
  | {
      readonly kind: "new-thread";
      readonly project: EnvironmentProject;
      readonly group: ThreadGroup;
    }
  | {
      readonly kind: "group-action";
      readonly action: MobileGroupActionKind;
      readonly snoozedUntil?: string;
    }
  | { readonly kind: "open-custom-snooze" }
  | { readonly kind: "snooze-expired" }
  | { readonly kind: "edit"; readonly group: ThreadGroup }
  | { readonly kind: "ungroup"; readonly group: ThreadGroup }
  | { readonly kind: "noop" };

export interface MobileGroupSwipeButtonDescriptor {
  readonly id: MobileGroupSwipeActionId;
  readonly accessibilityLabel: string;
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly hasSnoozeMenu: boolean;
  readonly onPress: () => void;
}

export function resolveMobileGroupRowCapabilities(input: {
  readonly groupItem: Pick<
    MobileThreadGroupRowModel,
    "section" | "environmentIds" | "activeMembers"
  >;
  readonly rowPermissionsByEnvironmentId: ReadonlyMap<EnvironmentId, ThreadRowPermissions>;
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pinningEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeGateNow: string;
}): MobileGroupRowCapabilities {
  const { groupItem } = input;
  const canOperateAll = groupItem.environmentIds.every(
    (id) => input.rowPermissionsByEnvironmentId.get(id)?.canOperateThread === true,
  );
  const canTriageAll = groupItem.environmentIds.every((id) => {
    const permissions = input.rowPermissionsByEnvironmentId.get(id);
    return permissions === undefined || permissions.canOperateThread || permissions.triageOnly;
  });
  const triageOnly = !canOperateAll && canTriageAll;
  const settlementSupported = groupItem.environmentIds.every((id) =>
    input.settlementEnvironmentIds.has(id),
  );
  const snoozeSupported = groupItem.environmentIds.every((id) =>
    input.snoozeEnvironmentIds.has(id),
  );
  const pinningSupported = groupItem.environmentIds.every((id) =>
    input.pinningEnvironmentIds.has(id),
  );
  const canSnoozeNow =
    snoozeSupported &&
    canTriageAll &&
    (groupItem.section === "pinned" || groupItem.section === "active") &&
    canSnoozeMobileGroup(groupItem.activeMembers, input.snoozeGateNow);

  return {
    canOperateAll,
    canTriageAll,
    triageOnly,
    settlementSupported,
    snoozeSupported,
    pinningSupported,
    canSnoozeNow,
  };
}

/** Prefers live visible thread shells when the group is still present there; otherwise falls back to row members. */
export function resolveLiveMobileGroupTargets(input: {
  readonly liveThreads?: ReadonlyArray<EnvironmentThreadShell> | null | undefined;
  readonly fallbackMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly groupId: string;
  readonly action: MobileGroupActionKind;
  readonly now: string;
}): EnvironmentThreadShell[] {
  const visibleLive = input.liveThreads ? filterVisibleThreadListThreads(input.liveThreads) : null;
  const pool =
    visibleLive?.some((thread) => thread.group?.id === input.groupId) === true
      ? visibleLive
      : input.fallbackMembers;
  return resolveMobileGroupActionTargets(pool, input.groupId, input.action, { now: input.now });
}

export function executeMobileGroupAction(input: {
  readonly targets: ReadonlyArray<EnvironmentThreadShell>;
  readonly action: MobileGroupActionKind;
  readonly snoozedUntil?: string | undefined;
  readonly snoozeNote?: string | undefined;
  readonly callbacks: MobileGroupActionCallbacks;
}): number {
  const { targets, action, snoozedUntil, callbacks } = input;
  if (targets.length === 0) return 0;
  switch (action) {
    case "pin":
      void Promise.all(targets.map((thread) => callbacks.onPinThread(thread)));
      return targets.length;
    case "unpin":
      void Promise.all(targets.map((thread) => callbacks.onUnpinThread(thread)));
      return targets.length;
    case "settle":
      void Promise.all(targets.map((thread) => callbacks.onSettleThread(thread)));
      return targets.length;
    case "reopen":
      void Promise.all(targets.map((thread) => callbacks.onUnsettleThread(thread)));
      return targets.length;
    case "snooze":
      if (!snoozedUntil) return 0;
      void Promise.all(
        targets.map((thread) => callbacks.onSnoozeThread(thread, snoozedUntil, input.snoozeNote)),
      );
      return targets.length;
    case "wake":
      void Promise.all(targets.map((thread) => callbacks.onUnsnoozeThread(thread)));
      return targets.length;
  }
}

export function resolveMobileGroupMenuDispatch(
  input: {
    readonly event: string;
    readonly group: ThreadGroup;
    readonly destinations: ReadonlyArray<MobileGroupDestination>;
    readonly displayedSnoozePresets: ReadonlyArray<SnoozePreset>;
    readonly snoozePresets?: ReadonlyArray<SnoozePresetSetting> | undefined;
    readonly now: Date;
  },
  resolve: MessageResolver = mSource,
): MobileGroupMenuDispatchResult {
  const { event, group } = input;
  if (event.startsWith(MOBILE_GROUP_MENU_IDS.newThreadPrefix)) {
    const targetKey = event.slice(MOBILE_GROUP_MENU_IDS.newThreadPrefix.length);
    const target = input.destinations.find(
      ({ project }) => scopedProjectKey(project.environmentId, project.id) === targetKey,
    );
    return target ? { kind: "new-thread", project: target.project, group } : { kind: "noop" };
  }
  if (event === MOBILE_GROUP_MENU_IDS.pin) return { kind: "group-action", action: "pin" };
  if (event === MOBILE_GROUP_MENU_IDS.unpin) return { kind: "group-action", action: "unpin" };
  if (event === MOBILE_GROUP_MENU_IDS.settle) return { kind: "group-action", action: "settle" };
  if (event === MOBILE_GROUP_MENU_IDS.reopen) return { kind: "group-action", action: "reopen" };
  if (event === MOBILE_GROUP_MENU_IDS.wake) return { kind: "group-action", action: "wake" };
  if (event === MOBILE_GROUP_MENU_IDS.edit) return { kind: "edit", group };
  if (event === MOBILE_GROUP_MENU_IDS.ungroup) return { kind: "ungroup", group };
  if (event === "snooze:custom") return { kind: "open-custom-snooze" };

  const snoozeSelection = resolveThreadListSnoozeMenuSelection(
    {
      event,
      displayedPresets: input.displayedSnoozePresets,
      now: input.now,
      presets: input.snoozePresets,
    },
    resolve,
  );
  if (snoozeSelection._tag === "selected") {
    return {
      kind: "group-action",
      action: "snooze",
      snoozedUntil: snoozeSelection.preset.snoozedUntil,
    };
  }
  if (snoozeSelection._tag === "expired") {
    return { kind: "snooze-expired" };
  }
  return { kind: "noop" };
}

export function buildMobileGroupSwipeDescriptors(
  input: {
    readonly group: ThreadGroup;
    readonly section: MobileThreadGroupRowModel["section"];
    readonly capabilities: MobileGroupRowCapabilities;
    readonly threadSwipes?: ThreadSwipePreferences | undefined;
    readonly onRunGroupAction: (action: MobileGroupActionKind) => void;
    readonly onOpenSnoozeChoices: () => void;
  },
  resolve: MessageResolver = mSource,
): {
  readonly primary: MobileGroupSwipeButtonDescriptor | null;
  readonly secondary: MobileGroupSwipeButtonDescriptor | null;
  readonly fullSwipeAction: "primary" | "none";
  readonly resetKeySuffix: string;
} {
  const buttons = resolveMobileGroupSwipeButtons({
    section: input.section,
    settlementSupported: input.capabilities.settlementSupported,
    snoozeSupported: input.capabilities.snoozeSupported,
    canSnooze: input.capabilities.canSnoozeNow,
    pinningSupported: input.capabilities.pinningSupported,
    canOperate: input.capabilities.canOperateAll,
    canTriage: input.capabilities.canTriageAll,
    threadSwipes: input.threadSwipes,
  });

  const makeDescriptor = (
    id: MobileGroupSwipeActionId | null,
  ): MobileGroupSwipeButtonDescriptor | null => {
    if (id === null) return null;
    switch (id) {
      case "settle":
        return {
          id,
          accessibilityLabel: resolve(msg`Settle ${{ name: input.group.name }}`),
          icon: "checkmark",
          label: resolve(msg({ context: "verb, thread action" })`Settle`),
          hasSnoozeMenu: false,
          onPress: () => input.onRunGroupAction("settle"),
        };
      case "unsettle":
        return {
          id,
          accessibilityLabel: resolve(msg`Reopen ${{ name: input.group.name }}`),
          icon: "arrow.uturn.backward",
          label: resolve(msg({ context: "verb, group action" })`Reopen`),
          hasSnoozeMenu: false,
          onPress: () => input.onRunGroupAction("reopen"),
        };
      case "unsnooze":
        return {
          id,
          accessibilityLabel: resolve(msg`Wake ${{ name: input.group.name }}`),
          icon: "clock",
          label: resolve(msg({ context: "verb, thread action" })`Wake`),
          hasSnoozeMenu: false,
          onPress: () => input.onRunGroupAction("wake"),
        };
      case "pin":
        return {
          id,
          accessibilityLabel: resolve(msg`Pin ${{ name: input.group.name }}`),
          icon: "pin",
          label: resolve(msg({ context: "verb, thread action" })`Pin`),
          hasSnoozeMenu: false,
          onPress: () => input.onRunGroupAction("pin"),
        };
      case "unpin":
        return {
          id,
          accessibilityLabel: resolve(msg`Unpin ${{ name: input.group.name }}`),
          icon: "pin.slash",
          label: resolve(msg({ context: "verb, thread action" })`Unpin`),
          hasSnoozeMenu: false,
          onPress: () => input.onRunGroupAction("unpin"),
        };
      case "snooze":
        return {
          id,
          accessibilityLabel: resolve(msg`Snooze ${{ name: input.group.name }}`),
          icon: "clock",
          label: resolve(msg({ context: "verb, thread action" })`Snooze`),
          hasSnoozeMenu: true,
          onPress: input.onOpenSnoozeChoices,
        };
    }
  };

  return {
    primary: makeDescriptor(buttons.primary),
    secondary: makeDescriptor(buttons.secondary),
    fullSwipeAction: buttons.fullSwipeAction,
    resetKeySuffix: buttons.resetKeySuffix,
  };
}

export function resolveMobileGroupRowPresentation(
  input: {
    readonly groupItem: MobileThreadGroupRowModel;
    readonly pullRequestsHidden: boolean;
    readonly primarySwipeLabel: string | null;
    readonly secondarySwipeLabel: string | null;
    readonly swipeResetKeySuffix: string;
  },
  resolve: MessageResolver = mSource,
): {
  readonly rowIdentity: string;
  readonly slim: boolean;
  readonly defaultIconSymbol: AppSymbolName;
  readonly countLabel: string;
  readonly showPullRequests: boolean;
  readonly pullRequestLabel: string;
  readonly trailingBadgeText: string;
  readonly showSubtitleCount: boolean;
  readonly accessibilityLabel: string;
  readonly accessibilityHint: string;
  readonly resetKey: string;
} {
  const { groupItem } = input;
  const { group, section, members, subtitle, urgentSummary } = groupItem;
  const rowIdentity = `group:${section}:${group.id}`;
  const slim = groupItem.isSnoozed || groupItem.isSettled;
  const countLabel = `${members.length}${groupItem.partial ? "+" : ""}`;
  const showPullRequests = groupItem.pullRequestCount > 0 && !input.pullRequestsHidden;
  const pullRequestLabel = `${groupItem.pullRequestCount}${groupItem.partial ? "+" : ""}`;
  const trailingBadgeText =
    groupItem.dot !== null || groupItem.timeLabel === "" ? countLabel : groupItem.timeLabel;
  const showSubtitleCount =
    subtitle.statusLabel !== null ||
    (subtitle.highlightTitle !== null && urgentSummary.totalCount > 1) ||
    (subtitle.highlightTitle === null && subtitle.statusLabel === null);

  const accessibilityLabel = [
    group.name,
    subtitle.text,
    groupItem.isSnoozed && groupItem.wakeLabelText ? groupItem.wakeLabelText : null,
    showPullRequests ? resolve(msg`Pull requests: ${{ count: pullRequestLabel }}`) : null,
  ]
    .filter(Boolean)
    .join(", ");

  const accessibilityHint =
    input.primarySwipeLabel === null
      ? resolve(msg`Opens the group workspace.`)
      : resolve(
          msg`Opens the group workspace. Swipe left for ${{
            actions: [input.primarySwipeLabel, input.secondarySwipeLabel]
              .filter(Boolean)
              .join(", "),
          }}.`,
        );

  const resetKey = `${rowIdentity}:${members.length}:${groupItem.wakeAt ?? ""}:${input.swipeResetKeySuffix}`;

  return {
    rowIdentity,
    slim,
    defaultIconSymbol: MOBILE_GROUP_DEFAULT_ICON_SYMBOL,
    countLabel,
    showPullRequests,
    pullRequestLabel,
    trailingBadgeText,
    showSubtitleCount,
    accessibilityLabel,
    accessibilityHint,
    resetKey,
  };
}

export function buildMobileGroupSnoozePresetActions(
  snoozePresets: ReadonlyArray<SnoozePreset>,
  resolve: MessageResolver = mSource,
): Array<MenuAction & { readonly id: string; readonly subtitle?: string }> {
  return [
    ...snoozePresets.map((preset) => ({
      id: `snooze:${preset.id}`,
      title: preset.label,
      subtitle: preset.whenLabel,
    })),
    { id: "snooze:custom", title: resolve(msg({ context: "custom snooze time" })`Custom…`) },
  ];
}
