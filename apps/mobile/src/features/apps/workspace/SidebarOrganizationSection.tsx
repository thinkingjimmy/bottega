/**
 * [INPUT]: The active device's sidebar selection and native settings navigation.
 * [OUTPUT]: Appearance entry with the current organization and template.
 * [POS]: Opens sidebar customization from Appearance on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { ORGANIZATIONS, TEMPLATE_LABELS } from "@t3tools/client-runtime/bottega/sidebar-templates";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages } from "gt-react-native";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { SettingsRow } from "../../settings/components/SettingsRow";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { mobileSidebarSelection } from "../settings/sidebarPreferences";

export function SidebarOrganizationSection() {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const result = useAtomValue(mobilePreferencesAtom);
  const current = AsyncResult.isSuccess(result) ? mobileSidebarSelection(result.value) : null;
  const summary = current
    ? [
        m(ORGANIZATIONS.find((option) => option.id === current.organization)!.label),
        m(TEMPLATE_LABELS[current.preset]),
      ].join(" · ")
    : undefined;
  return (
    <SettingsSection>
      <SettingsRow
        icon={undefined}
        label={gt`Customize sidebar`}
        value={summary}
        disabled={!current}
        onPress={() => navigation.navigate("SettingsSidebar")}
      />
    </SettingsSection>
  );
}
