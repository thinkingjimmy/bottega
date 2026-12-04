/**
 * [INPUT]: The composer model session, provider option descriptors, and the trigger frame.
 * [OUTPUT]: The model directory with provider and Favorites tabs, reasoning, and inline model options.
 * [POS]: Model picker on iOS and Android; a sheet on phones, anchored in split view.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isReasoningControl,
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ModelSelection, ProviderOptionDescriptor } from "@t3tools/contracts";
import { getProviderOptionCurrentValue } from "@t3tools/shared/model";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LegendList } from "@legendapp/list/react-native";
import { ProviderIcon } from "../../../components/ProviderIcon";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { NativeSwitch } from "../../../components/ui/NativeSwitch";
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
            placeholder={gt`Search models…`}
            placeholderTextColorClassName="accent-placeholder"
            accessibilityLabel={gt`Search models…`}
            autoCorrect={false}
            className="min-h-[44px] min-w-0 flex-1 p-0 font-sans text-sm text-foreground"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Close`}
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
              { id: null, label: gt`Favorites`, model: undefined },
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
                      ? gt`Remove from favorites`
                      : gt`Add to favorites`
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
              {!query && activeTab === null ? gt`No favorite models` : gt`No models found`}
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
                  {gt`Show legacy models`}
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
            { value: false, label: gt`Off` },
            { value: true, label: gt`On` },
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
              label: gt({ context: "response speed" })`Standard`,
              isDefault: true,
            },
            { value: true, label: gt({ context: "response speed" })`Fast`, isDefault: false },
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
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <View className="shrink-0 bg-subtle" style={{ paddingBottom: bottom }}>
      {reasoning && reasoningChoices.length > 1 ? (
        <AndroidReasoningSlider
          label={gt`Reasoning strength`}
          options={reasoningChoices}
          selectedIndex={reasoningIndex}
          lockedLabel={props.reasoningLocked ? gt`Reasoning controlled by prompt` : undefined}
          onChange={(index) => {
            const option = reasoningChoices[index];
            if (option) props.onOption(reasoning.id, option.value);
          }}
        />
      ) : null}
      {speedChoices.length > 0 || more.length > 0 ? (
        <View className="min-h-[46px] flex-row items-center gap-2 border-t border-border-subtle px-3">
          {speed && speedChoices.length > 0 ? (
            <AppText className="shrink-0 text-sm text-foreground-muted">{gt`Speed`}</AppText>
          ) : null}
          <View className="min-w-0 flex-1" />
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
          {more.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`More model options`}
              accessibilityState={{ expanded: moreOpen }}
              className="min-h-[44px] shrink-0 justify-center"
              onPress={() => setMoreOpen((open) => !open)}
            >
              <View
                className={cn(
                  "min-h-[30px] flex-row items-center gap-1 rounded-full px-2.5",
                  moreOpen ? "bg-primary" : "active:bg-foreground/10",
                )}
              >
                <SymbolView
                  name="slider.horizontal.3"
                  size={16}
                  tintColorClassName={moreOpen ? "accent-primary-foreground" : "accent-icon"}
                />
                <SymbolView
                  name={moreOpen ? "chevron.up" : "chevron.down"}
                  size={11}
                  tintColorClassName={moreOpen ? "accent-primary-foreground" : "accent-icon-muted"}
                />
              </View>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {moreOpen && more.length > 0 ? (
        <ScrollView
          className="max-h-[220px] grow-0 px-3"
          keyboardShouldPersistTaps="always"
          nestedScrollEnabled
        >
          {more.map((option) => (
            <ModelOptionRow
              key={option.id}
              option={option}
              value={current(option)}
              onChange={(value) => props.onOption(option.id, value)}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

// Up to this many choices fit beside the label as segments; more open a list under the row.
const INLINE_SEGMENT_LIMIT = 3;

/** One extra model option inside the expanded footer, the same row shapes as the PC picker. */
function ModelOptionRow(props: {
  readonly option: ProviderOptionDescriptor;
  readonly value: string | boolean | null | undefined;
  readonly onChange: (value: string | boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const { option } = props;
  const row = "min-h-[44px] flex-row items-center gap-2 border-t border-border-subtle";
  if (option.type === "boolean") {
    return (
      <View className={row}>
        <AppText className="min-w-0 flex-1 text-sm text-foreground">{option.label}</AppText>
        <NativeSwitch
          accessibilityLabel={option.label}
          value={props.value === true}
          onValueChange={(value) => props.onChange(value)}
        />
      </View>
    );
  }
  const choices = selectableProviderOptionChoices(option);
  if (choices.length <= INLINE_SEGMENT_LIMIT) {
    return (
      <View className={row}>
        <AppText className="min-w-0 flex-1 text-sm text-foreground">{option.label}</AppText>
        <View accessibilityRole="radiogroup" className="flex-row rounded-lg bg-foreground/6 p-0.5">
          {choices.map((choice) => {
            const selected = choice.id === props.value;
            return (
              <Pressable
                key={choice.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                className={cn(
                  "min-h-[28px] justify-center rounded-md px-2.5",
                  selected && "bg-sheet",
                )}
                onPress={() => props.onChange(choice.id)}
              >
                <AppText
                  className={cn(
                    "text-xs",
                    selected ? "font-t3-medium text-foreground" : "text-foreground-muted",
                  )}
                >
                  {choice.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }
  const currentLabel = choices.find((choice) => choice.id === props.value)?.label;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className={cn(row, "active:opacity-75")}
        onPress={() => setOpen((value) => !value)}
      >
        <AppText className="min-w-0 flex-1 text-sm text-foreground">{option.label}</AppText>
        {currentLabel ? (
          <AppText className="max-w-[45%] text-sm text-foreground-muted" numberOfLines={1}>
            {currentLabel}
          </AppText>
        ) : null}
        <SymbolView
          name={open ? "chevron.up" : "chevron.down"}
          size={12}
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
      {open
        ? choices.map((choice) => (
            <Pressable
              key={choice.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: choice.id === props.value }}
              className="min-h-[40px] flex-row items-center gap-2 rounded-lg pl-3 pr-1 active:bg-foreground/6"
              onPress={() => {
                props.onChange(choice.id);
                setOpen(false);
              }}
            >
              <View className="min-w-0 flex-1">
                <AppText className="text-sm text-foreground">{choice.label}</AppText>
                {choice.description ? (
                  <AppText className="text-xs text-foreground-muted" numberOfLines={2}>
                    {choice.description}
                  </AppText>
                ) : null}
              </View>
              {choice.id === props.value ? (
                <SymbolView name="checkmark" size={14} tintColorClassName="accent-icon" />
              ) : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}
