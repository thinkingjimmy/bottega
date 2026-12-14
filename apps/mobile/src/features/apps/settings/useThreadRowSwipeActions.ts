/**
 * [INPUT]: Thread row metadata, default swipe actions, Appearance swipe preferences, snooze presets, and row callbacks.
 * [OUTPUT]: Resolved swipe buttons, full-swipe mode, reset key suffix, VoiceOver hint, and drag-safe row press handlers.
 * [POS]: Isolates Bottega's swipe customization, Snooze dialog recycling guard, and tap drag guard from inherited ThreadListV2Row.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useGT, useMessages } from "gt-react-native";
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import type { GestureResponderEvent } from "react-native";

import type { SymbolView } from "../../../components/ui/AppSymbol";
import * as Dialog from "../../../components/ui/Dialog";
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
  readonly menu?: {
    readonly actions: MenuAction[];
    readonly onPressAction: MenuActionHandler;
    readonly title?: string;
  };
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
  readonly snoozePresetActions: Array<
    MenuAction & { readonly id: string; readonly subtitle?: string }
  >;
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
    snoozePresetActions,
    swipeActions,
    thread,
    threadSwipes,
  } = input;

  const rowIdentityRef = useRef<string | null>(rowIdentity);
  const pressStartX = useRef<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the mounted row's thread identity for imperative native Dialog.choose callbacks that can fire after list recycling or unmount
  useLayoutEffect(() => {
    rowIdentityRef.current = rowIdentity;
    pressStartX.current = null;
    return () => {
      rowIdentityRef.current = null;
      pressStartX.current = null;
    };
  }, [rowIdentity]);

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
      const title = gt`Snooze until`;
      const originIdentity = rowIdentity;
      return {
        accessibilityLabel: gt`Choose when to snooze ${{ title: thread.title }}`,
        icon: "clock",
        label: gt({ context: "verb, thread action" })`Snooze`,
        menu: { actions: snoozePresetActions, onPressAction: onMenuAction, title },
        onPress: () =>
          Dialog.choose(
            title,
            snoozePresetActions.map((item) => ({
              text: [item.title, item.subtitle].filter(Boolean).join(" · "),
              onPress: () => {
                if (rowIdentityRef.current !== originIdentity) return;
                onMenuAction({ nativeEvent: { event: item.id } });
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

  // Without a swipeable wrapper, Pressable treats a horizontal drag across the row as a tap.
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
      onSelectThread();
    },
  });

  return {
    accessibilityHint,
    fullSwipeAction,
    primaryAction,
    resetKeySuffix,
    rowPress,
    secondaryAction,
  };
}
