/**
 * [INPUT]: The remote control state (on, off, or paused by the account's plan) and whether this computer's own server reported it, its busy and denial states, what this client may do, the row's subject, the on/off handlers, the guide's optional title and on-description, whether the last turn-on was refused for the ended plan, the account's plan, and the way to the plan dialogs.
 * [OUTPUT]: The Remote control switch row for this computer (no confirmation) and for another computer (with its turn-off confirmation), shared by the host card, peer cards, and the first step of the guide. This computer while paused: the switch stays on and locked, and one quiet "Turn off" withdraws the choice. A turn-off is done only when the result says so. A turn-on that the ended plan refused says so in the row, with "View plans". A switch to this computer shows its outcome ahead of the relay: the switch is on and not dimmed, it does not answer a click, and the line says that the devices can use this computer in a few seconds until the outcome is known. ConnectRemoteControlRow.logic.ts decides which of these the row shows.
 * [POS]: Bottega Connect remote control switch row.
 * [PROTOCOL]: Update this header when making changes.
 */

import { connectPlanStatusAt } from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import {
  type RemoteControlOperation,
  type RemoteControlTurnOffResult,
} from "~/bottega/access/AccessAccount";
import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import type { RemoteControlState } from "~/bottega/access/remoteControlState";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { planAnswerReadsFull } from "~/bottega/access/AccessAccount.logic";
import { useConnectPlanOpen } from "./ConnectPlanDialogs";
import { useConnectPlanText } from "./connectPlanText";
import { resolveRemoteControlRow } from "./ConnectRemoteControlRow.logic";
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
  refusedByPlan = false,
  stateFromHost = false,
  canWithdraw,
  environmentId = null,
}: {
  /** "paused": the computer says that the account's plan paused it. Another computer is never read so. */
  readonly state: RemoteControlState;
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
  /** The last turn-on of this computer was refused because the account's plan has ended. */
  readonly refusedByPlan?: boolean | undefined;
  /** This computer's own server reported `state`, so the plan does not rename it. */
  readonly stateFromHost?: boolean | undefined;
  /** This client may turn a paused computer off. Without it, as far as it may turn it on. */
  readonly canWithdraw?: boolean | undefined;
  /** The computer the row belongs to: it is one of the plan's computers itself, also while paused. */
  readonly environmentId?: EnvironmentId | null | undefined;
}) {
  const gt = useGT();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const otherComputer = subject === "other-computer";
  // The operation's name comes only from the account's pending: inferring it from the state
  // would reverse it for a state that has not caught up.
  const busyOperation = busy && pending != null ? pending : null;
  const { store, plan, billing, purchase } = useConnectPlanReading();
  const planOpen = useConnectPlanOpen();
  const planText = useConnectPlanText();
  // The minute clock, for the time-aware readings of the cached plan.
  const now = Date.parse(`${useNowMinute()}Z`);
  const { denied, paused, pausedSoon, pausedFull, locked, withdraw, refused, viewPlans } =
    resolveRemoteControlRow({
      state,
      otherComputer,
      hostControllerOnly,
      stateFromHost,
      busy,
      unavailableReason,
      canWithdraw: canWithdraw ?? unavailableReason === null,
      refusedByPlan,
      // The time-aware end: a cached trial or paid plan that is past its end reads "ended"
      // here too. The relay counts a paused computer as one of the plan's computers, so the
      // row's own computer is taken out of the count: it needs no free place for itself.
      plan:
        plan !== null && connectPlanStatusAt(plan, now) === "expired"
          ? "ended"
          : plan !== null && planAnswerReadsFull(plan, environmentId, now)
            ? "full"
            : plan !== null
              ? "not-ended"
              : billing === "off"
                ? "billing-off"
                : "unknown",
      paymentWaits: purchase !== null,
    });

  const description = hostControllerOnly ? (
    <T>This computer only controls other computers.</T>
  ) : denied ? (
    unavailableReason
  ) : busyOperation !== null ? (
    busyOperation === "off" ? (
      <T>Turning off…</T>
    ) : busyOperation === "switch" ? (
      <T>Your devices can use this computer in a few seconds.</T>
    ) : (
      <T>Turning on…</T>
    )
  ) : pausedFull ? (
    <T>Paused. The computers of your plan are all in use.</T>
  ) : pausedSoon ? (
    <T>Paused. It comes back by itself in a moment.</T>
  ) : paused ? (
    <T>Paused</T>
  ) : refused ? (
    <T>Remote control is still paused. Buy a plan to turn it on again.</T>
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
        {withdraw ? (
          <Button size="xs" variant="ghost-muted" onClick={handleSwitchOff}>
            {gt`Turn off`}
          </Button>
        ) : viewPlans ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              // The dialog opens with the plan, also when no screen has read it yet.
              void store.refresh();
              planOpen.run("view-plans");
            }}
          >
            {planText.action("view-plans")}
          </Button>
        ) : null}
        <Switch
          aria-label={gt`Remote control`}
          // A switch that was chosen shows its outcome at once: on and looking ordinary,
          // but not answering a click until the relay confirms it.
          aria-busy={busyOperation === "switch" ? true : undefined}
          checked={
            (busyOperation !== null ? busyOperation !== "off" : state !== "off") &&
            !hostControllerOnly
          }
          disabled={
            hostControllerOnly ||
            (busy && busyOperation !== "switch") ||
            locked ||
            denied ||
            (otherComputer && state === "off")
          }
          onCheckedChange={(next) => {
            if (busyOperation === "switch") return;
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
