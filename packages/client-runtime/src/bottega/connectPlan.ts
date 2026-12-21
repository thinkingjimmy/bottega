/**
 * [INPUT]: The relay's answer about an account's plan, the purchase this client waits for, and the time.
 * [OUTPUT]: What a screen says about the plan, without words: the account card's line and its action, the days left, the notice that is due, the computers of the keep step, a formatted price, the lowest yearly price, and the sign-in page's trial line.
 * [POS]: Pure model of Bottega Connect's plan in the clients. connectPlanWatch.ts keeps the state it reads; the Connect page of the web client renders it.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  BillingOffer,
  BillingOfferView,
  BillingPlan,
  EnvironmentId,
  RelayClientPlanResponse,
  RelayPlanComputer,
  RelayPublicOffersResponse,
} from "@t3tools/contracts";

/** The relay's answer while it bills. */
export type ConnectPlan = Extract<RelayClientPlanResponse, { readonly billing: "on" }>;

/** Product names: the same in every language. */
export const CONNECT_PLAN_NAMES: Record<BillingPlan, string> = { basic: "Basic", pro: "Pro" };
export const CONNECT_SUPPORT_EMAIL = "support@getbottega.app";

/** A paid plan with this many days left, or fewer, offers "Renew" instead of "Manage". */
const PLAN_EXPIRING_DAYS = 30;
/** A trial with this many days left, or fewer, shows its notice. */
const TRIAL_NOTICE_DAYS = 2;
/** How long a payment may stay unconfirmed before the user is told to write to support. */
export const PAYMENT_CONFIRMATION_WINDOW_MS = 60 * 60_000;

const DAY_MS = 24 * 60 * 60_000;

/** The purchase the buyer came back from, and when. */
export interface PendingPlanPurchase {
  readonly purchaseId: string;
  readonly since: number;
}

const startOfLocalDay = (time: number) => {
  // oxlint-disable-next-line effecttsgo/global-date -- the device's local calendar, outside any Effect.
  const date = new Date(time);
  // oxlint-disable-next-line effecttsgo/global-date -- the device's local calendar, outside any Effect.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

/**
 * Days until `until` as a calendar counts them in this device's time zone, so the number
 * agrees with the date beside it: 0 is today, 1 is tomorrow. Never negative.
 */
function planDaysLeft(until: number, now: number): number {
  // Rounded: a day with a clock change is 23 or 25 hours long.
  return Math.max(0, Math.round((startOfLocalDay(until) - startOfLocalDay(now)) / DAY_MS));
}

const parseTime = (iso: string | null): number | null => {
  if (iso === null) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : time;
};

/**
 * "confirming": the buyer came back and the purchase is not recorded yet. "unconfirmed":
 * still not after an hour. The reading follows the purchase, never the account's status:
 * an account is "paid" before and after a renewal.
 */
export type PaymentConfirmation = "confirming" | "unconfirmed";

function paymentConfirmation(
  purchase: PendingPlanPurchase | null,
  now: number,
): PaymentConfirmation | null {
  if (purchase === null) return null;
  return now - purchase.since >= PAYMENT_CONFIRMATION_WINDOW_MS ? "unconfirmed" : "confirming";
}

export type ConnectPlanLine =
  /** `endsAt` is null when the relay gave no end. */
  | { readonly kind: "trial"; readonly daysLeft: number | null; readonly endsAt: number | null }
  | { readonly kind: "paid"; readonly plan: BillingPlan; readonly validUntil: number | null }
  | {
      readonly kind: "paid-expiring";
      readonly plan: BillingPlan;
      readonly daysLeft: number;
      readonly validUntil: number;
    }
  | { readonly kind: "trial-ended" }
  | { readonly kind: "plan-ended" }
  | { readonly kind: "confirming-payment" }
  | { readonly kind: "payment-unconfirmed" };

/** "view-plans" and "renew" lead to a purchase; "orders" is all a waiting payment offers. */
export type ConnectPlanAction = "view-plans" | "manage" | "renew" | "orders";

export interface ConnectPlanSummary {
  readonly line: ConnectPlanLine;
  readonly action: ConnectPlanAction;
}

/**
 * The second line of the account card and its button. Null for an account that has not
 * started: it shows nothing about plans. A payment that waits for its confirmation takes the
 * line and leaves no way to buy again.
 */
export function resolveConnectPlanSummary(input: {
  readonly plan: ConnectPlan;
  readonly now: number;
  readonly purchase: PendingPlanPurchase | null;
}): ConnectPlanSummary | null {
  const { plan, now } = input;
  if (plan.status === "none") return null;
  const payment = paymentConfirmation(input.purchase, now);
  if (payment !== null) {
    return {
      line: { kind: payment === "confirming" ? "confirming-payment" : "payment-unconfirmed" },
      action: "orders",
    };
  }
  switch (plan.status) {
    case "trial": {
      const endsAt = parseTime(plan.trialEndsAt);
      return {
        line: {
          kind: "trial",
          daysLeft: endsAt === null ? null : planDaysLeft(endsAt, now),
          endsAt,
        },
        action: "view-plans",
      };
    }
    case "paid": {
      const validUntil = parseTime(plan.validUntil);
      const daysLeft = validUntil === null ? null : planDaysLeft(validUntil, now);
      const paidPlan = paidPlanOf(plan);
      return validUntil !== null && daysLeft !== null && daysLeft <= PLAN_EXPIRING_DAYS
        ? {
            line: { kind: "paid-expiring", plan: paidPlan, daysLeft, validUntil },
            action: "renew",
          }
        : { line: { kind: "paid", plan: paidPlan, validUntil }, action: "manage" };
    }
    case "expired":
      // An account that paid once had a plan; one that never did had only its trial.
      return {
        line: {
          kind: plan.plan !== null || plan.validUntil !== null ? "plan-ended" : "trial-ended",
        },
        action: "view-plans",
      };
  }
}

/** The plan of a paid account. An answer without its name is read from the computers it allows. */
export function paidPlanOf(plan: Pick<ConnectPlan, "plan" | "limit">): BillingPlan {
  return plan.plan ?? (plan.limit > 1 ? "pro" : "basic");
}

/** The notice at the top of the Connect page, when one is due. */
export type ConnectPlanNotice =
  | { readonly kind: "trial-ending"; readonly daysLeft: number }
  /** `canBuy` is false while a payment waits for its confirmation. */
  | { readonly kind: "paused"; readonly canBuy: boolean };

export function resolveConnectPlanNotice(input: {
  readonly plan: ConnectPlan;
  readonly now: number;
  readonly purchase: PendingPlanPurchase | null;
}): ConnectPlanNotice | null {
  const { plan, now } = input;
  const waiting = input.purchase !== null;
  if (plan.status === "expired") return { kind: "paused", canBuy: !waiting };
  if (plan.status !== "trial" || waiting) return null;
  const endsAt = parseTime(plan.trialEndsAt);
  if (endsAt === null) return null;
  const daysLeft = planDaysLeft(endsAt, now);
  return daysLeft <= TRIAL_NOTICE_DAYS ? { kind: "trial-ending", daysLeft } : null;
}

/** Remote control of every computer is paused: the plan has ended. */
export const isConnectPlanPaused = (plan: ConnectPlan | null): boolean =>
  plan?.status === "expired";

export function findPlanOffer(
  plan: Pick<ConnectPlan, "offers">,
  offer: BillingOffer,
): BillingOfferView | null {
  return plan.offers.find((candidate) => candidate.offer === offer) ?? null;
}

export interface KeepComputerStep {
  /** The computers with remote control on, in the relay's order. */
  readonly choices: ReadonlyArray<RelayPlanComputer>;
  /** This computer when it is one of them; else the user chooses. */
  readonly preselected: EnvironmentId | null;
  /**
   * True when the plan with one computer starts with the payment: the others are turned off
   * before the checkout opens. False for an account that still has paid time: its choice is
   * kept for the new year, and nothing changes before that.
   */
  readonly turnOffOthersNow: boolean;
}

/**
 * The step before the checkout of Basic while more than one computer has remote control
 * on. Null when the purchase needs no choice.
 */
export function resolveKeepComputerStep(input: {
  readonly offer: BillingOffer;
  readonly plan: Pick<ConnectPlan, "status" | "computersOn">;
  readonly thisEnvironmentId: EnvironmentId | null;
}): KeepComputerStep | null {
  const { computersOn, status } = input.plan;
  if (input.offer !== "basic" || computersOn.length <= 1) return null;
  return {
    choices: computersOn,
    preselected:
      computersOn.find((computer) => computer.environmentId === input.thisEnvironmentId)
        ?.environmentId ?? null,
    turnOffOthersNow: status !== "paid",
  };
}

/**
 * A price in the language of `locale`, from an amount in the currency's minor units. A whole
 * amount has no decimals: "$30", not "$30.00".
 */
export function formatPlanPrice(
  price: Pick<BillingOfferView, "currency" | "amountMinor">,
  locale: string | undefined,
): string {
  const currency = price.currency.toUpperCase();
  const digits =
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  const amount = price.amountMinor / 10 ** digits;
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : digits,
    maximumFractionDigits: whole ? 0 : digits,
  }).format(amount);
}

/** The cheaper of the yearly plans: the price "from" which a year can be bought. */
export function lowestYearlyOffer(
  offers: ReadonlyArray<BillingOfferView>,
): BillingOfferView | null {
  return offers
    .filter(({ offer }) => offer === "basic" || offer === "pro")
    .reduce<BillingOfferView | null>(
      (lowest, offer) =>
        lowest === null ||
        (offer.currency === lowest.currency && offer.amountMinor < lowest.amountMinor)
          ? offer
          : lowest,
      null,
    );
}

/**
 * What the sign-in page says about the trial. Null: nothing, because the relay does not
 * bill. `lowest` is null when the prices could not be read: the line then names only the
 * trial. An unanswered request says nothing about billing, so the line needs the relay's
 * last answer on this client to have said that it bills.
 */
export function resolveSignInPlanLine(input: {
  readonly answer: RelayPublicOffersResponse | null;
  readonly billingWasOn: boolean;
}): { readonly lowest: BillingOfferView | null } | null {
  if (input.answer === null) return input.billingWasOn ? { lowest: null } : null;
  if (input.answer.billing === "off") return null;
  return { lowest: lowestYearlyOffer(input.answer.offers) };
}
