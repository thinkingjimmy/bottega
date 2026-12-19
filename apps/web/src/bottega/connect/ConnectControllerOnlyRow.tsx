/**
 * [INPUT]: The controller-only toggle handler and the desktop bridge's local environment switch.
 * [OUTPUT]: The "Only control other computers" settings row with its restart confirmation, self-contained so it renders with or without a primary environment.
 * [POS]: Bottega Connect controller-only row; the way back out of controller-only mode.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { useState } from "react";

import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Switch } from "~/components/ui/switch";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";

export function ConnectControllerOnlyRow({
  onToggleControllerOnly,
}: {
  readonly onToggleControllerOnly: (nextControllerOnly: boolean) => Promise<boolean>;
}) {
  const gt = useGT();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const localDisabled = isLocalEnvironmentDisabled();

  return (
    <>
      <SettingsRow
        id="local-environment"
        // bottega: <T> nodes keep the catalog keys the row had before it moved here.
        title={<T>Only control other computers</T>}
        description={
          <T>
            When on, this computer won't run agents itself and other devices won't be able to reach
            it. Changing this restarts Bottega.
          </T>
        }
        control={
          <Switch
            aria-label={gt`Only control other computers`}
            checked={localDisabled}
            onCheckedChange={(nextControllerOnly) =>
              setConfirmation({
                title: nextControllerOnly
                  ? gt`Only control other computers?`
                  : gt`Allow running agents on this computer again?`,
                description: nextControllerOnly
                  ? gt`Bottega will restart. Running agents and terminals here will stop, and other devices won't be able to connect to this computer.`
                  : gt`Bottega will restart so this computer can run agents and accept connections again.`,
                action: nextControllerOnly ? gt`Restart and turn on` : gt`Restart and turn off`,
                destructive: nextControllerOnly,
                run: () => onToggleControllerOnly(nextControllerOnly),
              })
            }
          />
        }
      />
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
