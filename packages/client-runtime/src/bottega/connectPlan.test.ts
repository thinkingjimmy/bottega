/**
 * [INPUT]: Plan answers of the relay at chosen moments of this device's calendar, with invented prices.
 * [OUTPUT]: Checks what the screens say about a plan: the account card's line and button in each state and at each boundary (7 days, 2 days, today, after the end), the hour a payment may take and a payment held for a check, the notice that is due, the offers a client can show, the computers of the keep step, the price as written, and the sign-in page's line.
 * [POS]: Unit tests for connectPlan.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date -- The plan's days are days of the device's local calendar.
import { type BillingOfferView, EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  type ConnectPlan,
  findPlanOffer,
  formatPlanPrice,
  lowestYearlyOffer,
  PAYMENT_CONFIRMATION_WINDOW_MS,
  type PendingPlanPurchase,
  planRenewalEnd,
  resolveConnectPlanManage,
  resolveConnectPlanNotice,
  resolveConnectPlanSummary,
  resolveKeepComputerStep,
  resolveSignInPlanLine,
  yearlyPlanOffers,
} from "./connectPlan.ts";

/** A moment of the local calendar, so the days do not depend on the machine's time zone. */
const at = (month: number, day: number, hour = 10, year = 2026) =>
  new Date(year, month - 1, day, hour).getTime();
const iso = (time: number) => new Date(time).toISOString();

const NOW = at(12, 20);
// Invented amounts: the prices of the plans are the billing service's, not this repository's.
const offer = (
  name: BillingOfferView["offer"],
  amountMinor: number,
  currency = "USD",
): BillingOfferView => ({ offer: name, name, currency, amountMinor });
const BASIC = offer("basic", 1234);
const PRO = offer("pro", 5678);
const computer = (id: string, name: string) => ({ environmentId: EnvironmentId.make(id), name });

const plan = (overrides: Partial<ConnectPlan>): ConnectPlan => ({
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: null,
  validUntil: null,
  expiredAt: null,
  version: 1,
  computersOn: [],
  offers: [BASIC, PRO],
  ...overrides,
});

const summary = (
  overrides: Partial<ConnectPlan>,
  now = NOW,
  purchase: PendingPlanPurchase | null = null,
) => resolveConnectPlanSummary({ plan: plan(overrides), now, purchase });

describe("the account card's plan line", () => {
  it("says nothing for an account that has not started", () => {
    expect(summary({ status: "none" })).toBeNull();
  });

  it("counts a trial's days as the calendar does, down to its last day, and not past its end", () => {
    const trialEndsAt = iso(at(12, 25));
    const line = (now: number) => summary({ trialEndsAt }, now)?.line;

    expect(summary({ trialEndsAt })).toEqual({
      line: { kind: "trial", daysLeft: 5, endsAt: at(12, 25) },
      action: "view-plans",
    });
    // Late on the day before, the end is tomorrow; on the last day it is today, whatever the hour.
    expect(line(at(12, 24, 23))).toMatchObject({ daysLeft: 1 });
    expect(line(at(12, 25, 0))).toMatchObject({ daysLeft: 0 });
    expect(line(at(12, 25, 9))).toMatchObject({ daysLeft: 0 });
    // An answer that was read before the end still says "trial" after it. It has ended.
    expect(line(at(12, 25, 10))).toEqual({ kind: "trial-ended" });
    expect(line(at(12, 25, 11))).toEqual({ kind: "trial-ended" });
  });

  it("offers Manage for a paid plan and Renew from 7 days before its end", () => {
    const paid = {
      status: "paid",
      plan: "basic",
      limit: 1,
      validUntil: iso(at(12, 23, 10, 2027)),
    } as const;
    const on = (month: number, day: number, hour = 10) => summary(paid, at(month, day, hour, 2027));

    expect(summary(paid)).toEqual({
      line: { kind: "paid", plan: "basic", validUntil: at(12, 23, 10, 2027) },
      action: "manage",
    });
    // Day 8 is still Manage, day 7 is the first day of Renew.
    expect(on(12, 15)).toMatchObject({ line: { kind: "paid" }, action: "manage" });
    expect(on(12, 16)).toMatchObject({
      line: { kind: "paid-expiring", plan: "basic", daysLeft: 7 },
      action: "renew",
    });
    expect(on(12, 22)).toMatchObject({ line: { kind: "paid-expiring", daysLeft: 1 } });
    expect(on(12, 23, 9)).toMatchObject({ line: { kind: "paid-expiring", daysLeft: 0 } });
    expect(on(12, 23, 11)).toEqual({ line: { kind: "plan-ended" }, action: "view-plans" });
  });

  it("names what ended: the trial, or a plan that was paid for", () => {
    expect(summary({ status: "expired" })).toEqual({
      line: { kind: "trial-ended" },
      action: "view-plans",
    });
    expect(summary({ status: "expired", plan: "pro", validUntil: iso(at(12, 1)) })?.line.kind).toBe(
      "plan-ended",
    );
  });

  it("shows a waiting payment in place of every way to buy, and after an hour says so", () => {
    const since = at(12, 20, 9);
    const waiting = (overrides: Partial<ConnectPlan>, now: number) =>
      summary(overrides, now, { purchaseId: "purchase-1", since });

    expect(waiting({ trialEndsAt: iso(at(12, 25)) }, since + 1)).toEqual({
      line: { kind: "confirming-payment" },
      action: "orders",
    });
    // The account's status does not end the wait: a renewal is "paid" before and after.
    expect(waiting({ status: "paid", plan: "basic" }, since + 60_000)?.line.kind).toBe(
      "confirming-payment",
    );
    expect(waiting({ status: "expired" }, since + PAYMENT_CONFIRMATION_WINDOW_MS - 1)).toEqual({
      line: { kind: "confirming-payment" },
      action: "orders",
    });
    expect(waiting({ status: "expired" }, since + PAYMENT_CONFIRMATION_WINDOW_MS)).toEqual({
      line: { kind: "payment-unconfirmed" },
      action: "orders",
    });
  });

  it("keeps a payment that the relay holds for a check, however long it takes", () => {
    const held = { purchaseId: "purchase-1", since: NOW, review: { atVersion: 1 } };
    for (const now of [NOW, NOW + 3 * PAYMENT_CONFIRMATION_WINDOW_MS]) {
      expect(summary({ status: "expired" }, now, held)).toEqual({
        line: { kind: "payment-review" },
        action: "orders",
      });
    }
  });
});

describe("the Connect page's plan notice", () => {
  const notice = (overrides: Partial<ConnectPlan>, now = NOW, waiting = false) =>
    resolveConnectPlanNotice({
      plan: plan(overrides),
      now,
      purchase: waiting ? { purchaseId: "purchase-1", since: now } : null,
    });

  it("is due from two days before a trial ends, and not while a payment waits", () => {
    const trialEndsAt = iso(at(12, 25));
    expect(notice({ trialEndsAt }, at(12, 22))).toBeNull();
    expect(notice({ trialEndsAt }, at(12, 23))).toEqual({ kind: "trial-ending", daysLeft: 2 });
    expect(notice({ trialEndsAt }, at(12, 25, 8))).toEqual({ kind: "trial-ending", daysLeft: 0 });
    expect(notice({ trialEndsAt }, at(12, 23), true)).toBeNull();
    // A paid plan has its own reminders; they are not this notice.
    expect(notice({ status: "paid", plan: "pro", validUntil: iso(at(12, 21)) })).toBeNull();
  });

  it("says paused for an ended plan, without a way to buy while a payment waits", () => {
    expect(notice({ status: "expired" })).toEqual({ kind: "paused", canBuy: true });
    expect(notice({ status: "expired" }, NOW, true)).toEqual({ kind: "paused", canBuy: false });
    // The end has passed although the answer is older than it.
    expect(notice({ trialEndsAt: iso(at(12, 25)) }, at(12, 25, 12))).toEqual({
      kind: "paused",
      canBuy: true,
    });
  });
});

describe("the computer to keep", () => {
  const studio = computer("studio", "Studio Mac");
  const office = computer("office", "Office PC");
  const mini = computer("mini", "Mac mini");
  const step = (input: {
    readonly offer: "basic" | "pro" | "upgrade-pro";
    readonly status?: ConnectPlan["status"];
    readonly on: ConnectPlan["computersOn"];
    readonly here?: string | null;
  }) =>
    resolveKeepComputerStep({
      offer: input.offer,
      plan: { status: input.status ?? "trial", computersOn: input.on },
      thisEnvironmentId: input.here == null ? null : EnvironmentId.make(input.here),
    });

  it("is asked only for Basic with more than one computer on", () => {
    expect(step({ offer: "basic", on: [studio] })).toBeNull();
    expect(step({ offer: "basic", on: [] })).toBeNull();
    expect(step({ offer: "pro", on: [studio, office, mini] })).toBeNull();
    expect(step({ offer: "upgrade-pro", on: [studio, office] })).toBeNull();
  });

  it("offers every computer that is on, with this computer chosen when it is one of them", () => {
    expect(step({ offer: "basic", on: [studio, office, mini], here: "office" })).toEqual({
      choices: [studio, office, mini],
      preselected: "office",
      turnOffOthersNow: true,
    });
    // This computer is off, or the app has none: the user chooses.
    expect(step({ offer: "basic", on: [studio, mini], here: "office" })?.preselected).toBeNull();
    expect(step({ offer: "basic", on: [studio, mini] })?.preselected).toBeNull();
  });

  it("turns the others off now unless the account still has paid time", () => {
    const on = [studio, office];
    expect(step({ offer: "basic", status: "expired", on })?.turnOffOthersNow).toBe(true);
    // A Pro account that renews as Basic keeps all its computers until the new year starts.
    expect(step({ offer: "basic", status: "paid", on })?.turnOffOthersNow).toBe(false);
  });
});

describe("prices", () => {
  it("writes a whole amount without decimals, in the language asked for", () => {
    // Amounts of no plan: the formatter is checked on its own.
    expect(formatPlanPrice({ currency: "USD", amountMinor: 700 }, "en-US")).toBe("$7");
    expect(formatPlanPrice({ currency: "USD", amountMinor: 1050 }, "en-US")).toBe("$10.50");
    expect(formatPlanPrice({ currency: " usd ", amountMinor: 900 }, "zh")).toBe("US$9");
    // A currency without minor units is not divided by 100.
    expect(formatPlanPrice({ currency: "JPY", amountMinor: 4500 }, "en-US")).toBe("¥4,500");
    expect(formatPlanPrice({ currency: "EUR", amountMinor: 800 }, "de")).toBe("8\u00a0€");
  });

  it("shows an offer in one form of its currency, and leaves out one it cannot write", () => {
    const offers = [
      offer("basic", 1234, " usd "),
      offer("pro", 5678, "USD"),
      offer("upgrade-pro", 321, ""),
    ];
    expect(yearlyPlanOffers({ offers })).toEqual([
      { plan: "basic", offer: BASIC },
      { plan: "pro", offer: PRO },
    ]);
    expect(findPlanOffer({ offers }, "upgrade-pro")).toBeNull();
    for (const broken of [
      offer("basic", 1234, "dollars"),
      offer("basic", 1234, "ZZ1"),
      offer("basic", -1),
      offer("basic", 12.5),
      offer("basic", Number.NaN),
    ]) {
      expect(findPlanOffer({ offers: [broken] }, "basic"), JSON.stringify(broken)).toBeNull();
    }
  });

  it("takes the cheaper yearly plan as the price a year starts from, whatever the case of the code", () => {
    const upgrade = offer("upgrade-pro", 321);
    expect(lowestYearlyOffer([PRO, upgrade, BASIC])).toEqual(BASIC);
    expect(lowestYearlyOffer([offer("pro", 5678, "usd"), offer("basic", 1234, "USD")])).toEqual(
      BASIC,
    );
    expect(lowestYearlyOffer([offer("basic", 5678, "USD"), offer("pro", 1234, "usd")])).toEqual(
      offer("pro", 1234),
    );
    expect(lowestYearlyOffer([upgrade])).toBeNull();
  });

  it("names a price on the sign-in page only when the relay bills and gave one", () => {
    const offers = [BASIC, PRO];
    const line = (
      answer: Parameters<typeof resolveSignInPlanLine>[0]["answer"],
      billingWasOn = false,
    ) => resolveSignInPlanLine({ answer, billingWasOn });

    expect(line({ billing: "on", offers })).toEqual({ lowest: BASIC });
    expect(line({ billing: "on", offers: [] })).toEqual({ lowest: null });
    expect(line({ billing: "off", offers: [] }, true)).toBeNull();
    // No answer says nothing about billing: the trial is named only where the relay billed before.
    expect(line(null)).toBeNull();
    expect(line(null, true)).toEqual({ lowest: null });
  });
});

describe("resolveConnectPlanManage", () => {
  const UPGRADE = offer("upgrade-pro", 2345);
  const paid = (overrides: Partial<ConnectPlan>) =>
    plan({
      status: "paid",
      validUntil: iso(at(12, 20, 10, 2027)),
      ...overrides,
    });
  const manage = (overrides: Partial<ConnectPlan>, now = NOW) =>
    resolveConnectPlanManage({ plan: paid(overrides), now });

  it.each([
    {
      name: "Basic, day 8, with the upgrade offered: opens on the plan page and sells it",
      overrides: {
        plan: "basic" as const,
        limit: 1,
        validUntil: iso(at(12, 28, 10, 2026)),
        offers: [BASIC, PRO, UPGRADE],
      },
      opensOn: "plan",
      upgrade: UPGRADE,
      renewal: { plan: "basic", offer: BASIC, alternative: null },
    },
    {
      name: "Basic, day 7: opens on the renewal page",
      overrides: {
        plan: "basic" as const,
        limit: 1,
        validUntil: iso(at(12, 27, 10, 2026)),
        offers: [BASIC, PRO, UPGRADE],
      },
      opensOn: "renew",
      upgrade: UPGRADE,
      renewal: { plan: "basic", offer: BASIC, alternative: null },
    },
    {
      name: "Pro, day 8: no upgrade, and the renewal offers the change to Basic",
      overrides: {
        plan: "pro" as const,
        limit: 3,
        validUntil: iso(at(12, 28, 10, 2026)),
        offers: [BASIC, PRO, UPGRADE],
      },
      opensOn: "plan",
      upgrade: null,
      renewal: { plan: "pro", offer: PRO, alternative: { plan: "basic", offer: BASIC } },
    },
    {
      name: "Pro, day 7: opens on the renewal page",
      overrides: {
        plan: "pro" as const,
        limit: 3,
        validUntil: iso(at(12, 27, 10, 2026)),
        offers: [BASIC, PRO, UPGRADE],
      },
      opensOn: "renew",
      upgrade: null,
      renewal: { plan: "pro", offer: PRO, alternative: { plan: "basic", offer: BASIC } },
    },
    {
      name: "Basic without the upgrade offer: the plan page compares nothing",
      overrides: {
        plan: "basic" as const,
        limit: 1,
        validUntil: iso(at(12, 28, 10, 2026)),
      },
      opensOn: "plan",
      upgrade: null,
      renewal: { plan: "basic", offer: BASIC, alternative: null },
    },
    {
      name: "without a yearly offer of the current plan there is no renewal",
      overrides: {
        plan: "basic" as const,
        limit: 1,
        validUntil: iso(at(12, 27, 10, 2026)),
        offers: [PRO, UPGRADE],
      },
      opensOn: "plan",
      upgrade: UPGRADE,
      renewal: null,
    },
  ])("$name", ({ overrides, opensOn, upgrade, renewal }) => {
    const resolved = manage(overrides);
    expect(resolved?.opensOn).toBe(opensOn);
    expect(resolved?.upgrade).toEqual(upgrade);
    expect(resolved?.renewal).toEqual(renewal);
  });

  it("opens on the plan page when the renewal has no offer, though the plan expires", () => {
    const resolved = manage({
      plan: "basic" as const,
      limit: 1,
      validUntil: iso(at(12, 27, 10, 2026)),
      offers: [PRO, UPGRADE],
    });
    expect(resolved?.expiring).toBe(true);
    expect(resolved?.opensOn).toBe("plan");
  });

  it("prices nothing from an offer whose currency cannot be written", () => {
    const resolved = manage({
      plan: "pro" as const,
      limit: 3,
      validUntil: iso(at(12, 27, 10, 2026)),
      offers: [offer("pro", 5000, "not-a-currency"), offer("basic", 3000, "USD")],
    });
    expect(resolved?.yearly).toEqual({ basic: offer("basic", 3000, "USD"), pro: null });
    expect(resolved?.renewal).toBeNull();
  });

  it("is null for a plan that is not paid", () => {
    expect(resolveConnectPlanManage({ plan: plan({ status: "trial" }), now: NOW })).toBeNull();
  });
});

describe("planRenewalEnd", () => {
  it("is the same UTC moment one calendar year later", () => {
    expect(planRenewalEnd("2027-12-23T10:30:00.000Z")).toBe(Date.parse("2028-12-23T10:30:00.000Z"));
    expect(planRenewalEnd("2027-06-01T00:00:00.000Z")).toBe(Date.parse("2028-06-01T00:00:00.000Z"));
  });

  it("makes 29 February the 28th of the year after", () => {
    expect(planRenewalEnd("2028-02-29T10:00:00.000Z")).toBe(Date.parse("2029-02-28T10:00:00.000Z"));
  });

  it("is null for a plan without an end", () => {
    expect(planRenewalEnd(null)).toBeNull();
  });
});
