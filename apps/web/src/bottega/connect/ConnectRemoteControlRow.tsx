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
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";

export function ConnectRemoteControlRow({
  state,
  busy,
  unavailableReason,
  onTurnOn,
  onTurnOff,
  hostControllerOnly = false,
  variant = "standalone",
  alignSwitchWithCards = false,
}: {
  readonly state: "on" | "off";
  readonly busy: boolean;
  readonly unavailableReason: string | null;
  readonly onTurnOn: () => void;
  readonly onTurnOff: () => Promise<boolean>;
  readonly hostControllerOnly?: boolean;
  /** "panel" reads as one list with the delegation section below it; "standalone" is the loose card row. */
  readonly variant?: "panel" | "standalone";
  /** Insets the switch so its right edge lines up with the switches inside the delegation cards. */
  readonly alignSwitchWithCards?: boolean;
}) {
  const gt = useGT();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  return (
    <>
      <div
        id="remote-control"
        className={cn(
          "flex items-center justify-between gap-4 px-4 pb-4",
          variant === "panel" ? "pt-3" : "pt-0.5",
        )}
      >
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "font-semibold text-foreground",
              variant === "panel" ? "text-xs" : "text-sm",
            )}
          >
            <T>Remote control</T>
          </p>
          <p
            className={cn(
              "mt-0.5 text-xs text-muted-foreground",
              variant === "panel" && "leading-relaxed",
            )}
          >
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
          className={alignSwitchWithCards ? "mr-[15px]" : undefined}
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
                run: async () => {
                  // The dialog closes either way; a failed turn-off surfaces as a toast, not
                  // behind the dialog on the account card.
                  const ok = await onTurnOff();
                  if (!ok) {
                    toastManager.add({
                      type: "error",
                      title: gt`Could not turn off remote control.`,
                    });
                  }
                  return true;
                },
              });
            }
          }}
        />
      </div>
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
