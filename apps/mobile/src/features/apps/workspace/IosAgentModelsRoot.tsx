/**
 * [INPUT]: Provider groups, favorite keys, active model options, and runtime choices.
 * [OUTPUT]: The iOS Agent sheet Models tab with quick-switch favorites/defaults and inline model settings.
 * [POS]: Root Models body rendered inside IosAgentSheet before pushing All models.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { getPromptControlledTraits } from "@t3tools/client-runtime/model-traits";
import type {
  ModelSelection,
  ProviderOptionDescriptor,
  RuntimeMode,
  ServerProvider,
} from "@t3tools/contracts";
import {
  getProviderOptionCurrentLabel,
  getProviderOptionCurrentValue,
} from "@t3tools/shared/model";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProviderIcon, ProviderInstanceIcon } from "../../../components/ProviderIcon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { READABLE_WIDTH_STYLE } from "../../../components/ui/listMetrics";
import { Menu } from "../../../components/ui/Menu";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import { ChatGptSharingStatus } from "../../threads/ChatGptSharingStatus";
import { selectableChoices, type RuntimeModeChoice } from "../../threads/thread-settings-options";
import {
  canUseInlineSegmentedOption,
  selectIosAgentQuickModels,
} from "./iosAgentQuickModels.logic";
import { IosAgentSettingRow } from "./IosAgentSettingRow";
import { useIosAgentSheetSurface, type IosAgentSheetSurface } from "./iosAgentSheetTheme";

export interface IosAgentModelsRootProps {
  readonly providerGroups: ReadonlyArray<ProviderGroup>;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly isDisplayed: (option: ModelOption) => boolean;
  readonly onSelectModel: (option: ModelOption) => void;
  readonly onOpenAllModels: () => void;
  readonly displayedDescriptors: ReadonlyArray<ProviderOptionDescriptor>;
  readonly displayedModelSelection: ModelSelection | null;
  readonly reportedModelSelection: ModelSelection | null;
  readonly promptTraits: ReturnType<typeof getPromptControlledTraits>;
  readonly onApplyOptionChange: (id: string, value: string | boolean) => void;
  readonly runtimeLabel: string;
  readonly runtimeMode: RuntimeMode;
  readonly runtimeModeChoices: ReadonlyArray<RuntimeModeChoice>;
  readonly onUpdateRuntimeMode: (mode: RuntimeMode) => void;
  readonly selectedProvider: ServerProvider | null;
}

function QuickModelRow(props: {
  readonly option: ModelOption;
  readonly selected: boolean;
  readonly surface: IosAgentSheetSurface;
  readonly isLast?: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const badge = props.option.providerBadge;
  const providerSubtitle = badge?.showBadge ? badge.displayName : props.option.providerLabel;
  const subtitle = [providerSubtitle, props.option.subtitle].filter(Boolean).join(" · ");

  return (
    <View style={{ backgroundColor: props.selected ? props.surface.selectedBg : undefined }}>
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={[props.option.label, subtitle].filter(Boolean).join(", ")}
        accessibilityState={{
          checked: props.selected,
          disabled: props.option.isUnavailable === true || props.option.isHidden === true,
        }}
        disabled={props.option.isUnavailable || props.option.isHidden}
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
          {badge?.showBadge ? (
            <ProviderInstanceIcon
              iconUrl={props.option.providerIconUrl}
              provider={props.option.providerDriver}
              displayName={badge.displayName}
              accentColor={badge.accentColor}
              showBadge
              size={17}
            />
          ) : (
            <ProviderIcon
              iconUrl={props.option.providerIconUrl}
              provider={props.option.providerDriver}
              size={17}
            />
          )}
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row items-center gap-1.5">
            <Text
              numberOfLines={1}
              className={
                props.selected
                  ? "min-w-0 shrink text-base font-t3-semibold text-foreground"
                  : "min-w-0 shrink text-base font-t3-medium text-foreground"
              }
            >
              {props.option.label}
            </Text>
            {props.option.isLegacy ? (
              <View className="rounded-md bg-subtle px-1.5 py-0.5">
                <Text className="text-3xs font-t3-bold text-foreground-muted">
                  {gt({ context: "badge on an older model" })`Legacy`}
                </Text>
              </View>
            ) : null}
          </View>
          {subtitle ? (
            <Text numberOfLines={1} className="text-xs text-foreground-muted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View className="w-6 shrink-0 items-end justify-center">
          {props.selected ? (
            <SymbolView
              name="checkmark"
              size={16}
              weight="semibold"
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          ) : null}
        </View>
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

function PullDownSettingRow(props: {
  readonly label: string;
  readonly value: string | undefined;
  readonly actions: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly subtitle?: string | undefined;
    readonly selected: boolean;
    readonly disabled?: boolean | undefined;
  }>;
  readonly onSelect: (id: string) => void;
  readonly surface: IosAgentSheetSurface;
  readonly isLast?: boolean;
}) {
  return (
    <View style={{ backgroundColor: props.surface.cardBg }}>
      <Menu
        shouldOpenOnLongPress={false}
        title={props.label}
        actions={props.actions.map((action) => ({
          id: action.id,
          title: action.title,
          ...(action.subtitle ? { subtitle: action.subtitle } : {}),
          state: action.selected ? ("on" as const) : ("off" as const),
          ...(action.disabled ? { attributes: { disabled: true } } : {}),
        }))}
        onPressAction={({ nativeEvent }) => props.onSelect(nativeEvent.event)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[props.label, props.value].filter(Boolean).join(", ")}
          className="min-h-[50px] flex-row items-center justify-between gap-3 px-4 py-2.5 active:opacity-65"
        >
          <Text textRole="body" className="text-foreground">
            {props.label}
          </Text>
          <View className="min-w-0 shrink flex-row items-center gap-1.5">
            {props.value ? (
              <Text textRole="body" numberOfLines={1} className="shrink text-foreground-muted">
                {props.value}
              </Text>
            ) : null}
            <SymbolView
              name={{ ios: "chevron.up.chevron.down", android: "keyboard_arrow_down" }}
              size={13}
              weight="semibold"
              tintColorClassName="accent-chevron"
              type="monochrome"
            />
          </View>
        </Pressable>
      </Menu>
      {props.isLast ? null : (
        <View
          className="ml-4"
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: props.surface.separatorColor,
          }}
        />
      )}
    </View>
  );
}

function InlineSegmentedSettingRow(props: {
  readonly label: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly selected: string;
  readonly onSelect: (value: string) => void;
  readonly surface: IosAgentSheetSurface;
  readonly isLast?: boolean;
}) {
  const totalChars = props.options.reduce((sum, item) => sum + item.label.trim().length, 0);
  const inlineBeside = props.label.trim().length <= 8 && totalChars <= 10;

  return (
    <View style={{ backgroundColor: props.surface.cardBg }}>
      {inlineBeside ? (
        <View className="min-h-[52px] flex-row items-center justify-between gap-3 px-4 py-2">
          <Text textRole="body" className="shrink-0 text-foreground">
            {props.label}
          </Text>
          <View className="min-w-[172px] max-w-[232px] flex-1">
            <SegmentedControl<string>
              variant="card"
              size="compact"
              selected={props.selected}
              onSelect={props.onSelect}
              options={props.options}
            />
          </View>
        </View>
      ) : (
        <View className="gap-2 px-4 py-3">
          <Text textRole="body" className="text-foreground">
            {props.label}
          </Text>
          <SegmentedControl<string>
            variant="card"
            size="compact"
            selected={props.selected}
            onSelect={props.onSelect}
            options={props.options}
          />
        </View>
      )}
      {props.isLast ? null : (
        <View
          className="ml-4"
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: props.surface.separatorColor,
          }}
        />
      )}
    </View>
  );
}

export function IosAgentModelsRoot(props: IosAgentModelsRootProps) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const surface = useIosAgentSheetSurface();
  const quick = selectIosAgentQuickModels({
    providerGroups: props.providerGroups,
    favoriteKeys: props.favoriteKeys,
    isDisplayed: props.isDisplayed,
  });
  const selectedRuntimeChoice = props.runtimeModeChoices.find(
    (choice) => choice.mode === props.runtimeMode,
  );
  const selectedRuntimeLabel =
    selectedRuntimeChoice === undefined ? undefined : m(selectedRuntimeChoice.label);

  return (
    <ScrollView
      testID="agent-sheet-models-root"
      alwaysBounceVertical
      automaticallyAdjustsScrollIndicatorInsets
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      className="flex-1"
      style={[READABLE_WIDTH_STYLE, { backgroundColor: surface.sheetBg }]}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: insets.bottom + 24,
        gap: 20,
      }}
    >
      {quick.currentUnfavorited ? (
        <View className="gap-2">
          <Text
            accessibilityRole="header"
            className="px-3 text-xs font-t3-semibold text-foreground-muted"
          >
            {gt({
              context: "section heading for the active model when it is not favorited",
            })`Current model`}
          </Text>
          <View
            className="overflow-hidden rounded-[22px]"
            style={{
              backgroundColor: surface.cardBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: surface.borderColor,
            }}
          >
            <QuickModelRow
              option={quick.currentUnfavorited}
              selected
              surface={surface}
              isLast
              onPress={() => props.onSelectModel(quick.currentUnfavorited!)}
            />
          </View>
        </View>
      ) : null}

      <View className="gap-2">
        <Text
          accessibilityRole="header"
          className="px-3 text-xs font-t3-semibold text-foreground-muted"
        >
          {quick.hasFavorites
            ? gt({ context: "section heading for favorite models" })`Favorites`
            : gt`Models`}
        </Text>
        <View
          className="overflow-hidden rounded-[22px]"
          style={{
            backgroundColor: surface.cardBg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: surface.borderColor,
          }}
        >
          {quick.models.length === 0 ? (
            <View
              className="min-h-[54px] items-center justify-center px-4 py-3"
              style={{
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: surface.separatorColor,
              }}
            >
              <Text className="text-sm text-foreground-muted">{gt`No available models`}</Text>
            </View>
          ) : (
            quick.models.map((option) => (
              <QuickModelRow
                key={option.key}
                option={option}
                selected={props.isDisplayed(option)}
                surface={surface}
                onPress={() => props.onSelectModel(option)}
              />
            ))
          )}
          <Pressable
            testID="agent-sheet-all-models-button"
            accessibilityRole="button"
            accessibilityLabel={gt`All models`}
            onPress={props.onOpenAllModels}
            className="min-h-[50px] flex-row items-center justify-between gap-3 px-4 py-2.5 active:opacity-65"
          >
            <Text className="text-base font-t3-medium text-foreground">{gt`All models`}</Text>
            <View className="flex-row items-center gap-1.5">
              {quick.totalCount > 0 ? (
                <Text className="text-sm tabular-nums text-foreground-muted">
                  {quick.totalCount}
                </Text>
              ) : null}
              <SymbolView
                name="chevron.right"
                size={13}
                weight="semibold"
                tintColorClassName="accent-chevron"
                type="monochrome"
              />
            </View>
          </Pressable>
        </View>
      </View>

      <View className="gap-2">
        <ChatGptSharingStatus provider={props.selectedProvider} />
        <Text
          accessibilityRole="header"
          className="px-3 text-xs font-t3-semibold text-foreground-muted"
        >
          {gt`Model settings`}
        </Text>
        <View
          className="overflow-hidden rounded-[22px]"
          style={{
            backgroundColor: surface.cardBg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: surface.borderColor,
          }}
        >
          {props.displayedDescriptors.map((descriptor) => {
            if (descriptor.type === "select") {
              const choices = selectableChoices(descriptor);
              const isPrimarySelect =
                descriptor.id === props.promptTraits.primarySelectDescriptor?.id;
              const ultrathinkControlled =
                props.promptTraits.ultrathinkPromptControlled && isPrimarySelect;
              const ultrathinkLocked = props.promptTraits.ultrathinkInBodyText && isPrimarySelect;
              const currentValue = ultrathinkControlled
                ? "ultrathink"
                : getProviderOptionCurrentValue(
                    descriptor,
                    props.displayedModelSelection,
                    props.reportedModelSelection,
                  );
              const currentLabel = ultrathinkControlled
                ? "Ultrathink"
                : getProviderOptionCurrentLabel(
                    descriptor,
                    props.displayedModelSelection,
                    props.reportedModelSelection,
                  );
              const selectChoice = (choiceId: string) => {
                void Haptics.selectionAsync();
                if (ultrathinkLocked) {
                  Dialog.alert(
                    gt`Reasoning controlled by prompt`,
                    gt`Your prompt contains "ultrathink" in the text. Remove it to change this option.`,
                  );
                  return;
                }
                props.onApplyOptionChange(descriptor.id, choiceId);
              };

              if (
                typeof currentValue === "string" &&
                canUseInlineSegmentedOption(choices, ultrathinkControlled) &&
                choices.some((choice) => choice.id === currentValue)
              ) {
                return (
                  <InlineSegmentedSettingRow
                    key={descriptor.id}
                    label={descriptor.label}
                    options={choices.map((choice) => ({ value: choice.id, label: choice.label }))}
                    selected={currentValue}
                    onSelect={selectChoice}
                    surface={surface}
                  />
                );
              }

              return (
                <PullDownSettingRow
                  key={descriptor.id}
                  label={descriptor.label}
                  value={currentLabel}
                  actions={choices.map((choice) => ({
                    id: choice.id,
                    title: choice.label,
                    subtitle: choice.description,
                    selected: choice.id === currentValue,
                  }))}
                  onSelect={selectChoice}
                  surface={surface}
                />
              );
            }

            return (
              <IosAgentSettingRow
                key={descriptor.id}
                label={descriptor.label}
                value={descriptor.currentValue ?? false}
                onValueChange={(value) => {
                  void Haptics.selectionAsync();
                  props.onApplyOptionChange(descriptor.id, value);
                }}
                surfaceBg={surface.cardBg}
                separatorColor={surface.separatorColor}
              />
            );
          })}

          <PullDownSettingRow
            isLast
            label={props.runtimeLabel}
            value={selectedRuntimeLabel}
            actions={props.runtimeModeChoices.map((choice) => ({
              id: choice.mode,
              title: m(choice.label),
              subtitle: choice.disabledReason ?? m(choice.description),
              selected: choice.mode === props.runtimeMode,
              disabled: choice.disabledReason !== undefined,
            }))}
            onSelect={(modeId) => {
              const choice = props.runtimeModeChoices.find((entry) => entry.mode === modeId);
              if (!choice || choice.disabledReason !== undefined) return;
              void Haptics.selectionAsync();
              props.onUpdateRuntimeMode(choice.mode);
            }}
            surface={surface}
          />
        </View>
      </View>
    </ScrollView>
  );
}
