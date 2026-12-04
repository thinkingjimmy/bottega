/**
 * [INPUT]: Unified trigger menu items, trigger mode/query, local MRU store, and the composer's row renderer.
 * [OUTPUT]: Minimalist root (Recent + categories), in-place category drill-down, and grouped cross-category search for mobile popover and sheet.
 * [POS]: Browses and filters the native composer's `@`, `/`, and silent `$` menus.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  buildComposerTriggerMenuView,
  composerMentionItemKindLabel,
  composerTriggerCategoryLabel,
  defaultMentionFallbackRecentIds,
  defaultSlashFallbackRecentIds,
  groupComposerTriggerItems,
  type ComposerTriggerCategoryId,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { part, plural, useGT, useMessages } from "gt-react-native";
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
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import type { ComposerCommandItem } from "../composerCommandItem";
import { useMobileComposerTriggerMru } from "./composerTriggerMru";

const CATEGORY_SYMBOL: Record<ComposerTriggerCategoryId, AppSymbolName> = {
  files: "folder",
  threads: "text.bubble",
  skills: "cube",
  models: "brain",
  machines: "server.rack",
  create: "macwindow",
  add: "paperclip",
  conversation: "bubble.left",
  provider: "terminal",
};

export function ComposerSlashMenu(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly atMessageStart: boolean;
  readonly lockedFromDollar: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly presentation: "popover" | "sheet";
  readonly renderItem: (
    item: ComposerCommandItem,
    isLast: boolean,
    options?: { readonly trailingMeta?: string },
  ) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboardHeight = useKeyboardState((state) => state.height);
  const mru = useMobileComposerTriggerMru();
  const [drilledCategory, setDrilledCategory] = useState<ComposerTriggerCategoryId | null>(null);

  const groups = groupComposerTriggerItems(props.mode, props.items);
  const mruIds = props.mode === "mention" ? (mru.atByScope[props.scopeKey] ?? []) : mru.slash;
  const fallbackRecentIds =
    props.mode === "mention"
      ? defaultMentionFallbackRecentIds(groups)
      : defaultSlashFallbackRecentIds(props.atMessageStart);

  const view = buildComposerTriggerMenuView({
    mode: props.mode,
    query: props.query,
    items: props.items,
    drilledCategory,
    lockedFromDollar: props.lockedFromDollar,
    mruIds,
    fallbackRecentIds,
  });

  const labelOf = (id: ComposerTriggerCategoryId) =>
    composerTriggerCategoryLabel(id, props.providerName, m);
  const triggerChar = props.mode === "mention" ? "@" : "/";
  const sheet = props.presentation === "sheet";
  const maxHeight = Math.min(280, Math.max(156, height - keyboardHeight - 144));

  const renderCategoryBody = () => {
    const active = view.activeCategory;
    if (!active) return null;
    const categoryLabel = labelOf(active.id);
    const trimmedQuery = props.query.trim();
    const rightHint = view.lockedFromDollar
      ? gt`Skills moved to @`
      : trimmedQuery
        ? `"${trimmedQuery}"`
        : null;

    const header = (
      <View
        className={cn(
          "min-h-[42px] flex-row items-center gap-1.5 border-border px-2.5",
          sheet && (Platform.OS === "ios" ? "bg-sheet" : "bg-header"),
        )}
        style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
      >
        {view.lockedFromDollar ? (
          <View className="flex-row items-center gap-1.5 px-1 py-2">
            <Text className="font-t3-bold text-sm text-foreground" numberOfLines={1}>
              {categoryLabel}
            </Text>
            <Text
              className="text-xs text-foreground-muted"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {active.items.length}
            </Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setDrilledCategory(null)}
            className="flex-row items-center gap-1 px-1 py-2 active:opacity-60"
          >
            <SymbolView
              aria-hidden
              name="chevron.left"
              size={14}
              tintColorClassName="accent-icon-subtle"
              type="monochrome"
            />
            <Text className="font-t3-bold text-sm text-foreground" numberOfLines={1}>
              {categoryLabel}
            </Text>
            <Text
              className="text-xs text-foreground-muted"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {active.items.length}
            </Text>
          </Pressable>
        )}
        {rightHint ? (
          <Text
            className="ml-auto max-w-[45%] shrink text-xs text-foreground-muted"
            numberOfLines={1}
          >
            {rightHint}
          </Text>
        ) : null}
      </View>
    );

    const content =
      active.items.length > 0 ? (
        active.items.map((item, index) => props.renderItem(item, index === active.items.length - 1))
      ) : (
        <View className="items-center gap-2.5 px-4 py-5">
          <Text className="text-center text-xs text-foreground-muted">
            {trimmedQuery
              ? gt`No matches for "${{ query: trimmedQuery }}" in ${{ category: categoryLabel }}.`
              : gt`Nothing in ${{ category: categoryLabel }}.`}
          </Text>
          {active.fallbackAllCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setDrilledCategory(null)}
              className="rounded-lg border border-border px-3 py-1.5 active:opacity-60"
            >
              <Text className="font-t3-medium text-xs text-foreground">
                {gt`${plural(
                  { count: active.fallbackAllCount },
                  {
                    one: part`View ${{ count: active.fallbackAllCount }} match across all ${{ trigger: triggerChar }}`,
                    other: part`View ${{ count: active.fallbackAllCount }} matches across all ${{ trigger: triggerChar }}`,
                  },
                )}`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      );

    if (sheet) {
      return (
        <ScrollView
          key={active.id}
          className="flex-1"
          stickyHeaderIndices={[0]}
          contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
          contentContainerStyle={{ paddingBottom: Math.max(20, insets.bottom) }}
        >
          {header}
          {content}
        </ScrollView>
      );
    }

    return (
      <View style={{ maxHeight }}>
        {header}
        <ScrollView
          key={active.id}
          style={{ flexShrink: 1 }}
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          {content}
        </ScrollView>
      </View>
    );
  };

  if (view.viewKind === "category") {
    return renderCategoryBody();
  }

  const body =
    view.viewKind === "search" ? (
      view.searchGroups.map(({ id, items }, groupIndex) => (
        <View key={id}>
          <Text className="px-3.5 pt-2.5 pb-1 text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted">
            {labelOf(id)}
          </Text>
          {items.map((item, index) =>
            props.renderItem(
              item,
              index === items.length - 1 && groupIndex === view.searchGroups.length - 1,
            ),
          )}
        </View>
      ))
    ) : (
      <>
        {view.recent.length > 0 ? (
          <View>
            <Text className="px-3.5 pt-2.5 pb-1 text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted">
              {gt`Recent`}
            </Text>
            {view.recent.map((item, index) =>
              props.renderItem(
                item,
                index === view.recent.length - 1,
                props.mode === "mention"
                  ? { trailingMeta: composerMentionItemKindLabel(item, m) }
                  : undefined,
              ),
            )}
          </View>
        ) : null}
        <View
          className={cn(view.recent.length > 0 && "border-border")}
          style={view.recent.length > 0 ? { borderTopWidth: StyleSheet.hairlineWidth } : undefined}
        >
          {view.categories.map(({ id, items }, index) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              onPress={() => setDrilledCategory(id)}
              className="min-h-[44px] flex-row items-center gap-2.5 border-border px-3.5 py-2 active:opacity-60"
              style={{
                borderBottomWidth:
                  index === view.categories.length - 1 ? 0 : StyleSheet.hairlineWidth,
              }}
            >
              <SymbolView
                aria-hidden
                name={CATEGORY_SYMBOL[id]}
                size={16}
                tintColorClassName="accent-icon-subtle"
                type="monochrome"
              />
              <Text className="min-w-0 flex-1 text-base text-foreground" numberOfLines={1}>
                {labelOf(id)}
              </Text>
              <Text
                className="shrink-0 text-xs text-foreground-muted"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {items.length}
              </Text>
              <SymbolView
                aria-hidden
                name="chevron.right"
                size={13}
                tintColorClassName="accent-icon-subtle"
                type="monochrome"
              />
            </Pressable>
          ))}
        </View>
      </>
    );

  if (sheet) {
    return (
      <ScrollView
        key={view.viewKind}
        className="flex-1"
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        contentContainerStyle={{ paddingBottom: Math.max(20, insets.bottom) }}
      >
        {body}
      </ScrollView>
    );
  }

  return (
    <View style={{ maxHeight }}>
      <ScrollView
        key={view.viewKind}
        style={{ flexShrink: 1 }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        {body}
      </ScrollView>
    </View>
  );
}
