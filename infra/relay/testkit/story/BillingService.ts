/**
 * [INPUT]: The requests the relay's billing client sends through the story's fake HttpClient, and the story's clock.
 * [OUTPUT]: makeFakeBillingService: an in-memory billing service that answers the relay-facing requests the relay uses as the service's contract says, records each request, and lets a story set an account's answer, take the service or one kind of request down, refuse one account, let every answer take time, or act between an answer and its arrival; and the test address, secrets and relay configuration for billing on.
 * [POS]: Story testkit. The one external boundary of Bottega Connect billing. Boundaries.ts routes the billing host here.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";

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

/** Made-up prices: the only ones in the repository. Real prices come from the billing service. */
export const FAKE_OFFERS = [
  { offer: "basic", name: "Story Basic", currency: "USD", amountMinor: 1_100 },
  { offer: "pro", name: "Story Pro", currency: "USD", amountMinor: 2_300 },
] as const;

/** What a story sets for an account. The rest of the answer is derived. */
export interface FakeBillingAccount {
  readonly status: "none" | "trial" | "paid" | "expired";
  readonly plan?: "basic" | "pro" | null;
  readonly limit: number;
  readonly trialEndsAt?: string | null;
  readonly validUntil?: string | null;
  readonly expiredAt?: string | null;
  readonly nextChangeAt?: string | null;
  /** The computers to keep when more are on than `limit`, in order. */
  readonly candidates?: ReadonlyArray<string>;
}

export interface RecordedBillingRequest {
  readonly method: string;
  readonly path: string;
  readonly authorized: boolean;
  readonly body: unknown;
  /** The relay sent the request while it held a database transaction. It never may. */
  readonly insideTransaction: boolean;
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
  const refused = new Set<string>();
  let down = false;
  const downPaths = new Set<string>();
  const afterNext = new Map<string, Effect.Effect<void>>();
  const answerTimes = new Map<string, Duration.Input>();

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
      candidates: account.candidates ?? [],
      offers: account.status === "paid" && account.plan === "pro" ? [] : FAKE_OFFERS,
    };
  };

  const answer = (recorded: {
    readonly method: string;
    readonly url: string;
    readonly headers: Record<string, string>;
    readonly bodyText: string;
    readonly insideTransaction: boolean;
  }): Response => {
    const path = new URL(recorded.url).pathname;
    const authorized = recorded.headers.authorization === `Bearer ${TEST_BILLING_API_SECRET}`;
    const body: any = recorded.bodyText === "" ? null : JSON.parse(recorded.bodyText);
    requests.push({
      method: recorded.method,
      path,
      authorized,
      body,
      insideTransaction: recorded.insideTransaction,
    });
    if (down || downPaths.has(path))
      return json({ error: "unavailable", message: "The story took the service down" }, 503);
    if (!authorized) return json({ error: "unauthorized", message: "Wrong secret" }, 401);
    if (typeof body?.userId === "string" && refused.has(body.userId)) {
      return json({ error: "invalid_request", message: "The story refuses this account" }, 400);
    }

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
      const userIds: ReadonlyArray<string> = body.userIds;
      if (userIds.length > 100) {
        return json({ error: "invalid_request", message: "At most 100 accounts" }, 400);
      }
      return json({
        accounts: userIds.map((userId) => {
          const { status, limit, expiredAt, nextChangeAt, version } = answerFor(userId);
          return { userId, status, limit, expiredAt, nextChangeAt, version };
        }),
      });
    }
    if (recorded.method === "GET" && path === "/v1/offers") {
      return json({ offers: FAKE_OFFERS });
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

  /**
   * The answer is made first. What a story put in `afterNext` for the request's path runs
   * then, before the relay receives the answer: this is how a story lets the account change
   * while a question is on its way.
   */
  const handle = (recorded: Parameters<typeof answer>[0]): Effect.Effect<Response> =>
    Effect.suspend(() => {
      const response = answer(recorded);
      const path = new URL(recorded.url).pathname;
      const between = afterNext.get(path);
      afterNext.delete(path);
      return Effect.as(
        Effect.andThen(
          Effect.suspend(() => {
            const time = answerTimes.get(path) ?? answerTimes.get("*");
            return time === undefined ? Effect.void : TestClock.adjust(time);
          }),
          between ?? Effect.void,
        ),
        response,
      );
    });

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
    /** The service keeps something of the account: a plan or a trial's start. */
    knows: (userId: string) => accounts.has(userId) || trialStarts.has(userId),
    /** The service answers 400 for this account and keeps answering for the others. */
    setRefused: (userId: string, value: boolean) => {
      if (value) refused.add(userId);
      else refused.delete(userId);
    },
    /** Runs once, after the service made its next entitlement answer and before the relay has it. */
    betweenNextAnswerAndItsArrival: (effect: Effect.Effect<void>) => {
      afterNext.set("/v1/entitlement", effect);
    },
    /** The same for the next batch answer: after the cron read the plans, before it acts. */
    betweenNextBatchAnswerAndItsArrival: (effect: Effect.Effect<void>) => {
      afterNext.set("/v1/entitlements/batch", effect);
    },
    setPurchase: (
      userId: string,
      purchaseId: string,
      status: { readonly state: string; readonly outcome?: string },
    ) => {
      purchases.set(`${userId}:${purchaseId}`, status);
    },
    /**
     * Every answer, or every answer of one kind of request, takes this much of the story's
     * clock, which moves on while the relay waits. Null takes the time away again.
     */
    setAnswerTime: (time: Duration.Input | null, path = "*") => {
      if (time === null) answerTimes.delete(path);
      else answerTimes.set(path, time);
    },
    setDown: (value: boolean) => {
      down = value;
    },
    /** One kind of request gets no answer, for example `"/v1/entitlement"`; the others do. */
    setPathDown: (path: string, value: boolean) => {
      if (value) downPaths.add(path);
      else downPaths.delete(path);
    },
    /** An ISO time relative to the story's clock. */
    timeFromNow: (millis: number) =>
      Effect.map(Clock.currentTimeMillis, (now) =>
        DateTime.formatIso(DateTime.makeUnsafe(now + millis)),
      ),
  };
};
