/**
 * [INPUT]: The requests the relay's billing client sends through the story's fake HttpClient, and the story's clock.
 * [OUTPUT]: makeFakeBillingService: an in-memory billing service that answers the five relay-facing requests as the service's contract says, records each request, and lets a story set an account's answer or take the service down; and the test address, secrets and relay configuration for billing on.
 * [POS]: Story testkit. The one external boundary of Bottega Connect billing. Boundaries.ts routes the billing host here.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import type { BillingConfiguration } from "../../src/bottega/billing/config.ts";

export const TEST_BILLING_HOST = "billing.example.test";
export const TEST_BILLING_URL = `https://${TEST_BILLING_HOST}`;
export const TEST_BILLING_API_SECRET = "billing-test-api-secret";
export const TEST_BILLING_LINK_SECRET = "billing-test-link-secret";

/** The relay configuration of a story that runs with billing on. */
export const BILLING_ON: BillingConfiguration = {
  service: {
    baseUrl: TEST_BILLING_URL,
    apiSecret: Redacted.make(TEST_BILLING_API_SECRET),
    linkSecret: Redacted.make(TEST_BILLING_LINK_SECRET),
  },
  startsAt: null,
};

const TRIAL_DAYS = 7;
const TRIAL_LIMIT = 3;

export interface FakeBillingOffer {
  readonly offer: "basic" | "pro" | "upgrade-pro";
  readonly name: string;
  readonly currency: string;
  readonly amountMinor: number;
}

/** What a story sets for an account. The rest of the answer is derived. */
export interface FakeBillingAccount {
  readonly status: "none" | "trial" | "paid" | "expired";
  readonly plan?: "basic" | "pro" | null;
  readonly limit: number;
  readonly trialEndsAt?: string | null;
  readonly validUntil?: string | null;
  readonly expiredAt?: string | null;
  readonly nextChangeAt?: string | null;
}

export interface RecordedBillingRequest {
  readonly method: string;
  readonly path: string;
  readonly authorized: boolean;
  readonly body: unknown;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

export const makeFakeBillingService = () => {
  const requests: Array<RecordedBillingRequest> = [];
  const accounts = new Map<string, FakeBillingAccount>();
  const versions = new Map<string, number>();
  const trialStarts = new Map<string, string>();
  const deletedAccounts: Array<string> = [];
  const purchases = new Map<string, { readonly state: string; readonly outcome?: string }>();
  let offers: ReadonlyArray<FakeBillingOffer> = [
    { offer: "basic", name: "Story Basic", currency: "USD", amountMinor: 1_100 },
    { offer: "pro", name: "Story Pro", currency: "USD", amountMinor: 2_300 },
  ];
  let down = false;

  const bumpVersion = (userId: string) => versions.set(userId, (versions.get(userId) ?? 0) + 1);

  const answerFor = (userId: string) => {
    const account = accounts.get(userId) ?? { status: "none" as const, limit: TRIAL_LIMIT };
    return {
      userId,
      status: account.status,
      plan: account.plan ?? null,
      limit: account.limit,
      trialEndsAt: account.trialEndsAt ?? null,
      validUntil: account.validUntil ?? null,
      expiredAt: account.expiredAt ?? null,
      nextChangeAt: account.nextChangeAt ?? null,
      version: versions.get(userId) ?? 0,
      candidates: [],
      offers: account.status === "paid" && account.plan === "pro" ? [] : offers,
    };
  };

  /** Answers at once: the service's clock plays no part in what the stories prove. */
  const handle = (recorded: {
    readonly method: string;
    readonly url: string;
    readonly headers: Record<string, string>;
    readonly bodyText: string;
  }): Response => {
    const path = new URL(recorded.url).pathname;
    const authorized = recorded.headers.authorization === `Bearer ${TEST_BILLING_API_SECRET}`;
    const body: any = recorded.bodyText === "" ? null : JSON.parse(recorded.bodyText);
    requests.push({ method: recorded.method, path, authorized, body });
    if (down)
      return json({ error: "unavailable", message: "The story took the service down" }, 503);
    if (!authorized) return json({ error: "unauthorized", message: "Wrong secret" }, 401);

    if (recorded.method === "POST" && path === "/v1/entitlement") {
      const userId: string = body.userId;
      const startedAt: string | undefined = body.startTrial?.startedAt;
      // The service keeps the first start it is told, and only for an account without one.
      if (startedAt !== undefined && !trialStarts.has(userId)) {
        trialStarts.set(userId, startedAt);
        if (!accounts.has(userId)) {
          const endsAt = DateTime.formatIso(
            DateTime.add(DateTime.makeUnsafe(startedAt), { days: TRIAL_DAYS }),
          );
          accounts.set(userId, {
            status: "trial",
            limit: TRIAL_LIMIT,
            trialEndsAt: endsAt,
            nextChangeAt: endsAt,
          });
        }
        bumpVersion(userId);
      }
      return json(answerFor(userId));
    }
    if (recorded.method === "POST" && path === "/v1/entitlements/batch") {
      return json({
        accounts: (body.userIds as ReadonlyArray<string>).map((userId) => {
          const { status, limit, expiredAt, nextChangeAt, version } = answerFor(userId);
          return { userId, status, limit, expiredAt, nextChangeAt, version };
        }),
      });
    }
    if (recorded.method === "GET" && path === "/v1/offers") {
      return json({ offers });
    }
    if (recorded.method === "POST" && path === "/v1/purchases/status") {
      return json(purchases.get(`${body.userId}:${body.purchaseId}`) ?? { state: "unknown" });
    }
    if (recorded.method === "POST" && path === "/v1/accounts/delete") {
      deletedAccounts.push(body.userId);
      accounts.delete(body.userId);
      trialStarts.delete(body.userId);
      return json({ ok: true });
    }
    return json({ error: "not_found", message: `${recorded.method} ${path}` }, 404);
  };

  return {
    handle,
    requests,
    trialStarts,
    deletedAccounts,
    /** Requests of one kind, for example `"/v1/entitlement"`. */
    requestsTo: (path: string) => requests.filter((request) => request.path === path),
    /** Sets the account's answer and raises its version, as a payment or a refund does. */
    setAccount: (userId: string, account: FakeBillingAccount) => {
      accounts.set(userId, account);
      bumpVersion(userId);
    },
    versionOf: (userId: string) => versions.get(userId) ?? 0,
    setOffers: (next: ReadonlyArray<FakeBillingOffer>) => {
      offers = next;
    },
    setPurchase: (
      userId: string,
      purchaseId: string,
      status: { readonly state: string; readonly outcome?: string },
    ) => {
      purchases.set(`${userId}:${purchaseId}`, status);
    },
    setDown: (value: boolean) => {
      down = value;
    },
    /** An ISO time relative to the story's clock. */
    timeFromNow: (millis: number) =>
      Effect.map(Clock.currentTimeMillis, (now) =>
        DateTime.formatIso(DateTime.makeUnsafe(now + millis)),
      ),
  };
};
