/**
 * [INPUT]: The plan model of packages/client-runtime and the app's language, which also formats the prices and the dates.
 * [OUTPUT]: useConnectPlanText: the words of the account card's plan line, of its short form for the settings sidebar, of its button, of a price, and of what a plan gives. One place, so the Connect page, the settings sidebar and the dialogs say the same.
 * [POS]: Bottega Connect billing: the copy of the plan screens (design rule: "plan", "computer", "remote control", "valid until").
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  CONNECT_PLAN_NAMES,
  CONNECT_SUPPORT_EMAIL,
  type ConnectPlanAction,
  type ConnectPlanLine,
  formatPlanPrice,
} from "@t3tools/client-runtime/bottega/connect-plan";
import { BOTTEGA_CONNECT_NAME } from "@t3tools/shared/bottega/brand";
import type { BillingOfferView, BillingPlan } from "@t3tools/contracts/bottega";
import { part, plural, useGT, useLocale } from "gt-react";

import { formatPlanDate, formatPlanDay } from "./connectPlan.logic";

export function useConnectPlanText() {
  const gt = useGT();
  const locale = useLocale();
  const product = BOTTEGA_CONNECT_NAME;

  const line = (value: ConnectPlanLine): string => {
    switch (value.kind) {
      case "trial": {
        if (value.endsAt === null || value.daysLeft === null) return gt`Trial`;
        const date = formatPlanDay(value.endsAt, locale);
        const days = value.daysLeft;
        return days === 0
          ? gt`Trial · ends today`
          : gt`Trial · ${plural(
              { days },
              { one: part`${{ days }} day left`, other: part`${{ days }} days left` },
            )} · until ${{ date }}`;
      }
      case "paid": {
        const plan = CONNECT_PLAN_NAMES[value.plan];
        const date = value.validUntil === null ? null : formatPlanDate(value.validUntil);
        return date === null
          ? `${product} · ${plan}`
          : gt`${{ product }} · ${{ plan }} · valid until ${{ date }}`;
      }
      case "paid-expiring": {
        const plan = CONNECT_PLAN_NAMES[value.plan];
        const days = value.daysLeft;
        return days === 0
          ? gt`${{ product }} · ${{ plan }} · expires today`
          : gt`${{ product }} · ${{ plan }} · ${plural(
              { days },
              { one: part`expires in ${{ days }} day`, other: part`expires in ${{ days }} days` },
            )}`;
      }
      case "trial-ending": {
        const days = value.daysLeft;
        return days === 0
          ? gt`Your trial ends today. Remote control is paused after that.`
          : gt`${plural(
              { days },
              {
                one: part`Your trial ends in ${{ days }} day.`,
                other: part`Your trial ends in ${{ days }} days.`,
              },
            )} Remote control is paused after that.`;
      }
      case "trial-ended":
        return gt`Your trial has ended and remote control is paused. It comes back by itself after you buy a plan.`;
      case "plan-ended":
        return gt`Your plan has ended and remote control is paused. It comes back by itself after you renew.`;
      case "confirming-payment":
        return gt`Confirming your payment. This usually takes a few minutes.`;
      case "payment-unconfirmed":
        return gt`Your payment is not confirmed yet. Do not buy again; write to ${{ email: CONNECT_SUPPORT_EMAIL }}.`;
      case "payment-review":
        return gt`We are checking this payment. Do not buy again; write to ${{ email: CONNECT_SUPPORT_EMAIL }}.`;
    }
  };

  /** The same state in a few words, for the settings sidebar's card: it never truncates. */
  const shortLine = (value: ConnectPlanLine): string => {
    switch (value.kind) {
      case "trial": {
        const days = value.daysLeft;
        if (days === null) return gt`Trial`;
        return days === 0
          ? gt`Trial · ends today`
          : gt`Trial · ${plural(
              { days },
              { one: part`${{ days }} day left`, other: part`${{ days }} days left` },
            )}`;
      }
      case "paid": {
        const plan = CONNECT_PLAN_NAMES[value.plan];
        return value.validUntil === null
          ? plan
          : gt`${{ plan }} · until ${{ date: formatPlanDate(value.validUntil) }}`;
      }
      case "paid-expiring": {
        const plan = CONNECT_PLAN_NAMES[value.plan];
        const days = value.daysLeft;
        return days === 0
          ? gt`${{ plan }} · ends today`
          : gt`${{ plan }} · ${plural(
              { days },
              { one: part`${{ days }} day left`, other: part`${{ days }} days left` },
            )}`;
      }
      case "trial-ending": {
        const days = value.daysLeft;
        return days === 0
          ? gt`Trial · ends today`
          : gt`Trial · ${plural(
              { days },
              { one: part`${{ days }} day left`, other: part`${{ days }} days left` },
            )}`;
      }
      case "trial-ended":
        return gt`Trial ended`;
      case "plan-ended":
        return gt`Plan ended`;
      case "confirming-payment":
        return gt`Confirming payment`;
      case "payment-unconfirmed":
        return gt`Payment not confirmed`;
      case "payment-review":
        return gt`Checking payment`;
    }
  };

  const action = (value: ConnectPlanAction): string => {
    switch (value) {
      case "view-plans":
        return gt`View plans`;
      case "manage":
        return gt({ context: "button, opens the dialog of the account's paid plan" })`Manage`;
      case "renew":
        return gt({ context: "button, buys one more year of the plan" })`Renew`;
      case "orders":
        return gt({ context: "button, opens the page with the account's orders" })`Orders`;
    }
  };

  /** An offer's price, in the app's language. */
  const price = (offer: Pick<BillingOfferView, "currency" | "amountMinor">): string =>
    formatPlanPrice(offer, locale);

  /** What a plan gives, in one line. */
  const includes = (plan: BillingPlan): string =>
    plan === "basic" ? gt`1 computer with remote control` : gt`3 computers with remote control`;

  /** The line under every way to buy: what kind of payment it is. */
  const terms = gt`One-time payment. It does not renew by itself. No refunds after purchase. Prices exclude tax.`;

  return { line, shortLine, action, price, includes, terms, validUntil: formatPlanDate };
}
