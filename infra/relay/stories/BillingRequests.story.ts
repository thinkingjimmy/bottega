/**
 * [INPUT]: The real relay runtime, fake Cloudflare, in-memory Postgres, and the in-memory billing service of the story testkit.
 * [OUTPUT]: Proves what an ended plan means for a request, with billing on: no credential to connect, also not when the service answers again after it was down; a tunnel recovery refused before Cloudflare, typed, with the time to ask again by the age of the end, after "off" and also for a full plan; the computer a purchase was started on asks again fast for half an hour; no reservation at sign-in; computers listed as paused; no push to phones. Also the time a computer reads its plan again, on the link, both recoveries and the plan endpoint, with billing on and off; and the batch read of plans.
 * [POS]: Story coverage for infra/relay/src/bottega/billing/planRequests.ts and purchaseStarts.ts. Billing.story.ts proves that nothing of this asks the billing service with billing off.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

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

/** The billing service tells the relay that the account changed: what the relay kept is dropped. */
const accountChanged = (user: Story.UserRef): ReadonlyArray<Story.StoryStep> => [
  Story.do(`the billing service says ${user.userId} changed`, (state) =>
    Effect.asVoid(
      state.http("POST", "/v1/internal/billing/account-changed", {
        headers: {
          authorization: `Bearer ${BillingService.TEST_BILLING_API_SECRET}`,
          "content-type": "application/json",
        },
        body: encodeJson({
          userId: user.userId,
          version: service(state).versionOf(user.userId),
        }),
      }),
    ),
  ),
  Story.status(204),
];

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
            ["10 days", 10 * DAY, HOUR],
            ["30 days", 30 * DAY, HOUR],
            ["a second after 30 days", 30 * DAY + 1, DAY],
            ["40 days", 40 * DAY, DAY],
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

  it.effect("a full plan refuses a recovery with the time to ask again", () => {
    const story = billingOn("billing-requests-recovery-full");
    const user = Story.User.ref("user_req_full");
    const hostA = Story.Host.ref("env-req-full-a", { label: "Studio Mac" });
    const hostB = Story.Host.ref("env-req-full-b");
    const swap = { requestId: "" };

    return story(
      setAccount(user, BASIC),
      Story.User.link(user, hostA),
      // B takes A's place in two steps. Until B confirms, A holds the plan's one place.
      clientPost(user, `/v1/client/environment-links/${hostB.id}/remote-control-swap`, {
        replacedEnvironmentId: hostA.id,
      }),
      Story.response("B prepares to take the place of A", (res) => {
        expect(res.status).toBe(200);
        swap.requestId = (res.body as { readonly requestId: string }).requestId;
      }),
      linkWithSwap(user, hostB, () => swap.requestId),
      Story.Host.recoverTunnel(hostB),
      expectRefusal("B's recovery is told the plan is full", "plan_full", 5 * MINUTE),
      Story.response("and which computer is on", (res) => {
        expect((res.body as any).limit).toBe(1);
        expect((res.body as any).computersOn).toEqual([
          { environmentId: hostA.id, name: "Studio Mac" },
        ]);
      }),
    );
  });

  it.effect("the computer a purchase was started on asks again fast for half an hour", () => {
    const story = billingOn("billing-requests-purchase");
    const user = Story.User.ref("user_req_buy", { email: "buyer@example.test" });
    const hostA = Story.Host.ref("env-req-buy-a");
    const hostB = Story.Host.ref("env-req-buy-b");
    const purchaseStarts = (state: Story.StoryState) =>
      Effect.promise(() =>
        state.ctx.db.select().from(RelaySchema.relayBottegaBillingPurchaseStarts),
      );

    return story(
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      endedFor(user, 10 * DAY),
      accountChanged(user),
      Story.Host.recoverTunnel(hostA),
      expectRefusal("before a purchase A waits the usual hour", "plan_expired", HOUR),

      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "basic",
        environmentId: hostA.id,
        locale: "en",
      }),
      Story.ok(),
      Story.Host.recoverTunnel(hostA),
      expectRefusal(
        "the purchase was started on A: it asks again in 10 seconds",
        "plan_expired",
        10,
      ),
      Story.Host.registerRecovery(hostA),
      expectRefusal("also on the recovery that provisions nothing", "plan_expired", 10),
      Story.Host.recoverTunnel(hostB),
      expectRefusal("B waits the usual hour", "plan_expired", HOUR),

      Story.advance("29 minutes"),
      Story.advance("59 seconds"),
      Story.Host.recoverTunnel(hostA),
      expectRefusal("A still asks fast just before the half hour ends", "plan_expired", 10),
      Story.advance("1 second"),
      Story.Host.recoverTunnel(hostA),
      expectRefusal("and waits the usual hour after it", "plan_expired", HOUR),

      // A link that names no computer starts no fast asking, and a newer purchase replaces the last.
      clientPost(user, "/v1/client/plan/purchase-link", { offer: "pro", locale: "en" }),
      Story.ok(),
      Story.Host.recoverTunnel(hostA),
      expectRefusal("a purchase without a computer changes nothing", "plan_expired", HOUR),
      clientPost(user, "/v1/client/plan/purchase-link", {
        offer: "pro",
        environmentId: hostB.id,
        locale: "en",
      }),
      Story.ok(),
      Story.expect("the account has one purchase start, of the newest purchase", (state) =>
        Effect.map(purchaseStarts(state), (rows) =>
          expect(rows.map((row) => [row.userId, row.environmentId])).toEqual([
            [user.userId, hostB.id],
          ]),
        ),
      ),

      // The purchase start names the account and a computer: it goes with the account.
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
    const hostA = Story.Host.ref("env-req-reserve-a");
    const reserve = clientPost(
      user,
      `/v1/client/environment-links/${hostA.id}/remote-control-reservation`,
    );
    const reservations = (state: Story.StoryState) =>
      Effect.promise(() =>
        state.ctx.db.select().from(RelaySchema.relayBottegaRemoteControlReservations),
      );

    return story(
      endedFor(user, DAY),
      reserve,
      Story.ok({ decision: "closed" }),
      Story.expect("and no reservation is kept", (state) =>
        Effect.map(reservations(state), (rows) => expect(rows).toEqual([])),
      ),
      // Rule 19: without a plan the first computer turns on as before.
      setDown(true),
      reserve,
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
    const pushJobs = (state: Story.StoryState) =>
      state.ctx.queues.apnsJobs.length + state.ctx.queues.fcmJobs.length;
    const deliveries = (res: Story.StoryResponse) =>
      (res.body as { readonly deliveries: ReadonlyArray<unknown> }).deliveries;
    const paid = { jobs: 0 };

    return story(
      setAccount(user, PRO),
      Story.User.registerDevice(user, iphone),
      Story.ok(),
      Story.User.registerDevice(user, pixel),
      Story.ok(),
      Story.User.link(user, hostA),
      Story.Host.publishActivity(hostA, "thread-paid", { phase: "waiting_for_approval" }),
      Story.response("a paid account's activity goes to its phones", (res, state) => {
        expect(res.status).toBe(200);
        paid.jobs = pushJobs(state);
        expect(deliveries(res).length).toBeGreaterThan(0);
        expect(paid.jobs).toBeGreaterThan(0);
      }),

      endedFor(user, DAY),
      accountChanged(user),
      Story.Host.publishActivity(hostA, "thread-ended", { phase: "waiting_for_approval" }),
      Story.response("an ended plan's activity is taken and pushed to nobody", (res, state) => {
        expect(res.status).toBe(200);
        expect(deliveries(res)).toEqual([]);
        expect(pushJobs(state)).toBe(paid.jobs);
      }),

      // Rule 19: a plan the relay cannot read stops no push.
      setDown(true),
      Story.Host.publishActivity(hostA, "thread-unknown", { phase: "waiting_for_approval" }),
      Story.response("with the service down the phones are told", (res, state) => {
        expect(deliveries(res).length).toBeGreaterThan(0);
        expect(pushJobs(state)).toBeGreaterThan(paid.jobs);
      }),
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

      // A computer whose remote control is off has nothing to check.
      linkWithoutTunnel(user, hostB),
      expectNextCheck("a link without a tunnel carries no time", null),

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
    const steps = [
      Story.User.link(user, hostA),
      Story.response("the link's answer carries no time", (res) =>
        expect(nextCheckOf(res)).toBeNull(),
      ),
      Story.Host.registerRecovery(hostA),
      Story.ok({ status: "ready", planNextCheckAt: null }),
      hostGetPlan(hostA),
      Story.ok({ billing: "off", planNextCheckAt: null }),
      Story.expect("and nobody asked the billing service", (state) =>
        expect(service(state).requests).toEqual([]),
      ),
    ];
    return Effect.andThen(
      Story.make({ name: "billing-requests-off-no-start", startTime: START })(...steps),
      Story.make({
        name: "billing-requests-off-past-start",
        startTime: START,
        config: { billing: { service: null, startsAt: "2026-12-21T11:59:59.000Z" } },
      })(...steps),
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
