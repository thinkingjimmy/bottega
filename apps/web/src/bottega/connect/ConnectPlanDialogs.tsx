/**
 * [INPUT]: The shared plan (useConnectPlan.ts), this computer's id, and the account's action that turns off another computer's remote control.
 * [OUTPUT]: ConnectPlanDialogs: the plans dialog (Basic and Pro with "Buy"), the manage dialog of a paid plan (renew, upgrade, orders), and the step that chooses the computer to keep before the checkout of Basic. useConnectPlanOpen gives every button below it the way to open them.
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
  resolveKeepComputerStep,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { BillingPlan, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { createContext, type ReactNode, use, useId, useState } from "react";

import type { RemoteControlTurnOffResult } from "~/bottega/access/AccessAccount";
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
import { type ConnectCheckout, useConnectCheckout, useConnectPlanReading } from "./useConnectPlan";

const YEARLY_PLANS = ["basic", "pro"] as const satisfies ReadonlyArray<BillingPlan>;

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

type TurnOffComputer = (environmentId: EnvironmentId) => Promise<RemoteControlTurnOffResult>;

/**
 * One purchase from the click on a plan to the open checkout. Basic with more than one
 * computer on stops at the keep step first.
 */
function usePlanPurchase(input: {
  readonly plan: ConnectPlan;
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly checkout: ConnectCheckout;
  readonly onTurnOffComputer: TurnOffComputer;
  readonly onOpened: () => void;
}) {
  const { plan, thisEnvironmentId, checkout, onTurnOffComputer, onOpened } = input;
  const { store } = useConnectPlanReading();
  const [keeping, setKeeping] = useState(false);
  const [failedComputer, setFailedComputer] = useState<string | null>(null);
  const keepStep = keeping
    ? resolveKeepComputerStep({ offer: "basic", plan, thisEnvironmentId })
    : null;

  const open = async (
    offer: BillingPlan,
    options?: Parameters<ConnectCheckout["buy"]>[1],
  ): Promise<void> => {
    if (await checkout.buy(offer, options)) onOpened();
  };

  return {
    keepStep,
    failedComputer,
    start: (offer: BillingPlan) => {
      if (resolveKeepComputerStep({ offer, plan, thisEnvironmentId }) !== null) {
        setFailedComputer(null);
        setKeeping(true);
        return;
      }
      void open(offer);
    },
    back: () => setKeeping(false),
    /** Turns the other computers off where the plan starts now, then opens the checkout. */
    keep: (step: KeepComputerStep, keepEnvironmentId: EnvironmentId) => {
      setFailedComputer(null);
      void open("basic", {
        keepEnvironmentId,
        prepare: async () => {
          if (!step.turnOffOthersNow) return true;
          for (const computer of step.choices) {
            if (computer.environmentId === keepEnvironmentId) continue;
            const result = await onTurnOffComputer(computer.environmentId);
            if (!result.ok) {
              setFailedComputer(computer.name);
              // The computers that did turn off leave the list.
              void store.refresh({ force: true });
              return false;
            }
          }
          return true;
        },
      });
    },
  };
}

function KeepComputerStepView({
  step,
  thisEnvironmentId,
  busy,
  failedComputer,
  onBack,
  onKeep,
}: {
  readonly step: KeepComputerStep;
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly busy: boolean;
  readonly failedComputer: string | null;
  readonly onBack: () => void;
  readonly onKeep: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const [picked, setPicked] = useState<EnvironmentId | null>(step.preselected);
  // A computer that left the list is not kept.
  const chosen = step.choices.some(({ environmentId }) => environmentId === picked) ? picked : null;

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
        {failedComputer !== null ? (
          <p role="alert" className="text-xs text-destructive">
            {gt`Could not turn off remote control for ${{ computer: failedComputer }}. Nothing was bought. Try again in a moment.`}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={onBack}>
          {gt({ context: "button, returns to the list of plans" })`Back`}
        </Button>
        <Button
          disabled={chosen === null || busy}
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

function PlansContent({
  plan,
  thisEnvironmentId,
  checkout,
  onTurnOffComputer,
  onOpened,
}: {
  readonly plan: ConnectPlan;
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly checkout: ConnectCheckout;
  readonly onTurnOffComputer: TurnOffComputer;
  readonly onOpened: () => void;
}) {
  const gt = useGT();
  const text = useConnectPlanText();
  const purchase = usePlanPurchase({
    plan,
    thisEnvironmentId,
    checkout,
    onTurnOffComputer,
    onOpened,
  });
  const offers = YEARLY_PLANS.flatMap((name) => {
    const offer = findPlanOffer(plan, name);
    return offer === null ? [] : [{ name, offer }];
  });

  if (purchase.keepStep !== null) {
    const step = purchase.keepStep;
    return (
      <KeepComputerStepView
        step={step}
        thisEnvironmentId={thisEnvironmentId}
        busy={checkout.opening !== null}
        failedComputer={purchase.failedComputer}
        onBack={purchase.back}
        onKeep={(environmentId) => purchase.keep(step, environmentId)}
      />
    );
  }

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
            {offers.map(({ name, offer }) => (
              <PlanTile
                key={name}
                plan={name}
                price={text.price(offer)}
                busy={checkout.opening === name}
                disabled={checkout.opening !== null}
                onBuy={() => purchase.start(name)}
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

function ManageContent({
  plan,
  thisEnvironmentId,
  checkout,
  onTurnOffComputer,
  onOpened,
}: {
  readonly plan: ConnectPlan;
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly checkout: ConnectCheckout;
  readonly onTurnOffComputer: TurnOffComputer;
  readonly onOpened: () => void;
}) {
  const gt = useGT();
  const text = useConnectPlanText();
  const purchase = usePlanPurchase({
    plan,
    thisEnvironmentId,
    checkout,
    onTurnOffComputer,
    onOpened,
  });
  const current = paidPlanOf(plan);
  const renewals = YEARLY_PLANS.flatMap((name) => {
    const offer = findPlanOffer(plan, name);
    return offer === null ? [] : [{ name, offer }];
  });
  const [picked, setPicked] = useState<BillingPlan>(current);
  const renewal = renewals.find(({ name }) => name === picked) ?? renewals[0] ?? null;
  const upgrade = current === "basic" ? findPlanOffer(plan, "upgrade-pro") : null;
  const validUntil = plan.validUntil === null ? Number.NaN : Date.parse(plan.validUntil);
  const busy = checkout.opening !== null;

  if (purchase.keepStep !== null) {
    const step = purchase.keepStep;
    return (
      <KeepComputerStepView
        step={step}
        thisEnvironmentId={thisEnvironmentId}
        busy={busy}
        failedComputer={purchase.failedComputer}
        onBack={purchase.back}
        onKeep={(environmentId) => purchase.keep(step, environmentId)}
      />
    );
  }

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
                value={renewal.name}
                disabled={busy}
                onValueChange={(next) => {
                  const choice = renewals.find(({ name }) => name === next);
                  if (choice) setPicked(choice.name);
                }}
              >
                {renewals.map(({ name, offer }) => (
                  <RenewChoice
                    key={name}
                    plan={name}
                    price={text.price(offer)}
                    active={name === renewal.name}
                  />
                ))}
              </RadioGroup>
              <div className="flex justify-end">
                <Button disabled={busy} onClick={() => purchase.start(renewal.name)}>
                  {checkout.opening === renewal.name ? <Spinner /> : null}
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
                disabled={busy}
                onClick={() => {
                  void checkout.buy("upgrade-pro").then((opened) => {
                    if (opened) onOpened();
                  });
                }}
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
  thisEnvironmentId,
  onTurnOffComputer,
  children,
}: {
  /** The computer a purchase is started on; null where the app has none. */
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly onTurnOffComputer: TurnOffComputer;
  readonly children: ReactNode;
}) {
  const { plan } = useConnectPlanReading();
  const checkout = useConnectCheckout(thisEnvironmentId);
  const [open, setOpen] = useState<"plans" | "manage" | null>(null);
  const close = () => setOpen(null);
  // A plan that changed under an open dialog leaves no dialog of the old state behind.
  const shown = plan === null ? null : open === "manage" && plan.status !== "paid" ? "plans" : open;

  const run = (action: ConnectPlanAction) => {
    if (action === "orders") void checkout.openOrders();
    else setOpen(action === "view-plans" ? "plans" : "manage");
  };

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
              {shown === "plans" ? (
                <PlansContent
                  plan={plan}
                  thisEnvironmentId={thisEnvironmentId}
                  checkout={checkout}
                  onTurnOffComputer={onTurnOffComputer}
                  onOpened={close}
                />
              ) : (
                <ManageContent
                  plan={plan}
                  thisEnvironmentId={thisEnvironmentId}
                  checkout={checkout}
                  onTurnOffComputer={onTurnOffComputer}
                  onOpened={close}
                />
              )}
            </DialogPopup>
          ) : null}
        </Dialog>
      ) : null}
    </ConnectPlanOpenContext>
  );
}
