/**
 * [INPUT]: Appearance preferences context, formatting locale, and safe-area insets.
 * [OUTPUT]: Unified mobile Typography & rendering sections with dedicated Interface font and Monospace font sub-pages.
 * [POS]: Replaces the preview-heavy Text, Terminal, and Code appearance sections on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { startTransition } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ListChoiceRow } from "../../../components/ui/ListChoiceRow";
import { ScreenScrollView as ScrollView } from "../../../components/ui/ScreenScrollView";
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
import type { MobileFontId, MobileMonoFontId } from "../../../lib/fontFamilies";
import { saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { FontSizeSliderRow } from "../../settings/appearance/components/FontSizeSliderRow";
import { SettingsRow } from "../../settings/components/SettingsRow";
import { SettingsScreen } from "../../settings/components/SettingsScreen";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { resolveSeparateSizesTogglePatch } from "./typographyAppearance.logic";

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

export function TypographyAppearanceSection() {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const navigation = useNavigation();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const {
    isReady,
    appearance,
    fontId,
    monoFontId,
    setCodeFontSize,
    setTerminalFontSize,
    setCodeWordBreak,
    mathRenderingEnabled,
    setMathRenderingEnabled,
  } = useAppearancePreferences();

  const currentInterfaceFont = INTERFACE_FONT_CHOICES.find((choice) => choice.id === fontId);
  const currentInterfaceFontLabel =
    currentInterfaceFont === undefined ? "" : m(currentInterfaceFont.label);
  const interfaceSummary = [currentInterfaceFontLabel, gt`${{ size: appearance.baseFontSize }} pt`]
    .filter(Boolean)
    .join(" · ");

  const currentMonoFont = MONO_FONT_CHOICES.find((choice) => choice.id === monoFontId);
  const currentMonoFontLabel = currentMonoFont === undefined ? "" : m(currentMonoFont.label);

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
        <SettingsRow
          icon={undefined}
          label={gt`Interface font`}
          value={isReady ? interfaceSummary : undefined}
          disabled={!isReady}
          onPress={() => navigation.navigate("SettingsInterfaceFont")}
        />
        <SettingsRow
          icon={undefined}
          label={gt({
            context: "settings row for the typeface of code, diffs, and the terminal",
          })`Monospace font`}
          value={isReady ? currentMonoFontLabel : undefined}
          disabled={!isReady}
          separated
          onPress={() => navigation.navigate("SettingsMonospaceFont")}
        />
      </SettingsSection>

      <SettingsSection title={gt`Advanced typography & rendering`}>
        <SettingsSwitchRow
          disabled={!isReady}
          label={gt`Word break in code & diffs`}
          subtitle={gt`Wrap long lines in code blocks, diffs, and file previews by default.`}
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
        <SettingsSwitchRow
          disabled={!isReady}
          label={gt`Separate code & terminal sizes`}
          subtitle={gt`Adjust font sizes independently for Code & Diffs and the terminal.`}
          separated
          value={separateSizes}
          onValueChange={handleToggleSeparateSizes}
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
    </View>
  );
}

export function SettingsInterfaceFontRouteScreen() {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const { isReady, appearance, setBaseFontSize, fontId, setFontId } = useAppearancePreferences();
  const title = gt`Interface font`;

  return (
    <SettingsScreen title={title}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <SettingsSection>
          <View accessibilityRole="radiogroup" accessibilityLabel={title}>
            {INTERFACE_FONT_CHOICES.map((choice, index) => (
              <ListChoiceRow
                key={choice.id}
                label={m(choice.label)}
                description={choice.detail === undefined ? undefined : m(choice.detail)}
                selected={isReady && fontId === choice.id}
                separated={index > 0}
                disabled={!isReady}
                onPress={() => setFontId(choice.id)}
              />
            ))}
          </View>
        </SettingsSection>

        <SettingsSection>
          <FontSizeSliderRow
            disabled={!isReady}
            label={gt`Font size`}
            max={MAX_BASE_FONT_SIZE}
            min={MIN_BASE_FONT_SIZE}
            onChange={setBaseFontSize}
            step={BASE_FONT_SIZE_STEP}
            value={appearance.baseFontSize}
            valueLabel={gt`${{ size: appearance.baseFontSize }} pt`}
          />
        </SettingsSection>
      </ScrollView>
    </SettingsScreen>
  );
}

export function SettingsMonospaceFontRouteScreen() {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const { isReady, monoFontId, setMonoFontId } = useAppearancePreferences();
  const title = gt({
    context: "settings row for the typeface of code, diffs, and the terminal",
  })`Monospace font`;

  return (
    <SettingsScreen title={title}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <SettingsSection>
          <View accessibilityRole="radiogroup" accessibilityLabel={title}>
            {MONO_FONT_CHOICES.map((choice, index) => (
              <ListChoiceRow
                key={choice.id}
                label={m(choice.label)}
                description={choice.detail === undefined ? undefined : m(choice.detail)}
                selected={isReady && monoFontId === choice.id}
                separated={index > 0}
                disabled={!isReady}
                onPress={() => setMonoFontId(choice.id)}
              />
            ))}
          </View>
        </SettingsSection>
      </ScrollView>
    </SettingsScreen>
  );
}
