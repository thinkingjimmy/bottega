/**
 * [INPUT]: Thread row metadata, default swipe actions, Appearance swipe preferences, and row callbacks.
 * [OUTPUT]: Resolved swipe buttons, full-swipe mode, reset key suffix, VoiceOver hint, and drag-safe row press handlers.
 * [POS]: Isolates Bottega's swipe customization, snooze sheet entry, and tap drag guard from inherited ThreadListRow.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useGT, useMessages } from "gt-react-native";
import { useRef, type ComponentProps } from "react";
import type { GestureResponderEvent } from "react-native";

import type { SymbolView } from "../../../components/ui/AppSymbol";
import {
  describeCustomThreadSwipeAction,
  resolveThreadSwipeButtons,
  usesDefaultThreadSwipeHint,
  type ResolvedThreadSwipeButton,
  type ThreadSwipePreferences,
} from "./threadSwipeActions.logic";

export type { ThreadSwipePreferences };

type MenuActionHandler = (event: { readonly nativeEvent: { readonly event: string } }) => void;

interface DefaultThreadRowSwipeAction {
  readonly accessibilityLabel: string;
  readonly icon: ComponentProps<typeof SymbolView>["name"];
  readonly label: string;
  readonly swipeHint: string;
  readonly swipeSnoozeHint: string;
  readonly onPress: () => void;
}

interface ThreadRowSwipeButton {
  readonly accessibilityLabel: string;
  readonly icon: ComponentProps<typeof SymbolView>["name"];
  readonly label: string;
  readonly onPress: () => void;
}

interface UseThreadRowSwipeActionsInput {
  readonly canOperateThread: boolean;
  readonly canUseMenu: boolean;
  readonly defaultAction: DefaultThreadRowSwipeAction;
  readonly onMenuAction: MenuActionHandler;
  readonly onSelectThread: () => void;
  readonly pinningSupported: boolean;
  readonly rowIdentity: string;
  readonly swipeActions: {
    readonly primary: "archive" | "settle" | "unsettle" | "unsnooze";
    readonly secondary: "snooze" | null;
  };
  readonly thread: Pick<EnvironmentThreadShell, "title" | "pinnedAt" | "latestRun" | "runtime">;
  readonly threadSwipes: ThreadSwipePreferences | undefined;
}

export function useThreadRowSwipeActions(input: UseThreadRowSwipeActionsInput) {
  const gt = useGT();
  const m = useMessages();
  const {
    canOperateThread,
    canUseMenu,
    defaultAction,
    onMenuAction,
    onSelectThread,
    pinningSupported,
    rowIdentity,
    swipeActions,
    thread,
    threadSwipes,
  } = input;

  const buttons = resolveThreadSwipeButtons(
    swipeActions,
    threadSwipes,
    thread,
    canOperateThread,
    pinningSupported,
  );

  function swipeButton(id: ResolvedThreadSwipeButton | null): ThreadRowSwipeButton | null {
    if (id === null) return null;
    if (id === swipeActions.primary) return defaultAction;
    if (id === "snooze") {
      return {
        accessibilityLabel: gt`Choose when to snooze ${{ title: thread.title }}`,
        icon: "clock",
        label: gt({ context: "verb, thread action" })`Snooze`,
        onPress: () => onMenuAction({ nativeEvent: { event: id } }),
      };
    }
    const descriptor = describeCustomThreadSwipeAction(id);
    if (!descriptor) return null;
    return {
      label: m(descriptor.label),
      icon: descriptor.icon,
      accessibilityLabel: `${m(descriptor.accessibleName)}, ${thread.title}`,
      onPress: () => onMenuAction({ nativeEvent: { event: id } }),
    };
  }

  const primaryAction = swipeButton(buttons.primary ?? buttons.secondary);
  const secondaryAction = buttons.primary === null ? null : swipeButton(buttons.secondary);
  const fullSwipeAction: "primary" | "none" = buttons.primary === null ? "none" : "primary";
  const resetKeySuffix = `${buttons.primary}:${buttons.secondary}`;

  const accessibilityHint =
    !canUseMenu || !primaryAction
      ? gt`Opens the thread`
      : usesDefaultThreadSwipeHint(buttons, swipeActions.primary)
        ? secondaryAction === null
          ? defaultAction.swipeHint
          : defaultAction.swipeSnoozeHint
        : gt`Opens the thread. Swipe left for ${{ actions: [primaryAction.label, secondaryAction?.label].filter(Boolean).join(", ") }}.`;

  const rowPress = useThreadRowPress(rowIdentity, primaryAction === null, onSelectThread);

  return {
    accessibilityHint,
    fullSwipeAction,
    primaryAction,
    resetKeySuffix,
    rowPress,
    secondaryAction,
  };
}

// Without a swipeable wrapper, Pressable treats a horizontal drag across the row as a tap.
export function useThreadRowPress(rowIdentity: string, guardDrag: boolean, select: () => void) {
  const start = useRef<{ row: string; x: number } | null>(null);
  return (close: () => void) => ({
    onPressIn: guardDrag
      ? (event: GestureResponderEvent) => {
          start.current = { row: rowIdentity, x: event.nativeEvent.pageX };
        }
      : undefined,
    onPress: (event: GestureResponderEvent) => {
      const touch = start.current;
      start.current = null;
      if (
        guardDrag &&
        touch &&
        (touch.row !== rowIdentity || Math.abs(event.nativeEvent.pageX - touch.x) > 8)
      )
        return;
      close();
      select();
    },
  });
}
