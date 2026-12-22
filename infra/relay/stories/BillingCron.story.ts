/**
 * [INPUT]: The real relay runtime, fake Cloudflare, in-memory Postgres, and the in-memory billing service of the story testkit.
 * [OUTPUT]: Proves the plan pass of the relay's cron. With billing off it asks nobody, touches no tunnel and writes no row, and an account's deletion still takes its notice. It takes the accounts batch by batch from a cursor: two runs reach 39 batches; a batch that fails, one account that cannot be asked, and a Cloudflare rate limit (also in a teardown the pass runs itself) each stop the run, and the next run asks again. An expired account: its computers are told, their tunnels go (also a connected one, also the leftover of a link that is off), the hostname, the DNS record and the link stay; the allocation goes a day later, and the listing says paused all along; after a payment the computer's recovery makes a new tunnel on the same hostname, with the DNS record that was kept or a new one, and before it the recovery is refused with the time to ask again; a payment, a relink or another writer between the look and a removal keeps the tunnel, also the next tunnel of the same account. More computers on than the plan allows: the plan's candidate stays, else the most recently online, else the latest link; the others are turned off one by one, the last in rank first, as a user turns one off; nothing is turned off while a switch or a sign-in reservation is under way; an upgrade while Cloudflare is asked or a computer is told turns nothing more off; a candidate that goes off, also by a turn-off that arrives while the pass decides, makes the pass look again; a preference write does not make a computer the newest, and a computer that came on after the look is. A run that is cut off: the next run begins with the account it stopped at, the notices rotate, and what a turn-off left behind is swept after ten minutes. A trial's start, reported by the queue or by the cron, queues plan notices, and a computer is told until it reads its plan.
 * [POS]: Story coverage for infra/relay/src/bottega/billing/cron.ts, planNotices.ts and planPassCursor.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { asc, eq, isNotNull } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import * as BillingCron from "../src/bottega/billing/cron.ts";
import * as ManagedEndpointAllocations from "../src/environments/ManagedEndpointAllocations.ts";
import * as RelaySchema from "../src/bottega/schema.ts";
import { managedEndpointForHostname } from "../src/deploymentConfig.ts";
import * as BillingService from "../testkit/story/BillingService.ts";
import type * as Boundaries from "../testkit/story/Boundaries.ts";
import * as Crypto from "../testkit/story/Crypto.ts";
import {
  A_YEAR_LATER,
  BASIC,
  billingOff,
  billingOn,
  drainQueue,
  encodeJson,
  endedAt,
  hostGetPlan,
  jsonHeaders,
  linkNow,
  linkNowOk,
  postAccountChanged,
  PRO,
  service,
  setAccount,
  setDown,
  START,
} from "../testkit/story/BillingStory.ts";
import * as Story from "../testkit/story/Story.ts";

const link = RelaySchema.relayEnvironmentLinks;
const allocation = RelaySchema.relayManagedEndpointAllocations;
const notice = RelaySchema.relayBottegaBillingPendingNotices;

/** The plan pass alone, without the rest of the cron: what it queued is still on the queue after it. */
const planPass = (label = "the plan pass runs"): Story.StoryStep =>
  Story.do(label, (state) => state.ctx.run(BillingCron.runPlanPass));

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

/** The account the pass keeps as its place, if it keeps one. */
const cursorRows = (state: Story.StoryState) =>
  Effect.map(
    Effect.promise(() => state.ctx.db.select().from(RelaySchema.relayBottegaBillingPassCursor)),
    (rows) => rows.map((row) => row.userId),
  );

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

/**
 * What the account's listing says of a computer: its link is on, and the ended plan paused it.
 * Paused is what keeps a client from offering the computer as one to connect to.
 */
const expectListedPaused = (
  label: string,
  user: Story.UserRef,
  host: Story.HostRef,
): ReadonlyArray<Story.StoryStep> => [
  Story.User.listEnvironments(user),
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    const listed = (res.body as { readonly environments: ReadonlyArray<any> }).environments.find(
      (environment) => environment.environmentId === host.id,
    );
    expect(listed.endpoint.providerKind).toBe("cloudflare_tunnel");
    expect(listed.remoteControlPaused).toBe(true);
  }),
];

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
      cursor: await state.ctx.db.select().from(RelaySchema.relayBottegaBillingPassCursor),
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

/** The user pays: the billing service has the new plan and tells the relay that the account changed. */
const payNow = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  account: BillingService.FakeBillingAccount,
) {
  service(state).setAccount(user.userId, account);
  const told = yield* postAccountChanged(state, user);
  expect(told.status).toBe(204);
});

/** `act` runs once, while the relay's next notice to the computer is on its way through the tunnel. */
const duringNextNotification = (
  label: string,
  host: Story.HostRef,
  act: (state: Story.StoryState) => Effect.Effect<void>,
): Story.StoryStep =>
  Story.do(label, (state) => {
    const { hostname } = state.getLinkedHost(host);
    const answer = state.ctx.http.hostResponders.get(hostname);
    if (answer === undefined) throw new Error(`${host.id} has no responder`);
    state.ctx.http.hostResponders.set(hostname, (recorded, raw) => {
      state.ctx.http.hostResponders.set(hostname, answer);
      return Effect.andThen(act(state), answer(recorded, raw));
    });
  });

/** `act` runs once, while the relay's next request of this kind to Cloudflare is on its way. */
const duringNextCloudflare = (
  label: string,
  op: string,
  act: (state: Story.StoryState) => Effect.Effect<void>,
): Story.StoryStep =>
  Story.do(label, (state) => {
    state.ctx.cloudflare.onTunnelOp = (called) => {
      if (called !== op) return undefined;
      state.ctx.cloudflare.onTunnelOp = undefined;
      return act(state);
    };
  });

/**
 * The pass runs until `blocked` says that it waits for something that never comes. Then the
 * time of the accounts' part runs out, and the pass does the rest and ends.
 */
const planPassCutOff = (label: string, blocked: () => Deferred.Deferred<void>): Story.StoryStep =>
  Story.do(label, (state) =>
    Effect.gen(function* () {
      const pass = yield* Effect.forkChild(state.ctx.run(BillingCron.runPlanPass));
      yield* Deferred.await(blocked());
      yield* TestClock.adjust("150 seconds");
      yield* Fiber.join(pass);
    }),
  );

const waitsForever = (blocked: Deferred.Deferred<void>) =>
  Effect.andThen(Deferred.succeed(blocked, undefined), Effect.never);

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
      // A linked before the service knew the trial: it is told once, and reads when it ends.
      planPass(),
      hostGetPlan(hostA),
      Story.ok({ status: "trial", nextCheckAt: trialEnd }),
      changesNothing("a pass during the trial changes nothing"),

      Story.advance("7 days"),
      setAccount(user, endedAt(trialEnd)),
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
      setAccount(user, endedAt(START)),
      Story.do("the user pays while the answer for all accounts is on its way", (state) =>
        service(state).betweenNextBatchAnswerAndItsArrival(
          Effect.sync(() => service(state).setAccount(user.userId, PRO)),
        ),
      ),
      planPass(),
      // The computer was told to check its state, which changes nothing for it.
      Story.expect("the pass asked once more for this account and removed nothing", (state) =>
        Effect.gen(function* () {
          expect(tunnelLives(state, hostA)).toBe(true);
          const [row] = yield* allocationRows(state, user);
          expect(row?.tunnelReleasedAt).toBeNull();
        }),
      ),
      expectOn("the link is on", user, { [hostA.id]: true }),
    );
  });

  it.effect("the hostname and the DNS record stay for a day, then the allocation goes", () => {
    const story = billingOn("plan-pass-day-later");
    const user = Story.User.ref("user_pass_day");
    const hostA = Story.Host.ref("env-pass-day-a");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      setAccount(user, endedAt(START)),
      planPass(),
      Story.expect("the tunnel is gone", (state) => expect(tunnelLives(state, hostA)).toBe(false)),
      ...expectListedPaused("the listing says the computer is on and paused", user, hostA),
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
      ...expectListedPaused("without an allocation the listing still says paused", user, hostA),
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

      setAccount(user, endedAt(START)),
      planPass(),
      Story.expect("both tunnels are gone", (state) => {
        expect(tunnelLives(state, hostA)).toBe(false);
        expect(tunnelLives(state, hostB)).toBe(false);
      }),
      expectOn("A is still on and B is still off", user, { [hostA.id]: true, [hostB.id]: false }),
    );
  });

  it.effect("a computer the pass paused gets its tunnel back when the plan is paid", () => {
    const story = billingOn("plan-pass-then-recovery");
    // One account pays within the day, the other after its allocation was withdrawn.
    const soon = Story.User.ref("user_pass_recover_soon");
    const late = Story.User.ref("user_pass_recover_late");
    const hostA = Story.Host.ref("env-pass-recover-a");
    const hostB = Story.Host.ref("env-pass-recover-b");
    const before = new Map<string, { readonly tunnelId: string; readonly dnsRecordId: string }>();
    const remember = (host: Story.HostRef) =>
      Story.do(`remember the tunnel and the DNS record of ${host.id}`, (state) => {
        const [record] = dnsRecordsOf(state, host);
        before.set(host.id, {
          tunnelId: state.getLinkedHost(host).tunnelId!,
          dnsRecordId: record!.id,
        });
      });
    /** The plan refuses the recovery and says when to ask again: five minutes in the first week. */
    const expectExpired = (label: string): Story.StoryStep =>
      Story.response(label, (res) =>
        Effect.map(Clock.currentTimeMillis, (now) => {
          expect(res.status).toBe(403);
          expect(res.body).toMatchObject({
            _tag: "RelayPlanExpiredError",
            code: "plan_expired",
            expiredAt: START,
            retryAt: DateTime.formatIso(DateTime.makeUnsafe(now + 5 * 60 * 1_000)),
          });
        }),
      );
    /** The recovery made a new tunnel under the computer's hostname, and Cloudflare has it. */
    const expectRecovered = (
      label: string,
      user: Story.UserRef,
      host: Story.HostRef,
      dnsRecord: "the same" | "a new one",
    ): ReadonlyArray<Story.StoryStep> => [
      Story.response(label, (res, state) =>
        Effect.gen(function* () {
          expect(res.status).toBe(200);
          const { hostname } = state.getLinkedHost(host);
          const answer = res.body as {
            readonly endpoint: unknown;
            readonly endpointRuntime: { readonly tunnelId: string };
          };
          expect(answer.endpoint).toEqual(managedEndpointForHostname(hostname));
          expect(answer.endpointRuntime.tunnelId).not.toBe(before.get(host.id)!.tunnelId);
          expect(tunnelLives(state, host)).toBe(true);
          const records = dnsRecordsOf(state, host);
          expect(records).toHaveLength(1);
          expect(records[0]!.id === before.get(host.id)!.dnsRecordId).toBe(
            dnsRecord === "the same",
          );
          const rows = yield* allocationRows(state, user);
          expect(rows).toMatchObject([
            {
              environmentId: host.id,
              hostname,
              tunnelId: answer.endpointRuntime.tunnelId,
              dnsRecordId: records[0]!.id,
              tunnelReleasedAt: null,
            },
          ]);
        }),
      ),
      Story.User.listEnvironments(user),
      Story.response("and the listing no longer says paused", (res) =>
        expect((res.body as any).environments[0].remoteControlPaused).toBe(false),
      ),
    ];

    return story(
      setAccount(soon, PRO),
      setAccount(late, PRO),
      Story.User.link(soon, hostA),
      Story.User.link(late, hostB),
      remember(hostA),
      remember(hostB),
      setAccount(soon, endedAt(START)),
      setAccount(late, endedAt(START)),
      planPass(),
      Story.expect("both tunnels are gone", (state) => {
        expect(tunnelLives(state, hostA)).toBe(false);
        expect(tunnelLives(state, hostB)).toBe(false);
      }),

      // Within the day: the allocation is kept, with its hostname and its DNS record.
      Story.Host.recoverTunnel(hostA),
      expectExpired("before a payment A's recovery is refused, with the time to ask again"),
      Story.Host.registerRecovery(hostA),
      expectExpired("and so is the recovery that provisions nothing"),
      Story.expect("the refusals made no tunnel", (state) =>
        expect(tunnelLives(state, hostA)).toBe(false),
      ),
      Story.do("the user pays", (state) => payNow(state, soon, PRO)),
      Story.Host.recoverTunnel(hostA),
      ...expectRecovered(
        "after the payment A has a new tunnel on its DNS record",
        soon,
        hostA,
        "the same",
      ),

      // A day later: the pass withdrew the allocation of the account that did not pay.
      Story.advance("25 hours"),
      planPass("the plan pass runs 25 hours after the plan ended"),
      Story.expect("B has no allocation and no DNS record, and A keeps its tunnel", (state) =>
        Effect.gen(function* () {
          expect(yield* allocationRows(state, late)).toHaveLength(0);
          expect(dnsRecordsOf(state, hostB)).toHaveLength(0);
          expect(tunnelLives(state, hostA)).toBe(true);
        }),
      ),
      Story.Host.recoverTunnel(hostB),
      expectExpired("before a payment B's recovery is refused, with the time to ask again"),
      Story.expect("the refusal reserved nothing", (state) =>
        Effect.map(allocationRows(state, late), (rows) => expect(rows).toHaveLength(0)),
      ),
      Story.do("the user pays", (state) => payNow(state, late, PRO)),
      Story.Host.recoverTunnel(hostB),
      ...expectRecovered(
        "after the payment B has a new tunnel and a new DNS record, on the same hostname",
        late,
        hostB,
        "a new one",
      ),
      changesNothing("a pass after both payments changes nothing"),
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

  it.effect("while a switch or a sign-in reservation is under way, nothing is turned off", () => {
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
              headers: jsonHeaders(state, switching),
              body: encodeJson({ replacedEnvironmentId: hostA.id }),
            },
          );
          expect(prepared.status).toBe(200);
          yield* linkNowOk(state, switching, hostD, {
            swapId: (prepared.body as { readonly requestId: string }).requestId,
          });
        }),
      ),

      // X signs in again: it holds a reservation.
      setAccount(reserving, PRO),
      Story.User.link(reserving, hostX),
      Story.do("X holds a sign-in reservation", (state) =>
        Effect.map(
          state.http(
            "POST",
            `/v1/client/environment-links/${hostX.id}/remote-control-reservation`,
            { headers: jsonHeaders(state, reserving) },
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
      expectOn("no computer of the switching account is turned off", switching, {
        [hostA.id]: true,
        [hostB.id]: true,
        [hostC.id]: true,
        [hostD.id]: true,
      }),
      expectOn("nor of the reserving account", reserving, {
        [hostX.id]: true,
        [hostY.id]: true,
        [hostZ.id]: true,
      }),
      Story.expect("and no computer was told", (state) => {
        for (const host of [hostA, hostB, hostC, hostD, hostX, hostY, hostZ]) {
          expect(timesTold(state, host)).toBe(0);
        }
      }),

      // Both end within 15 minutes: the swap is withdrawn by the cron, the reservation expires.
      Story.advance("16 minutes"),
      Story.cron(),
      planPass("a run after the switch and the reservation ended"),
      expectOn("B, one of the two links written last, stays; D never confirmed", switching, {
        [hostA.id]: false,
        [hostB.id]: true,
        [hostC.id]: false,
        [hostD.id]: false,
      }),
      expectOn("Y stays", reserving, {
        [hostX.id]: false,
        [hostY.id]: true,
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
    const newest = Story.User.ref("user_pass_newest");
    const hostX = Story.Host.ref("env-pass-newest-x");
    const hostY = Story.Host.ref("env-pass-newest-y");
    const hostZ = Story.Host.ref("env-pass-newest-z");

    return story(
      setAccount(chose, PRO),
      ...[hostA, hostB, hostC].map((host) => Story.User.link(chose, host)),
      Story.advance("1 minute"),

      // The pass has looked, and would turn A and C off: the user chose B when buying.
      // Before it takes the account lock, the user turns B off and links C again.
      setAccount(chose, { ...BASIC, candidates: [hostB.id] }),
      Story.do("the user changes computers at the moment the pass waits for the lock", (state) =>
        state.ctx.beforeNextTransaction(
          Effect.gen(function* () {
            yield* TestClock.adjust("1 second");
            const turnedOff = yield* state.http(
              "DELETE",
              `/v1/client/environment-links/${hostB.id}/remote-control`,
              { headers: jsonHeaders(state, chose) },
            );
            expect(turnedOff.body).toEqual({ ok: true });
            yield* linkNowOk(state, chose, hostC);
          }),
        ),
      ),
      planPass(),
      expectOn("the pass looked again: C, the link written last, stays; A goes", chose, {
        [hostA.id]: false,
        [hostB.id]: false,
        [hostC.id]: true,
      }),
      Story.expect("the pass told A only", (state) => {
        expect(timesTold(state, hostA)).toBe(1);
        expect(timesTold(state, hostC)).toBe(0);
      }),

      // Z was not on when the pass looked. The relay still held the answer "3 computers", so
      // Z turns on while Cloudflare is asked about X and Y. Y is connected, and still Z
      // stays: the user's action is newer than the look.
      setAccount(newest, PRO),
      Story.User.link(newest, hostX),
      Story.User.link(newest, hostY),
      setTunnel(hostY, { status: "healthy", connsActiveAt: "2026-12-21T12:00:10.000000Z" }),
      setAccount(newest, BASIC),
      duringNextCloudflare("the user turns Z on while the pass looks", "tunnel.get", (state) =>
        linkNowOk(state, newest, hostZ),
      ),
      planPass(),
      expectOn("Z, which the user just turned on, stays; X and Y go", newest, {
        [hostX.id]: false,
        [hostY.id]: false,
        [hostZ.id]: true,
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

describe("Plan pass: nothing is changed on an old look", () => {
  it.effect(
    "a batch that gets no answer stops the run there; the next run asks for it again",
    () => {
      const story = billingOn("plan-pass-batch-fails");
      // By their ids: the first batch of 100 has A's and W's accounts, the second has B's.
      const first = Story.User.ref("user_reads_a_ended");
      const hostA = Story.Host.ref("env-reads-ended-a");
      const waiting = Story.User.ref("user_reads_a_waiting");
      const hostW = Story.Host.ref("env-reads-waiting-w");
      const second = Story.User.ref("user_reads_c_ended");
      const hostB = Story.Host.ref("env-reads-ended-b");
      const batches = (state: Story.StoryState) =>
        service(state)
          .requestsTo("/v1/entitlements/batch")
          .map((request) => (request.body as { readonly userIds: ReadonlyArray<string> }).userIds);
      const asked = { batches: 0 };

      return story(
        setAccount(first, PRO),
        Story.User.link(first, hostA),
        setAccount(second, PRO),
        Story.User.link(second, hostB),
        // W's account starts its trial: the queue reports it, and W waits for its notice.
        Story.User.link(waiting, hostW),
        drainQueue,
        Story.do("100 other accounts have a computer", (state) =>
          Effect.promise(() =>
            state.ctx.db.insert(link).values(
              Array.from({ length: 100 }, (_, index) => ({
                userId: `user_reads_b_${String(index).padStart(3, "0")}`,
                environmentId: `env-reads-other-${index}`,
                environmentPublicKey: "other",
                endpointHttpBaseUrl: "https://other.example.test/",
                endpointWsBaseUrl: "wss://other.example.test/ws",
                endpointProviderKind: "manual",
                createdAt: START,
                updatedAt: START,
              })),
            ),
          ),
        ),
        setAccount(first, endedAt(START)),
        setAccount(second, endedAt(START)),

        Story.do("after its first batch answer, the billing service answers no batch", (state) =>
          service(state).betweenNextBatchAnswerAndItsArrival(
            Effect.sync(() => service(state).setPathDown("/v1/entitlements/batch", true)),
          ),
        ),
        planPass(),
        Story.expect("the first batch's account is done; nothing behind it is changed", (state) =>
          Effect.gen(function* () {
            expect(batches(state)).toHaveLength(2);
            // A was confirmed by its own question before the second batch failed.
            expect(tunnelLives(state, hostA)).toBe(false);
            expect(tunnelLives(state, hostB)).toBe(true);
            expect(timesTold(state, hostW)).toBe(0);
            expect((yield* noticeRows(state)).map((row) => row.toldAt)).toEqual([null]);
            expect(yield* cursorRows(state)).toEqual(["user_reads_b_097"]);
            asked.batches = batches(state).length;
          }),
        ),

        Story.do("batches are answered again", (state) =>
          service(state).setPathDown("/v1/entitlements/batch", false),
        ),
        Story.advance("1 minute"),
        planPass(),
        Story.expect("the next run begins with the batch that failed", (state) => {
          expect(batches(state)[asked.batches]?.[0]).toBe("user_reads_b_098");
          expect(tunnelLives(state, hostB)).toBe(false);
          expect(timesTold(state, hostW)).toBe(1);
        }),
      );
    },
  );

  it.effect("one account that cannot be asked stops the run: no sweep and no notice follow", () => {
    const story = billingOn("plan-pass-single-read-fails");
    const ended = Story.User.ref("user_single_a_ended");
    const hostA = Story.Host.ref("env-single-ended-a");
    const waiting = Story.User.ref("user_single_b_waiting");
    const hostW = Story.Host.ref("env-single-waiting-w");
    const other = Story.User.ref("user_single_c_leftover");
    const hostL = Story.Host.ref("env-single-leftover-l");
    const leftovers = (state: Story.StoryState) =>
      Effect.map(allocationRows(state, other), (rows) => rows.map((row) => row.environmentId));

    return story(
      setAccount(ended, PRO),
      Story.User.link(ended, hostA),
      Story.User.link(waiting, hostW),
      drainQueue,
      // L was turned off and the queue gave up on its teardown: ten minutes later the sweep
      // would remove what L left.
      setAccount(other, PRO),
      Story.User.link(other, hostL),
      Story.User.turnOffRemoteControl(other, hostL),
      Story.ok({ ok: true }),
      Story.do("the queue gives up on L's teardown", (state) => {
        state.ctx.queues.tunnelReleaseJobs.length = 0;
      }),
      Story.advance("10 minutes"),
      setAccount(ended, endedAt(START)),
      Story.do("single questions get no answer", (state) =>
        service(state).setPathDown("/v1/entitlement", true),
      ),
      planPass(),
      Story.expect("A keeps its tunnel, and the pass keeps no place", (state) =>
        Effect.gen(function* () {
          expect(tunnelLives(state, hostA)).toBe(true);
          expect(yield* cursorRows(state)).toEqual([]);
        }),
      ),
      Story.expect("nothing was swept and no waiting computer was told", (state) =>
        Effect.gen(function* () {
          expect(yield* leftovers(state)).toEqual([hostL.id]);
          expect(timesTold(state, hostW)).toBe(0);
          expect((yield* noticeRows(state)).map((row) => row.toldAt)).toEqual([null]);
        }),
      ),

      Story.do("single questions are answered again", (state) =>
        service(state).setPathDown("/v1/entitlement", false),
      ),
      Story.advance("1 minute"),
      planPass(),
      Story.expect("the next run does all three", (state) =>
        Effect.gen(function* () {
          expect(tunnelLives(state, hostA)).toBe(false);
          expect(yield* leftovers(state)).toEqual([]);
          expect(timesTold(state, hostW)).toBe(1);
        }),
      ),
    );
  });

  it.effect("a payment and a relink while the computer is told keep the tunnel", () => {
    const story = billingOn("plan-pass-paid-while-told");
    const user = Story.User.ref("user_pass_paid_told");
    const hostA = Story.Host.ref("env-pass-paid-told-a");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      setAccount(user, endedAt(START)),
      duringNextNotification("the user pays and A links again while A is told", hostA, (state) =>
        Effect.andThen(payNow(state, user, PRO), linkNowOk(state, user, hostA)),
      ),
      planPass(),
      Story.expect("A's tunnel is still there and not marked released", (state) =>
        Effect.gen(function* () {
          expect(timesTold(state, hostA)).toBe(1);
          expect(tunnelLives(state, hostA)).toBe(true);
          const [row] = yield* allocationRows(state, user);
          expect(row?.tunnelId).toBe(state.getLinkedHost(hostA).tunnelId);
          expect(row?.tunnelReleasedAt).toBeNull();
        }),
      ),
      expectOn("the link is on", user, { [hostA.id]: true }),
      changesNothing("a second pass changes nothing"),
    );
  });

  it.effect("25 hours after the end, a payment and a relink keep the new tunnel", () => {
    const story = billingOn("plan-pass-paid-at-25-hours");
    const user = Story.User.ref("user_pass_paid_late");
    const hostA = Story.Host.ref("env-pass-paid-late-a");
    const tunnel = { old: "" };

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      setAccount(user, endedAt(START)),
      Story.advance("25 hours"),
      duringNextNotification(
        "A's tunnel is gone at Cloudflare; the user pays and A links again, with a new tunnel",
        hostA,
        (state) =>
          Effect.gen(function* () {
            tunnel.old = state.getLinkedHost(hostA).tunnelId ?? "";
            tunnelOf(state, hostA).deletedAt = "2026-12-22T13:00:00.000Z";
            yield* payNow(state, user, PRO);
            yield* linkNowOk(state, user, hostA);
          }),
      ),
      planPass(),
      Story.expect("the new tunnel, its DNS record and the allocation are there", (state) =>
        Effect.gen(function* () {
          const { tunnelId } = state.getLinkedHost(hostA);
          expect(tunnelId).not.toBe(tunnel.old);
          expect(tunnelLives(state, hostA)).toBe(true);
          expect(dnsRecordsOf(state, hostA)).toHaveLength(1);
          expect((yield* allocationRows(state, user)).map((row) => row.tunnelId)).toEqual([
            tunnelId,
          ]);
        }),
      ),
      expectOn("the link is on", user, { [hostA.id]: true }),
    );
  });

  it.effect("an allocation that was written after the pass chose it is kept for this run", () => {
    const story = billingOn("plan-pass-moved-pin");
    const user = Story.User.ref("user_pass_pin");
    const hostA = Story.Host.ref("env-pass-pin-a");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      setAccount(user, endedAt(START)),
      // The plan is still ended. Another teardown claims the allocation meanwhile, as the
      // idle-tunnel sweep does: the pass no longer holds the allocation it chose.
      Story.do("another writer claims A's allocation while the pass asks once more", (state) =>
        service(state).betweenNextAnswerAndItsArrival(
          state.ctx
            .run(
              Effect.gen(function* () {
                const allocations = yield* ManagedEndpointAllocations.ManagedEndpointAllocations;
                const owner = { userId: user.userId, environmentId: hostA.id };
                const row = yield* allocations.get(owner);
                yield* allocations.claimRelease({
                  ...owner,
                  tunnelId: row?.tunnelId ?? "",
                  generation: row?.generation ?? 0,
                });
              }),
            )
            .pipe(Effect.orDie),
        ),
      ),
      planPass(),
      Story.expect("the tunnel is kept", (state) => expect(tunnelLives(state, hostA)).toBe(true)),
      planPass("the next run chooses the allocation as it is now"),
      Story.expect("and removes the tunnel", (state) =>
        expect(tunnelLives(state, hostA)).toBe(false),
      ),
    );
  });

  it.effect("an upgrade while Cloudflare is asked turns nothing off", () => {
    const story = billingOn("plan-pass-upgrade-meanwhile");
    const user = Story.User.ref("user_pass_upgrade");
    const hostA = Story.Host.ref("env-pass-upgrade-a");
    const hostB = Story.Host.ref("env-pass-upgrade-b");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      setAccount(user, BASIC),
      // The billing service has not told the relay yet.
      duringNextCloudflare("the user upgrades to Pro while the pass looks", "tunnel.get", (state) =>
        Effect.sync(() => service(state).setAccount(user.userId, PRO)),
      ),
      planPass(),
      expectOn("both computers stay on", user, { [hostA.id]: true, [hostB.id]: true }),
      Story.expect("and neither was told", (state) => {
        expect(timesTold(state, hostA)).toBe(0);
        expect(timesTold(state, hostB)).toBe(0);
      }),
    );
  });

  it.effect("a payment while one tunnel goes keeps the account's next tunnel", () => {
    const story = billingOn("plan-pass-paid-between-tunnels");
    const user = Story.User.ref("user_pass_paid_between");
    const hostA = Story.Host.ref("env-pass-paid-between-a");
    const hostB = Story.Host.ref("env-pass-paid-between-b");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostA),
      Story.User.link(user, hostB),
      setAccount(user, endedAt(START)),
      // The billing service has not told the relay yet.
      duringNextCloudflare("the user pays while A's tunnel is deleted", "tunnel.delete", (state) =>
        Effect.sync(() => service(state).setAccount(user.userId, PRO)),
      ),
      planPass(),
      Story.expect("the pass asked again before B's tunnel, and kept it", (state) => {
        expect(tunnelLives(state, hostA)).toBe(false);
        expect(tunnelLives(state, hostB)).toBe(true);
      }),
    );
  });

  it.effect("an upgrade while one computer is told keeps the next computer on", () => {
    const story = billingOn("plan-pass-upgrade-between-turn-offs");
    const user = Story.User.ref("user_pass_upgrade_between");
    const hostA = Story.Host.ref("env-pass-upgrade-between-a");
    const hostB = Story.Host.ref("env-pass-upgrade-between-b");
    const hostC = Story.Host.ref("env-pass-upgrade-between-c");

    return story(
      setAccount(user, PRO),
      ...[hostA, hostB, hostC].map((host) => Story.User.link(user, host)),
      setAccount(user, { ...BASIC, candidates: [hostB.id] }),
      // C is turned off first. The billing service has not told the relay of the upgrade.
      duringNextNotification("the user upgrades to Pro while C is told", hostC, (state) =>
        Effect.sync(() => service(state).setAccount(user.userId, PRO)),
      ),
      planPass(),
      expectOn("the pass asked again before A, and left it on", user, {
        [hostA.id]: true,
        [hostB.id]: true,
        [hostC.id]: false,
      }),
    );
  });

  it.effect("a rate limit in a teardown the pass runs itself stops the pass too", () => {
    const story = billingOn("plan-pass-rate-limit-inline");
    const user = Story.User.ref("user_pass_429_inline");
    const hostA = Story.Host.ref("env-pass-429-inline-a");
    const hostB = Story.Host.ref("env-pass-429-inline-b");
    const hostC = Story.Host.ref("env-pass-429-inline-c");
    const waiting = Story.User.ref("user_pass_429_waiting");
    const hostW = Story.Host.ref("env-pass-429-waiting-w");

    return story(
      // W's account starts its trial: the queue reports it, and W waits for its notice.
      Story.User.link(waiting, hostW),
      drainQueue,
      setAccount(user, PRO),
      ...[hostA, hostB, hostC].map((host) => Story.User.link(user, host)),
      setAccount(user, { ...BASIC, candidates: [hostB.id] }),
      // The queue takes no job, so the pass tears the tunnel down itself.
      Story.do("the queue refuses jobs", (state) => state.ctx.queues.failCleanupEnqueue()),
      Story.Cloudflare.failTunnelOp("tunnel.delete", { cause: { status: 429 } }),
      planPass(),
      expectOn("C was turned off, and the pass did not go on to A", user, {
        [hostA.id]: true,
        [hostB.id]: true,
        [hostC.id]: false,
      }),
      Story.expect("nor to the waiting computer", (state) =>
        expect(timesTold(state, hostW)).toBe(0),
      ),
      Story.Cloudflare.clearFailures(),
      planPass(),
      expectOn("the next run turns A off", user, {
        [hostA.id]: false,
        [hostB.id]: true,
        [hostC.id]: false,
      }),
      Story.expect("and tells the waiting computer", (state) =>
        expect(timesTold(state, hostW)).toBe(1),
      ),
    );
  });

  it.effect("a rate limit of Cloudflare stops the pass instead of deciding by the links", () => {
    const story = billingOn("plan-pass-rate-limit");
    const user = Story.User.ref("user_pass_429");
    const hostX = Story.Host.ref("env-pass-429-x");
    const hostY = Story.Host.ref("env-pass-429-y");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostY),
      Story.advance("1 minute"),
      // X's link is the later one, and X never connected. Y is connected.
      Story.User.link(user, hostX),
      setTunnel(hostY, { status: "healthy", connsActiveAt: "2026-12-21T12:00:10.000000Z" }),
      setAccount(user, BASIC),
      Story.Cloudflare.failTunnelOp("tunnel.get", { cause: { status: 429 } }),
      planPass(),
      expectOn("both computers are still on", user, { [hostX.id]: true, [hostY.id]: true }),
      Story.expect("and neither was told", (state) => {
        expect(timesTold(state, hostX)).toBe(0);
        expect(timesTold(state, hostY)).toBe(0);
      }),
      Story.Cloudflare.clearFailures(),
      planPass(),
      expectOn("the next run keeps Y, which is connected", user, {
        [hostX.id]: false,
        [hostY.id]: true,
      }),
    );
  });
});

describe("Plan pass: the places of a plan", () => {
  it.effect("a reserved computer that finds the plan full joins without remote control", () => {
    const story = billingOn("plan-pass-reserved-unlinked");
    const user = Story.User.ref("user_pass_reserved");
    const hostA = Story.Host.ref("env-pass-reserved-a");
    const hostB = Story.Host.ref("env-pass-reserved-b");
    const reservation = { requestId: "" };

    return story(
      setAccount(user, PRO),
      Story.do("A signs in first and installs the tunnel program", (state) =>
        Effect.map(
          state.http(
            "POST",
            `/v1/client/environment-links/${hostA.id}/remote-control-reservation`,
            { headers: jsonHeaders(state, user) },
          ),
          (res) => {
            expect(res.body).toMatchObject({ decision: "open" });
            reservation.requestId = (res.body as { readonly requestId: string }).requestId;
          },
        ),
      ),
      Story.User.link(user, hostB),
      Story.do("the next year is Basic, and the billing service tells the relay", (state) =>
        payNow(state, user, BASIC),
      ),
      changesNothing("the pass turns nothing off"),
      Story.do("A links with its reservation and finds the one place taken", (state) =>
        Effect.map(linkNow(state, user, hostA, { reservationId: reservation.requestId }), (res) => {
          expect(res.status).toBe(403);
          expect((res.body as { readonly code: string }).code).toBe("plan_full");
        }),
      ),
      Story.User.link(user, hostA, { managedTunnelsEnabled: false, registerResponder: false }),
      expectOn("A is a computer of the account, without remote control", user, {
        [hostA.id]: false,
        [hostB.id]: true,
      }),
    );
  });

  it.effect("a candidate that goes off while the pass decides: the pass looks again", () => {
    const story = billingOn("plan-pass-candidate-off");
    const user = Story.User.ref("user_pass_candidate_off");
    const hostA = Story.Host.ref("env-pass-candidate-off-a");
    const hostB = Story.Host.ref("env-pass-candidate-off-b");
    const hostC = Story.Host.ref("env-pass-candidate-off-c");

    return story(
      setAccount(user, PRO),
      ...[hostA, hostB, hostC].map((host) => Story.User.link(user, host)),
      // A never connected. C is connected.
      setTunnel(hostC, { status: "healthy", connsActiveAt: "2026-12-21T12:00:10.000000Z" }),
      setAccount(user, { ...BASIC, candidates: [hostB.id] }),
      Story.do("the user turns B off at the moment the pass waits for the lock", (state) =>
        state.ctx.beforeNextTransaction(
          Effect.map(
            state.http("DELETE", `/v1/client/environment-links/${hostB.id}/remote-control`, {
              headers: jsonHeaders(state, user),
            }),
            (res) => expect(res.body).toEqual({ ok: true }),
          ),
        ),
      ),
      planPass(),
      expectOn("C, which is connected, stays", user, {
        [hostA.id]: false,
        [hostB.id]: false,
        [hostC.id]: true,
      }),
    );
  });

  it.effect(
    "a turn-off that arrives while the pass decides waits, and the pass decides again",
    () => {
      const story = billingOn("plan-pass-turn-off-arrives");
      const user = Story.User.ref("user_pass_arrives");
      const hostA = Story.Host.ref("env-pass-arrives-a");
      const hostB = Story.Host.ref("env-pass-arrives-b");
      const hostC = Story.Host.ref("env-pass-arrives-c");

      return story(
        setAccount(user, PRO),
        ...[hostA, hostB, hostC].map((host) => Story.User.link(user, host)),
        // A is connected. C never connected.
        setTunnel(hostA, { status: "healthy", connsActiveAt: "2026-12-21T12:00:10.000000Z" }),
        setAccount(user, { ...BASIC, candidates: [hostB.id] }),
        // The pass holds the account lock and has read the links when the user's turn-off of
        // B, the candidate, arrives. The turn-off takes the same lock, so it commits after the
        // pass turned C off, and before the pass decides the next computer.
        Story.do("the user turns B off while the pass decides", (state) =>
          Effect.gen(function* () {
            const turnedOff = yield* Deferred.make<void>();
            state.ctx.whileNextTransactionHolds(
              state
                .http("DELETE", `/v1/client/environment-links/${hostB.id}/remote-control`, {
                  headers: jsonHeaders(state, user),
                })
                .pipe(
                  Effect.map((res) => expect(res.body).toEqual({ ok: true })),
                  Effect.andThen(Deferred.succeed(turnedOff, undefined)),
                ),
            );
            const { hostname } = state.getLinkedHost(hostC);
            const answer = state.ctx.http.hostResponders.get(hostname);
            if (answer === undefined) throw new Error("C has no responder");
            state.ctx.http.hostResponders.set(hostname, (recorded, raw) =>
              Effect.andThen(Deferred.await(turnedOff), answer(recorded, raw)),
            );
          }),
        ),
        planPass(),
        expectOn(
          "A, which is connected, stays: the pass turned off C first and looked again",
          user,
          {
            [hostA.id]: true,
            [hostB.id]: false,
            [hostC.id]: false,
          },
        ),
      );
    },
  );

  it.effect("a preference write on an idle computer does not make it the newest", () => {
    const story = billingOn("plan-pass-preference-write");
    const user = Story.User.ref("user_pass_preference");
    const hostX = Story.Host.ref("env-pass-preference-x");
    const hostY = Story.Host.ref("env-pass-preference-y");

    return story(
      setAccount(user, PRO),
      Story.User.link(user, hostX),
      Story.User.link(user, hostY),
      // X never connected. Y is connected.
      setTunnel(hostY, { status: "healthy", connsActiveAt: "2026-12-21T12:00:10.000000Z" }),
      setAccount(user, BASIC),
      Story.do(
        "X turns its live activities off at the moment the pass waits for the lock",
        (state) =>
          state.ctx.beforeNextTransaction(
            Effect.gen(function* () {
              yield* TestClock.adjust("1 second");
              const written = yield* state.http(
                "POST",
                `/v1/environments/${hostX.id}/live-activity-preference`,
                {
                  headers: {
                    authorization: `Bearer ${state.getLinkedHost(hostX).environmentCredential}`,
                    "content-type": "application/json",
                  },
                  body: encodeJson({ cloudUserId: user.userId, liveActivitiesEnabled: false }),
                },
              );
              expect(written.status).toBe(200);
            }),
          ),
      ),
      planPass(),
      expectOn("Y, which is connected, stays", user, { [hostX.id]: false, [hostY.id]: true }),
    );
  });
});

describe("Plan pass: a run that is cut off", () => {
  it.effect("a run cut between two turn-offs is finished by the next runs", () => {
    const story = billingOn("plan-pass-cut-between-turn-offs");
    const user = Story.User.ref("user_pass_cut");
    const hostA = Story.Host.ref("env-pass-cut-a");
    const hostB = Story.Host.ref("env-pass-cut-b");
    const hostC = Story.Host.ref("env-pass-cut-c");
    const blocked: { current: Deferred.Deferred<void> | null } = { current: null };
    const queueGivesUp = Story.do("the queue gives up on the teardown", (state) => {
      state.ctx.queues.tunnelReleaseJobs.length = 0;
    });
    const allocated = (state: Story.StoryState) =>
      Effect.map(allocationRows(state, user), (rows) => rows.map((row) => row.environmentId));

    return story(
      setAccount(user, PRO),
      ...[hostA, hostB, hostC].map((host) => Story.User.link(user, host)),
      setAccount(user, { ...BASIC, candidates: [hostB.id] }),
      Story.do("the second turn-off will wait for a lock it does not get", (state) =>
        Effect.gen(function* () {
          const deferred = yield* Deferred.make<void>();
          blocked.current = deferred;
          state.ctx.beforeNextTransaction(
            Effect.sync(() => state.ctx.beforeNextTransaction(waitsForever(deferred))),
          );
        }),
      ),
      // Of A and C, which rank alike, C goes first: the one that ranks last.
      planPassCutOff("the pass runs out of time after it turned C off", () => blocked.current!),
      expectOn("C is off and A is still on", user, {
        [hostA.id]: true,
        [hostB.id]: true,
        [hostC.id]: false,
      }),
      Story.expect("C's teardown was queued before A was decided", (state) =>
        expect(cleanupJobsFor(state)).toEqual([hostC.id]),
      ),
      queueGivesUp,

      planPass("the next run"),
      expectOn("turns A off", user, { [hostA.id]: false, [hostB.id]: true, [hostC.id]: false }),
      queueGivesUp,
      Story.expect("both tunnels are left behind", (state) =>
        Effect.map(allocated(state), (ids) => expect(ids).toEqual([hostA.id, hostB.id, hostC.id])),
      ),
      changesNothing("a pass within ten minutes leaves them: a teardown may still be on its way"),

      Story.advance("10 minutes"),
      planPass("a run ten minutes later"),
      Story.expect("removes what the two links left, and keeps B's", (state) =>
        Effect.gen(function* () {
          expect(yield* allocated(state)).toEqual([hostB.id]);
          expect(tunnelLives(state, hostA)).toBe(false);
          expect(tunnelLives(state, hostC)).toBe(false);
          expect(dnsRecordsOf(state, hostA)).toHaveLength(0);
          expect(dnsRecordsOf(state, hostC)).toHaveLength(0);
          expect(tunnelLives(state, hostB)).toBe(true);
        }),
      ),
      changesNothing("a second pass changes nothing"),
    );
  });

  it.effect("39 batches of accounts and time for 20: two runs reach every account", () => {
    const story = billingOn("plan-pass-39-batches");
    const BATCHES = 39;
    const accountOf = (batch: number, index: number) =>
      `user_many_${String(batch).padStart(2, "0")}_${String(index).padStart(3, "0")}`;
    // The first account of each batch has ended, and its computer still has a tunnel.
    const ended = Array.from({ length: BATCHES }, (_, batch) => ({
      userId: accountOf(batch, 0),
      environmentId: `env-many-${batch}`,
    }));
    const released = (state: Story.StoryState) =>
      Effect.promise(() =>
        state.ctx.db.select().from(allocation).where(isNotNull(allocation.tunnelReleasedAt)),
      );

    return story(
      Story.do("3,900 accounts have a computer; in each batch of 100 one plan has ended", (state) =>
        Effect.promise(async () => {
          for (let batch = 0; batch < BATCHES; batch += 1) {
            await state.ctx.db.insert(link).values(
              Array.from({ length: 100 }, (_, index) => ({
                userId: accountOf(batch, index),
                environmentId: index === 0 ? `env-many-${batch}` : `env-many-${batch}-${index}`,
                environmentPublicKey: "many",
                endpointHttpBaseUrl: `https://many-${batch}-${index}.example.test/`,
                endpointWsBaseUrl: `wss://many-${batch}-${index}.example.test/ws`,
                endpointProviderKind: index === 0 ? "cloudflare_tunnel" : "manual",
                managedTunnelsEnabled: index === 0,
                createdAt: START,
                updatedAt: START,
              })),
            );
          }
          await state.ctx.db.insert(allocation).values(
            ended.map((computer, batch) => ({
              ...computer,
              hostname: `many-${batch}-0.example.test`,
              tunnelId: `tun-many-${batch}`,
              tunnelName: `tunnel-many-${batch}`,
              readyAt: START,
              createdAt: START,
              updatedAt: START,
            })),
          );
          for (const computer of ended) {
            service(state).setAccount(computer.userId, endedAt(START));
          }
        }),
      ),
      // A batch costs two answers: its plans, and one account's own question. 150 seconds
      // are time for 20 batches.
      Story.do("each answer of the billing service takes 3.7 seconds", (state) =>
        service(state).setAnswerTime("3700 millis"),
      ),
      planPass("a run, until its time is over"),
      Story.expect("the first 20 batches are done, and the pass keeps its place", (state) =>
        Effect.gen(function* () {
          expect(yield* released(state)).toHaveLength(20);
          expect(yield* cursorRows(state)).toEqual([accountOf(19, 99)]);
        }),
      ),
      planPass("the next run"),
      Story.expect("goes on with batch 21 and reaches the last account", (state) =>
        Effect.map(released(state), (rows) => expect(rows).toHaveLength(BATCHES)),
      ),
    );
  });

  it.effect("a run that ends at one account begins with that account the next time", () => {
    const story = billingOn("plan-pass-begins-at-account");
    const BATCHES = 39;
    const accountOf = (batch: number, index: number) =>
      `user_last_${String(batch).padStart(2, "0")}_${String(index).padStart(3, "0")}`;
    // Only the last account of the round has ended. Its computer still has a tunnel.
    const last = { userId: accountOf(BATCHES - 1, 99), environmentId: "env-last" };
    const batches = (state: Story.StoryState) =>
      service(state)
        .requestsTo("/v1/entitlements/batch")
        .map((request) => (request.body as { readonly userIds: ReadonlyArray<string> }).userIds);
    const questions = (state: Story.StoryState) =>
      service(state)
        .requestsTo("/v1/entitlement")
        .filter((request) => (request.body as { readonly userId: string }).userId === last.userId);
    const released = (state: Story.StoryState) =>
      Effect.map(
        Effect.promise(() =>
          state.ctx.db.select().from(allocation).where(eq(allocation.userId, last.userId)),
        ),
        (rows) => rows.map((row) => row.tunnelReleasedAt !== null),
      );
    const asked = { batches: 0, questions: 0 };
    const remember = Story.do("count what was asked so far", (state) => {
      asked.batches = batches(state).length;
      asked.questions = questions(state).length;
    });
    /** A run that stops at the last account: it asks for that account alone, and once. */
    const runThatAsksOnlyForTheLastAccount = (label: string): ReadonlyArray<Story.StoryStep> => [
      Story.advance("5 minutes"),
      remember,
      planPass(label),
      Story.expect("it asked for the last account only, and the tunnel is still there", (state) =>
        Effect.gen(function* () {
          expect(batches(state).slice(asked.batches)).toEqual([[last.userId]]);
          expect(questions(state)).toHaveLength(asked.questions + 1);
          expect(yield* released(state)).toEqual([false]);
          expect(yield* cursorRows(state)).toEqual([accountOf(BATCHES - 1, 98)]);
        }),
      ),
    ];

    return story(
      Story.do("3,900 accounts have a computer; the plan of the last one has ended", (state) =>
        Effect.promise(async () => {
          for (let batch = 0; batch < BATCHES; batch += 1) {
            await state.ctx.db.insert(link).values(
              Array.from({ length: 100 }, (_, index) => {
                const isLast = batch === BATCHES - 1 && index === 99;
                return {
                  userId: accountOf(batch, index),
                  environmentId: isLast ? last.environmentId : `env-last-${batch}-${index}`,
                  environmentPublicKey: "last",
                  endpointHttpBaseUrl: `https://last-${batch}-${index}.example.test/`,
                  endpointWsBaseUrl: `wss://last-${batch}-${index}.example.test/ws`,
                  endpointProviderKind: isLast ? "cloudflare_tunnel" : "manual",
                  managedTunnelsEnabled: isLast,
                  createdAt: START,
                  updatedAt: START,
                };
              }),
            );
          }
          await state.ctx.db.insert(allocation).values({
            ...last,
            hostname: "last.example.test",
            tunnelId: "tun-last",
            tunnelName: "tunnel-last",
            readyAt: START,
            createdAt: START,
            updatedAt: START,
          });
          service(state).setAccount(last.userId, endedAt(START));
        }),
      ),

      // 39 batch answers take 148 seconds of the 150 the accounts have.
      Story.do("each answer of the billing service takes 3.8 seconds", (state) =>
        service(state).setAnswerTime("3800 millis"),
      ),
      planPass("a run whose time is over while it asks about the last account"),
      Story.expect("the pass stays before that account", (state) =>
        Effect.gen(function* () {
          expect(batches(state)).toHaveLength(BATCHES);
          expect(yield* released(state)).toEqual([false]);
          expect(yield* cursorRows(state)).toEqual([accountOf(BATCHES - 1, 98)]);
        }),
      ),

      // Batches are answered at once now. The question about one account gets no answer
      // within the 5 seconds a request has.
      Story.do("a question about one account takes 6 seconds", (state) => {
        service(state).setAnswerTime(null);
        service(state).setAnswerTime("6 seconds", "/v1/entitlement");
      }),
      runThatAsksOnlyForTheLastAccount("a second run"),
      runThatAsksOnlyForTheLastAccount("a third run"),

      Story.do("questions are answered in time again", (state) =>
        service(state).setAnswerTime(null, "/v1/entitlement"),
      ),
      Story.advance("5 minutes"),
      remember,
      planPass("a fourth run"),
      Story.expect("begins with the last account again, and then goes on with the round", (state) =>
        Effect.gen(function* () {
          expect(yield* released(state)).toEqual([true]);
          const asks = batches(state).slice(asked.batches);
          expect(asks[0]).toEqual([last.userId]);
          expect(asks[1]?.[0]).toBe(accountOf(0, 0));
          expect(asks).toHaveLength(1 + BATCHES);
          expect(yield* cursorRows(state)).toEqual([]);
        }),
      ),
    );
  });

  it.effect("501 computers wait for a notice: two runs tell each one", () => {
    const story = billingOn("plan-pass-notices-rotate");
    const user = Story.User.ref("user_pass_crowd");
    const computers = Array.from({ length: 501 }, (_, index) => ({
      userId: user.userId,
      environmentId: `env-crowd-${String(index).padStart(3, "0")}`,
    }));
    const told = (state: Story.StoryState) =>
      Effect.promise(() => state.ctx.db.select().from(notice).where(isNotNull(notice.toldAt)));

    return story(
      setAccount(user, { status: "paid", plan: "pro", limit: 1_000, validUntil: A_YEAR_LATER }),
      Story.do("501 computers of the account are on, have a tunnel and wait", (state) =>
        Effect.promise(async () => {
          await state.ctx.db.insert(link).values(
            computers.map((computer) => ({
              ...computer,
              environmentPublicKey: "crowd",
              endpointHttpBaseUrl: `https://${computer.environmentId}.example.test/`,
              endpointWsBaseUrl: `wss://${computer.environmentId}.example.test/ws`,
              endpointProviderKind: "cloudflare_tunnel",
              managedTunnelsEnabled: true,
              createdAt: START,
              updatedAt: START,
            })),
          );
          await state.ctx.db.insert(allocation).values(
            computers.map((computer) => ({
              ...computer,
              hostname: `${computer.environmentId}.example.test`,
              tunnelId: `tun-${computer.environmentId}`,
              tunnelName: `tunnel-${computer.environmentId}`,
              readyAt: START,
              createdAt: START,
              updatedAt: START,
            })),
          );
          await state.ctx.db
            .insert(notice)
            .values(computers.map((computer) => ({ ...computer, since: START })));
        }),
      ),
      Story.advance("5 minutes"),
      planPass(),
      Story.expect("the first run tells 500", (state) =>
        Effect.map(told(state), (rows) => expect(rows).toHaveLength(500)),
      ),
      Story.advance("5 minutes"),
      planPass(),
      Story.expect("the second run begins with the one that was never told", (state) =>
        Effect.gen(function* () {
          const rows = yield* told(state);
          expect(rows).toHaveLength(501);
          // 499 of the first 500 were told a second time; the wait of each is still known.
          expect(rows.filter((row) => row.toldAt === "2026-12-21T12:05:00.000Z")).toHaveLength(1);
          expect(new Set(rows.map((row) => row.since))).toEqual(new Set([START]));
        }),
      ),
    );
  });
});

describe("Plan pass: a trial the queue reports", () => {
  it.effect("the computer that linked before the report is told, and reads the trial's end", () => {
    const story = billingOn("plan-pass-trial-by-queue");
    const user = Story.User.ref("user_pass_trial_queue");
    const hostA = Story.Host.ref("env-pass-trial-queue-a");

    return story(
      Story.User.link(user, hostA),
      hostGetPlan(hostA),
      Story.ok({ billing: "on", remoteControl: "on", status: "none", nextCheckAt: null }),
      drainQueue,
      Story.expect("the report left a notice for A", (state) =>
        Effect.gen(function* () {
          expect(service(state).trialStarts.get(user.userId)).toBe(START);
          expect((yield* noticeRows(state)).map((row) => row.environmentId)).toEqual([hostA.id]);
        }),
      ),
      planPass(),
      Story.expect("the pass tells A", (state) => expect(timesTold(state, hostA)).toBe(1)),
      hostGetPlan(hostA),
      Story.ok({ status: "trial", nextCheckAt: "2026-12-28T12:00:00.000Z" }),
      changesNothing("A has read: no notice is left, and A is not told again"),
    );
  });
});

describe("Plan pass: billing off", () => {
  it.effect("the pass asks nobody, touches no tunnel and writes no row", () => {
    const story = billingOff("plan-pass-billing-off", null);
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
