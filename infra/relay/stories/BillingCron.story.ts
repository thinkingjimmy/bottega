/**
 * [INPUT]: The real relay runtime, fake Cloudflare, in-memory Postgres, and the in-memory billing service of the story testkit.
 * [OUTPUT]: Proves the plan pass of the relay's cron. With billing off it asks nobody, touches no tunnel and writes no row, and an account's deletion still takes its notice. When the billing service cannot be asked it changes nothing. An expired account: its computers are told, their tunnels go (also a connected one, also the leftover of a link that is off), the hostname, the DNS record and the link stay; an account that paid after the plans were read is not paused; the allocation goes a day later. More computers on than the plan allows: the plan's candidate stays, else the most recently online, else the latest link; the others are turned off as a user turns one off; the computers of a pending switch and one with a sign-in reservation are left; a computer the user turned on while the pass decided is kept. A trial reported late queues plan notices, and a computer is told until it reads its plan.
 * [POS]: Story coverage for infra/relay/src/bottega/billing/cron.ts and planNotices.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import * as BillingCron from "../src/bottega/billing/cron.ts";
import * as RelaySchema from "../src/bottega/schema.ts";
import * as BillingService from "../testkit/story/BillingService.ts";
import type * as Boundaries from "../testkit/story/Boundaries.ts";
import * as Crypto from "../testkit/story/Crypto.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-12-21T12:00:00.000Z";
const A_YEAR_LATER = "2027-12-21T12:00:00.000Z";
const encodeJson = (value: unknown) => JSON.stringify(value);

const link = RelaySchema.relayEnvironmentLinks;
const allocation = RelaySchema.relayManagedEndpointAllocations;
const notice = RelaySchema.relayBottegaBillingPendingNotices;

const service = (state: Story.StoryState) => state.ctx.http.billing;

/** A story with billing on. It ends with the check that no request to the billing service came from inside a transaction. */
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

const PRO: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "pro",
  limit: 3,
  validUntil: A_YEAR_LATER,
};
const BASIC: BillingService.FakeBillingAccount = {
  status: "paid",
  plan: "basic",
  limit: 1,
  validUntil: A_YEAR_LATER,
};
const expiredAt = (time: string): BillingService.FakeBillingAccount => ({
  status: "expired",
  limit: 0,
  expiredAt: time,
});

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

/** The plan pass alone, without the rest of the cron: what it queued is still on the queue after it. */
const planPass = (label = "the plan pass runs"): Story.StoryStep =>
  Story.do(label, (state) => state.ctx.run(BillingCron.runPlanPass));

const drainQueue = Story.do("the queue runs what was left for it", (state) =>
  Effect.asVoid(state.ctx.drainTunnelReleaseQueue()),
);

const bearer = (state: Story.StoryState, user: Story.UserRef) => ({
  authorization: `Bearer ${state.ensureUser(user).sessionToken}`,
  "content-type": "application/json",
});

/** One link request with a tunnel, as an effect: a story also links in the middle of a pass. */
const linkNow = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  host: Story.HostRef,
  swapId?: string,
) {
  const capabilities = {
    notificationsEnabled: true,
    liveActivitiesEnabled: true,
    managedTunnelsEnabled: true,
  };
  const challenge = yield* state.http("POST", "/v1/client/environment-link-challenges", {
    headers: bearer(state, user),
    body: encodeJson(capabilities),
  });
  const proof = yield* Crypto.signLinkProof({
    host: state.ensureHost(host),
    challenge: (challenge.body as { readonly challenge: string }).challenge,
    nowSeconds: yield* state.nowSeconds,
    label: host.label,
  });
  const linked = yield* state.http("POST", "/v1/client/environment-links", {
    headers: bearer(state, user),
    body: encodeJson({
      ...capabilities,
      proof,
      ...(swapId === undefined ? {} : { remoteControlSwapId: swapId }),
    }),
  });
  expect(linked.status).toBe(200);
  yield* state.recordLinkResponse(user, host, linked);
});

const hostGetPlan = (host: Story.HostRef): Story.StoryStep =>
  Story.do(`${host.id} reads its plan`, (state) =>
    Effect.asVoid(
      state.http("GET", `/v1/environments/${host.id}/plan`, {
        headers: { authorization: `Bearer ${state.getLinkedHost(host).environmentCredential}` },
      }),
    ),
  );

const tunnelOf = (
  state: Story.StoryState,
  host: Story.HostRef,
): Boundaries.FakeCloudflareTunnel => {
  const tunnel = state.ctx.cloudflare.tunnels.get(state.getLinkedHost(host).tunnelId ?? "");
  if (tunnel === undefined) throw new Error(`${host.id} never had a tunnel`);
  return tunnel;
};
const tunnelLives = (state: Story.StoryState, host: Story.HostRef) =>
  tunnelOf(state, host).deletedAt === null;
const dnsRecordsOf = (state: Story.StoryState, host: Story.HostRef) =>
  Array.from(state.ctx.cloudflare.dnsRecords.values()).filter(
    (record) => record.name === state.getLinkedHost(host).hostname,
  );

const setTunnel = (
  host: Story.HostRef,
  patch: Partial<Boundaries.FakeCloudflareTunnel>,
): Story.StoryStep =>
  Story.do(`Cloudflare says of ${host.id}: ${encodeJson(patch)}`, (state) => {
    Object.assign(tunnelOf(state, host), patch);
  });

/** How often the relay told the computer, through its tunnel, to check its state. */
const timesTold = (state: Story.StoryState, host: Story.HostRef) =>
  state.ctx.boundaryCalls.filter(
    (line) => line === `host POST ${state.getLinkedHost(host).hostname}/api/t3-connect/health`,
  ).length;

const linkRows = (state: Story.StoryState, user: Story.UserRef) =>
  Effect.promise(() =>
    state.ctx.db
      .select()
      .from(link)
      .where(eq(link.userId, user.userId))
      .orderBy(asc(link.environmentId)),
  );
const allocationRows = (state: Story.StoryState, user: Story.UserRef) =>
  Effect.promise(() =>
    state.ctx.db
      .select()
      .from(allocation)
      .where(eq(allocation.userId, user.userId))
      .orderBy(asc(allocation.environmentId)),
  );
const noticeRows = (state: Story.StoryState) =>
  Effect.promise(() => state.ctx.db.select().from(notice).orderBy(asc(notice.environmentId)));

/** Which of the account's computers have remote control on, by the link the relay holds. */
const expectOn = (
  label: string,
  user: Story.UserRef,
  expected: Record<string, boolean>,
): Story.StoryStep =>
  Story.expect(label, (state) =>
    Effect.map(linkRows(state, user), (rows) =>
      expect(
        Object.fromEntries(
          rows.map((row) => [
            row.environmentId,
            row.managedTunnelsEnabled && row.endpointProviderKind === "cloudflare_tunnel",
          ]),
        ),
      ).toEqual(expected),
    ),
  );

const cleanupJobsFor = (state: Story.StoryState) =>
  state.ctx.queues.tunnelReleaseJobs
    .filter((job: any) => job.kind === "remote_control_off")
    .map((job: any) => job.environmentId as string)
    .toSorted();

/**
 * Everything a pass can change: the rows, what reached a computer or Cloudflare, and the
 * queue. `changesNothing` runs the pass and compares.
 */
const everything = (state: Story.StoryState) =>
  Effect.promise(async () =>
    encodeJson({
      links: await state.ctx.db.select().from(link).orderBy(asc(link.environmentId)),
      allocations: await state.ctx.db
        .select()
        .from(allocation)
        .orderBy(asc(allocation.environmentId)),
      notices: await state.ctx.db.select().from(notice).orderBy(asc(notice.environmentId)),
      calls: state.ctx.boundaryCalls.filter(
        (line) => line.startsWith("host ") || line.startsWith("cloudflare "),
      ),
      jobs: state.ctx.queues.tunnelReleaseJobs,
    }),
  );

const changesNothing = (label: string): Story.StoryStep =>
  Story.expect(label, (state) =>
    Effect.gen(function* () {
      const before = yield* everything(state);
      yield* state.ctx.run(BillingCron.runPlanPass);
      expect(yield* everything(state)).toBe(before);
    }),
  );

describe("Plan pass: an expired account", () => {
  it.effect("the trial ends: the computers are told, their tunnels go, the links stay on", () => {
    const story = billingOn("plan-pass-trial-ends");
    const user = Story.User.ref("user_pass_trial");
    const hostA = Story.Host.ref("env-pass-trial-a");
    const hostB = Story.Host.ref("env-pass-trial-b");
    const hostC = Story.Host.ref("env-pass-trial-c");
    const hosts = [hostA, hostB, hostC];
    const trialEnd = "2026-12-28T12:00:00.000Z";

    return story(
      // The first link starts the trial; the queue reports it to the billing service.
      Story.User.link(user, hostA),
      drainQueue,
      Story.User.link(user, hostB),
      Story.User.link(user, hostC),
      Story.Cloudflare.setConnections(hostA, 1),
      changesNothing("a pass during the trial changes nothing"),

      Story.advance("7 days"),
      setAccount(user, expiredAt(trialEnd)),
      setDown(true),
      changesNothing("while the billing service cannot be asked, nothing is paused"),
      setDown(false),
      // The memo of a service that did not answer ends.
      Story.advance("1 minute"),

      // Through the whole cron, as it runs every five minutes.
      Story.cron(),
      Story.expect("each computer was told before its tunnel went", (state) => {
        for (const host of hosts) {
          const { hostname, tunnelId } = state.getLinkedHost(host);
          const calls = state.ctx.boundaryCalls;
          const told = calls.indexOf(`host POST ${hostname}/api/t3-connect/health`);
          const deleted = calls.lastIndexOf(`cloudflare tunnel.delete ${tunnelId}`);
          expect(told).toBeGreaterThan(-1);
          expect(deleted).toBeGreaterThan(told);
          expect(tunnelLives(state, host)).toBe(false);
        }
      }),
      Story.expect("the connected tunnel was disconnected first", (state) =>
        expect(state.ctx.boundaryCalls).toContain(
          `cloudflare tunnel.disconnect ${state.getLinkedHost(hostA).tunnelId}`,
        ),
      ),
      Story.expect("the hostname and the DNS record stay, marked released", (state) =>
        Effect.gen(function* () {
          const rows = yield* allocationRows(state, user);
          expect(rows.map((row) => row.hostname)).toEqual(
            hosts.map((host) => state.getLinkedHost(host).hostname),
          );
          for (const row of rows) {
            expect(row.tunnelReleasedAt).not.toBeNull();
            expect(row.dnsRecordId).not.toBeNull();
          }
          for (const host of hosts) expect(dnsRecordsOf(state, host)).toHaveLength(1);
        }),
      ),
      // The plan allows 0 computers now, and every computer's choice is kept.
      expectOn("no computer was turned off", user, {
        [hostA.id]: true,
        [hostB.id]: true,
        [hostC.id]: true,
      }),
      changesNothing("a second pass changes nothing"),
    );
  });

  it.effect("an account that paid after the plans were read is not paused", () => {
    const story = billingOn("plan-pass-paid-meanwhile");
    const user = Story.User.ref("user_pass_paid");
    const hostA = Story.Host.ref("env-pass-paid-a");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      setAccount(user, expiredAt(START)),
      Story.do("the user pays while the answer for all accounts is on its way", (state) =>
        service(state).betweenNextBatchAnswerAndItsArrival(
          Effect.sync(() => service(state).setAccount(user.userId, PRO)),
        ),
      ),
      changesNothing("the pass asked once more for this account and left it alone"),
      Story.expect("the tunnel is still there", (state) =>
        expect(tunnelLives(state, hostA)).toBe(true),
      ),
    );
  });

  it.effect("the hostname and the DNS record stay for a day, then the allocation goes", () => {
    const story = billingOn("plan-pass-day-later");
    const user = Story.User.ref("user_pass_day");
    const hostA = Story.Host.ref("env-pass-day-a");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      setAccount(user, expiredAt(START)),
      planPass(),
      Story.advance("23 hours"),
      changesNothing("23 hours after the plan ended the allocation is kept"),
      Story.expect("with its DNS record", (state) =>
        Effect.gen(function* () {
          expect(yield* allocationRows(state, user)).toHaveLength(1);
          expect(dnsRecordsOf(state, hostA)).toHaveLength(1);
        }),
      ),

      Story.advance("2 hours"),
      planPass("the plan pass runs 25 hours after the plan ended"),
      Story.expect("the allocation and the DNS record are gone", (state) =>
        Effect.gen(function* () {
          expect(yield* allocationRows(state, user)).toHaveLength(0);
          expect(dnsRecordsOf(state, hostA)).toHaveLength(0);
        }),
      ),
      expectOn("and the link is still on", user, { [hostA.id]: true }),
      changesNothing("a second pass changes nothing"),
    );
  });

  it.effect("a tunnel that a turned-off link left behind goes too", () => {
    const story = billingOn("plan-pass-leftover");
    const user = Story.User.ref("user_pass_leftover");
    const hostA = Story.Host.ref("env-pass-leftover-a");
    const hostB = Story.Host.ref("env-pass-leftover-b");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      Story.Cloudflare.setConnections(hostB, 1),
      // The user turned B off and its teardown never ran: the tunnel is still connected.
      Story.User.turnOffRemoteControl(user, hostB),
      Story.ok({ ok: true }),
      Story.do("the teardown is lost", (state) => {
        state.ctx.queues.tunnelReleaseJobs.length = 0;
      }),
      Story.expect("B's tunnel is left behind", (state) =>
        expect(tunnelLives(state, hostB)).toBe(true),
      ),

      setAccount(user, expiredAt(START)),
      planPass(),
      Story.expect("both tunnels are gone", (state) => {
        expect(tunnelLives(state, hostA)).toBe(false);
        expect(tunnelLives(state, hostB)).toBe(false);
      }),
      expectOn("A is still on and B is still off", user, { [hostA.id]: true, [hostB.id]: false }),
    );
  });
});

describe("Plan pass: more computers on than the plan allows", () => {
  it.effect("the plan's candidate stays; the others are turned off as a user turns one off", () => {
    const story = billingOn("plan-pass-candidate");
    const user = Story.User.ref("user_pass_candidate");
    const hostA = Story.Host.ref("env-pass-candidate-a");
    const hostB = Story.Host.ref("env-pass-candidate-b");
    const hostC = Story.Host.ref("env-pass-candidate-c");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      Story.User.link(user, hostC),
      changesNothing("three computers on a plan of three stay on"),

      // The next year is Basic, and the user chose B when buying it.
      setAccount(user, { ...BASIC, candidates: [hostB.id] }),
      planPass(),
      expectOn("B stays, A and C are off", user, {
        [hostA.id]: false,
        [hostB.id]: true,
        [hostC.id]: false,
      }),
      Story.expect("A and C were told, and their teardown waits on the queue", (state) => {
        expect(timesTold(state, hostA)).toBe(1);
        expect(timesTold(state, hostC)).toBe(1);
        expect(timesTold(state, hostB)).toBe(0);
        expect(cleanupJobsFor(state)).toEqual([hostA.id, hostC.id]);
        expect(tunnelLives(state, hostA)).toBe(true);
        expect(tunnelLives(state, hostC)).toBe(true);
      }),
      drainQueue,
      Story.expect("then their tunnels and allocations go, and B keeps its own", (state) =>
        Effect.gen(function* () {
          expect(tunnelLives(state, hostA)).toBe(false);
          expect(tunnelLives(state, hostC)).toBe(false);
          expect(tunnelLives(state, hostB)).toBe(true);
          expect((yield* allocationRows(state, user)).map((row) => row.environmentId)).toEqual([
            hostB.id,
          ]);
        }),
      ),
      changesNothing("a second pass changes nothing"),
    );
  });

  it.effect("without a candidate the most recently online stays, else the latest link", () => {
    const story = billingOn("plan-pass-recency");
    const online = Story.User.ref("user_pass_online");
    const hostA = Story.Host.ref("env-pass-online-a");
    const hostB = Story.Host.ref("env-pass-online-b");
    const hostC = Story.Host.ref("env-pass-online-c");
    const unknown = Story.User.ref("user_pass_unknown");
    const hostX = Story.Host.ref("env-pass-unknown-x");
    const hostY = Story.Host.ref("env-pass-unknown-y");
    const hostZ = Story.Host.ref("env-pass-unknown-z");

    return story(
      setAccount(online, PRO),
      Story.User.link(online, hostC),
      Story.advance("1 minute"),
      Story.User.link(online, hostB),
      Story.advance("1 minute"),
      Story.User.link(online, hostA),
      // B connected after C. A went down after both connected, and its link is the latest.
      setTunnel(hostC, { status: "healthy", connsActiveAt: "2026-12-21T13:00:00.000000Z" }),
      setTunnel(hostB, { status: "healthy", connsActiveAt: "2026-12-21T14:00:00.000000Z" }),
      setTunnel(hostA, { status: "down", connsInactiveAt: "2026-12-21T15:00:00.000000Z" }),
      setAccount(online, BASIC),
      planPass(),
      expectOn("B, the one that connected last, stays", online, {
        [hostA.id]: false,
        [hostB.id]: true,
        [hostC.id]: false,
      }),

      setAccount(unknown, PRO),
      Story.User.link(unknown, hostX),
      Story.advance("1 minute"),
      Story.User.link(unknown, hostZ),
      Story.advance("1 minute"),
      Story.User.link(unknown, hostY),
      setAccount(unknown, BASIC),
      Story.Cloudflare.failTunnelOp("tunnel.get"),
      planPass("the plan pass runs while Cloudflare cannot say"),
      Story.Cloudflare.clearFailures(),
      expectOn("Y, the link that was written last, stays", unknown, {
        [hostX.id]: false,
        [hostY.id]: true,
        [hostZ.id]: false,
      }),
    );
  });

  it.effect("the computers of a pending switch and one with a reservation are left on", () => {
    const story = billingOn("plan-pass-held");
    const switching = Story.User.ref("user_pass_switch");
    const hostA = Story.Host.ref("env-pass-switch-a");
    const hostB = Story.Host.ref("env-pass-switch-b");
    const hostC = Story.Host.ref("env-pass-switch-c");
    const hostD = Story.Host.ref("env-pass-switch-d");
    const reserving = Story.User.ref("user_pass_reserve");
    const hostX = Story.Host.ref("env-pass-reserve-x");
    const hostY = Story.Host.ref("env-pass-reserve-y");
    const hostZ = Story.Host.ref("env-pass-reserve-z");

    return story(
      // A is the oldest link, so without the switch it would be turned off.
      setAccount(switching, PRO),
      Story.User.link(switching, hostA),
      Story.advance("1 minute"),
      Story.User.link(switching, hostB),
      Story.User.link(switching, hostC),
      Story.do("D starts to take A's place and has not confirmed yet", (state) =>
        Effect.gen(function* () {
          const prepared = yield* state.http(
            "POST",
            `/v1/client/environment-links/${hostD.id}/remote-control-swap`,
            {
              headers: bearer(state, switching),
              body: encodeJson({ replacedEnvironmentId: hostA.id }),
            },
          );
          expect(prepared.status).toBe(200);
          yield* linkNow(
            state,
            switching,
            hostD,
            (prepared.body as { readonly requestId: string }).requestId,
          );
        }),
      ),

      // X is the oldest link too, and signs in again: it holds a reservation.
      setAccount(reserving, PRO),
      Story.User.link(reserving, hostX),
      Story.do("X holds a sign-in reservation", (state) =>
        Effect.map(
          state.http(
            "POST",
            `/v1/client/environment-links/${hostX.id}/remote-control-reservation`,
            { headers: bearer(state, reserving) },
          ),
          (res) => expect(res.body).toMatchObject({ decision: "open" }),
        ),
      ),
      Story.advance("1 minute"),
      Story.User.link(reserving, hostY),
      Story.User.link(reserving, hostZ),

      setAccount(switching, BASIC),
      setAccount(reserving, BASIC),
      planPass(),
      // D's link has a tunnel and waits for its confirmation, as before the pass.
      expectOn("A and D are left; A holds the one place", switching, {
        [hostA.id]: true,
        [hostB.id]: false,
        [hostC.id]: false,
        [hostD.id]: true,
      }),
      Story.expect("the switch is still pending", (state) =>
        Effect.map(
          Effect.promise(() =>
            state.ctx.db
              .select()
              .from(RelaySchema.relayBottegaRemoteControlSwaps)
              .where(eq(RelaySchema.relayBottegaRemoteControlSwaps.userId, switching.userId)),
          ),
          (rows) => expect(rows.map((row) => row.confirmedAt)).toEqual([null]),
        ),
      ),
      expectOn("X is left and holds the one place", reserving, {
        [hostX.id]: true,
        [hostY.id]: false,
        [hostZ.id]: false,
      }),
    );
  });

  it.effect("a computer the user turned on while the pass decided is kept", () => {
    const story = billingOn("plan-pass-user-switched");
    const chose = Story.User.ref("user_pass_chose");
    const hostA = Story.Host.ref("env-pass-chose-a");
    const hostB = Story.Host.ref("env-pass-chose-b");
    const hostC = Story.Host.ref("env-pass-chose-c");
    const online = Story.User.ref("user_pass_newest");
    const hostX = Story.Host.ref("env-pass-newest-x");
    const hostY = Story.Host.ref("env-pass-newest-y");
    const hostZ = Story.Host.ref("env-pass-newest-z");

    /** At the moment the pass waits for the account lock, the user turns `off` off and `on` on again. */
    const userChangesComputers = (
      user: Story.UserRef,
      off: Story.HostRef,
      on: Story.HostRef,
    ): Story.StoryStep =>
      Story.do(
        `${user.userId} turns ${off.id} off and ${on.id} on while the pass decides`,
        (state) =>
          state.ctx.beforeNextTransaction(
            Effect.gen(function* () {
              yield* TestClock.adjust("1 second");
              const turnedOff = yield* state.http(
                "DELETE",
                `/v1/client/environment-links/${off.id}/remote-control`,
                { headers: bearer(state, user) },
              );
              expect(turnedOff.body).toEqual({ ok: true });
              yield* linkNow(state, user, on);
            }),
          ),
      );

    return story(
      setAccount(chose, PRO),
      setAccount(online, PRO),
      ...[hostA, hostB, hostC].map((host) => Story.User.link(chose, host)),
      ...[hostX, hostY, hostZ].map((host) => Story.User.link(online, host)),
      Story.advance("1 minute"),

      // The pass has read the plan and the links, and would turn A and C off: the user
      // chose B when buying.
      setAccount(chose, { ...BASIC, candidates: [hostB.id] }),
      userChangesComputers(chose, hostB, hostA),
      planPass(),
      expectOn("A, which the user just turned on, stays; C goes", chose, {
        [hostA.id]: true,
        [hostB.id]: false,
        [hostC.id]: false,
      }),
      Story.expect("the pass told C only", (state) => {
        expect(timesTold(state, hostC)).toBe(1);
        expect(timesTold(state, hostA)).toBe(0);
      }),

      // Without a candidate the pass would keep Z, the one that connected last. Y is
      // connected too, and still X stays: the user's action is newer than what Cloudflare said.
      setTunnel(hostY, { status: "healthy", connsActiveAt: "2026-12-21T12:00:10.000000Z" }),
      setTunnel(hostZ, { status: "healthy", connsActiveAt: "2026-12-21T12:00:20.000000Z" }),
      setAccount(online, BASIC),
      userChangesComputers(online, hostZ, hostX),
      planPass(),
      expectOn("X, which the user just turned on, stays; Y goes", online, {
        [hostX.id]: true,
        [hostY.id]: false,
        [hostZ.id]: false,
      }),
    );
  });
});

describe("Plan pass: computers that have not read a new time", () => {
  it.effect("a trial reported late queues notices; a computer is told until it reads", () => {
    const story = billingOn("plan-pass-notices");
    const user = Story.User.ref("user_pass_notices");
    const hostA = Story.Host.ref("env-pass-notices-a");
    const hostB = Story.Host.ref("env-pass-notices-b");
    const told = { a: 0, b: 0 };
    const remember = Story.do("count what the computers were told so far", (state) => {
      told.a = timesTold(state, hostA);
      told.b = timesTold(state, hostB);
    });

    return story(
      // The billing service is down when the account first turns remote control on: the
      // computers are answered without the trial's end.
      setDown(true),
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      drainQueue,
      Story.advance("5 minutes"),
      Story.cron(),
      Story.expect("nothing is queued while the trial is not reported", (state) =>
        Effect.map(noticeRows(state), (rows) => expect(rows).toHaveLength(0)),
      ),

      setDown(false),
      Story.advance("5 minutes"),
      Story.cron(),
      Story.expect("the late report queued a notice for each computer that is on", (state) =>
        Effect.gen(function* () {
          expect(service(state).trialStarts.get(user.userId)).toBe(START);
          expect((yield* noticeRows(state)).map((row) => row.environmentId)).toEqual([
            hostA.id,
            hostB.id,
          ]);
        }),
      ),
      planPass(),
      Story.expect("both computers were told", (state) => {
        expect(timesTold(state, hostA)).toBeGreaterThan(0);
        expect(timesTold(state, hostB)).toBeGreaterThan(0);
      }),

      hostGetPlan(hostA),
      Story.ok({ billing: "on", remoteControl: "on", status: "trial" }),
      Story.expect("A has read its plan: its notice is gone", (state) =>
        Effect.map(noticeRows(state), (rows) =>
          expect(rows.map((row) => row.environmentId)).toEqual([hostB.id]),
        ),
      ),
      remember,
      planPass(),
      Story.expect("B is told again, A is not", (state) => {
        expect(timesTold(state, hostA)).toBe(told.a);
        expect(timesTold(state, hostB)).toBe(told.b + 1);
      }),

      hostGetPlan(hostB),
      Story.ok(),
      remember,
      planPass(),
      Story.expect("nobody waits and nobody is told", (state) =>
        Effect.gen(function* () {
          expect(yield* noticeRows(state)).toHaveLength(0);
          expect(timesTold(state, hostA)).toBe(told.a);
          expect(timesTold(state, hostB)).toBe(told.b);
        }),
      ),
    );
  });
});

describe("Plan pass: billing off", () => {
  it.effect("the pass asks nobody, touches no tunnel and writes no row", () => {
    const story = Story.make({
      name: "plan-pass-billing-off",
      startTime: START,
      config: { billing: { service: null, startsAt: null } },
    });
    const user = Story.User.ref("user_pass_off");
    const hosts = ["a", "b", "c", "d"].map((name) => Story.Host.ref(`env-pass-off-${name}`));
    const [hostA] = hosts as [Story.HostRef];

    return story(
      // More computers than any plan allows, and a notice from a time billing was on.
      Story.do("the account may have four tunnels", (state) =>
        Effect.promise(() =>
          state.ctx.db.insert(RelaySchema.relayManagedTunnelLimits).values({
            userId: user.userId,
            maxTunnels: 4,
            createdAt: START,
            updatedAt: START,
          }),
        ),
      ),
      ...hosts.map((host) => Story.User.link(user, host)),
      Story.do("a computer waits for a notice from a time billing was on", (state) =>
        Effect.promise(() =>
          state.ctx.db
            .insert(notice)
            .values({ userId: user.userId, environmentId: hostA.id, since: START }),
        ),
      ),
      Story.advance("30 days"),
      changesNothing("the pass changes nothing"),
      Story.cron(),
      Story.expect("nor does the cron, and the billing service heard nothing", (state) =>
        Effect.gen(function* () {
          expect(service(state).requests).toHaveLength(0);
          for (const host of hosts) {
            expect(tunnelLives(state, host)).toBe(true);
            expect(timesTold(state, host)).toBe(0);
          }
          expect(yield* noticeRows(state)).toHaveLength(1);
          expect(
            yield* Effect.promise(() =>
              state.ctx.db.select().from(RelaySchema.relayBottegaBillingAccounts),
            ),
          ).toHaveLength(0);
        }),
      ),
      expectOn(
        "every computer is on",
        user,
        Object.fromEntries(hosts.map((host) => [host.id, true])),
      ),

      // The row names the account and a computer, so it goes with the account.
      Story.do("Clerk says the account was deleted", (state) =>
        Effect.gen(function* () {
          const signed = Crypto.signClerkWebhook(
            { type: "user.deleted", data: { id: user.userId } },
            yield* state.nowSeconds,
          );
          const answered = yield* state.http("POST", "/v1/webhooks/clerk", {
            headers: signed.headers,
            body: signed.body,
          });
          expect(answered.status).toBe(200);
        }),
      ),
      Story.expect("the notice went with the record of the deletion", (state) =>
        Effect.map(noticeRows(state), (rows) => expect(rows).toHaveLength(0)),
      ),
    );
  });
});
