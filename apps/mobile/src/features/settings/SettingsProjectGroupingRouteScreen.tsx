import { useGT } from "gt-react-native";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SettingsScreen } from "./components/SettingsScreen";
import { mobilePreferencesAtom } from "../../state/preferences";
import { LanguageSettingsSection } from "./SettingsLanguageRouteScreen";
// bottega: Notifications live inside General after New threads; Project grouping moved to Appearance.
import { NotificationsSettingsSection } from "./SettingsNotificationsRouteScreen";
import { NewThreadSettingsSection, WorkingSectionSettings } from "./ThreadSettingsSections";

export function SettingsProjectGroupingRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);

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
        {/* bottega: Only the inbox has a separate Working section. */}
        {AsyncResult.isSuccess(preferencesResult) &&
        !preferencesResult.value.boringSidebarEnabled ? (
          <WorkingSectionSettings />
        ) : null}
        <NewThreadSettingsSection />
        {/* bottega: Show device and activity notification controls in General right after New threads. */}
        <NotificationsSettingsSection title={gt`Notifications`} />
      </ScrollView>
    </SettingsScreen>
  );
}
