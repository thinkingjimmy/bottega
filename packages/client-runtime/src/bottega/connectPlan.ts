/**
 * [INPUT]: The relay's answer about an account's plan, the purchase this client waits for, and the time.
 * [OUTPUT]: What a screen says about the plan, without words: the account card's line and its action, the days left, the notice that is due, the offers a client can show, what the dialog of a paid plan recommends, the computers of the keep step, a formatted price, the lowest yearly price, and the sign-in page's trial line.
 * [POS]: Pure model of Bottega Connect's plan in the clients. connectPlanWatch.ts keeps the state it reads, connectPurchaseFlow.ts runs a purchase over it, and the Connect page of the web client renders it.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  BillingOffer,
  BillingOfferView,
  BillingPlan,
  RelayClientPlanResponse,
  RelayPlanComputer,
  RelayPublicOffersResponse,
} from "@t3tools/contracts/bottega";

/** The relay's answer while it bills. */
export type ConnectPlan = Extract<RelayClientPlanResponse, { readonly billing: "on" }>;

/** Product names: the same in every language. */
export const CONNECT_PLAN_NAMES: Record<BillingPlan, string> = { basic: "Basic", pro: "Pro" };
export const CONNECT_SUPPORT_EMAIL = "support@getbottega.app";

/** A paid plan with this many days left, or fewer, offers "Renew" instead of "Manage". */
const PLAN_EXPIRING_DAYS = 7;
/** A trial with this many days left, or fewer, shows its notice. */
const TRIAL_NOTICE_DAYS = 2;
/** How long a payment may stay unconfirmed before the user is told to write to support. */
export const PAYMENT_CONFIRMATION_WINDOW_MS = 60 * 60_000;

const DAY_MS = 24 * 60 * 60_000;

/** A purchase return nobody has claimed is dropped a day after it arrived. */
export const PURCHASE_RETURN_KEPT_MS = DAY_MS;

/** The purchase the buyer came back from, and when. */
export interface PendingPlanPurchase {
  readonly purchaseId: string;
  readonly since: number;
  /**
   * Set when the relay recorded the purchase for a check instead of giving the plan.
   * `atVersion` is the plan's version from before the status request: what the check's
   * answer speaks for. A newer version means the check ended meanwhile and is asked again.
   */
  readonly review?: { readonly atVersion: number };
}

const startOfLocalDay = (time: number) => {
  // oxlint-disable-next-line effecttsgo/global-date -- the device's local calendar, outside any Effect.
  const date = new Date(time);
  // oxlint-disable-next-line effecttsgo/global-date -- the device's local calendar, outside any Effect.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

/**
 * Days until `until` as a calendar counts them in this device's time zone, so the number
 * agrees with the date beside it: 0 is today, 1 is tomorrow. Null when `until` has passed:
 * a moment that is over does not read "today".
 */
function planDaysLeft(until: number, now: number): number | null {
  if (until <= now) return null;
  // Rounded: a day with a clock change is 23 or 25 hours long.
  return Math.round((startOfLocalDay(until) - startOfLocalDay(now)) / DAY_MS);
}

const parseTime = (iso: string | null): number | null => {
  if (iso === null) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : time;
};

/** When the plan ends by time alone: the trial's end, or the paid time's. Null when the answer names none. */
export function planEndsAt(plan: Pick<ConnectPlan, "status" | "trialEndsAt" | "validUntil">) {
  if (plan.status === "trial") return parseTime(plan.trialEndsAt);
  return plan.status === "paid" ? parseTime(plan.validUntil) : null;
}

/**
 * The status at `now`. An answer that was read before the plan's end still says "trial" or
 * "paid" after it; the end has come all the same.
 */
export function connectPlanStatusAt(plan: ConnectPlan, now: number): ConnectPlan["status"] {
  const endsAt = planEndsAt(plan);
  return endsAt !== null && endsAt <= now ? "expired" : plan.status;
}

/**
 * "confirming": the buyer came back and the purchase is not recorded yet. "unconfirmed":
 * still not after an hour. "review": the relay recorded it for a check, so it gives no plan
 * yet. The reading follows the purchase, never the account's status: an account is "paid"
 * before and after a renewal.
 */
type PaymentWait = "confirming" | "unconfirmed" | "review";

function paymentWait(purchase: PendingPlanPurchase | null, now: number): PaymentWait | null {
  if (purchase === null) return null;
  if (purchase.review !== undefined) return "review";
  return now - purchase.since >= PAYMENT_CONFIRMATION_WINDOW_MS ? "unconfirmed" : "confirming";
}

export type ConnectPlanLine =
  /** `endsAt` is null when the relay gave no end. */
  | { readonly kind: "trial"; readonly daysLeft: number | null; readonly endsAt: number | null }
  /** The trial's last days: the line warns that remote control is paused after them. */
  | { readonly kind: "trial-ending"; readonly daysLeft: number; readonly endsAt: number }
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
  | { readonly kind: "payment-unconfirmed" }
  | { readonly kind: "payment-review" };

/** True for the lines that tell the buyer what to do about a payment. */
export const isPaymentLine = (line: ConnectPlanLine): boolean =>
  line.kind === "confirming-payment" ||
  line.kind === "payment-unconfirmed" ||
  line.kind === "payment-review";

/** "view-plans" and "renew" lead to a purchase; "orders" is all a waiting payment offers. */
export type ConnectPlanAction = "view-plans" | "manage" | "renew" | "orders";

export interface ConnectPlanSummary {
  readonly line: ConnectPlanLine;
  readonly action: ConnectPlanAction;
}

const PAYMENT_LINES = {
  confirming: "confirming-payment",
  unconfirmed: "payment-unconfirmed",
  review: "payment-review",
} as const;

/**
 * The second line of the account card and its button. Null for an account that has not
 * started: it shows nothing about plans. A payment that waits takes the line and leaves no
 * way to buy again.
 */
export function resolveConnectPlanSummary(input: {
  readonly plan: ConnectPlan;
  readonly now: number;
  readonly purchase: PendingPlanPurchase | null;
}): ConnectPlanSummary | null {
  const { plan, now } = input;
  if (plan.status === "none") return null;
  const payment = paymentWait(input.purchase, now);
  if (payment !== null) return { line: { kind: PAYMENT_LINES[payment] }, action: "orders" };
  switch (connectPlanStatusAt(plan, now)) {
    case "trial": {
      const endsAt = parseTime(plan.trialEndsAt);
      const daysLeft = endsAt === null ? null : planDaysLeft(endsAt, now);
      return {
        line:
          endsAt !== null && daysLeft !== null && daysLeft <= TRIAL_NOTICE_DAYS
            ? { kind: "trial-ending", daysLeft, endsAt }
            : { kind: "trial", daysLeft, endsAt },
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
    default: {
      // The clock crossed the end of an answer that still says what it was: that answer knows
      // what ended, and the timestamps of an expired answer are never asked. `plan` and
      // `validUntil` say nothing either: an ended account reads null for both.
      if (plan.status === "paid") {
        return { line: { kind: "plan-ended" }, action: "renew" };
      }
      if (plan.status === "trial") {
        return { line: { kind: "trial-ended" }, action: "view-plans" };
      }
      // The service's own "expired": what ended is read from the times it sends. An account
      // that had a paid plan has no trial's end, or its plan outlived it — the trial ends at
      // the first payment, so even a payment that was voided the same day leaves the void's
      // later time in `expiredAt`, and the plan is what ended.
      const trialEnd = parseTime(plan.trialEndsAt);
      const expired = parseTime(plan.expiredAt);
      const hadPaid = trialEnd === null || (expired !== null && expired > trialEnd);
      return {
        line: { kind: hadPaid ? "plan-ended" : "trial-ended" },
        action: hadPaid ? "renew" : "view-plans",
      };
    }
  }
}

/** The plan of a paid account. An answer without its name is read from the computers it allows. */
export function paidPlanOf(plan: Pick<ConnectPlan, "plan" | "limit">): BillingPlan {
  return plan.plan ?? (plan.limit > 1 ? "pro" : "basic");
}

/** Remote control of every computer is paused: the plan has ended. */
export const isConnectPlanPaused = (plan: ConnectPlan | null): boolean =>
  plan?.status === "expired";

/**
 * True when a screen that shows this computer tells its server to check the plan now: the
 * computer is paused and may come back, or the plan has ended and the computer may not have
 * heard of it yet.
 */
export const isHostPlanCheckDue = (input: {
  readonly thisComputerPaused: boolean;
  readonly plan: ConnectPlan | null;
}): boolean => input.thisComputerPaused || isConnectPlanPaused(input.plan);

/** A currency code as `Intl` takes it, or null when the relay sent something else. */
function usableCurrency(currency: string): string | null {
  const code = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  try {
    // `Intl` throws for a code it cannot write a price in.
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions()
      .currency === code
      ? code
      : null;
  } catch {
    return null;
  }
}

/**
 * The offers a client can show: the currency code in one form, and no offer whose currency
 * or amount cannot be written as a price. The wire takes any text for a currency.
 */
function usablePlanOffers(
  offers: ReadonlyArray<BillingOfferView>,
): ReadonlyArray<BillingOfferView> {
  return offers.flatMap((offer) => {
    const currency = usableCurrency(offer.currency);
    return currency !== null && Number.isSafeInteger(offer.amountMinor) && offer.amountMinor >= 0
      ? [{ ...offer, currency }]
      : [];
  });
}

export function findPlanOffer(
  plan: Pick<ConnectPlan, "offers">,
  offer: BillingOffer,
): BillingOfferView | null {
  return usablePlanOffers(plan.offers).find((candidate) => candidate.offer === offer) ?? null;
}

const YEARLY_PLANS = ["basic", "pro"] as const satisfies ReadonlyArray<BillingPlan>;

/** The plans a year of which can be bought now, in the order a screen lists them. */
export function yearlyPlanOffers(
  plan: Pick<ConnectPlan, "offers">,
): ReadonlyArray<{ readonly plan: BillingPlan; readonly offer: BillingOfferView }> {
  return YEARLY_PLANS.flatMap((name) => {
    const offer = findPlanOffer(plan, name);
    return offer === null ? [] : [{ plan: name, offer }];
  });
}

/** What the dialog of a paid plan shows, decided without words. */
export interface ConnectPlanManage {
  readonly current: BillingPlan;
  readonly validUntil: number | null;
  /** Days left when the end is within the same days the summary uses; the head warns then. */
  readonly daysLeft: number | null;
  readonly expiring: boolean;
  /** The dialog opens on the renewal page in the plan's last days, else on the plan page. */
  readonly opensOn: "plan" | "renew";
  /**
   * Page 1 compares the plans and sells the upgrade at this price. Null without the offer,
   * and for Pro: nothing is above it.
   */
  readonly upgrade: BillingOfferView | null;
  /**
   * The renewal of the current plan: its offer, and the one quieter choice a Pro plan has.
   * Null when the relay offers no year of the current plan; the way to the renewal is not
   * shown then.
   */
  readonly renewal: {
    readonly plan: BillingPlan;
    readonly offer: BillingOfferView;
    readonly alternative: { readonly plan: BillingPlan; readonly offer: BillingOfferView } | null;
  } | null;
  /** The yearly offer of each plan page 1 prices its column with, null when unusable or absent. */
  readonly yearly: {
    readonly basic: BillingOfferView | null;
    readonly pro: BillingOfferView | null;
  };
}

/**
 * What the dialog of a paid plan recommends: the upgrade sale of page 1, and the renewal
 * as a page of its own, which the dialog opens on in the plan's last days. Only Pro offers
 * the change to Basic; the upgrade of a Basic plan covers the renewed year already.
 */
export function resolveConnectPlanManage(input: {
  readonly plan: ConnectPlan;
  readonly now: number;
}): ConnectPlanManage | null {
  const { plan, now } = input;
  if (plan.status !== "paid") return null;
  const current = paidPlanOf(plan);
  const validUntil = parseTime(plan.validUntil);
  const daysLeft = validUntil === null ? null : planDaysLeft(validUntil, now);
  const expiring = validUntil !== null && daysLeft !== null && daysLeft <= PLAN_EXPIRING_DAYS;
  const upgrade = current === "basic" ? findPlanOffer(plan, "upgrade-pro") : null;
  const own = findPlanOffer(plan, current);
  const other = current === "pro" ? findPlanOffer(plan, "basic") : null;
  return {
    current,
    validUntil,
    daysLeft,
    expiring,
    // A renewal page without a yearly offer has nothing to press: stay on the plan page.
    opensOn: expiring && own !== null ? "renew" : "plan",
    upgrade,
    renewal:
      own === null
        ? null
        : {
            plan: current,
            offer: own,
            alternative: other === null ? null : { plan: "basic", offer: other },
          },
    yearly: { basic: findPlanOffer(plan, "basic"), pro: findPlanOffer(plan, "pro") },
  };
}

/**
 * The end of the renewed year: the same UTC moment one calendar year later, as the billing
 * service counts it. 29 February becomes 28 February. Null when the answer names no end.
 */
export function planRenewalEnd(validUntil: string | null): number | null {
  const time = parseTime(validUntil);
  if (time === null) return null;
  // oxlint-disable-next-line effecttsgo/global-date -- one moment in UTC, outside any Effect.
  const date = new Date(time);
  const renewed = Date.UTC(
    date.getUTCFullYear() + 1,
    date.getUTCMonth(),
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
  // Only a 29th of February can land in the next month: then the year ends on the 28th.
  // oxlint-disable-next-line effecttsgo/global-date -- one moment in UTC, outside any Effect.
  return new Date(renewed).getUTCMonth() !== date.getUTCMonth() ? renewed - DAY_MS : renewed;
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
 * amount has no decimals: "12", not "12.00". The offer is one of `usablePlanOffers`.
 */
export function formatPlanPrice(
  price: Pick<BillingOfferView, "currency" | "amountMinor">,
  locale: string | undefined,
): string {
  const currency = price.currency.trim().toUpperCase();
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
  return yearlyPlanOffers({ offers }).reduce<BillingOfferView | null>(
    (lowest, { offer }) =>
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
