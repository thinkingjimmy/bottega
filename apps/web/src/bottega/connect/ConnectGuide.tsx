/**
 * [INPUT]: The account's remote control state and handlers, and the account's email.
 * [OUTPUT]: The three-step guide of the no-devices stage: this computer is ready (the Remote control switch), get the app from the QR code, sign in with the same email. While the account's plan pauses this computer, the first step is the locked switch and the phone steps wait, as when it is off.
 * [POS]: Bottega Connect onboarding guide; the device map replaces it when the first device connects.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_WEBSITE_URL } from "@t3tools/shared/bottega/brand";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { remoteControlStateOf } from "~/bottega/access/remoteControlState";
import { QRCodeSvg } from "~/components/ui/qr-code";
import { cn } from "~/lib/utils";
import { resolveConnectGuideFirstStep } from "./connectOnboarding.logic";
import { ConnectRemoteControlRow } from "./ConnectRemoteControlRow";

type StepState = "done" | "current" | "upcoming";

function StepMarker({ index, state }: { readonly index: number; readonly state: StepState }) {
  if (state === "done") {
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
      >
        <CheckIcon className="size-3" strokeWidth={2.75} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-full border text-2xs font-semibold tabular-nums",
        state === "current"
          ? "border-foreground text-foreground"
          : "border-border text-muted-foreground",
      )}
    >
      {index}
    </span>
  );
}

function GuideStep({
  index,
  state,
  reachable = true,
  children,
}: {
  readonly index: number;
  readonly state: StepState;
  /** False while an earlier step still has to be done. */
  readonly reachable?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex items-start gap-3 border-border/60 px-4 py-3.5 not-first:border-t",
        !reachable && "opacity-50",
      )}
    >
      <StepMarker index={index} state={state} />
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function StepText({
  title,
  description,
}: {
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
    </>
  );
}

export function ConnectGuide() {
  const gt = useGT();
  const account = useSharingAccount();
  const thisEnvironmentId = usePrimaryEnvironmentId();
  const firstStep = resolveConnectGuideFirstStep({
    remoteControlOn: account.remoteControlOn,
    remoteControlPaused: account.remoteControlPaused,
    remoteControlPending: account.remoteControlPending,
  });
  const ready = firstStep === "ready";

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <ol>
        {/* The step is the Remote control switch itself: done while on, the thing to do while
            off, and the one place to turn it off again while no device is connected. */}
        <GuideStep index={1} state={ready ? "done" : "current"}>
          <ConnectRemoteControlRow
            variant="step"
            environmentId={thisEnvironmentId}
            title={
              ready ? (
                <T>This computer is ready</T>
              ) : firstStep === "off" ? (
                <T>Remote control is off</T>
              ) : // Paused keeps the switch's own name: its description says the rest.
              undefined
            }
            onDescription={<T>Remote control is on.</T>}
            state={remoteControlStateOf(account)}
            refusedByPlan={account.remoteControlRefusedByPlan}
            stateFromHost={account.remoteControlFromHost}
            canWithdraw={account.canWithdrawRemoteControl}
            busy={account.remoteControlBusy}
            unavailableReason={account.hostDenial}
            onTurnOn={() => void account.turnOnRemoteControl()}
            onTurnOff={account.turnOffRemoteControl}
            pending={account.remoteControlPending}
          />
        </GuideStep>

        <GuideStep index={2} state={ready ? "current" : "upcoming"} reachable={ready}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1">
              <StepText
                title={<T>Open Bottega on your phone</T>}
                description={<T>Scan the code with your phone's camera to get the Bottega app.</T>}
              />
            </div>
            <div className="flex size-[116px] shrink-0 items-center justify-center rounded-xl border border-border/70 bg-white p-2.5">
              <QRCodeSvg value={BOTTEGA_WEBSITE_URL} size={96} />
            </div>
          </div>
        </GuideStep>

        <GuideStep index={3} state="upcoming" reachable={ready}>
          <StepText
            // A display name is not something to sign in with, so only an email is named.
            title={
              account.email
                ? gt`Sign in with ${{ email: account.email }}`
                : gt`Sign in with the same email`
            }
            description={<T>It connects by itself after you sign in.</T>}
          />
        </GuideStep>
      </ol>

      <p className="border-t border-border/60 px-4 py-3 text-xs text-muted-foreground">
        <T>You can also open Bottega on another computer and sign in to the same account.</T>
      </p>
    </div>
  );
}
