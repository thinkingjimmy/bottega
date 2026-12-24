/**
 * [INPUT]: Client device preferences from useSettings and SettingsSection layout primitives.
 * [OUTPUT]: BottegaDevicePreferenceRows — Settings → Devices rows for tab-close shutdown behavior and flat-view frame.
 * [POS]: Mounted inside DeviceIntegrationControls in apps/web/src/components/settings/IntegrationsSettings.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceTabCloseAction } from "@t3tools/contracts/settings";
import { msg, T, useGT, useMessages } from "gt-react";

import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";

const CLOSE_ACTION_OPTIONS: ReadonlyArray<{
  readonly value: DeviceTabCloseAction;
  readonly label: string;
}> = [
  { value: "ask", label: msg("Ask every time") },
  { value: "stop", label: msg("Stop simulator automatically") },
  { value: "keep", label: msg("Close tab only") },
];

export function BottegaDevicePreferenceRows() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const closeAction = useClientSettings((settings) => settings.deviceTabCloseAction);
  const flatFrame = useClientSettings((settings) => settings.deviceFlatFrame);

  const selectedLabel =
    CLOSE_ACTION_OPTIONS.find((option) => option.value === closeAction)?.label ??
    CLOSE_ACTION_OPTIONS[0]!.label;

  return (
    <>
      <SettingsRow
        {...searchableSetting("device-tab-close-action")}
        description={
          <T>
            Choose whether closing a device tab also shuts down its running local simulators to free
            memory.
          </T>
        }
        control={
          <Select
            value={closeAction}
            onValueChange={(value) => {
              if (value === "ask" || value === "stop" || value === "keep") {
                updateClientSettings({ deviceTabCloseAction: value });
              }
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={gt`When closing a device tab`}
              className="w-52 justify-between"
            >
              <SelectValue>{m(selectedLabel)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end">
              {CLOSE_ACTION_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {m(option.label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...searchableSetting("device-flat-frame")}
        description={
          <T>Show a subtle rounded border around the flat simulator screen without 3D tilt.</T>
        }
        control={
          <Switch
            checked={flatFrame}
            aria-label={gt`Show frame in flat view`}
            onCheckedChange={(checked) => {
              updateClientSettings({ deviceFlatFrame: Boolean(checked) });
            }}
          />
        }
      />
    </>
  );
}
