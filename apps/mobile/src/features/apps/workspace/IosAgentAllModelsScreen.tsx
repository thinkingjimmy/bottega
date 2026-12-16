/**
 * [INPUT]: Full provider-grouped catalog items, favorites/filter state, and search/refresh callbacks.
 * [OUTPUT]: Pushed iOS All models screen with pinned Favorites, provider groups, and bottom Search + More toolbar.
 * [POS]: Second screen in the iOS composer Agent sheet navigation stack.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { LegendListRenderItemProps } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { part, plural, useGT } from "gt-react-native";
import { use, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProviderIcon, ProviderInstanceIcon } from "../../../components/ProviderIcon";
import { AppBar, type AppBarSearch } from "../../../components/ui/AppBar";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { READABLE_WIDTH_STYLE, ROW_MIN_HEIGHT } from "../../../components/ui/listMetrics";
import { RefreshControl } from "../../../components/ui/RefreshControl";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import { useSearchToolbarInset } from "../../../components/ui/useBarInset";
import { cn } from "../../../lib/cn";
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { useIosAgentSheetSurface, type IosAgentSheetSurface } from "./iosAgentSheetTheme";

export type IosAgentDirectoryItem =
  | {
      readonly kind: "favorites";
      readonly key: string;
      readonly collapsible: boolean;
      readonly collapsed: boolean;
      readonly modelCount: number;
    }
  | {
      readonly kind: "provider";
      readonly key: string;
      readonly provider: {
        readonly key: string;
        readonly driver: string | undefined;
        readonly iconUrl: string | undefined;
        readonly label: string;
        readonly collapsible: boolean;
        readonly collapsed: boolean;
        readonly modelCount: number;
      };
    }
  | {
      readonly kind: "subProvider";
      readonly key: string;
      readonly expansionKey: string;
      readonly label: string;
      readonly detail: string | undefined;
      readonly collapsed: boolean;
      readonly modelCount: number;
    }
  | {
      readonly kind: "model";
      readonly key: string;
      readonly option: ModelOption;
      readonly showProvider?: boolean;
      readonly isFirst: boolean;
      readonly isLast: boolean;
    }
  | {
      readonly kind: "notice";
      readonly key: string;
      readonly text: string;
    }
  | {
      readonly kind: "empty";
      readonly key: "empty";
    };

export interface IosAgentAllModelsScreenProps {
  readonly items: ReadonlyArray<IosAgentDirectoryItem>;
  readonly providerGroups: ReadonlyArray<ProviderGroup>;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly favoritesLoaded: boolean;
  readonly favoritesOnly: boolean;
  readonly providerFilter: string | null;
  readonly searchQuery: string;
  readonly showLegacy: boolean;
  readonly hasLegacyModels: boolean;
  readonly manageHidden: boolean;
  readonly pendingHiddenKeys: ReadonlySet<string>;
  readonly isDisplayed: (option: ModelOption) => boolean;
  readonly onSelectModel: (option: ModelOption) => void;
  readonly onToggleFavorite: (option: ModelOption) => void;
  readonly onToggleHidden: (option: ModelOption) => void;
  readonly onToggleSection: (key: string) => void;
  readonly onSetFavoritesOnly: (value: boolean) => void;
  readonly onSetProviderFilter: (value: string | null) => void;
  readonly onSetSearchQuery: (value: string) => void;
  readonly onSetShowLegacy: (value: boolean) => void;
  readonly onSetManageHidden: (value: boolean) => void;
  readonly onBack: () => void;
  readonly canRefresh: boolean;
  readonly isRefreshing: boolean;
  readonly onRefresh: () => void;
}

const MAINTAIN_VISIBLE_CONTENT_POSITION = {
  data: false,
  size: true,
} as const;
const LAYOUT_TRANSITION = LinearTransition.duration(180);

function DirectorySectionHeader(props: {
  readonly icon?: ReactNode;
  readonly driver?: string | undefined;
  readonly iconUrl?: string | undefined;
  readonly label: string;
  readonly nested?: boolean;
  readonly detail?: string | undefined;
  readonly collapsible: boolean;
  readonly collapsed: boolean;
  readonly modelCount: number;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const content = (
    <>
      {props.nested ? null : props.icon !== undefined ? (
        props.icon
      ) : (
        <ProviderIcon iconUrl={props.iconUrl} provider={props.driver} size={14} />
      )}
      {props.detail ? (
        <View className="min-w-0 flex-1 py-1">
          <Text className="text-xs font-t3-semibold text-foreground-muted">{props.label}</Text>
          <Text className="text-xs text-foreground-muted">{props.detail}</Text>
        </View>
      ) : (
        <Text className="text-xs font-t3-semibold text-foreground-muted">{props.label}</Text>
      )}
      {props.collapsible ? (
        <>
          <View className="flex-1" />
          {props.collapsed ? (
            <Text className="text-2xs font-t3-medium tabular-nums text-foreground-muted">
              {props.modelCount}
            </Text>
          ) : null}
          <SymbolView
            name={props.collapsed ? "chevron.down" : "chevron.up"}
            size={11}
            tintColorClassName="accent-icon-subtle"
            type="monochrome"
          />
        </>
      ) : null}
    </>
  );

  if (props.collapsible) {
    return (
      <Pressable
        accessibilityLabel={gt`${{ provider: props.label }}, ${plural(
          { count: props.modelCount },
          {
            one: part`${{ count: props.modelCount }} model`,
            other: part`${{ count: props.modelCount }} models`,
          },
        )}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: !props.collapsed }}
        className="mx-4 mt-3 flex-row items-center gap-2 rounded-xl px-3 pb-1.5 pt-2 active:opacity-60"
        style={{ minHeight: ROW_MIN_HEIGHT.control }}
        onPress={props.onToggle}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View
      accessibilityRole="header"
      className={cn(
        "mx-4 mt-3 min-h-9 flex-row items-center gap-2 px-3 pb-1.5 pt-1",
        props.nested && "mt-2",
      )}
    >
      {content}
    </View>
  );
}

function DirectoryModelRow(props: {
  readonly option: ModelOption;
  readonly selected: boolean;
  readonly isFavorite: boolean;
  readonly favoritesLoaded: boolean;
  readonly showProvider: boolean;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly manageHidden: boolean;
  readonly hiddenUpdatePending: boolean;
  readonly surface: IosAgentSheetSurface;
  readonly onPress: () => void;
  readonly onToggleFavorite: () => void;
  readonly onToggleHidden: () => void;
}) {
  const gt = useGT();
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const badge = props.option.providerBadge;
  const providerNameLabel = props.showProvider && badge?.showBadge ? badge.displayName : null;
  const subtitle = [providerNameLabel, props.option.subtitle].filter(Boolean).join(" · ");
  const rowSurface =
    pressedKey === props.option.key ? props.surface.pressedBg : props.surface.cardBg;

  return (
    <View
      className={cn(
        "mx-4 overflow-hidden",
        props.isFirst && "rounded-t-[22px]",
        props.isLast && "rounded-b-[22px]",
      )}
      style={{
        backgroundColor: rowSurface,
        borderLeftWidth: StyleSheet.hairlineWidth,
        borderRightWidth: StyleSheet.hairlineWidth,
        borderTopWidth: props.isFirst ? StyleSheet.hairlineWidth : 0,
        borderBottomWidth: props.isLast ? StyleSheet.hairlineWidth : 0,
        borderColor: props.surface.borderColor,
      }}
    >
      <View className="min-h-[48px] flex-row items-center gap-1 pl-4 pr-1.5">
        <Pressable
          accessibilityLabel={[
            props.option.label,
            props.showProvider ? props.option.providerLabel : null,
            props.option.subtitle,
          ]
            .filter(Boolean)
            .join(", ")}
          accessibilityRole="radio"
          accessibilityState={{
            checked: props.selected,
            disabled: props.option.isUnavailable === true || props.option.isHidden === true,
          }}
          className="min-h-[48px] min-w-0 flex-1 flex-row items-center gap-2.5 py-2"
          disabled={props.option.isUnavailable || props.option.isHidden}
          onPressIn={() => setPressedKey(props.option.key)}
          onPressOut={() => setPressedKey(null)}
          onPress={props.onPress}
        >
          {props.showProvider ? (
            <View className="shrink-0">
              {badge?.showBadge ? (
                <ProviderInstanceIcon
                  iconUrl={props.option.providerIconUrl}
                  provider={props.option.providerDriver}
                  displayName={badge.displayName}
                  accentColor={badge.accentColor}
                  surfaceColor={rowSurface}
                  showBadge
                  size={16}
                />
              ) : (
                <ProviderIcon
                  iconUrl={props.option.providerIconUrl}
                  provider={props.option.providerDriver}
                  size={16}
                />
              )}
            </View>
          ) : null}
          <View className="min-w-0 flex-1">
            <View className="flex-row items-center gap-2">
              <Text
                className={
                  props.selected
                    ? "min-w-0 shrink text-base font-t3-semibold text-foreground"
                    : "min-w-0 shrink text-base font-t3-medium text-foreground"
                }
                numberOfLines={1}
              >
                {props.option.label}
              </Text>
              {props.option.isDefault ? (
                <View className="rounded-md bg-subtle-strong px-1.5 py-0.5">
                  <Text className="text-3xs font-t3-bold text-foreground-muted">
                    {gt({ context: "badge on the default model" })`Default`}
                  </Text>
                </View>
              ) : null}
              {props.option.isLegacy ? (
                <View className="rounded-md bg-subtle px-1.5 py-0.5">
                  <Text className="text-3xs font-t3-bold text-foreground-muted">
                    {gt({ context: "badge on an older model" })`Legacy`}
                  </Text>
                </View>
              ) : null}
              {props.option.isHidden ? (
                <Text className="text-xs text-foreground-muted">
                  {gt({ context: "model is hidden from the picker" })`Hidden`}
                </Text>
              ) : null}
              {props.option.isUnavailable ? (
                <Text className="text-xs text-foreground">
                  {gt({ context: "model cannot be used" })`Unavailable`}
                </Text>
              ) : null}
            </View>
            {subtitle ? (
              <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {props.selected ? (
            <SymbolView
              name="checkmark"
              size={17}
              tintColorClassName="accent-icon"
              type="monochrome"
              weight="semibold"
            />
          ) : null}
        </Pressable>
        {props.manageHidden && props.option.canHide ? (
          <Pressable
            accessibilityLabel={
              props.option.isHidden
                ? gt`Show model: ${{ provider: props.option.providerLabel }}, ${{ model: props.option.label }}`
                : gt`Hide model: ${{ provider: props.option.providerLabel }}, ${{ model: props.option.label }}`
            }
            accessibilityRole="button"
            accessibilityState={{ disabled: props.hiddenUpdatePending }}
            className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-60"
            disabled={props.hiddenUpdatePending}
            onPress={props.onToggleHidden}
          >
            <SymbolView
              name={props.option.isHidden ? "eye.slash" : "eye"}
              size={17}
              tintColorClassName={props.option.isHidden ? "accent-icon-subtle" : "accent-icon"}
              type="monochrome"
            />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityLabel={
            props.isFavorite
              ? gt`Remove from favorites: ${{ provider: props.option.providerLabel }}, ${{ model: props.option.label }}`
              : gt`Add to favorites: ${{ provider: props.option.providerLabel }}, ${{ model: props.option.label }}`
          }
          accessibilityRole="button"
          accessibilityState={{ disabled: !props.favoritesLoaded, selected: props.isFavorite }}
          className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-60"
          disabled={!props.favoritesLoaded}
          onPress={props.onToggleFavorite}
        >
          <SymbolView
            name={props.isFavorite ? "star.fill" : "star"}
            size={17}
            tintColorClassName={props.isFavorite ? "accent-icon" : "accent-icon-subtle"}
            type="monochrome"
          />
        </Pressable>
      </View>
      {props.isLast ? null : (
        <View
          className={props.showProvider ? "ml-11" : "ml-4"}
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: props.surface.separatorColor,
          }}
        />
      )}
    </View>
  );
}

export function IosAgentAllModelsScreen(props: IosAgentAllModelsScreenProps) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const inFormSheet = use(RoutedFormSheetContext);
  const surface = useIosAgentSheetSurface();
  const clearSearch = useEffectEvent(() => props.onSetSearchQuery(""));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears transient directory search when navigating back to the root screen
  useEffect(() => () => clearSearch(), []);

  const search: AppBarSearch = {
    value: props.searchQuery,
    onChangeText: props.onSetSearchQuery,
    placeholder: gt`Find a model`,
    clearAccessibilityLabel: gt`Clear model search`,
    mode: "inline",
    compactToolbar: true,
  };
  const searchToolbarInset = useSearchToolbarInset(search);
  const hasCustomCatalogFilter =
    props.favoritesOnly || props.providerFilter !== null || props.showLegacy || props.manageHidden;
  const hasActiveCatalogFilter =
    props.favoritesOnly || props.providerFilter !== null || props.searchQuery.trim().length > 0;
  const providerFilters = [
    { id: "all-providers", title: gt`All providers`, value: null },
    ...props.providerGroups.map((group) => ({
      id: `provider:${group.providerKey}`,
      title: group.providerLabel,
      value: group.providerKey,
    })),
  ];

  const listItems: ReadonlyArray<IosAgentDirectoryItem> =
    props.items.length === 0 ? [{ kind: "empty", key: "empty" }] : props.items;

  const renderItem = (itemProps: LegendListRenderItemProps<IosAgentDirectoryItem>) => {
    const item = itemProps.item;
    if (item.kind === "favorites") {
      return (
        <DirectorySectionHeader
          collapsible={item.collapsible}
          collapsed={item.collapsed}
          icon={
            <SymbolView
              name="star.fill"
              size={13}
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          }
          label={gt({ context: "section heading for favorite models" })`Favorites`}
          modelCount={item.modelCount}
          onToggle={() => props.onToggleSection(item.key)}
        />
      );
    }
    if (item.kind === "provider") {
      return (
        <DirectorySectionHeader
          collapsible={item.provider.collapsible}
          collapsed={item.provider.collapsed}
          driver={item.provider.driver}
          iconUrl={item.provider.iconUrl}
          label={item.provider.label}
          modelCount={item.provider.modelCount}
          onToggle={() => props.onToggleSection(item.provider.key)}
        />
      );
    }
    if (item.kind === "subProvider") {
      return (
        <DirectorySectionHeader
          nested
          collapsible={item.detail === undefined}
          collapsed={item.collapsed}
          detail={item.detail}
          label={item.label}
          modelCount={item.modelCount}
          onToggle={() => props.onToggleSection(item.expansionKey)}
        />
      );
    }
    if (item.kind === "model") {
      return (
        <DirectoryModelRow
          option={item.option}
          selected={props.isDisplayed(item.option)}
          isFavorite={props.favoriteKeys.has(item.option.key)}
          favoritesLoaded={props.favoritesLoaded}
          showProvider={item.showProvider === true}
          isFirst={item.isFirst}
          isLast={item.isLast}
          manageHidden={props.manageHidden}
          hiddenUpdatePending={props.pendingHiddenKeys.has(item.option.key)}
          surface={surface}
          onPress={() => {
            props.onSelectModel(item.option);
            props.onBack();
          }}
          onToggleFavorite={() => props.onToggleFavorite(item.option)}
          onToggleHidden={() => props.onToggleHidden(item.option)}
        />
      );
    }
    if (item.kind === "notice") {
      return <Text className="mx-7 mt-2 text-xs text-foreground-muted">{item.text}</Text>;
    }
    return (
      <View className="items-center px-8 py-14">
        <Text className="text-center text-sm text-foreground-muted">
          {props.favoritesOnly &&
          props.providerFilter === null &&
          props.searchQuery.trim().length === 0
            ? gt`No favorite models`
            : hasActiveCatalogFilter
              ? gt`No matching models`
              : gt`No available models`}
        </Text>
      </View>
    );
  };

  return (
    <>
      {Platform.OS === "android" && inFormSheet ? (
        <View
          pointerEvents="none"
          className="items-center pt-2"
          style={{ backgroundColor: surface.sheetBg }}
        >
          <View className="h-1 w-9 rounded-full bg-foreground/20" />
        </View>
      ) : null}
      <AppBar
        title={gt`All models`}
        onBack={props.onBack}
        search={search}
        menus={[
          {
            title: gt`Model filters`,
            icon: hasCustomCatalogFilter
              ? "line.3.horizontal.decrease.circle.fill"
              : "line.3.horizontal.decrease",
            items: [
              {
                id: "favorites-only",
                title: gt`Favorites only`,
                selected: props.favoritesOnly,
                onPress: () => props.onSetFavoritesOnly(!props.favoritesOnly),
              },
              {
                id: "provider",
                title: gt`Provider`,
                items: providerFilters.map((filter) => ({
                  id: filter.id,
                  title: filter.title,
                  selected: props.providerFilter === filter.value,
                  onPress: () => props.onSetProviderFilter(filter.value),
                })),
              },
              ...(props.hasLegacyModels
                ? [
                    {
                      id: "show-legacy",
                      title: gt`Show legacy models`,
                      selected: props.showLegacy,
                      onPress: () => props.onSetShowLegacy(!props.showLegacy),
                    },
                  ]
                : []),
              {
                id: "manage-hidden",
                title: gt`Manage hidden models`,
                selected: props.manageHidden,
                onPress: () => props.onSetManageHidden(!props.manageHidden),
              },
            ],
          },
        ]}
        optionsVersion={[
          props.favoritesOnly,
          props.providerFilter,
          props.providerGroups.map((group) => group.providerKey),
          props.showLegacy,
          props.hasLegacyModels,
          props.manageHidden,
          surface.sheetBg,
        ]}
        hideBottomBorder
      />
      <NativeStackScreenOptions
        optionsVersion={[surface.sheetBg]}
        options={{ contentStyle: { backgroundColor: surface.sheetBg } }}
      />
      {/* oxlint-disable-next-line t3code/require-registered-list-scroll -- Sheet content; sheets sit outside workspace columns and keep their own header handling. */}
      <AnimatedLegendList
        testID="agent-sheet-all-models-list"
        alwaysBounceVertical
        automaticallyAdjustsScrollIndicatorInsets
        className="flex-1"
        style={[READABLE_WIDTH_STYLE, { backgroundColor: surface.sheetBg }]}
        contentContainerStyle={{
          paddingTop: 2,
          paddingBottom: insets.bottom + searchToolbarInset + 20,
        }}
        contentInsetAdjustmentBehavior="automatic"
        data={listItems}
        estimatedItemSize={ROW_MIN_HEIGHT.item}
        extraData={[surface.cardBg, surface.pressedBg, props.manageHidden, props.isDisplayed]}
        getItemType={(item) =>
          item.kind === "model" && item.showProvider ? "favoriteModel" : item.kind
        }
        itemLayoutAnimation={LAYOUT_TRANSITION}
        keyExtractor={(item) => item.key}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={MAINTAIN_VISIBLE_CONTENT_POSITION}
        recycleItems
        refreshControl={
          props.canRefresh ? (
            <RefreshControl refreshing={props.isRefreshing} onRefresh={props.onRefresh} />
          ) : undefined
        }
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
      />
    </>
  );
}
