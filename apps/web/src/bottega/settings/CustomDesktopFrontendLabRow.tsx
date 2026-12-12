/**
 * [INPUT]: Desktop runtime detection, Bottega feature visibility, scoped client settings, and settings search metadata.
 * [OUTPUT]: CustomDesktopFrontendLabRow for Settings -> Labs.
 * [POS]: Desktop-only Labs switch controlling custom frontend actions in the View menu and command palette.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Switch } from "~/components/ui/switch";
import { isElectron } from "~/env";

export function CustomDesktopFrontendLabRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (isHidden("custom-desktop-frontend") || !isElectron) return null;
  return (
    <SettingsRow
      {...searchableSetting("custom-desktop-frontend")}
      devicePreference
      description={gt`Show custom frontend options in the View menu and command palette to load a local build folder or dev server.`}
      control={
        <Switch
          checked={settings.customDesktopFrontendEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ customDesktopFrontendEnabled: Boolean(checked) })
          }
          aria-label={gt`Custom desktop frontend`}
        />
      }
    />
  );
}
