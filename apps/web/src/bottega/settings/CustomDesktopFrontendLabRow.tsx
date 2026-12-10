/**
 * [INPUT]: Desktop runtime detection, Bottega feature visibility, scoped client settings, and settings search metadata.
 * [OUTPUT]: CustomDesktopFrontendLabRow for Settings -> Labs.
 * [POS]: Desktop-only Labs switch controlling View -> Use Custom Frontend in the native application menu.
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

function isCustomDesktopFrontendSupported(): boolean {
  return isElectron || (typeof window !== "undefined" && window.desktopBridge !== undefined);
}

export function CustomDesktopFrontendLabRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (isHidden("custom-desktop-frontend") || !isCustomDesktopFrontendSupported()) return null;
  return (
    <SettingsRow
      {...searchableSetting("custom-desktop-frontend")}
      devicePreference
      description={gt`Show Use Custom Frontend in the View menu to load a local build folder or dev server.`}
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
