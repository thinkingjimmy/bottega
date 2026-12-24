/**
 * [INPUT]: The shared plan and its one purchase flow (useConnectPlan.ts), this computer's id, and the account's two actions that turn a computer's remote control off.
 * [OUTPUT]: ConnectPlanDialogs: the plans dialog (Basic and Pro with "Buy"), the manage dialog of a paid plan (renew, upgrade, orders), and the step that chooses the computer to keep before the checkout of Basic. useConnectPlanOpen gives every button below it the way to open them. A dialog closes when another account signs in or a payment begins to wait.
 * [POS]: Bottega Connect billing: where a plan is bought in the desktop and web client. The checkout itself opens in the system browser.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  connectPlanStatusAt,
  CONNECT_PLAN_NAMES,
  type ConnectPlan,
  type ConnectPlanAction,
  type KeepComputerStep,
  yearlyPlanOffers,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { BillingOffer, BillingPlan } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react";
import { createContext, type ReactNode, use, useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { useNowMinute } from "~/hooks/useNowMinute";
import { ComputerChoiceRow } from "./ConnectAccountFullDialog";
import { useSharingAccount } from "~/bottega/access/AccessAccount";
import { ConnectPlanManageContent } from "./ConnectPlanManage";
import { takeConnectPlanOpenRequest } from "./connectPlanOpenRequest";
import { useConnectPlanText } from "./connectPlanText";
import {
  type CheckoutSurroundings,
  type ConnectCheckout,
  useConnectCheckout,
  useConnectPlanReading,
} from "./useConnectPlan";

interface ConnectPlanOpen {
  /** Opens what the action leads to: a dialog, or the orders page. */
  readonly run: (action: ConnectPlanAction) => void;
  /** The page of the billing service that is being opened. */
  readonly opening: ConnectCheckout["opening"];
}

const ConnectPlanOpenContext = createContext<ConnectPlanOpen>({ run: () => {}, opening: null });

/** The way to the plan dialogs, for a button below ConnectPlanDialogs. */
export function useConnectPlanOpen(): ConnectPlanOpen {
  return use(ConnectPlanOpenContext);
}

function KeepComputerStepView({
  step,
  thisEnvironmentId,
  checkout,
  onKeep,
}: {
  readonly step: KeepComputerStep;
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly checkout: ConnectCheckout;
  readonly onKeep: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const [picked, setPicked] = useState<EnvironmentId | null>(step.preselected);
  // A computer that left the list is not kept.
  const chosen = step.choices.some(({ environmentId }) => environmentId === picked) ? picked : null;
  const busy = checkout.opening !== null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt`Choose the computer to keep`}</DialogTitle>
        <DialogDescription>
          {step.turnOffOthersNow
            ? gt`Basic includes remote control for 1 computer. Remote control turns off for the other computers now. They stay signed in.`
            : gt`Basic includes remote control for 1 computer. The computer you choose stays on when the new year starts. Nothing changes before that.`}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel scrollFade={false}>
        <RadioGroup
          aria-label={gt`Computer to keep`}
          value={chosen ?? ""}
          disabled={busy}
          onValueChange={(next) => {
            const choice = step.choices.find(({ environmentId }) => environmentId === next);
            if (choice) setPicked(choice.environmentId);
          }}
        >
          {step.choices.map((computer) => (
            <ComputerChoiceRow
              key={computer.environmentId}
              environmentId={computer.environmentId}
              name={computer.name}
              note={computer.environmentId === thisEnvironmentId ? gt`This computer` : undefined}
              active={computer.environmentId === chosen}
            />
          ))}
        </RadioGroup>
        {checkout.failedComputer !== null ? (
          <p role="alert" className="text-xs text-destructive">
            {gt`Could not turn off remote control for ${{ computer: checkout.failedComputer }}. Nothing was bought. Try again in a moment.`}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={checkout.leaveKeepStep}>
          {gt({ context: "button, returns to the list of plans" })`Back`}
        </Button>
        <Button
          disabled={chosen === null || !checkout.canBuy}
          onClick={() => chosen !== null && onKeep(chosen)}
        >
          {busy ? <Spinner /> : null}
          {gt`Continue to payment`}
        </Button>
      </DialogFooter>
    </>
  );
}

function PlanTile({
  plan,
  price,
  busy,
  disabled,
  onBuy,
}: {
  readonly plan: BillingPlan;
  readonly price: string;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onBuy: () => void;
}) {
  const gt = useGT();
  const text = useConnectPlanText();
  const name = CONNECT_PLAN_NAMES[plan];
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div>
        <p className="text-sm font-semibold text-foreground">{name}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{text.includes(plan)}</p>
      </div>
      <p className="flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
          {price}
        </span>
        <span className="text-xs text-muted-foreground">
          {gt({ context: "after a price: the price is for one year" })`per year`}
        </span>
      </p>
      <Button disabled={disabled} aria-label={gt`Buy ${{ plan: name }}`} onClick={onBuy}>
        {busy ? <Spinner /> : null}
        {gt({ context: "button, opens the payment page of a plan" })`Buy`}
      </Button>
    </div>
  );
}

interface ContentProps {
  readonly plan: ConnectPlan;
  readonly checkout: ConnectCheckout;
  readonly onBuy: (offer: BillingOffer) => void;
}

function PlansContent({ plan, checkout, onBuy }: ContentProps) {
  const gt = useGT();
  const text = useConnectPlanText();
  const offers = yearlyPlanOffers(plan);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt`Choose a plan`}</DialogTitle>
        <DialogDescription>
          {gt`A plan decides how many computers can have remote control on. The phones, tablets, and computers that you use them from are free.`}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel scrollFade={false}>
        {offers.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {offers.map(({ plan: name, offer }) => (
              <PlanTile
                key={name}
                plan={name}
                price={text.price(offer)}
                busy={checkout.opening === name}
                disabled={!checkout.canBuy}
                onBuy={() => onBuy(name)}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {gt`The plans are not available right now. Try again in a moment.`}
          </p>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">{text.terms}</p>
      </DialogPanel>
    </>
  );
}

/**
 * Holds the plan dialogs for the screen around `children`. It renders no dialog while the
 * relay does not bill.
 */
export function ConnectPlanDialogs({
  children,
  ...surroundings
}: CheckoutSurroundings & { readonly children: ReactNode }) {
  const { plan, accountId, purchase } = useConnectPlanReading();
  // The upgrade's sentence and its intent share the account provider's one eligibility answer.
  const account = useSharingAccount();
  const checkout = useConnectCheckout({
    ...surroundings,
    upgradeTurnOnEligible: account.upgradeTurnOnEligible,
  });
  const thisComputerOff = account.upgradeTurnOnEligible;
  const [open, setOpen] = useState<string | null>(null);
  // The manage dialog's page and the plan its renewal is written for live here, not in the
  // content: the keep step covers the content, and Back from it returns to the same renewal.
  const [managePage, setManagePage] = useState<"plan" | "renew" | null>(null);
  const [renewAs, setRenewAs] = useState<BillingPlan | null>(null);
  // A dialog is the account's that opened it, and none stays open over a payment that
  // waits: there is nothing more to buy then.
  if (open !== null && (open !== accountId || purchase !== null)) setOpen(null);
  // What the dialog shows follows the plan, not the button that opened it: an account that
  // became paid has nothing to buy, and a plan that ended has nothing to manage. The end is
  // the time-aware one the notice knows: a cached paid plan that is past its end buys again.
  const now = Date.parse(`${useNowMinute()}Z`);
  const shown =
    plan === null || open === null || open !== accountId || purchase !== null
      ? null
      : connectPlanStatusAt(plan, now) === "expired"
        ? "plans"
        : plan.status === "paid"
          ? "manage"
          : "plans";

  const close = () => {
    checkout.leaveKeepStep();
    setManagePage(null);
    setRenewAs(null);
    setOpen(null);
  };
  const run = (action: ConnectPlanAction) => {
    if (action === "orders") return void checkout.openOrders();
    if (accountId === null) return;
    checkout.leaveKeepStep();
    // Each opening starts without an earlier choice.
    setManagePage(null);
    setRenewAs(null);
    setOpen(accountId);
  };
  const runRequested = useEffectEvent(run);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Consumes the open request a button outside this page (the paused composer bar) left for it.
  useEffect(() => {
    const requested = takeConnectPlanOpenRequest();
    // oxlint-disable-next-line react/set-state-in-effect -- Opening the requested dialog is the one-shot external request this consumes.
    if (requested !== null) runRequested(requested);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- An effect event is stable by construction.
  }, [runRequested]);
  const closeWhenOpened = (opened: boolean) => {
    if (opened) close();
  };
  const buy = (offer: BillingOffer) => void checkout.buy(offer).then(closeWhenOpened);

  return (
    <ConnectPlanOpenContext value={{ run, opening: checkout.opening }}>
      {children}
      {plan !== null ? (
        <Dialog
          open={shown !== null}
          onOpenChange={(next) => {
            if (!next) close();
          }}
        >
          {/* Mounted per opening, so each opening starts without an earlier choice. */}
          {shown !== null ? (
            <DialogPopup className="max-w-xl">
              {checkout.keepStep !== null ? (
                <KeepComputerStepView
                  step={checkout.keepStep}
                  thisEnvironmentId={surroundings.thisEnvironmentId}
                  checkout={checkout}
                  onKeep={(environmentId) =>
                    void checkout.keep(environmentId).then(closeWhenOpened)
                  }
                />
              ) : shown === "plans" ? (
                <PlansContent plan={plan} checkout={checkout} onBuy={buy} />
              ) : (
                <ConnectPlanManageContent
                  plan={plan}
                  checkout={checkout}
                  onBuy={buy}
                  thisComputerOff={thisComputerOff}
                  page={managePage}
                  onPage={setManagePage}
                  renewAs={renewAs}
                  onRenewAs={setRenewAs}
                />
              )}
            </DialogPopup>
          ) : null}
        </Dialog>
      ) : null}
    </ConnectPlanOpenContext>
  );
}
