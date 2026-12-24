/**
 * [INPUT]: Stored mobile swipe preferences, preferences writer, and shared list controls.
 * [OUTPUT]: Inline Appearance section for configuring full-swipe and second-button thread actions.
 * [POS]: Renders Proposal D swipe-action customization directly inside Settings → Appearance.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable } from "react-native";
import { useResolveClassNames } from "uniwind";

import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { Menu } from "../../../components/ui/Menu";
import { RowPressable } from "../../../components/ui/RowPressable";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";
import {
  buildThreadSwipeMenuChoices,
  DEFAULT_THREAD_SWIPES,
  hasDefaultThreadSwipes,
  updateThreadSwipe,
  type ThreadSwipeActionId,
  type ThreadSwipePreferences,
  type ThreadSwipeSlot,
} from "./threadSwipeActions.logic";

function SwipeActionMenuRow(props: {
  readonly disabled?: boolean;
  readonly label: string;
  readonly value?: string;
  readonly separated?: boolean;
}) {
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={[props.label, props.value].filter(Boolean).join(", ")}
      accessibilityState={{ disabled: Boolean(props.disabled) }}
      disabled={props.disabled}
      onPress={() => undefined}
      android_ripple={{ color: rippleStyle.backgroundColor }}
      unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
      className="bg-grouped-card"
    >
      <ListRowLayout
        label={props.label}
        detail={props.value}
        disabled={props.disabled}
        separated={props.separated}
        accessory={
          <SymbolView
            name="chevron.up.chevron.down"
            size={15}
            tintColorClassName="accent-chevron"
            type="monochrome"
            weight="semibold"
          />
        }
      />
    </RowPressable>
  );
}

export function ThreadSwipeActionsSection() {
  const gt = useGT();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const [swapNotice, setSwapNotice] = useState<ThreadSwipePreferences | null>(null);
  const ready = AsyncResult.isSuccess(preferences);
  const swipes = (ready ? preferences.value.threadSwipes : undefined) ?? DEFAULT_THREAD_SWIPES;

  const swipeLabels: Record<ThreadSwipeActionId, string> = {
    settle: gt({ context: "verb, thread action" })`Settle`,
    pin: gt({ context: "verb, thread action" })`Pin`,
    "copy-thread": gt`Copy thread`,
    "mark-unread": gt`Mark unread`,
    snooze: gt({ context: "verb, thread action" })`Snooze`,
  };

  const rows: ReadonlyArray<{ readonly slot: ThreadSwipeSlot; readonly title: string }> = [
    { slot: "full", title: gt`Full swipe` },
    { slot: "secondary", title: gt`Second button` },
  ];

  const showingSwapNotice =
    swapNotice !== null &&
    swapNotice.full === swipes.full &&
    swapNotice.secondary === swipes.secondary;

  const footer = showingSwapNotice
    ? gt`Swapped: full swipe is now ${{ full: swipeLabels[swipes.full] }}, second button is ${{ secondary: swipeLabels[swipes.secondary] }}.`
    : gt`A full swipe runs the first button. Choosing the other action swaps them. Snooze opens a time picker.`;

  const handleSelect = (slot: ThreadSwipeSlot, id: string) => {
    if (!ready) return;
    const result = updateThreadSwipe(swipes, slot, id);
    if (result.next === swipes) return;
    setSwapNotice(result.swapped ? result.next : null);
    void save({
      transform: (current) => ({
        threadSwipes: updateThreadSwipe(current.threadSwipes ?? DEFAULT_THREAD_SWIPES, slot, id)
          .next,
      }),
    });
  };

  const handleReset = () => {
    if (!ready) return;
    setSwapNotice(null);
    void save({ threadSwipes: DEFAULT_THREAD_SWIPES });
  };

  return (
    <SettingsSection
      title={gt`Swipe actions`}
      trailing={
        ready && !hasDefaultThreadSwipes(swipes) ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Reset swipe actions`}
            hitSlop={10}
            className="px-2 active:opacity-60"
            onPress={handleReset}
          >
            <Text textRole="footnote" className="font-t3-medium text-primary-text">
              {gt({ context: "button, restore default swipe actions" })`Reset`}
            </Text>
          </Pressable>
        ) : null
      }
      footer={footer}
    >
      {rows.map(({ slot, title }, index) => {
        const value = ready ? swipeLabels[swipes[slot]] : undefined;
        const row = (
          <SwipeActionMenuRow disabled={!ready} label={title} value={value} separated={index > 0} />
        );
        if (!ready)
          return <SwipeActionMenuRow key={slot} disabled label={title} separated={index > 0} />;
        const choices = buildThreadSwipeMenuChoices(swipes, slot);
        return (
          <Menu
            key={slot}
            title={title}
            accessibilityLabel={[title, value].filter(Boolean).join(", ")}
            actions={choices.map((choice) => ({
              id: choice.id,
              title: swipeLabels[choice.id],
              subtitle:
                choice.swapsWith === "full"
                  ? gt`Full swipe · Swaps`
                  : choice.swapsWith === "secondary"
                    ? gt`Second button · Swaps`
                    : undefined,
              state: choice.selected ? ("on" as const) : ("off" as const),
            }))}
            onPressAction={({ nativeEvent }) => handleSelect(slot, nativeEvent.event)}
          >
            {row}
          </Menu>
        );
      })}
    </SettingsSection>
  );
}
