/**
 * [INPUT]: Appearance preferences context, formatting locale, and Option C concentric shape tokens.
 * [OUTPUT]: Unified mobile-native Typography & rendering sections (inline font pickers + native sliders).
 * [POS]: Replaces the preview-heavy Text, Terminal, and Code appearance sections on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { startTransition, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import {
  BASE_FONT_SIZE_STEP,
  CODE_FONT_SIZE_STEP,
  MAX_BASE_FONT_SIZE,
  MAX_CODE_FONT_SIZE,
  MAX_TERMINAL_FONT_SIZE,
  MIN_BASE_FONT_SIZE,
  MIN_CODE_FONT_SIZE,
  MIN_TERMINAL_FONT_SIZE,
  TERMINAL_FONT_SIZE_STEP,
} from "../../../lib/appearancePreferences";
import { cn } from "../../../lib/cn";
import type { MobileFontId, MobileMonoFontId } from "../../../lib/fontFamilies";
import { saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { FontSizeSliderRow } from "../../settings/appearance/components/FontSizeSliderRow";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { SETTINGS_NESTED_RADIUS } from "./iosSettingsStyle";
import { ListRowSeparator } from "./ListRowSeparator";
import { resolveSeparateSizesTogglePatch } from "./typographyAppearance.logic";

type TypographyFontMenuKey = "interface" | "monospace";

interface FontChoice<Id extends string> {
  readonly id: Id;
  readonly label: string | Msg;
  readonly detail?: string | Msg;
}

const INTERFACE_FONT_CHOICES: ReadonlyArray<FontChoice<MobileFontId>> = [
  {
    id: "system",
    label: msg({ context: "font choice: the device's own system font" })`System`,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- typeface names are not translated
    detail: Platform.OS === "ios" ? "SF Pro" : "Roboto",
  },
  { id: "dm-sans", label: msg({ context: "font choice: the DM Sans typeface name" })`DM Sans` },
];

const MONO_FONT_CHOICES: ReadonlyArray<FontChoice<MobileMonoFontId>> = [
  {
    id: "system",
    label: msg({ context: "font choice: the device's own system font" })`System`,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- typeface names are not translated
    detail: Platform.OS === "ios" ? "SF Mono" : "Roboto Mono",
  },
  {
    id: "meslo",
    label: msg({ context: "font choice: the MesloLGS NF typeface name" })`MesloLGS NF`,
    detail: msg({
      context: "font choice detail: the font has terminal prompt icons",
    })`Includes Nerd Font symbols`,
  },
];

function InlineFontPickerRow<Id extends string>(props: {
  readonly label: string;
  readonly choices: ReadonlyArray<FontChoice<Id>>;
  readonly selected: Id;
  readonly expanded: boolean;
  readonly disabled: boolean;
  readonly separated?: boolean;
  readonly onToggle: () => void;
  readonly onSelect: (id: Id) => void;
}) {
  const m = useMessages();
  const current = props.choices.find((choice) => choice.id === props.selected);
  const currentLabel = current === undefined ? "" : m(current.label);

  return (
    <View>
      {props.separated ? <ListRowSeparator inset="content" /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[props.label, currentLabel].filter(Boolean).join(", ")}
        accessibilityState={{ expanded: props.expanded, disabled: props.disabled }}
        disabled={props.disabled}
        onPress={props.onToggle}
        className={cn(
          "min-h-14 flex-row items-center justify-between gap-3 px-4 py-3 active:bg-thread-hover",
          props.disabled && "opacity-45",
        )}
      >
        <Text textRole="body" className="min-w-0 flex-1 text-foreground">
          {props.label}
        </Text>
        <View className="shrink-0 flex-row items-center gap-1.5">
          <Text textRole="footnote" className="text-foreground-muted">
            {currentLabel}
          </Text>
          <SymbolView
            name={props.expanded ? "chevron.up" : "chevron.down"}
            size={14}
            tintColorClassName="accent-chevron"
            type="monochrome"
            weight="semibold"
          />
        </View>
      </Pressable>
      {props.expanded ? (
        <View className="px-3 pb-3 pt-1">
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={props.label}
            style={{ borderRadius: SETTINGS_NESTED_RADIUS }}
            className="overflow-hidden border border-border-subtle border-continuous bg-screen"
          >
            {props.choices.map((choice, index) => {
              const isSelected = choice.id === props.selected;
              const choiceLabel = m(choice.label);
              const choiceDetail = choice.detail === undefined ? undefined : m(choice.detail);
              return (
                <View key={choice.id}>
                  {index > 0 ? <ListRowSeparator inset="content" /> : null}
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityLabel={choiceLabel}
                    accessibilityHint={choiceDetail}
                    accessibilityState={{ checked: isSelected, disabled: props.disabled }}
                    disabled={props.disabled}
                    onPress={() => props.onSelect(choice.id)}
                    className="min-h-12 flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:bg-thread-hover"
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text textRole="footnote" className="font-t3-medium text-foreground">
                        {choiceLabel}
                      </Text>
                      {choiceDetail ? (
                        <Text textRole="caption" className="text-foreground-muted">
                          {choiceDetail}
                        </Text>
                      ) : null}
                    </View>
                    {isSelected ? (
                      <SymbolView
                        name="checkmark"
                        size={16}
                        tintColorClassName="accent-primary-text"
                        type="monochrome"
                        weight="semibold"
                      />
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function TypographyAppearanceSection() {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [openMenu, setOpenMenu] = useState<TypographyFontMenuKey | null>(null);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const {
    isReady,
    appearance,
    setBaseFontSize,
    fontId,
    setFontId,
    monoFontId,
    setMonoFontId,
    setCodeFontSize,
    setTerminalFontSize,
    setCodeWordBreak,
    mathRenderingEnabled,
    setMathRenderingEnabled,
  } = useAppearancePreferences();

  const separateSizes = appearance.isCodeFontSizeCustom || appearance.isTerminalFontSizeCustom;
  const terminalSizeFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const handleToggleSeparateSizes = (enabled: boolean) => {
    const patch = resolveSeparateSizesTogglePatch(enabled, appearance);
    startTransition(() => {
      void savePreferences(patch);
    });
  };

  return (
    <View className="gap-6">
      <SettingsSection
        title={gt`Typography`}
        footer={gt`Interface font applies to messages and menus; monospace font is shared across code blocks, diffs, file previews, and the terminal.`}
      >
        <InlineFontPickerRow
          label={gt`Interface font`}
          choices={INTERFACE_FONT_CHOICES}
          selected={fontId}
          expanded={openMenu === "interface"}
          disabled={!isReady}
          onToggle={() => setOpenMenu((current) => (current === "interface" ? null : "interface"))}
          onSelect={(next) => {
            setFontId(next);
            setOpenMenu(null);
          }}
        />
        <ListRowSeparator inset="content" />
        <FontSizeSliderRow
          disabled={!isReady}
          label={gt`Interface size`}
          max={MAX_BASE_FONT_SIZE}
          min={MIN_BASE_FONT_SIZE}
          onChange={setBaseFontSize}
          step={BASE_FONT_SIZE_STEP}
          value={appearance.baseFontSize}
          valueLabel={gt`${{ size: appearance.baseFontSize }} pt`}
        />
        <InlineFontPickerRow
          label={gt({
            context: "settings row for the typeface of code, diffs, and the terminal",
          })`Monospace font`}
          choices={MONO_FONT_CHOICES}
          selected={monoFontId}
          expanded={openMenu === "monospace"}
          disabled={!isReady}
          separated
          onToggle={() => setOpenMenu((current) => (current === "monospace" ? null : "monospace"))}
          onSelect={(next) => {
            setMonoFontId(next);
            setOpenMenu(null);
          }}
        />
      </SettingsSection>

      {separateSizes ? (
        <>
          <SettingsSection title={gt`Code & Diffs`}>
            <FontSizeSliderRow
              disabled={!isReady}
              label={gt`Font size`}
              max={MAX_CODE_FONT_SIZE}
              min={MIN_CODE_FONT_SIZE}
              onChange={setCodeFontSize}
              step={CODE_FONT_SIZE_STEP}
              value={appearance.codeFontSize}
              valueLabel={gt`${{ size: appearance.codeFontSize }} pt`}
            />
          </SettingsSection>

          <SettingsSection title={gt({ context: "settings section for the terminal" })`Terminal`}>
            <FontSizeSliderRow
              disabled={!isReady}
              label={gt`Font size`}
              max={MAX_TERMINAL_FONT_SIZE}
              min={MIN_TERMINAL_FONT_SIZE}
              onChange={setTerminalFontSize}
              step={TERMINAL_FONT_SIZE_STEP}
              value={appearance.terminalFontSize}
              valueLabel={gt`${{ size: terminalSizeFormat.format(appearance.terminalFontSize) }} pt`}
            />
          </SettingsSection>
        </>
      ) : null}

      <SettingsSection title={gt`Advanced typography & rendering`}>
        <SettingsSwitchRow
          disabled={!isReady}
          label={gt`Separate code & terminal sizes`}
          subtitle={gt`Adjust font sizes independently for Code & Diffs and the terminal.`}
          value={separateSizes}
          onValueChange={handleToggleSeparateSizes}
        />
        <SettingsSwitchRow
          disabled={!isReady}
          label={gt`Word break in code & diffs`}
          subtitle={gt`Wrap long lines in code blocks, diffs, and file previews by default.`}
          separated
          value={appearance.codeWordBreak}
          onValueChange={setCodeWordBreak}
        />
        <SettingsSwitchRow
          disabled={!isReady}
          label={gt`Render math`}
          subtitle={gt`Format LaTeX math expressions in messages and Markdown.`}
          separated
          value={mathRenderingEnabled}
          onValueChange={setMathRenderingEnabled}
        />
      </SettingsSection>
    </View>
  );
}
