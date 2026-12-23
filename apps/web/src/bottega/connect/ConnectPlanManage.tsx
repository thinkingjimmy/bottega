/**
 * [INPUT]: The account's paid plan, the one purchase flow, and the buy action of the dialog.
 * [OUTPUT]: ConnectPlanManageContent: the two pages of the paid plan's dialog. Page 1, "Your plan": the head with the plan's name and its end, the two-column comparison that sells the upgrade to a Basic plan the relay offers one for (or the one line of what the plan includes), and the footer with "Orders and receipts" and "Renew". Page 2, "Renew": the renewal of the current plan with its rows and the new end, and for Pro the quieter change to Basic. resolveConnectPlanManage decides what each page has; this file only draws it. Every purchase goes through the shared checkout flow.
 * [POS]: Bottega Connect billing: the manage dialog of a paid plan, its own file because the plans dialog and the keep step share ConnectPlanDialogs.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  CONNECT_PLAN_NAMES,
  type ConnectPlan,
  planRenewalEnd,
  resolveConnectPlanManage,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { BillingOffer, BillingPlan } from "@t3tools/contracts/bottega";
import { useGT, part, plural } from "gt-react";
import { ChevronLeftIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "~/components/ui/button";
import { DialogHeader, DialogPanel, DialogTitle } from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { useConnectPlanText } from "./connectPlanText";
import type { ConnectCheckout } from "./useConnectPlan";

/** A quiet text link that is a real button: orders, the way to the renewal, the plan change. */
function TextLink({
  onClick,
  disabled = false,
  className,
  children,
  ref,
}: {
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly children: React.ReactNode;
  readonly ref?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-3 hover:decoration-foreground disabled:no-underline disabled:opacity-60",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function ConnectPlanManageContent({
  plan,
  checkout,
  onBuy,
  thisComputerOff = false,
  page,
  onPage,
  renewAs,
  onRenewAs,
}: {
  readonly plan: ConnectPlan;
  readonly checkout: ConnectCheckout;
  readonly onBuy: (offer: BillingOffer) => void;
  /** True when this computer's remote control is off or paused: the upgrade turns it on. */
  readonly thisComputerOff?: boolean;
  /**
   * The page and the plan the renewal is written for live in the parent: the keep step
   * covers this content, and Back from it returns to the same renewal, not a fresh one.
   */
  readonly page: "plan" | "renew" | null;
  readonly onPage: (page: "plan" | "renew" | null) => void;
  readonly renewAs: BillingPlan | null;
  readonly onRenewAs: (plan: BillingPlan | null) => void;
}) {
  const gt = useGT();
  const text = useConnectPlanText();
  // The minute clock, the same the reading uses: the days left agree with the account card.
  const now = Date.parse(`${useNowMinute()}Z`);
  const manage = resolveConnectPlanManage({ plan, now });
  const backRef = useRef<HTMLButtonElement>(null);
  const renewLinkRef = useRef<HTMLButtonElement>(null);
  const shown = manage === null ? null : (page ?? manage.opensOn);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps DOM focus in step with the page the user chose
  useEffect(() => {
    if (page === "renew") backRef.current?.focus();
    if (page === "plan") renewLinkRef.current?.focus();
  }, [page]);
  if (manage === null) return null;
  const { current, validUntil, daysLeft, expiring, upgrade, renewal, yearly } = manage;
  const name = CONNECT_PLAN_NAMES[current];
  const busy = checkout.opening !== null;
  const computersShort = (name_: BillingPlan) =>
    name_ === "basic" ? gt`1 computer` : gt`3 computers`;
  const dateOf = (time: number) => text.validUntil(time);

  const head = (
    <DialogHeader>
      <DialogTitle className="sr-only">{gt`Your plan`}</DialogTitle>
      <p aria-hidden="true" className="text-sm text-muted-foreground">
        {gt`Your plan`}
      </p>
      <div className="flex items-baseline gap-2.5">
        <span className="text-2xl font-semibold tracking-tight text-foreground">{name}</span>
        {validUntil === null ? null : expiring && daysLeft !== null ? (
          <span className="font-medium text-warning-foreground">
            {gt`${plural(
              { days: daysLeft },
              {
                one: part`${{ days: daysLeft }} day left`,
                other: part`${{ days: daysLeft }} days left`,
              },
            )} · ends ${{ date: dateOf(validUntil) }}`}
          </span>
        ) : (
          <span>{gt`valid until ${{ date: dateOf(validUntil) }}`}</span>
        )}
      </div>
    </DialogHeader>
  );

  const ordersLink = (
    <TextLink disabled={busy} onClick={() => void checkout.openOrders()}>
      {checkout.opening === "orders" ? <Spinner /> : null}
      {gt`Orders and receipts`}
    </TextLink>
  );

  if (shown === "plan") {
    const basic = yearly.basic;
    const pro = yearly.pro;
    // The upgrade sells at its own price also when a yearly offer is missing; a column
    // without one then has no yearly price.
    const compares = upgrade !== null;
    return (
      <>
        {head}
        <DialogPanel scrollFade={false}>
          {compares ? (
            <>
              <div className="mt-1 grid gap-2.5 sm:grid-cols-2">
                <div className="flex flex-col rounded-xl border border-border bg-muted/30 p-3.5">
                  <p className="text-sm font-medium text-foreground">{CONNECT_PLAN_NAMES.basic}</p>
                  {basic !== null ? (
                    <p className="mt-1.5 flex items-baseline gap-1 text-xl font-semibold tracking-tight text-foreground tabular-nums">
                      {text.price(basic)}
                      <span className="text-xs font-normal text-muted-foreground">
                        {gt({ context: "after a yearly price" })`/ year`}
                      </span>
                    </p>
                  ) : null}
                  <p className="mt-0.5 mb-3.5 flex-1 text-xs leading-relaxed text-muted-foreground">
                    {text.includes("basic")}
                  </p>
                  <Button variant="outline" disabled className="w-full">
                    {gt`Current plan`}
                  </Button>
                </div>
                <div className="flex flex-col rounded-xl border border-border p-3.5">
                  <p className="text-sm font-medium text-foreground">{CONNECT_PLAN_NAMES.pro}</p>
                  {pro !== null ? (
                    <p className="mt-1.5 flex items-baseline gap-1 text-xl font-semibold tracking-tight text-foreground tabular-nums">
                      {text.price(pro)}
                      <span className="text-xs font-normal text-muted-foreground">
                        {gt({ context: "after a yearly price" })`/ year`}
                      </span>
                    </p>
                  ) : null}
                  <p className="mt-0.5 mb-3.5 flex-1 text-xs leading-relaxed text-muted-foreground">
                    {gt`${{ includes: text.includes("pro") }} It starts when you pay. The valid-until date stays the same.`}
                    {thisComputerOff ? (
                      <> {gt`This computer also turns remote control on.`}</>
                    ) : null}
                  </p>
                  <Button
                    className="w-full"
                    disabled={!checkout.canBuy}
                    onClick={() => onBuy("upgrade-pro")}
                  >
                    {checkout.opening === "upgrade-pro" ? <Spinner /> : null}
                    {gt`Upgrade · pay ${{ price: text.price(upgrade) }} more`}
                  </Button>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{text.terms}</p>
            </>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {text.includes(current)}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {ordersLink}
            {renewal !== null ? (
              <TextLink ref={renewLinkRef} disabled={busy} onClick={() => onPage("renew")}>
                {gt`Renew`}
              </TextLink>
            ) : null}
          </div>
        </DialogPanel>
      </>
    );
  }

  // Page 2: the renewal. The plan it renews is the current one, or the one quieter change a
  // Pro plan offers.
  const renewPlan = renewAs ?? current;
  const renewOffer =
    renewal === null
      ? null
      : renewPlan === current
        ? renewal.offer
        : (renewal.alternative?.offer ?? null);
  const renewalEnd = planRenewalEnd(plan.validUntil);
  const alternative = renewal?.alternative ?? null;
  const switched = renewPlan !== current;
  const untilPart = (time: number | null) =>
    time === null ? null : gt`until ${{ date: dateOf(time) }}`;
  return (
    <>
      <DialogHeader>
        <div className="flex items-center gap-2">
          <button
            ref={backRef}
            type="button"
            aria-label={gt`Back`}
            onClick={() => {
              onRenewAs(null);
              onPage("plan");
            }}
            className="-ml-1 rounded-md p-1 text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon aria-hidden="true" className="size-5" />
          </button>
          <DialogTitle>{gt`Renew`}</DialogTitle>
        </div>
      </DialogHeader>
      <DialogPanel scrollFade={false}>
        <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-1">
          <div className="flex items-center justify-between gap-4 py-2.5">
            <span className="text-xs text-muted-foreground">{gt`Plan`}</span>
            <span className="text-sm font-medium text-foreground">
              {CONNECT_PLAN_NAMES[renewPlan]} · {computersShort(renewPlan)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border/70 py-2.5">
            <span className="text-xs text-muted-foreground">{gt`Valid now`}</span>
            <span className="text-sm font-medium text-foreground">
              {switched && validUntil !== null
                ? gt`${{ plan: CONNECT_PLAN_NAMES[current] }}, until ${{ date: dateOf(validUntil) }}`
                : untilPart(validUntil)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border/70 py-2.5">
            <span className="text-xs text-muted-foreground">{gt`After renewal`}</span>
            <span className="text-sm font-medium text-foreground">
              {switched && renewalEnd !== null
                ? gt`${{ plan: CONNECT_PLAN_NAMES[renewPlan] }}, until ${{ date: dateOf(renewalEnd) }}`
                : untilPart(renewalEnd)}
            </span>
          </div>
        </div>
        {switched && validUntil !== null ? (
          <p className="mt-2.5 px-0.5 text-xs font-medium text-warning-foreground">
            {gt`From ${{ date: dateOf(validUntil) }}, only 1 computer can have remote control on.`}
          </p>
        ) : null}
        {renewOffer !== null ? (
          alternative !== null ? (
            // Row-reverse with wrap: side by side the view-only choice is on the left; stacked, the primary button is first.
            <div className="mt-3.5 flex flex-row-reverse flex-wrap gap-2.5">
              <Button
                className="min-w-28 flex-1"
                disabled={!checkout.canBuy}
                onClick={() => onBuy(renewPlan)}
              >
                {checkout.opening === renewPlan ? <Spinner /> : null}
                {gt`Renew ${{ plan: CONNECT_PLAN_NAMES[renewPlan] }} · ${{ price: text.price(renewOffer) }}`}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => onRenewAs(switched ? null : alternative.plan)}
              >
                {switched ? gt`Stay with Pro` : gt`Use Basic`}
              </Button>
            </div>
          ) : (
            <Button
              className="mt-3.5 w-full"
              disabled={!checkout.canBuy}
              onClick={() => onBuy(renewPlan)}
            >
              {checkout.opening === renewPlan ? <Spinner /> : null}
              {gt`Renew ${{ plan: CONNECT_PLAN_NAMES[renewPlan] }} · ${{ price: text.price(renewOffer) }}`}
            </Button>
          )
        ) : null}
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{text.terms}</p>
      </DialogPanel>
    </>
  );
}
