/**
 * [INPUT]: The composer model session, provider option descriptors, and the trigger frame.
 * [OUTPUT]: Android's model directory with provider and Favorites tabs, reasoning, and model options.
 * [POS]: Presented over the Android composer in both window sizes.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isReasoningControl,
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ModelSelection, ProviderOptionDescriptor } from "@t3tools/contracts";
import type { MenuAction } from "@react-native-menu/menu";
import { getProviderOptionCurrentValue } from "@t3tools/shared/model";
import { useGT } from "gt-react-native";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LegendList } from "@legendapp/list/react-native";
import { ProviderIcon } from "../../../components/ProviderIcon";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { modelMatchesCatalogQuery } from "../../threads/thread-settings-sheet-state";
import { AndroidPickerOverlay, type AndroidPickerAnchor } from "./AndroidPickerOverlay";
import { AndroidReasoningSlider } from "./AndroidReasoningSlider";

export function AndroidModelDirectory(props: {
  readonly anchor?: AndroidPickerAnchor | undefined;
  readonly groups: ReadonlyArray<ProviderGroup>;
  readonly selected: ModelSelection | null;
  readonly reportedSelection: ModelSelection | null;
  readonly descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  readonly reasoningLocked: boolean;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly favoritesLoaded: boolean;
  readonly favoritesOnly: boolean;
  readonly providerFilter: string | null;
  readonly query: string;
  readonly showLegacy: boolean;
  readonly hasLegacy: boolean;
  readonly onSelectTab: (provider: string | null) => void;
  readonly onQuery: (query: string) => void;
  readonly onShowLegacy: (show: boolean) => void;
  readonly onSelect: (option: ModelOption) => void;
  readonly onFavorite: (option: ModelOption) => void;
  readonly onOption: (id: string, value: string | boolean) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const isSelected = (model: ModelOption) =>
    props.selected?.instanceId === model.selection.instanceId &&
    props.selected.model === model.selection.model;
  const models = props.groups.flatMap((group) =>
    group.models.filter((model) => !model.isHidden || isSelected(model)),
  );
  const activeTab =
    props.providerFilter ??
    (props.favoritesOnly || models.some((model) => props.favoriteKeys.has(model.key))
      ? null
      : (props.selected?.instanceId ?? props.groups[0]?.providerKey));
  const query = props.query.trim().toLowerCase();
  const listed = models.filter((model) => {
    if (query)
      return modelMatchesCatalogQuery({ model, providerLabel: model.providerLabel, query });
    if (activeTab === null) return props.favoriteKeys.has(model.key);
    return (
      model.providerKey === activeTab &&
      (props.showLegacy ||
        !model.isLegacy ||
        isSelected(model) ||
        props.favoriteKeys.has(model.key))
    );
  });

  return (
    <AndroidPickerOverlay anchor={props.anchor} onClose={props.onClose}>
      <View className="min-h-0 flex-1">
        <View className="min-h-[44px] shrink-0 flex-row items-center gap-2 pl-3 pr-1.5">
          <SymbolView name="magnifyingglass" size={16} tintColorClassName="accent-icon-muted" />
          <TextInput
            testID="android-model-directory-search"
            value={props.query}
            onChangeText={props.onQuery}
            placeholder={gt("Search models…")}
            placeholderTextColorClassName="accent-placeholder"
            accessibilityLabel={gt("Search models…")}
            autoCorrect={false}
            className="min-h-[44px] min-w-0 flex-1 p-0 font-sans text-sm text-foreground"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Close")}
            className="size-[44px] items-center justify-center rounded-lg active:bg-subtle"
            onPress={props.onClose}
          >
            <SymbolView name="xmark" size={18} tintColorClassName="accent-icon" />
          </Pressable>
        </View>
        {!query ? (
          <ScrollView
            horizontal
            className="shrink-0 grow-0"
            keyboardShouldPersistTaps="always"
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="items-center px-2 pb-1"
          >
            {[
              { id: null, label: gt("Favorites"), model: undefined },
              ...props.groups.map((group) => ({
                id: group.providerKey,
                label: group.providerLabel,
                model: group.models[0],
              })),
            ].map((tab) => (
              <Pressable
                key={tab.id ?? "tab:favorites"}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: activeTab === tab.id }}
                onPress={() => props.onSelectTab(tab.id)}
                className="size-[44px] items-center justify-center rounded-lg active:bg-subtle"
              >
                <View
                  className={cn(
                    "size-[34px] items-center justify-center rounded-md",
                    activeTab === tab.id && "bg-foreground/10",
                  )}
                >
                  {tab.model ? (
                    <ProviderIcon
                      provider={tab.model.providerDriver}
                      iconUrl={tab.model.providerIconUrl}
                      size={20}
                    />
                  ) : (
                    <SymbolView name="star.fill" size={18} tintColorClassName="accent-icon" />
                  )}
                </View>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <LegendList
          renderScrollComponent={NativeScrollView}
          estimatedItemSize={44}
          data={listed}
          keyExtractor={(item) => item.key}
          keyboardShouldPersistTaps="always"
          contentContainerClassName="px-2 pb-2"
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <View className="flex-row items-center overflow-hidden rounded-lg">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  selected: isSelected(item),
                  disabled: item.isUnavailable === true,
                }}
                disabled={item.isUnavailable}
                className={cn(
                  "min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 px-2 active:bg-subtle",
                  item.isUnavailable && "opacity-50",
                )}
                onPress={() => props.onSelect(item)}
              >
                <ProviderIcon
                  provider={item.providerDriver}
                  iconUrl={item.providerIconUrl}
                  size={16}
                />
                <AppText className="min-w-0 shrink text-sm text-foreground" numberOfLines={1}>
                  {item.label}
                </AppText>
                {isSelected(item) ? (
                  <SymbolView name="checkmark" size={14} tintColorClassName="accent-icon" />
                ) : null}
              </Pressable>
              {props.favoritesLoaded ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    props.favoriteKeys.has(item.key)
                      ? gt("Remove from favorites")
                      : gt("Add to favorites")
                  }
                  accessibilityState={{ selected: props.favoriteKeys.has(item.key) }}
                  className="size-[44px] items-center justify-center rounded-lg active:bg-subtle"
                  onPress={() => props.onFavorite(item)}
                >
                  <SymbolView
                    name={props.favoriteKeys.has(item.key) ? "star.fill" : "star"}
                    size={15}
                    tintColorClassName={
                      props.favoriteKeys.has(item.key)
                        ? "accent-warning-foreground"
                        : "accent-icon-muted"
                    }
                  />
                </Pressable>
              ) : null}
            </View>
          )}
          ListEmptyComponent={
            <AppText className="px-3 py-4 text-sm text-foreground-muted">
              {!query && activeTab === null ? gt("No favorite models") : gt("No models found")}
            </AppText>
          }
          ListFooterComponent={
            !query && activeTab !== null && props.hasLegacy ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: props.showLegacy }}
                className="min-h-[44px] flex-row items-center gap-2 rounded-lg px-2 active:bg-subtle"
                onPress={() => props.onShowLegacy(!props.showLegacy)}
              >
                <AppText className="text-sm text-foreground-muted">
                  {gt("Show legacy models")}
                </AppText>
                <SymbolView
                  name={props.showLegacy ? "chevron.up" : "chevron.down"}
                  size={12}
                  tintColorClassName="accent-icon-muted"
                />
              </Pressable>
            ) : undefined
          }
        />
        <AndroidModelOptions
          descriptors={props.descriptors}
          selected={props.selected}
          reportedSelection={props.reportedSelection}
          reasoningLocked={props.reasoningLocked}
          onOption={props.onOption}
        />
      </View>
    </AndroidPickerOverlay>
  );
}

function AndroidModelOptions(props: {
  readonly descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  readonly selected: ModelSelection | null;
  readonly reportedSelection: ModelSelection | null;
  readonly reasoningLocked: boolean;
  readonly onOption: (id: string, value: string | boolean) => void;
}) {
  const gt = useGT();
  const { bottom } = useSafeAreaInsets();
  const reasoning =
    props.descriptors.find(isReasoningSelect) ??
    props.descriptors.find((option) => option.type === "boolean" && isReasoningControl(option));
  const speed =
    props.descriptors.find((option) => option.type === "select" && option.id === "serviceTier") ??
    props.descriptors.find((option) => option.type === "boolean" && option.id === "fastMode");
  const current = (option: ProviderOptionDescriptor) =>
    getProviderOptionCurrentValue(option, props.selected, props.reportedSelection);
  const reasoningChoices =
    reasoning?.type === "select"
      ? selectableProviderOptionChoices(reasoning).map(({ id, label }) => ({ value: id, label }))
      : reasoning
        ? [
            { value: false, label: gt("Off") },
            { value: true, label: gt("On") },
          ]
        : [];
  const reasoningValue = reasoning ? current(reasoning) : null;
  const reasoningIndex = reasoningChoices.findIndex(
    ({ value }) => value === (reasoningValue ?? false),
  );
  const speedChoices =
    speed?.type === "select"
      ? selectableProviderOptionChoices(speed).map(({ id, label, isDefault }) => ({
          value: id,
          label,
          isDefault,
        }))
      : speed
        ? [
            {
              value: false,
              label: gt("Standard", { $context: "response speed" }),
              isDefault: true,
            },
            { value: true, label: gt("Fast", { $context: "response speed" }), isDefault: false },
          ]
        : [];
  const speedValue = speed ? current(speed) : null;
  const more = props.descriptors.filter(
    (option) =>
      option !== reasoning &&
      option !== speed &&
      (option.type === "boolean" ||
        selectableProviderOptionChoices(option).some(({ id }) => id !== current(option))),
  );
  const moreGroups = more.map((option) => ({
    option,
    entries: (option.type === "boolean"
      ? [{ value: !(current(option) === true), label: option.label }]
      : selectableProviderOptionChoices(option).map(({ id, label }) => ({ value: id, label }))
    ).map(({ value, label }) => ({
      id: JSON.stringify([option.id, value]),
      title: label,
      state: (option.type === "boolean" ? current(option) === true : current(option) === value)
        ? ("on" as const)
        : ("off" as const),
      value,
    })),
  }));

  return (
    <View className="shrink-0 bg-subtle" style={{ paddingBottom: bottom }}>
      {reasoning && reasoningChoices.length > 1 ? (
        <AndroidReasoningSlider
          label={gt("Reasoning strength")}
          options={reasoningChoices}
          selectedIndex={reasoningIndex}
          lockedLabel={props.reasoningLocked ? gt("Reasoning controlled by prompt") : undefined}
          onChange={(index) => {
            const option = reasoningChoices[index];
            if (option) props.onOption(reasoning.id, option.value);
          }}
        />
      ) : null}
      {speedChoices.length > 0 || moreGroups.length > 0 ? (
        <View className="min-h-[44px] flex-row items-center gap-2 border-t border-border-subtle px-3">
          {speed && speedChoices.length > 0 ? (
            <ScrollView
              horizontal
              className="min-w-0 shrink grow-0"
              keyboardShouldPersistTaps="always"
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="items-stretch"
            >
              <View className="flex-row items-stretch px-0.5">
                <View
                  pointerEvents="none"
                  className="absolute inset-x-0 inset-y-[6px] rounded-lg bg-foreground/6"
                />
                {speedChoices.map(({ value, label, isDefault }, index) => {
                  const selected =
                    speedValue === value || (speedValue == null && isDefault === true);
                  return (
                    <Pressable
                      key={String(value)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      className="min-h-[44px] justify-center active:opacity-75"
                      onPress={() => props.onOption(speed.id, value)}
                    >
                      <View
                        className={cn(
                          "min-h-[28px] flex-row items-center gap-1 rounded-md px-2",
                          selected && "bg-foreground/10",
                        )}
                      >
                        {index > 0 ? (
                          <SymbolView
                            name="bolt.circle"
                            size={12}
                            tintColorClassName={selected ? "accent-icon" : "accent-icon-muted"}
                          />
                        ) : null}
                        <AppText
                          className={cn(
                            "text-xs",
                            selected ? "font-t3-medium text-foreground" : "text-foreground-muted",
                          )}
                        >
                          {label}
                        </AppText>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          ) : null}
          {moreGroups.length > 0 ? (
            <View className="ml-auto shrink-0">
              <Menu
                isAnchoredToRight
                title={gt("More model options")}
                actions={moreGroups.flatMap<MenuAction>(({ option, entries }) =>
                  moreGroups.length === 1 || option.type === "boolean"
                    ? entries
                    : [{ id: option.id, title: option.label, subactions: entries }],
                )}
                onPressAction={({ nativeEvent }) => {
                  for (const { option, entries } of moreGroups) {
                    const entry = entries.find(({ id }) => id === nativeEvent.event);
                    if (entry) {
                      props.onOption(option.id, entry.value);
                      return;
                    }
                  }
                }}
              >
                <View
                  accessible
                  accessibilityLabel={gt("More model options")}
                  className="size-[44px] items-center justify-center rounded-lg"
                >
                  <SymbolView
                    name="slider.horizontal.3"
                    size={18}
                    tintColorClassName="accent-icon"
                  />
                </View>
              </Menu>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
