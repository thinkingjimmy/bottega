/**
 * [INPUT]: The device's saved sidebar preference and the mobile preferences writer.
 * [OUTPUT]: The Inbox first and Project folders choices in Appearance.
 * [POS]: Selects the organization used by both mobile thread lists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { ListChoiceRow } from "../../../components/ui/ListChoiceRow";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";

export function SidebarOrganizationSection() {
  const gt = useGT();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const ready = AsyncResult.isSuccess(preferences);
  const folders = ready && preferences.value.boringSidebarEnabled === true;
  const title = gt`Choose how your sidebar organizes work`;
  return (
    <SettingsSection title={title}>
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        <ListChoiceRow
          label={gt`Inbox first`}
          selected={ready && !folders}
          disabled={!ready}
          onPress={() => void save({ boringSidebarEnabled: false })}
        />
        <ListChoiceRow
          label={gt`Project folders`}
          selected={folders}
          disabled={!ready}
          onPress={() => void save({ boringSidebarEnabled: true })}
          separated
        />
      </View>
    </SettingsSection>
  );
}
