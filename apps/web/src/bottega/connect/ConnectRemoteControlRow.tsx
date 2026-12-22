/**
 * [INPUT]: The remote control state, its busy and denial states, the row's subject, the on/off handlers, the guide's optional title and on-description, and whether the account's plan has ended.
 * [OUTPUT]: The Remote control switch row for this computer (no confirmation) and for another computer (with its turn-off confirmation), shared by the host card, peer cards, and the first step of the guide. A computer that is on in an account whose plan has ended reads "Paused".
 * [POS]: Bottega Connect remote control switch row.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isConnectPlanPaused } from "@t3tools/client-runtime/bottega/connect-plan";
import { T, useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import {
  type RemoteControlOperation,
  type RemoteControlTurnOffResult,
} from "~/bottega/access/AccessAccount";
import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useConnectPlanReading } from "./useConnectPlan";

export function ConnectRemoteControlRow({
  state,
  busy,
  unavailableReason,
  onTurnOn,
  onTurnOff,
  hostControllerOnly = false,
  variant = "panel",
  subject = "this-computer",
  peerName,
  pending = null,
  title,
  onDescription,
}: {
  readonly state: "on" | "off";
  readonly busy: boolean;
  readonly unavailableReason: string | null;
  readonly onTurnOn?: (() => void) | undefined;
  readonly onTurnOff: () => Promise<RemoteControlTurnOffResult>;
  readonly hostControllerOnly?: boolean;
  /** "panel" reads as one list with the delegation rows below it; "step" is the guide's first step, which brings its own padding. */
  readonly variant?: "panel" | "step";
  /** This computer turns off without a confirmation; another computer confirms first and cannot be turned back on from here. */
  readonly subject?: "this-computer" | "other-computer";
  /** Another computer's name, for its turn-off confirmation title. */
  readonly peerName?: string | undefined;
  /** The operation the user asked for, kept by the account so a remount cannot rename it. */
  readonly pending?: RemoteControlOperation | null | undefined;
  /** Replaces the "Remote control" title; the switch keeps that name. */
  readonly title?: ReactNode;
  /** Replaces this computer's description while remote control is on and nothing is pending. */
  readonly onDescription?: ReactNode;
}) {
  const gt = useGT();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const otherComputer = subject === "other-computer";
  // The operation's name comes only from the account's pending: inferring it from the state
  // would reverse it for a state that has not caught up.
  const busyOperation = busy && pending != null ? pending : null;
  // An ended plan pauses a computer that is on; the user did not turn it off, so it does not read "off".
  const { plan } = useConnectPlanReading();
  const paused = state === "on" && isConnectPlanPaused(plan);

  const description = hostControllerOnly ? (
    <T>This computer only controls other computers.</T>
  ) : unavailableReason !== null ? (
    unavailableReason
  ) : busyOperation !== null ? (
    busyOperation === "off" ? (
      <T>Turning off…</T>
    ) : busyOperation === "switch" ? (
      <T>Switching to this computer…</T>
    ) : (
      <T>Turning on…</T>
    )
  ) : paused ? (
    <T>Paused. It comes back by itself after you buy a plan.</T>
  ) : otherComputer ? (
    state === "on" ? (
      <T>
        Your devices can use this computer. Once off, you can only turn it back on at that computer.
      </T>
    ) : (
      <T>To use it again, turn remote control on at that computer.</T>
    )
  ) : state === "on" ? (
    (onDescription ?? <T>Your phone, tablet, and other computers can use this computer.</T>)
  ) : (
    <T>When on, your phone, tablet, and other computers can use this computer.</T>
  );

  const handleSwitchOff = () => {
    if (otherComputer) {
      setConfirmation({
        title: gt`Turn off remote control for ${{ device: peerName ?? "" }}?`,
        description: gt`Your devices will no longer be able to use it. It stays signed in to your account. To turn remote control back on, use that computer.`,
        action: gt`Turn off`,
        destructive: true,
        run: async () => {
          // The handler reports the failure in a toast; the dialog closes either way.
          await onTurnOff();
          return true;
        },
      });
      return;
    }
    // This computer turns off in one click: the row reads "Turning off…" through `busy`,
    // and a failure surfaces as a toast rather than behind a dialog.
    void onTurnOff().then((result) => {
      if (!result.ok) {
        toastManager.add({
          type: "error",
          title: gt`Could not turn off remote control.`,
          ...(result.reason !== null ? { description: result.reason } : {}),
        });
      }
    });
  };

  return (
    <>
      <div
        id="remote-control"
        className={cn(
          "flex items-center justify-between gap-4",
          variant === "panel" && "px-4 pt-3 pb-4",
        )}
      >
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "font-semibold text-foreground",
              variant === "panel" ? "text-xs" : "text-sm",
            )}
          >
            {title ?? <T>Remote control</T>}
          </p>
          <p
            className={cn(
              "mt-0.5 text-xs text-muted-foreground",
              variant === "panel" && "leading-relaxed",
            )}
          >
            {description}
          </p>
        </div>
        <Switch
          aria-label={gt`Remote control`}
          checked={
            (busyOperation !== null ? busyOperation !== "off" : state === "on") &&
            !hostControllerOnly
          }
          disabled={
            hostControllerOnly ||
            busy ||
            unavailableReason !== null ||
            (otherComputer && state === "off")
          }
          onCheckedChange={(next) => {
            if (next) {
              onTurnOn?.();
            } else {
              handleSwitchOff();
            }
          }}
        />
      </div>
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
