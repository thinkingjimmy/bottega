/**
 * [INPUT]: The real relay runtime, fake Cloudflare, in-memory Postgres, and the in-memory billing service of the story testkit.
 * [OUTPUT]: Proves what the plan means for a request, with billing on. An ended plan gives no credential to connect, by a reading that is still current and an end that was confirmed, also when the plan ends or is paid while it is looked up. A tunnel recovery is refused before Cloudflare, typed, with the time to ask again by the age of the end, after "off"; a plan that ends while the tunnel is made gets no tunnel and the tunnel is given back; a registration and a recovery give one answer. Each computer a purchase was started on asks again fast for its own half hour. No reservation at sign-in, also when the plan ends while the reservation waits for the lock, and no question when the account closes anyway. Computers listed as paused. No push to phones, also from a queued job or a replay, with one question a minute; only the job that ends a Live Activity card passes. Also the time a computer reads its plan again, by one rule in every answer, with billing on and off; and the batch read of plans.
 * [POS]: Story coverage for infra/relay/src/bottega/billing/planRequests.ts, planRecovery.ts and purchaseStarts.ts, and for the plan in remoteControlReservations.ts. Billing.story.ts proves that nothing of this asks the billing service with billing off.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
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
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const encodeJson = (value: unknown) => JSON.stringify(value);
const iso = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));

const service = (state: Story.StoryState) => state.ctx.http.billing;

/** A story with billing on. It ends with the check that no request to the service came from inside a transaction. */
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

const clientPost = (user: Story.UserRef, path: string, body?: unknown): Story.StoryStep =>
  Story.do(`${user.userId} posts ${path}`, (state) =>
    Effect.asVoid(
      state.http("POST", path, {
        headers: { ...bearer(state, user), "content-type": "application/json" },
        ...(body === undefined ? {} : { body: encodeJson(body) }),
      }),
    ),
  );

const hostGetPlan = (host: Story.HostRef): Story.StoryStep =>
  Story.do(`${host.id} reads its plan`, (state) =>
    Effect.asVoid(
      state.http("GET", `/v1/environments/${host.id}/plan`, {
        headers: { authorization: `Bearer ${state.getLinkedHost(host).environmentCredential}` },
      }),
    ),
  );

const linkWithoutTunnel = (user: Story.UserRef, host: Story.HostRef) =>
  Story.User.link(user, host, { managedTunnelsEnabled: false, registerResponder: false });

/** A link with a tunnel that names a pending swap: a challenge, the host's proof, and the link. */
const linkWithSwap = (user: Story.UserRef, host: Story.HostRef, swapId: () => string) =>
  Story.do(`${user.userId} links ${host.id} with its swap`, (state) =>
    Effect.gen(function* () {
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
        body: encodeJson({ ...capabilities, proof, remoteControlSwapId: swapId() }),
      });
      expect(linked.status).toBe(200);
      yield* state.recordLinkResponse(user, host, linked);
    }),
  );

const setAccount = (
  user: Story.UserRef,
  account: BillingService.FakeBillingAccount,
): Story.StoryStep =>
  Story.do(
    `the billing service answers ${account.status}/${account.limit} for ${user.userId}`,
    (state) => service(state).setAccount(user.userId, account),
  );

/** The plan ended this long before the story's clock. An ended plan is never kept, so no notice is needed after the first. */
const endedFor = (user: Story.UserRef, seconds: number): Story.StoryStep =>
  Story.do(`the plan of ${user.userId} ended ${seconds} seconds ago`, (state) =>
    Effect.map(service(state).timeFromNow(-seconds * 1_000), (expiredAt) =>
      service(state).setAccount(user.userId, { status: "expired", limit: 0, expiredAt }),
    ),
  );

/** The notice names the account's version at the moment it is sent. */
const postAccountChanged = (state: Story.StoryState, user: Story.UserRef) =>
  Effect.suspend(() =>
    state.http("POST", "/v1/internal/billing/account-changed", {
      headers: {
        authorization: `Bearer ${BillingService.TEST_BILLING_API_SECRET}`,
        "content-type": "application/json",
      },
      body: encodeJson({ userId: user.userId, version: service(state).versionOf(user.userId) }),
    }),
  ).pipe(Effect.map((res) => expect(res.status).toBe(204)));

/** The billing service tells the relay that the account changed: what the relay kept is dropped. */
const accountChanged = (user: Story.UserRef): Story.StoryStep =>
  Story.do(`the billing service says ${user.userId} changed`, (state) =>
    postAccountChanged(state, user),
  );

/** `act` runs once, after the service made its next plan answer and before the relay has it. */
const whileThePlanIsLookedUp = (state: Story.StoryState, act: Effect.Effect<void>) =>
  service(state).betweenNextAnswerAndItsArrival(act);

/** `act` runs once, after the relay has its next plan answer and before the transaction that decides with it. */
const betweenNextReadingAndItsDecision = (state: Story.StoryState, act: Effect.Effect<void>) =>
  service(state).betweenNextAnswerAndItsArrival(
    Effect.sync(() => state.ctx.beforeNextTransaction(act)),
  );

const liveTunnels = (state: Story.StoryState) =>
  Array.from(state.ctx.cloudflare.tunnels.values()).filter((tunnel) => tunnel.deletedAt === null);

const setDown = (down: boolean): Story.StoryStep =>
  Story.do(`the billing service is ${down ? "down" : "up"}`, (state) =>
    service(state).setDown(down),
  );

const TRIAL: BillingService.FakeBillingAccount = {
  status: "trial",
  limit: 3,
  trialEndsAt: SEVEN_DAYS_LATER,
  nextChangeAt: SEVEN_DAYS_LATER,
};
const BASIC: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "basic",
  limit: 1,
  validUntil: A_YEAR_LATER,
  nextChangeAt: A_YEAR_LATER,
};
const PRO: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "pro",
  limit: 3,
  validUntil: A_YEAR_LATER,
  nextChangeAt: A_YEAR_LATER,
};

const expectError = (status: number, code: string) => (res: Story.StoryResponse) => {
  expect(res.status).toBe(status);
  expect((res.body as any).code).toBe(code);
};
const expectRemoteControlOff = expectError(409, "remote_control_off");

/** A refusal of the plan that tells the computer to ask again this long after the story's clock. */
const expectRefusal = (
  label: string,
  code: "plan_expired" | "plan_full",
  retryInSeconds: number,
): Story.StoryStep =>
  Story.response(label, (res) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      expectError(403, code)(res);
      expect((res.body as any).retryAt).toBe(iso(now + retryInSeconds * 1_000));
    }),
  );

const entitlementQuestions = (state: Story.StoryState) =>
  service(state).requestsTo("/v1/entitlement").length;

describe("Billing on: an ended plan and a device that connects", () => {
  it.effect("an ended plan gives no credential, and a plan the relay cannot read gives one", () => {
    const story = billingOn("billing-requests-connect");
    const user = Story.User.ref("user_req_connect");
    const hostA = Story.Host.ref("env-req-connect-a");
    const hostB = Story.Host.ref("env-req-connect-b");
    const asked = { current: 0 };
    const expectCredential = (label: string) =>
      Story.response(label, (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).credential).toEqual(expect.any(String));
      });

    return story(
      setAccount(user, TRIAL),
      Story.User.link(user, hostA),
      linkWithoutTunnel(user, hostB),
      Story.User.connect(user, hostA),
      expectCredential("a device of an account on trial connects"),
      setAccount(user, PRO),
      accountChanged(user),
      Story.User.connect(user, hostA),
      expectCredential("and of a paid account"),

      endedFor(user, DAY),
      accountChanged(user),
      Story.User.connect(user, hostA),
      Story.response("the ended plan gives no credential", (res) => {
        expectError(403, "plan_expired")(res);
        expect((res.body as any)._tag).toBe("RelayPlanExpiredError");
        // A device does not ask again by itself: the time to ask again is a computer's.
        expect((res.body as any).retryAt).toBeUndefined();
      }),

      // "Off" comes first, and the plan of a computer that is off is not asked for.
      Story.do("count what was asked so far", (state) => {
        asked.current = entitlementQuestions(state);
      }),
      Story.User.connect(user, hostB),
      Story.response("a computer whose remote control is off answers that", (res) => {
        expectError(403, "environment_connect_not_authorized")(res);
        expect((res.body as any).reason).toBe("endpoint_provider_not_managed");
      }),
      Story.expect("and nobody was asked about its plan", (state) =>
        expect(entitlementQuestions(state)).toBe(asked.current),
      ),

      // Rule 19: the relay refuses nothing by a plan it cannot read.
      setDown(true),
      Story.User.connect(user, hostA),
      expectCredential("with the service down the credential is made"),
      setDown(false),
      // The Worker instance does not ask a service that did not answer for 10 seconds.
      Story.advance("10 seconds"),
      Story.User.connect(user, hostA),
      Story.response(
        "and refused again once the service answers",
        expectError(403, "plan_expired"),
      ),
    );
  });

  it.effect("the credential follows a plan that changes while it is looked up", () => {
    const story = billingOn("billing-requests-connect-races");
    const ending = Story.User.ref("user_req_race_ending");
    const timed = Story.User.ref("user_req_race_timed");
    const paying = Story.User.ref("user_req_race_paying");
    const quiet = Story.User.ref("user_req_race_quiet");
    const endingHost = Story.Host.ref("env-req-race-ending");
    const timedHost = Story.Host.ref("env-req-race-timed");
    const payingHost = Story.Host.ref("env-req-race-paying");
    const quietHost = Story.Host.ref("env-req-race-quiet");
    const expectCredential = (label: string) =>
      Story.response(label, (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).credential).toEqual(expect.any(String));
      });
    const endNow = (state: Story.StoryState, user: Story.UserRef) =>
      Effect.map(service(state).timeFromNow(0), (expiredAt) =>
        service(state).setAccount(user.userId, { status: "expired", limit: 0, expiredAt }),
      );

    return story(
      // The relay's question got "trial". The plan ends and its notice arrives before the
      // relay has that answer: the reading is older than what the relay heard of.
      setAccount(ending, TRIAL),
      Story.User.link(ending, endingHost),
      Story.do("the plan ends while it is looked up, and the notice arrives", (state) =>
        Effect.map(postAccountChanged(state, ending), () =>
          whileThePlanIsLookedUp(
            state,
            Effect.andThen(endNow(state, ending), postAccountChanged(state, ending)),
          ),
        ),
      ),
      Story.User.connect(ending, endingHost),
      Story.response("the reading from before the end gives no credential", (res) =>
        expectError(403, "plan_expired")(res),
      ),

      // The same without a notice: the answer says the plan ends in 2 seconds, and takes 3.
      setAccount(timed, PRO),
      Story.User.link(timed, timedHost),
      Story.do("the plan ends by time while it is looked up", (state) =>
        Effect.gen(function* () {
          const endsAt = yield* service(state).timeFromNow(2_000);
          service(state).setAccount(timed.userId, {
            ...PRO,
            validUntil: endsAt,
            nextChangeAt: endsAt,
          });
          yield* postAccountChanged(state, timed);
          whileThePlanIsLookedUp(
            state,
            Effect.gen(function* () {
              yield* TestClock.adjust("3 seconds");
              service(state).setAccount(timed.userId, {
                status: "expired",
                limit: 0,
                expiredAt: endsAt,
              });
            }),
          );
        }),
      ),
      Story.User.connect(timed, timedHost),
      Story.response("the reading that ran out gives no credential", (res) =>
        expectError(403, "plan_expired")(res),
      ),

      // The relay's question got "expired". The user pays, and the notice arrives before the
      // relay has that answer.
      Story.User.link(paying, payingHost),
      endedFor(paying, DAY),
      accountChanged(paying),
      Story.do("the user pays while the plan is looked up, and the notice arrives", (state) =>
        whileThePlanIsLookedUp(
          state,
          Effect.suspend(() => {
            service(state).setAccount(paying.userId, PRO);
            return postAccountChanged(state, paying);
          }),
        ),
      ),
      Story.User.connect(paying, payingHost),
      expectCredential("the reading from before the payment refuses nothing"),

      // The same without a notice: the question after the end first showed finds the plan.
      Story.User.link(quiet, quietHost),
      endedFor(quiet, DAY),
      accountChanged(quiet),
      Story.do("the user pays while the first answer is on its way, and no notice comes", (state) =>
        whileThePlanIsLookedUp(
          state,
          Effect.sync(() => service(state).setAccount(quiet.userId, PRO)),
        ),
      ),
      Story.User.connect(quiet, quietHost),
      expectCredential("an end is confirmed before it refuses"),
    );
  });
});

describe("Billing on: an ended plan and a computer that asks for its tunnel", () => {
  it.effect(
    "the recovery is refused before Cloudflare, with a wait that grows with the time since the end",
    () => {
      const story = billingOn("billing-requests-recovery");
      const user = Story.User.ref("user_req_recover");
      const hostA = Story.Host.ref("env-req-recover-a");
      const cloudflareCalls = { current: 0 };
      const tunnelId = { current: "" };

      return story(
        Story.User.link(user, hostA),
        Story.Host.registerRecovery(hostA),
        Story.ok({ status: "ready" }),
        Story.do("remember A's tunnel and the calls to Cloudflare so far", (state) => {
          tunnelId.current = state.getLinkedHost(hostA).tunnelId!;
          cloudflareCalls.current = state.ctx.cloudflare.calls.length;
        }),

        endedFor(user, DAY),
        accountChanged(user),
        Story.Host.recoverTunnel(hostA),
        expectRefusal("a day after the end A asks again in 5 minutes", "plan_expired", 5 * MINUTE),
        Story.response("and reads when the plan ended", (res, state) =>
          Effect.map(service(state).timeFromNow(-DAY * 1_000), (endedAt) =>
            expect((res.body as any).expiredAt).toBe(endedAt),
          ),
        ),
        Story.Host.registerRecovery(hostA),
        expectRefusal("the recovery that provisions nothing says the same", "plan_expired", 300),

        // The wait by the age of the end, at each edge: under 7 days, 7 to 30 days, over 30.
        ...(
          [
            ["a second before 7 days", 7 * DAY - 1, 5 * MINUTE],
            ["7 days", 7 * DAY, HOUR],
            ["30 days", 30 * DAY, HOUR],
            ["a second after 30 days", 30 * DAY + 1, DAY],
          ] as const
        ).flatMap(([age, ended, wait]) => [
          endedFor(user, ended),
          Story.Host.recoverTunnel(hostA),
          expectRefusal(
            `${age} after the end A asks again in ${wait / MINUTE} minutes`,
            "plan_expired",
            wait,
          ),
        ]),
        Story.expect("no refusal asked anything of Cloudflare", (state) => {
          expect(state.ctx.cloudflare.calls).toHaveLength(cloudflareCalls.current);
          expect(state.getLinkedHost(hostA).tunnelId).toBe(tunnelId.current);
        }),

        // A computer that was turned off reads "off", not the plan: it does not wait for a plan.
        Story.User.turnOffRemoteControl(user, hostA),
        Story.ok({ ok: true }),
        Story.Host.recoverTunnel(hostA),
        Story.response("off comes before the ended plan", expectRemoteControlOff),
        Story.Host.registerRecovery(hostA),
        Story.response("also for the recovery that provisions nothing", expectRemoteControlOff),
      );
    },
  );

  it.effect("a plan that ends while the tunnel is made gets no tunnel", () => {
    const story = billingOn("billing-requests-recovery-midway");
    const user = Story.User.ref("user_req_midway");
    const hostA = Story.Host.ref("env-req-midway-a");

    return story(
      setAccount(user, TRIAL),
      Story.User.link(user, hostA),
      // A sleeps: its idle tunnel is released, so its recovery makes a new one.
      Story.User.releaseTunnel(user, hostA),
      Story.ok({ ok: true }),
      Story.expect("A has no tunnel", (state) => expect(liveTunnels(state)).toHaveLength(0)),
      Story.do("the plan ends while Cloudflare works on A's recovery", (state) =>
        Effect.gen(function* () {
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
          // The recovery passed its check before provisioning: the plan was a trial.
          const recovery = yield* Effect.forkChild(Story.Host.recoverTunnel(hostA).run(state));
          yield* Deferred.await(atCloudflare);
          service(state).setAccount(user.userId, {
            status: "expired",
            limit: 0,
            expiredAt: yield* service(state).timeFromNow(0),
          });
          yield* postAccountChanged(state, user);
          yield* Deferred.succeed(cloudflareAnswers, undefined);
          yield* Fiber.join(recovery);
          state.ctx.cloudflare.onTunnelOp = undefined;
        }),
      ),
      expectRefusal(
        "the recovery answers the ended plan, not a tunnel",
        "plan_expired",
        5 * MINUTE,
      ),
      Story.expect("and the tunnel this attempt made is given back", (state) => {
        expect(state.ctx.cloudflare.calls.some((call) => call.op === "tunnel.create")).toBe(true);
        expect(liveTunnels(state)).toHaveLength(0);
      }),
    );
  });

  it.effect("a registration and a recovery give one answer", () => {
    const story = billingOn("billing-requests-registration");
    const user = Story.User.ref("user_req_downgrade");
    const swapper = Story.User.ref("user_req_swapper");
    const hostA = Story.Host.ref("env-req-downgrade-a");
    const hostB = Story.Host.ref("env-req-downgrade-b");
    const kept = Story.Host.ref("env-req-swap-kept", { label: "Studio Mac" });
    const incoming = Story.Host.ref("env-req-swap-incoming");
    const swap = { requestId: "" };
    const cloudflareCalls = { current: 0 };
    const expectFull = (label: string) => [
      expectRefusal(label, "plan_full", 5 * MINUTE),
      Story.response("and which computer is on", (res) => {
        expect((res.body as any).limit).toBe(1);
        expect((res.body as any).computersOn).toEqual([
          { environmentId: kept.id, name: "Studio Mac" },
        ]);
      }),
    ];

    return story(
      // A smaller plan: a computer that is on holds its place for both requests. Which
      // computers a smaller plan keeps is the cron's decision, not a recovery's.
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      setAccount(user, BASIC),
      accountChanged(user),
      Story.Host.registerRecovery(hostB),
      Story.ok({ status: "ready" }),
      Story.Host.recoverTunnel(hostB),
      Story.ok(),

      // The new computer of a pending switch shares the place of the one it replaces, so it
      // registers its recovery before it confirms, as with billing off.
      setAccount(swapper, BASIC),
      Story.User.link(swapper, kept),
      clientPost(swapper, `/v1/client/environment-links/${incoming.id}/remote-control-swap`, {
        replacedEnvironmentId: kept.id,
      }),
      Story.response("the incoming computer prepares to take the place", (res) => {
        expect(res.status).toBe(200);
        swap.requestId = (res.body as { readonly requestId: string }).requestId;
      }),
      linkWithSwap(swapper, incoming, () => swap.requestId),
      Story.Host.registerRecovery(incoming),
      Story.ok({ status: "ready" }),

      // The switch expires unconfirmed. The incoming computer has no place, for both requests.
      Story.advance("15 minutes"),
      Story.do("count the calls to Cloudflare so far", (state) => {
        cloudflareCalls.current = state.ctx.cloudflare.calls.length;
      }),
      Story.Host.registerRecovery(incoming),
      ...expectFull("its registration is told the plan is full"),
      Story.Host.recoverTunnel(incoming),
      ...expectFull("and so is its recovery"),
      Story.expect("neither asked anything of Cloudflare", (state) =>
        expect(state.ctx.cloudflare.calls).toHaveLength(cloudflareCalls.current),
      ),
    );
  });

  it.effect("each computer a purchase was started on asks again fast for its own half hour", () => {
    const story = billingOn("billing-requests-purchase");
    const user = Story.User.ref("user_req_buy", { email: "buyer@example.test" });
    const hostA = Story.Host.ref("env-req-buy-a");
    const hostB = Story.Host.ref("env-req-buy-b");
    const purchaseStarts = (state: Story.StoryState) =>
      Effect.map(
        Effect.promise(() =>
          state.ctx.db.select().from(RelaySchema.relayBottegaBillingPurchaseStarts),
        ),
        (rows) => rows.map((row) => row.environmentId).toSorted(),
      );
    const buyOn = (host: Story.HostRef | null) => [
      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "basic",
        locale: "en",
        ...(host === null ? {} : { environmentId: host.id }),
      }),
      Story.ok(),
    ];
    const expectWait = (host: Story.HostRef, label: string, seconds: number) => [
      Story.Host.recoverTunnel(host),
      expectRefusal(label, "plan_expired", seconds),
    ];

    return story(
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      endedFor(user, 10 * DAY),
      accountChanged(user),
      ...expectWait(hostA, "before a purchase A waits the usual hour", HOUR),

      ...buyOn(hostA),
      ...expectWait(hostA, "the purchase was started on A: it asks again in 10 seconds", 10),
      Story.Host.registerRecovery(hostA),
      expectRefusal("also on the recovery that provisions nothing", "plan_expired", 10),
      ...expectWait(hostB, "B waits the usual hour", HOUR),

      // A second purchase, on B, 20 minutes later: A keeps its own half hour.
      Story.advance("20 minutes"),
      ...buyOn(hostB),
      ...expectWait(hostB, "B asks again fast from its own purchase", 10),
      ...expectWait(hostA, "and A still asks fast", 10),
      Story.advance("9 minutes"),
      Story.advance("59 seconds"),
      ...expectWait(hostA, "A asks fast just before its half hour ends", 10),
      Story.advance("1 second"),
      ...expectWait(hostA, "and waits the usual hour after it", HOUR),
      ...expectWait(hostB, "while B has 20 minutes left", 10),
      Story.advance("20 minutes"),
      ...expectWait(hostB, "B waits the usual hour after its own half hour", HOUR),

      // A purchase that names no computer starts no fast asking.
      ...buyOn(null),
      ...expectWait(hostA, "a purchase without a computer changes nothing", HOUR),

      // The cron removes a start once its half hour is over, whatever the account does next.
      ...buyOn(hostB),
      Story.cron(),
      Story.expect("the two starts that ran out are gone, and the new one stays", (state) =>
        Effect.map(purchaseStarts(state), (rows) => expect(rows).toEqual([hostB.id])),
      ),

      // A purchase start names the account and a computer: it goes with the account.
      Story.Webhook.clerk({ type: "user.deleted", data: { id: user.userId } }),
      Story.ok(),
      Story.expect("the account's deletion removes it", (state) =>
        Effect.map(purchaseStarts(state), (rows) => expect(rows).toEqual([])),
      ),
    );
  });
});

describe("Billing on: an ended plan and the account's computers", () => {
  it.effect("an ended plan turns nothing on at sign-in", () => {
    const story = billingOn("billing-requests-reservation");
    const user = Story.User.ref("user_req_reserve");
    const waiting = Story.User.ref("user_req_reserve_waiting");
    const full = Story.User.ref("user_req_reserve_full");
    const hostA = Story.Host.ref("env-req-reserve-a");
    const waitingHost = Story.Host.ref("env-req-reserve-waiting");
    const fullOn = Story.Host.ref("env-req-reserve-full-on");
    const fullNew = Story.Host.ref("env-req-reserve-full-new");
    const asked = { current: 0 };
    const reserve = (owner: Story.UserRef, host: Story.HostRef) =>
      clientPost(owner, `/v1/client/environment-links/${host.id}/remote-control-reservation`);
    const reservations = (state: Story.StoryState) =>
      Effect.promise(() =>
        state.ctx.db.select().from(RelaySchema.relayBottegaRemoteControlReservations),
      );

    return story(
      endedFor(user, DAY),
      reserve(user, hostA),
      Story.ok({ decision: "closed" }),

      // The reservation read "no plan yet", which opens. The plan ends and its notice
      // arrives while the reservation waits for the account lock.
      Story.do("the plan ends between the reservation's reading and its lock", (state) =>
        betweenNextReadingAndItsDecision(
          state,
          Effect.gen(function* () {
            service(state).setAccount(waiting.userId, {
              status: "expired",
              limit: 0,
              expiredAt: yield* service(state).timeFromNow(0),
            });
            yield* postAccountChanged(state, waiting);
          }),
        ),
      ),
      reserve(waiting, waitingHost),
      Story.ok({ decision: "closed" }),
      Story.expect("neither ended plan left a reservation", (state) =>
        Effect.map(reservations(state), (rows) => expect(rows).toEqual([])),
      ),

      // An account that closes anyway is not worth a question to the billing service.
      setAccount(full, PRO),
      Story.User.link(full, fullOn),
      // The relay keeps no answer for the account, so a question about its plan would show.
      accountChanged(full),
      Story.do("count what was asked so far", (state) => {
        asked.current = entitlementQuestions(state);
      }),
      reserve(full, fullNew),
      Story.ok({ decision: "closed" }),
      Story.expect("another computer is on: nobody was asked about the plan", (state) =>
        expect(entitlementQuestions(state)).toBe(asked.current),
      ),

      // Rule 19: without a plan the first computer turns on as before.
      setDown(true),
      reserve(user, hostA),
      Story.ok({ decision: "open" }),
    );
  });

  it.effect("the listing marks the computers that an ended plan paused", () => {
    const story = billingOn("billing-requests-listing");
    const user = Story.User.ref("user_req_list");
    const hostA = Story.Host.ref("env-req-list-a");
    const hostB = Story.Host.ref("env-req-list-b");
    const expectPaused = (
      label: string,
      expected: Record<string, boolean | undefined>,
    ): ReadonlyArray<Story.StoryStep> => [
      Story.User.listEnvironments(user),
      Story.response(label, (res) => {
        expect(res.status).toBe(200);
        const environments = (res.body as any).environments as Array<{
          readonly environmentId: string;
          readonly remoteControlPaused?: boolean;
        }>;
        expect(
          Object.fromEntries(environments.map((e) => [e.environmentId, e.remoteControlPaused])),
        ).toEqual(expected);
      }),
    ];

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      linkWithoutTunnel(user, hostB),
      expectPaused("a paid plan pauses nothing", { [hostA.id]: false, [hostB.id]: false }),
      endedFor(user, DAY),
      accountChanged(user),
      expectPaused("an ended plan pauses the computer that is on, not the one that is off", {
        [hostA.id]: true,
        [hostB.id]: false,
      }),
      setDown(true),
      expectPaused("a plan the relay cannot read marks nothing", {
        [hostA.id]: undefined,
        [hostB.id]: undefined,
      }),
    );
  });

  it.effect("an ended plan sends no agent activity to the account's phones", () => {
    const story = billingOn("billing-requests-push");
    const user = Story.User.ref("user_req_push");
    const hostA = Story.Host.ref("env-req-push-a");
    const iphone = Story.Device.ios("ios-req-push", { pushToken: "apns-req-push" });
    const pixel = Story.Device.android("android-req-push", { pushToken: "fcm-req-push" });
    const asked = { current: 0 };
    const queued = (state: Story.StoryState) =>
      state.ctx.queues.apnsJobs.length + state.ctx.queues.fcmJobs.length;
    const deliveries = (res: Story.StoryResponse) =>
      (res.body as { readonly deliveries: ReadonlyArray<unknown> }).deliveries;
    const publish = (threadId: string) =>
      Story.Host.publishActivity(hostA, threadId, { phase: "waiting_for_approval" });
    /** Runs both delivery queues, and says what reached Apple and Google since the last time. */
    const deliver = (
      label: string,
      expected: { readonly apns: boolean; readonly fcm: boolean },
    ) => [
      Story.drainApns(),
      Story.drainFcm(),
      Story.expect(label, (state) => {
        expect(state.ctx.http.apnsRequests.length > 0).toBe(expected.apns);
        expect(state.ctx.http.fcmRequests.length > 0).toBe(expected.fcm);
        state.ctx.http.apnsRequests.length = 0;
        state.ctx.http.fcmRequests.length = 0;
      }),
    ];
    const nothing = { apns: false, fcm: false };

    return story(
      setAccount(user, PRO),
      Story.User.registerDevice(user, iphone),
      Story.ok(),
      Story.User.registerDevice(user, pixel),
      Story.ok(),
      Story.User.link(user, hostA),
      // What the registrations queued is out of the way.
      Story.drainApns(),
      Story.drainFcm(),
      Story.External.clearRecorded("apns"),
      Story.External.clearRecorded("fcm"),

      publish("thread-paid"),
      Story.response("a paid account's activity is queued for its phones", (res) => {
        expect(res.status).toBe(200);
        expect(deliveries(res).length).toBeGreaterThan(0);
      }),
      ...deliver("and reaches both phones", { apns: true, fcm: true }),

      // Queued while the plan was paid, delivered after it ended.
      Story.advance("1 second"),
      publish("thread-queued"),
      Story.ok(),
      endedFor(user, DAY),
      accountChanged(user),
      Story.do("count what was asked so far", (state) => {
        asked.current = entitlementQuestions(state);
      }),
      ...deliver("a job that was queued before the end is not delivered", nothing),

      Story.advance("1 second"),
      publish("thread-ended"),
      Story.response(
        "activity under the ended plan is taken and queued for nobody",
        (res, state) => {
          expect(res.status).toBe(200);
          expect(deliveries(res)).toEqual([]);
          expect(queued(state)).toBe(0);
        },
      ),

      // A phone that registers again is replayed the account's activity.
      Story.User.registerDevice(user, pixel),
      Story.ok(),
      Story.User.registerDevice(user, iphone),
      Story.ok(),
      ...deliver("the replay of a registration is not delivered either", nothing),
      Story.expect("the end was asked for once, and confirmed, for all of these", (state) =>
        expect(entitlementQuestions(state)).toBe(asked.current + 2),
      ),

      // The user pays, and the relay does not hear of it. The end is remembered for a
      // minute, for pushes only.
      setAccount(user, PRO),
      Story.advance("58 seconds"),
      publish("thread-unheard"),
      Story.response("59 seconds after the end was read the phones still get nothing", (res) =>
        expect(deliveries(res)).toEqual([]),
      ),
      Story.advance("1 second"),
      publish("thread-paid-again"),
      Story.response("after it the paid plan is read", (res) =>
        expect(deliveries(res).length).toBeGreaterThan(0),
      ),
      ...deliver("and its activity reaches both phones", { apns: true, fcm: true }),

      // The plan ends again and the end is remembered. This time the payment's notice
      // arrives: the relay heard of a newer plan than the one it remembers.
      endedFor(user, DAY),
      accountChanged(user),
      Story.advance("1 second"),
      publish("thread-ended-again"),
      Story.ok({ deliveries: [] }),
      setAccount(user, PRO),
      accountChanged(user),
      Story.advance("1 second"),
      publish("thread-just-paid"),
      Story.response("after the payment's notice the next push goes out at once", (res) =>
        expect(deliveries(res).length).toBeGreaterThan(0),
      ),
      ...deliver("and reaches both phones", { apns: true, fcm: true }),

      // Rule 19: a plan the relay cannot read stops no push.
      endedFor(user, DAY),
      accountChanged(user),
      setDown(true),
      Story.advance("1 second"),
      publish("thread-unknown"),
      Story.response("with the service down the phones are told", (res) =>
        expect(deliveries(res).length).toBeGreaterThan(0),
      ),
      ...deliver("and the delivery goes out", { apns: true, fcm: true }),
    );
  });

  it.effect("an ended plan still takes the stale card off the phone", () => {
    const story = billingOn("billing-requests-push-card");
    const user = Story.User.ref("user_req_card");
    const hostA = Story.Host.ref("env-req-card-a");
    const iphone = Story.Device.ios("ios-req-card", { pushToken: "apns-req-card" });
    const publish = (phase: "running" | "waiting_for_approval" | "completed") =>
      Story.Host.publishActivity(hostA, "thread-card", { phase });
    /** Runs the APNs queue, and names the Live Activity events that reached Apple since the last time. */
    const deliver = (label: string, events: ReadonlyArray<string>) => [
      Story.drainApns(),
      Story.expect(label, (state) => {
        const sent = state.ctx.http.apnsRequests
          .filter((request) => request.headers["apns-push-type"] === "liveactivity")
          .map(
            (request) =>
              (JSON.parse(request.bodyText) as { readonly aps: { readonly event: string } }).aps
                .event,
          );
        expect(sent).toEqual(events);
        state.ctx.http.apnsRequests.length = 0;
      }),
    ];

    return story(
      setAccount(user, PRO),
      Story.User.registerDevice(user, iphone),
      Story.ok(),
      Story.User.registerLiveActivity(user, iphone, "la-req-card"),
      Story.ok(),
      Story.User.link(user, hostA),
      Story.drainApns(),
      Story.External.clearRecorded("apns"),

      publish("running"),
      Story.ok(),
      ...deliver("a paid account's card is updated", ["update"]),

      // An update is queued while the plan is paid, and the plan ends before it is sent.
      Story.advance("20 seconds"),
      publish("waiting_for_approval"),
      Story.ok(),
      endedFor(user, DAY),
      accountChanged(user),
      ...deliver("the update of an ended plan is not delivered", []),

      // The thread finishes. Its last state is stored and goes to nobody, so the card on the
      // phone is stale. When nothing is left to show, the cron ends the card: that job passes.
      Story.advance("1 second"),
      publish("completed"),
      Story.ok({ deliveries: [] }),
      Story.advance("16 minutes"),
      Story.cron(),
      ...deliver("the job that ends the card is delivered", ["end"]),
    );
  });
});

describe("The time a computer reads its plan again", () => {
  const nextCheckOf = (res: Story.StoryResponse) =>
    (res.body as { readonly planNextCheckAt?: string | null }).planNextCheckAt;

  it.effect("with billing on it is the end of the trial or of the paid plan", () => {
    const story = billingOn("billing-requests-next-check");
    const user = Story.User.ref("user_req_next");
    const fresh = Story.User.ref("user_req_next_fresh");
    const hostA = Story.Host.ref("env-req-next-a");
    const hostB = Story.Host.ref("env-req-next-b");
    const freshHost = Story.Host.ref("env-req-next-fresh");
    const expectNextCheck = (label: string, expected: string | null) =>
      Story.response(label, (res) => {
        expect(res.status).toBe(200);
        expect(nextCheckOf(res)).toBe(expected);
      });

    return story(
      setAccount(user, TRIAL),
      Story.User.link(user, hostA),
      expectNextCheck("the link's answer carries the end of the trial", SEVEN_DAYS_LATER),
      Story.Host.registerRecovery(hostA),
      expectNextCheck("so does the recovery that provisions nothing", SEVEN_DAYS_LATER),
      Story.Host.recoverTunnel(hostA),
      expectNextCheck("and the recovery that provisions", SEVEN_DAYS_LATER),
      hostGetPlan(hostA),
      Story.ok({ remoteControl: "on", status: "trial", planNextCheckAt: SEVEN_DAYS_LATER }),

      // An early renewal moves the time: the computer reads the new one when it asks.
      setAccount(user, PRO),
      accountChanged(user),
      hostGetPlan(hostA),
      Story.ok({ status: "paid", planNextCheckAt: A_YEAR_LATER }),

      // One rule for every answer: a computer whose remote control is off reads the same time.
      linkWithoutTunnel(user, hostB),
      expectNextCheck("a link without a tunnel carries the end of the paid plan", A_YEAR_LATER),
      hostGetPlan(hostB),
      Story.ok({ billing: "on", remoteControl: "off", planNextCheckAt: A_YEAR_LATER }),

      // An account without a trial yet: its first link's answer comes before the trial starts.
      Story.User.link(fresh, freshHost),
      expectNextCheck("the first link of an account carries no time", null),

      endedFor(user, DAY),
      accountChanged(user),
      hostGetPlan(hostA),
      Story.ok({ status: "expired", planNextCheckAt: null }),
    );
  });

  it.effect("with billing off it is null unless the planned start is ahead", () => {
    const user = Story.User.ref("user_req_off");
    const hostA = Story.Host.ref("env-req-off-a");
    const hostB = Story.Host.ref("env-req-off-b");
    const nobodyWasAsked = Story.expect("and nobody asked the billing service", (state) =>
      expect(service(state).requests).toEqual([]),
    );
    const noTime = [
      Story.User.link(user, hostA),
      Story.response("the link's answer carries no time", (res) =>
        expect(nextCheckOf(res)).toBeNull(),
      ),
      Story.Host.registerRecovery(hostA),
      Story.ok({ status: "ready", planNextCheckAt: null }),
      hostGetPlan(hostA),
      Story.ok({ billing: "off", planNextCheckAt: null }),
      nobodyWasAsked,
    ];
    // Billing.story.ts proves the time of a computer that is on. One whose remote control
    // is off reads its time by the same rule, in its link and in its plan.
    const start = Date.parse("2027-01-15T00:00:00.000Z");
    const linked = { nextCheckAt: "" };
    const aheadForAnOffComputer = [
      linkWithoutTunnel(user, hostB),
      Story.response("a link without a tunnel carries a time after the planned start", (res) => {
        expect(res.status).toBe(200);
        linked.nextCheckAt = nextCheckOf(res) ?? "";
        const delay = Date.parse(linked.nextCheckAt) - start;
        expect(delay).toBeGreaterThanOrEqual(0);
        expect(delay).toBeLessThanOrEqual(10 * MINUTE * 1_000);
      }),
      hostGetPlan(hostB),
      Story.response("and its plan names the same time", (res) =>
        expect(nextCheckOf(res)).toBe(linked.nextCheckAt),
      ),
      nobodyWasAsked,
    ];
    const off = (name: string, startsAt: string | null) =>
      Story.make({
        name: `billing-requests-off-${name}`,
        startTime: START,
        ...(startsAt === null ? {} : { config: { billing: { service: null, startsAt } } }),
      });
    return Effect.all(
      [
        off("no-start", null)(...noTime),
        off("past-start", "2026-12-21T11:59:59.000Z")(...noTime),
        off("ahead", "2027-01-15T00:00:00.000Z")(...aheadForAnOffComputer),
      ],
      { discard: true },
    );
  });
});

describe("Billing on: the plans of many accounts at once", () => {
  it.effect("plansOf asks in batches of 100 and answers unavailable when one batch fails", () => {
    const story = billingOn("billing-requests-batch");
    const userIds = Array.from({ length: 150 }, (_, index) => `user_req_batch_${index}`);
    const plansOf = (state: Story.StoryState) => state.ctx.run(Billing.plansOf(userIds));
    const batches = (state: Story.StoryState) =>
      service(state)
        .requestsTo("/v1/entitlements/batch")
        .map((request) => (request.body as { readonly userIds: ReadonlyArray<string> }).userIds);

    return story(
      Story.do("the first account is paid and the last one has ended", (state) =>
        Effect.map(service(state).timeFromNow(-DAY * 1_000), (expiredAt) => {
          service(state).setAccount(userIds[0]!, PRO);
          service(state).setAccount(userIds[149]!, { status: "expired", limit: 0, expiredAt });
        }),
      ),
      Story.expect("every account is answered, in two requests", (state) =>
        Effect.map(plansOf(state), (plans) => {
          expect(plans).not.toBe("unavailable");
          const answers = plans as Exclude<typeof plans, "unavailable">;
          expect(answers.map((plan) => plan.userId)).toEqual(userIds);
          expect(answers[0]).toMatchObject({ status: "paid", limit: 3, version: 1 });
          expect(answers[1]).toMatchObject({ status: "none", version: 0 });
          expect(answers[149]).toMatchObject({ status: "expired", limit: 0 });
          expect(batches(state).map((batch) => batch.length)).toEqual([100, 50]);
        }),
      ),
      Story.expect("and nothing of it was kept", (state) =>
        Effect.map(
          Effect.promise(() => state.ctx.db.select().from(RelaySchema.relayBottegaBillingAccounts)),
          (rows) => expect(rows).toEqual([]),
        ),
      ),
      setDown(true),
      Story.expect("a service that is down answers for no account", (state) =>
        Effect.map(plansOf(state), (plans) => expect(plans).toBe("unavailable")),
      ),
    );
  });
});
