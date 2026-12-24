/**
 * [INPUT]: The device's saved sidebar preference and the mobile preferences writer.
 * [OUTPUT]: The Inbox first and Project folders choices in Appearance.
 * [POS]: Selects the organization used by both mobile thread lists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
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
  const title = gt`Sidebar`;
  return (
    <SettingsSection title={title}>
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        <ListChoiceRow
          label={gt`Inbox first`}
          description={gt`Prioritize threads that need attention or are active.`}
          selected={ready && !folders}
          disabled={!ready}
          onPress={() => void save({ boringSidebarEnabled: false })}
        />
        <ListChoiceRow
          label={gt`Project folders`}
          description={gt`Group threads under collapsible repository folders.`}
          selected={folders}
          disabled={!ready}
          onPress={() => void save({ boringSidebarEnabled: true })}
          separated
        />
      </View>
    </SettingsSection>
  );
}
