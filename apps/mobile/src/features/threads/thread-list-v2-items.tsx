/**
 * [INPUT]: Thread and task list data, drawer and screen styles, and row actions.
 * [OUTPUT]: Thread rows, pending rows, and collapsible section headers.
 * [POS]: Shares thread list presentation between Home and conversation navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadGroupRow } from "@t3tools/client-runtime/state/thread-groups";
import * as Dialog from "../../components/ui/Dialog";
import type { ThreadRowProviderInstance } from "./thread-provider-instance";
import {
  PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME,
  THREAD_LIST_V2_GROUP_INSETS,
  THREAD_LIST_V2_GROUP_RAIL_LIGHT_OPACITY,
  THREAD_LIST_V2_ROW_CONTENT_CLASS_NAME,
  THREAD_LIST_V2_ROW_DIVIDERS,
  selectedThreadRowColors,
  getThreadListV2NewBranchMenuTitle,
  getThreadListV2RowAppearance,
} from "./thread-list-v2-row-appearance";
import { RowPressable } from "../../components/ui/RowPressable";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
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
import {
  type EnvironmentId,
  type EnvironmentMachineKind,
  type ThreadGroup,
} from "@t3tools/contracts";
import { toServerClock } from "@t3tools/client-runtime/clock";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { canSnooze, type SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import type { MenuAction } from "@react-native-menu/menu";
import { useNavigation } from "@react-navigation/native";
import { msg, T, useGT, useMessages, plural, part, type Msg } from "gt-react-native";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  Platform,
  Pressable,
  Text as RNText,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import type { ThreadListProvider } from "../../state/thread-list-environments";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import type { ProjectFolderDot, ThreadListV2GroupHeading } from "./threadListV2";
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
  renameThreadGroup,
  ungroupThreadGroup,
} from "./threadGroupActions";
import { threadCanArchive } from "../home/threadArchive";
import { threadCanStartHandoff } from "@t3tools/client-runtime/state/peerLinks";
import {
  threadListV2ShowMoreAccessibilityLabel,
  resolveThreadListV2SnoozeGateExpiryMs,
  resolveThreadListV2SnoozeMenuSelection,
  resolveThreadListV2SnoozePresets,
  threadHasUnseenCompletion,
  resolveThreadListV2ProviderStack,
  resolveThreadListV2Status,
  resolveThreadListV2SwipeActions,
  layoutThreadListV2RowMenuActions,
  threadListV2RowAccessibilityLabel,
  type ThreadListV2Status,
} from "./threadListV2";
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
// bottega: Resolve customized swipe actions, descriptors, and hints for thread list rows.
import {
  describeCustomThreadSwipeAction,
  resolveThreadSwipeButtons,
  usesDefaultThreadSwipeHint,
  type ThreadSwipePreferences,
} from "../apps/settings/threadSwipeActions.logic";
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
const STATUS_LABEL_BY_STATUS: Partial<Record<ThreadListV2Status, StatusLabel>> = {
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
  approval: {
    label: msg({ context: "thread status, waiting for approval" })`Approval`,
    icon: "exclamationmark.shield",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
  input: {
    label: msg({ context: "thread status, waiting for user input" })`Input`,
    icon: "questionmark.bubble",
    className: "text-adaptive-indigo-600-300",
    iconTintClassName: "accent-adaptive-indigo-600-300",
  },
  request: {
    label: msg({ context: "thread status, a guest request is waiting" })`Request`,
    icon: "person.crop.circle",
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
    icon: "exclamationmark.circle",
    className: "text-danger-foreground",
    iconTintClassName: "accent-danger-foreground",
  },
  limited: {
    label: msg({ context: "thread status, usage limit reached" })`Limited`,
    icon: "exclamationmark.circle",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
};
/** A row whose environment is checking in, so its content can be out of date. */
const SYNC_DIMMED_STYLE = { opacity: 0.76 } as const;
const DONE_STATUS_LABEL: StatusLabel = {
  label: msg({ context: "thread status, turn finished" })`Done`,
  icon: "checkmark.circle",
  className: "text-adaptive-emerald-700-300",
  iconTintClassName: "accent-adaptive-emerald-700-300",
};
// bottega: Wake dismissal belongs to the notice in the thread.
const WOKE_STATUS_LABEL: StatusLabel = {
  label: msg({ context: "thread came back from snooze" })`Woke`,
  icon: "alarm",
  className: "text-warning-foreground",
  iconTintClassName: "accent-warning-foreground",
};

// DM Sans has no tabular figures, so a ticking timer in it reflows the row every second.
const TABULAR_DURATION_STYLE = {
  fontFamily: Platform.OS === "ios" ? "System" : "sans-serif",
  fontWeight: "700",
  fontVariant: ["tabular-nums"],
} as const;

function ThreadListV2Duration(props: {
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

function ThreadListV2Section(props: {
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
    // bottega: Flush-align sidebar section titles with row start (ps-3) and trailing metadata (pe-5).
    sidebarPane ? "ps-3 pe-5" : "px-5",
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

const ThreadListV2SectionDivider = memo(function ThreadListV2SectionDivider(props: {
  readonly label: string;
  readonly pane?: "screen" | "sidebar";
}) {
  return <ThreadListV2Section {...props} />;
});

type ThreadListV2ShelfHeaderProps = {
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

function ThreadListV2ShelfHeader(
  props: ThreadListV2ShelfHeaderProps & { readonly kind: keyof typeof SHELF_COPY },
) {
  const gt = useGT();
  const m = useMessages();
  const copy = SHELF_COPY[props.kind];
  const label = m(copy.label);
  // bottega: Android follows the desktop shelf layout on both thread list surfaces.
  // bottega: Show the shelf count in the shared list layout.
  const shelfCount = props.count;
  return (
    <ThreadListV2Section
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

export const ThreadListV2WorkingShelfHeader = memo(function ThreadListV2WorkingShelfHeader(
  props: ThreadListV2ShelfHeaderProps,
) {
  return <ThreadListV2ShelfHeader {...props} kind="working" />;
});

export const ThreadListV2SnoozedShelfHeader = memo(function ThreadListV2SnoozedShelfHeader(
  props: ThreadListV2ShelfHeaderProps,
) {
  return <ThreadListV2ShelfHeader {...props} kind="snoozed" />;
});

export const ThreadListV2SettledShelfHeader = memo(function ThreadListV2SettledShelfHeader(
  props: ThreadListV2ShelfHeaderProps,
) {
  return <ThreadListV2ShelfHeader {...props} kind="settled" />;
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
      : THREAD_LIST_V2_GROUP_RAIL_LIGHT_OPACITY;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      className={props.sidebarPane ? undefined : THREAD_LIST_V2_GROUP_INSETS.railClassName}
      style={{
        position: "absolute",
        ...(props.sidebarPane ? { left: THREAD_LIST_V2_GROUP_INSETS.sidebarPaddingLeft } : {}),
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

const GROUP_MENU_ACTION_IDS = { rename: "group:rename", ungroup: "group:ungroup" } as const;

/** A thread group's heading: toggles its rows, and long press or ⋯ renames or ungroups it. */
export const ThreadListV2GroupHeader = memo(function ThreadListV2GroupHeader(props: {
  readonly heading: ThreadListV2GroupHeading;
  readonly sharedWakeLabelText: string | undefined;
  /** Every machine under the heading lets this connection change its threads. */
  readonly canEdit: boolean;
  readonly pane?: "screen" | "sidebar";
  readonly onToggle: (heading: ThreadListV2GroupHeading) => void;
}) {
  const gt = useGT();
  const { heading } = props;
  const { fontScale } = useWindowDimensions();
  const titleTypography = useScaledTextRole("body");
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
  const menuActions: MenuAction[] = [
    {
      id: GROUP_MENU_ACTION_IDS.rename,
      title: gt`Rename group`,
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
  const onMenuAction = ({ nativeEvent }: { readonly nativeEvent: { readonly event: string } }) => {
    if (nativeEvent.event === GROUP_MENU_ACTION_IDS.rename) renameThreadGroup(heading.group);
    if (nativeEvent.event === GROUP_MENU_ACTION_IDS.ungroup) ungroupThreadGroup(heading.group);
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
    ...(heading.pullRequestCount > 0
      ? [
          gt`${plural(
            { count: heading.pullRequestCount },
            {
              one: part`${{ shown: pullRequestLabel }} thread with a pull request`,
              other: part`${{ shown: pullRequestLabel }} threads with a pull request`,
            },
          )}`,
        ]
      : []),
  ].join(", ");
  return (
    <View
      className={cn(
        "mt-1 flex-row items-center pr-1",
        !sidebarPane && THREAD_LIST_V2_GROUP_INSETS.headingClassName,
      )}
      style={{
        marginLeft: sidebarPane
          ? THREAD_LIST_V2_GROUP_INSETS.sidebarMarginLeft
          : THREAD_LIST_V2_GROUP_INSETS.marginLeft,
        ...(sidebarPane ? { paddingLeft: THREAD_LIST_V2_GROUP_INSETS.sidebarPaddingLeft } : {}),
      }}
    >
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
    </View>
  );
});
export const ThreadListV2ShowMoreRow = memo(function ThreadListV2ShowMoreRow(props: {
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
          ? threadListV2ShowMoreAccessibilityLabel(props.hiddenCount, messages)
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

export const ThreadListV2PendingRow = memo(function ThreadListV2PendingRow(props: {
  readonly pendingTask: PendingNewTask;
  // bottega: Drafts use the same compact layout as other conversations in the folder.
  readonly inProjectFolder?: boolean | undefined;
  readonly selected?: boolean;
  readonly project: EnvironmentProject | null;
  /** Projects whose icons the row tries, in order, when its own checkout has none. */
  readonly projectIconFallbacks: ReadonlyArray<EnvironmentProject> | undefined;
  readonly environmentLabel: string | null;
  readonly environmentMachine?: EnvironmentMachineKind;
  // bottega: Surface connecting/reconnecting/offline computer status on queued/draft rows.
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
  readonly pane?: "screen" | "sidebar";
  readonly showPendingDivider: boolean;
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
  const rowAppearance = getThreadListV2RowAppearance(theme, sidebarPane, selected);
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
        <ThreadListV2SectionDivider
          label={gt({ context: "section of tasks not yet sent" })`Unsent`}
          pane={props.pane}
        />
      ) : null}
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
                  <View className={THREAD_LIST_V2_ROW_CONTENT_CLASS_NAME}>{rowContent}</View>
                  {THREAD_LIST_V2_ROW_DIVIDERS && props.showTrailingDivider !== false ? (
                    <View className="ml-5 h-px bg-border-subtle" />
                  ) : null}
                </View>
              )}
            </RowPressable>
          </Menu>
        )}
      </ThreadSwipeable>
    </>
  );
});

export const ThreadListV2Row = memo(function ThreadListV2Row(props: {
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
  readonly snoozePresetMinute: string | undefined;
  readonly resolvedSnoozePresets: ReadonlyArray<SnoozePreset> | undefined;
  readonly project: EnvironmentProject | null;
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
  readonly onSnoozeThread: (thread: EnvironmentThreadShell, snoozedUntil: string) => void;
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
  const providerStack = resolveThreadListV2ProviderStack(thread, props.providers);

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
  const rowAppearance = getThreadListV2RowAppearance(theme, sidebarPane, selected);

  const swipeContainerStyle =
    grouped && rowAppearance.swipeContainerStyle
      ? { ...rowAppearance.swipeContainerStyle, marginVertical: 0 }
      : rowAppearance.swipeContainerStyle;

  const rawStatus = resolveThreadListV2Status(thread);
  // bottega: Resolve offline/approval, 180ms-delayed syncing, and normal row presentation in one hook.
  const { status, suppressUnseenCompletion, syncDimmed, pendingSync, environmentIndicator } =
    useThreadRowSyncPresentation({
      thread,
      variant,
      environmentAvailability: props.environmentAvailability,
    });
  let statusEntry = STATUS_LABEL_BY_STATUS[status];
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
  const baseAccessibilityLabel = threadListV2RowAccessibilityLabel(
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
    thread.lineage.relationshipToParent !== "subagent" &&
    threadCanStartHandoff(thread.handoff) &&
    thread.archivedAt === null;
  const navigation = useNavigation();
  const handleRegenerateTitle = useCallback(
    () => onRegenerateThreadTitle(thread),
    [onRegenerateThreadTitle, thread],
  );
  const handleSettle = useCallback(() => onSettleThread(thread), [onSettleThread, thread]);
  // bottega: Bind the custom snooze sheet to the thread that opened it so recycling cannot target another thread.
  const [customSnoozeThread, setCustomSnoozeThread] = useState<EnvironmentThreadShell | null>(null);
  // Recycling changes identity without remounting; clear local UI directly because equality may skip the render closure.
  const rowIdentity = `${thread.environmentId}:${thread.id}`;
  // bottega: Guard async imperative Dialog.choose callbacks against row recycling or unmount.
  const rowIdentityRef = useRef<string | null>(rowIdentity);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the mounted row's thread identity for imperative native Dialog.choose callbacks that can fire after list recycling or unmount
  useLayoutEffect(() => {
    rowIdentityRef.current = rowIdentity;
    return () => {
      rowIdentityRef.current = null;
    };
  }, [rowIdentity]);
  const [boundIdentity, setBoundIdentity] = useState(rowIdentity);
  if (boundIdentity !== rowIdentity) {
    setBoundIdentity(rowIdentity);
    setCustomSnoozeThread(null);
  }
  const handleSnooze = useCallback(
    (snoozedUntil: string) => onSnoozeThread(thread, snoozedUntil),
    [onSnoozeThread, thread],
  );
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
    ? resolveThreadListV2SnoozeGateExpiryMs(thread, { now: thread.latestUserMessageAt ?? "" })
    : null;
  // The window is inclusive, so wake just past it.
  const snoozeGateNowMs = useNowAfter(snoozeGateExpiryMs === null ? null : snoozeGateExpiryMs + 1);
  const snoozeGateNow = new Date(snoozeGateNowMs).toISOString();
  const swipeActions = resolveThreadListV2SwipeActions({
    variant,
    settlementSupported: props.settlementSupported,
    snoozeSupported: props.snoozeSupported,
    snoozable: canSnooze(thread, { now: snoozeGateNow }),
    snoozed: snoozedRow,
  });
  const snoozePresets =
    swipeActions.secondary === "snooze" && props.snoozePresetMinute && props.resolvedSnoozePresets
      ? props.resolvedSnoozePresets
      : resolveThreadListV2SnoozePresets(
          {
            secondary: swipeActions.secondary,
            now: props.snoozePresetMinute ?? snoozeGateNow,
            presets: props.snoozePresets,
          },
          m,
        );
  const snoozePresetActions = useMemo<
    Array<MenuAction & { readonly id: string; readonly subtitle?: string }>
  >(
    () => [
      ...snoozePresets.map((preset) => ({
        id: `snooze:${preset.id}`,
        title: preset.label,
        subtitle: preset.whenLabel,
      })),
      { id: "snooze:custom", title: gt({ context: "custom snooze time" })`Custom…` },
    ],
    [gt, snoozePresets],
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
      ...(thread.latestRun?.completedAt != null && threadCanArchive(thread.runtime)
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
      canTurnIntoProject,
      gt,
      m,
      props.titleRegenerationSupported,
      thread.latestRun,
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
              title: getThreadListV2NewBranchMenuTitle(thread.branch, m),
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
      return layoutThreadListV2RowMenuActions(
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
      return layoutThreadListV2RowMenuActions(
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
      return layoutThreadListV2RowMenuActions(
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
    return layoutThreadListV2RowMenuActions(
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
                  subactions: snoozePresetActions,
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
    snoozePresetActions,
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
      if (nativeEvent.event === "group:new") addThreadToNewGroup(thread);
      if (nativeEvent.event === "group:remove") removeThreadFromGroup(thread);
      if (nativeEvent.event.startsWith("group:join:")) {
        const id = nativeEvent.event.slice("group:join:".length);
        const group = props.threadGroups?.find((candidate) => candidate.id === id);
        if (group) joinThreadGroup(thread, group);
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
      if (nativeEvent.event === "snooze:custom") {
        setCustomSnoozeThread(thread);
        return;
      }
      const snoozeSelection = resolveThreadListV2SnoozeMenuSelection({
        event: nativeEvent.event,
        displayedPresets: snoozePresets,
        now: new Date(),
        presets: props.snoozePresets,
      });
      if (snoozeSelection._tag === "selected") {
        handleSnooze(snoozeSelection.preset.snoozedUntil);
      } else if (snoozeSelection._tag === "expired") {
        Dialog.alert(
          gt`Could not snooze thread`,
          gt`That snooze time has passed. Choose another time.`,
        );
      }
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
      handleSnooze,
      handleSetAutoSettle,
      handleUnpin,
      handleUnsettle,
      handleUnsnooze,
      markThreadUnread,
      setCustomSnoozeThread,
      snoozePresets,
      props.snoozePresets,
      props.threadGroups,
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
  // bottega: Resolve user-selected full-swipe and second-button actions for this row.
  const buttons = resolveThreadSwipeButtons(
    swipeActions,
    props.threadSwipes,
    thread,
    canOperateThread,
    props.pinningSupported,
  );
  function swipeButton(id: typeof buttons.primary) {
    if (id === null) return null;
    if (id === swipeActions.primary) return defaultAction;
    if (id === "snooze") {
      const title = gt`Snooze until`;
      const originIdentity = rowIdentity;
      return {
        accessibilityLabel: gt`Choose when to snooze ${{ title: thread.title }}`,
        icon: "clock" as const,
        label: gt({ context: "verb, thread action" })`Snooze`,
        menu: { actions: snoozePresetActions, onPressAction: handleMenuAction, title },
        onPress: () =>
          Dialog.choose(
            title,
            snoozePresetActions.map((item) => ({
              text: [item.title, item.subtitle].filter(Boolean).join(" · "),
              // bottega: Reject stale dialog selections if the row was recycled or unmounted.
              onPress: () => {
                if (rowIdentityRef.current !== originIdentity) return;
                handleMenuAction({ nativeEvent: { event: item.id } });
              },
            })),
          ),
      };
    }
    const descriptor = describeCustomThreadSwipeAction(id);
    if (!descriptor) return null;
    return {
      label: m(descriptor.label),
      icon: descriptor.icon,
      accessibilityLabel: `${m(descriptor.accessibleName)}, ${thread.title}`,
      onPress: () => handleMenuAction({ nativeEvent: { event: id } }),
    };
  }
  const primaryAction = swipeButton(buttons.primary ?? buttons.secondary);
  const secondaryAction = buttons.primary === null ? null : swipeButton(buttons.secondary);
  const canUseMenu =
    canOperateThread || (triageOnly && TRIAGE_MENU_ACTION_IDS.has(swipeActions.primary));
  // bottega: Only use full-swipe default hints when the primary full-swipe slot is active.
  const swipeAccessibilityHint =
    !canUseMenu || !primaryAction
      ? gt`Opens the thread`
      : usesDefaultThreadSwipeHint(buttons, swipeActions.primary)
        ? secondaryAction === null
          ? defaultAction.swipeHint
          : defaultAction.swipeSnoozeHint
        : gt`Opens the thread. Swipe left for ${{ actions: [primaryAction.label, secondaryAction?.label].filter(Boolean).join(", ") }}.`;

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
            size={13}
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
              <ThreadListV2Duration
                environmentId={thread.environmentId}
                startedAt={resolveThreadWorkingStartedAt(thread)}
                leadingSpace={statusLabel.label !== null}
              />
            ) : status === "waiting" ? (
              <ThreadListV2Duration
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
            {props.project?.title}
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
                      : pullRequestStatus({ state: pr.state, isDraft: pr.isDraft }).icon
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

  const fadedCardContent = props.outline ? (
    <View>
      <View className="pl-2" style={{ marginLeft: sidebarPane ? 16 : projectIconSize }}>
        {recede ? (
          <View style={{ opacity: 0.55 }}>{cardContent}</View>
        ) : syncDimmed ? (
          <View style={SYNC_DIMMED_STYLE}>{cardContent}</View>
        ) : (
          cardContent
        )}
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
  ) : recede ? (
    <View style={{ opacity: 0.55 }}>{cardContent}</View>
  ) : syncDimmed ? (
    <View style={SYNC_DIMMED_STYLE}>{cardContent}</View>
  ) : (
    cardContent
  );

  // bottega: Without a swipeable, Pressable treats a horizontal drag across the row as a tap.
  const pressStartX = useRef<number | null>(null);
  const rowPress = (close: () => void) => ({
    onPressIn:
      primaryAction === null
        ? (event: GestureResponderEvent) => {
            pressStartX.current = event.nativeEvent.pageX;
          }
        : undefined,
    onPress: (event: GestureResponderEvent) => {
      if (
        primaryAction === null &&
        pressStartX.current !== null &&
        Math.abs(event.nativeEvent.pageX - pressStartX.current) > 8
      )
        return;
      close();
      selectThread();
    },
  });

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
        accessibilityHint={swipeAccessibilityHint}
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
        {...rowPress(close)}
        style={folderRow ? rowAppearance.style : rowAppearance.cardStyle}
      >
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
            <View className={THREAD_LIST_V2_ROW_CONTENT_CLASS_NAME}>{fadedCardContent}</View>
            {THREAD_LIST_V2_ROW_DIVIDERS && props.showTrailingDivider !== false ? (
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
        accessibilityHint={swipeAccessibilityHint}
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
        {...rowPress(close)}
        style={rowAppearance.style}
      >
        <View
          className={cn(
            !sidebarPane && THREAD_LIST_V2_ROW_CONTENT_CLASS_NAME,
            !sidebarPane && "min-h-[44px] py-2",
            "flex-row items-center gap-2",
          )}
          // bottega: Align slim sidebar rows with card rows while preserving syncing dimming.
          style={[rowAppearance.slimContentStyle, syncDimmed ? SYNC_DIMMED_STYLE : undefined]}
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
      {customSnoozeThread && (
        <CustomSnoozeSheet
          onClose={() => setCustomSnoozeThread(null)}
          onSnooze={(snoozedUntil) => onSnoozeThread(customSnoozeThread, snoozedUntil)}
        />
      )}
      {!primaryAction ? (
        <View style={swipeContainerStyle}>{withMenu(() => {})}</View>
      ) : (
        <ThreadSwipeable
          dormant={dormant}
          threadKey={`${thread.environmentId}:${thread.id}`}
          backgroundColor={rowAppearance.swipeBackgroundColor}
          compactActions={variant === "slim"}
          containerStyle={swipeContainerStyle}
          enableTrackpadSwipe
          fullSwipeAction={buttons.primary === null ? "none" : "primary"}
          fullSwipeWidth={props.fullSwipeWidth ?? windowWidth - 32}
          listAnimatesLayout
          onDelete={handleDelete}
          onSwipeableClose={props.onSwipeableClose}
          onSwipeableWillOpen={props.onSwipeableWillOpen}
          primaryAction={primaryAction}
          secondaryAction={secondaryAction}
          resetKey={`${thread.environmentId}:${thread.id}:${variant}:${snoozedRow}:${thread.settledAt}:${thread.unsettledAt}:${thread.snoozedUntil}:${thread.pinnedAt}:${buttons.primary}:${buttons.secondary}`}
          simultaneousWith={props.simultaneousSwipeGesture}
          threadTitle={thread.title}
        >
          {withMenu}
        </ThreadSwipeable>
      )}
    </View>
  );
});
