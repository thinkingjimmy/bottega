/**
 * [INPUT]: Unified trigger menu items, trigger mode/query, local MRU store, presentation mode, max height, empty fallback message, and callbacks.
 * [OUTPUT]: PC-aligned single-column Liquid Glass popover (with pinned Expand header) and iOS Inset Grouped sheet browsing for `@`, `/`, and `$`.
 * [POS]: Browses and filters the native composer's `@`, `/`, and silent `$` menus across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  buildComposerTriggerMenuView,
  composerMentionItemKindLabel,
  composerTriggerCategoryLabel,
  defaultMentionFallbackRecentIds,
  defaultSlashFallbackRecentIds,
  groupComposerTriggerItems,
  isBtwSlashAliasQuery,
  type ComposerTriggerCategoryId,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { READABLE_WIDTH_STYLE } from "../../../components/ui/listMetrics";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { cn } from "../../../lib/cn";
import { themeColorWithAlpha } from "../../../lib/mobileTheme";
import {
  useIosAgentSheetSurface,
  type IosAgentSheetSurface,
} from "../../apps/workspace/iosAgentSheetTheme";
import type { ComposerCommandItem } from "../composerCommandItem";
import {
  COMPOSER_TRIGGER_CATEGORY_SYMBOL,
  ComposerTriggerItemIcon,
} from "../../apps/composer/ComposerTriggerItemIcon";
import { useMobileComposerTriggerMru } from "./composerTriggerMru";

const SHEET_CARD_RADIUS = 20;

function PopoverExpandIconButton(props: { readonly onPress: () => void }) {
  const gt = useGT();
  const { colors, colorScheme } = useControlTheme();
  const dark = colorScheme === "dark";
  const backgroundColor = themeColorWithAlpha(colors["--color-foreground"], dark ? 0.12 : 0.065);
  return (
    <Pressable
      testID="composer-trigger-popover-expand"
      accessibilityRole="button"
      accessibilityLabel={gt`Expand menu`}
      hitSlop={9}
      onPress={props.onPress}
      className="size-[26px] shrink-0 items-center justify-center rounded-full active:opacity-60"
      style={{ backgroundColor }}
    >
      <SymbolView
        aria-hidden
        name="arrow.down.left.and.arrow.up.right"
        size={12}
        weight="medium"
        tintColorClassName="accent-icon"
        type="monochrome"
      />
    </Pressable>
  );
}

function SheetGroupedCard(props: {
  readonly surface: IosAgentSheetSurface;
  readonly children: ReactNode;
}) {
  return (
    <View
      className="overflow-hidden"
      style={{
        borderRadius: SHEET_CARD_RADIUS,
        borderCurve: "continuous",
        backgroundColor: props.surface.cardBg,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: props.surface.borderColor,
      }}
    >
      {props.children}
    </View>
  );
}

function SheetCommandRow(props: {
  readonly item: ComposerCommandItem;
  readonly isLast: boolean;
  readonly slashCommand: boolean;
  readonly showBtwAlias: boolean;
  readonly trailingMeta?: string | undefined;
  readonly surface: IosAgentSheetSurface;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const redundantDescription =
    !props.slashCommand &&
    props.trailingMeta !== undefined &&
    props.item.description.trim().toLowerCase() === props.trailingMeta.trim().toLowerCase();
  const visibleDescription =
    !props.slashCommand && !redundantDescription && props.item.description
      ? props.item.description
      : null;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        onPress={props.onPress}
        className="min-h-[54px] flex-row items-center gap-3 px-3.5 py-2 active:opacity-70"
      >
        <View
          className="size-8 shrink-0 items-center justify-center rounded-[9px]"
          style={{
            backgroundColor: props.surface.iconTileBg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: props.surface.borderColor,
          }}
        >
          <ComposerTriggerItemIcon item={props.item} size={16} ariaHidden />
        </View>
        {props.slashCommand ? (
          <>
            <View className="min-w-0 flex-1">
              <Text className="text-base font-t3-medium text-foreground" numberOfLines={1}>
                {props.item.description || props.item.label}
              </Text>
              {props.showBtwAlias ? (
                <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                  {gt`alias /btw`}
                </Text>
              ) : null}
            </View>
            <Text
              className="max-w-[42%] shrink-0 font-mono text-xs text-foreground-muted"
              numberOfLines={1}
            >
              {props.item.type === "skill"
                ? `/skill:${formatProviderSkillDisplayName(props.item.skill)}`
                : props.item.label}
            </Text>
          </>
        ) : (
          <>
            <View className="min-w-0 flex-1">
              <Text className="text-base font-t3-medium text-foreground" numberOfLines={1}>
                {props.item.label}
              </Text>
              {visibleDescription ? (
                <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                  {visibleDescription}
                </Text>
              ) : null}
            </View>
            {props.trailingMeta ? (
              <Text className="shrink-0 text-xs text-foreground-muted" numberOfLines={1}>
                {props.trailingMeta}
              </Text>
            ) : null}
          </>
        )}
      </Pressable>
      {props.isLast ? null : (
        <View
          style={{
            marginLeft: 58,
            height: StyleSheet.hairlineWidth,
            backgroundColor: props.surface.separatorColor,
          }}
        />
      )}
    </View>
  );
}

export function ComposerSlashMenu(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly atMessageStart: boolean;
  readonly lockedFromDollar: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly presentation: "popover" | "sheet";
  readonly maxHeight?: number | undefined;
  readonly bottomContentInset?: number | undefined;
  readonly emptyMessage?: string | undefined;
  readonly onExpand?: (() => void) | undefined;
  readonly onSelect: (item: ComposerCommandItem) => void;
  readonly renderItem?: (
    item: ComposerCommandItem,
    isLast: boolean,
    options?: { readonly trailingMeta?: string },
  ) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const surface = useIosAgentSheetSurface();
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
  const maxHeight = props.maxHeight ?? 280;
  const slashCommand = props.mode === "slash";

  const renderSheetRow = (
    item: ComposerCommandItem,
    isLast: boolean,
    options?: { readonly trailingMeta?: string },
  ) => (
    <SheetCommandRow
      key={item.id}
      item={item}
      isLast={isLast}
      slashCommand={slashCommand}
      showBtwAlias={
        slashCommand &&
        item.type === "slash-command" &&
        item.command === "side" &&
        isBtwSlashAliasQuery(props.query)
      }
      trailingMeta={options?.trailingMeta}
      surface={surface}
      onPress={() => props.onSelect(item)}
    />
  );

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

    if (sheet) {
      return (
        <ScrollView
          key={active.id}
          className="flex-1"
          contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: Math.max(24, insets.bottom + (props.bottomContentInset ?? 0) + 12),
          }}
        >
          <View style={READABLE_WIDTH_STYLE} className="gap-3">
            <View className="min-h-[36px] flex-row items-center gap-2 px-1">
              {view.lockedFromDollar ? (
                <View className="flex-row items-center gap-1.5">
                  <Text className="font-t3-semibold text-sm text-foreground" numberOfLines={1}>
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
                  hitSlop={8}
                  className="flex-row items-center gap-1 py-1 active:opacity-60"
                >
                  <SymbolView
                    aria-hidden
                    name="chevron.left"
                    size={14}
                    weight="semibold"
                    tintColorClassName="accent-icon"
                    type="monochrome"
                  />
                  <Text className="font-t3-semibold text-sm text-foreground" numberOfLines={1}>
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

            {active.items.length > 0 ? (
              <SheetGroupedCard surface={surface}>
                {active.items.map((item, index) =>
                  renderSheetRow(item, index === active.items.length - 1),
                )}
              </SheetGroupedCard>
            ) : (
              <SheetGroupedCard surface={surface}>
                <View className="items-center gap-2.5 px-4 py-6">
                  <Text className="text-center text-xs text-foreground-muted">
                    {props.items.length === 0 && props.emptyMessage
                      ? props.emptyMessage
                      : trimmedQuery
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
              </SheetGroupedCard>
            )}
          </View>
        </ScrollView>
      );
    }

    const header = (
      <View
        className="min-h-[42px] flex-row items-center gap-1.5 border-border px-2.5"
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
        <View className="ml-auto flex-row items-center gap-2">
          {rightHint ? (
            <Text className="max-w-[140px] shrink text-xs text-foreground-muted" numberOfLines={1}>
              {rightHint}
            </Text>
          ) : null}
          {props.onExpand ? <PopoverExpandIconButton onPress={props.onExpand} /> : null}
        </View>
      </View>
    );

    const content =
      active.items.length > 0 && props.renderItem ? (
        active.items.map((item, index) =>
          props.renderItem?.(item, index === active.items.length - 1),
        )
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

  if (sheet) {
    const hasSheetContent =
      view.viewKind === "search"
        ? view.searchGroups.length > 0
        : view.recent.length > 0 || view.categories.length > 0;
    return (
      <ScrollView
        key={view.viewKind}
        className="flex-1"
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 8,
          paddingBottom: Math.max(24, insets.bottom + (props.bottomContentInset ?? 0) + 12),
        }}
      >
        <View style={READABLE_WIDTH_STYLE} className="gap-4">
          {!hasSheetContent && props.emptyMessage ? (
            <SheetGroupedCard surface={surface}>
              <View className="items-center px-4 py-6">
                <Text className="text-center text-xs text-foreground-muted">
                  {props.emptyMessage}
                </Text>
              </View>
            </SheetGroupedCard>
          ) : view.viewKind === "search" ? (
            view.searchGroups.map(({ id, items }) => (
              <View key={id} className="gap-1.5">
                <Text className="px-3 text-xs font-t3-semibold text-foreground-muted">
                  {labelOf(id)}
                </Text>
                <SheetGroupedCard surface={surface}>
                  {items.map((item, index) => renderSheetRow(item, index === items.length - 1))}
                </SheetGroupedCard>
              </View>
            ))
          ) : (
            <>
              {view.recent.length > 0 ? (
                <View className="gap-1.5">
                  <Text className="px-3 text-xs font-t3-semibold text-foreground-muted">
                    {gt`Recent`}
                  </Text>
                  <SheetGroupedCard surface={surface}>
                    {view.recent.map((item, index) =>
                      renderSheetRow(
                        item,
                        index === view.recent.length - 1,
                        props.mode === "mention"
                          ? { trailingMeta: composerMentionItemKindLabel(item, m) }
                          : undefined,
                      ),
                    )}
                  </SheetGroupedCard>
                </View>
              ) : null}

              {view.categories.length > 0 ? (
                <SheetGroupedCard surface={surface}>
                  {view.categories.map(({ id, items }, index) => (
                    <View key={id}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setDrilledCategory(id)}
                        className="min-h-[52px] flex-row items-center gap-3 px-3.5 py-2 active:opacity-70"
                      >
                        <View
                          className="size-8 shrink-0 items-center justify-center rounded-[9px]"
                          style={{
                            backgroundColor: surface.iconTileBg,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: surface.borderColor,
                          }}
                        >
                          <SymbolView
                            aria-hidden
                            name={COMPOSER_TRIGGER_CATEGORY_SYMBOL[id]}
                            size={16}
                            tintColorClassName="accent-icon"
                            type="monochrome"
                          />
                        </View>
                        <Text
                          className="min-w-0 flex-1 text-base font-t3-medium text-foreground"
                          numberOfLines={1}
                        >
                          {labelOf(id)}
                        </Text>
                        <Text
                          className="shrink-0 text-sm text-foreground-muted"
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
                      {index === view.categories.length - 1 ? null : (
                        <View
                          style={{
                            marginLeft: 58,
                            height: StyleSheet.hairlineWidth,
                            backgroundColor: surface.separatorColor,
                          }}
                        />
                      )}
                    </View>
                  ))}
                </SheetGroupedCard>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
    );
  }

  const trimmedQuery = props.query.trim();
  const popoverHeader = props.onExpand ? (
    <View
      className="min-h-[38px] flex-row items-center justify-between gap-2 border-border px-3.5 py-1.5"
      style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
    >
      <Text
        className="min-w-0 flex-1 text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted"
        numberOfLines={1}
      >
        {props.mode === "mention" ? gt`References & skills` : gt`Commands`}
      </Text>
      {view.viewKind === "search" && trimmedQuery ? (
        <Text className="max-w-[120px] shrink text-xs text-foreground-muted" numberOfLines={1}>
          {`"${trimmedQuery}"`}
        </Text>
      ) : null}
      <PopoverExpandIconButton onPress={props.onExpand} />
    </View>
  ) : null;

  const body =
    view.viewKind === "search" ? (
      view.searchGroups.map(({ id, items }, groupIndex) => (
        <View key={id}>
          <View className="px-3.5 pt-2.5 pb-1">
            <Text className="text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted">
              {labelOf(id)}
            </Text>
          </View>
          {items.map((item, index) =>
            props.renderItem?.(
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
            <View className="px-3.5 pt-2.5 pb-1">
              <Text className="text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted">
                {gt`Recent`}
              </Text>
            </View>
            {view.recent.map((item, index) =>
              props.renderItem?.(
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
                name={COMPOSER_TRIGGER_CATEGORY_SYMBOL[id]}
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

  return (
    <View style={{ maxHeight }}>
      {popoverHeader}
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
