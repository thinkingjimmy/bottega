// bottega: Gate legacy preview-heavy Appearance sections behind BOTTEGA_HIDDEN_FEATURES.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAtomValue } from "@effect/atom-react";
import { saveMobilePreferences, usageLimitsShowUsedAtom } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "./components/SettingsSection";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import { useGT } from "gt-react-native";
import { Platform } from "react-native";
import { AndroidNavigationAppearanceSection } from "./appearance/sections/AndroidNavigationAppearanceSection";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SidebarOrganizationSection } from "../apps/workspace/SidebarOrganizationSection";
// bottega: Inline thread swipe-action preferences inside Appearance without re-exposing Thread rows.
import { ThreadSwipeActionsSection } from "../apps/settings/ThreadSwipeActionsSection";
// bottega: Unified mobile-native Typography section replaces preview-heavy Text, Terminal, and Code sections.
import { TypographyAppearanceSection } from "../apps/settings/TypographyAppearanceSection";
import { SettingsScreen } from "./components/SettingsScreen";
import { CodeAppearanceSection } from "./appearance/sections/CodeAppearanceSection";
import { TerminalAppearanceSection } from "./appearance/sections/TerminalAppearanceSection";
import { TextAppearanceSection } from "./appearance/sections/TextAppearanceSection";
import { ThemeAppearanceSection } from "./appearance/sections/ThemeAppearanceSection";
import { ToolCallsAppearanceSection } from "./appearance/sections/ToolCallsAppearanceSection";

export function SettingsAppearanceRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const showUsed = useAtomValue(usageLimitsShowUsedAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);

  return (
    <SettingsScreen title={gt`Appearance`}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
        }}
      >
        <ThemeAppearanceSection />
        {/* bottega: Both thread lists use this device's sidebar choice. */}
        <SidebarOrganizationSection />
        {/* bottega: Customize thread list swipe actions inline in Appearance. */}
        <ThreadSwipeActionsSection />
        {/* bottega: Hide Android navigation style selector behind BOTTEGA_HIDDEN_FEATURES. */}
        {Platform.OS === "android" && !isHidden("mobile-android-navigation-style") ? (
          <AndroidNavigationAppearanceSection />
        ) : null}
        {/* bottega: Unified Typography section with dedicated Interface font and Monospace font sub-pages. */}
        {isHidden("mobile-appearance-previews") ? (
          <TypographyAppearanceSection />
        ) : (
          <>
            <TextAppearanceSection />
            <TerminalAppearanceSection />
            <CodeAppearanceSection />
          </>
        )}
        <ToolCallsAppearanceSection />
        {/* bottega: Mobile keeps its own thread rows (no Thread rows settings screen). */}
        <SettingsSection>
          <SettingsSwitchRow
            label={gt`Show usage consumed`}
            subtitle={gt`Fill usage limit bars from 0% to 100% used instead of draining the remaining allowance.`}
            disabled={showUsed === null}
            value={showUsed === true}
            onValueChange={(value) => void savePreferences({ usageLimitsShowUsed: value })}
          />
        </SettingsSection>
      </ScrollView>
    </SettingsScreen>
  );
}
