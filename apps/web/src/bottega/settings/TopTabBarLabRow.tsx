/**
 * [INPUT]: Client settings, settings search metadata, and the mutually exclusive desktop workspace layout schema.
 * [OUTPUT]: TopTabBarLabRow (Workspace layout dropdown) for Settings -> Labs.
 * [POS]: Switches between Default, Top tab bar, and Multi-column cards without enabling conflicting layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  DesktopWorkspaceLayout,
  resolveDesktopWorkspaceLayout,
  type DesktopWorkspaceLayout as DesktopWorkspaceLayoutMode,
} from "@t3tools/contracts/settings";
import { msg, useGT, useMessages } from "gt-react";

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

const LAYOUT_MODES = DesktopWorkspaceLayout.literals;

const LAYOUT_LABELS: Record<DesktopWorkspaceLayoutMode, string> = {
  default: msg("Default"),
  "top-tab-bar": msg("Top tab bar"),
  "multi-column": msg("Multi-column"),
};

const LAYOUT_DESCRIPTIONS: Record<DesktopWorkspaceLayoutMode, string> = {
  default: msg("Classic sidebar with a single tabbed right panel beside the conversation."),
  "top-tab-bar": msg(
    "Move the desktop sidebar to a horizontal tab bar along the top of the window to leave more room for the conversation and right panel.",
  ),
  "multi-column": msg(
    "Add side-by-side cards from + Add, reorder them by dragging, and minimize cards into the top shelf.",
  ),
};

export function TopTabBarLabRow() {
  const searchableSetting = useSearchableSetting();
  const desktopWorkspaceLayout = useClientSettings((settings) => settings.desktopWorkspaceLayout);
  const topTabBarEnabled = useClientSettings((settings) => settings.topTabBarEnabled);
  const gt = useGT();
  const m = useMessages();
  const activeLayout = resolveDesktopWorkspaceLayout({
    desktopWorkspaceLayout,
    topTabBarEnabled,
  });

  const handleLayoutChange = (next: DesktopWorkspaceLayoutMode | null) => {
    if (next === null || next === activeLayout) return;
    void updateClientSettings({
      desktopWorkspaceLayout: next,
      topTabBarEnabled: next === "top-tab-bar",
    });
  };

  return (
    <SettingsRow
      {...searchableSetting("top-tab-bar-beta")}
      description={m(LAYOUT_DESCRIPTIONS[activeLayout])}
      control={
        <Select value={activeLayout} onValueChange={handleLayoutChange}>
          <SelectTrigger size="sm" className="w-full sm:w-44" aria-label={gt`Workspace layout`}>
            <SelectValue>
              {(mode: DesktopWorkspaceLayoutMode | null) =>
                mode === null ? m(LAYOUT_LABELS.default) : m(LAYOUT_LABELS[mode])
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {LAYOUT_MODES.map((mode) => (
              <SelectItem key={mode} hideIndicator value={mode}>
                {m(LAYOUT_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
