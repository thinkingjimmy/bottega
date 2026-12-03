/**
 * [INPUT]: Shared slash command groups, native keyboard space, and a command row renderer.
 * [OUTPUT]: Category tabs over the commands of the chosen category, as a popover that keeps its height across category switches, or a sheet.
 * [POS]: Browses and filters the native composer's slash commands.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  composerSlashGroupLabel,
  composerSlashMenuView,
  type ComposerSlashCategory,
  type ComposerSlashGroupId,
} from "@t3tools/client-runtime/bottega/composer-slash-menu";
import { useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import type { ComposerCommandItem } from "../ComposerCommandPopover";

export function ComposerSlashMenu(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly providerName: string | undefined;
  readonly presentation: "popover" | "sheet";
  readonly renderItem: (item: ComposerCommandItem, isLast: boolean) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboardHeight = useKeyboardState((state) => state.height);
  const [requested, setRequested] = useState<ComposerSlashCategory>("all");
  // Switching categories never shrinks the popover, so a shorter category leaves the tabs in place.
  const [tallest, setTallest] = useState({ total: 0, height: 0 });
  const { category, groups, shownGroups } = composerSlashMenuView(props.items, requested);
  const labelOf = (id: ComposerSlashGroupId) => composerSlashGroupLabel(id, props.providerName, m);
  const sheet = props.presentation === "sheet";
  const tabs = [
    { id: "all" as const, label: gt("All"), count: groups.reduce((n, g) => n + g.items.length, 0) },
    ...groups.map(({ id, items }) => ({ id, label: labelOf(id), count: items.length })),
  ];

  const tabBar = (
    <View
      className={cn(sheet && (Platform.OS === "ios" ? "bg-sheet" : "bg-header"))}
      style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
    >
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="px-2"
      >
        {tabs.map(({ id, label, count }) => (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: category === id }}
            className={cn(
              "min-h-[40px] flex-row items-center gap-1 border-b-2 px-2.5 active:opacity-60",
              category === id ? "border-foreground" : "border-transparent",
            )}
            onPress={() => setRequested(id)}
          >
            <Text
              className={cn(
                "text-sm",
                category === id ? "font-t3-bold text-foreground" : "text-foreground-muted",
              )}
              numberOfLines={1}
            >
              {label}
            </Text>
            <Text className="text-sm text-foreground-tertiary">{count}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );

  const rows = shownGroups.map(({ id, items }, groupIndex) => (
    <View key={id}>
      {category === "all" ? (
        <Text className="px-3.5 pt-2.5 pb-1 text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted">
          {labelOf(id)}
        </Text>
      ) : null}
      {items.map((item, index) =>
        props.renderItem(
          item,
          index === items.length - 1 &&
            (category !== "all" || groupIndex === shownGroups.length - 1),
        ),
      )}
    </View>
  ));

  const total = tabs[0]?.count ?? 0;
  // A new filter result may shrink the menu again.
  if (tallest.total !== total) setTallest({ total, height: 0 });
  const maxHeight = Math.min(200, Math.max(128, height - keyboardHeight - 144));

  // A sheet's single scroll view keeps the tabs pinned below the iOS header's automatic inset.
  if (sheet) {
    return (
      <ScrollView
        key={category}
        className="flex-1"
        stickyHeaderIndices={[0]}
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        contentContainerStyle={{ paddingBottom: Math.max(20, insets.bottom) }}
      >
        {tabBar}
        {rows}
      </ScrollView>
    );
  }

  return (
    <View
      style={{ maxHeight, minHeight: Math.min(tallest.height, maxHeight) }}
      onLayout={(event) => {
        const next = event.nativeEvent.layout.height;
        setTallest((current) =>
          current.total === total && next > current.height ? { total, height: next } : current,
        );
      }}
    >
      {tabBar}
      <ScrollView
        key={category}
        style={{ flexShrink: 1 }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        {rows}
      </ScrollView>
    </View>
  );
}
