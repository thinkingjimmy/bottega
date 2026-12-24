/**
 * [INPUT]: A single-row mobile group workspace model, pane styling, environment capabilities/permissions, swipe preferences, and thread action callbacks.
 * [OUTPUT]: A clean non-splitting mobile group row with urgency subtitle, anchor navigation, whole-group swipe actions, and whole-group context menu.
 * [POS]: Renders thread-group workspace entries in HomeScreen and ThreadNavigationSidebar without tree rails or expanded child rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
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
import { useGT, useMessages } from "gt-react-native";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { type GestureResponderEvent, useWindowDimensions, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { RowPressable } from "../../../components/ui/RowPressable";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useNowAfter } from "../../../lib/clock";
import { cn } from "../../../lib/cn";
import { appAtomRegistry } from "../../../state/atom-registry";
import type { ThreadRowPermissions } from "../../../state/thread-row-permissions";
import { environmentThreadShells } from "../../../state/threads";
import { useSwipeRowDormant } from "../../home/swipe-row-activation";
import { ThreadSwipeable } from "../../home/thread-swipe-actions";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import { useScaledTextRole } from "../../settings/appearance/useScaledTextRole";
import { chooseLetterTime, LETTER_ACTION, MobileSnoozeLetterSheet } from "./MobileSnoozeLetter";
import { CustomSnoozeSheet } from "../../threads/CustomSnoozeSheet";
import { ThreadGroupIcon } from "../../threads/ThreadGroupEditSheet";
import {
  getThreadListRowAppearance,
  PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME,
  selectedThreadRowColors,
  THREAD_LIST_ROW_CONTENT_CLASS_NAME,
  THREAD_LIST_ROW_DIVIDERS,
} from "../../threads/thread-list-row-appearance";
import { ungroupThreadGroup } from "../../threads/threadGroupActions";
import { resolveThreadListSnoozePresets, type ProjectFolderDot } from "../../threads/threadList";
import type { ThreadSwipePreferences } from "../settings/threadSwipeActions.logic";
import {
  buildMobileGroupMenuActions,
  resolveMobileGroupNewThreadDestinations,
  type MobileGroupActionKind,
  type MobileGroupUrgencyKind,
  type MobileThreadGroupRowModel,
} from "./mobileGroupList.logic";
import {
  buildMobileGroupSnoozePresetActions,
  buildMobileGroupSwipeDescriptors,
  executeMobileGroupAction,
  resolveLiveMobileGroupTargets,
  resolveMobileGroupMenuDispatch,
  resolveMobileGroupRowCapabilities,
  resolveMobileGroupRowPresentation,
  type MobileGroupSwipeButtonDescriptor,
} from "./mobileThreadGroupRow.logic";

const GROUP_DOT_CLASS_NAME: Record<ProjectFolderDot, string> = {
  attention: "bg-warning-foreground",
  failed: "bg-danger-foreground",
  unread: "bg-adaptive-emerald-600-400",
  working: "bg-adaptive-sky-600-400",
};

function urgencyStatusTextClassName(kind: MobileGroupUrgencyKind, fallback: string): string {
  switch (kind) {
    case "approval":
    case "limited":
      return "text-warning-foreground";
    case "input":
    case "action":
      return "text-adaptive-indigo-600-300";
    case "request":
      return "text-adaptive-fuchsia-600-300";
    case "failed":
      return "text-danger-foreground";
    case "working":
      return "text-adaptive-sky-600-400";
    case "unread":
      return "text-adaptive-emerald-700-300";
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
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const { colors: theme } = useControlTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const titleTypography = useScaledTextRole("body");
  const sidebarPane = props.pane === "sidebar";
  const folderRow = props.inProjectFolder === true;
  const selected = groupItem.isSelected;
  const dormant = useSwipeRowDormant(props.activationKey);
  const rowAppearance = getThreadListRowAppearance(theme, sidebarPane, selected);

  const iconSize =
    sidebarPane || folderRow ? 18 : Math.round(titleTypography.fontSize * 1.2 * fontScale);
  const titleLineHeight = titleTypography.lineHeight * fontScale;
  const titleTextInset = iconSize + 8;

  const rowIdentity = `group:${section}:${group.id}`;
  const [boundIdentity, setBoundIdentity] = useState(rowIdentity);
  const [letter, setLetter] = useState<{ row: string; time: string } | null>(null);
  const [customSnoozeOpen, setCustomSnoozeOpen] = useState(false);
  if (boundIdentity !== rowIdentity) {
    setBoundIdentity(rowIdentity);
    setCustomSnoozeOpen(false);
    setLetter(null);
  }
  const rowIdentityRef = useRef<string | null>(rowIdentity);
  const pressStartX = useRef<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks recycled row identity for imperative Dialog.choose callbacks
  useLayoutEffect(() => {
    rowIdentityRef.current = rowIdentity;
    pressStartX.current = null;
    return () => {
      rowIdentityRef.current = null;
      pressStartX.current = null;
    };
  }, [rowIdentity]);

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

  const snoozePresets = useMemo(
    () =>
      capabilities.canSnoozeNow && props.snoozePresetMinute && props.resolvedSnoozePresets
        ? props.resolvedSnoozePresets
        : resolveThreadListSnoozePresets(
            {
              secondary: capabilities.canSnoozeNow ? "snooze" : null,
              now: props.snoozePresetMinute ?? snoozeGateNow,
              presets: props.snoozePresets,
            },
            m,
          ),
    [
      capabilities.canSnoozeNow,
      m,
      props.resolvedSnoozePresets,
      props.snoozePresetMinute,
      props.snoozePresets,
      snoozeGateNow,
    ],
  );

  const snoozePresetActions = useMemo(
    () => [
      ...buildMobileGroupSnoozePresetActions(snoozePresets, m),
      { id: LETTER_ACTION, title: gt`Write to your future self`, image: "envelope", subtitle: "" },
    ],
    [gt, m, snoozePresets],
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
      if (nativeEvent.event === LETTER_ACTION) {
        chooseLetterTime(props.snoozePresets, m, (time) => setLetter({ row: rowIdentity, time }));
        return;
      }
      const result = resolveMobileGroupMenuDispatch(
        {
          event: nativeEvent.event,
          group,
          destinations,
          displayedSnoozePresets: snoozePresets,
          snoozePresets: props.snoozePresets,
          now: new Date(),
        },
        m,
      );
      switch (result.kind) {
        case "new-thread":
          onNewThreadInGroup(result.project, result.group);
          return;
        case "group-action":
          runGroupAction(result.action, result.snoozedUntil);
          return;
        case "open-custom-snooze":
          setCustomSnoozeOpen(true);
          return;
        case "snooze-expired":
          Dialog.alert(
            gt`Could not snooze group`,
            gt`That snooze time has passed. Choose another time.`,
          );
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
    [
      destinations,
      group,
      gt,
      m,
      navigation,
      onNewThreadInGroup,
      props.snoozePresets,
      runGroupAction,
      rowIdentity,
      snoozePresets,
    ],
  );

  const menuActions = useMemo(
    () =>
      buildMobileGroupMenuActions(
        {
          section,
          destinations,
          snoozePresetActions,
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
      snoozePresetActions,
    ],
  );

  const snoozeDialogTitle = gt`Snooze until`;
  const openSnoozeChoices = () => {
    const originIdentity = rowIdentity;
    Dialog.choose(
      snoozeDialogTitle,
      snoozePresetActions.map((item) => ({
        text: [item.title, item.subtitle].filter(Boolean).join(" · "),
        onPress: () => {
          if (rowIdentityRef.current !== originIdentity) return;
          handleMenuAction({ nativeEvent: { event: item.id } });
        },
      })),
    );
  };

  const swipeDescriptors = buildMobileGroupSwipeDescriptors(
    {
      group,
      section,
      capabilities,
      threadSwipes: props.threadSwipes,
      onRunGroupAction: (action) => runGroupAction(action),
      onOpenSnoozeChoices: openSnoozeChoices,
    },
    m,
  );

  const attachSwipeMenu = (descriptor: MobileGroupSwipeButtonDescriptor | null) =>
    descriptor === null
      ? null
      : descriptor.hasSnoozeMenu
        ? {
            accessibilityLabel: descriptor.accessibilityLabel,
            icon: descriptor.icon,
            label: descriptor.label,
            menu: {
              actions: snoozePresetActions,
              onPressAction: handleMenuAction,
              title: snoozeDialogTitle,
            },
            onPress: descriptor.onPress,
          }
        : {
            accessibilityLabel: descriptor.accessibilityLabel,
            icon: descriptor.icon,
            label: descriptor.label,
            onPress: descriptor.onPress,
          };

  const primarySwipeAction = attachSwipeMenu(swipeDescriptors.primary);
  const secondarySwipeAction = attachSwipeMenu(swipeDescriptors.secondary);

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

  const rowPressHandlers = (close: () => void) => ({
    onPressIn:
      primarySwipeAction === null
        ? (event: GestureResponderEvent) => {
            pressStartX.current = event.nativeEvent.pageX;
          }
        : undefined,
    onPress: (event: GestureResponderEvent) => {
      if (
        primarySwipeAction === null &&
        pressStartX.current !== null &&
        Math.abs(event.nativeEvent.pageX - pressStartX.current) > 8
      ) {
        return;
      }
      close();
      onSelectThread(anchorThread);
    },
  });

  const groupIcon = group.icon ? (
    <ThreadGroupIcon icon={group.icon} size={iconSize} />
  ) : (
    <SymbolView
      name={presentation.defaultIconSymbol}
      size={Math.max(14, iconSize - 2)}
      tintColorClassName={
        selected ? selectedThreadRowColors.iconTintClassName : rowAppearance.mutedIconTintClassName
      }
      type="monochrome"
    />
  );

  const cardInner = (
    <>
      <View className="flex-row items-center gap-2">
        <View
          className="shrink-0 items-center justify-center"
          style={{ width: iconSize, height: sidebarPane || folderRow ? 18 : titleLineHeight }}
        >
          {groupIcon}
        </View>
        <Text
          className={cn(
            "min-w-0 flex-1 font-t3-medium",
            sidebarPane || folderRow ? "text-sm" : "text-base",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.foregroundClassName,
          )}
          numberOfLines={1}
        >
          {group.name}
        </Text>
        <View className="shrink-0 flex-row items-center gap-1.5">
          {groupItem.isPinned ? (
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
          {presentation.showPullRequests ? (
            <View className="flex-row items-center gap-0.5" testID="mobile-group-pr-badge">
              <SymbolView
                name={PullRequestGlyph.pullRequest}
                size={11}
                tintColorClassName={
                  selected
                    ? selectedThreadRowColors.mutedIconTintClassName
                    : rowAppearance.mutedIconTintClassName
                }
                type="monochrome"
              />
              <Text
                className={cn(
                  "text-xs tabular-nums",
                  selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : rowAppearance.mutedForegroundClassName,
                )}
              >
                {presentation.pullRequestLabel}
              </Text>
            </View>
          ) : null}
          {groupItem.dot !== null ? (
            <View
              testID="mobile-group-status-dot"
              className={cn("h-2 w-2 rounded-full", GROUP_DOT_CLASS_NAME[groupItem.dot])}
            />
          ) : null}
          <Text
            testID="mobile-group-count"
            className={cn(
              "text-xs tabular-nums",
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.tertiaryForegroundClassName,
            )}
          >
            {presentation.trailingBadgeText}
          </Text>
        </View>
      </View>
      <View
        className="mt-0.5 flex-row items-center"
        style={{ paddingLeft: titleTextInset }}
        testID="mobile-group-subtitle"
      >
        {subtitle.highlightTitle ? (
          <Text
            className={cn(
              "min-w-0 shrink text-xs",
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.mutedForegroundClassName,
            )}
            numberOfLines={1}
          >
            {subtitle.highlightTitle}
          </Text>
        ) : null}
        {subtitle.statusLabel ? (
          <Text
            className={cn(
              "shrink-0 text-xs font-t3-medium",
              selected
                ? selectedThreadRowColors.foregroundClassName
                : urgencyStatusTextClassName(
                    urgentSummary.kind,
                    rowAppearance.mutedForegroundClassName,
                  ),
            )}
            numberOfLines={1}
          >
            {subtitle.highlightTitle ? ` · ${subtitle.statusLabel}` : subtitle.statusLabel}
          </Text>
        ) : null}
        {presentation.showSubtitleCount ? (
          <Text
            className={cn(
              "shrink-0 text-xs",
              selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.tertiaryForegroundClassName,
            )}
            numberOfLines={1}
          >
            {subtitle.highlightTitle || subtitle.statusLabel
              ? ` · ${subtitle.countLabel}`
              : subtitle.countLabel}
          </Text>
        ) : null}
      </View>
    </>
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
          <View
            className="shrink-0 items-center justify-center opacity-55"
            style={{ width: iconSize }}
          >
            {groupIcon}
          </View>
          <View className="min-w-0 flex-1">
            <Text
              className={cn(
                sidebarPane ? "text-sm" : "text-base",
                selected
                  ? selectedThreadRowColors.foregroundClassName
                  : rowAppearance.mutedForegroundClassName,
              )}
              numberOfLines={1}
            >
              {group.name}
            </Text>
            <Text
              testID="mobile-group-subtitle"
              className={cn(
                "text-xs",
                selected
                  ? selectedThreadRowColors.mutedForegroundClassName
                  : rowAppearance.tertiaryForegroundClassName,
              )}
              numberOfLines={1}
            >
              {subtitle.countLabel}
            </Text>
          </View>
          {presentation.showPullRequests ? (
            <View className="shrink-0 flex-row items-center gap-0.5" testID="mobile-group-pr-badge">
              <SymbolView
                name={PullRequestGlyph.pullRequest}
                size={11}
                tintColorClassName={
                  selected
                    ? selectedThreadRowColors.mutedIconTintClassName
                    : rowAppearance.mutedIconTintClassName
                }
                type="monochrome"
              />
              <Text
                className={cn(
                  "text-xs tabular-nums",
                  selected
                    ? selectedThreadRowColors.mutedForegroundClassName
                    : rowAppearance.mutedForegroundClassName,
                )}
              >
                {presentation.pullRequestLabel}
              </Text>
            </View>
          ) : null}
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
                  "text-xs tabular-nums",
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
                sidebarPane ? "font-mono text-xs tabular-nums" : "font-mono text-sm tabular-nums",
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
            className={PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME}
            style={rowAppearance.projectFolderContentStyle}
          >
            {cardInner}
          </View>
        ) : sidebarPane ? (
          cardInner
        ) : (
          <View>
            <View className={THREAD_LIST_ROW_CONTENT_CLASS_NAME} style={rowAppearance.contentStyle}>
              {cardInner}
            </View>
            {THREAD_LIST_ROW_DIVIDERS && props.showTrailingDivider !== false ? (
              <View className="ml-5 h-px bg-border-subtle" />
            ) : null}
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
      {letter?.row === rowIdentity ? (
        <MobileSnoozeLetterSheet
          time={letter.time}
          onClose={() => setLetter(null)}
          onSend={(time, text) => runGroupAction("snooze", time, text)}
        />
      ) : null}
      {customSnoozeOpen ? (
        <CustomSnoozeSheet
          onClose={() => setCustomSnoozeOpen(false)}
          onSnooze={(snoozedUntil) => runGroupAction("snooze", snoozedUntil)}
        />
      ) : null}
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
    </View>
  );
});
