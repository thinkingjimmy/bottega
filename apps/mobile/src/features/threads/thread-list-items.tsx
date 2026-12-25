/**
 * [INPUT]: Thread and task list data, drawer and screen styles, and row actions.
 * [OUTPUT]: Thread rows, pending rows, and collapsible section headers.
 * [POS]: Shares thread list presentation between Home and conversation navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  ThreadGroupDestination,
  ThreadGroupRow,
} from "@t3tools/client-runtime/state/thread-groups";
import * as Dialog from "../../components/ui/Dialog";
import type { ThreadRowProviderInstance } from "./thread-provider-instance";
import {
  PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME,
  THREAD_LIST_GROUP_INSETS,
  THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY,
  THREAD_LIST_ROW_CONTENT_CLASS_NAME,
  THREAD_LIST_ROW_DIVIDERS,
  selectedThreadRowColors,
  getThreadListNewBranchMenuTitle,
  getThreadListRowAppearance,
} from "./thread-list-row-appearance";
import { RowPressable } from "../../components/ui/RowPressable";
// bottega: Share one time and letter picker across swipe and long press.
import { useMobileSnooze } from "../apps/workspace/MobileSnoozeSheet";
import { ThreadJumpHintBadge } from "../keyboard/ThreadJumpHintBadge";
import { appAtomRegistry } from "../../state/atom-registry";
import { threadArrangementOpenAtom } from "../../state/thread-order";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useVisibleSecondClock } from "./use-visible-second-clock";
import type { ThreadMoveDestination } from "./threadOrder";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadSearchMatch } from "@t3tools/client-runtime/state/thread-search";
import {
  formatWorkingDurationLabel,
  resolveThreadWorkingStartedAt,
  workingDurationShownMs,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind, ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { toServerClock } from "@t3tools/client-runtime/clock";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { canSnooze, type SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
// bottega: Keep Mark unread eligibility shared with Bottega's swipe actions (threadSelection.ts is not in Bottega).
import { canMarkThreadUnread } from "../apps/settings/threadSwipeActions.logic";
// bottega: Shared Bottega decision names a remote-control-off host on offline rows.
import { remoteControlRowLabel } from "../apps/connect/remoteControlStatus";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import type { MenuAction } from "@react-native-menu/menu";
import { useNavigation } from "@react-navigation/native";
import { msg, T, useGT, useMessages, plural, part, type Msg } from "gt-react-native";
import { memo, useCallback, useMemo, useState, type ComponentProps } from "react";
import { Platform, Pressable, Text as RNText, useWindowDimensions, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import type { ThreadListProvider } from "../../state/thread-list-environments";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { ThreadGroupIcon, ThreadGroupTint } from "./ThreadGroupEditSheet";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { sameProjects } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectFolderDot, ThreadListGroupHeading } from "./threadList";
import {
  ProviderIcon,
  ProviderInstanceIcon,
  providerInstanceNameLabel,
} from "../../components/ProviderIcon";
import { useNowAfter } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { copyThreadReference } from "../../lib/copyThreadReference";
import { useUniwindTheme } from "../../lib/useUniwindTheme";
import { flattenThemeColor, themeColorWithAlpha } from "../../lib/mobileTheme";
import { useControlTheme } from "../../components/ui/useControlTheme";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import {
  pendingDraftBranchNeedsRefs,
  resolvePendingDraftBranch,
} from "../../state/pending-new-tasks-model";
import { useBranches } from "../../state/queries";
import { useNewTaskProjectDefaults } from "./use-new-task-project-defaults";
import {
  resolveThreadPrBadgeAction,
  type ThreadPrPresentation,
} from "../../state/thread-pr-presentation";
import { useThreadPr } from "../../state/use-thread-pr";
import { useSwipeRowDormant } from "../home/swipe-row-activation";
import { ThreadSwipeable } from "../home/thread-swipe-actions";
import { buildThreadTitleRegenerationMenuItems } from "./thread-title-regeneration-menu";
import { useCanMoveThreadWorkspace } from "./useThreadWorkspace";
import { canTurnThreadIntoProject, turnThreadIntoProject } from "./turnThreadIntoProject";
import {
  addThreadToNewGroup,
  joinThreadGroup,
  removeThreadFromGroup,
  runThreadGroupHeadingAction,
  ungroupThreadGroup,
  type ThreadGroupHeadingActions,
  type ThreadGroupHeadingChoice,
} from "./threadGroupActions";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { threadGroupPinnable } from "@t3tools/client-runtime/state/thread-groups";
import { threadCanArchive } from "../home/threadArchive";
import {
  threadCanChangeProject,
  threadCanStartHandoff,
} from "@t3tools/client-runtime/state/peerLinks";
import {
  threadListShowMoreAccessibilityLabel,
  resolveThreadListSnoozeGateExpiryMs,
  threadHasUnseenCompletion,
  resolveThreadListProviderStack,
  resolveThreadListStatus,
  resolveThreadListSwipeActions,
  layoutThreadListRowMenuActions,
  threadListRowAccessibilityLabel,
  type ThreadListStatus,
} from "./threadList";
import { QueuedMessageIcon } from "./queued-message-icon";
import { shouldRecedeThreadRow } from "./thread-row-emphasis";
import { ThreadSearchMatchExcerpt } from "./thread-search-match";
import {
  ThreadHostPressureIcon,
  showThreadHostPressureNote,
  useThreadHostPressureNote,
} from "./ThreadHostPressureIcon";
import { useScaledTextRole } from "../settings/appearance/useScaledTextRole";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import { pullRequestStatus } from "../pull-requests/pullRequestStatus";
// bottega: Surface offline and approval-pending computer indicators and unified sync state on thread list rows.
import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
// bottega: Resolve customized swipe actions, VoiceOver hints, and drag-safe row presses.
import {
  useThreadRowSwipeActions,
  type ThreadSwipePreferences,
} from "../apps/settings/useThreadRowSwipeActions";
import {
  ThreadRowConnectionIndicator,
  ThreadRowEnvironmentSubtitle,
  threadRowConnectionLabel,
} from "../apps/workspace/ThreadRowConnectionIndicator";
import {
  usePendingRowEnvironmentIndicator,
  useThreadRowSyncPresentation,
} from "../apps/workspace/useThreadRowSyncPresentation";

interface StatusLabel {
  // Null when the icon and timer carry the status on their own.
  readonly label: string | Msg | null;
  readonly icon: AppSymbolName;
  readonly className: string;
  readonly iconTintClassName: string;
}
const STATUS_LABEL_BY_STATUS: Partial<Record<ThreadListStatus, StatusLabel>> = {
  // bottega: Distinguish active connecting and reconnecting states from muted offline status.
  connecting: {
    label: msg({ context: "connection status" })`Connecting`,
    icon: "arrow.clockwise",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
  reconnecting: {
    label: msg({ context: "connection status" })`Reconnecting`,
    icon: "arrow.clockwise",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
  offline: {
    label: msg({ context: "connection status" })`Offline`,
    icon: "wifi.slash",
    className: "text-foreground-muted",
    iconTintClassName: "accent-foreground-muted",
  },
  // bottega: Port filled attention status symbols from upstream b4740588a9 into Bottega's active thread list.
  approval: {
    label: msg({ context: "thread status, waiting for approval" })`Approval`,
    icon: "exclamationmark.shield.fill",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
  input: {
    label: msg({ context: "thread status, waiting for user input" })`Input`,
    icon: "questionmark.circle.fill",
    className: "text-adaptive-indigo-600-300",
    iconTintClassName: "accent-adaptive-indigo-600-300",
  },
  action: {
    label: msg({
      context: "thread status, the agent waits until the user does something outside the thread",
    })`Needs you`,
    icon: "person.crop.circle.badge.exclamationmark.fill",
    className: "text-adaptive-indigo-600-300",
    iconTintClassName: "accent-adaptive-indigo-600-300",
  },
  request: {
    label: msg({ context: "thread status, a guest request is waiting" })`Request`,
    icon: "person.fill",
    className: "text-adaptive-fuchsia-600-300",
    iconTintClassName: "accent-adaptive-fuchsia-600-300",
  },
  working: {
    label: null,
    icon: "circle.dashed",
    className: "text-adaptive-sky-600-400",
    iconTintClassName: "accent-adaptive-sky-600-400",
  },
  waiting: {
    label: null,
    icon: "circle.dashed.inset.filled",
    className: "text-foreground-muted",
    iconTintClassName: "accent-foreground-muted",
  },
  failed: {
    label: msg({ context: "thread status" })`Failed`,
    icon: "exclamationmark.circle.fill",
    className: "text-danger-foreground",
    iconTintClassName: "accent-danger-foreground",
  },
  limited: {
    label: msg({ context: "thread status, usage limit reached" })`Limited`,
    icon: "exclamationmark.circle.fill",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
};
// Android's Tabler glyphs fill 20 of their 24 units (the filled alarm only 18); SF Symbols
// fill the whole box, so Android draws a size up to match them.
const STATUS_ICON_SIZE = Platform.OS === "android" ? (13 * 24) / 20 : 13;
const WOKE_ICON_SIZE = Platform.OS === "android" ? (13 * 24) / 18 : 13;
/** A row whose environment is checking in, so its content can be out of date. */
const SYNC_DIMMED_STYLE = { opacity: 0.76 } as const;
const FADED_CARD_STYLE = { opacity: 0.55 } as const;
// bottega: Match filled Done status symbol from upstream b4740588a9.
const DONE_STATUS_LABEL: StatusLabel = {
  label: msg({ context: "thread status, turn finished" })`Done`,
  icon: "checkmark.circle.fill",
  className: "text-adaptive-emerald-700-300",
  iconTintClassName: "accent-adaptive-emerald-700-300",
};
// bottega: Wake dismissal belongs to the notice in the thread; match filled blue Woke status.
const WOKE_STATUS_LABEL: StatusLabel = {
  label: msg({ context: "thread came back from snooze" })`Woke`,
  icon: "alarm.fill",
  className: "text-adaptive-sky-600-400",
  iconTintClassName: "accent-adaptive-sky-600-400",
};

// DM Sans has no tabular figures, so a ticking timer in it reflows the row every second.
const TABULAR_DURATION_STYLE = {
  fontFamily: Platform.OS === "ios" ? "System" : "sans-serif",
  fontWeight: "700",
  fontVariant: ["tabular-nums"],
} as const;

function ThreadListDuration(props: {
  readonly environmentId: EnvironmentId;
  readonly startedAt: string | null;
  readonly leadingSpace: boolean;
}) {
  const messages = useMessages();
  const startedAtMs = Date.parse(props.startedAt ?? "");
  const active = Number.isFinite(startedAtMs);
  const shownMs = useVisibleSecondClock(active, (nowMs) =>
    active ? workingDurationShownMs(toServerClock(props.environmentId, nowMs) - startedAtMs) : 0,
  );
  if (!active) return null;
  return (
    <>
      {props.leadingSpace ? " " : null}
      <RNText style={TABULAR_DURATION_STYLE}>
        {formatWorkingDurationLabel(shownMs, messages)}
      </RNText>
    </>
  );
}

/** A menu action as a table holds it: its `title` is a `msg()` message until the menu opens. */
type UnresolvedMenuAction = Omit<MenuAction, "title"> & { readonly title: string | Msg };

const CARD_MENU_ACTIONS: UnresolvedMenuAction[] = [
  { id: "settle", title: msg({ context: "verb, thread action" })`Settle`, image: "checkmark" },
  {
    id: "delete",
    title: msg({ context: "verb, thread action" })`Delete`,
    image: "trash",
    attributes: { destructive: true },
  },
];

const SLIM_MENU_ACTIONS: UnresolvedMenuAction[] = [
  {
    id: "unsettle",
    title: msg({ context: "verb, thread action" })`Un-settle`,
    image: "arrow.uturn.backward",
  },
  {
    id: "delete",
    title: msg({ context: "verb, thread action" })`Delete`,
    image: "trash",
    attributes: { destructive: true },
  },
];

const SNOOZED_MENU_ACTIONS: UnresolvedMenuAction[] = [
  { id: "unsnooze", title: msg("Wake thread"), image: "clock" },
  {
    id: "delete",
    title: msg({ context: "verb, thread action" })`Delete`,
    image: "trash",
    attributes: { destructive: true },
  },
];

const LEGACY_MENU_ACTIONS: UnresolvedMenuAction[] = [
  {
    id: "archive",
    title: msg({ context: "verb, thread action" })`Archive`,
    image: "archivebox",
  },
  {
    id: "delete",
    title: msg({ context: "verb, thread action" })`Delete`,
    image: "trash",
    attributes: { destructive: true },
  },
];

function ThreadListSection(props: {
  readonly label: string;
  readonly pane?: "screen" | "sidebar";
  readonly tone?: "default" | "snoozed";
  readonly disclosure?: {
    readonly expanded: boolean;
    readonly disabled?: boolean;
    readonly onToggle: () => void;
    readonly accessibilityLabel: string;
    readonly accessibilityHint: string;
    readonly trailingCount?: number;
  };
}) {
  const snoozed = props.tone === "snoozed";
  const sidebarPane = props.pane === "sidebar";
  const trailingCount = props.disclosure?.trailingCount;
  const hasTrailingCount = trailingCount !== undefined;
  const textColor = sidebarPane
    ? "text-drawer-foreground-muted"
    : snoozed
      ? "text-foreground-secondary"
      : "text-foreground-tertiary";
  const className = cn(
    "flex-row items-center",
    hasTrailingCount ? "min-h-11 gap-2 py-1.5" : "mb-1.5 mt-4 gap-2.5",
    // bottega: Flush-align section titles with row start (ps-3 on sidebar, px-4 on phone) and trailing metadata.
    sidebarPane ? "ps-3 pe-5" : "px-4",
  );
  const content = (
    <>
      <Text
        className={cn("text-xs font-t3-medium", textColor, hasTrailingCount && "min-w-0 flex-1")}
        numberOfLines={hasTrailingCount ? 1 : undefined}
      >
        {props.label}
      </Text>
      {hasTrailingCount ? (
        <Text className={cn("shrink-0 text-xs tabular-nums", textColor)}>{trailingCount}</Text>
      ) : (
        <View
          className={cn(
            "h-px flex-1",
            snoozed ? "bg-primary/20" : sidebarPane ? "bg-drawer-border" : "bg-border",
          )}
        />
      )}
      {props.disclosure ? (
        <SymbolView
          name={hasTrailingCount && !props.disclosure.expanded ? "chevron.right" : "chevron.down"}
          size={hasTrailingCount ? 12 : 10}
          tintColorClassName={
            sidebarPane
              ? "accent-drawer-foreground-muted"
              : snoozed
                ? "accent-icon-muted"
                : "accent-foreground-muted"
          }
          type="monochrome"
          style={
            hasTrailingCount
              ? undefined
              : { transform: [{ rotate: props.disclosure.expanded ? "180deg" : "0deg" }] }
          }
        />
      ) : null}
    </>
  );

  return props.disclosure ? (
    <Pressable
      accessibilityHint={props.disclosure.accessibilityHint}
      accessibilityLabel={props.disclosure.accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{
        disabled: props.disclosure.disabled,
        expanded: props.disclosure.expanded,
      }}
      className={className}
      disabled={props.disclosure.disabled}
      onPress={props.disclosure.onToggle}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  ) : (
    <View className={className}>{content}</View>
  );
}

const ThreadListSectionDivider = memo(function ThreadListSectionDivider(props: {
  readonly label: string;
  readonly pane?: "screen" | "sidebar";
}) {
  return <ThreadListSection {...props} />;
});

type ThreadListShelfHeaderProps = {
  readonly count: number;
  readonly disabled?: boolean;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly pane?: "screen" | "sidebar";
};

const TRIAGE_MENU_ACTION_IDS = new Set(["settle", "snooze", "unsettle", "unsnooze"]);

const SHELF_COPY = {
  working: {
    label: msg({ context: "thread list section" })`Working`,
    count: (count: number) =>
      msg`${plural({ count }, { one: part`${{ count }} working thread`, other: part`${{ count }} working threads` })}`,
    collapse: msg("Collapses the working threads."),
    expand: msg("Expands the working threads."),
  },
  snoozed: {
    label: msg({ context: "thread list section" })`Snoozed`,
    count: (count: number) =>
      msg`${plural({ count }, { one: part`${{ count }} snoozed thread`, other: part`${{ count }} snoozed threads` })}`,
    collapse: msg("Collapses the snoozed threads."),
    expand: msg("Expands the snoozed threads."),
  },
  settled: {
    label: msg({ context: "thread list section" })`Settled`,
    count: (count: number) =>
      msg`${plural({ count }, { one: part`${{ count }} settled thread`, other: part`${{ count }} settled threads` })}`,
    collapse: msg("Collapses the settled threads."),
    expand: msg("Expands the settled threads."),
  },
} as const;

function ThreadListShelfHeader(
  props: ThreadListShelfHeaderProps & { readonly kind: keyof typeof SHELF_COPY },
) {
  const gt = useGT();
  const m = useMessages();
  const copy = SHELF_COPY[props.kind];
  const label = m(copy.label);
  // bottega: Android follows the desktop shelf layout on both thread list surfaces.
  // bottega: Show the shelf count in the shared list layout.
  const shelfCount = props.count;
  return (
    <ThreadListSection
      label={
        shelfCount !== undefined || props.expanded
          ? label
          : gt`${{ label }} (${{ count: props.count }})`
      }
      pane={props.pane}
      tone={props.kind === "snoozed" ? "snoozed" : "default"}
      disclosure={{
        expanded: props.expanded,
        disabled: props.disabled,
        onToggle: props.onToggle,
        accessibilityLabel: m(copy.count(props.count)),
        accessibilityHint: m(props.expanded ? copy.collapse : copy.expand),
        trailingCount: shelfCount,
      }}
    />
  );
}

export const ThreadListWorkingShelfHeader = memo(function ThreadListWorkingShelfHeader(
  props: ThreadListShelfHeaderProps,
) {
  return <ThreadListShelfHeader {...props} kind="working" />;
});

export const ThreadListSnoozedShelfHeader = memo(function ThreadListSnoozedShelfHeader(
  props: ThreadListShelfHeaderProps,
) {
  return <ThreadListShelfHeader {...props} kind="snoozed" />;
});

export const ThreadListSettledShelfHeader = memo(function ThreadListSettledShelfHeader(
  props: ThreadListShelfHeaderProps,
) {
  return <ThreadListShelfHeader {...props} kind="settled" />;
});

const FOLDER_DOT_CLASS_NAME: Record<ProjectFolderDot, string> = {
  attention: "bg-warning-foreground",
  failed: "bg-danger-foreground",
  unread: "bg-adaptive-emerald-600-400",
  working: "bg-adaptive-sky-600-400",
};

const GROUP_RAIL_ELBOW_WIDTH = 8;
const GROUP_RAIL_RADIUS = 4;

/**
 * The web sidebar's group connector: a line under the heading's chevron that branches into the
 * middle of each row with a rounded elbow and ends at the last row's elbow.
 */
function ThreadGroupRail(props: {
  readonly end: boolean;
  readonly active: boolean;
  readonly sidebarPane: boolean;
}) {
  const color = props.sidebarPane ? "border-drawer-foreground" : "border-foreground";
  const opacity =
    useControlTheme().colorScheme === "dark"
      ? { idle: 0.2, active: 0.4 }
      : THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{
        position: "absolute",
        // bottega: Position the group rail under the heading chevron using the pane's shared row inset.
        left: props.sidebarPane
          ? THREAD_LIST_GROUP_INSETS.sidebarPaddingLeft
          : THREAD_LIST_GROUP_INSETS.paddingLeft,
        marginLeft: 6,
        top: 0,
        bottom: 0,
        width: GROUP_RAIL_ELBOW_WIDTH,
        opacity: props.active ? opacity.active : opacity.idle,
      }}
    >
      {props.end ? null : (
        <View
          className={color}
          style={{
            position: "absolute",
            left: 0,
            top: "50%",
            marginTop: -GROUP_RAIL_RADIUS,
            bottom: 0,
            borderLeftWidth: 1,
          }}
        />
      )}
      <View
        className={color}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: GROUP_RAIL_ELBOW_WIDTH,
          height: "50%",
          borderLeftWidth: 1,
          borderBottomWidth: 1,
          borderBottomLeftRadius: GROUP_RAIL_RADIUS,
        }}
      />
    </View>
  );
}

const GROUP_MENU_ACTION_IDS = {
  newThread: "group:new-thread",
  edit: "group:edit",
  ungroup: "group:ungroup",
  pin: "group:pin",
  settle: "group:settle",
  wake: "group:wake",
  snooze: "group:snooze",
} as const;

/**
 * A thread group's heading: toggles its rows, and long press or ⋯ starts a thread in it, pins,
 * settles, snoozes, renames or ungroups it.
 */
export const ThreadListGroupHeader = memo(function ThreadListGroupHeader(props: {
  readonly heading: ThreadListGroupHeading;
  readonly sharedWakeLabelText: string | undefined;
  /** Every machine under the heading lets this connection change its threads. */
  readonly canEdit: boolean;
  /** Every machine under the heading supports pinning and lets this connection change threads. */
  readonly canPin: boolean;
  /** Every machine under the heading supports settling and lets this connection triage. */
  readonly canSettle: boolean;
  /** Every machine under the heading supports snoozing and lets this connection triage. */
  readonly canSnooze: boolean;
  /** The snooze choices of the heading's first machine. */
  readonly snoozePresets: ReadonlyArray<SnoozePreset> | undefined;
  readonly snoozePresetSettings: ReadonlyArray<SnoozePresetSetting> | undefined;
  readonly actions: ThreadGroupHeadingActions;
  /** The projects and machines a new thread in the group can start in. */
  readonly newThreadDestinations: ReadonlyArray<ThreadGroupDestination>;
  readonly onNewThreadInGroup: (group: ThreadGroup, projectRef: ScopedProjectRef) => void;
  readonly pane?: "screen" | "sidebar";
  readonly onToggle: (heading: ThreadListGroupHeading) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { heading } = props;
  const navigation = useNavigation();
  const { fontScale } = useWindowDimensions();
  const titleTypography = useScaledTextRole("body");
  // bottega: Share MobileSnoozeSheet for group heading snooze instead of nested submenus.
  const { open: openSnooze, sheet: snoozeSheet } = useMobileSnooze(
    props.canSnooze ? heading.key : null,
  );
  const sidebarPane = props.pane === "sidebar";
  const projectIconSize = sidebarPane ? 16 : titleTypography.fontSize * 1.25 * fontScale;
  const mutedText = sidebarPane ? "text-drawer-foreground-muted" : "text-foreground-muted";
  const mutedTint = sidebarPane ? "accent-drawer-foreground-muted" : "accent-foreground-muted";
  const theme = useUniwindTheme();
  const inactiveNameColor = flattenThemeColor(
    themeColorWithAlpha(
      theme[sidebarPane ? "--color-drawer-foreground" : "--color-foreground"],
      0.25,
    ),
    theme[sidebarPane ? "--color-drawer-foreground-muted" : "--color-foreground-muted"],
  );
  const countLabel = `${heading.count}${heading.partial ? "+" : ""}`;
  const pullRequestLabel = `${heading.pullRequestCount}${heading.partial ? "+" : ""}`;
  const settled = heading.section === "settled";
  const snoozed = heading.section === "snoozed";
  const pinned = heading.section === "pinned";
  const destinations = props.newThreadDestinations;
  const newThreadTitle = gt`New thread in group`;
  const menuActions: MenuAction[] = [
    destinations.length > 1
      ? {
          id: GROUP_MENU_ACTION_IDS.newThread,
          title: newThreadTitle,
          image: "square.and.pencil",
          subactions: destinations.map(({ projectRef, projectLabel, environmentLabel }) => ({
            id: `${GROUP_MENU_ACTION_IDS.newThread}:${scopedProjectKey(projectRef)}`,
            title: projectLabel,
            ...(environmentLabel ? { subtitle: environmentLabel } : {}),
          })),
        }
      : {
          id: `${GROUP_MENU_ACTION_IDS.newThread}:${destinations[0] ? scopedProjectKey(destinations[0].projectRef) : ""}`,
          title: newThreadTitle,
          image: "square.and.pencil",
          attributes: { disabled: destinations.length === 0 },
        },
    ...(threadGroupPinnable(heading.section)
      ? [
          {
            id: GROUP_MENU_ACTION_IDS.pin,
            title: pinned ? gt`Unpin group` : gt`Pin group`,
            image: pinned ? "pin.slash" : "pin",
            attributes: { disabled: !props.canPin },
          } satisfies MenuAction,
        ]
      : []),
    {
      id: GROUP_MENU_ACTION_IDS.settle,
      title: settled ? gt`Reopen group` : gt`Settle group`,
      image: settled ? "arrow.uturn.backward" : "checkmark",
      attributes: { disabled: !props.canSettle },
    },
    snoozed
      ? {
          id: GROUP_MENU_ACTION_IDS.wake,
          title: gt`Wake group`,
          image: "clock",
          attributes: { disabled: !props.canSnooze },
        }
      : {
          id: GROUP_MENU_ACTION_IDS.snooze,
          title: gt`Snooze group`,
          image: "clock",
          attributes: { disabled: !props.canSnooze },
        },
    {
      id: GROUP_MENU_ACTION_IDS.edit,
      title: gt`Edit group`,
      image: "pencil",
      attributes: { disabled: !props.canEdit },
    },
    {
      id: GROUP_MENU_ACTION_IDS.ungroup,
      title: gt`Ungroup threads`,
      image: "list.bullet.indent",
      attributes: { disabled: !props.canEdit, destructive: true },
    },
  ];
  const run = (choice: ThreadGroupHeadingChoice) =>
    runThreadGroupHeadingAction(heading, choice, props.actions, m);
  const onMenuAction = ({ nativeEvent }: { readonly nativeEvent: { readonly event: string } }) => {
    const { event } = nativeEvent;
    if (event.startsWith(`${GROUP_MENU_ACTION_IDS.newThread}:`)) {
      // A queued selection can arrive after the destinations change: look the project up, not a row.
      const key = event.slice(GROUP_MENU_ACTION_IDS.newThread.length + 1);
      const destination = destinations.find((entry) => scopedProjectKey(entry.projectRef) === key);
      if (destination) props.onNewThreadInGroup(heading.group, destination.projectRef);
      return;
    }
    if (event === GROUP_MENU_ACTION_IDS.edit) navigation.navigate("ThreadGroupEdit", heading.group);
    if (event === GROUP_MENU_ACTION_IDS.ungroup) ungroupThreadGroup(heading.group, m);
    if (event === GROUP_MENU_ACTION_IDS.pin && props.canPin) run("pin");
    if (event === GROUP_MENU_ACTION_IDS.settle && props.canSettle) run("settle");
    if (event === GROUP_MENU_ACTION_IDS.wake && props.canSnooze) run("wake");
    if (event === GROUP_MENU_ACTION_IDS.snooze && props.canSnooze) openSnooze();
  };
  const accessibilityLabel = [
    heading.group.name,
    gt`${plural(
      { count: heading.count },
      {
        one: part`${{ shown: countLabel }} thread`,
        other: part`${{ shown: countLabel }} threads`,
      },
    )}`,
    ...(props.sharedWakeLabelText ? [props.sharedWakeLabelText] : []),
    ...(heading.pullRequestCount > 0 ? [gt`Pull requests: ${{ count: pullRequestLabel }}`] : []),
  ].join(", ");
  return (
    <View
      className="mt-1 flex-row items-center pr-1"
      style={{
        // bottega: Align group headings with standalone and project folder rows across panes.
        marginLeft: sidebarPane
          ? THREAD_LIST_GROUP_INSETS.sidebarMarginLeft
          : THREAD_LIST_GROUP_INSETS.marginLeft,
        paddingLeft: sidebarPane
          ? THREAD_LIST_GROUP_INSETS.sidebarPaddingLeft
          : THREAD_LIST_GROUP_INSETS.paddingLeft,
      }}
    >
      {heading.group.icon && heading.group.icon.kind !== "emoji" ? (
        <ThreadGroupTint
          color={heading.group.icon.color}
          heading
          end={heading.collapsed && !heading.active}
        />
      ) : null}
      <Menu
        accessibilityLabel={accessibilityLabel}
        actions={menuActions}
        style={{ minWidth: 0, flex: 1 }}
        onPressAction={onMenuAction}
        shouldOpenOnLongPress
      >
        <Pressable
          accessibilityHint={
            heading.collapsed ? gt`Shows the group's threads.` : gt`Hides the group's threads.`
          }
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          accessibilityState={{ expanded: !heading.collapsed }}
          className="min-h-[44px] flex-row items-center gap-2 pr-1 android:min-h-[48px]"
          onPress={() => props.onToggle(heading)}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          {/* As wide as a row's project icon, so the name starts where row titles do. */}
          <View style={{ width: projectIconSize, alignItems: "flex-start" }}>
            <SymbolView
              name="chevron.down"
              size={12}
              tintColorClassName={mutedTint}
              type="monochrome"
              style={{ transform: [{ rotate: heading.collapsed ? "-90deg" : "0deg" }] }}
            />
          </View>
          {heading.group.icon ? <ThreadGroupIcon icon={heading.group.icon} size={18} /> : null}
          <Text
            className={cn(
              "min-w-0 flex-1 text-sm font-t3-medium",
              heading.active && (sidebarPane ? "text-drawer-foreground" : "text-foreground"),
            )}
            style={heading.active ? undefined : { color: inactiveNameColor }}
            numberOfLines={1}
          >
            {heading.group.name}
          </Text>
          {heading.dot ? (
            <View className={cn("h-1.5 w-1.5 rounded-full", FOLDER_DOT_CLASS_NAME[heading.dot])} />
          ) : null}
          {props.sharedWakeLabelText ? (
            <View className="shrink-0 flex-row items-center gap-1">
              <SymbolView
                name="clock"
                size={11}
                tintColorClassName="accent-adaptive-sky-600-400"
                type="monochrome"
              />
              <Text className="text-xs text-adaptive-sky-600-400" numberOfLines={1}>
                {props.sharedWakeLabelText}
              </Text>
            </View>
          ) : null}
          {heading.pullRequestCount > 0 ? (
            <View className="shrink-0 flex-row items-center gap-0.5">
              <SymbolView
                name={PullRequestGlyph.pullRequest}
                size={11}
                tintColorClassName={mutedTint}
              />
              <Text className={cn("text-xs tabular-nums", mutedText)}>{pullRequestLabel}</Text>
            </View>
          ) : null}
          <Text className={cn("min-w-3 text-center text-xs tabular-nums", mutedText)}>
            {countLabel}
          </Text>
        </Pressable>
      </Menu>
      <Menu
        accessible
        accessibilityLabel={gt`Group actions for ${{ name: heading.group.name }}`}
        accessibilityRole="button"
        actions={menuActions}
        onPressAction={onMenuAction}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="size-[44px] items-center justify-center android:size-[48px]"
        >
          <SymbolView name="ellipsis" size={14} tintColorClassName={mutedTint} type="monochrome" />
        </View>
      </Menu>
      {snoozeSheet({
        group: true,
        presets: props.snoozePresetSettings,
        shown: props.snoozePresets,
        onSnooze: (snoozedUntil, snoozeNote) => run({ snoozedUntil, snoozeNote }),
      })}
    </View>
  );
});
export const ThreadListShowMoreRow = memo(function ThreadListShowMoreRow(props: {
  readonly pane?: "screen" | "sidebar";
  readonly hiddenCount: number;
  /** Older settled threads are loading, or their last read failed. */
  readonly state?: "loading" | "failed";
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const label =
    props.state === "loading"
      ? gt({ context: "older threads are loading" })`Loading`
      : props.state === "failed"
        ? gt`Could not load older threads. Retry`
        : gt`${plural({ count: props.hiddenCount }, { one: part`Show more (${{ count: props.hiddenCount }} settled hidden)`, other: part`Show more (${{ count: props.hiddenCount }} settled hidden)` })}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        props.state === undefined
          ? threadListShowMoreAccessibilityLabel(props.hiddenCount, messages)
          : label
      }
      disabled={props.state === "loading"}
      onPress={props.onPress}
      className="mx-4 mt-2 items-center rounded-lg border border-dashed border-border py-2.5"
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <Text
        className={
          props.pane === "sidebar"
            ? "text-xs font-t3-medium text-drawer-foreground-muted"
            : "text-xs font-t3-medium text-foreground-muted"
        }
      >
        {label}
      </Text>
    </Pressable>
  );
});

const PENDING_TASK_MENU_ACTIONS: UnresolvedMenuAction[] = [
  {
    id: "delete",
    title: msg({ context: "verb, thread action" })`Delete`,
    image: "trash",
    attributes: { destructive: true },
  },
];

const DRAFT_TASK_MENU_ACTIONS: UnresolvedMenuAction[] = [
  {
    id: "delete",
    title: msg({ context: "verb, thread action" })`Discard`,
    image: "trash",
    attributes: { destructive: true },
  },
];

// Fallback lists are rebuilt whenever any project changes; their projects are not.
function rowPropsEqual<
  TProps extends { readonly projectIconFallbacks: ReadonlyArray<EnvironmentProject> | undefined },
>(left: TProps, right: TProps) {
  const keys = Object.keys(left) as Array<keyof TProps>;
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) =>
        Object.hasOwn(right, key) &&
        (key === "projectIconFallbacks"
          ? sameProjects(left.projectIconFallbacks, right.projectIconFallbacks)
          : Object.is(left[key], right[key])),
    )
  );
}

export const ThreadListPendingRow = memo(function ThreadListPendingRow(props: {
  readonly pendingTask: PendingNewTask;
  // bottega: Drafts use the same compact layout as other conversations in the folder.
  readonly inProjectFolder?: boolean | undefined;
  readonly selected?: boolean;
  readonly project: EnvironmentProject | null;
  readonly projectDisplayName?: string | null;
  /** Projects whose icons the row tries, in order, when its own checkout has none. */
  readonly projectIconFallbacks: ReadonlyArray<EnvironmentProject> | undefined;
  readonly environmentLabel: string | null;
  readonly environmentMachine?: EnvironmentMachineKind;
  // bottega: Surface connecting/reconnecting/offline computer status on queued/draft rows.
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
  readonly pane?: "screen" | "sidebar";
  readonly showPendingDivider: boolean;
  /** The thread jump shortcut, while its modifier is held. */
  readonly jumpHint?: string | undefined;
  readonly showTrailingDivider?: boolean;
  readonly onSelectPendingTask: (pendingTask: PendingNewTask) => void;
  readonly onDeletePendingTask: (pendingTask: PendingNewTask) => void;
  readonly fullSwipeWidth?: number;
  readonly onSwipeableWillOpen: (methods: SwipeableMethods) => void;
  readonly onSwipeableClose: (methods: SwipeableMethods) => void;
  readonly activationKey?: string;
  readonly simultaneousSwipeGesture?: ComponentProps<typeof ThreadSwipeable>["simultaneousWith"];
}) {
  const { pendingTask, onSelectPendingTask, onDeletePendingTask } = props;
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const titleTypography = useScaledTextRole("body");
  const metadataTypography = useScaledTextRole("label");
  const projectIconSize = titleTypography.fontSize * 1.25 * fontScale;
  const machineIconSize = metadataTypography.fontSize * fontScale;
  // Android's nonlinear system text scaling can differ from the fontScale estimate.
  const [androidTitleLineHeight, setTitleLineHeight] = useState(
    titleTypography.lineHeight * fontScale,
  );
  const titleLineHeight =
    Platform.OS === "android" ? androidTitleLineHeight : titleTypography.lineHeight * fontScale;
  const dormant = useSwipeRowDormant(props.activationKey);
  const theme = useUniwindTheme();
  const sidebarPane = props.pane === "sidebar";
  const selected = props.selected ?? false;
  const rowAppearance = getThreadListRowAppearance(theme, sidebarPane, selected);
  const gt = useGT();
  const m = useMessages();
  const isDraft = pendingTask.kind === "draft";
  const deleteLabel = isDraft
    ? gt({ context: "verb, thread action" })`Discard`
    : gt({ context: "verb, thread action" })`Delete`;
  const handleDelete = useCallback(
    () => onDeletePendingTask(pendingTask),
    [onDeletePendingTask, pendingTask],
  );
  const deleteAction = useMemo(
    () => ({
      accessibilityLabel: isDraft
        ? gt`Discard ${{ title: pendingTask.title }}`
        : gt`Delete ${{ title: pendingTask.title }}`,
      destructive: true,
      icon: "trash" as const,
      label: deleteLabel,
      onPress: handleDelete,
    }),
    [deleteLabel, gt, handleDelete, isDraft, pendingTask.title],
  );
  const projectCwd = props.project?.workspaceRoot || null;
  // Drafts only; the reads are shared per-project atoms, and queued rows skip them.
  const projectDefaults = useNewTaskProjectDefaults(isDraft ? props.project : null);
  const draftDefaults = {
    canChooseWorkspace: !projectDefaults.isScratch,
    defaultMode: projectDefaults.defaultWorkspaceMode,
    defaultModeSettled: projectDefaults.defaultWorkspaceModeSettled,
  };
  const draftBranchRefs = useBranches({
    environmentId: pendingTask.environmentId,
    cwd:
      isDraft && pendingDraftBranchNeedsRefs(pendingTask.draft, draftDefaults) ? projectCwd : null,
  });
  const branch = isDraft
    ? resolvePendingDraftBranch({
        draft: pendingTask.draft,
        defaults: draftDefaults,
        isGitRepo: draftBranchRefs.data?.isRepo ?? true,
        branches: draftBranchRefs.data?.refs ?? [],
        projectCwd,
      })
    : pendingTask.branch;

  const handleMenuAction = useCallback(
    ({ nativeEvent }: { readonly nativeEvent: { readonly event: string } }) => {
      if (nativeEvent.event === "delete") onDeletePendingTask(pendingTask);
    },
    [onDeletePendingTask, pendingTask],
  );

  const folderRow = props.inProjectFolder === true;
  const titleTextInset = !folderRow && props.project ? projectIconSize + 8 : 0;
  // bottega: Apply shared host indicator policy on draft and unsent rows so transient connects stay quiet.
  const pendingEnvironmentIndicator = usePendingRowEnvironmentIndicator(
    pendingTask.environmentId,
    props.environmentAvailability,
  );
  const rowContent = (
    <>
      <View className="flex-row items-start gap-2">
        {!folderRow && props.project ? (
          <View className="justify-center" style={{ height: titleLineHeight }}>
            <ProjectFavicon
              environmentId={pendingTask.environmentId}
              faviconPath={props.project.faviconPath}
              projectIcon={props.project.projectIcon}
              size={projectIconSize}
              projectTitle={props.project.title}
              workspaceRoot={props.project.workspaceRoot}
              fallbackProjects={props.projectIconFallbacks ?? []}
            />
          </View>
        ) : null}
        <Text
          className={cn(
            "flex-1 font-t3-medium",
            folderRow ? "text-sm" : "text-base",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.foregroundClassName,
          )}
          numberOfLines={folderRow ? 1 : 2}
          onTextLayout={
            Platform.OS === "android"
              ? ({ nativeEvent }) => {
                  const firstLine = nativeEvent.lines[0];
                  if (firstLine && Math.abs(firstLine.height - titleLineHeight) > 0.5) {
                    setTitleLineHeight(firstLine.height);
                  }
                }
              : undefined
          }
        >
          {pendingTask.title}
        </Text>
        {isDraft ? (
          <View className="flex-row items-center gap-1" style={{ minHeight: titleLineHeight }}>
            <SymbolView
              name="square.and.pencil"
              size={13}
              tintColorClassName={
                selected
                  ? selectedThreadRowColors.iconTintClassName
                  : "accent-adaptive-amber-700-300"
              }
              type="monochrome"
              weight="semibold"
            />
            <Text
              className={cn(
                "text-xs font-t3-bold",
                selected
                  ? selectedThreadRowColors.foregroundClassName
                  : "text-adaptive-amber-700-300",
              )}
            >
              <T>Draft</T>
            </Text>
          </View>
        ) : null}
      </View>
      {!isDraft ? (
        <View className="mt-1" style={{ paddingLeft: titleTextInset }}>
          <Text
            className={cn(
              "text-xs",
              selected
                ? selectedThreadRowColors.foregroundClassName
                : rowAppearance.tertiaryForegroundClassName,
            )}
          >
            <T>Sends on reconnect</T>
          </Text>
        </View>
      ) : null}
      {/* bottega: Delegate pending row host subtitle and availability rendering to Bottega helper. */}
      {branch || props.environmentLabel || pendingEnvironmentIndicator ? (
        <View className="mt-1 flex-row items-center" style={{ paddingLeft: titleTextInset }}>
          <ThreadRowEnvironmentSubtitle
            branch={branch}
            environmentLabel={props.environmentLabel}
            environmentMachine={props.environmentMachine}
            availability={pendingEnvironmentIndicator}
            machineIconSize={machineIconSize}
            selected={selected}
            pane={props.pane}
            mutedForegroundClassName={rowAppearance.mutedForegroundClassName}
            tertiaryForegroundClassName={rowAppearance.tertiaryForegroundClassName}
            tertiaryIconTintClassName={rowAppearance.tertiaryIconTintClassName}
          />
        </View>
      ) : null}
    </>
  );

  return (
    <>
      {props.showPendingDivider ? (
        <ThreadListSectionDivider
          label={gt({ context: "section of tasks not yet sent" })`Unsent`}
          pane={props.pane}
        />
      ) : null}
      {/* Wrapped so the hint lands on the task, below any section divider. */}
      <View>
        <ThreadSwipeable
          dormant={dormant}
          threadKey={pendingTask.key}
          backgroundColor={rowAppearance.swipeBackgroundColor}
          containerStyle={rowAppearance.swipeContainerStyle}
          enableTrackpadSwipe
          fullSwipeAction="primary"
          fullSwipeWidth={props.fullSwipeWidth ?? windowWidth - 32}
          listAnimatesLayout
          onDelete={handleDelete}
          onSwipeableClose={props.onSwipeableClose}
          onSwipeableWillOpen={props.onSwipeableWillOpen}
          primaryAction={deleteAction}
          secondaryAction={null}
          resetKey={pendingTask.key}
          simultaneousWith={props.simultaneousSwipeGesture}
          threadTitle={pendingTask.title}
        >
          {() => (
            <Menu
              actions={(isDraft ? DRAFT_TASK_MENU_ACTIONS : PENDING_TASK_MENU_ACTIONS).map(
                (action) => ({
                  ...action,
                  title: m(action.title),
                }),
              )}
              onPressAction={handleMenuAction}
              shouldOpenOnLongPress
            >
              <RowPressable
                accessibilityHint={
                  isDraft
                    ? gt`Opens the draft in the new task composer. Swipe left to discard.`
                    : gt`Sends when the environment reconnects. Opens the task for editing. Swipe left to delete.`
                }
                // bottega: Include host connection availability in pending/draft accessible names.
                accessibilityLabel={
                  pendingEnvironmentIndicator
                    ? `${pendingTask.title}, ${threadRowConnectionLabel(pendingEnvironmentIndicator, gt)}`
                    : pendingTask.title
                }
                accessibilityRole="button"
                accessibilityState={{ selected: props.selected ?? false }}
                key={pendingTask.key}
                className={rowAppearance.className}
                interactionClassName={rowAppearance.interactionClassName}
                interactionOpacity={rowAppearance.interactionOpacity}
                onPress={() => onSelectPendingTask(pendingTask)}
                style={folderRow ? rowAppearance.style : rowAppearance.cardStyle}
              >
                {folderRow ? (
                  <View
                    className={PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME}
                    style={rowAppearance.projectFolderContentStyle}
                  >
                    {rowContent}
                  </View>
                ) : sidebarPane ? (
                  rowContent
                ) : (
                  <View>
                    {/* bottega: Apply shared phone horizontal insets so pending/draft icons align with project folders. */}
                    <View
                      className={THREAD_LIST_ROW_CONTENT_CLASS_NAME}
                      style={rowAppearance.contentStyle}
                    >
                      {rowContent}
                    </View>
                    {THREAD_LIST_ROW_DIVIDERS && props.showTrailingDivider !== false ? (
                      <View className="ml-5 h-px bg-border-subtle" />
                    ) : null}
                  </View>
                )}
              </RowPressable>
            </Menu>
          )}
        </ThreadSwipeable>
        {props.jumpHint ? <ThreadJumpHintBadge label={props.jumpHint} /> : null}
      </View>
    </>
  );
}, rowPropsEqual);

export const ThreadListRow = memo(function ThreadListRow(props: {
  readonly outline?: ThreadGroupRow | undefined;
  /** The last row under its group's heading: the connector ends here. */
  readonly groupEnd?: boolean;
  /** The group holds the selected thread, which brightens its connector. */
  readonly groupActive?: boolean;
  readonly thread: EnvironmentThreadShell;
  readonly variant: "card" | "slim";
  // bottega: Use the folder as the project label for its compact children.
  readonly inProjectFolder?: boolean | undefined;
  readonly hasQueuedMessages?: boolean;
  readonly snoozed?: boolean;
  readonly pinned?: boolean;
  readonly wokeAt: string | null;
  readonly snoozeWakeLabelText?: string;
  readonly timeLabel: string;
  /** The list's minute when this row last rendered; the row resolves later minutes itself. */
  readonly snoozePresetMinute: string | undefined;
  /** The thread's machine snooze presets resolved at `snoozePresetMinute`. */
  readonly resolvedSnoozePresets: ReadonlyArray<SnoozePreset> | undefined;
  readonly project: EnvironmentProject | null;
  readonly projectDisplayName?: string | null;
  /** Projects whose icons the row tries, in order, when its own checkout has none. */
  readonly projectIconFallbacks: ReadonlyArray<EnvironmentProject> | undefined;
  readonly providers: ReadonlyArray<ThreadListProvider> | undefined;
  readonly providerInstance: ThreadRowProviderInstance | null;
  readonly environmentLabel: string | null;
  readonly environmentMachine?: EnvironmentMachineKind;
  // bottega: Surface connecting/reconnecting/offline computer status on Home and sidebar thread rows.
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
  // bottega: Apply user-selected swipe actions from Appearance preferences.
  readonly threadSwipes?: ThreadSwipePreferences;
  readonly pane?: "screen" | "sidebar";
  readonly showTrailingDivider?: boolean;
  readonly selected?: boolean;
  readonly fullSwipeWidth?: number;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onOpenThreadPullRequests: (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => void;
  readonly onDeleteThread: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadOnBranch: (thread: EnvironmentThreadShell) => void;
  readonly onRenameThread: (thread: EnvironmentThreadShell) => void;
  readonly onRegenerateThreadTitle: (thread: EnvironmentThreadShell) => void;
  readonly onSettleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  // bottega: A letter is optional.
  readonly onSnoozeThread: (
    thread: EnvironmentThreadShell,
    snoozedUntil: string,
    snoozeNote?: string,
  ) => void;
  readonly onUnsnoozeThread: (thread: EnvironmentThreadShell) => void;
  readonly onUnsettleThread: (thread: EnvironmentThreadShell) => void;
  readonly onArchiveThread: (thread: EnvironmentThreadShell) => void;
  readonly onPinThread: (thread: EnvironmentThreadShell) => void;
  readonly onUnpinThread: (thread: EnvironmentThreadShell) => void;
  readonly onSetThreadAutoSettle: (thread: EnvironmentThreadShell, enabled: boolean) => void;
  readonly settlementSupported: boolean;
  readonly snoozeSupported: boolean;
  readonly snoozePresets: ReadonlyArray<SnoozePresetSetting> | undefined;
  readonly pinningSupported: boolean;
  readonly autoSettleOptOutSupported: boolean;
  readonly titleRegenerationSupported: boolean;
  readonly canOperateThread: boolean;
  readonly triageOnly: boolean;
  readonly canShareWithGuest: boolean;
  readonly canMoveThreads: boolean;
  /** The thread's machine has Thread groups on and this connection may change its threads. */
  readonly canGroupThreads?: boolean;
  /** The listed groups by name, for Add to group. */
  readonly threadGroups?: ReadonlyArray<ThreadGroup>;
  readonly reorderSupported?: boolean;
  readonly onMoveThread?: (
    thread: EnvironmentThreadShell,
    direction: ThreadMoveDestination,
  ) => void;
  readonly canMoveUp?: boolean;
  readonly canMoveDown?: boolean;
  readonly onSwipeableWillOpen: (methods: SwipeableMethods) => void;
  readonly onSwipeableClose: (methods: SwipeableMethods) => void;
  readonly activationKey?: string;
  readonly searchMatch?: EnvironmentThreadSearchMatch;
  readonly searchQuery?: string;
  readonly simultaneousSwipeGesture?: ComponentProps<typeof ThreadSwipeable>["simultaneousWith"];
}) {
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const titleTypography = useScaledTextRole("body");
  const metadataTypography = useScaledTextRole("label");
  const projectIconSize = titleTypography.fontSize * 1.25 * fontScale;
  const machineIconSize = metadataTypography.fontSize * fontScale;
  // Android's nonlinear system text scaling can differ from the fontScale estimate.
  const [androidTitleLineHeight, setTitleLineHeight] = useState(
    titleTypography.lineHeight * fontScale,
  );
  const titleLineHeight =
    Platform.OS === "android" ? androidTitleLineHeight : titleTypography.lineHeight * fontScale;
  const gt = useGT();
  const m = useMessages();
  const {
    thread,
    variant,
    onSelectThread,
    onOpenThreadPullRequests,
    onDeleteThread,
    onRenameThread,
    onRegenerateThreadTitle,
    onNewThreadOnBranch,
    onSettleThread,
    onSnoozeThread,
    onUnsnoozeThread,
    onUnsettleThread,
    onArchiveThread,
    onPinThread,
    onUnpinThread,
    onSetThreadAutoSettle,
    onMoveThread,
  } = props;
  const snoozedRow = props.snoozed === true;
  const pinnedRow = props.pinned === true;
  const dormant = useSwipeRowDormant(props.activationKey);

  const selectThread = () => onSelectThread(thread);
  const providerIconUrl = props.providers?.find(
    (candidate) =>
      candidate.instanceId ===
      (thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId),
  )?.iconUrl;
  const providerStack = resolveThreadListProviderStack(thread, props.providers);

  const providerInstance = props.providerInstance;
  const providerNameLabel = providerInstance
    ? providerInstanceNameLabel({
        provider: providerInstance.driverKind,
        iconUrl: providerIconUrl,
        displayName: providerInstance.displayName,
        showBadge: providerInstance.showBadge,
      })
    : null;
  // bottega: Hide the badge and its accessibility action together.
  const pr = useThreadPr(thread, !isHidden("pull-requests"));
  const prBadgeLabel = pr ? resolveThreadPrBadgeAction(pr, m).accessibilityLabel : null;
  const handleOpenPullRequests = useCallback(() => {
    if (pr) onOpenThreadPullRequests(thread, pr);
  }, [onOpenThreadPullRequests, pr, thread]);

  const theme = useUniwindTheme();
  const sidebarPane = props.pane === "sidebar";
  const selected = props.selected === true;
  const grouped = props.outline !== undefined;
  const rowAppearance = getThreadListRowAppearance(theme, sidebarPane, selected);

  const swipeContainerStyle =
    grouped && rowAppearance.swipeContainerStyle
      ? { ...rowAppearance.swipeContainerStyle, marginVertical: 0 }
      : rowAppearance.swipeContainerStyle;

  const rawStatus = resolveThreadListStatus(thread);
  // bottega: Resolve offline/approval, 180ms-delayed syncing, and normal row presentation in one hook.
  const { status, suppressUnseenCompletion, syncDimmed, pendingSync, environmentIndicator } =
    useThreadRowSyncPresentation({
      thread,
      variant,
      environmentAvailability: props.environmentAvailability,
    });
  let statusEntry = STATUS_LABEL_BY_STATUS[status];
  // bottega: A row pinned offline by a host whose remote control is off or paused names the real state.
  const remoteControlLabel = remoteControlRowLabel(status, props.environmentAvailability);
  if (remoteControlLabel !== null) {
    statusEntry = {
      ...STATUS_LABEL_BY_STATUS.offline!,
      label: remoteControlLabel,
    };
  }
  if (status === "ready" && props.wokeAt !== null) {
    statusEntry = WOKE_STATUS_LABEL;
  } else if (status === "ready" && threadHasUnseenCompletion(thread) && !suppressUnseenCompletion) {
    // A completion read from rows that are still checking in can be old news.
    statusEntry = DONE_STATUS_LABEL;
  } else if (status === "working" && statusEntry && thread.goal?.status === "active") {
    statusEntry = {
      ...statusEntry,
      label: msg({ context: "thread status, working toward a goal" })`Goal`,
    };
  }
  const statusLabel = statusEntry && {
    ...statusEntry,
    label: statusEntry.label === null ? null : m(statusEntry.label),
  };
  const recede = shouldRecedeThreadRow({ status, selected });
  const isRegeneratingTitle = thread.titleRegeneration != null;
  // List items keep marked text so they stay the same objects across a language switch.
  const timeLabel = pendingSync ? gt`Waiting to sync` : props.timeLabel && m(props.timeLabel);
  const snoozeWakeLabelText =
    props.snoozeWakeLabelText === undefined ? undefined : m(props.snoozeWakeLabelText);
  const hostPressure = useThreadHostPressureNote(thread.environmentId, thread.id);
  const baseAccessibilityLabel = threadListRowAccessibilityLabel(
    {
      title: thread.title,
      variant,
      // Working and waiting rows show only an icon and a duration, so name them for speech.
      statusLabel:
        statusLabel &&
        (statusLabel.label ??
          (status === "waiting"
            ? gt({ context: "thread status" })`Waiting`
            : gt({ context: "thread status" })`Working`)),
      timeLabel,
      snoozeWakeLabel: snoozedRow && !pendingSync ? snoozeWakeLabelText : undefined,
      providerNameLabel,
      hasQueuedMessages: props.hasQueuedMessages === true,
      regeneratingTitle: isRegeneratingTitle,
    },
    m,
  );
  const rowAccessibilityLabel = [
    baseAccessibilityLabel,
    environmentIndicator ? threadRowConnectionLabel(environmentIndicator, gt) : null,
    hostPressure === null ? null : hostPressure.title,
  ]
    .filter((part): part is string => part !== null)
    .join(", ");

  const markThreadUnread = useAtomCommand(threadEnvironment.markUnread, { reportFailure: false });
  // VoiceOver cannot focus buttons inside the accessible row.
  const rowAccessibilityActions = useMemo(
    () => [
      ...(prBadgeLabel ? [{ name: "openPullRequests", label: prBadgeLabel }] : []),
      ...(hostPressure ? [{ name: "hostPressure", label: hostPressure.title }] : []),
    ],
    [hostPressure, prBadgeLabel],
  );

  const handleDelete = useCallback(() => onDeleteThread(thread), [onDeleteThread, thread]);
  const handleRename = useCallback(() => onRenameThread(thread), [onRenameThread, thread]);
  const { canOperateThread, triageOnly, canShareWithGuest } = props;
  const canContinueElsewhere = props.canMoveThreads && threadCanStartHandoff(thread.handoff);
  const canMoveWorkspace =
    useCanMoveThreadWorkspace(thread.environmentId) &&
    threadCanChangeProject(thread) &&
    thread.archivedAt === null;
  const navigation = useNavigation();
  const handleRegenerateTitle = useCallback(
    () => onRegenerateThreadTitle(thread),
    [onRegenerateThreadTitle, thread],
  );
  const handleSettle = useCallback(() => onSettleThread(thread), [onSettleThread, thread]);
  const rowIdentity = `${thread.environmentId}:${thread.id}`;
  const handleUnsnooze = useCallback(() => onUnsnoozeThread(thread), [onUnsnoozeThread, thread]);
  const handleUnsettle = useCallback(() => onUnsettleThread(thread), [onUnsettleThread, thread]);
  const handlePin = useCallback(() => onPinThread(thread), [onPinThread, thread]);
  const handleUnpin = useCallback(() => onUnpinThread(thread), [onUnpinThread, thread]);
  const handleSetAutoSettle = useCallback(
    (enabled: boolean) => onSetThreadAutoSettle(thread, enabled),
    [onSetThreadAutoSettle, thread],
  );
  const handleMoveUp = useCallback(() => onMoveThread?.(thread, "up"), [onMoveThread, thread]);
  const handleMoveDown = useCallback(() => onMoveThread?.(thread, "down"), [onMoveThread, thread]);
  const handleArchive = useCallback(() => onArchiveThread(thread), [onArchiveThread, thread]);

  const canUnsettle = variant === "slim";
  // The gate's only time-dependent edge is the queued-turn grace window, so its
  // expiry is known without a clock: evaluate at the message's own timestamp.
  // A gate held by runtime status has no expiry, and no clock tick opens it.
  const snoozeGateExpiryMs = props.snoozeSupported
    ? resolveThreadListSnoozeGateExpiryMs(thread, { now: thread.latestUserMessageAt ?? "" })
    : null;
  // The window is inclusive, so wake just past it.
  const snoozeGateNowMs = useNowAfter(snoozeGateExpiryMs === null ? null : snoozeGateExpiryMs + 1);
  const snoozeGateNow = new Date(snoozeGateNowMs).toISOString();
  const swipeActions = resolveThreadListSwipeActions({
    variant,
    settlementSupported: props.settlementSupported,
    snoozeSupported: props.snoozeSupported,
    snoozable: canSnooze(thread, { now: snoozeGateNow }),
    snoozed: snoozedRow,
  });
  // bottega: A recycled row must never inherit another thread's draft.
  const { open: openSnooze, sheet: snoozeSheet } = useMobileSnooze(
    swipeActions.secondary === "snooze" ? rowIdentity : null,
  );
  const reorderMenuItems = useMemo<MenuAction[]>(
    () =>
      props.reorderSupported === true
        ? [
            { id: "arrange", title: gt`Arrange threads…`, image: "line.3.horizontal" },
            {
              id: "move-up",
              title: gt`Move up`,
              image: "arrow.up",
              attributes: { disabled: props.canMoveUp !== true },
            } satisfies MenuAction,
            {
              id: "move-down",
              title: gt`Move down`,
              image: "arrow.down",
              attributes: { disabled: props.canMoveDown !== true },
            } satisfies MenuAction,
          ]
        : [],
    [gt, props.canMoveDown, props.canMoveUp, props.reorderSupported],
  );
  const pinMenuItems = useMemo<MenuAction[]>(
    () =>
      props.pinningSupported
        ? [
            thread.pinnedAt != null
              ? {
                  id: "unpin",
                  title: gt({ context: "verb, thread action" })`Unpin`,
                  image: "pin.slash",
                }
              : { id: "pin", title: gt({ context: "verb, thread action" })`Pin`, image: "pin" },
          ]
        : [],
    [gt, props.pinningSupported, thread.pinnedAt],
  );
  const autoSettleMenuItems = useMemo<MenuAction[]>(
    () =>
      props.autoSettleOptOutSupported
        ? [
            {
              id: "auto-settle",
              title: gt`Auto-settle behavior`,
              image: "timer",
              subactions: [
                {
                  id: "auto-settle:enabled",
                  title: gt`Follow settings`,
                  state: thread.autoSettleDisabledAt == null ? "on" : "off",
                },
                {
                  id: "auto-settle:disabled",
                  title: gt({ context: "never auto-settle this thread" })`Never`,
                  state: thread.autoSettleDisabledAt == null ? "off" : "on",
                },
              ],
            } satisfies MenuAction,
          ]
        : [],
    [gt, props.autoSettleOptOutSupported, thread.autoSettleDisabledAt],
  );
  const canTurnIntoProject = canTurnThreadIntoProject(thread);
  const groupMenuItems = useMemo<MenuAction[]>(() => {
    if (props.canGroupThreads !== true) return [];
    const joinable = (props.threadGroups ?? []).filter((group) => group.id !== thread.group?.id);
    const grouped = thread.group != null;
    // iOS menus hold three levels, so a grouped thread's moves and removal share one submenu.
    if (grouped && Platform.OS === "ios") {
      return [
        {
          id: "group-menu",
          title: gt({ context: "submenu, a thread's group actions" })`Group`,
          image: "list.bullet.indent",
          subactions: [
            ...joinable.map((group) => ({ id: `group:join:${group.id}`, title: group.name })),
            { id: "group:new", title: gt`New group…`, image: "plus" },
            { id: "group:remove", title: gt`Remove from group`, image: "minus" },
          ],
        },
      ];
    }
    const title = grouped
      ? gt({ context: "submenu, moves a thread into another thread group" })`Move to group`
      : gt({ context: "submenu, adds a thread to a thread group" })`Add to group`;
    return [
      joinable.length === 0
        ? { id: "group:new", title: `${title}…`, image: "list.bullet.indent" }
        : {
            id: "group-menu",
            title,
            image: "list.bullet.indent",
            subactions: [
              ...joinable.map((group) => ({ id: `group:join:${group.id}`, title: group.name })),
              { id: "group:new", title: gt`New group…`, image: "plus" },
            ],
          },
      ...(grouped ? [{ id: "group:remove", title: gt`Remove from group`, image: "minus" }] : []),
    ];
  }, [gt, props.canGroupThreads, props.threadGroups, thread.group]);
  const canMarkUnread = canMarkThreadUnread(thread);
  const titleMenuItems = useMemo<MenuAction[]>(
    () => [
      {
        id: "rename",
        title: gt({ context: "verb, thread action" })`Rename`,
        image: "square.and.pencil",
      },
      ...buildThreadTitleRegenerationMenuItems(
        {
          supported: props.titleRegenerationSupported,
          isRegenerating: isRegeneratingTitle,
        },
        m,
      ),
      ...(canMarkUnread
        ? [{ id: "mark-unread", title: gt`Mark unread`, image: "envelope.badge" }]
        : []),
      ...(canTurnIntoProject
        ? [
            {
              id: "turn-into-project",
              title: gt`Turn into project`,
              image: "folder.badge.plus",
              attributes: { disabled: !threadCanArchive(thread.runtime) },
            } satisfies MenuAction,
          ]
        : []),
    ],
    [
      canMarkUnread,
      canTurnIntoProject,
      gt,
      m,
      props.titleRegenerationSupported,
      thread.runtime,
      isRegeneratingTitle,
    ],
  );
  const menuActions = useMemo<MenuAction[]>(() => {
    const nested = Platform.OS === "ios";
    const localized = (action: UnresolvedMenuAction): MenuAction => ({
      ...action,
      title: m(action.title),
    });
    const direct: MenuAction[] = [
      // bottega: Keep the direct pull request action reachable from slim row menus without adding a second row line.
      ...(variant === "slim" && pr && prBadgeLabel
        ? [
            {
              id: "open-pull-requests",
              title: prBadgeLabel,
              image: PullRequestGlyph.pullRequest,
            },
          ]
        : []),
      ...(thread.branch
        ? [
            {
              id: "new-thread-on-branch",
              title: getThreadListNewBranchMenuTitle(thread.branch, m),
              image: "square.and.pencil",
            },
          ]
        : []),
      { id: "copy-thread", title: gt`Copy thread`, image: "text.bubble" },
      { id: "copy-thread-id", title: gt`Copy thread ID`, image: "doc.on.doc" },
      ...(canShareWithGuest
        ? [{ id: "share-guest", title: gt`Share with guest`, image: "person.badge.plus" }]
        : []),
      ...(canMoveWorkspace
        ? [
            {
              id: "move-workspace",
              title: gt`Move to project…`,
              image: "folder",
              attributes: { disabled: !threadCanArchive(thread.runtime) },
            } satisfies MenuAction,
          ]
        : []),
      ...(canContinueElsewhere
        ? [
            {
              id: "continue-elsewhere",
              title: gt`Continue on another machine`,
              image: "arrow.up.right",
              // The server refuses a move while a turn runs.
              attributes: { disabled: !threadCanArchive(thread.runtime) },
            } satisfies MenuAction,
          ]
        : []),
    ];
    if (snoozedRow) {
      return layoutThreadListRowMenuActions(
        {
          nested,
          direct: [...direct, localized(SNOOZED_MENU_ACTIONS[0]!)],
          reorder: [],
          pin: [],
          secondary: [
            ...groupMenuItems,
            ...titleMenuItems,
            ...autoSettleMenuItems,
            localized(LEGACY_MENU_ACTIONS[0]!),
            localized(SNOOZED_MENU_ACTIONS[1]!),
          ],
        },
        m,
      );
    }
    if (!props.settlementSupported) {
      return layoutThreadListRowMenuActions(
        {
          nested,
          direct: [...direct, localized(LEGACY_MENU_ACTIONS[0]!)],
          reorder: reorderMenuItems,
          pin: pinMenuItems,
          secondary: [...groupMenuItems, ...titleMenuItems, localized(LEGACY_MENU_ACTIONS[1]!)],
        },
        m,
      );
    }
    if (canUnsettle) {
      return layoutThreadListRowMenuActions(
        {
          nested,
          direct: [...direct, localized(SLIM_MENU_ACTIONS[0]!)],
          reorder: reorderMenuItems.filter(
            (action) => action.id !== "move-up" && action.id !== "move-down",
          ),
          pin: pinMenuItems,
          secondary: [
            ...groupMenuItems,
            ...titleMenuItems,
            ...autoSettleMenuItems,
            localized(LEGACY_MENU_ACTIONS[0]!),
            localized(SLIM_MENU_ACTIONS[1]!),
          ],
        },
        m,
      );
    }
    return layoutThreadListRowMenuActions(
      {
        nested,
        direct: [
          ...direct,
          localized(CARD_MENU_ACTIONS[0]!),
          ...(swipeActions.secondary === "snooze"
            ? [
                {
                  id: "snooze",
                  title: gt({ context: "verb, thread action" })`Snooze`,
                  image: "clock",
                },
              ]
            : []),
        ],
        reorder: reorderMenuItems,
        pin: pinMenuItems,
        secondary: [
          ...groupMenuItems,
          ...titleMenuItems,
          ...autoSettleMenuItems,
          localized(LEGACY_MENU_ACTIONS[0]!),
          localized(CARD_MENU_ACTIONS[1]!),
        ],
      },
      m,
    );
  }, [
    autoSettleMenuItems,
    canShareWithGuest,
    canContinueElsewhere,
    canMoveWorkspace,
    groupMenuItems,
    thread.runtime,
    canUnsettle,
    pinMenuItems,
    pr,
    prBadgeLabel,
    props.settlementSupported,
    reorderMenuItems,
    snoozedRow,
    gt,
    m,
    swipeActions.secondary,
    thread.branch,
    titleMenuItems,
    variant,
  ]);
  const handleMenuAction = useCallback(
    ({ nativeEvent }: { readonly nativeEvent: { readonly event: string } }) => {
      // bottega: Open the thread's pull request sheet from slim row menus.
      if (nativeEvent.event === "open-pull-requests") handleOpenPullRequests();
      if (nativeEvent.event === "new-thread-on-branch") onNewThreadOnBranch(thread);
      if (nativeEvent.event === "group:new") addThreadToNewGroup(thread, m);
      if (nativeEvent.event === "group:remove") removeThreadFromGroup(thread, m);
      if (nativeEvent.event.startsWith("group:join:")) {
        const id = nativeEvent.event.slice("group:join:".length);
        joinThreadGroup(thread, id, m);
      }
      if (nativeEvent.event === "settle") handleSettle();
      if (nativeEvent.event === "unsettle") handleUnsettle();
      if (nativeEvent.event === "unsnooze") handleUnsnooze();
      if (nativeEvent.event === "pin") handlePin();
      if (nativeEvent.event === "unpin") handleUnpin();
      if (nativeEvent.event === "auto-settle:enabled") handleSetAutoSettle(true);
      if (nativeEvent.event === "auto-settle:disabled") handleSetAutoSettle(false);
      if (nativeEvent.event === "arrange") appAtomRegistry.set(threadArrangementOpenAtom, true);
      if (nativeEvent.event === "move-up") handleMoveUp();
      if (nativeEvent.event === "move-down") handleMoveDown();
      if (nativeEvent.event === "archive") handleArchive();
      if (nativeEvent.event === "rename") handleRename();
      if (nativeEvent.event === "regenerate-title") handleRegenerateTitle();
      if (nativeEvent.event === "turn-into-project") void turnThreadIntoProject(thread);
      if (nativeEvent.event === "mark-unread") {
        void markThreadUnread({
          environmentId: thread.environmentId,
          input: { threadId: thread.id },
        }).then((result) => {
          if (result._tag === "Success") return;
          const error = squashAtomCommandFailure(result);
          Dialog.alert(
            m(msg("Could not mark thread unread")),
            (error instanceof Error ? errorDisplayMessage(error, m) : null) ??
              m(msg("The thread could not be marked unread.")),
          );
        });
      }
      if (nativeEvent.event === "copy-thread") {
        const target = threadChipCopyTarget(
          { environmentId: thread.environmentId, threadId: thread.id },
          thread.title,
          undefined,
          m,
        );
        void copyThreadReference(target).then((didCopy) => {
          if (!didCopy) Dialog.alert(target.failureTitle, gt`Try copying this thread again.`);
        });
      }
      if (nativeEvent.event === "copy-thread-id") {
        copyTextWithHaptic(thread.id, { target: "thread-id" });
      }
      if (nativeEvent.event === "share-guest") {
        navigation.navigate("ThreadGuestShare", {
          environmentId: thread.environmentId,
          threadId: thread.id,
        });
      }
      if (nativeEvent.event === "move-workspace") {
        navigation.navigate("ThreadWorkspace", {
          environmentId: thread.environmentId,
          threadId: thread.id,
          mode: "project",
        });
      }
      if (nativeEvent.event === "continue-elsewhere") {
        navigation.navigate("ThreadHandoff", {
          environmentId: thread.environmentId,
          threadId: thread.id,
        });
      }
      if (nativeEvent.event === "delete") handleDelete();
      // bottega: A time and its envelope have distinct actions in the sheet.
      if (nativeEvent.event === "snooze") openSnooze();
    },
    [
      gt,
      m,
      onNewThreadOnBranch,
      thread,
      navigation,
      handleArchive,
      handleDelete,
      handleRegenerateTitle,
      handleRename,
      handleMoveDown,
      handleMoveUp,
      handleOpenPullRequests,
      handlePin,
      handleSettle,
      openSnooze,
      handleSetAutoSettle,
      handleUnpin,
      handleUnsettle,
      handleUnsnooze,
      markThreadUnread,
    ],
  );
  const defaultAction = useMemo(() => {
    if (swipeActions.primary === "archive") {
      return {
        accessibilityLabel: gt`Archive ${{ title: thread.title }}`,
        icon: "archivebox" as const,
        label: gt({ context: "verb, thread action" })`Archive`,
        swipeHint: gt`Opens the thread. Swipe left to archive.`,
        swipeSnoozeHint: gt`Opens the thread. Swipe left for archive and snooze actions.`,
        onPress: handleArchive,
      };
    }
    if (swipeActions.primary === "unsnooze") {
      return {
        accessibilityLabel: gt`Wake ${{ title: thread.title }} now`,
        icon: "clock" as const,
        label: gt({ context: "verb, thread action" })`Wake`,
        swipeHint: gt`Opens the thread. Swipe left to wake.`,
        swipeSnoozeHint: gt`Opens the thread. Swipe left for wake and snooze actions.`,
        onPress: handleUnsnooze,
      };
    }
    return swipeActions.primary === "unsettle"
      ? {
          accessibilityLabel: gt`Un-settle ${{ title: thread.title }}`,
          icon: "arrow.uturn.backward" as const,
          label: gt({ context: "verb, thread action" })`Un-settle`,
          swipeHint: gt`Opens the thread. Swipe left to un-settle.`,
          swipeSnoozeHint: gt`Opens the thread. Swipe left for un-settle and snooze actions.`,
          onPress: handleUnsettle,
        }
      : {
          accessibilityLabel: gt`Settle ${{ title: thread.title }}`,
          icon: "checkmark" as const,
          label: gt({ context: "verb, thread action" })`Settle`,
          swipeHint: gt`Opens the thread. Swipe left to settle.`,
          swipeSnoozeHint: gt`Opens the thread. Swipe left for settle and snooze actions.`,
          onPress: handleSettle,
        };
  }, [
    gt,
    handleArchive,
    handleSettle,
    handleUnsettle,
    handleUnsnooze,
    swipeActions.primary,
    thread.title,
  ]);
  const canUseMenu =
    canOperateThread || (triageOnly && TRIAGE_MENU_ACTION_IDS.has(swipeActions.primary));
  // bottega: Resolve customized swipe buttons, VoiceOver hint, and drag-safe press handlers.
  const swipe = useThreadRowSwipeActions({
    canOperateThread,
    canUseMenu,
    defaultAction,
    onMenuAction: handleMenuAction,
    onSelectThread: selectThread,
    pinningSupported: props.pinningSupported,
    rowIdentity,
    swipeActions,
    thread,
    threadSwipes: props.threadSwipes,
  });

  const projectIconFallbacks = props.projectIconFallbacks ?? [];
  // bottega: Android lists the project and status above the thread title and provider.
  // bottega: Both platforms use compact rows beside the detail pane.
  // bottega: A folder supplies the project label for all its children.
  const folderRow = props.inProjectFolder === true;
  const standaloneCard = !sidebarPane && !folderRow;
  const titleTextInset = standaloneCard && props.project ? projectIconSize + 8 : 0;
  const threadError =
    rawStatus === "failed" || rawStatus === "limited" ? thread.runtime?.lastError : undefined;
  const rowStatus = (
    <View
      className="flex-row items-center gap-1.5"
      style={{ minHeight: sidebarPane ? 17 : titleLineHeight }}
    >
      {props.hasQueuedMessages ? <QueuedMessageIcon selected={selected} /> : null}
      {pinnedRow ? (
        <SymbolView
          name="pin"
          size={11}
          tintColorClassName={rowAppearance.mutedIconTintClassName}
          type="monochrome"
        />
      ) : null}
      {hostPressure ? (
        <ThreadHostPressureIcon
          note={hostPressure}
          tintColorClassName={
            selected ? selectedThreadRowColors.iconTintClassName : "accent-warning-foreground"
          }
        />
      ) : null}
      {statusLabel ? (
        <View className="flex-row items-center gap-1">
          <SymbolView
            name={statusLabel.icon}
            size={statusLabel.icon === "alarm.fill" ? WOKE_ICON_SIZE : STATUS_ICON_SIZE}
            tintColorClassName={
              selected ? selectedThreadRowColors.iconTintClassName : statusLabel.iconTintClassName
            }
            type="monochrome"
            weight="semibold"
          />
          <Text
            className={cn(
              "text-xs font-t3-bold",
              selected ? selectedThreadRowColors.foregroundClassName : statusLabel.className,
            )}
          >
            {statusLabel.label}
            {status === "working" ? (
              <ThreadListDuration
                environmentId={thread.environmentId}
                startedAt={resolveThreadWorkingStartedAt(thread)}
                leadingSpace={statusLabel.label !== null}
              />
            ) : status === "waiting" ? (
              <ThreadListDuration
                environmentId={thread.environmentId}
                startedAt={thread.latestRun?.completedAt ?? null}
                leadingSpace={statusLabel.label !== null}
              />
            ) : null}
          </Text>
        </View>
      ) : (
        <Text
          className={cn(
            "text-xs tabular-nums",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.tertiaryForegroundClassName,
          )}
        >
          {sidebarPane && snoozedRow && snoozeWakeLabelText !== undefined
            ? snoozeWakeLabelText
            : timeLabel}
        </Text>
      )}
    </View>
  );
  const providerIndicator = providerInstance ? (
    <View className="flex-row items-center">
      {providerStack.slice(0, -1).map((provider) => (
        // Clipped, not covered: the next logo starts 6px in, and a clip holds on any row
        // background, including the hover one.
        <View key={provider.instanceId} className="mr-px w-[5px] overflow-hidden opacity-30">
          <ProviderIcon provider={provider.driver} iconUrl={provider.iconUrl} size={12} />
        </View>
      ))}
      <ProviderInstanceIcon
        iconUrl={providerIconUrl}
        provider={providerInstance.driverKind}
        size={14}
        displayName={providerInstance.displayName}
        accentColor={providerInstance.accentColor}
        showBadge={providerInstance.showBadge}
        surfaceColor={rowAppearance.providerIconSurfaceColor}
      />
      {providerNameLabel && !sidebarPane ? (
        <Text
          className={cn(
            "ml-1.5 text-xs",
            selected
              ? selectedThreadRowColors.mutedForegroundClassName
              : rowAppearance.tertiaryForegroundClassName,
          )}
          ellipsizeMode="middle"
          numberOfLines={1}
          style={{ maxWidth: 140 }}
        >
          {providerNameLabel}
        </Text>
      ) : null}
    </View>
  ) : null;
  const projectIcon = props.project ? (
    <View className="justify-center" style={{ height: sidebarPane ? 17 : titleLineHeight }}>
      <ProjectFavicon
        environmentId={thread.environmentId}
        faviconPath={props.project.faviconPath}
        projectIcon={props.project.projectIcon}
        size={sidebarPane ? 16 : projectIconSize}
        projectTitle={props.project.title}
        workspaceRoot={props.project.workspaceRoot}
        fallbackProjects={projectIconFallbacks}
      />
    </View>
  ) : null;
  const cardContent = (
    <>
      {sidebarPane && !folderRow ? (
        <View className="flex-row items-center gap-1.5">
          {projectIcon}
          <Text
            className={cn(
              "flex-1 text-xs",
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.mutedForegroundClassName,
            )}
            numberOfLines={1}
          >
            {props.projectDisplayName ?? props.project?.title}
          </Text>
          {rowStatus}
        </View>
      ) : null}
      <View
        className={cn(
          "flex-row gap-2",
          folderRow ? "items-center" : sidebarPane ? "mt-0.5 items-center" : "items-start",
        )}
      >
        {standaloneCard ? projectIcon : null}
        <Text
          className={cn(
            sidebarPane || folderRow ? "flex-1 text-sm" : "flex-1 text-base",
            !recede && "font-t3-medium",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.foregroundClassName,
            isRegeneratingTitle && "opacity-55",
          )}
          numberOfLines={sidebarPane || folderRow ? 1 : 2}
          onTextLayout={
            Platform.OS === "android" && standaloneCard
              ? ({ nativeEvent }) => {
                  const firstLine = nativeEvent.lines[0];
                  if (firstLine && Math.abs(firstLine.height - titleLineHeight) > 0.5) {
                    setTitleLineHeight(firstLine.height);
                  }
                }
              : undefined
          }
        >
          {thread.title}
        </Text>
        {sidebarPane && !folderRow ? providerIndicator : rowStatus}
      </View>
      {props.searchMatch ? (
        <View className="mt-1" style={{ paddingLeft: titleTextInset }}>
          <ThreadSearchMatchExcerpt
            sidebar={sidebarPane}
            match={props.searchMatch}
            query={props.searchQuery ?? ""}
            selected={selected}
          />
        </View>
      ) : null}
      {/* bottega: Surface connecting/offline computer status in the metadata row alongside the computer subtitle. */}
      {standaloneCard || props.environmentLabel || environmentIndicator || threadError || pr ? (
        <View className="mt-1 flex-row items-center gap-2" style={{ paddingLeft: titleTextInset }}>
          {threadError ? (
            <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
              <Text
                className={cn(
                  "min-w-0 shrink text-xs",
                  selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : status === "limited"
                      ? "text-warning-foreground"
                      : "text-danger-foreground",
                )}
                numberOfLines={1}
              >
                {threadError}
              </Text>
              {environmentIndicator ? (
                <ThreadRowConnectionIndicator
                  availability={environmentIndicator}
                  selected={selected}
                  pane={props.pane}
                />
              ) : null}
            </View>
          ) : (
            <ThreadRowEnvironmentSubtitle
              environmentLabel={props.environmentLabel}
              environmentMachine={props.environmentMachine}
              availability={environmentIndicator}
              machineIconSize={machineIconSize}
              selected={selected}
              pane={props.pane}
              mutedForegroundClassName={rowAppearance.mutedForegroundClassName}
              tertiaryForegroundClassName={rowAppearance.tertiaryForegroundClassName}
              tertiaryIconTintClassName={rowAppearance.tertiaryIconTintClassName}
            />
          )}
          {pr ? (
            <Pressable
              // Padding cancelled by negative margin grows the touch target into
              // the row padding without moving the badge.
              className="-m-2.5 flex-row items-center gap-1 p-2.5"
              accessibilityRole="button"
              accessibilityLabel={prBadgeLabel ?? undefined}
              onPress={handleOpenPullRequests}
              // Handle long-press so opening the iOS row menu cannot also open the PR on release.
              onLongPress={() => undefined}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <SymbolView
                name={
                  pr.kind === "stack"
                    ? PullRequestGlyph.stack
                    : pr.state === null
                      ? PullRequestGlyph.pullRequest
                      : pullRequestStatus({ state: pr.state, isDraft: pr.isDraft }, m).icon
                }
                size={12}
                tintColorClassName={
                  pr.state === null || pr.isDraft
                    ? rowAppearance.mutedIconTintClassName
                    : pr.state === "open"
                      ? "accent-adaptive-emerald-600-400"
                      : pr.state === "closed"
                        ? "accent-adaptive-rose-600-400"
                        : "accent-adaptive-violet-600-400"
                }
              />
              <Text
                accessibilityLabel={pr.accessibilityLabel}
                className={cn("font-mono text-xs", pr.textClassName)}
              >
                {pr.label}
              </Text>
            </Pressable>
          ) : null}
          {!sidebarPane ? providerIndicator : null}
        </View>
      ) : null}
    </>
  );

  // Keep one View around cardContent so sync/busy opacity changes do not remount its subtree mid-tap.
  const dimmedCardContent = (
    <View style={recede ? FADED_CARD_STYLE : syncDimmed ? SYNC_DIMMED_STYLE : undefined}>
      {cardContent}
    </View>
  );

  const fadedCardContent = props.outline ? (
    <View>
      <View className="pl-2" style={{ marginLeft: sidebarPane ? 16 : projectIconSize }}>
        {dimmedCardContent}
        {snoozedRow && snoozeWakeLabelText ? (
          <Text
            className={cn(
              "text-xs",
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.tertiaryForegroundClassName,
            )}
          >
            {snoozeWakeLabelText}
          </Text>
        ) : null}
      </View>
    </View>
  ) : (
    dimmedCardContent
  );

  const rowContent = (close: () => void) =>
    // bottega: Settled and snoozed threads use the same slim row layout across phone and sidebar panes.
    variant !== "slim" || Boolean(props.outline) ? (
      <RowPressable
        key={`${thread.environmentId}:${thread.id}`}
        interactionClassName={rowAppearance.interactionClassName}
        interactionOpacity={rowAppearance.interactionOpacity}
        className={cn(
          rowAppearance.className,
          grouped && "min-h-[44px] justify-center android:min-h-[48px]",
        )}
        accessibilityHint={swipe.accessibilityHint}
        accessibilityLabel={rowAccessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityActions={rowAccessibilityActions}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "openPullRequests") handleOpenPullRequests();
          if (event.nativeEvent.actionName === "hostPressure" && hostPressure) {
            showThreadHostPressureNote(hostPressure);
          }
        }}
        {...swipe.rowPress(close)}
        style={folderRow ? rowAppearance.style : rowAppearance.cardStyle}
      >
        {props.outline?.color ? (
          <ThreadGroupTint color={props.outline.color} end={props.groupEnd === true} />
        ) : null}
        {grouped ? (
          <ThreadGroupRail
            end={props.groupEnd === true}
            active={props.groupActive === true}
            sidebarPane={sidebarPane}
          />
        ) : null}
        {/* bottega: Project rows keep the thread status and all existing press and swipe actions. */}
        {folderRow ? (
          <View
            className={PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME}
            style={rowAppearance.projectFolderContentStyle}
          >
            {fadedCardContent}
          </View>
        ) : sidebarPane ? (
          fadedCardContent
        ) : (
          <View>
            {/* bottega: Apply shared phone horizontal insets so pinned and standalone icons align with project folders. */}
            <View className={THREAD_LIST_ROW_CONTENT_CLASS_NAME} style={rowAppearance.contentStyle}>
              {fadedCardContent}
            </View>
            {THREAD_LIST_ROW_DIVIDERS && props.showTrailingDivider !== false ? (
              grouped && !props.groupEnd ? (
                <View className="ml-7">
                  <View className="h-px bg-border-subtle" style={{ marginLeft: projectIconSize }} />
                </View>
              ) : (
                <View className="ml-5 h-px bg-border-subtle" />
              )
            ) : null}
          </View>
        )}
      </RowPressable>
    ) : (
      <RowPressable
        key={`${thread.environmentId}:${thread.id}`}
        interactionClassName={rowAppearance.interactionClassName}
        interactionOpacity={rowAppearance.interactionOpacity}
        accessibilityHint={swipe.accessibilityHint}
        accessibilityLabel={rowAccessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        // bottega: Keep pull request and host pressure VoiceOver actions available on slim rows.
        accessibilityActions={rowAccessibilityActions}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "openPullRequests") handleOpenPullRequests();
          if (event.nativeEvent.actionName === "hostPressure" && hostPressure) {
            showThreadHostPressureNote(hostPressure);
          }
        }}
        className={rowAppearance.className}
        {...swipe.rowPress(close)}
        style={rowAppearance.style}
      >
        <View
          className={cn(!sidebarPane && "min-h-[44px] py-2", "flex-row items-center gap-2")}
          // bottega: Align slim rows with card and project folder rows while preserving syncing dimming.
          style={[rowAppearance.contentStyle, syncDimmed ? SYNC_DIMMED_STYLE : undefined]}
        >
          {props.project ? (
            <View className="opacity-40">
              <ProjectFavicon
                environmentId={thread.environmentId}
                faviconPath={props.project.faviconPath}
                projectIcon={props.project.projectIcon}
                // bottega: Match sidebar card row icon scale in slim sidebar rows.
                size={sidebarPane ? 16 : projectIconSize}
                projectTitle={props.project.title}
                workspaceRoot={props.project.workspaceRoot}
                fallbackProjects={projectIconFallbacks}
              />
            </View>
          ) : null}
          <View className="min-w-0 flex-1">
            <Text
              className={cn(
                // bottega: Match sidebar card row typography scale in slim sidebar rows.
                sidebarPane ? "text-sm" : "text-base",
                selected
                  ? selectedThreadRowColors.foregroundClassName
                  : rowAppearance.mutedForegroundClassName,
                isRegeneratingTitle && "opacity-55",
              )}
              numberOfLines={1}
            >
              {thread.title}
            </Text>
            {providerNameLabel ? (
              <Text
                className={cn(
                  "text-xs",
                  selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : rowAppearance.tertiaryForegroundClassName,
                )}
                ellipsizeMode="middle"
                numberOfLines={1}
              >
                {providerNameLabel}
              </Text>
            ) : null}
            {props.searchMatch ? (
              <ThreadSearchMatchExcerpt
                sidebar={sidebarPane}
                match={props.searchMatch}
                query={props.searchQuery ?? ""}
                selected={selected}
              />
            ) : null}
          </View>
          {props.hasQueuedMessages ? <QueuedMessageIcon selected={selected} /> : null}
          {/* bottega: Show compact host connection indicator on settled and snoozed slim rows. */}
          {environmentIndicator ? (
            <ThreadRowConnectionIndicator
              availability={environmentIndicator}
              selected={selected}
              pane={props.pane}
              compact
            />
          ) : null}
          <Text
            className={cn(
              // bottega: Match sidebar timestamp scale in slim sidebar rows.
              sidebarPane ? "font-mono text-xs tabular-nums" : "font-mono text-sm tabular-nums",
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : snoozedRow
                  ? rowAppearance.mutedForegroundClassName
                  : rowAppearance.tertiaryForegroundClassName,
            )}
          >
            {!pendingSync && snoozedRow && snoozeWakeLabelText !== undefined
              ? snoozeWakeLabelText
              : timeLabel}
          </Text>
        </View>
      </RowPressable>
    );

  if (!canUseMenu) return <View style={swipeContainerStyle}>{rowContent(() => {})}</View>;

  const withMenu = (close: () => void) => (
    <Menu
      accessibilityLabel={rowAccessibilityLabel}
      actions={
        triageOnly
          ? menuActions.filter((action) => TRIAGE_MENU_ACTION_IDS.has(action.id ?? ""))
          : menuActions
      }
      onPressAction={handleMenuAction}
      shouldOpenOnLongPress
    >
      {rowContent(close)}
    </Menu>
  );

  return (
    <View collapsable={false}>
      {/* bottega: Schedule only on a time tap or an explicit letter submission. */}
      {snoozeSheet({
        presets: props.snoozePresets,
        shown: props.resolvedSnoozePresets,
        shownMinute: props.snoozePresetMinute,
        onSnooze: (time, note) => onSnoozeThread(thread, time, note),
      })}
      {!swipe.primaryAction ? (
        <View style={swipeContainerStyle}>{withMenu(() => {})}</View>
      ) : (
        <ThreadSwipeable
          dormant={dormant}
          threadKey={`${thread.environmentId}:${thread.id}`}
          backgroundColor={rowAppearance.swipeBackgroundColor}
          compactActions={variant === "slim"}
          containerStyle={swipeContainerStyle}
          enableTrackpadSwipe
          fullSwipeAction={swipe.fullSwipeAction}
          fullSwipeWidth={props.fullSwipeWidth ?? windowWidth - 32}
          listAnimatesLayout
          onDelete={handleDelete}
          onSwipeableClose={props.onSwipeableClose}
          onSwipeableWillOpen={props.onSwipeableWillOpen}
          primaryAction={swipe.primaryAction}
          secondaryAction={swipe.secondaryAction}
          resetKey={`${thread.environmentId}:${thread.id}:${variant}:${snoozedRow}:${thread.settledAt}:${thread.unsettledAt}:${thread.snoozedUntil}:${thread.pinnedAt}:${swipe.resetKeySuffix}`}
          simultaneousWith={props.simultaneousSwipeGesture}
          threadTitle={thread.title}
        >
          {withMenu}
        </ThreadSwipeable>
      )}
    </View>
  );
}, rowPropsEqual);
