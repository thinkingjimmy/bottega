/**
 * [INPUT]: Client settings, connected environments with pending scoped writes, and settings search metadata.
 * [OUTPUT]: MultiColumnGroupLabRow (Cross-project groups placement dropdown) for Settings -> Labs.
 * [POS]: Secondary Labs setting shown when Multi-column layout and at least one environment's Thread groups are both enabled.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  MultiColumnCrossProjectGroupPlacement,
  resolveDesktopWorkspaceLayout,
  type MultiColumnCrossProjectGroupPlacement as PlacementMode,
} from "@t3tools/contracts/settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { msg, useGT, useMessages } from "gt-react";

import {
  applyPendingScopedWrites,
  isConnectedWithConfig,
  pendingScopedWritesAtom,
} from "~/components/settings/scopedSettings";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useEnvironments } from "~/state/environments";

const PLACEMENT_MODES = MultiColumnCrossProjectGroupPlacement.literals;

const PLACEMENT_LABELS: Record<PlacementMode, string> = {
  "primary-project": msg("Primary project folder"),
  "top-section": msg("Top Groups section"),
};

const PLACEMENT_DESCRIPTIONS: Record<PlacementMode, string> = {
  "primary-project": msg(
    "In Project folders sidebar, place cross-project thread groups inside their primary project folder.",
  ),
  "top-section": msg(
    "In Project folders sidebar, show cross-project thread groups in a Groups section above project folders.",
  ),
};

export function MultiColumnGroupLabRow() {
  const searchableSetting = useSearchableSetting();
  const desktopWorkspaceLayout = useClientSettings((settings) => settings.desktopWorkspaceLayout);
  const topTabBarEnabled = useClientSettings((settings) => settings.topTabBarEnabled);
  const placement = useClientSettings((settings) => settings.multiColumnCrossProjectGroupPlacement);
  const { environments } = useEnvironments();
  const pendingWrites = useAtomValue(pendingScopedWritesAtom);
  const gt = useGT();
  const m = useMessages();

  const activeLayout = resolveDesktopWorkspaceLayout({
    desktopWorkspaceLayout,
    topTabBarEnabled,
  });
  if (isHidden("thread-groups") || activeLayout !== "multi-column") {
    return null;
  }

  const connectedEnvironments = applyPendingScopedWrites(
    environments.filter(isConnectedWithConfig),
    pendingWrites,
  );
  const hasThreadGroupsEnabled = connectedEnvironments.some(
    (environment) => environment.serverConfig?.settings.threadGroupsEnabled === true,
  );
  if (!hasThreadGroupsEnabled) {
    return null;
  }

  const handlePlacementChange = (next: PlacementMode | null) => {
    if (next === null || next === placement) return;
    void updateClientSettings({ multiColumnCrossProjectGroupPlacement: next });
  };

  return (
    <SettingsRow
      {...searchableSetting("multi-column-cross-project-groups")}
      devicePreference
      description={m(PLACEMENT_DESCRIPTIONS[placement])}
      control={
        <Select value={placement} onValueChange={handlePlacementChange}>
          <SelectTrigger size="sm" className="w-full sm:w-48" aria-label={gt`Cross-project groups`}>
            <SelectValue>
              {(mode: PlacementMode | null) =>
                mode === null ? m(PLACEMENT_LABELS["primary-project"]) : m(PLACEMENT_LABELS[mode])
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {PLACEMENT_MODES.map((mode) => (
              <SelectItem key={mode} hideIndicator value={mode}>
                {m(PLACEMENT_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
