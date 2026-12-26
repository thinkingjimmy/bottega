import { useGT } from "gt-react-native";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SettingsScreen } from "./components/SettingsScreen";
import { LanguageSettingsSection } from "./SettingsLanguageRouteScreen";
// bottega: Notifications live inside General after New threads.
import { NotificationsSettingsSection } from "./SettingsNotificationsRouteScreen";
import { NewThreadSettingsSection } from "./ThreadSettingsSections";

export function SettingsProjectGroupingRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();

  return (
    <SettingsScreen title={gt`General`}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <LanguageSettingsSection />
        {/* bottega: Working groups are selected under Appearance with the inbox layout. */}
        <NewThreadSettingsSection />
        {/* bottega: Show device and activity notification controls in General right after New threads. */}
        <NotificationsSettingsSection title={gt`Notifications`} />
      </ScrollView>
    </SettingsScreen>
  );
}
