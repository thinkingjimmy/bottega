/**
 * [INPUT]: A single-row mobile group workspace model, pane styling, active sidebar template, environment capabilities/permissions, swipe preferences, and thread action callbacks.
 * [OUTPUT]: A Route C zero-leading-icon mobile group row honoring sidebar templates, unified right status column, inline metadata icons, smart hairlines, swipe actions, and whole-group context menu.
 * [POS]: Renders thread-group workspace entries in HomeScreen and ThreadNavigationSidebar without tree rails or expanded child rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { resolveThreadWorkingStartedAt } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { SnoozePreset } from "@t3tools/client-runtime/state/thread-settled";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useMessages } from "gt-react-native";
import { memo, useCallback, useMemo, type ComponentProps } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { RowPressable } from "../../../components/ui/RowPressable";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useNowAfter } from "../../../lib/clock";
import { cn } from "../../../lib/cn";
import { scopedProjectKey } from "../../../lib/scopedEntities";
import { appAtomRegistry } from "../../../state/atom-registry";
import type { ThreadRowPermissions } from "../../../state/thread-row-permissions";
import { environmentThreadShells } from "../../../state/threads";
import { useSwipeRowDormant } from "../../home/swipe-row-activation";
import { ThreadSwipeable } from "../../home/thread-swipe-actions";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import { useMobileSnooze } from "./MobileSnoozeSheet";
import { ThreadGroupIcon } from "../../threads/ThreadGroupEditSheet";
import { ThreadListDuration } from "../../threads/thread-list-items";
import {
  getThreadListRowAppearance,
  PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME,
  selectedThreadRowColors,
  THREAD_LIST_ROW_CONTENT_CLASS_NAME,
  THREAD_LIST_ROW_DIVIDERS,
} from "../../threads/thread-list-row-appearance";
import { ungroupThreadGroup } from "../../threads/threadGroupActions";
import {
  useThreadRowPress,
  type ThreadSwipePreferences,
} from "../settings/useThreadRowSwipeActions";
import {
  buildMobileGroupMenuActions,
  resolveMobileGroupNewThreadDestinations,
  type MobileGroupActionKind,
  type MobileGroupUrgencyKind,
  type MobileThreadGroupRowModel,
} from "./mobileGroupList.logic";
import {
  buildMobileGroupSwipeDescriptors,
  executeMobileGroupAction,
  resolveLiveMobileGroupTargets,
  resolveMobileGroupMenuDispatch,
  resolveMobileGroupRowCapabilities,
  resolveMobileGroupRowPresentation,
} from "./mobileThreadGroupRow.logic";
import { resolveMobileGroupTemplateMode } from "./mobileThreadListLayout.logic";
import { mobileSidebarRowsAtom } from "./SidebarThreadLines";
import { ThreadRowHairline } from "./ThreadRowHairline";

interface GroupStatusVisual {
  readonly icon: AppSymbolName;
  readonly textClassName: string;
  readonly iconTintClassName: string;
  readonly showTimeInsteadOfLabel: boolean;
}

const STATUS_ICON_SIZE = Platform.OS === "android" ? (13 * 24) / 20 : 13;

function urgencyStatusVisual(kind: MobileGroupUrgencyKind): GroupStatusVisual | null {
  switch (kind) {
    case "approval":
      return {
        icon: "exclamationmark.shield.fill",
        textClassName: "text-warning-foreground",
        iconTintClassName: "accent-warning-foreground",
        showTimeInsteadOfLabel: false,
      };
    case "limited":
      return {
        icon: "exclamationmark.circle.fill",
        textClassName: "text-warning-foreground",
        iconTintClassName: "accent-warning-foreground",
        showTimeInsteadOfLabel: false,
      };
    case "input":
      return {
        icon: "questionmark.circle.fill",
        textClassName: "text-adaptive-indigo-600-300",
        iconTintClassName: "accent-adaptive-indigo-600-300",
        showTimeInsteadOfLabel: false,
      };
    case "action":
      return {
        icon: "person.crop.circle.badge.exclamationmark.fill",
        textClassName: "text-adaptive-indigo-600-300",
        iconTintClassName: "accent-adaptive-indigo-600-300",
        showTimeInsteadOfLabel: false,
      };
    case "request":
      return {
        icon: "person.fill",
        textClassName: "text-adaptive-fuchsia-600-300",
        iconTintClassName: "accent-adaptive-fuchsia-600-300",
        showTimeInsteadOfLabel: false,
      };
    case "failed":
      return {
        icon: "exclamationmark.circle.fill",
        textClassName: "text-danger-foreground",
        iconTintClassName: "accent-danger-foreground",
        showTimeInsteadOfLabel: false,
      };
    case "working":
      return {
        icon: "circle.dashed",
        textClassName: "text-adaptive-sky-600-400",
        iconTintClassName: "accent-adaptive-sky-600-400",
        showTimeInsteadOfLabel: true,
      };
    case "waiting":
      return {
        icon: "circle.dashed.inset.filled",
        textClassName: "text-foreground-muted",
        iconTintClassName: "accent-foreground-muted",
        showTimeInsteadOfLabel: true,
      };
    case "unread":
      return {
        icon: "checkmark.circle.fill",
        textClassName: "text-adaptive-emerald-700-300",
        iconTintClassName: "accent-adaptive-emerald-700-300",
        showTimeInsteadOfLabel: false,
      };
    case "idle":
      return null;
  }
}

function urgencyHighlightClassName(kind: MobileGroupUrgencyKind, fallback: string): string {
  switch (kind) {
    case "approval":
    case "limited":
      return "text-warning-foreground font-t3-medium";
    case "input":
    case "action":
      return "text-adaptive-indigo-600-300 font-t3-medium";
    case "request":
      return "text-adaptive-fuchsia-600-300 font-t3-medium";
    case "failed":
      return "text-danger-foreground font-t3-medium";
    case "working":
      return "text-adaptive-sky-600-400 font-t3-medium";
    case "unread":
      return "text-adaptive-emerald-700-300 font-t3-medium";
    case "waiting":
    case "idle":
      return fallback;
  }
}

function readLiveThreadShells(): ReadonlyArray<EnvironmentThreadShell> | null {
  try {
    return filterVisibleThreadListThreads(
      appAtomRegistry.get(environmentThreadShells.visibleThreadShellsAtom),
      {
        delegatedUnderParent: appAtomRegistry.get(environmentThreadShells.delegatedUnderParentAtom),
      },
    );
  } catch {
    return null;
  }
}

export interface MobileThreadGroupRowProps {
  readonly groupItem: MobileThreadGroupRowModel;
  readonly inProjectFolder?: boolean | undefined;
  readonly pane?: "screen" | "sidebar";
  readonly hidePinGlyph?: boolean | undefined;
  readonly showTrailingDivider?: boolean | undefined;
  readonly snoozePresetMinute?: string | undefined;
  readonly resolvedSnoozePresets?: ReadonlyArray<SnoozePreset> | undefined;
  readonly snoozePresets?: ReadonlyArray<SnoozePresetSetting> | undefined;
  readonly threadSwipes?: ThreadSwipePreferences | undefined;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectTitleByKey?: ReadonlyMap<string, string> | undefined;
  readonly environmentLabelsById?: ReadonlyMap<EnvironmentId, string> | undefined;
  readonly rowPermissionsByEnvironmentId: ReadonlyMap<EnvironmentId, ThreadRowPermissions>;
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pinningEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly fullSwipeWidth?: number | undefined;
  readonly activationKey?: string | undefined;
  readonly simultaneousSwipeGesture?: ComponentProps<typeof ThreadSwipeable>["simultaneousWith"];
  readonly onSwipeableWillOpen: (methods: SwipeableMethods) => void;
  readonly onSwipeableClose: (methods: SwipeableMethods) => void;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadInGroup: (project: EnvironmentProject, group: ThreadGroup) => void;
  readonly onSettleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnsettleThread: (thread: EnvironmentThreadShell) => void | Promise<boolean>;
  readonly onSnoozeThread: (
    thread: EnvironmentThreadShell,
    snoozedUntil: string,
    // bottega: The picker may attach one private letter.
    snoozeNote?: string,
  ) => Promise<boolean>;
  readonly onUnsnoozeThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onPinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnpinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
}

export const MobileThreadGroupRow = memo(function MobileThreadGroupRow(
  props: MobileThreadGroupRowProps,
) {
  const {
    groupItem,
    onSelectThread,
    onNewThreadInGroup,
    onSettleThread,
    onUnsettleThread,
    onSnoozeThread,
    onUnsnoozeThread,
    onPinThread,
    onUnpinThread,
  } = props;
  const { group, section, anchorThread, members, urgentSummary, subtitle } = groupItem;
  const m = useMessages();
  const navigation = useNavigation();
  const { colors: theme } = useControlTheme();
  const { width: windowWidth } = useWindowDimensions();
  const sidebarRows = useAtomValue(mobileSidebarRowsAtom);
  const sidebarPane = props.pane === "sidebar";
  const folderRow = props.inProjectFolder === true;
  const selected = groupItem.isSelected;
  const dormant = useSwipeRowDormant(props.activationKey);
  const rowAppearance = getThreadListRowAppearance(theme, sidebarPane, selected);
  const effectiveLayout = folderRow ? sidebarRows.layout : sidebarRows.unfolderedLayout;
  const { mode: templateMode, preferBranch } = resolveMobileGroupTemplateMode(
    effectiveLayout,
    folderRow,
  );
  const titleTextClass = sidebarPane ? "text-sm" : "text-base";
  const metaTextClass = sidebarPane ? "text-2xs" : "text-xs";
  const inlineIconSize = sidebarPane ? 12 : 13;

  const rowIdentity = `group:${section}:${group.id}`;
  const snoozeSupportedAll = groupItem.environmentIds.every((id) =>
    props.snoozeEnvironmentIds.has(id),
  );
  const snoozeGateNowMs = useNowAfter(
    snoozeSupportedAll && groupItem.snoozeGateExpiryMs !== null
      ? groupItem.snoozeGateExpiryMs + 1
      : null,
  );
  const snoozeGateNow = new Date(snoozeGateNowMs).toISOString();

  const capabilities = resolveMobileGroupRowCapabilities({
    groupItem,
    rowPermissionsByEnvironmentId: props.rowPermissionsByEnvironmentId,
    settlementEnvironmentIds: props.settlementEnvironmentIds,
    snoozeEnvironmentIds: props.snoozeEnvironmentIds,
    pinningEnvironmentIds: props.pinningEnvironmentIds,
    snoozeGateNow,
  });

  const { open: openSnooze, sheet: snoozeSheet } = useMobileSnooze(
    capabilities.canSnoozeNow ? rowIdentity : null,
  );

  const destinations = useMemo(
    () =>
      resolveMobileGroupNewThreadDestinations({
        members,
        projectByKey: props.projectByKey,
        projectTitleByKey: props.projectTitleByKey,
        environmentLabelById: props.environmentLabelsById,
        canGroupOnEnvironment: (environmentId) =>
          props.rowPermissionsByEnvironmentId.get(environmentId)?.canGroupThreads === true,
      }),
    [
      members,
      props.environmentLabelsById,
      props.projectByKey,
      props.projectTitleByKey,
      props.rowPermissionsByEnvironmentId,
    ],
  );

  const runGroupAction = useCallback(
    (action: MobileGroupActionKind, snoozedUntil?: string, snoozeNote?: string) => {
      const targets = resolveLiveMobileGroupTargets({
        liveThreads: readLiveThreadShells(),
        fallbackMembers: members,
        groupId: group.id,
        action,
        now: new Date().toISOString(),
      });
      executeMobileGroupAction({
        targets,
        action,
        snoozedUntil,
        snoozeNote,
        callbacks: {
          onPinThread,
          onUnpinThread,
          onSettleThread,
          onUnsettleThread,
          onSnoozeThread,
          onUnsnoozeThread,
        },
      });
    },
    [
      group.id,
      members,
      onPinThread,
      onSettleThread,
      onSnoozeThread,
      onUnpinThread,
      onUnsettleThread,
      onUnsnoozeThread,
    ],
  );

  const handleMenuAction = useCallback(
    ({ nativeEvent }: { readonly nativeEvent: { readonly event: string } }) => {
      const result = resolveMobileGroupMenuDispatch({
        event: nativeEvent.event,
        group,
        destinations,
      });
      switch (result.kind) {
        case "new-thread":
          onNewThreadInGroup(result.project, result.group);
          return;
        case "group-action":
          runGroupAction(result.action);
          return;
        case "open-snooze":
          openSnooze();
          return;
        case "edit":
          navigation.navigate("ThreadGroupEdit", result.group);
          return;
        case "ungroup":
          ungroupThreadGroup(result.group, m);
          return;
        case "noop":
          return;
      }
    },
    [destinations, group, m, navigation, onNewThreadInGroup, openSnooze, runGroupAction],
  );

  const menuActions = useMemo(
    () =>
      buildMobileGroupMenuActions(
        {
          section,
          destinations,
          canOperate: capabilities.canOperateAll,
          triageOnly: capabilities.triageOnly,
          canPin: capabilities.pinningSupported && capabilities.canOperateAll,
          canSettle: capabilities.settlementSupported && capabilities.canTriageAll,
          canSnooze: capabilities.canSnoozeNow,
          canWake: capabilities.snoozeSupported && capabilities.canTriageAll,
          canEdit: capabilities.canOperateAll,
        },
        m,
      ),
    [
      capabilities.canOperateAll,
      capabilities.canSnoozeNow,
      capabilities.canTriageAll,
      capabilities.pinningSupported,
      capabilities.settlementSupported,
      capabilities.snoozeSupported,
      capabilities.triageOnly,
      destinations,
      m,
      section,
    ],
  );

  const swipeDescriptors = buildMobileGroupSwipeDescriptors(
    {
      group,
      section,
      capabilities,
      threadSwipes: props.threadSwipes,
      onRunGroupAction: (action) => runGroupAction(action),
      onOpenSnoozeChoices: openSnooze,
    },
    m,
  );

  const { primary: primarySwipeAction, secondary: secondarySwipeAction } = swipeDescriptors;
  const presentation = resolveMobileGroupRowPresentation(
    {
      groupItem,
      pullRequestsHidden: isHidden("pull-requests"),
      primarySwipeLabel: primarySwipeAction?.label ?? null,
      secondarySwipeLabel: secondarySwipeAction?.label ?? null,
      swipeResetKeySuffix: swipeDescriptors.resetKeySuffix,
    },
    m,
  );

  const rowPressHandlers = useThreadRowPress(rowIdentity, primarySwipeAction === null, () =>
    onSelectThread(anchorThread),
  );

  const primaryProjectKey = scopedProjectKey(
    groupItem.primaryProjectRef.environmentId,
    groupItem.primaryProjectRef.projectId,
  );
  const primaryProject = props.projectByKey.get(primaryProjectKey);
  const projectLabel =
    !folderRow && primaryProject && !primaryProject.isScratch
      ? (props.projectTitleByKey?.get(primaryProjectKey) ?? primaryProject.title)
      : null;

  const inlineGroupIcon = (size = inlineIconSize) =>
    group.icon ? (
      <ThreadGroupIcon icon={group.icon} size={size} />
    ) : (
      <SymbolView
        name={presentation.defaultIconSymbol}
        size={size}
        tintColorClassName={
          selected
            ? selectedThreadRowColors.mutedIconTintClassName
            : rowAppearance.tertiaryIconTintClassName
        }
        type="monochrome"
      />
    );

  const countPill = (
    <View
      testID="mobile-group-count"
      className={cn(
        "shrink-0 flex-row items-center gap-1 rounded-md px-1.5 py-0.5",
        selected ? "bg-foreground/10" : "bg-subtle",
      )}
    >
      {inlineGroupIcon(sidebarPane ? 10.5 : 11)}
      <Text
        className={cn(
          sidebarPane ? "text-2xs" : "text-xs",
          "font-t3-medium tabular-nums",
          selected
            ? selectedThreadRowColors.mutedForegroundClassName
            : rowAppearance.mutedForegroundClassName,
        )}
      >
        {presentation.countLabel}
      </Text>
    </View>
  );

  const prBadge = presentation.showPullRequests ? (
    <View className="shrink-0 flex-row items-center gap-0.5" testID="mobile-group-pr-badge">
      <SymbolView
        name={PullRequestGlyph.pullRequest}
        size={sidebarPane ? 11 : 12}
        tintColorClassName={
          selected
            ? selectedThreadRowColors.mutedIconTintClassName
            : rowAppearance.mutedIconTintClassName
        }
        type="monochrome"
      />
      <Text
        className={cn(
          metaTextClass,
          "tabular-nums",
          selected
            ? selectedThreadRowColors.mutedForegroundClassName
            : rowAppearance.mutedForegroundClassName,
        )}
      >
        {presentation.pullRequestLabel}
      </Text>
    </View>
  ) : null;

  const statusVisual = urgencyStatusVisual(urgentSummary.kind);
  const highlightThread = urgentSummary.highlightThread;
  const durationStartedAt =
    urgentSummary.kind === "working"
      ? highlightThread
        ? resolveThreadWorkingStartedAt(highlightThread)
        : null
      : urgentSummary.kind === "waiting"
        ? (highlightThread?.latestRun?.completedAt ?? null)
        : null;
  const hasHighlightDuration =
    durationStartedAt !== null && Number.isFinite(Date.parse(durationStartedAt));
  const badgeShowsDuration = statusVisual?.showTimeInsteadOfLabel === true && hasHighlightDuration;
  const statusBadgeText =
    statusVisual === null ? groupItem.timeLabel : (subtitle.statusLabel ?? groupItem.timeLabel);

  const trailingStatus = (
    <View className="shrink-0 flex-row items-center gap-1.5">
      {groupItem.isPinned && !props.hidePinGlyph ? (
        <SymbolView
          name="pin"
          size={11}
          tintColorClassName={
            selected
              ? selectedThreadRowColors.mutedIconTintClassName
              : rowAppearance.mutedIconTintClassName
          }
          type="monochrome"
        />
      ) : null}
      {statusVisual ? (
        <View className="flex-row items-center gap-1" testID="mobile-group-status-dot">
          <SymbolView
            name={statusVisual.icon}
            size={sidebarPane ? STATUS_ICON_SIZE - 1 : STATUS_ICON_SIZE}
            tintColorClassName={
              selected ? selectedThreadRowColors.iconTintClassName : statusVisual.iconTintClassName
            }
            type="monochrome"
            weight="semibold"
          />
          <Text
            className={cn(
              metaTextClass,
              "font-t3-bold tabular-nums",
              selected ? selectedThreadRowColors.foregroundClassName : statusVisual.textClassName,
            )}
          >
            {badgeShowsDuration && highlightThread ? (
              <ThreadListDuration
                environmentId={highlightThread.environmentId}
                startedAt={durationStartedAt}
                leadingSpace={false}
              />
            ) : (
              statusBadgeText
            )}
          </Text>
        </View>
      ) : (
        <Text
          className={cn(
            metaTextClass,
            "tabular-nums",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.tertiaryForegroundClassName,
          )}
        >
          {groupItem.timeLabel}
        </Text>
      )}
    </View>
  );

  const showMultiStatusInSubtitle =
    badgeShowsDuration && (urgentSummary.statusCount > 1 || subtitle.highlightTitle === null);

  const anchorBranch = anchorThread.branch ?? anchorThread.worktreePath?.split("/").at(-1) ?? null;
  const anchorEnvLabel = props.environmentLabelsById?.get(anchorThread.environmentId) ?? null;

  const renderSubtitleContent = (omitCount: boolean) => {
    const highlightCls = selected
      ? selectedThreadRowColors.mutedForegroundClassName
      : urgentSummary.kind !== "idle"
        ? urgencyHighlightClassName(urgentSummary.kind, rowAppearance.mutedForegroundClassName)
        : rowAppearance.tertiaryForegroundClassName;
    const mutedCls = selected
      ? selectedThreadRowColors.mutedForegroundClassName
      : rowAppearance.tertiaryForegroundClassName;

    if (showMultiStatusInSubtitle && subtitle.statusLabel) {
      return (
        <>
          {!omitCount && projectLabel ? (
            <Text className={cn("shrink-0", metaTextClass, mutedCls)} numberOfLines={1}>
              {`${projectLabel} · `}
            </Text>
          ) : null}
          <Text className={cn("shrink-0", metaTextClass, highlightCls)} numberOfLines={1}>
            {subtitle.statusLabel}
          </Text>
          {!omitCount ? (
            <Text className={cn("min-w-0 shrink", metaTextClass, mutedCls)} numberOfLines={1}>
              {` · ${subtitle.countLabel}`}
            </Text>
          ) : null}
        </>
      );
    }

    if (subtitle.highlightTitle) {
      return (
        <>
          {!omitCount && projectLabel ? (
            <Text className={cn("shrink-0", metaTextClass, mutedCls)} numberOfLines={1}>
              {`${projectLabel} · `}
            </Text>
          ) : null}
          <Text className={cn("min-w-0 shrink", metaTextClass, highlightCls)} numberOfLines={1}>
            {subtitle.highlightTitle}
          </Text>
          {!omitCount && presentation.showSubtitleCount ? (
            <Text className={cn("shrink-0", metaTextClass, mutedCls)} numberOfLines={1}>
              {` · ${subtitle.countLabel}`}
            </Text>
          ) : null}
        </>
      );
    }

    if (omitCount) {
      const fallback = preferBranch ? anchorBranch : anchorEnvLabel;
      return fallback ? (
        <Text className={cn("min-w-0 shrink", metaTextClass, mutedCls)} numberOfLines={1}>
          {fallback}
        </Text>
      ) : null;
    }

    return (
      <Text className={cn("min-w-0 shrink", metaTextClass, mutedCls)} numberOfLines={1}>
        {projectLabel ? `${projectLabel} · ${subtitle.countLabel}` : subtitle.countLabel}
      </Text>
    );
  };

  const cardInner =
    templateMode === "minimal" ? (
      <View className="flex-row items-center gap-2">
        <Text
          className={cn(
            "min-w-0 flex-1 font-t3-medium",
            titleTextClass,
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.foregroundClassName,
          )}
          numberOfLines={1}
        >
          {group.name}
        </Text>
        {countPill}
        {trailingStatus}
      </View>
    ) : templateMode === "three-line" ? (
      <View className={sidebarPane ? "gap-0.5" : "gap-1"}>
        <View className="flex-row items-center gap-1.5">
          {inlineGroupIcon()}
          <Text
            className={cn(
              "min-w-0 flex-1 font-t3-medium",
              metaTextClass,
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.mutedForegroundClassName,
            )}
            numberOfLines={1}
          >
            {projectLabel ? `${projectLabel} · ${subtitle.countLabel}` : subtitle.countLabel}
          </Text>
          {trailingStatus}
        </View>
        <Text
          className={cn(
            "min-w-0 font-t3-medium",
            titleTextClass,
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.foregroundClassName,
          )}
          numberOfLines={1}
        >
          {group.name}
        </Text>
        <View className="flex-row items-center gap-1.5" testID="mobile-group-subtitle">
          <View className="min-w-0 flex-1 flex-row items-center">
            {renderSubtitleContent(true)}
          </View>
          {prBadge}
        </View>
      </View>
    ) : (
      <View className={sidebarPane ? "gap-0.5" : "gap-1"}>
        <View className="flex-row items-center gap-2">
          <Text
            className={cn(
              "min-w-0 flex-1 font-t3-medium",
              titleTextClass,
              selected
                ? selectedThreadRowColors.foregroundClassName
                : rowAppearance.foregroundClassName,
            )}
            numberOfLines={1}
          >
            {group.name}
          </Text>
          {trailingStatus}
        </View>
        <View className="flex-row items-center gap-1.5" testID="mobile-group-subtitle">
          {inlineGroupIcon()}
          <View className="min-w-0 flex-1 flex-row items-center">
            {renderSubtitleContent(false)}
          </View>
          {prBadge}
        </View>
      </View>
    );

  const rowBody = (close: () => void) =>
    presentation.slim ? (
      <RowPressable
        accessibilityHint={presentation.accessibilityHint}
        accessibilityLabel={presentation.accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        className={rowAppearance.className}
        interactionClassName={rowAppearance.interactionClassName}
        interactionOpacity={rowAppearance.interactionOpacity}
        style={rowAppearance.style}
        {...rowPressHandlers(close)}
      >
        <View
          className={cn(!sidebarPane && "min-h-[44px] py-2", "flex-row items-center gap-2")}
          style={rowAppearance.contentStyle}
        >
          <Text
            className={cn(
              "min-w-0 flex-1",
              titleTextClass,
              selected
                ? selectedThreadRowColors.foregroundClassName
                : rowAppearance.mutedForegroundClassName,
            )}
            numberOfLines={1}
          >
            {group.name}
          </Text>
          {countPill}
          {prBadge}
          {groupItem.isSnoozed && groupItem.wakeLabelText ? (
            <View className="shrink-0 flex-row items-center gap-1" testID="mobile-group-wake-label">
              <SymbolView
                name="clock"
                size={11}
                tintColorClassName={
                  selected
                    ? selectedThreadRowColors.mutedIconTintClassName
                    : "accent-adaptive-sky-600-400"
                }
                type="monochrome"
              />
              <Text
                className={cn(
                  metaTextClass,
                  "tabular-nums",
                  selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : "text-adaptive-sky-600-400",
                )}
                numberOfLines={1}
              >
                {groupItem.wakeLabelText}
              </Text>
            </View>
          ) : (
            <Text
              className={cn(
                metaTextClass,
                "tabular-nums",
                selected
                  ? selectedThreadRowColors.mutedForegroundClassName
                  : rowAppearance.tertiaryForegroundClassName,
              )}
            >
              {groupItem.timeLabel}
            </Text>
          )}
        </View>
      </RowPressable>
    ) : (
      <RowPressable
        accessibilityHint={presentation.accessibilityHint}
        accessibilityLabel={presentation.accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        className={rowAppearance.className}
        interactionClassName={rowAppearance.interactionClassName}
        interactionOpacity={rowAppearance.interactionOpacity}
        style={folderRow ? rowAppearance.style : rowAppearance.cardStyle}
        {...rowPressHandlers(close)}
      >
        {folderRow ? (
          <View
            className={sidebarPane ? undefined : PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME}
            style={rowAppearance.projectFolderContentStyle}
          >
            {cardInner}
          </View>
        ) : sidebarPane ? (
          cardInner
        ) : (
          <View className={THREAD_LIST_ROW_CONTENT_CLASS_NAME} style={rowAppearance.contentStyle}>
            {cardInner}
          </View>
        )}
      </RowPressable>
    );

  const canUseMenu = menuActions.length > 0;
  const withMenu = (close: () => void) =>
    canUseMenu ? (
      <Menu
        accessibilityLabel={presentation.accessibilityLabel}
        actions={menuActions}
        onPressAction={handleMenuAction}
        shouldOpenOnLongPress
      >
        {rowBody(close)}
      </Menu>
    ) : (
      rowBody(close)
    );

  return (
    <View collapsable={false}>
      {snoozeSheet({
        group: true,
        presets: props.snoozePresets,
        shown: props.resolvedSnoozePresets,
        shownMinute: props.snoozePresetMinute,
        onSnooze: (time, note) => runGroupAction("snooze", time, note),
      })}
      {primarySwipeAction === null ? (
        <View style={rowAppearance.swipeContainerStyle}>{withMenu(() => {})}</View>
      ) : (
        <ThreadSwipeable
          dormant={dormant}
          threadKey={presentation.rowIdentity}
          backgroundColor={rowAppearance.swipeBackgroundColor}
          compactActions={presentation.slim}
          containerStyle={rowAppearance.swipeContainerStyle}
          enableTrackpadSwipe
          fullSwipeAction={swipeDescriptors.fullSwipeAction}
          fullSwipeWidth={props.fullSwipeWidth ?? windowWidth - 32}
          listAnimatesLayout
          onDelete={() => undefined}
          onSwipeableClose={props.onSwipeableClose}
          onSwipeableWillOpen={props.onSwipeableWillOpen}
          primaryAction={primarySwipeAction}
          secondaryAction={secondarySwipeAction}
          resetKey={presentation.resetKey}
          simultaneousWith={props.simultaneousSwipeGesture}
          threadTitle={group.name}
        >
          {withMenu}
        </ThreadSwipeable>
      )}
      <ThreadRowHairline
        pane={props.pane}
        visible={THREAD_LIST_ROW_DIVIDERS && props.showTrailingDivider === true}
      />
    </View>
  );
});
