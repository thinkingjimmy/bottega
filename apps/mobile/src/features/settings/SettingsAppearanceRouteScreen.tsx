// bottega: Gate legacy preview-heavy Appearance sections behind BOTTEGA_HIDDEN_FEATURES.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react-native";
import { Platform } from "react-native";
import { AndroidNavigationAppearanceSection } from "./appearance/sections/AndroidNavigationAppearanceSection";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SidebarOrganizationSection } from "../apps/workspace/SidebarOrganizationSection";
// bottega: Project grouping configures sidebar organization alongside Inbox first / Project folders.
import { ProjectGroupingSection } from "../apps/settings/ProjectGroupingSection";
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
        {/* bottega: Project grouping lives in Appearance beside sidebar organization. */}
        <ProjectGroupingSection />
        {Platform.OS === "android" ? <AndroidNavigationAppearanceSection /> : null}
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
      </ScrollView>
    </SettingsScreen>
  );
}
