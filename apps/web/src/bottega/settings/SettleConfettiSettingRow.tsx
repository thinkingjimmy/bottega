/**
 * [INPUT]: Scoped sidebarSettleConfettiEnabled preference, settings search target, and playSettleConfetti effect.
 * [OUTPUT]: SettleConfettiSettingRow — SettingsRow for toggling and previewing sidebar settle confetti inside Appearance -> Interface.
 * [POS]: Bottega setting row mounted inside AppearanceSettingsPanel's Interface section.
 * [PROTOCOL]: Update this header when making changes.
 */
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { PartyPopperIcon } from "lucide-react";

import { playSettleConfetti } from "~/bottega/sidebar/confetti/settleConfetti";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";

export function SettleConfettiSettingRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();

  return (
    <SettingsRow
      {...searchableSetting("settle-confetti")}
      description={<T>Show confetti when you settle a thread with the sidebar button.</T>}
      resetAction={
        settings.sidebarSettleConfettiEnabled !==
        DEFAULT_UNIFIED_SETTINGS.sidebarSettleConfettiEnabled ? (
          <SettingResetButton
            ariaLabel={gt`Reset settle confetti to default`}
            onClick={() =>
              updateSettings({
                sidebarSettleConfettiEnabled: DEFAULT_UNIFIED_SETTINGS.sidebarSettleConfettiEnabled,
              })
            }
          />
        ) : null
      }
      control={
        <div className="flex items-center gap-2">
          {settings.sidebarSettleConfettiEnabled ? (
            <Button size="xs" variant="outline" onClick={() => void playSettleConfetti()}>
              <PartyPopperIcon className="size-3" />
              <span>{gt`Try it`}</span>
            </Button>
          ) : null}
          <Switch
            checked={settings.sidebarSettleConfettiEnabled}
            onCheckedChange={(checked) =>
              updateSettings({ sidebarSettleConfettiEnabled: Boolean(checked) })
            }
            aria-label={gt`Confetti on settle`}
          />
        </div>
      }
    />
  );
}
