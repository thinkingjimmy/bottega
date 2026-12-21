/**
 * [INPUT]: The relay's plan endpoints for an account, the account sign-in the command line stores, and an HTTP client.
 * [OUTPUT]: The account's plan as the relay reads it (readAccountPlan), the purchase link request (createAccountPurchaseLink), the plan in the words of `bottega connect status` (planSummary), and what that command shows (readPlanForStatus).
 * [POS]: The relay requests about plans that the command line makes with the account sign-in. It holds no price: the checkout page shows those. A file without the commands, so cli/connect.ts can import it.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BillingPlan,
  BillingStatus,
  RelayClientPlanResponse,
  RelayPlanPurchaseLinkRequest,
} from "@t3tools/contracts";
import { RelayApi } from "@t3tools/contracts/relay";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import * as HttpApiClient from "effect/http-api/HttpApiClient";

import { readAccountRequest } from "./remoteControlAccount.ts";

interface AccountRequest {
  readonly relayUrl: string;
  /** The access token of the account sign-in. */
  readonly accessToken: string;
}

const RELAY_REQUEST_TIMEOUT = "10 seconds";
// `bottega connect status` shows the plan when the relay answers fast, and goes on without it.
const STATUS_PLAN_TIMEOUT = "5 seconds";
const DAY_MILLIS = 24 * 60 * 60 * 1_000;

const accountClient = Effect.fnUntraced(function* (input: AccountRequest) {
  const client = yield* HttpApiClient.group(RelayApi, {
    group: "client",
    httpClient: yield* HttpClient.HttpClient,
    baseUrl: input.relayUrl,
  });
  return { client, headers: { authorization: `Bearer ${input.accessToken}` } };
});

export const readAccountPlan = Effect.fn("connectPlan.readAccountPlan")(function* (
  input: AccountRequest,
) {
  const { client, headers } = yield* accountClient(input);
  return yield* client.getPlan({ headers }).pipe(Effect.timeout(RELAY_REQUEST_TIMEOUT));
});

/** A link to the checkout, valid for 10 minutes. The relay refuses when billing is off. */
export const createAccountPurchaseLink = Effect.fn("connectPlan.createAccountPurchaseLink")(
  function* (input: AccountRequest & { readonly payload: RelayPlanPurchaseLinkRequest }) {
    const { client, headers } = yield* accountClient(input);
    return yield* client
      .createPlanPurchaseLink({ headers, payload: input.payload })
      .pipe(Effect.timeout(RELAY_REQUEST_TIMEOUT));
  },
);

const PLAN_NAMES: Record<BillingPlan, string> = { basic: "Basic", pro: "Pro" };

const localDate = (iso: string, timeZone: string | undefined) => {
  const millis = Date.parse(iso);
  // en-CA writes a date as year-month-day.
  return Number.isFinite(millis)
    ? new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        ...(timeZone === undefined ? {} : { timeZone }),
      }).format(millis)
    : null;
};

/**
 * The account's plan in one line, as `bottega connect status` prints it after "Plan: ".
 * `null` when billing is off: then the command shows no plan.
 */
export const planSummary = (
  plan: RelayClientPlanResponse,
  nowMillis: number,
  /** The time zone of the dates; the computer's own when left out. */
  timeZone?: string,
): string | null => {
  if (plan.billing === "off") return null;
  switch (plan.status) {
    case "none":
      return "none yet. A trial starts when remote control is turned on for the first time.";
    case "trial": {
      const end = plan.trialEndsAt === null ? Number.NaN : Date.parse(plan.trialEndsAt);
      if (!Number.isFinite(end)) return "trial";
      const days = Math.ceil((end - nowMillis) / DAY_MILLIS);
      return days <= 0 ? "trial, ends today" : `trial, ${days} ${days === 1 ? "day" : "days"} left`;
    }
    case "paid": {
      const name = plan.plan === null ? "paid" : PLAN_NAMES[plan.plan];
      const until = plan.validUntil === null ? null : localDate(plan.validUntil, timeZone);
      return until === null ? name : `${name}, valid until ${until}`;
    }
    case "expired":
      return "ended. Remote control is paused.";
  }
};

/** What `bottega connect status` shows of the account's plan, also with `--json`. */
export interface ConnectPlanStatus {
  readonly status: BillingStatus;
  readonly plan: BillingPlan | null;
  readonly trialEndsAt: string | null;
  readonly validUntil: string | null;
  readonly expiredAt: string | null;
  /** The plan in one line. */
  readonly summary: string;
}

/**
 * The account's plan for `bottega connect status`. `null` when billing is off, when the
 * command line is not signed in, and when the relay does not answer: the status command
 * reports what this computer holds and never fails for the plan.
 */
export const readPlanForStatus = Effect.gen(function* () {
  const account = yield* readAccountRequest;
  if (account === null) return null;
  const plan = yield* readAccountPlan(account).pipe(Effect.timeout(STATUS_PLAN_TIMEOUT));
  const summary = planSummary(plan, yield* Clock.currentTimeMillis);
  if (plan.billing === "off" || summary === null) return null;
  const { status, trialEndsAt, validUntil, expiredAt } = plan;
  return {
    status,
    plan: plan.plan,
    trialEndsAt,
    validUntil,
    expiredAt,
    summary,
  } satisfies ConnectPlanStatus;
}).pipe(Effect.orElseSucceed(() => null));
