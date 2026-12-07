import { useGT } from "gt-react-native";
import {
  CODE_FONT_SIZE_STEP,
  MAX_CODE_FONT_SIZE,
  MIN_CODE_FONT_SIZE,
} from "../../../../lib/appearancePreferences";
import { SettingsSection } from "../../components/SettingsSection";
import { SettingsSwitchRow } from "../../components/SettingsSwitchRow";
// bottega: Draw iOS-style inset hairlines between Code & Diffs rows.
import { ListRowSeparator } from "../../../apps/settings/ListRowSeparator";
import { useAppearancePreferences } from "../AppearancePreferencesProvider";
import {
  AppearancePreviewSeparator,
  CodeAppearancePreview,
} from "../components/AppearancePreviews";
import { FontSizeSliderRow } from "../components/FontSizeSliderRow";

export function CodeAppearanceSection() {
  const gt = useGT();
  const { isReady, appearance, setCodeFontSize, setCodeWordBreak } = useAppearancePreferences();
  const custom = appearance.isCodeFontSizeCustom;

  const handleToggleCustom = (enabled: boolean) => {
    setCodeFontSize(enabled ? appearance.codeFontSize : null);
  };

  return (
    <SettingsSection title={gt`Code & Diffs`}>
      <CodeAppearancePreview
        fontSize={appearance.codeFontSize}
        wordBreak={appearance.codeWordBreak}
      />
      <AppearancePreviewSeparator />
      <SettingsSwitchRow
        disabled={!isReady}
        icon="chevron.left.forwardslash.chevron.right"
        label={gt`Custom font size`}
        onValueChange={handleToggleCustom}
        value={custom}
      />
      {custom ? (
        <>
          <ListRowSeparator inset="icon" />
          <FontSizeSliderRow
            disabled={!isReady}
            icon="textformat.size"
            label={gt`Font size`}
            max={MAX_CODE_FONT_SIZE}
            min={MIN_CODE_FONT_SIZE}
            onChange={setCodeFontSize}
            step={CODE_FONT_SIZE_STEP}
            value={appearance.codeFontSize}
            valueLabel={gt`${{ size: appearance.codeFontSize }} pt`}
          />
        </>
      ) : null}
      <SettingsSwitchRow
        disabled={!isReady}
        icon="text.word.spacing"
        label={gt`Word break`}
        separated
        onValueChange={setCodeWordBreak}
        value={appearance.codeWordBreak}
      />
    </SettingsSection>
  );
}
