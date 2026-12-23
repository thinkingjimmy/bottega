/**
 * [INPUT]: The shared plan and its one purchase flow (useConnectPlan.ts), this computer's id, and the account's two actions that turn a computer's remote control off.
 * [OUTPUT]: ConnectPlanDialogs: the plans dialog (Basic and Pro with "Buy"), the manage dialog of a paid plan (renew, upgrade, orders), and the step that chooses the computer to keep before the checkout of Basic. useConnectPlanOpen gives every button below it the way to open them. A dialog closes when another account signs in or a payment begins to wait.
 * [POS]: Bottega Connect billing: where a plan is bought in the desktop and web client. The checkout itself opens in the system browser.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  CONNECT_PLAN_NAMES,
  type ConnectPlan,
  type ConnectPlanAction,
  findPlanOffer,
  type KeepComputerStep,
  paidPlanOf,
  yearlyPlanOffers,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { BillingOffer, BillingPlan, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { createContext, type ReactNode, use, useId, useState } from "react";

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
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { ComputerChoiceRow } from "./ConnectAccountFullDialog";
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

function RenewChoice({
  plan,
  price,
  active,
}: {
  readonly plan: BillingPlan;
  readonly price: string;
  readonly active: boolean;
}) {
  const text = useConnectPlanText();
  const nameId = useId();
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 transition-colors",
        active
          ? "border-foreground bg-card ring-1 ring-inset ring-foreground"
          : "border-border bg-muted/30 hover:border-foreground/35 hover:bg-muted/50",
      )}
    >
      <Radio value={plan} aria-labelledby={nameId} />
      <span className="min-w-0 flex-1">
        <span id={nameId} className="block text-sm font-medium text-foreground">
          {CONNECT_PLAN_NAMES[plan]}
        </span>
        <span className="block text-xs text-muted-foreground">{text.includes(plan)}</span>
      </span>
      <span className="shrink-0 text-sm font-medium text-foreground tabular-nums">{price}</span>
    </label>
  );
}

function ManageContent({ plan, checkout, onBuy }: ContentProps) {
  const gt = useGT();
  const text = useConnectPlanText();
  const current = paidPlanOf(plan);
  const renewals = yearlyPlanOffers(plan);
  const [picked, setPicked] = useState<BillingPlan>(current);
  const renewal = renewals.find((choice) => choice.plan === picked) ?? renewals[0] ?? null;
  const upgrade = current === "basic" ? findPlanOffer(plan, "upgrade-pro") : null;
  const validUntil = plan.validUntil === null ? Number.NaN : Date.parse(plan.validUntil);
  const busy = checkout.opening !== null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{gt`Your plan`}</DialogTitle>
        <DialogDescription>
          {Number.isNaN(validUntil)
            ? CONNECT_PLAN_NAMES[current]
            : gt`${{ plan: CONNECT_PLAN_NAMES[current] }} · valid until ${{ date: text.validUntil(validUntil) }}`}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel scrollFade={false}>
        <div className="divide-y divide-border/60 rounded-xl border border-border/80 bg-card">
          {renewal !== null ? (
            <div className="space-y-3 px-3.5 py-3">
              <div>
                <p className="text-sm font-medium leading-snug text-foreground">
                  {gt`Renew for a year`}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {gt`The new year starts after the current one ends.`}
                </p>
              </div>
              <RadioGroup
                aria-label={gt`Plan for the new year`}
                value={renewal.plan}
                disabled={busy}
                onValueChange={(next) => {
                  const choice = renewals.find((candidate) => candidate.plan === next);
                  if (choice) setPicked(choice.plan);
                }}
              >
                {renewals.map(({ plan: name, offer }) => (
                  <RenewChoice
                    key={name}
                    plan={name}
                    price={text.price(offer)}
                    active={name === renewal.plan}
                  />
                ))}
              </RadioGroup>
              <div className="flex justify-end">
                <Button disabled={!checkout.canBuy} onClick={() => onBuy(renewal.plan)}>
                  {checkout.opening === renewal.plan ? <Spinner /> : null}
                  {text.action("renew")}
                </Button>
              </div>
            </div>
          ) : null}
          {upgrade !== null ? (
            <div className="flex items-center justify-between gap-4 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium leading-snug text-foreground">
                  {text.includes("pro")}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {gt`It starts when you pay. The valid-until date stays the same.`}
                </p>
              </div>
              <Button
                variant="outline"
                className="shrink-0"
                disabled={!checkout.canBuy}
                onClick={() => onBuy("upgrade-pro")}
              >
                {checkout.opening === "upgrade-pro" ? <Spinner /> : null}
                {gt`Upgrade to Pro · ${{ price: text.price(upgrade) }}`}
              </Button>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void checkout.openOrders()}
          >
            {checkout.opening === "orders" ? <Spinner /> : <ExternalLinkIcon aria-hidden="true" />}
            {gt`Orders and receipts`}
          </Button>
        </div>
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
  const { plan, accountId, purchase, notice } = useConnectPlanReading();
  const checkout = useConnectCheckout(surroundings);
  const [open, setOpen] = useState<string | null>(null);
  // A dialog is the account's that opened it, and none stays open over a payment that
  // waits: there is nothing more to buy then.
  if (open !== null && (open !== accountId || purchase !== null)) setOpen(null);
  // What the dialog shows follows the plan, not the button that opened it: an account that
  // became paid has nothing to buy, and a plan that ended has nothing to manage. The end is
  // the time-aware one the notice knows: a cached paid plan that is past its end buys again.
  const shown =
    plan === null || open === null || open !== accountId || purchase !== null
      ? null
      : notice?.kind === "paused"
        ? "plans"
        : plan.status === "paid"
          ? "manage"
          : "plans";

  const close = () => {
    checkout.leaveKeepStep();
    setOpen(null);
  };
  const run = (action: ConnectPlanAction) => {
    if (action === "orders") return void checkout.openOrders();
    if (accountId === null) return;
    checkout.leaveKeepStep();
    setOpen(accountId);
  };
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
                <ManageContent plan={plan} checkout={checkout} onBuy={buy} />
              )}
            </DialogPopup>
          ) : null}
        </Dialog>
      ) : null}
    </ConnectPlanOpenContext>
  );
}
