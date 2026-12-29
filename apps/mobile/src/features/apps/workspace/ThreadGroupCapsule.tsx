/**
 * [INPUT]: Active thread shell, cross-environment group member shells, live side chats, capsule layout metrics, and navigation/triage hooks.
 * [OUTPUT]: Group-member atom family, animated member selection, floating workspace capsule, native Group Sheet, and ThreadHeader group menu hook.
 * [POS]: Implements Bottega's mobile thread-group workspace switcher, segmented sheet, and header group management without duplicating Side Chats UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { normalizeConnectionRowStatus } from "@t3tools/client-runtime/bottega/environment-availability";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { arrayElementsEqual } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";
import * as Haptics from "expo-haptics";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { use, useCallback, useState, type ReactNode, type Ref, type RefObject } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormSheet } from "react-native-screens";
import { useResolveClassNames } from "uniwind";

import type { ComposerEditorHandle } from "../../../components/ComposerEditor";
import type { AppBarMenuItem } from "../../../components/ui/AppBar.types";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { ListSection } from "../../../components/ui/ListSection";
import { Menu } from "../../../components/ui/Menu";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { useNowAfter, useNowMinuteMs } from "../../../lib/clock";
import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { uuidv4 } from "../../../lib/uuid";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { useProjects, useServerConfigs } from "../../../state/entities";
import { serverEnvironment } from "../../../state/server";
import { readEnvironmentScope, readEnvironmentScopeDenied } from "../../../state/session";
import { environmentThreadShells } from "../../../state/threads";
import { useThreadListActions } from "../../home/useThreadListActions";
import { useWorkspaceBackNavigation } from "../../layout/workspace/useAndroidWorkspaceNavigation";
import { useSelectWorkspaceDetail } from "../../layout/workspace/useSelectWorkspaceDetail";
import { useMobileSnooze, type SnoozeConfirmContext } from "./MobileSnoozeSheet";
import { isFocusedThreadRoute, type SwipeBackPrimaryActionId } from "./threadSwipeBackTriage.logic";
import { publishPendingSwipeBackSnooze } from "./ThreadSwipeBackTriageContext";
import type { ThreadGroupSwipeBackTriage } from "./ThreadSwipeBackTriage";
import { ThreadGroupIcon } from "../../threads/ThreadGroupEditSheet";
import { ThreadInspectorNavigationContext } from "../../threads/thread-inspector-navigation";
import { removeThreadFromGroup, ungroupThreadGroup } from "../../threads/threadGroupActions";
import { threadTitleDeadline } from "../../threads/threadList";
import { useThreadListNow } from "../../threads/use-thread-list-now";
import { IOS_SETTINGS_GROUP_RADIUS, IosSettingsStyleContext } from "../settings/iosSettingsStyle";
import { AndroidCenteredSheetHeader } from "./AndroidCenteredSheetHeader";
import { remoteControlStatusText } from "../connect/remoteControlStatus";
import { environmentAvailabilityByIdAtom } from "./environmentAvailabilityAtom";
import { createSheetDismissCoordinator } from "./thread-details/threadDetailsSheet.logic";
import { useGroupSwitch } from "./ThreadGroupMotion";
import {
  buildGroupDraftNavigationDetail,
  buildGroupMemberNavigationDetail,
  deriveMobileGroupMembers,
  executeSettleGroupMember,
  resolveGroupNewThreadDestinations,
  resolveGroupSheetInitialDetent,
  resolveGroupSwitchDirection,
  resolveGroupWorkspaceCapsulePresentation,
  resolveMobileGroupHeaderState,
  resolveSettleCurrentGroupMemberOutcome,
  type MobileGroupDestination,
  type MobileGroupMemberItem,
  type MobileWorkspaceCapsuleStatus,
} from "./threadGroupCapsule.logic";
import {
  SideChatSheetRow,
  useThreadSideChatsCapsule,
  type FloatingSideChatsControlProps,
} from "./ThreadSideChatsCapsule";
import type { MobileSideChatItem } from "./threadSideChatsCapsule.logic";

const EMPTY_GROUP_SHELLS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_GROUP_SHELLS_ATOM = Atom.make(EMPTY_GROUP_SHELLS);

/** Aligns grouped row hairlines after px-4 (16px) + 32px badge + gap-3 (12px). */
const GROUP_ROW_SEPARATOR_INSET = 60;

const DOT_CLASS_BY_STATUS: Record<Exclude<MobileWorkspaceCapsuleStatus, "ready">, string> = {
  input: "bg-adaptive-indigo-600-300",
  action: "bg-warning-foreground",
  approval: "bg-warning-foreground",
  request: "bg-warning-foreground",
  limited: "bg-warning-foreground",
  failed: "bg-adaptive-rose-600-400",
  working: "bg-adaptive-sky-600-400",
  preparing: "bg-adaptive-sky-600-400",
  queued: "bg-adaptive-sky-600-400",
  waiting: "bg-foreground-muted",
  reconnecting: "bg-warning-foreground",
  connecting: "bg-warning-foreground",
  unread: "bg-adaptive-sky-600-400",
  offline: "bg-foreground-muted",
};

const SUBTITLE_CLASS_BY_STATUS: Record<MobileWorkspaceCapsuleStatus, string> = {
  input: "font-t3-medium text-adaptive-indigo-600-300",
  action: "font-t3-medium text-warning-foreground",
  approval: "font-t3-medium text-warning-foreground",
  request: "font-t3-medium text-warning-foreground",
  limited: "font-t3-medium text-warning-foreground",
  failed: "font-t3-medium text-adaptive-rose-600-400",
  working: "font-t3-medium text-adaptive-sky-600-400",
  preparing: "font-t3-medium text-adaptive-sky-600-400",
  queued: "font-t3-medium text-adaptive-sky-600-400",
  waiting: "text-foreground-muted",
  reconnecting: "font-t3-medium text-warning-foreground",
  connecting: "font-t3-medium text-warning-foreground",
  unread: "font-t3-medium text-adaptive-sky-600-400",
  offline: "text-foreground-muted",
  ready: "text-foreground-muted",
};

/**
 * Quiet atom family listing every visible non-archived shell sharing `groupId` across connected
 * environments while shielding consumers from per-token streaming updates.
 */
export const quietGroupMemberShellsAtomFamily = Atom.family((groupId: string) => {
  let previous: ReadonlyArray<EnvironmentThreadShell> = EMPTY_GROUP_SHELLS;
  return Atom.make((get) => {
    const visibleShells = filterVisibleThreadListThreads(
      get(environmentThreadShells.visibleThreadShellsAtom),
      { delegatedUnderParent: get(environmentThreadShells.delegatedUnderParentAtom) },
    );
    const next: EnvironmentThreadShell[] = [];
    for (const shell of visibleShells) {
      if (shell.group?.id !== groupId) continue;
      const quiet = get(
        environmentThreadShells.quietThreadShellAtom({
          environmentId: shell.environmentId,
          threadId: shell.id,
        }),
      );
      next.push(quiet ?? shell);
    }
    if (next.length === 0) {
      previous = EMPTY_GROUP_SHELLS;
      return previous;
    }
    if (arrayElementsEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`mobile-quiet-group-member-shells:${groupId}`));
});

/** Reads non-archived thread shells for a group without streaming chunk churn. */
export function useQuietGroupMemberShells(
  groupId: string | null,
): ReadonlyArray<EnvironmentThreadShell> {
  return useAtomValue(
    groupId === null ? EMPTY_GROUP_SHELLS_ATOM : quietGroupMemberShellsAtomFamily(groupId),
  );
}

function useGroupDestinationHelpers() {
  const projects = useProjects();
  const serverConfigs = useServerConfigs();
  const projectByKey = new Map(
    projects.map((project) => [scopedProjectKey(project.environmentId, project.id), project]),
  );

  const resolveProjectLabel = (projectRef: ScopedProjectRef): string | null => {
    const project = projectByKey.get(
      scopedProjectKey(projectRef.environmentId, projectRef.projectId),
    );
    if (!project) return null;
    const config = serverConfigs.get(projectRef.environmentId);
    if (!config || config.settings.threadGroupsEnabled !== true) return null;
    if (!readEnvironmentScope(projectRef.environmentId, AuthOrchestrationOperateScope)) return null;
    return project.title;
  };

  const resolveEnvironmentLabel = (environmentId: EnvironmentId): string | null =>
    serverConfigs.get(environmentId)?.environment.label ?? null;

  return {
    projectByKey,
    resolveProjectLabel,
    resolveEnvironmentLabel,
  };
}

function canEditGroupMembers(members: ReadonlyArray<EnvironmentThreadShell>): boolean {
  return (
    members.length > 0 &&
    members.every((member) =>
      readEnvironmentScope(member.environmentId, AuthOrchestrationOperateScope),
    )
  );
}

function canTriageGroupMember(member: EnvironmentThreadShell): boolean {
  return !readEnvironmentScopeDenied(member.environmentId, AuthOrchestrationOperateScope);
}

function GroupCapsuleIndicator(props: {
  readonly group: ThreadGroup;
  readonly status: MobileWorkspaceCapsuleStatus;
}) {
  if (props.status === "ready") {
    if (props.group.icon) {
      return <ThreadGroupIcon icon={props.group.icon} size={14} />;
    }
    return (
      <SymbolView
        name="rectangle.3.group"
        size={14}
        type="monochrome"
        tintColorClassName="accent-foreground-muted"
      />
    );
  }
  return (
    <View className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASS_BY_STATUS[props.status])} />
  );
}

export interface FloatingGroupWorkspaceControlProps {
  readonly group: ThreadGroup;
  readonly otherActiveMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly otherSettledMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly sideChats: ReadonlyArray<MobileSideChatItem>;
  readonly sheetOpen: boolean;
  readonly canOperateThread: boolean;
  readonly onSwitchToMember: (shell: EnvironmentThreadShell) => void;
  readonly onOpenSheet: () => void;
  readonly onSettleMember: (member: MobileGroupMemberItem) => void;
  readonly onRemoveMember: (member: MobileGroupMemberItem) => void;
}

/**
 * Group workspace segment embedded inside FloatingWorkingControl's 44px Liquid Glass capsule.
 * Reuses the 3-tier adaptive width strategy (`single` / `count` / `compact`) and absorbs
 * coexisting Side Chats into a single capsule trigger so the pill never splits into competing parts.
 */
export function FloatingGroupWorkspaceButton(
  props: FloatingGroupWorkspaceControlProps & {
    readonly crowded: boolean;
    readonly availableWidth: number;
  },
) {
  const gt = useGT();
  const { fontScale } = useWindowDimensions();
  const presentation = resolveGroupWorkspaceCapsulePresentation({
    otherActiveMembers: props.otherActiveMembers,
    otherSettledMembers: props.otherSettledMembers,
    sideChats: props.sideChats,
    crowded: props.crowded,
    availableWidth: props.availableWidth,
    fontScale,
  });
  if (presentation === null) return null;

  const single = presentation.singleMember;
  const singleTitle = single
    ? single.title.length > 0
      ? single.title
      : gt`New thread`
    : undefined;

  const handlePress = () => {
    void Haptics.selectionAsync();
    Keyboard.dismiss();
    if (presentation.action === "open-group-member" && single !== null) {
      props.onSwitchToMember(single.shell);
      return;
    }
    props.onOpenSheet();
  };

  const countLabel =
    presentation.sideChatCount > 0
      ? gt`${plural(
          { count: presentation.count },
          {
            one: part`${{ count: presentation.count }} thread`,
            other: part`${{ count: presentation.count }} threads`,
          },
        )}`
      : gt`${plural(
          { count: presentation.count },
          {
            one: part`${{ count: presentation.count }} in group`,
            other: part`${{ count: presentation.count }} in group`,
          },
        )}`;

  const accessibilityLabel =
    presentation.action === "open-group-member" && single !== null && singleTitle !== undefined
      ? single.status === "approval" || single.status === "action" || single.status === "request"
        ? gt`Switch to ${{ title: singleTitle }}, needs approval`
        : single.status === "input"
          ? gt`Switch to ${{ title: singleTitle }}, needs input`
          : gt`Switch to ${{ title: singleTitle }}`
      : gt`${{ group: props.group.name }}, ${{ summary: countLabel }}`;

  const button = (
    <Pressable
      testID="floating-group-capsule-button"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={
        presentation.action === "open-sheet"
          ? gt`Opens the list of threads in this group`
          : gt`Switches directly to the other active thread in this group`
      }
      onPress={handlePress}
      className={cn(
        "h-11 shrink-0 flex-row items-center active:opacity-70",
        presentation.mode === "compact" ? "gap-1.5 px-3" : "gap-2 px-3.5",
      )}
    >
      <GroupCapsuleIndicator group={props.group} status={presentation.priorityStatus} />
      {presentation.mode === "single" ? (
        <>
          <Text
            className="shrink font-t3-medium text-xs text-foreground"
            style={{ maxWidth: presentation.titleMaxWidth }}
            numberOfLines={1}
          >
            {singleTitle}
          </Text>
          <SymbolView
            name="chevron.right"
            size={10}
            weight="semibold"
            type="monochrome"
            tintColorClassName="accent-foreground-muted"
          />
        </>
      ) : presentation.mode === "count" ? (
        <>
          <Text
            className="shrink font-t3-medium text-xs text-foreground tabular-nums"
            style={{ maxWidth: presentation.labelMaxWidth }}
            numberOfLines={1}
          >
            {countLabel}
          </Text>
          <SymbolView
            name={props.sheetOpen ? "chevron.down" : "chevron.up"}
            size={10}
            weight="semibold"
            type="monochrome"
            tintColorClassName="accent-foreground-muted"
          />
        </>
      ) : (
        <Text className="font-t3-medium text-xs text-foreground tabular-nums" numberOfLines={1}>
          {presentation.count}
        </Text>
      )}
    </Pressable>
  );

  if (single === null) {
    return button;
  }

  const canModifySingle = props.canOperateThread && canTriageGroupMember(single.shell);
  const menuActions = [
    {
      id: "open-sheet",
      title: gt`Show all in group`,
      image: "rectangle.3.group",
    },
    ...(canModifySingle
      ? [
          {
            id: "settle",
            title: gt({ context: "verb, thread action" })`Settle`,
            image: "checkmark",
          },
          {
            id: "remove",
            title: gt`Remove from group`,
            image: "list.bullet.indent",
            attributes: { destructive: true as const },
          },
        ]
      : []),
  ];

  return (
    <Menu
      shouldOpenOnLongPress
      title={singleTitle}
      actions={menuActions}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "open-sheet") {
          props.onOpenSheet();
        } else if (nativeEvent.event === "settle") {
          props.onSettleMember(single);
        } else if (nativeEvent.event === "remove") {
          props.onRemoveMember(single);
        }
      }}
    >
      {button}
    </Menu>
  );
}

function GroupMemberSheetRow(props: {
  readonly member: MobileGroupMemberItem;
  readonly nowMs: number;
  readonly separated: boolean;
  readonly contextTag: string | null;
  readonly canOperate: boolean;
  readonly rippleColor: string | undefined;
  readonly onPress: () => void;
  readonly onSettle: () => void;
  readonly onReopen: () => void;
  readonly onRemoveFromGroup: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { member } = props;
  const hostAvailability = useAtomValue(environmentAvailabilityByIdAtom, (byId) =>
    byId.get(member.environmentId),
  );
  const title = member.title.length > 0 ? member.title : gt`New thread`;

  // The shared answer about the host: a computer that is off or paused is not on its way.
  const status = normalizeConnectionRowStatus(member.status, hostAvailability);

  const statusText = member.isSettled
    ? gt({ context: "thread status" })`Settled`
    : status === "input"
      ? gt`Needs input`
      : status === "approval" || status === "action" || status === "request"
        ? gt`Needs approval`
        : status === "limited"
          ? gt({ context: "thread status" })`Rate limited`
          : status === "failed"
            ? gt({ context: "thread status" })`Failed`
            : status === "connecting"
              ? gt({ context: "connection status" })`Connecting`
              : status === "reconnecting"
                ? gt({ context: "connection status" })`Reconnecting`
                : status === "offline"
                  ? (remoteControlStatusText(hostAvailability, gt) ??
                    gt({ context: "connection status" })`Offline`)
                  : status === "preparing"
                    ? gt`Starting…`
                    : status === "queued"
                      ? gt({ context: "thread status" })`Queued`
                      : status === "waiting"
                        ? gt({ context: "thread status" })`Waiting`
                        : status === "working"
                          ? gt`Working`
                          : status === "unread"
                            ? gt({ context: "thread status" })`Completed`
                            : member.isSnoozed
                              ? gt({ context: "thread status" })`Snoozed`
                              : formatCompactRelativeTime(member.updatedAt, messages, props.nowMs);

  const subtitleParts = [
    member.isCurrent ? gt({ context: "badge, active group member" })`Viewing` : null,
    statusText,
    props.contextTag,
  ].filter((value): value is string => Boolean(value));
  const subtitle = subtitleParts.join(" · ");

  const canModify = props.canOperate && canTriageGroupMember(member.shell);
  const quickActionLabel = member.isSettled
    ? gt({ context: "verb, reopen settled thread" })`Reopen`
    : gt({ context: "verb, thread action" })`Settle`;

  const row = (
    <RowPressable
      testID={`group-sheet-member-${member.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      accessibilityState={{ selected: member.isCurrent }}
      accessibilityActions={
        canModify
          ? [
              {
                name: member.isSettled ? "reopen" : "settle",
                label: quickActionLabel,
              },
              {
                name: "remove",
                label: gt`Remove from group`,
              },
            ]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (!canModify) return;
        if (event.nativeEvent.actionName === "settle") props.onSettle();
        else if (event.nativeEvent.actionName === "reopen") props.onReopen();
        else if (event.nativeEvent.actionName === "remove") props.onRemoveFromGroup();
      }}
      android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
      unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
      className={cn("bg-grouped-card", member.isCurrent && "bg-subtle/60")}
      onPress={props.onPress}
    >
      <View className="min-h-[54px] flex-row items-center gap-3 py-2.5 ps-4 pe-2.5">
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className={cn(
            "relative size-8 shrink-0 items-center justify-center rounded-full",
            member.isCurrent ? "bg-foreground/[0.14]" : "bg-foreground/[0.08]",
          )}
        >
          <SymbolView
            name={member.isSettled ? "checkmark.circle.fill" : "text.bubble"}
            size={15}
            type="monochrome"
            weight="medium"
            tintColorClassName={member.isSettled ? "accent-foreground-muted" : "accent-icon"}
          />
          {!member.isSettled && member.status !== "ready" ? (
            <View
              className={cn(
                "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-[1.5px] border-grouped-card",
                DOT_CLASS_BY_STATUS[member.status],
              )}
            />
          ) : null}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            textRole="body"
            className={cn(
              "font-t3-medium",
              member.isSettled ? "text-foreground-muted" : "text-foreground",
            )}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text
            textRole="footnote"
            className={
              member.isSettled ? "text-foreground-muted" : SUBTITLE_CLASS_BY_STATUS[member.status]
            }
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>
        {canModify ? (
          <Pressable
            testID={
              member.isSettled
                ? `group-sheet-reopen-${member.id}`
                : `group-sheet-settle-${member.id}`
            }
            accessibilityRole="button"
            accessibilityLabel={quickActionLabel}
            hitSlop={6}
            onPress={member.isSettled ? props.onReopen : props.onSettle}
            className="size-9 shrink-0 items-center justify-center rounded-full active:bg-subtle"
          >
            <SymbolView
              name={member.isSettled ? "arrow.uturn.backward" : "checkmark.circle"}
              size={16}
              type="monochrome"
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        ) : !member.isCurrent ? (
          <View className="pe-1.5">
            <SymbolView
              name="chevron.right"
              size={14}
              type="monochrome"
              weight="semibold"
              tintColorClassName="accent-chevron"
            />
          </View>
        ) : null}
      </View>
    </RowPressable>
  );

  const menuActions = [
    member.isSettled
      ? {
          id: "reopen",
          title: gt({ context: "verb, reopen settled thread" })`Reopen`,
          image: "arrow.uturn.backward",
        }
      : {
          id: "settle",
          title: gt({ context: "verb, thread action" })`Settle`,
          image: "checkmark",
        },
    {
      id: "remove",
      title: gt`Remove from group`,
      image: "list.bullet.indent",
      attributes: { destructive: true as const },
    },
  ];

  return (
    <>
      {props.separated ? (
        <View
          pointerEvents="none"
          className="bg-foreground/10"
          style={{
            height: StyleSheet.hairlineWidth,
            marginStart: GROUP_ROW_SEPARATOR_INSET,
          }}
        />
      ) : null}
      {canModify ? (
        <Menu
          shouldOpenOnLongPress
          title={title}
          actions={menuActions}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event === "settle") props.onSettle();
            else if (nativeEvent.event === "reopen") props.onReopen();
            else if (nativeEvent.event === "remove") props.onRemoveFromGroup();
          }}
        >
          {row}
        </Menu>
      ) : (
        row
      )}
    </>
  );
}

/**
 * Cross-platform native sheet presenting a thread group's active members (sorted by urgency),
 * settled history, optional coexisting Side Chats section, and "+ New thread in group" footer.
 */
export function ThreadGroupWorkspaceSheet(props: {
  readonly group: ThreadGroup;
  readonly activeMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly settledMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly sideChats: ReadonlyArray<MobileSideChatItem>;
  readonly destinations: ReadonlyArray<MobileGroupDestination>;
  readonly memberContextTag: (member: MobileGroupMemberItem) => string | null;
  readonly canOperateThread: boolean;
  readonly onSwitchToMember: (shell: EnvironmentThreadShell) => void;
  readonly onSettleMember: (member: MobileGroupMemberItem) => void;
  readonly onReopenMember: (member: MobileGroupMemberItem) => void;
  readonly onRemoveMember: (member: MobileGroupMemberItem) => void;
  readonly onStartNewThread: (projectRef: ScopedProjectRef) => void;
  readonly onOpenSideChat: (threadId: ThreadId) => void;
  readonly onDeleteSideChat: (shell: EnvironmentThreadShell) => void;
  readonly onStartNewSideChat: (() => void) | null;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const android = Platform.OS === "android";
  const containerStyle = useResolveClassNames("bg-sheet-solid");
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const rippleColor =
    typeof rippleStyle.backgroundColor === "string" ? rippleStyle.backgroundColor : undefined;
  const { onClose } = props;

  const [sheetOpen, setSheetOpen] = useState(true);
  const [coordinator] = useState(createSheetDismissCoordinator);
  const dismiss = () => setSheetOpen(false);
  const scheduleAction = (action: () => void) => {
    coordinator.schedule(action, () => setSheetOpen(false));
  };
  const handleClosed = () => {
    coordinator.settle(onClose);
  };

  useFocusEffect(useCallback(() => onClose, [onClose]));

  const hasContent =
    props.activeMembers.length + props.settledMembers.length + props.sideChats.length > 0;
  const isOpen = sheetOpen && hasContent;
  const nowMs = useNowMinuteMs(isOpen);
  const [iosInitialDetent] = useState(() =>
    resolveGroupSheetInitialDetent({
      activeCount: props.activeMembers.length,
      settledCount: props.settledMembers.length,
      sideChatCount: props.sideChats.length,
      hasNewThreadAction: props.destinations.length > 0,
      hasNewSideChatAction: props.sideChats.length > 0 && props.onStartNewSideChat !== null,
    }),
  );

  const showGroupHeader = props.sideChats.length > 0 || props.settledMembers.length > 0;
  const title = props.group.name;

  const newThreadRowContent = (
    <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-2.5">
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08]"
      >
        <SymbolView
          name="square.and.pencil"
          size={15}
          type="monochrome"
          weight="medium"
          tintColorClassName="accent-icon"
        />
      </View>
      <Text textRole="body" className="min-w-0 flex-1 font-t3-medium text-foreground">
        {gt`New thread in group`}
      </Text>
      <SymbolView
        name="chevron.right"
        size={14}
        type="monochrome"
        weight="semibold"
        tintColorClassName="accent-chevron"
      />
    </View>
  );

  const body = (
    <View className="gap-4 px-4 pt-1">
      {props.activeMembers.length > 0 ? (
        <View className="gap-1.5">
          {showGroupHeader ? (
            <Text className="px-1.5 text-xs font-t3-medium text-foreground-muted">
              {gt`Group threads`}
            </Text>
          ) : null}
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {props.activeMembers.map((member, index) => (
              <GroupMemberSheetRow
                key={member.key}
                member={member}
                nowMs={nowMs}
                separated={index > 0}
                contextTag={props.memberContextTag(member)}
                canOperate={props.canOperateThread}
                rippleColor={rippleColor}
                onPress={() => {
                  if (member.isCurrent) {
                    dismiss();
                    return;
                  }
                  scheduleAction(() => props.onSwitchToMember(member.shell));
                }}
                onSettle={() => {
                  if (member.isCurrent) {
                    scheduleAction(() => props.onSettleMember(member));
                    return;
                  }
                  props.onSettleMember(member);
                }}
                onReopen={() => props.onReopenMember(member)}
                onRemoveFromGroup={() => {
                  if (member.isCurrent) {
                    scheduleAction(() => props.onRemoveMember(member));
                    return;
                  }
                  props.onRemoveMember(member);
                }}
              />
            ))}
          </ListSection>
        </View>
      ) : null}

      {props.settledMembers.length > 0 ? (
        <View className="gap-1.5">
          <Text className="px-1.5 text-xs font-t3-medium text-foreground-muted">
            {gt({ context: "section header, settled threads" })`Settled`}
          </Text>
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {props.settledMembers.map((member, index) => (
              <GroupMemberSheetRow
                key={member.key}
                member={member}
                nowMs={nowMs}
                separated={index > 0}
                contextTag={props.memberContextTag(member)}
                canOperate={props.canOperateThread}
                rippleColor={rippleColor}
                onPress={() => {
                  if (member.isCurrent) {
                    dismiss();
                    return;
                  }
                  scheduleAction(() => props.onSwitchToMember(member.shell));
                }}
                onSettle={() => props.onSettleMember(member)}
                onReopen={() => props.onReopenMember(member)}
                onRemoveFromGroup={() => {
                  if (member.isCurrent) {
                    scheduleAction(() => props.onRemoveMember(member));
                    return;
                  }
                  props.onRemoveMember(member);
                }}
              />
            ))}
          </ListSection>
        </View>
      ) : null}

      {props.sideChats.length > 0 ? (
        <View className="gap-1.5">
          <Text className="px-1.5 text-xs font-t3-medium text-foreground-muted">
            {gt`Side chats`}
          </Text>
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {props.sideChats.map((item, index) => (
              <SideChatSheetRow
                key={item.id}
                item={item}
                nowMs={nowMs}
                separated={index > 0}
                canDelete={props.canOperateThread}
                rippleColor={rippleColor}
                onOpen={() => scheduleAction(() => props.onOpenSideChat(item.id))}
                onDelete={() => props.onDeleteSideChat(item.shell)}
              />
            ))}
            {props.onStartNewSideChat !== null ? (
              <>
                <View
                  pointerEvents="none"
                  className="bg-foreground/10"
                  style={{
                    height: StyleSheet.hairlineWidth,
                    marginStart: GROUP_ROW_SEPARATOR_INSET,
                  }}
                />
                <RowPressable
                  testID="group-sheet-new-side-chat"
                  accessibilityRole="button"
                  accessibilityLabel={gt`New side chat`}
                  android_ripple={rippleColor ? { color: rippleColor } : undefined}
                  unstable_pressDelay={android ? 50 : undefined}
                  className="bg-grouped-card"
                  onPress={() => {
                    const startNew = props.onStartNewSideChat;
                    if (startNew !== null) scheduleAction(startNew);
                  }}
                >
                  <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-2.5">
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      className="size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08]"
                    >
                      <SymbolView
                        name="plus.bubble"
                        size={16}
                        type="monochrome"
                        weight="medium"
                        tintColorClassName="accent-icon"
                      />
                    </View>
                    <Text textRole="body" className="min-w-0 flex-1 font-t3-medium text-foreground">
                      {gt`New side chat`}
                    </Text>
                    <SymbolView
                      name="chevron.right"
                      size={14}
                      type="monochrome"
                      weight="semibold"
                      tintColorClassName="accent-chevron"
                    />
                  </View>
                </RowPressable>
              </>
            ) : null}
          </ListSection>
        </View>
      ) : null}

      {props.destinations.length === 1 ? (
        <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
          <RowPressable
            testID="group-sheet-new-thread"
            accessibilityRole="button"
            accessibilityLabel={gt`New thread in group`}
            android_ripple={rippleColor ? { color: rippleColor } : undefined}
            unstable_pressDelay={android ? 50 : undefined}
            className="bg-grouped-card"
            onPress={() =>
              scheduleAction(() => props.onStartNewThread(props.destinations[0]!.projectRef))
            }
          >
            {newThreadRowContent}
          </RowPressable>
        </ListSection>
      ) : props.destinations.length > 1 ? (
        <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
          <Menu
            accessible
            accessibilityRole="button"
            accessibilityLabel={gt`New thread in group`}
            shouldOpenOnLongPress={false}
            title={gt`Choose project`}
            actions={props.destinations.map((destination, index) => ({
              id: String(index),
              title: destination.projectLabel,
              ...(destination.environmentLabel ? { subtitle: destination.environmentLabel } : {}),
            }))}
            onPressAction={({ nativeEvent }) => {
              const target = props.destinations[Number(nativeEvent.event)];
              if (target) scheduleAction(() => props.onStartNewThread(target.projectRef));
            }}
          >
            <View testID="group-sheet-new-thread" className="bg-grouped-card">
              {newThreadRowContent}
            </View>
          </Menu>
        </ListSection>
      ) : null}
    </View>
  );

  if (android) {
    return (
      <FormSheet
        isOpen={isOpen}
        detents="fitToContents"
        prefersGrabberVisible={false}
        prefersHorizontalBars
        preferredCornerRadius={28}
        nativeContainerStyle={containerStyle}
        onDismiss={handleClosed}
        onNativeDismiss={handleClosed}
      >
        <BottomSheetContext value>
          <RoutedFormSheetContext value={false}>
            <View collapsable={false} className="bg-sheet-solid">
              <AndroidCenteredSheetHeader title={title} onClose={dismiss} />
              <IosSettingsStyleContext value>
                <ScrollView
                  testID="thread-group-workspace-sheet"
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  className="grow-0 shrink"
                  style={{ maxHeight: height * 0.78 }}
                  contentContainerStyle={{ paddingBottom: 16 }}
                >
                  {body}
                </ScrollView>
              </IosSettingsStyleContext>
            </View>
          </RoutedFormSheetContext>
        </BottomSheetContext>
      </FormSheet>
    );
  }

  return (
    <Sheet
      title={title}
      headerStyle="centered-close"
      open={isOpen}
      initialDetent={iosInitialDetent}
      onClose={handleClosed}
    >
      <IosSettingsStyleContext value>
        <NativeScrollView
          testID="thread-group-workspace-sheet"
          className="flex-1"
          nestedScrollEnabled
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          {body}
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}

function useSwitchToGroupMember() {
  const selectDetail = useSelectWorkspaceDetail();
  const beginSwitch = useGroupSwitch();
  const openInInspector = use(ThreadInspectorNavigationContext);
  // In-place thread replacement keeps Back always returning directly to Home in one step.
  return (
    currentThreadKey: string,
    members: readonly MobileGroupMemberItem[],
    shell: EnvironmentThreadShell,
  ) => {
    Keyboard.dismiss();
    const targetKey = scopedThreadKey(shell.environmentId, shell.id);
    const direction = resolveGroupSwitchDirection(members, currentThreadKey, targetKey);
    if (direction !== 0) beginSwitch?.(currentThreadKey, targetKey, direction);
    if (openInInspector) {
      openInInspector({
        type: "thread",
        environmentId: String(shell.environmentId),
        threadId: String(shell.id),
      });
      return;
    }
    selectDetail(buildGroupMemberNavigationDetail(shell));
  };
}

/**
 * Coordinates the unified bottom floating capsule: renders one group switcher (merging any
 * coexisting Side Chats into a segmented sheet) when grouped with siblings, else falls back.
 */
export function useThreadGroupWorkspaceCapsule(input: {
  readonly selectedThread: EnvironmentThreadShell;
  readonly threadRef: ScopedThreadRef | null;
  readonly canDelete: boolean;
  readonly offersSideChat: boolean;
  readonly isDraft: boolean;
  readonly hasQueuedRunEdit: boolean;
  readonly isSavingQueuedEdit: boolean;
  readonly hasPendingApproval: boolean;
  readonly hasPendingUserInput: boolean;
  readonly showSettledComposer: boolean;
  readonly isProviderSubagent: boolean;
  readonly composerSlotHidden: boolean;
  readonly composerDraftKey: string | null;
  readonly pendingSendOwnerKey: string | null;
  readonly composerEditorRef: RefObject<ComposerEditorHandle | null>;
  readonly onChangeDraftMessage: (value: string) => void;
  readonly onOpenSideChat: (threadId: ThreadId) => void;
}): {
  readonly hasCapsule: boolean;
  readonly groupControlProps: FloatingGroupWorkspaceControlProps | null;
  readonly sideChatsControlProps: FloatingSideChatsControlProps | null;
  readonly sheet: ReactNode;
} {
  const m = useMessages();
  const selectDetail = useSelectWorkspaceDetail();
  const goBack = useWorkspaceBackNavigation();
  const switchMember = useSwitchToGroupMember();
  const triage = useThreadListActions();

  const sideChatsCapsule = useThreadSideChatsCapsule({
    threadRef: input.threadRef,
    canDelete: input.canDelete,
    offersSideChat: input.offersSideChat,
    isDraft: input.isDraft,
    hasQueuedRunEdit: input.hasQueuedRunEdit,
    isSavingQueuedEdit: input.isSavingQueuedEdit,
    hasPendingApproval: input.hasPendingApproval,
    hasPendingUserInput: input.hasPendingUserInput,
    showSettledComposer: input.showSettledComposer,
    isProviderSubagent: input.isProviderSubagent,
    composerSlotHidden: input.composerSlotHidden,
    composerDraftKey: input.composerDraftKey,
    pendingSendOwnerKey: input.pendingSendOwnerKey,
    composerEditorRef: input.composerEditorRef,
    onChangeDraftMessage: input.onChangeDraftMessage,
    onOpenSideChat: input.onOpenSideChat,
  });

  const threadGroupsEnabled = useAtomValue(
    serverEnvironment.threadGroupsEnabledAtom(input.selectedThread.environmentId),
  );
  const activeGroupId =
    !input.isDraft && threadGroupsEnabled && input.selectedThread.archivedAt === null
      ? (input.selectedThread.group?.id ?? null)
      : null;
  const memberShells = useQuietGroupMemberShells(activeGroupId);
  const listNow = useThreadListNow(activeGroupId ? memberShells : []);
  const { projectByKey, resolveProjectLabel, resolveEnvironmentLabel } =
    useGroupDestinationHelpers();

  const [sheetMounted, setSheetMounted] = useState(false);
  const closeSheet = useCallback(() => setSheetMounted(false), []);

  const projection =
    activeGroupId !== null
      ? deriveMobileGroupMembers({
          currentThread: input.selectedThread,
          allShells: memberShells,
          now: listNow,
        })
      : null;

  const otherGroupCount =
    projection === null
      ? 0
      : projection.otherActiveMembers.length + projection.otherSettledMembers.length;

  if (projection === null || otherGroupCount === 0) {
    return {
      hasCapsule: sideChatsCapsule.hasSideChats,
      groupControlProps: null,
      sideChatsControlProps: sideChatsCapsule.controlProps,
      sheet: sideChatsCapsule.sheet,
    };
  }

  const sideChats = sideChatsCapsule.controlProps?.items ?? [];
  const currentThreadKey = scopedThreadKey(
    input.selectedThread.environmentId,
    input.selectedThread.id,
  );

  const switchToGroupMember = (shell: EnvironmentThreadShell) =>
    switchMember(currentThreadKey, projection.allMembers, shell);

  const handleSettleMember = (member: MobileGroupMemberItem) => {
    void executeSettleGroupMember({
      member,
      currentThreadKey,
      activeMembers: projection.activeMembers,
      settleThread: triage.settleThread,
      switchToMember: switchToGroupMember,
      returnHome: goBack,
    });
  };

  const handleReopenMember = (member: MobileGroupMemberItem) => {
    void triage.unsettleThread(member.shell);
  };

  const handleRemoveMember = (member: MobileGroupMemberItem) => {
    removeThreadFromGroup(member.shell, m);
  };

  const handleStartNewThread = (projectRef: ScopedProjectRef) => {
    Keyboard.dismiss();
    selectDetail(
      buildGroupDraftNavigationDetail({
        requestId: uuidv4(),
        projectRef,
        group: projection.group,
      }),
    );
  };

  const destinations = resolveGroupNewThreadDestinations({
    members: projection.allMembers.map((member) => member.shell),
    projectLabel: resolveProjectLabel,
    environmentLabel: resolveEnvironmentLabel,
  });

  const memberContextTag = (member: MobileGroupMemberItem): string | null => {
    const projectName = projection.hasMultipleProjects
      ? (projectByKey.get(scopedProjectKey(member.environmentId, member.projectId))?.title ?? null)
      : null;
    const environmentName = projection.hasMultipleEnvironments
      ? resolveEnvironmentLabel(member.environmentId)
      : null;
    const parts = [projectName, environmentName].filter((value): value is string => Boolean(value));
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  const sheetOpen = sheetMounted && otherGroupCount > 0;
  const groupControlProps: FloatingGroupWorkspaceControlProps = {
    group: projection.group,
    otherActiveMembers: projection.otherActiveMembers,
    otherSettledMembers: projection.otherSettledMembers,
    sideChats,
    sheetOpen,
    canOperateThread: input.canDelete,
    onSwitchToMember: switchToGroupMember,
    onOpenSheet: () => setSheetMounted(true),
    onSettleMember: handleSettleMember,
    onRemoveMember: handleRemoveMember,
  };

  const sheet = sheetMounted ? (
    <ThreadGroupWorkspaceSheet
      group={projection.group}
      activeMembers={projection.activeMembers}
      settledMembers={projection.settledMembers}
      sideChats={sideChats}
      destinations={destinations}
      memberContextTag={memberContextTag}
      canOperateThread={input.canDelete}
      onSwitchToMember={switchToGroupMember}
      onSettleMember={handleSettleMember}
      onReopenMember={handleReopenMember}
      onRemoveMember={handleRemoveMember}
      onStartNewThread={handleStartNewThread}
      onOpenSideChat={input.onOpenSideChat}
      onDeleteSideChat={(shell) => sideChatsCapsule.controlProps?.onDeleteSideChat(shell)}
      onStartNewSideChat={sideChatsCapsule.controlProps?.onStartNewSideChat ?? null}
      onClose={closeSheet}
    />
  ) : null;

  return {
    hasCapsule: true,
    groupControlProps,
    sideChatsControlProps: null,
    sheet,
  };
}

/**
 * Provides group-aware title, subtitle, and group-level management menu actions for ThreadHeader
 * so the inherited header component only needs a single small Bottega integration call.
 * Snooze stays strictly group-level; Settle offers both whole-group and current-thread settle.
 */
export function useThreadGroupHeaderControl(input: {
  readonly thread: EnvironmentThreadShell | undefined;
  readonly draft: boolean | undefined;
  readonly title: string;
  readonly statusLabel: string | null | undefined;
}): {
  readonly active: boolean;
  readonly group: ThreadGroup | null;
  readonly title: string;
  readonly subtitle: string;
  readonly titleMenu: AppBarMenuItem[];
  readonly snoozeSheet: ReactNode;
  readonly swipeBackTriage: ThreadGroupSwipeBackTriage | null;
} {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const goBack = useWorkspaceBackNavigation();
  const switchMember = useSwitchToGroupMember();
  const triage = useThreadListActions("header");
  const serverConfigs = useServerConfigs();

  const environmentId = input.thread?.environmentId;
  const threadGroupsEnabled = useAtomValue(
    environmentId ? serverEnvironment.threadGroupsEnabledAtom(environmentId) : EMPTY_BOOL_ATOM,
  );
  const serverConfig = useAtomValue(
    environmentId ? serverEnvironment.configValueAtom(environmentId) : EMPTY_SERVER_CONFIG_ATOM,
  );
  const activeGroupId =
    !input.draft && threadGroupsEnabled && input.thread && input.thread.archivedAt === null
      ? (input.thread.group?.id ?? null)
      : null;

  const memberShells = useQuietGroupMemberShells(activeGroupId);
  const listNow = useThreadListNow(activeGroupId ? memberShells : []);
  const gateNow = useNowAfter(threadTitleDeadline(input.thread ?? null));
  const now = new Date(Math.max(Date.parse(listNow), gateNow)).toISOString();
  const { resolveProjectLabel, resolveEnvironmentLabel } = useGroupDestinationHelpers();

  const currentThread = activeGroupId === null ? undefined : input.thread;
  const canPinMember = (member: EnvironmentThreadShell) =>
    canTriageGroupMember(member) &&
    serverConfigs.get(member.environmentId)?.environment.capabilities.threadPinning === true;
  const canSnoozeMember = (member: EnvironmentThreadShell) =>
    canTriageGroupMember(member) &&
    serverConfigs.get(member.environmentId)?.environment.capabilities.threadSnooze === true;
  const canSettleMember = (member: EnvironmentThreadShell) =>
    canTriageGroupMember(member) &&
    serverConfigs.get(member.environmentId)?.environment.capabilities.threadSettlement === true;
  const headerState =
    currentThread &&
    resolveMobileGroupHeaderState({
      currentThread,
      members: memberShells,
      now,
      canPinMember,
      canSnoozeMember,
      canSettleMember,
    });
  const projection =
    currentThread &&
    deriveMobileGroupMembers({
      currentThread,
      allShells: memberShells,
      now,
    });
  // A pending approval can disable snoozing while a draft is open.
  const snoozeGroupId =
    headerState?.canSnoozeGroup && projection && serverConfig ? activeGroupId : null;
  const snooze = useMobileSnooze(snoozeGroupId);

  if (!currentThread || !headerState || !projection) {
    return {
      active: false,
      group: null,
      title: input.title,
      subtitle: input.statusLabel ?? input.title,
      titleMenu: [],
      snoozeSheet: null,
      swipeBackTriage: null,
    };
  }

  const currentThreadKey = scopedThreadKey(currentThread.environmentId, currentThread.id);
  const destinations = resolveGroupNewThreadDestinations({
    members: projection.allMembers.map((member) => member.shell),
    projectLabel: resolveProjectLabel,
    environmentLabel: resolveEnvironmentLabel,
  });
  const canEdit = canEditGroupMembers(projection.allMembers.map((member) => member.shell));

  const startNewThread = (projectRef: ScopedProjectRef) => {
    Keyboard.dismiss();
    selectDetail(
      buildGroupDraftNavigationDetail({
        requestId: uuidv4(),
        projectRef,
        group: headerState.group,
      }),
    );
  };

  const snoozeGroupUntil = (until: string, note?: string, context?: SnoozeConfirmContext) => {
    const target = {
      environmentId: String(currentThread.environmentId),
      threadId: String(currentThread.id),
    };
    void (async () => {
      const results = await Promise.all(
        headerState.snoozableMembers.map((member) => triage.snoozeThread(member, until, note)),
      );
      if (
        context?.returnHome &&
        results.some(Boolean) &&
        isFocusedThreadRoute(navigation.getState(), target)
      ) {
        goBack();
      }
    })();
  };

  const titleMenu: AppBarMenuItem[] = [];

  if (destinations.length === 1) {
    titleMenu.push({
      id: "group:new-thread",
      title: gt`New thread in group`,
      icon: "square.and.pencil",
      onPress: () => startNewThread(destinations[0]!.projectRef),
    });
  } else if (destinations.length > 1) {
    titleMenu.push({
      id: "group:new-thread",
      title: gt`New thread in group`,
      icon: "square.and.pencil",
      items: destinations.map((destination, index) => ({
        id: `group:new-thread:${index}`,
        title: destination.environmentLabel
          ? `${destination.projectLabel} · ${destination.environmentLabel}`
          : destination.projectLabel,
        onPress: () => startNewThread(destination.projectRef),
      })),
    });
  }

  if (headerState.canUnpin) {
    titleMenu.push({
      id: "group:unpin",
      title: gt`Unpin group`,
      icon: "pin.slash",
      onPress: () =>
        void Promise.all(headerState.pinnedMembers.map((member) => triage.unpinThread(member))),
    });
  } else if (headerState.canPin) {
    titleMenu.push({
      id: "group:pin",
      title: gt`Pin group`,
      icon: "pin",
      onPress: () =>
        void Promise.all(headerState.pinnableMembers.map((member) => triage.pinThread(member))),
    });
  }

  // Snooze stays strictly group-level: no single-thread Snooze item is offered here.
  if (headerState.canWakeGroup) {
    titleMenu.push({
      id: "group:wake",
      title: gt`Wake group`,
      icon: "clock",
      onPress: () =>
        void Promise.all(
          headerState.wakeableMembers.map((member) => triage.unsnoozeThread(member)),
        ),
    });
  } else if (snoozeGroupId) {
    titleMenu.push({
      id: `group:snooze:${headerState.group.id}`,
      title: gt`Snooze group`,
      icon: "clock",
      onPress: snooze.open,
    });
  }

  if (headerState.canSettleCurrent) {
    titleMenu.push({
      id: "group:settle-current",
      title: gt`Settle this thread`,
      icon: "checkmark",
      onPress: () => {
        void (async () => {
          const outcome = resolveSettleCurrentGroupMemberOutcome({
            currentThreadKey,
            activeMembers: projection.activeMembers,
          });
          const settled = await triage.settleThread(currentThread);
          if (!settled) return;
          if (outcome.kind === "switch") {
            switchMember(currentThreadKey, projection.allMembers, outcome.target.shell);
          } else {
            goBack();
          }
        })();
      },
    });
  } else if (headerState.canReopenCurrent) {
    titleMenu.push({
      id: "group:reopen-current",
      title: gt`Reopen this thread`,
      icon: "arrow.uturn.backward",
      onPress: () => void triage.unsettleThread(currentThread),
    });
  }

  if (headerState.canSettleGroup) {
    titleMenu.push({
      id: "group:settle-group",
      title: gt`Settle group`,
      icon: "checkmark.circle",
      onPress: () => {
        void (async () => {
          const results = await Promise.all(
            headerState.unsettledMembers.map((member) => triage.settleThread(member)),
          );
          if (results.every(Boolean)) {
            goBack();
          }
        })();
      },
    });
  } else if (headerState.canReopenGroup) {
    titleMenu.push({
      id: "group:reopen-group",
      title: gt`Reopen group`,
      icon: "arrow.uturn.backward",
      onPress: () =>
        void Promise.all(headerState.settledMembers.map((member) => triage.unsettleThread(member))),
    });
  }

  if (canEdit) {
    titleMenu.push({
      id: "group:edit",
      title: gt`Edit group`,
      icon: "pencil",
      onPress: () => navigation.navigate("ThreadGroupEdit", headerState.group),
    });
    titleMenu.push({
      id: "group:ungroup",
      title: gt`Ungroup threads`,
      icon: "list.bullet.indent",
      destructive: true,
      onPress: () => ungroupThreadGroup(headerState.group, m),
    });
  }

  const runGroupSwipeBackPrimary = async (action: SwipeBackPrimaryActionId): Promise<boolean> => {
    if (action === "unsnoozeThread" && headerState.canWakeGroup) {
      const results = await Promise.all(
        headerState.wakeableMembers.map((member) => triage.unsnoozeThread(member)),
      );
      return results.some(Boolean);
    }
    if (action === "unsettleThread" && headerState.canReopenCurrent) {
      return triage.unsettleThread(currentThread);
    }
    if (action === "settleThread" && headerState.canSettleCurrent) {
      return triage.settleThread(currentThread);
    }
    return false;
  };

  return {
    active: true,
    group: headerState.group,
    title: headerState.group.name,
    subtitle: input.statusLabel ?? input.title,
    titleMenu,
    snoozeSheet: snooze.sheet({
      group: true,
      presets: serverConfig?.settings.snoozePresets,
      onSnooze: snoozeGroupUntil,
    }),
    swipeBackTriage: {
      canSnoozeGroup: snoozeGroupId !== null,
      canWakeGroup: headerState.canWakeGroup,
      canSettleCurrent: headerState.canSettleCurrent,
      canReopenCurrent: headerState.canReopenCurrent,
      openSnoozeForReturn: () => snooze.open({ returnHome: true }),
      handoffSnoozeToHome: () => {
        if (headerState.snoozableMembers.length === 0) return;
        publishPendingSwipeBackSnooze({
          id: uuidv4(),
          kind: "group",
          groupId: headerState.group.id,
          environmentId: currentThread.environmentId,
          threadId: currentThread.id,
        });
      },
      runPrimaryAction: runGroupSwipeBackPrimary,
    },
  };
}

export function AndroidThreadGroupHeaderTitle({
  title,
  groupTitle,
  groupIcon,
  ref,
}: {
  readonly title: string;
  readonly groupTitle: string;
  readonly groupIcon?: ThreadGroup["icon"] | undefined;
  readonly ref: Ref<ViewInstance>;
}) {
  return (
    <View ref={ref} collapsable={false} className="min-w-0">
      <View className="min-w-0 flex-row items-center gap-1.5">
        {groupIcon ? (
          <View
            className="shrink-0"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <ThreadGroupIcon icon={groupIcon} size={14} />
          </View>
        ) : null}
        <Text className="min-w-0 shrink text-sm font-t3-semibold text-foreground" numberOfLines={1}>
          {groupTitle}
        </Text>
      </View>
      <Text className="min-w-0 text-xs text-foreground-muted" numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

const EMPTY_BOOL_ATOM = Atom.make(false);
const EMPTY_SERVER_CONFIG_ATOM = Atom.make<ServerConfig | null>(null);
