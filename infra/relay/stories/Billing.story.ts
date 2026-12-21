/**
 * [INPUT]: The real relay runtime, fake Cloudflare, in-memory Postgres, and the in-memory billing service of the story testkit.
 * [OUTPUT]: Proves Bottega Connect billing in the relay: with billing off nothing changes and the billing service hears nothing; with billing on the plan decides the limit (plan_full, plan_expired, the question without the cache before a refusal, an unreachable service), the cache and its change notice, the trial's start and its retry, the plan endpoints, the signed links, and account deletion with its retry.
 * [POS]: Story coverage for infra/relay/src/bottega/billing.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- the link token is checked with an HMAC the relay's code did not compute.
import * as NodeCrypto from "node:crypto";

import { describe, expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import * as RelaySchema from "../src/bottega/schema.ts";
import * as BillingService from "../testkit/story/BillingService.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-12-21T12:00:00.000Z";
const SEVEN_DAYS_LATER = "2026-12-28T12:00:00.000Z";
const encodeJson = (value: unknown) => JSON.stringify(value);

const billingOn = (name: string) =>
  Story.make({ name, startTime: START, config: { billing: BillingService.BILLING_ON } });

const service = (state: Story.StoryState) => state.ctx.http.billing;

const bearer = (state: Story.StoryState, user: Story.UserRef) => ({
  authorization: `Bearer ${state.ensureUser(user).sessionToken}`,
});

const clientGet = (user: Story.UserRef, path: string): Story.StoryStep =>
  Story.do(`${user.userId} reads ${path}`, (state) =>
    Effect.asVoid(state.http("GET", path, { headers: bearer(state, user) })),
  );

const clientPost = (user: Story.UserRef, path: string, body?: unknown): Story.StoryStep =>
  Story.do(`${user.userId} posts ${path}`, (state) =>
    Effect.asVoid(
      state.http("POST", path, {
        headers: { ...bearer(state, user), "content-type": "application/json" },
        ...(body === undefined ? {} : { body: encodeJson(body) }),
      }),
    ),
  );

const getPlan = (user: Story.UserRef) => clientGet(user, "/v1/client/plan");

const hostGetPlan = (host: Story.HostRef): Story.StoryStep =>
  Story.do(`${host.id} reads its plan`, (state) =>
    Effect.asVoid(
      state.http("GET", `/v1/environments/${host.id}/plan`, {
        headers: { authorization: `Bearer ${state.getLinkedHost(host).environmentCredential}` },
      }),
    ),
  );

/** A link with a tunnel whose answer the next step reads; `Story.User.link` asserts success. */
const tryLink = (user: Story.UserRef, host: Story.HostRef): ReadonlyArray<Story.StoryStep> => [
  Story.User.startLink(user),
  Story.ok(),
  Story.User.completeLink(user, host),
];

const linkWithoutTunnel = (user: Story.UserRef, host: Story.HostRef) =>
  Story.User.link(user, host, { managedTunnelsEnabled: false, registerResponder: false });

const accountChanged = (
  user: Story.UserRef,
  options?: { readonly secret?: string; readonly version?: number },
): Story.StoryStep =>
  Story.do(`the billing service says ${user.userId} changed`, (state) =>
    Effect.asVoid(
      state.http("POST", "/v1/internal/billing/account-changed", {
        headers: {
          authorization: `Bearer ${options?.secret ?? BillingService.TEST_BILLING_API_SECRET}`,
          "content-type": "application/json",
        },
        body: encodeJson({
          userId: user.userId,
          version: options?.version ?? service(state).versionOf(user.userId),
        }),
      }),
    ),
  );

const setAccount = (
  user: Story.UserRef,
  account: BillingService.FakeBillingAccount,
): Story.StoryStep =>
  Story.do(
    `the billing service answers ${account.status}/${account.limit} for ${user.userId}`,
    (state) => service(state).setAccount(user.userId, account),
  );

const setDown = (down: boolean): Story.StoryStep =>
  Story.do(`the billing service is ${down ? "down" : "up"}`, (state) =>
    service(state).setDown(down),
  );

const expectRequests = (label: string, path: string, count: number): Story.StoryStep =>
  Story.expect(label, (state) => expect(service(state).requestsTo(path)).toHaveLength(count));

const trialStartRequests = (state: Story.StoryState, user: Story.UserRef) =>
  service(state)
    .requestsTo("/v1/entitlement")
    .filter((request) => {
      const body = request.body as { readonly userId: string; readonly startTrial?: unknown };
      return body.userId === user.userId && body.startTrial !== undefined;
    });

const accountRows = (state: Story.StoryState, user: Story.UserRef) =>
  Effect.promise(() =>
    state.ctx.db
      .select()
      .from(RelaySchema.relayBottegaBillingAccounts)
      .where(eq(RelaySchema.relayBottegaBillingAccounts.userId, user.userId)),
  );

const deletionRows = (state: Story.StoryState) =>
  Effect.promise(() => state.ctx.db.select().from(RelaySchema.relayBottegaBillingAccountDeletions));

const expectError = (status: number, tag: string, code: string) => (res: Story.StoryResponse) => {
  expect(res.status).toBe(status);
  expect((res.body as any)._tag).toBe(tag);
  expect((res.body as any).code).toBe(code);
};

/** The payload of a signed link, after its signature is checked with the link secret. */
const readLinkToken = (url: string, page: string) => {
  const parsed = new URL(url);
  expect(`${parsed.origin}${parsed.pathname}`).toBe(`${BillingService.TEST_BILLING_URL}${page}`);
  const [version, payload, signature] = (parsed.searchParams.get("token") ?? "").split(".");
  expect(version).toBe("v1");
  expect(signature).toBe(
    NodeCrypto.createHmac("sha256", BillingService.TEST_BILLING_LINK_SECRET)
      .update(`v1.${payload}`)
      .digest("base64url"),
  );
  return JSON.parse(Buffer.from(payload!, "base64url").toString("utf8")) as Record<string, unknown>;
};

const deleteUser = (user: Story.UserRef) =>
  Story.Webhook.clerk({ type: "user.deleted", data: { id: user.userId } });

describe("Billing off", () => {
  it.effect("the relay behaves as before and the billing service hears nothing", () => {
    // The mode is off, so the planned start is all the relay knows about billing.
    const story = Story.make({
      name: "billing-off",
      startTime: START,
      config: { billing: { service: null, startsAt: "2027-01-15T00:00:00.000Z" } },
    });
    const user = Story.User.ref("user_bill_off");
    const hostA = Story.Host.ref("env-bill-off-a");

    return story(
      Story.User.link(user, hostA),
      getPlan(user),
      Story.ok({ billing: "off" }),
      Story.do("anybody reads the list prices", (state) =>
        Effect.asVoid(state.http("GET", "/v1/offers")),
      ),
      Story.ok({ billing: "off", offers: [] }),
      hostGetPlan(hostA),
      Story.ok({ billing: "off", nextCheckAt: "2027-01-15T00:00:00.000Z" }),
      clientPost(user, "/v1/client/plan/purchase-link", { offer: "pro", locale: "en" }),
      Story.response(
        "a purchase needs billing",
        expectError(409, "RelayBillingOffError", "billing_off"),
      ),
      clientPost(user, "/v1/client/plan/orders-link", { locale: "en" }),
      Story.response("so do the orders", expectError(409, "RelayBillingOffError", "billing_off")),
      clientPost(user, "/v1/client/plan/purchases/q_1"),
      Story.response(
        "and a purchase's status",
        expectError(409, "RelayBillingOffError", "billing_off"),
      ),
      // No secret is configured, so nobody can be the billing service.
      accountChanged(user),
      Story.status(404),

      deleteUser(user),
      Story.ok(),
      Story.cron(),
      Story.expect(
        "no request left for the billing service and no billing row was written",
        (state) =>
          Effect.gen(function* () {
            expect(service(state).requests).toHaveLength(0);
            expect(yield* accountRows(state, user)).toHaveLength(0);
            expect(yield* deletionRows(state)).toHaveLength(0);
          }),
      ),
    );
  });
});

describe("Billing on: the plan decides the limit", () => {
  it.effect(
    "a full plan refuses with the computers that are on, and asks again before it refuses",
    () => {
      const story = billingOn("billing-plan-full");
      const user = Story.User.ref("user_bill_full");
      const hostA = Story.Host.ref("env-bill-full-a", { label: "Studio Mac" });
      const hostB = Story.Host.ref("env-bill-full-b", { label: "Laptop" });

      return story(
        setAccount(user, {
          status: "paid",
          plan: "basic",
          limit: 1,
          validUntil: "2027-12-21T12:00:00.000Z",
        }),
        Story.User.link(user, hostA),

        tryLink(user, hostB),
        Story.response("the second computer does not fit a plan of one", (res) => {
          expectError(403, "RelayPlanFullError", "plan_full")(res);
          expect((res.body as any).limit).toBe(1);
          expect((res.body as any).computersOn).toEqual([
            { environmentId: hostA.id, name: "Studio Mac" },
          ]);
        }),
        // The full plan is "full" for a swap too: B may ask to take A's place.
        clientPost(user, `/v1/client/environment-links/${hostB.id}/remote-control-swap`, {
          replacedEnvironmentId: hostA.id,
        }),
        Story.response("B can prepare to take A's place", (res, state) =>
          Effect.gen(function* () {
            expect(res.status).toBe(200);
            const requestId = (res.body as { readonly requestId: string }).requestId;
            const cancelled = yield* state.http(
              "DELETE",
              `/v1/client/environment-links/${hostB.id}/remote-control-swap/${requestId}`,
              { headers: bearer(state, user) },
            );
            expect(cancelled.body).toEqual({ ok: true });
          }),
        ),

        // The user pays for three computers. The relay still holds the answer "1" and no notice
        // arrived: the retry passes because a refusal asks the service again.
        setAccount(user, {
          status: "paid",
          plan: "pro",
          limit: 3,
          validUntil: "2027-12-21T12:00:00.000Z",
        }),
        Story.User.link(user, hostB),
        Story.User.listEnvironments(user),
        Story.response("both computers are on", (res) =>
          expect(
            ((res.body as any).environments as Array<any>).map((e) => e.endpoint.providerKind),
          ).toEqual(["cloudflare_tunnel", "cloudflare_tunnel"]),
        ),
      );
    },
  );

  it.effect("an expired plan refuses also a computer that holds a place", () => {
    const story = billingOn("billing-plan-expired");
    const user = Story.User.ref("user_bill_expired");
    const hostA = Story.Host.ref("env-bill-expired-a");
    const hostB = Story.Host.ref("env-bill-expired-b");
    const asked = { current: 0 };

    return story(
      Story.User.link(user, hostA),
      setAccount(user, { status: "expired", limit: 0, expiredAt: SEVEN_DAYS_LATER }),
      accountChanged(user),
      Story.status(204),

      tryLink(user, hostA),
      Story.response("A holds a place and is refused all the same", (res) => {
        expectError(403, "RelayPlanExpiredError", "plan_expired")(res);
        expect((res.body as any).expiredAt).toBe(SEVEN_DAYS_LATER);
      }),
      tryLink(user, hostB),
      Story.response(
        "so is a new computer",
        expectError(403, "RelayPlanExpiredError", "plan_expired"),
      ),
      clientPost(user, `/v1/client/environment-links/${hostB.id}/remote-control-swap`, {
        replacedEnvironmentId: hostA.id,
      }),
      Story.response("and a switch", expectError(403, "RelayPlanExpiredError", "plan_expired")),
      // An expired answer is never kept: each read asks the service.
      Story.do("count what was asked so far", (state) => {
        asked.current = service(state).requestsTo("/v1/entitlement").length;
      }),
      getPlan(user),
      Story.ok({ billing: "on", status: "expired", limit: 0, expiredAt: SEVEN_DAYS_LATER }),
      getPlan(user),
      Story.expect("two reads of an expired plan ask twice", (state) =>
        Effect.gen(function* () {
          expect(service(state).requestsTo("/v1/entitlement")).toHaveLength(asked.current + 2);
          expect((yield* accountRows(state, user))[0]?.entitlement).toBeNull();
        }),
      ),
      // Nothing was turned off: pausing at expiry is not the limit's work.
      Story.User.listEnvironments(user),
      Story.response("A is still listed as on", (res) =>
        expect((res.body as any).environments[0].endpoint.providerKind).toBe("cloudflare_tunnel"),
      ),
    );
  });

  it.effect("a billing service that cannot be asked refuses nobody below three computers", () => {
    const story = billingOn("billing-fail-open");
    const user = Story.User.ref("user_bill_open");
    const garbled = Story.User.ref("user_bill_garbled");
    const hosts = ["a", "b", "c", "d"].map((name) => Story.Host.ref(`env-bill-open-${name}`));
    const garbledHost = Story.Host.ref("env-bill-garbled");

    return story(
      // The account's plan allows one computer, and the service is down from the start.
      setAccount(user, { status: "paid", plan: "basic", limit: 1 }),
      setDown(true),
      Story.User.link(user, hosts[0]!),
      Story.User.link(user, hosts[1]!),
      Story.User.link(user, hosts[2]!),
      tryLink(user, hosts[3]!),
      Story.response("the fourth computer is over the limit of an outage", (res) => {
        expectError(403, "RelayPlanFullError", "plan_full")(res);
        expect((res.body as any).limit).toBe(3);
      }),
      getPlan(user),
      Story.response("the plan has no answer, which is not 'off'", (res) => {
        expect(res.status).toBe(500);
        expect((res.body as any).reason).toBe("upstream_unavailable");
      }),
      // A service that does not answer must not cost every request its 5 seconds.
      expectRequests("the outage was asked about once, not once a link", "/v1/entitlement", 1),

      // An answer the relay cannot read is no answer either.
      setDown(false),
      Story.advance("11 seconds"),
      setAccount(garbled, { status: "expired", limit: -1 }),
      Story.User.link(garbled, garbledHost),
    );
  });
});

describe("Billing on: the cached answer", () => {
  it.effect(
    "one question a minute, again after a change notice, and never past the next change",
    () => {
      const story = billingOn("billing-cache");
      const user = Story.User.ref("user_bill_cache");
      const stranger = Story.User.ref("user_bill_cache_unknown");
      const asked = (label: string, count: number) =>
        expectRequests(label, "/v1/entitlement", count);

      return story(
        setAccount(user, { status: "paid", plan: "pro", limit: 3 }),
        getPlan(user),
        Story.response("the plan is the service's answer", (res) => {
          expect(res.status).toBe(200);
          expect(res.body).toMatchObject({
            billing: "on",
            status: "paid",
            plan: "pro",
            limit: 3,
            version: 1,
          });
        }),
        Story.advance("59 seconds"),
        getPlan(user),
        asked("two reads within a minute ask once", 1),
        Story.advance("2 seconds"),
        getPlan(user),
        asked("after a minute the relay asks again", 2),

        setAccount(user, { status: "paid", plan: "basic", limit: 1 }),
        accountChanged(user, { secret: "not-the-secret" }),
        Story.status(401),
        getPlan(user),
        Story.response("a notice with the wrong secret changes nothing", (res) =>
          expect((res.body as any).plan).toBe("pro"),
        ),
        asked("and asks nothing", 2),
        accountChanged(user),
        Story.status(204),
        getPlan(user),
        Story.response("the real notice makes the next read ask", (res) =>
          expect((res.body as any).plan).toBe("basic"),
        ),
        asked("once", 3),
        accountChanged(stranger),
        Story.response("a notice about an account the relay does not know is a success", (res) =>
          expect(res.status).toBe(204),
        ),

        // The plan ends in 10 seconds: the answer is not used after that moment.
        Story.do("the plan ends in 10 seconds", (state) =>
          Effect.map(service(state).timeFromNow(10_000), (endsAt) =>
            service(state).setAccount(user.userId, {
              status: "paid",
              plan: "basic",
              limit: 1,
              validUntil: endsAt,
              nextChangeAt: endsAt,
            }),
          ),
        ),
        accountChanged(user),
        getPlan(user),
        Story.advance("9 seconds"),
        getPlan(user),
        asked("within the 10 seconds the answer is used", 4),
        Story.advance("1 second"),
        getPlan(user),
        asked("at the change the relay asks again", 5),

        // A notice can be ahead of the answer the relay gets next. That answer is older than
        // what the relay was told, so it is used once and not kept.
        accountChanged(user, { version: 99 }),
        getPlan(user),
        getPlan(user),
        asked("an answer older than the newest notice is not kept", 7),
      );
    },
  );
});

describe("Billing on: the trial starts with the first turn-on", () => {
  it.effect("the first link with a tunnel reports the commit time once", () => {
    const story = billingOn("billing-trial-start");
    const user = Story.User.ref("user_bill_trial");
    const quiet = Story.User.ref("user_bill_trial_quiet");
    const hostA = Story.Host.ref("env-bill-trial-a", { label: "First" });
    const hostB = Story.Host.ref("env-bill-trial-b");
    const quietHost = Story.Host.ref("env-bill-trial-quiet");
    const failedHost = Story.Host.ref("env-bill-trial-failed");

    return story(
      // A reservation, a link without a tunnel and a link whose tunnel fails start nothing.
      clientPost(quiet, `/v1/client/environment-links/${quietHost.id}/remote-control-reservation`),
      Story.ok(),
      linkWithoutTunnel(quiet, quietHost),
      Story.Cloudflare.failTunnelOp("tunnel.create"),
      tryLink(quiet, failedHost),
      Story.response("the tunnel could not be made", (res) => expect(res.status).toBe(503)),
      Story.Cloudflare.clearFailures(),
      Story.cron(),
      Story.expect("nothing was recorded or reported", (state) =>
        Effect.gen(function* () {
          const rows = yield* accountRows(state, quiet);
          expect(rows.every((row) => row.firstOpenedAt === null)).toBe(true);
          expect(trialStartRequests(state, quiet)).toHaveLength(0);
        }),
      ),

      Story.advance("90 seconds"),
      Story.User.link(user, hostA),
      Story.expect("the service was told the commit time", (state) =>
        Effect.gen(function* () {
          expect(trialStartRequests(state, user).map((request) => request.body)).toEqual([
            { userId: user.userId, startTrial: { startedAt: "2026-12-21T12:01:30.000Z" } },
          ]);
          const [row] = yield* accountRows(state, user);
          expect(row?.firstOpenedAt).toBe("2026-12-21T12:01:30.000Z");
          expect(row?.trialReportedAt).toBe("2026-12-21T12:01:30.000Z");
        }),
      ),

      Story.advance("1 hour"),
      Story.User.link(user, hostB),
      Story.cron(),
      Story.expect("a second computer and the cron report nothing more", (state) =>
        expect(trialStartRequests(state, user)).toHaveLength(1),
      ),

      getPlan(user),
      Story.ok({
        billing: "on",
        status: "trial",
        plan: null,
        limit: 3,
        trialEndsAt: "2026-12-28T12:01:30.000Z",
        validUntil: null,
        expiredAt: null,
        version: 1,
        computersOn: [
          { environmentId: hostA.id, name: "First" },
          { environmentId: hostB.id, name: hostB.label },
        ],
        offers: [
          { offer: "basic", name: "Story Basic", currency: "USD", amountMinor: 1_100 },
          { offer: "pro", name: "Story Pro", currency: "USD", amountMinor: 2_300 },
        ],
      }),
      hostGetPlan(hostA),
      Story.ok({
        billing: "on",
        remoteControl: "on",
        status: "trial",
        expiredAt: null,
        nextCheckAt: "2026-12-28T12:01:30.000Z",
      }),
      Story.User.turnOffRemoteControl(user, hostB),
      Story.ok(),
      hostGetPlan(hostB),
      Story.ok({ billing: "on", remoteControl: "off" }),
    );
  });

  it.effect("a start the service did not hear is reported by the cron, once", () => {
    const story = billingOn("billing-trial-retry");
    const user = Story.User.ref("user_bill_trial_retry");
    const hostA = Story.Host.ref("env-bill-trial-retry-a");
    const asked = { current: 0 };

    return story(
      setDown(true),
      Story.User.link(user, hostA),
      Story.expect("the link was not held up, and the start waits", (state) =>
        Effect.gen(function* () {
          expect(service(state).trialStarts.has(user.userId)).toBe(false);
          const [row] = yield* accountRows(state, user);
          expect(row?.firstOpenedAt).toBe(START);
          expect(row?.trialReportedAt).toBeNull();
        }),
      ),
      Story.advance("5 minutes"),
      Story.cron(),
      Story.expect("the service is still down", (state) =>
        expect(service(state).trialStarts.has(user.userId)).toBe(false),
      ),

      setDown(false),
      Story.advance("5 minutes"),
      Story.cron(),
      Story.expect("the cron reported the time of the commit, not its own", (state) =>
        expect(service(state).trialStarts.get(user.userId)).toBe(START),
      ),
      Story.do("count what was asked so far", (state) => {
        asked.current = trialStartRequests(state, user).length;
      }),
      Story.cron(),
      Story.expect("the next cron reports nothing", (state) =>
        expect(trialStartRequests(state, user)).toHaveLength(asked.current),
      ),
    );
  });
});

describe("Billing on: links to the billing service", () => {
  it.effect("a purchase link carries the purchase, signed, for 10 minutes", () => {
    const story = billingOn("billing-links");
    const user = Story.User.ref("user_bill_buy", { email: "buyer@example.test" });
    const stranger = Story.User.ref("user_bill_buy_stranger");
    const hostA = Story.Host.ref("env-bill-buy-a");
    const hostB = Story.Host.ref("env-bill-buy-b");
    const strangerHost = Story.Host.ref("env-bill-buy-stranger");
    const expiresAt = Date.parse(START) / 1_000 + 600;

    return story(
      Story.User.link(user, hostA),
      linkWithoutTunnel(user, hostB),
      Story.User.link(stranger, strangerHost),

      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "basic",
        environmentId: hostA.id,
        keepEnvironmentId: hostB.id,
        locale: "pt-BR",
        seenVersion: 4,
      }),
      Story.response("the link verifies with the link secret", (res) => {
        expect(res.status).toBe(200);
        expect(readLinkToken((res.body as { readonly url: string }).url, "/buy")).toEqual({
          purpose: "buy",
          userId: user.userId,
          email: "buyer@example.test",
          offer: "basic",
          locale: "pt-BR",
          buyer: hostA.id,
          keep: hostB.id,
          seenVersion: 4,
          exp: expiresAt,
        });
      }),

      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "pro",
        environmentId: strangerHost.id,
        locale: "en",
      }),
      Story.response(
        "a computer of another account is refused as the buyer",
        expectError(404, "RelayPlanComputerNotFoundError", "plan_computer_not_found"),
      ),
      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "pro",
        keepEnvironmentId: strangerHost.id,
        locale: "en",
      }),
      Story.response(
        "and as the computer to keep",
        expectError(404, "RelayPlanComputerNotFoundError", "plan_computer_not_found"),
      ),

      clientPost(user, "/v1/client/plan/orders-link", { locale: "ja" }),
      Story.response("the orders link is signed the same way", (res) => {
        expect(res.status).toBe(200);
        expect(readLinkToken((res.body as { readonly url: string }).url, "/orders")).toEqual({
          purpose: "orders",
          userId: user.userId,
          email: "buyer@example.test",
          locale: "ja",
          exp: expiresAt,
        });
      }),

      Story.do("the service recorded one purchase of the user", (state) =>
        service(state).setPurchase(user.userId, "q_paid", { state: "recorded", outcome: "active" }),
      ),
      clientPost(user, "/v1/client/plan/purchases/q_paid"),
      Story.ok({ state: "recorded", outcome: "active" }),
      clientPost(stranger, "/v1/client/plan/purchases/q_paid"),
      Story.ok({ state: "unknown" }),
    );
  });

  it.effect(
    "the list prices need no account, are kept for five minutes, and are rate-limited",
    () => {
      const story = billingOn("billing-offers");
      const readOffers = Story.do("anybody reads the list prices", (state) =>
        Effect.asVoid(
          state.http("GET", "/v1/offers", { headers: { "cf-connecting-ip": "203.0.113.9" } }),
        ),
      );
      const offers = [
        { offer: "basic", name: "Story Basic", currency: "USD", amountMinor: 1_100 },
        { offer: "pro", name: "Story Pro", currency: "USD", amountMinor: 2_300 },
      ];

      return story(
        readOffers,
        Story.ok({ billing: "on", offers }),
        Story.advance("4 minutes"),
        readOffers,
        expectRequests("two reads within five minutes ask once", "/v1/offers", 1),
        Story.advance("2 minutes"),
        readOffers,
        expectRequests("then the relay asks again", "/v1/offers", 2),

        Story.External.setRateLimit("allowOffers", (key) => key !== "203.0.113.9"),
        readOffers,
        Story.response("an address that asks too often is refused", (res) => {
          expectError(429, "RelayOffersRateLimitedError", "offers_rate_limited")(res);
          expect(res.headers.get("retry-after")).toBe("60");
        }),
      );
    },
  );
});

describe("Billing on: account deletion", () => {
  it.effect("tells the billing service, and tells it later when it was down", () => {
    const story = billingOn("billing-account-deletion");
    const user = Story.User.ref("user_bill_deleted");
    const unlucky = Story.User.ref("user_bill_deleted_unlucky");
    const hostA = Story.Host.ref("env-bill-deleted-a");
    const hostB = Story.Host.ref("env-bill-deleted-b");

    return story(
      Story.User.link(user, hostA),
      Story.User.link(unlucky, hostB),

      deleteUser(user),
      Story.ok(),
      Story.cron(),
      Story.expect("the service was told and nothing of the account is left", (state) =>
        Effect.gen(function* () {
          expect(service(state).deletedAccounts).toEqual([user.userId]);
          expect(yield* accountRows(state, user)).toHaveLength(0);
          expect(yield* deletionRows(state)).toHaveLength(0);
        }),
      ),

      setDown(true),
      deleteUser(unlucky),
      Story.ok(),
      Story.cron(),
      Story.User.listEnvironments(unlucky),
      Story.response("the relay's own deletion finished without the service", (res) =>
        expect((res.body as any).environments).toEqual([]),
      ),
      Story.expect("the account waits to be told", (state) =>
        Effect.gen(function* () {
          expect(yield* accountRows(state, unlucky)).toHaveLength(0);
          // Every pass before the deletion settles tells the service again, so the first
          // account waits here too.
          expect((yield* deletionRows(state)).map((row) => row.userId)).toContain(unlucky.userId);
          expect(service(state).deletedAccounts).toEqual([user.userId]);
        }),
      ),

      setDown(false),
      Story.cron(),
      Story.expect("the cron told the service and forgot the account", (state) =>
        Effect.gen(function* () {
          expect(service(state).deletedAccounts).toContain(unlucky.userId);
          expect(yield* deletionRows(state)).toHaveLength(0);
        }),
      ),
    );
  });
});
