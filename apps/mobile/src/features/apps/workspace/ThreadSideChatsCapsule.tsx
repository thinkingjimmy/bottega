/**
 * [INPUT]: Live side-chat shells for the active thread, capsule layout metrics, composer draft controls, and navigation callbacks.
 * [OUTPUT]: Quiet side-chats atom hook, controller hook for ThreadDetailScreen, FloatingWorkingControl capsule segment, and cross-platform native Side Chats Sheet.
 * [POS]: Implements Bottega's unified floating side-chat capsule and management sheet on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { normalizeConnectionRowStatus } from "@t3tools/client-runtime/bottega/environment-availability";
import { remoteControlStatusText } from "../connect/remoteControlStatus";
import { environmentAvailabilityByIdAtom } from "./environmentAvailabilityAtom";
import { useFocusEffect } from "@react-navigation/native";
import {
  arrayElementsEqual,
  parseThreadKey,
  threadKey,
} from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import * as Haptics from "expo-haptics";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useCallback, useState, type ReactNode, type RefObject } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormSheet } from "react-native-screens";
import { useResolveClassNames } from "uniwind";

import type { ComposerEditorHandle } from "../../../components/ComposerEditor";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { ListSection } from "../../../components/ui/ListSection";
import { Menu } from "../../../components/ui/Menu";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { useNowMinuteMs } from "../../../lib/clock";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { environmentThreadShells } from "../../../state/threads";
import { getComposerDraftSnapshot } from "../../../state/use-composer-drafts";
import { useThreadListActions } from "../../home/useThreadListActions";
import { IOS_SETTINGS_GROUP_RADIUS, IosSettingsStyleContext } from "../settings/iosSettingsStyle";
import { AndroidCenteredSheetHeader } from "./AndroidCenteredSheetHeader";
import { createSheetDismissCoordinator } from "./thread-details/threadDetailsSheet.logic";
import {
  canPrefillSideChatInComposer,
  deriveMobileSideChatItems,
  resolveSideChatDraftPrefill,
  resolveSideChatsCapsulePresentation,
  resolveSideChatsSheetInitialDetent,
  type MobileSideChatItem,
  type MobileSideChatStatus,
} from "./threadSideChatsCapsule.logic";

const EMPTY_SIDE_CHAT_SHELLS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_SIDE_CHAT_SHELLS_ATOM = Atom.make(EMPTY_SIDE_CHAT_SHELLS);

/** Aligns grouped row hairlines after px-4 (16px) + 32px badge + gap-3 (12px). */
const SIDE_CHAT_ROW_SEPARATOR_INSET = 60;

const DOT_CLASS_BY_STATUS: Record<Exclude<MobileSideChatStatus, "idle">, string> = {
  approval: "bg-warning-foreground",
  input: "bg-adaptive-indigo-600-300",
  running: "bg-adaptive-sky-600-400",
  preparing: "bg-adaptive-sky-600-400",
  queued: "bg-adaptive-sky-600-400",
  waiting: "bg-foreground-muted",
  connecting: "bg-warning-foreground",
  reconnecting: "bg-warning-foreground",
  failed: "bg-adaptive-rose-600-400",
  offline: "bg-foreground-muted",
};

const SUBTITLE_CLASS_BY_STATUS: Record<MobileSideChatStatus, string> = {
  approval: "font-t3-medium text-warning-foreground",
  input: "font-t3-medium text-adaptive-indigo-600-300",
  running: "font-t3-medium text-adaptive-sky-600-400",
  preparing: "font-t3-medium text-adaptive-sky-600-400",
  queued: "font-t3-medium text-adaptive-sky-600-400",
  waiting: "text-foreground-muted",
  connecting: "font-t3-medium text-warning-foreground",
  reconnecting: "font-t3-medium text-warning-foreground",
  failed: "font-t3-medium text-adaptive-rose-600-400",
  offline: "text-foreground-muted",
  idle: "text-foreground-muted",
};

const quietSideChatShellsAtomFamily = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  let previous: ReadonlyArray<EnvironmentThreadShell> = EMPTY_SIDE_CHAT_SHELLS;
  return Atom.make((get) => {
    const sideChats = get(environmentThreadShells.sideChatsAtom(ref));
    if (sideChats.length === 0) {
      previous = EMPTY_SIDE_CHAT_SHELLS;
      return previous;
    }
    const next: EnvironmentThreadShell[] = [];
    for (const sideChat of sideChats) {
      const quiet = get(
        environmentThreadShells.quietThreadShellAtom({
          environmentId: ref.environmentId,
          threadId: sideChat.id,
        }),
      );
      next.push(quiet ?? sideChat);
    }
    if (arrayElementsEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`mobile-quiet-side-chat-shells:${key}`));
});

/**
 * Reads a thread's side chats with discrete running/completion status updates while avoiding
 * re-renders on every streaming chunk.
 */
export function useQuietMobileSideChats(
  ref: ScopedThreadRef | null,
): ReadonlyArray<MobileSideChatItem> {
  const shells = useAtomValue(
    ref === null ? EMPTY_SIDE_CHAT_SHELLS_ATOM : quietSideChatShellsAtomFamily(threadKey(ref)),
  );
  if (ref === null || shells.length === 0) return [];
  return deriveMobileSideChatItems({
    currentThreadId: ref.threadId,
    liveShells: shells,
  });
}

/**
 * Coordinates side-chat state, FloatingWorkingControl props, `/side` draft prefill, and the native
 * Side Chats Sheet for ThreadDetailScreen while keeping the inherited screen minimal.
 */
export function useThreadSideChatsCapsule(input: {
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
  readonly hasSideChats: boolean;
  readonly controlProps: FloatingSideChatsControlProps | null;
  readonly sheet: ReactNode;
} {
  const items = useQuietMobileSideChats(input.isDraft ? null : input.threadRef);
  const { confirmDeleteThread } = useThreadListActions();
  const [sheetMounted, setSheetMounted] = useState(false);
  const closeSheet = useCallback(() => setSheetMounted(false), []);

  const canStartNew = canPrefillSideChatInComposer({
    offersSideChat: input.offersSideChat,
    isDraft: input.isDraft,
    canOperateThread: input.canDelete,
    hasQueuedRunEdit: input.hasQueuedRunEdit,
    isSavingQueuedEdit: input.isSavingQueuedEdit,
    hasPendingApproval: input.hasPendingApproval,
    hasPendingUserInput: input.hasPendingUserInput,
    showSettledComposer: input.showSettledComposer,
    isProviderSubagent: input.isProviderSubagent,
    composerSlotHidden: input.composerSlotHidden,
    composerDraftKey: input.composerDraftKey,
    pendingSendOwnerKey: input.pendingSendOwnerKey,
  });

  const onStartNewSideChat = canStartNew
    ? () => {
        const draftKey = input.composerDraftKey;
        if (draftKey === null) return;
        const currentDraft = getComposerDraftSnapshot(draftKey).text;
        const nextDraft = resolveSideChatDraftPrefill(currentDraft);
        if (nextDraft !== currentDraft) input.onChangeDraftMessage(nextDraft);
        requestAnimationFrame(() => {
          input.composerEditorRef.current?.focus();
          input.composerEditorRef.current?.setSelection({
            start: nextDraft.length,
            end: nextDraft.length,
          });
        });
      }
    : null;

  const sheetOpen = sheetMounted && items.length > 0;
  const sheet = sheetMounted ? (
    <ThreadSideChatsSheet
      items={items}
      canDelete={input.canDelete}
      onOpenSideChat={input.onOpenSideChat}
      onDeleteSideChat={confirmDeleteThread}
      onStartNewSideChat={onStartNewSideChat}
      onClose={closeSheet}
    />
  ) : null;

  if (items.length === 0) {
    return {
      hasSideChats: false,
      controlProps: null,
      sheet,
    };
  }

  const controlProps: FloatingSideChatsControlProps = {
    items,
    sheetOpen,
    canDelete: input.canDelete,
    onOpenSideChat: input.onOpenSideChat,
    onOpenSheet: () => setSheetMounted(true),
    onDeleteSideChat: confirmDeleteThread,
    onStartNewSideChat,
  };

  return {
    hasSideChats: true,
    controlProps,
    sheet,
  };
}

function SideChatStatusIndicator(props: { readonly status: MobileSideChatStatus }) {
  if (props.status === "idle") {
    return (
      <SymbolView
        name="bubble.left.and.bubble.right"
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

export interface FloatingSideChatsControlProps {
  readonly items: ReadonlyArray<MobileSideChatItem>;
  readonly sheetOpen: boolean;
  readonly canDelete: boolean;
  readonly onOpenSideChat: (threadId: ThreadId) => void;
  readonly onOpenSheet: () => void;
  readonly onDeleteSideChat: (shell: EnvironmentThreadShell) => void;
  readonly onStartNewSideChat: (() => void) | null;
}

/**
 * Side-chats segment embedded inside FloatingWorkingControl's 44px Liquid Glass capsule.
 * Adapts smoothly across single-chat title, multi-chat count, and crowded/narrow compact modes.
 */
export function FloatingSideChatsButton(
  props: FloatingSideChatsControlProps & {
    readonly crowded: boolean;
    readonly availableWidth: number;
  },
) {
  const gt = useGT();
  const { fontScale } = useWindowDimensions();
  const presentation = resolveSideChatsCapsulePresentation({
    sideChats: props.items,
    crowded: props.crowded,
    availableWidth: props.availableWidth,
    fontScale,
  });
  if (presentation === null) return null;

  const single = presentation.singleSideChat;
  const singleTitle = single ? (single.title.length > 0 ? single.title : gt`Side chat`) : undefined;

  const handlePress = () => {
    void Haptics.selectionAsync();
    Keyboard.dismiss();
    if (presentation.action === "open-thread" && single !== null) {
      props.onOpenSideChat(single.id);
      return;
    }
    props.onOpenSheet();
  };

  const accessibilityLabel =
    presentation.action === "open-thread" && single !== null && singleTitle !== undefined
      ? single.status === "approval"
        ? gt`Open side chat ${{ title: singleTitle }}, needs approval`
        : single.status === "input"
          ? gt`Open side chat ${{ title: singleTitle }}, needs input`
          : gt`Open side chat ${{ title: singleTitle }}`
      : gt`${plural(
          { count: presentation.count },
          {
            one: part`${{ count: presentation.count }} side chat`,
            other: part`${{ count: presentation.count }} side chats`,
          },
        )}`;

  const button = (
    <Pressable
      testID="floating-side-chats-button"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={
        presentation.action === "open-sheet"
          ? gt`Opens the list of side chats for this conversation`
          : undefined
      }
      accessibilityActions={
        single !== null && props.canDelete
          ? [{ name: "delete", label: gt`Delete side chat` }]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "delete" && single !== null && props.canDelete) {
          props.onDeleteSideChat(single.shell);
        }
      }}
      onPress={handlePress}
      className={cn(
        "h-11 shrink-0 flex-row items-center active:opacity-70",
        presentation.mode === "compact" ? "gap-1.5 px-3" : "gap-2 px-3.5",
      )}
    >
      <SideChatStatusIndicator status={presentation.priorityStatus} />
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
            {gt`${plural(
              { count: presentation.count },
              {
                one: part`${{ count: presentation.count }} side chat`,
                other: part`${{ count: presentation.count }} side chats`,
              },
            )}`}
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

  if (single === null || (!props.canDelete && props.onStartNewSideChat === null)) {
    return button;
  }

  const menuActions = [
    ...(props.onStartNewSideChat !== null
      ? [
          {
            id: "new",
            title: gt`New side chat`,
            image: "plus.bubble",
          },
        ]
      : []),
    ...(props.canDelete
      ? [
          {
            id: "delete",
            title: gt`Delete side chat`,
            image: "trash",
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
        if (nativeEvent.event === "delete") {
          props.onDeleteSideChat(single.shell);
        } else if (nativeEvent.event === "new") {
          props.onStartNewSideChat?.();
        }
      }}
    >
      {button}
    </Menu>
  );
}

export function SideChatSheetRow(props: {
  readonly item: MobileSideChatItem;
  readonly nowMs: number;
  readonly separated: boolean;
  readonly canDelete: boolean;
  readonly rippleColor: string | undefined;
  readonly onOpen: () => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { item } = props;
  // bottega: Read host availability here by environment id; the offline-style label names it.
  const hostAvailability = useAtomValue(environmentAvailabilityByIdAtom, (byId) =>
    byId.get(item.shell.environmentId),
  );
  const title = item.title.length > 0 ? item.title : gt`Side chat`;

  // The shared answer about the host: a computer that is off or paused is not on its way.
  const status = normalizeConnectionRowStatus(item.status, hostAvailability);

  const subtitle =
    status === "approval"
      ? gt`Needs approval`
      : status === "input"
        ? gt`Needs input`
        : status === "connecting"
          ? gt({ context: "connection status" })`Connecting`
          : status === "reconnecting"
            ? gt({ context: "connection status" })`Reconnecting`
            : status === "offline"
              ? (remoteControlStatusText(hostAvailability, gt) ??
                gt({ context: "connection status" })`Offline`)
              : item.status === "preparing"
                ? gt`Starting…`
                : item.status === "queued"
                  ? gt({ context: "thread status" })`Queued`
                  : item.status === "waiting"
                    ? gt({ context: "thread status" })`Waiting`
                    : item.status === "running"
                      ? gt`Running`
                      : item.status === "failed"
                        ? gt({ context: "thread status" })`Failed`
                        : formatCompactRelativeTime(item.updatedAt, messages, props.nowMs);

  const row = (
    <RowPressable
      testID={`side-chat-sheet-row-${item.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      accessibilityActions={
        props.canDelete ? [{ name: "delete", label: gt`Delete side chat` }] : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "delete" && props.canDelete) {
          props.onDelete();
        }
      }}
      android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
      unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
      className="bg-grouped-card"
      onPress={props.onOpen}
    >
      <View className="min-h-[54px] flex-row items-center gap-3 py-2.5 ps-4 pe-2.5">
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="relative size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08]"
        >
          <SymbolView
            name="bubble.left.and.bubble.right"
            size={15}
            type="monochrome"
            weight="medium"
            tintColorClassName="accent-icon"
          />
          {item.status !== "idle" ? (
            <View
              className={cn(
                "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-[1.5px] border-grouped-card",
                DOT_CLASS_BY_STATUS[item.status],
              )}
            />
          ) : null}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text textRole="body" className="font-t3-medium text-foreground" numberOfLines={1}>
            {title}
          </Text>
          <Text
            textRole="footnote"
            className={SUBTITLE_CLASS_BY_STATUS[item.status]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>
        {props.canDelete ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Delete side chat`}
            hitSlop={6}
            onPress={props.onDelete}
            className="size-9 shrink-0 items-center justify-center rounded-full active:bg-subtle"
          >
            <SymbolView
              name="trash"
              size={15}
              type="monochrome"
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        ) : (
          <View className="pe-1.5">
            <SymbolView
              name="chevron.right"
              size={14}
              type="monochrome"
              weight="semibold"
              tintColorClassName="accent-chevron"
            />
          </View>
        )}
      </View>
    </RowPressable>
  );

  return (
    <>
      {props.separated ? (
        <View
          pointerEvents="none"
          className="bg-foreground/10"
          style={{
            height: StyleSheet.hairlineWidth,
            marginStart: SIDE_CHAT_ROW_SEPARATOR_INSET,
          }}
        />
      ) : null}
      {props.canDelete ? (
        <Menu
          shouldOpenOnLongPress
          title={title}
          actions={[
            {
              id: "delete",
              title: gt`Delete side chat`,
              image: "trash",
              attributes: { destructive: true },
            },
          ]}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event === "delete") props.onDelete();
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
 * Native cross-platform sheet listing a thread's side chats with live status, delete actions,
 * and an optional quick entry to start a new side chat in the composer.
 */
export function ThreadSideChatsSheet(props: {
  readonly items: ReadonlyArray<MobileSideChatItem>;
  readonly canDelete: boolean;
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

  // Dismiss automatically if the last side chat was deleted while the sheet is visible.
  const isOpen = sheetOpen && props.items.length > 0;
  const nowMs = useNowMinuteMs(isOpen);
  const [iosInitialDetent] = useState(() =>
    resolveSideChatsSheetInitialDetent(props.items.length, props.onStartNewSideChat !== null),
  );
  const title = gt`Side chats`;

  const body = (
    <View className="gap-4 px-4 pt-1">
      <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
        {props.items.map((item, index) => (
          <SideChatSheetRow
            key={item.id}
            item={item}
            nowMs={nowMs}
            separated={index > 0}
            canDelete={props.canDelete}
            rippleColor={rippleColor}
            onOpen={() => scheduleAction(() => props.onOpenSideChat(item.id))}
            onDelete={() => props.onDeleteSideChat(item.shell)}
          />
        ))}
      </ListSection>
      {props.onStartNewSideChat !== null ? (
        <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
          <RowPressable
            testID="side-chat-sheet-new"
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
                  testID="thread-side-chats-sheet"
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
          testID="thread-side-chats-sheet"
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
