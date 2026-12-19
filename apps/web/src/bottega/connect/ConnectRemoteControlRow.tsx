/**
 * [INPUT]: The host's remote control state, its busy and denial states, and the on/off handlers.
 * [OUTPUT]: The Remote control row with its turn-off confirmation, self-contained so the host card and the no-devices view share it.
 * [POS]: Bottega Connect remote control switch row.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { useState } from "react";

import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import { Switch } from "~/components/ui/switch";

export function ConnectRemoteControlRow({
  state,
  busy,
  unavailableReason,
  onTurnOn,
  onTurnOff,
  hostControllerOnly = false,
}: {
  readonly state: "on" | "off";
  readonly busy: boolean;
  readonly unavailableReason: string | null;
  readonly onTurnOn: () => void;
  readonly onTurnOff: () => Promise<boolean>;
  readonly hostControllerOnly?: boolean;
}) {
  const gt = useGT();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  return (
    <>
      <div id="remote-control" className="flex items-center justify-between gap-4 px-4 pt-0.5 pb-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            <T>Remote control</T>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {hostControllerOnly ? (
              <T>This computer only controls other computers.</T>
            ) : unavailableReason !== null ? (
              unavailableReason
            ) : busy ? (
              state === "on" ? (
                <T>Turning off…</T>
              ) : (
                <T>Turning on…</T>
              )
            ) : state === "on" ? (
              <T>Your phone, tablet, and other computers can use this computer.</T>
            ) : (
              <T>When on, your phone, tablet, and other computers can use this computer.</T>
            )}
          </p>
        </div>
        <Switch
          aria-label={gt`Remote control`}
          checked={state === "on" && !hostControllerOnly}
          disabled={hostControllerOnly || busy || unavailableReason !== null}
          onCheckedChange={(next) => {
            if (next) {
              onTurnOn();
            } else {
              setConfirmation({
                title: gt`Turn off remote control?`,
                description: gt`Devices using this computer will disconnect. This computer stays signed in to your account.`,
                action: gt`Turn off`,
                destructive: true,
                run: () => onTurnOff(),
              });
            }
          }}
        />
      </div>
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
