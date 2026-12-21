/**
 * [INPUT]: The real relay runtime, fake Cloudflare, in-memory Postgres, and the in-memory billing service of the story testkit.
 * [OUTPUT]: Proves Bottega Connect billing in the relay. With billing off nothing changes, the billing service hears nothing and no billing row is written, also not from the requests an ended plan would refuse; a planned start reaches each computer as a time of its own. With billing on: the plan decides the limit by the computers that are on (plan_full, plan_expired also at a link's commit, one question that starts after a refusal first showed, a reading that is no longer current under the lock is read again, the relay's own limit when the service cannot be asked); no request to the billing service is sent from inside a transaction; the cached answer, its change notice and its version; the trial's start after the response and by the cron; the plan endpoints and signed links; account deletion, told to the service by the cron a minute later, with its retry and its overlap with pending work; the cron's two passes, which do not wait for each other.
 * [POS]: Story coverage for infra/relay/src/bottega/billing.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- the link token is checked with an HMAC the relay's code did not compute.
import * as NodeCrypto from "node:crypto";

import { describe, expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import * as Billing from "../src/bottega/billing/Billing.ts";
import * as RelaySchema from "../src/bottega/schema.ts";
import * as BillingService from "../testkit/story/BillingService.ts";
import * as Crypto from "../testkit/story/Crypto.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-12-21T12:00:00.000Z";
const SEVEN_DAYS_LATER = "2026-12-28T12:00:00.000Z";
const A_YEAR_LATER = "2027-12-21T12:00:00.000Z";
const encodeJson = (value: unknown) => JSON.stringify(value);

const service = (state: Story.StoryState) => state.ctx.http.billing;

/**
 * A story with billing on. Every such story ends with the same check: the relay never asked
 * the billing service while it held a transaction, and so never while it held the account lock.
 */
const billingOn = (name: string): Story.StoryRunner => {
  const story = Story.make({
    name,
    startTime: START,
    config: { billing: BillingService.BILLING_ON },
  });
  return (...steps) =>
    story(
      ...steps,
      Story.expect("no request to the billing service came from inside a transaction", (state) =>
        expect(service(state).requests.filter((request) => request.insideTransaction)).toEqual([]),
      ),
    );
};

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

/** One link request with a tunnel: a challenge, the host's proof for it, and the link itself. */
const linkNow = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  host: Story.HostRef,
  names?: { readonly swapId?: string; readonly reservationId?: string },
) {
  const capabilities = {
    notificationsEnabled: true,
    liveActivitiesEnabled: true,
    managedTunnelsEnabled: true,
  };
  const headers = { ...bearer(state, user), "content-type": "application/json" };
  const challenge = yield* state.http("POST", "/v1/client/environment-link-challenges", {
    headers,
    body: encodeJson(capabilities),
  });
  const proof = yield* Crypto.signLinkProof({
    host: state.ensureHost(host),
    challenge: (challenge.body as { readonly challenge: string }).challenge,
    nowSeconds: yield* state.nowSeconds,
    label: host.label,
  });
  const linked = yield* state.http("POST", "/v1/client/environment-links", {
    headers,
    body: encodeJson({
      ...capabilities,
      proof,
      ...(names?.swapId === undefined ? {} : { remoteControlSwapId: names.swapId }),
      ...(names?.reservationId === undefined
        ? {}
        : { remoteControlReservationId: names.reservationId }),
    }),
  });
  if (linked.status === 200) yield* state.recordLinkResponse(user, host, linked);
  return linked;
});

/** A link with a tunnel whose answer the next step reads; `Story.User.link` asserts success. */
const tryLink = (user: Story.UserRef, host: Story.HostRef): Story.StoryStep =>
  Story.do(`${user.userId} links ${host.id}`, (state) => Effect.asVoid(linkNow(state, user, host)));

const linkWithoutTunnel = (user: Story.UserRef, host: Story.HostRef) =>
  Story.User.link(user, host, { managedTunnelsEnabled: false, registerResponder: false });

const postAccountChanged = (
  state: Story.StoryState,
  user: Story.UserRef,
  options?: { readonly secret?: string; readonly version?: number },
) =>
  state.http("POST", "/v1/internal/billing/account-changed", {
    headers: {
      authorization: `Bearer ${options?.secret ?? BillingService.TEST_BILLING_API_SECRET}`,
      "content-type": "application/json",
    },
    body: encodeJson({
      userId: user.userId,
      version: options?.version ?? service(state).versionOf(user.userId),
    }),
  });

const accountChanged = (
  user: Story.UserRef,
  options?: { readonly secret?: string; readonly version?: number },
): Story.StoryStep =>
  Story.do(`the billing service says ${user.userId} changed`, (state) =>
    Effect.asVoid(postAccountChanged(state, user, options)),
  );

const setAccount = (
  user: Story.UserRef,
  account: BillingService.FakeBillingAccount,
): Story.StoryStep =>
  Story.do(
    `the billing service answers ${account.status}/${account.limit} for ${user.userId}`,
    (state) => service(state).setAccount(user.userId, account),
  );

const BASIC: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "basic",
  limit: 1,
  validUntil: A_YEAR_LATER,
};
const PRO: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "pro",
  limit: 3,
  validUntil: A_YEAR_LATER,
};
const EXPIRED: BillingService.FakeBillingAccount = {
  status: "expired",
  limit: 0,
  expiredAt: SEVEN_DAYS_LATER,
};

const setDown = (down: boolean): Story.StoryStep =>
  Story.do(`the billing service is ${down ? "down" : "up"}`, (state) =>
    service(state).setDown(down),
  );

/** The work the relay queued for after a response, run by the real queue consumer. */
const drainQueue = Story.do("the queue runs what was left for after the response", (state) =>
  Effect.asVoid(state.ctx.drainTunnelReleaseQueue()),
);

const expectRequests = (label: string, path: string, count: number): Story.StoryStep =>
  Story.expect(label, (state) => expect(service(state).requestsTo(path)).toHaveLength(count));

const trialStartRequests = (state: Story.StoryState, user?: Story.UserRef) =>
  service(state)
    .requestsTo("/v1/entitlement")
    .map((request) => request.body as { readonly userId: string; readonly startTrial?: unknown })
    .filter(
      (body) =>
        body.startTrial !== undefined && (user === undefined || body.userId === user.userId),
    );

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
const expectPlanExpired = expectError(403, "RelayPlanExpiredError", "plan_expired");
const expectPlanFull = expectError(403, "RelayPlanFullError", "plan_full");
const expectBillingOff = expectError(409, "RelayBillingOffError", "billing_off");

const expectComputers = (
  label: string,
  user: Story.UserRef,
  expected: Record<string, "cloudflare_tunnel" | "manual">,
): ReadonlyArray<Story.StoryStep> => [
  Story.User.listEnvironments(user),
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    const environments = (res.body as any).environments as Array<{
      readonly environmentId: string;
      readonly endpoint: { readonly providerKind: string };
    }>;
    expect(
      Object.fromEntries(environments.map((e) => [e.environmentId, e.endpoint.providerKind])),
    ).toEqual(expected);
  }),
];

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

const postUserDeleted = Effect.fn(function* (state: Story.StoryState, user: Story.UserRef) {
  const signed = Crypto.signClerkWebhook(
    { type: "user.deleted", data: { id: user.userId } },
    yield* state.nowSeconds,
  );
  return yield* state.http("POST", "/v1/webhooks/clerk", {
    headers: signed.headers,
    body: signed.body,
  });
});

const deleteUser = (user: Story.UserRef): ReadonlyArray<Story.StoryStep> => [
  Story.do(`Clerk says ${user.userId} was deleted`, (state) =>
    Effect.asVoid(postUserDeleted(state, user)),
  ),
  Story.ok(),
];

/**
 * A link whose first call to Cloudflare waits while `meanwhile` runs: the link passed every
 * check that comes before provisioning, and its commit comes after `meanwhile`.
 */
const linkWhile = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  host: Story.HostRef,
  meanwhile: Effect.Effect<void>,
) {
  const atCloudflare = yield* Deferred.make<void>();
  const cloudflareAnswers = yield* Deferred.make<void>();
  let held = false;
  state.ctx.cloudflare.onTunnelOp = () => {
    if (held) return undefined;
    held = true;
    return Deferred.succeed(atCloudflare, undefined).pipe(
      Effect.andThen(Deferred.await(cloudflareAnswers)),
    );
  };
  const link = yield* Effect.forkChild(linkNow(state, user, host));
  yield* Deferred.await(atCloudflare);
  yield* meanwhile;
  yield* Deferred.succeed(cloudflareAnswers, undefined);
  const linked = yield* Fiber.join(link);
  state.ctx.cloudflare.onTunnelOp = undefined;
  return linked;
});

/**
 * `act` runs once, after the relay received its next plan answer and before the transaction
 * that decides with it: the moment a request waits for the account lock.
 */
const betweenNextReadingAndItsDecision = (state: Story.StoryState, act: Effect.Effect<void>) =>
  service(state).betweenNextAnswerAndItsArrival(
    Effect.sync(() => state.ctx.beforeNextTransaction(act)),
  );

const liveTunnels = (state: Story.StoryState) =>
  Array.from(state.ctx.cloudflare.tunnels.values()).filter((tunnel) => tunnel.deletedAt === null);

describe("Billing off", () => {
  it.effect("the relay behaves as before, asks nobody and writes no billing row", () => {
    // The mode is off, so the planned start is all the relay knows about billing.
    const story = Story.make({
      name: "billing-off",
      startTime: START,
      config: { billing: { service: null, startsAt: "2027-01-15T00:00:00.000Z" } },
    });
    const user = Story.User.ref("user_bill_off");
    const billedBefore = Story.User.ref("user_bill_off_before");
    const signingIn = Story.User.ref("user_bill_off_signing_in");
    const hostA = Story.Host.ref("env-bill-off-a");
    const hostB = Story.Host.ref("env-bill-off-b");
    const hostC = Story.Host.ref("env-bill-off-c");
    const phone = Story.Device.android("android-bill-off");
    const plannedStart = Date.parse("2027-01-15T00:00:00.000Z");
    const nextCheck = { a: "", b: "" };
    const nextCheckOf = (res: Story.StoryResponse) =>
      (res.body as { readonly planNextCheckAt?: string | null }).planNextCheckAt;
    /** The planned start plus a delay of at most ten minutes. */
    const expectOwnTimeAfterStart = (res: Story.StoryResponse) => {
      expect(res.status).toBe(200);
      const delay = Date.parse(nextCheckOf(res) ?? "") - plannedStart;
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBeLessThanOrEqual(10 * 60 * 1_000);
    };

    return story(
      Story.User.registerDevice(user, phone),
      Story.ok(),
      Story.User.link(user, hostA),
      Story.response("the link tells A to read its plan soon after the planned start", (res) => {
        expectOwnTimeAfterStart(res);
        nextCheck.a = nextCheckOf(res)!;
      }),
      getPlan(user),
      Story.ok({ billing: "off" }),
      Story.do("anybody reads the list prices", (state) =>
        Effect.asVoid(state.http("GET", "/v1/offers")),
      ),
      Story.ok({ billing: "off", offers: [] }),
      hostGetPlan(hostA),
      Story.ok({ billing: "off", nextCheckAt: "2027-01-15T00:00:00.000Z" }),
      Story.response("A's plan names the same time as its link did", (res) =>
        expect(nextCheckOf(res)).toBe(nextCheck.a),
      ),
      Story.Host.registerRecovery(hostA),
      Story.response("so does the recovery that provisions nothing", (res) => {
        expect(res.status).toBe(200);
        expect(nextCheckOf(res)).toBe(nextCheck.a);
      }),
      Story.Host.recoverTunnel(hostA),
      Story.response("and the recovery that provisions", (res) => {
        expect(res.status).toBe(200);
        expect(nextCheckOf(res)).toBe(nextCheck.a);
      }),

      // What an ended plan refuses with billing on runs as before, and asks nobody.
      Story.User.connect(user, hostA),
      Story.response("a device gets its credential to connect", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).credential).toEqual(expect.any(String));
      }),
      Story.User.listEnvironments(user),
      Story.response("the listing says nothing of a pause", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).environments).toHaveLength(1);
        expect((res.body as any).environments[0]).not.toHaveProperty("remoteControlPaused");
      }),
      clientPost(signingIn, `/v1/client/environment-links/${hostC.id}/remote-control-reservation`),
      Story.ok({ decision: "open" }),
      // What the phone's registration queued is out of the way first.
      Story.drainFcm(),
      Story.External.clearRecorded("fcm"),
      Story.Host.publishActivity(hostA, "thread-bill-off", { phase: "waiting_for_approval" }),
      Story.ok(),
      Story.drainFcm(),
      Story.expect("the thread's activity reaches the account's phone", (state) =>
        expect(
          state.ctx.http.fcmRequests.filter((request) =>
            request.bodyText.includes("thread-bill-off"),
          ),
        ).toHaveLength(1),
      ),
      Story.expect("the plans of many accounts are unavailable", (state) =>
        Effect.map(state.ctx.run(Billing.plansOf([user.userId, billedBefore.userId])), (plans) =>
          expect(plans).toBe("unavailable"),
        ),
      ),
      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "pro",
        environmentId: hostA.id,
        locale: "en",
      }),
      Story.response("a purchase needs billing", expectBillingOff),
      clientPost(user, "/v1/client/plan/orders-link", { locale: "en" }),
      Story.response("so do the orders", expectBillingOff),
      clientPost(user, "/v1/client/plan/purchases/q_1"),
      Story.response("and a purchase's status", expectBillingOff),
      // No secret is configured, so nobody can be the billing service.
      accountChanged(user),
      Story.status(404),

      // An account that the relay billed before the switch went off: it has a cached answer
      // and a trial start that was never reported.
      Story.User.link(billedBefore, hostB),
      Story.response("B is told a time of its own", (res) => {
        expectOwnTimeAfterStart(res);
        nextCheck.b = nextCheckOf(res)!;
        expect(nextCheck.b).not.toBe(nextCheck.a);
      }),
      Story.do("the account has billing rows from a time billing was on", (state) =>
        Effect.promise(() =>
          state.ctx.db.insert(RelaySchema.relayBottegaBillingAccounts).values({
            userId: billedBefore.userId,
            entitlement: { status: "trial" },
            version: 2,
            fetchedAt: START,
            usableUntil: START,
            firstOpenedAt: START,
          }),
        ),
      ),
      Story.cron(),
      Story.do("the queue runs", (state) => Effect.asVoid(state.ctx.drainTunnelReleaseQueue())),
      deleteUser(billedBefore),
      Story.expect("its billing row went with the record of the deletion", (state) =>
        Effect.map(accountRows(state, billedBefore), (rows) => expect(rows).toHaveLength(0)),
      ),
      deleteUser(user),
      Story.cron(),
      Story.expect(
        "no request left for the billing service and no billing row was written",
        (state) =>
          Effect.gen(function* () {
            expect(service(state).requests).toHaveLength(0);
            expect(yield* accountRows(state, user)).toHaveLength(0);
            expect(yield* accountRows(state, billedBefore)).toHaveLength(0);
            expect(yield* deletionRows(state)).toHaveLength(0);
            expect(
              yield* Effect.promise(() =>
                state.ctx.db.select().from(RelaySchema.relayBottegaBillingPurchaseStarts),
              ),
            ).toHaveLength(0);
          }),
      ),
    );
  });
});

describe("Billing on: the plan decides the limit", () => {
  it.effect("a plan of one computer counts the computers that are on, also one that sleeps", () => {
    const story = billingOn("billing-plan-full");
    const user = Story.User.ref("user_bill_full");
    const hostA = Story.Host.ref("env-bill-full-a", { label: "Studio Mac" });
    const hostB = Story.Host.ref("env-bill-full-b", { label: "Laptop" });
    const hostC = Story.Host.ref("env-bill-full-c");
    const swap = { requestId: "" };
    const expectFullNamingA = (res: Story.StoryResponse) => {
      expectPlanFull(res);
      expect((res.body as any).limit).toBe(1);
      expect((res.body as any).computersOn).toEqual([
        { environmentId: hostA.id, name: "Studio Mac" },
      ]);
    };

    return story(
      setAccount(user, BASIC),
      Story.User.link(user, hostA),
      Story.Host.registerRecovery(hostA),
      Story.ok(),
      // A goes to sleep: its idle tunnel is released, and its remote control is still on.
      Story.User.releaseTunnel(user, hostA),
      Story.ok({ ok: true }),

      tryLink(user, hostB),
      Story.response(
        "the second computer does not take the place of the sleeping one",
        expectFullNamingA,
      ),
      expectComputers("B has no link and A is still on", user, { [hostA.id]: "cloudflare_tunnel" }),
      // A wakes and asks for its tunnel again, with its own credential: its place was kept.
      Story.Host.recoverTunnel(hostA),
      Story.ok(),

      // "Switch to this computer" works under a plan of one, in its two steps.
      clientPost(user, `/v1/client/environment-links/${hostB.id}/remote-control-swap`, {
        replacedEnvironmentId: hostA.id,
      }),
      Story.response("the full plan is full for a swap too", (res) => {
        expect(res.status).toBe(200);
        swap.requestId = (res.body as { readonly requestId: string }).requestId;
      }),
      Story.do("B links with its swap", (state) =>
        Effect.map(linkNow(state, user, hostB, { swapId: swap.requestId }), (res) =>
          expect(res.status).toBe(200),
        ),
      ),
      tryLink(user, hostC),
      Story.response("the two computers of the swap hold the one place", expectFullNamingA),
      Story.do("B confirms that its tunnel is connected", (state) =>
        Effect.map(
          state.http("POST", `/v1/environments/${hostB.id}/remote-control-swap`, {
            headers: {
              authorization: `Bearer ${state.getLinkedHost(hostB).environmentCredential}`,
              "content-type": "application/json",
            },
            body: encodeJson({ cloudUserId: user.userId, requestId: swap.requestId }),
          }),
          (res) => expect(res.body).toEqual({ ok: true }),
        ),
      ),
      drainQueue,
      expectComputers("the place moved from A to B", user, {
        [hostA.id]: "manual",
        [hostB.id]: "cloudflare_tunnel",
      }),

      // The user pays for three computers. The relay still holds the answer "1" and no notice
      // arrived: A turns on because a refusal asks the service again first.
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      expectComputers("both computers are on", user, {
        [hostA.id]: "cloudflare_tunnel",
        [hostB.id]: "cloudflare_tunnel",
      }),
    );
  });

  it.effect("a sign-in reservation holds a place, and not against its own computer", () => {
    const story = billingOn("billing-plan-reservation");
    const user = Story.User.ref("user_bill_reserved");
    const hostA = Story.Host.ref("env-bill-reserved-a");
    const hostB = Story.Host.ref("env-bill-reserved-b");
    const reservation = { requestId: "" };

    return story(
      setAccount(user, BASIC),
      clientPost(user, `/v1/client/environment-links/${hostA.id}/remote-control-reservation`),
      Story.response("A signs in first and installs the tunnel program", (res) => {
        expect(res.body).toMatchObject({ decision: "open" });
        reservation.requestId = (res.body as { readonly requestId: string }).requestId;
      }),
      tryLink(user, hostB),
      Story.response("B is turned on by hand meanwhile and finds the place taken", (res) => {
        expectPlanFull(res);
        // A has no link yet, so the relay has no name for it.
        expect((res.body as any).computersOn).toEqual([
          { environmentId: hostA.id, name: hostA.id },
        ]);
      }),
      Story.do("A links with its reservation", (state) =>
        Effect.map(linkNow(state, user, hostA, { reservationId: reservation.requestId }), (res) =>
          expect(res.status).toBe(200),
        ),
      ),
      expectComputers("A is the one computer that is on", user, {
        [hostA.id]: "cloudflare_tunnel",
      }),
    );
  });

  it.effect("an expired plan refuses also a computer that holds a place", () => {
    const story = billingOn("billing-plan-expired");
    const user = Story.User.ref("user_bill_expired");
    const hostA = Story.Host.ref("env-bill-expired-a");
    const hostB = Story.Host.ref("env-bill-expired-b");
    const asked = { current: 0 };

    return story(
      Story.User.link(user, hostA),
      setAccount(user, EXPIRED),
      accountChanged(user),
      Story.status(204),

      Story.do("count what was asked before the link", (state) => {
        asked.current = service(state).requestsTo("/v1/entitlement").length;
      }),
      tryLink(user, hostA),
      Story.response("A holds a place and is refused all the same", (res) => {
        expectPlanExpired(res);
        expect((res.body as any).expiredAt).toBe(SEVEN_DAYS_LATER);
      }),
      // The first question was not from the cache, and still the relay asked once more.
      Story.expect("the refusal came from a question that started after it first showed", (state) =>
        expect(service(state).requestsTo("/v1/entitlement")).toHaveLength(asked.current + 2),
      ),
      tryLink(user, hostB),
      Story.response("so is a new computer", expectPlanExpired),
      clientPost(user, `/v1/client/environment-links/${hostB.id}/remote-control-swap`, {
        replacedEnvironmentId: hostA.id,
      }),
      Story.response("and a switch", expectPlanExpired),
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
      expectComputers("A is still listed as on", user, { [hostA.id]: "cloudflare_tunnel" }),
    );
  });

  it.effect("a plan that ends while the tunnel is made refuses the link at its commit", () => {
    const story = billingOn("billing-plan-expires-mid-link");
    const user = Story.User.ref("user_bill_midlink");
    const hostA = Story.Host.ref("env-bill-midlink-a");
    const hostB = Story.Host.ref("env-bill-midlink-b");
    const planEnds = Effect.fn(function* (state: Story.StoryState) {
      service(state).setAccount(user.userId, EXPIRED);
      expect((yield* postAccountChanged(state, user)).status).toBe(204);
    });

    return story(
      Story.User.link(user, hostA),

      // A relinks. Its plan is good when the link starts and has ended when the link commits.
      Story.do("A's plan ends while Cloudflare works on its relink", (state) =>
        Effect.map(linkWhile(state, user, hostA, planEnds(state)), expectPlanExpired),
      ),
      expectComputers("the refused relink left A as it was", user, {
        [hostA.id]: "cloudflare_tunnel",
      }),

      // The same for a computer that is new: the tunnel this attempt made goes with it.
      setAccount(user, PRO),
      accountChanged(user),
      Story.do("B's plan ends while Cloudflare makes its tunnel", (state) =>
        Effect.map(linkWhile(state, user, hostB, planEnds(state)), expectPlanExpired),
      ),
      expectComputers("B has no link", user, { [hostA.id]: "cloudflare_tunnel" }),
      Story.expect("B's tunnel was made and then withdrawn; only A's is left", (state) => {
        expect(state.ctx.cloudflare.tunnels.size).toBe(2);
        expect(liveTunnels(state)).toHaveLength(1);
      }),
    );
  });

  it.effect("a reading that is no longer current under the lock decides nothing", () => {
    const story = billingOn("billing-plan-stale-reading");
    const noticed = Story.User.ref("user_bill_stale_notice");
    const timed = Story.User.ref("user_bill_stale_time");
    const noticedHost = Story.Host.ref("env-bill-stale-notice");
    const timedHost = Story.Host.ref("env-bill-stale-time");
    // The cached answer goes, with the version it had: the commit asks the service.
    const forgetCachedAnswer = (state: Story.StoryState, user: Story.UserRef) =>
      Effect.map(postAccountChanged(state, user), (res) => expect(res.status).toBe(204));
    const expectNoLink = (label: string, user: Story.UserRef) => [
      ...expectComputers(label, user, {}),
      Story.expect("and the tunnel this attempt made is withdrawn", (state) =>
        expect(liveTunnels(state)).toHaveLength(0),
      ),
    ];

    return story(
      // The commit read "Pro". The plan ends and its notice arrives before the commit locks.
      setAccount(noticed, PRO),
      Story.do("the plan ends between the commit's reading and its lock", (state) =>
        Effect.map(
          linkWhile(
            state,
            noticed,
            noticedHost,
            Effect.gen(function* () {
              yield* forgetCachedAnswer(state, noticed);
              betweenNextReadingAndItsDecision(
                state,
                Effect.gen(function* () {
                  service(state).setAccount(noticed.userId, EXPIRED);
                  expect((yield* postAccountChanged(state, noticed)).status).toBe(204);
                }),
              );
            }),
          ),
          expectPlanExpired,
        ),
      ),
      ...expectNoLink("the reading from before the notice turned nothing on", noticed),

      // The commit read a plan that ends in 2 seconds, and waits 3 for the lock. No notice.
      setAccount(timed, PRO),
      Story.do("the plan ends by time while the commit waits for the lock", (state) =>
        Effect.map(
          linkWhile(
            state,
            timed,
            timedHost,
            Effect.gen(function* () {
              const endsAt = yield* service(state).timeFromNow(2_000);
              service(state).setAccount(timed.userId, {
                ...PRO,
                validUntil: endsAt,
                nextChangeAt: endsAt,
              });
              yield* forgetCachedAnswer(state, timed);
              betweenNextReadingAndItsDecision(
                state,
                Effect.gen(function* () {
                  yield* TestClock.adjust("3 seconds");
                  service(state).setAccount(timed.userId, { ...EXPIRED, expiredAt: endsAt });
                }),
              );
            }),
          ),
          expectPlanExpired,
        ),
      ),
      ...expectNoLink("the reading from before the plan's end turned nothing on", timed),
    );
  });

  it.effect("a refusal is not made from a reading that the account has moved past", () => {
    const story = billingOn("billing-plan-paid-meanwhile");
    const noticed = Story.User.ref("user_bill_paid_notice");
    const quiet = Story.User.ref("user_bill_paid_quiet");
    const noticedHost = Story.Host.ref("env-bill-paid-notice");
    const quietHost = Story.Host.ref("env-bill-paid-quiet");

    return story(
      // The relay's first question got "expired", not from the cache. The user pays, and the
      // relay hears of the newer version before it decides.
      setAccount(noticed, EXPIRED),
      Story.do("the user pays between the reading and the decision", (state) =>
        betweenNextReadingAndItsDecision(
          state,
          Effect.gen(function* () {
            service(state).setAccount(noticed.userId, PRO);
            expect((yield* postAccountChanged(state, noticed)).status).toBe(204);
          }),
        ),
      ),
      Story.User.link(noticed, noticedHost),

      // The same without a notice: the question after the refusal first showed finds the plan.
      setAccount(quiet, EXPIRED),
      Story.do("the user pays while the first answer is on its way, and no notice comes", (state) =>
        service(state).betweenNextAnswerAndItsArrival(
          Effect.sync(() => service(state).setAccount(quiet.userId, PRO)),
        ),
      ),
      Story.User.link(quiet, quietHost),
      ...expectComputers("the paid account is on", quiet, { [quietHost.id]: "cloudflare_tunnel" }),
    );
  });

  it.effect(
    "without an answer the relay's own limit of three decides, with its own refusal",
    () => {
      const story = billingOn("billing-no-plan");
      const user = Story.User.ref("user_bill_noplan");
      const garbled = Story.User.ref("user_bill_garbled");
      const cached = Story.User.ref("user_bill_cached_basic");
      const hosts = ["a", "b", "c", "d"].map((name) => Story.Host.ref(`env-bill-noplan-${name}`));
      const garbledHost = Story.Host.ref("env-bill-garbled");
      const cachedHostA = Story.Host.ref("env-bill-cached-a");
      const cachedHostB = Story.Host.ref("env-bill-cached-b");

      return story(
        // The account's plan allows one computer, and the service is down from the start.
        setAccount(user, BASIC),
        setDown(true),
        Story.User.link(user, hosts[0]!),
        Story.User.link(user, hosts[1]!),
        Story.User.link(user, hosts[2]!),
        tryLink(user, hosts[3]!),
        Story.response("the fourth computer is refused as it is with billing off", (res) => {
          expectError(
            403,
            "RelayEnvironmentLinkLimitExceededError",
            "environment_link_limit_exceeded",
          )(res);
          expect((res.body as any).maxTunnels).toBe(3);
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

        // The relay holds "one computer" for this account, and the question before the
        // refusal gets no answer: no plan, so the second computer is not refused.
        setAccount(cached, BASIC),
        Story.User.link(cached, cachedHostA),
        setDown(true),
        Story.User.link(cached, cachedHostB),
      );
    },
  );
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
        setAccount(user, PRO),
        getPlan(user),
        Story.ok({ billing: "on", status: "paid", plan: "pro", limit: 3, version: 1 }),
        Story.advance("59 seconds"),
        getPlan(user),
        asked("two reads within a minute ask once", 1),
        Story.advance("2 seconds"),
        getPlan(user),
        asked("after a minute the relay asks again", 2),

        setAccount(user, BASIC),
        accountChanged(user, { secret: "not-the-secret" }),
        Story.status(401),
        getPlan(user),
        Story.ok({ plan: "pro" }),
        asked("a notice with the wrong secret changes nothing and asks nothing", 2),
        accountChanged(user),
        Story.status(204),
        getPlan(user),
        Story.ok({ plan: "basic" }),
        asked("the real notice makes the next read ask, once", 3),
        accountChanged(stranger),
        Story.response("a notice about an account the relay does not know is a success", (res) =>
          expect(res.status).toBe(204),
        ),

        // The plan ends in 10 seconds: the answer is not used after that moment.
        Story.do("the plan ends in 10 seconds", (state) =>
          Effect.map(service(state).timeFromNow(10_000), (endsAt) =>
            service(state).setAccount(user.userId, {
              ...BASIC,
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
      );
    },
  );

  it.effect("an answer older than a change the relay heard of is not used", () => {
    const story = billingOn("billing-cache-version");
    const user = Story.User.ref("user_bill_version");
    const ahead = Story.User.ref("user_bill_version_ahead");

    return story(
      // The relay's first question about the account is on its way when the account changes:
      // the notice arrives first, for an account the relay has no row for, and the answer after.
      setAccount(user, BASIC),
      Story.do("the user pays for Pro while the relay's question is on its way", (state) =>
        service(state).betweenNextAnswerAndItsArrival(
          Effect.gen(function* () {
            service(state).setAccount(user.userId, PRO);
            expect((yield* postAccountChanged(state, user)).status).toBe(204);
          }),
        ),
      ),
      getPlan(user),
      Story.ok({ billing: "on", plan: "pro", limit: 3, version: 2 }),
      expectRequests(
        "the older answer was dropped and the relay asked again",
        "/v1/entitlement",
        2,
      ),
      getPlan(user),
      expectRequests("the newer answer is the one that was kept", "/v1/entitlement", 2),

      // A service that keeps answering with less than the relay heard of is not believed,
      // and not asked for ever: the relay has no plan for this request.
      setAccount(ahead, BASIC),
      accountChanged(ahead, { version: 99 }),
      getPlan(ahead),
      Story.response("no answer is new enough", (res) => {
        expect(res.status).toBe(500);
        expect((res.body as any).reason).toBe("upstream_unavailable");
      }),
      expectRequests("after one question and two more", "/v1/entitlement", 5),
    );
  });
});

describe("Billing on: the trial starts with the first turn-on", () => {
  it.effect(
    "the first link with a tunnel records the start, and it is reported after the response",
    () => {
      const story = billingOn("billing-trial-start");
      const user = Story.User.ref("user_bill_trial");
      const quiet = Story.User.ref("user_bill_trial_quiet");
      const hostA = Story.Host.ref("env-bill-trial-a", { label: "First" });
      const hostB = Story.Host.ref("env-bill-trial-b");
      const quietHost = Story.Host.ref("env-bill-trial-quiet");
      const failedHost = Story.Host.ref("env-bill-trial-failed");

      return story(
        // A reservation, a link without a tunnel and a link whose tunnel fails start nothing.
        clientPost(
          quiet,
          `/v1/client/environment-links/${quietHost.id}/remote-control-reservation`,
        ),
        Story.ok(),
        linkWithoutTunnel(quiet, quietHost),
        Story.Cloudflare.failTunnelOp("tunnel.create"),
        tryLink(quiet, failedHost),
        Story.response("the tunnel could not be made", (res) => expect(res.status).toBe(503)),
        Story.Cloudflare.clearFailures(),
        drainQueue,
        Story.cron(),
        Story.expect("nothing was recorded or reported", (state) =>
          Effect.gen(function* () {
            const rows = yield* accountRows(state, quiet);
            expect(rows.every((row) => row.firstOpenedAt === null)).toBe(true);
            expect(trialStartRequests(state)).toHaveLength(0);
          }),
        ),

        Story.advance("90 seconds"),
        Story.User.link(user, hostA),
        Story.expect("the link answered without telling the billing service", (state) =>
          Effect.gen(function* () {
            expect(trialStartRequests(state)).toHaveLength(0);
            const [row] = yield* accountRows(state, user);
            expect(row?.firstOpenedAt).toBe("2026-12-21T12:01:30.000Z");
            expect(row?.trialReportedAt).toBeNull();
            expect(state.ctx.queues.tunnelReleaseJobs).toContainEqual({
              kind: "billing_trial_start",
              userId: user.userId,
            });
          }),
        ),
        Story.advance("2 seconds"),
        drainQueue,
        Story.expect("the queue told the service the time of the commit", (state) =>
          Effect.gen(function* () {
            expect(trialStartRequests(state)).toEqual([
              { userId: user.userId, startTrial: { startedAt: "2026-12-21T12:01:30.000Z" } },
            ]);
            expect((yield* accountRows(state, user))[0]?.trialReportedAt).toBe(
              "2026-12-21T12:01:32.000Z",
            );
          }),
        ),

        Story.advance("1 hour"),
        Story.User.link(user, hostB),
        drainQueue,
        Story.cron(),
        Story.expect("a second computer and the cron report nothing more", (state) =>
          expect(trialStartRequests(state)).toHaveLength(1),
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
          offers: BillingService.FAKE_OFFERS,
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
    },
  );

  it.effect("a start the service did not hear is reported by the cron, once", () => {
    const story = billingOn("billing-trial-retry");
    const user = Story.User.ref("user_bill_trial_retry");
    const hostA = Story.Host.ref("env-bill-trial-retry-a");
    const asked = { current: 0 };

    return story(
      setDown(true),
      Story.User.link(user, hostA),
      drainQueue,
      Story.expect("the start waits", (state) =>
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

  it.effect("a start the service refuses for one account does not hold up the others", () => {
    const story = billingOn("billing-trial-refused");
    const refused = Story.User.ref("user_bill_trial_refused");
    const second = Story.User.ref("user_bill_trial_second");
    const third = Story.User.ref("user_bill_trial_third");
    const reportedFor = (state: Story.StoryState) =>
      trialStartRequests(state).map((body) => body.userId);

    return story(
      // The queue takes no job, so the cron is the only one that reports. Three starts wait
      // for it, the oldest of an account the service refuses.
      Story.do("the queue refuses every job", (state) => state.ctx.queues.failCleanupEnqueue()),
      Story.User.link(refused, Story.Host.ref("env-bill-trial-refused")),
      Story.advance("1 minute"),
      Story.User.link(second, Story.Host.ref("env-bill-trial-second")),
      Story.do("the service refuses one account", (state) =>
        service(state).setRefused(refused.userId, true),
      ),

      Story.cron(),
      Story.expect("the cron went on to the next account", (state) =>
        Effect.gen(function* () {
          expect(reportedFor(state)).toEqual([refused.userId, second.userId]);
          expect(service(state).trialStarts.has(second.userId)).toBe(true);
          expect((yield* accountRows(state, refused))[0]?.trialReportedAt).toBeNull();
        }),
      ),

      Story.advance("1 minute"),
      Story.User.link(third, Story.Host.ref("env-bill-trial-third")),
      Story.cron(),
      Story.expect("the refused start is tried after the one that is new", (state) =>
        expect(reportedFor(state).slice(2)).toEqual([third.userId, refused.userId]),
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
    const expectNotTheirs = expectError(
      404,
      "RelayPlanComputerNotFoundError",
      "plan_computer_not_found",
    );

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
      Story.response("a computer of another account is refused as the buyer", expectNotTheirs),
      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "pro",
        keepEnvironmentId: strangerHost.id,
        locale: "en",
      }),
      Story.response("and as the computer to keep", expectNotTheirs),

      clientPost(user, "/v1/client/plan/orders-link", { locale: "ja" }),
      Story.response("the orders link is signed the same way and carries no email", (res) => {
        expect(res.status).toBe(200);
        expect(readLinkToken((res.body as { readonly url: string }).url, "/orders")).toEqual({
          purpose: "orders",
          userId: user.userId,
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

      return story(
        readOffers,
        Story.ok({ billing: "on", offers: BillingService.FAKE_OFFERS }),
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
  it.effect(
    "the cron tells the billing service a minute later, and again when it could not",
    () => {
      const story = billingOn("billing-account-deletion");
      const user = Story.User.ref("user_bill_deleted");
      const unlucky = Story.User.ref("user_bill_deleted_unlucky");
      const refused = Story.User.ref("user_bill_deleted_refused");
      const told = (state: Story.StoryState) => service(state).deletedAccounts;
      const waiting = (state: Story.StoryState) =>
        Effect.map(deletionRows(state), (rows) => rows.map((row) => row.userId).toSorted());

      return story(
        Story.User.link(user, Story.Host.ref("env-bill-deleted-a")),
        Story.User.link(unlucky, Story.Host.ref("env-bill-deleted-b")),
        Story.User.link(refused, Story.Host.ref("env-bill-deleted-c")),
        drainQueue,

        deleteUser(user),
        Story.advance("59 seconds"),
        Story.cron(),
        ...expectComputers("the relay's own deletion finished", user, {}),
        Story.expect("the service is not told within the minute", (state) =>
          Effect.gen(function* () {
            expect(told(state)).toEqual([]);
            expect(yield* accountRows(state, user)).toHaveLength(0);
            expect(yield* waiting(state)).toEqual([user.userId]);
          }),
        ),
        Story.advance("1 second"),
        Story.cron(),
        Story.expect("then the cron told it, and nothing of the account is left", (state) =>
          Effect.gen(function* () {
            expect(told(state)).toEqual([user.userId]);
            expect(service(state).knows(user.userId)).toBe(false);
            expect(yield* waiting(state)).toEqual([]);
          }),
        ),

        setDown(true),
        deleteUser(unlucky),
        deleteUser(refused),
        Story.advance("61 seconds"),
        Story.cron(),
        ...expectComputers("the relay's own deletion finished without the service", unlucky, {}),
        Story.expect("the accounts wait to be told", (state) =>
          Effect.gen(function* () {
            expect(yield* accountRows(state, unlucky)).toHaveLength(0);
            expect(yield* waiting(state)).toEqual([unlucky.userId, refused.userId].toSorted());
            expect(told(state)).toEqual([user.userId]);
          }),
        ),

        // The service is back and refuses one of the accounts. The other is told.
        setDown(false),
        Story.do("the service refuses one account", (state) =>
          service(state).setRefused(refused.userId, true),
        ),
        Story.advance("31 minutes"),
        Story.cron(),
        Story.expect("the cron told the service about every account but the refused one", (state) =>
          Effect.gen(function* () {
            expect(told(state)).toContain(unlucky.userId);
            expect(told(state)).not.toContain(refused.userId);
            expect(yield* waiting(state)).toEqual([refused.userId]);
          }),
        ),
        Story.do("the service accepts the account again", (state) =>
          service(state).setRefused(refused.userId, false),
        ),
        Story.cron(),
        Story.expect("and the last account is told", (state) =>
          Effect.gen(function* () {
            expect(told(state)).toContain(refused.userId);
            expect(yield* waiting(state)).toEqual([]);
          }),
        ),
      );
    },
  );

  it.effect("the cron's two passes do not wait for each other", () => {
    const story = billingOn("billing-cron-passes");
    const gone = Story.User.ref("user_bill_passes_gone");
    const goneLater = Story.User.ref("user_bill_passes_gone_later");
    const starting = Story.User.ref("user_bill_passes_starting");
    const pathDown = (path: string, down: boolean) =>
      Story.do(`${path} is ${down ? "down" : "up"}`, (state) =>
        service(state).setPathDown(path, down),
      );
    const reportedAt = (state: Story.StoryState) =>
      Effect.map(accountRows(state, starting), (rows) => rows[0]?.trialReportedAt ?? null);

    return story(
      Story.User.link(gone, Story.Host.ref("env-bill-passes-gone")),
      Story.User.link(goneLater, Story.Host.ref("env-bill-passes-gone-later")),
      drainQueue,
      deleteUser(gone),

      // Trial reports get no answer, run after run. The deletions are told all the same.
      pathDown("/v1/entitlement", true),
      Story.User.link(starting, Story.Host.ref("env-bill-passes-starting")),
      drainQueue,
      Story.advance("61 seconds"),
      Story.cron(),
      Story.advance("5 minutes"),
      Story.cron(),
      Story.expect("the deletion was told while the report still waits", (state) =>
        Effect.gen(function* () {
          expect(trialStartRequests(state, starting).length).toBeGreaterThanOrEqual(2);
          expect(yield* reportedAt(state)).toBeNull();
          expect(service(state).deletedAccounts).toEqual([gone.userId]);
          expect(yield* deletionRows(state)).toHaveLength(0);
        }),
      ),

      // The other way round: deletions get no answer, and the report goes out.
      pathDown("/v1/entitlement", false),
      pathDown("/v1/accounts/delete", true),
      deleteUser(goneLater),
      Story.advance("61 seconds"),
      Story.cron(),
      Story.expect("the trial was reported while the deletion still waits", (state) =>
        Effect.gen(function* () {
          expect(yield* reportedAt(state)).not.toBeNull();
          expect(service(state).deletedAccounts).toEqual([gone.userId]);
          expect((yield* deletionRows(state)).map((row) => row.userId)).toEqual([goneLater.userId]);
        }),
      ),
    );
  });

  it.effect("nothing is written or reported for an account once its deletion is recorded", () => {
    const story = billingOn("billing-deletion-overlap");
    const before = Story.User.ref("user_bill_overlap_before");
    const during = Story.User.ref("user_bill_overlap_during");

    return story(
      // A trial start waits in the queue when the account is deleted.
      Story.User.link(before, Story.Host.ref("env-bill-overlap-before")),
      deleteUser(before),
      Story.expect("the account's billing row went with the record of the deletion", (state) =>
        Effect.map(accountRows(state, before), (rows) => expect(rows).toHaveLength(0)),
      ),
      drainQueue,
      Story.expect("the queued report sent nothing", (state) =>
        expect(trialStartRequests(state, before)).toHaveLength(0),
      ),
      // The session is good for some minutes more, and reads its plan.
      getPlan(before),
      Story.ok({ billing: "on" }),
      Story.expect("the answer was not kept", (state) =>
        Effect.map(accountRows(state, before), (rows) => expect(rows).toHaveLength(0)),
      ),

      // The other order: the account is deleted while its report is on its way.
      Story.User.link(during, Story.Host.ref("env-bill-overlap-during")),
      Story.do("the account is deleted while the queue reports its trial start", (state) =>
        Effect.gen(function* () {
          service(state).betweenNextAnswerAndItsArrival(
            Effect.map(postUserDeleted(state, during), (res) => expect(res.status).toBe(200)),
          );
          yield* state.ctx.drainTunnelReleaseQueue();
        }),
      ),
      Story.cron(),
      Story.expect(
        "the report made a trial at the service, wrote nothing here, and the service is not told yet",
        (state) =>
          Effect.gen(function* () {
            expect(trialStartRequests(state, during)).toHaveLength(1);
            expect(service(state).knows(during.userId)).toBe(true);
            expect(service(state).deletedAccounts).not.toContain(during.userId);
            expect(yield* accountRows(state, during)).toHaveLength(0);
          }),
      ),
      // A minute is longer than any request: the report has ended, and the deletion is last.
      Story.advance("61 seconds"),
      Story.cron(),
      Story.expect(
        "the service keeps nothing of the account, and neither does the relay",
        (state) =>
          Effect.gen(function* () {
            expect(service(state).deletedAccounts).toContain(during.userId);
            expect(service(state).knows(during.userId)).toBe(false);
            expect(trialStartRequests(state, during)).toHaveLength(1);
            expect(yield* accountRows(state, during)).toHaveLength(0);
            expect(yield* deletionRows(state)).toHaveLength(0);
          }),
      ),
    );
  });
});
