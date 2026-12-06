/**
 * [INPUT]: Client settings and settings search metadata.
 * [OUTPUT]: TopTabBarLabRow for Settings -> Labs.
 * [POS]: Controls the experimental horizontal top tab bar layout on desktop viewports.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { Switch } from "~/components/ui/switch";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";

export function TopTabBarLabRow() {
  const searchableSetting = useSearchableSetting();
  const topTabBarEnabled = useClientSettings((settings) => settings.topTabBarEnabled);
  const gt = useGT();

  return (
    <SettingsRow
      {...searchableSetting("top-tab-bar-beta")}
      description={gt`Move the desktop sidebar to a horizontal tab bar along the top of the window to leave more room for the conversation and right panel.`}
      control={
        <Switch
          checked={topTabBarEnabled}
          onCheckedChange={(checked) =>
            void updateClientSettings({ topTabBarEnabled: Boolean(checked) })
          }
          aria-label={gt`Top tab bar`}
        />
      }
    />
  );
}
