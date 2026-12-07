/**
 * [INPUT]: Saved mobile preferences and the shared project grouping resolver.
 * [OUTPUT]: The Project grouping toggle switch section rendered in Appearance settings.
 * [POS]: Matches PC Appearance's Project grouping switch on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { SidebarProjectGroupingMode } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useState } from "react";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import {
  mobileProjectGroupingModePatch,
  resolveMobileProjectGroupingSettings,
} from "../../../state/project-grouping";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import {
  isMobileProjectGroupingEnabled,
  mobileProjectGroupingModeFromToggle,
} from "./projectGroupingToggle.logic";

export function ProjectGroupingSection() {
  const gt = useGT();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const preferencesReady = AsyncResult.isSuccess(preferencesResult) && !preferencesResult.waiting;
  const selectedMode = AsyncResult.isSuccess(preferencesResult)
    ? resolveMobileProjectGroupingSettings(preferencesResult.value).sidebarProjectGroupingMode
    : "repository";
  const [lastEnabledMode, setLastEnabledMode] = useState<SidebarProjectGroupingMode>("repository");
  const enabled = isMobileProjectGroupingEnabled(selectedMode);
  const rememberedMode = enabled ? selectedMode : lastEnabledMode;

  return (
    <SettingsSection>
      <SettingsSwitchRow
        icon="folder"
        label={gt`Project grouping`}
        subtitle={gt`Combine matching repositories across environments.`}
        value={enabled}
        disabled={!preferencesReady}
        onValueChange={(nextEnabled) => {
          if (!nextEnabled && enabled) {
            setLastEnabledMode(selectedMode);
          }
          const nextMode = mobileProjectGroupingModeFromToggle(nextEnabled, rememberedMode);
          void savePreferences(mobileProjectGroupingModePatch(nextMode));
        }}
      />
    </SettingsSection>
  );
}
