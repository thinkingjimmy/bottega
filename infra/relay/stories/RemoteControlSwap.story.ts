/**
 * [INPUT]: The real relay runtime, fake Cloudflare, and in-memory Postgres.
 * [OUTPUT]: Proves "switch to this computer" on a full account: the old computer stays usable until the new one confirms, the two count as one meanwhile, a swap that is cancelled, expires, or loses a computer withdraws only what it made, and a link, a turn-off or a second request that arrives in the middle of a swap never leaves two computers on.
 * [POS]: Story coverage for Bottega Connect remote control swaps (infra/relay/src/bottega/remoteControlSwaps.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import * as RemoteControlSwaps from "../src/bottega/remoteControlSwaps.ts";
import * as RemoteControlCleanupQueue from "../src/bottega/remoteControlCleanupQueue.ts";
import * as RelaySchema from "../src/bottega/schema.ts";
import * as RelayDb from "../src/db.ts";
import * as EnvironmentCredentials from "../src/environments/EnvironmentCredentials.ts";
import * as ManagedEndpointProvider from "../src/environments/ManagedEndpointProvider.ts";
import * as Crypto from "../testkit/story/Crypto.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-08-25T12:00:00.000Z";
const encodeJson = (value: unknown) => JSON.stringify(value);

interface Swap {
  readonly requestId: string;
  readonly expiresAt: string;
}
type SwapRef = { current: Swap | null };

const idOf = (swap: SwapRef) => () => {
  const requestId = swap.current?.requestId;
  if (requestId === undefined) throw new Error("no prepared swap was remembered");
  return requestId;
};

const bearer = (state: Story.StoryState, user: Story.UserRef) => ({
  authorization: `Bearer ${state.ensureUser(user).sessionToken}`,
});

const swapPath = (host: Story.HostRef) =>
  `/v1/client/environment-links/${host.id}/remote-control-swap`;

const setLimit = (user: Story.UserRef, maxTunnels: number): Story.StoryStep =>
  Story.do(`limit ${maxTunnels} for ${user.userId}`, ({ ctx }) =>
    Effect.gen(function* () {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      yield* Effect.promise(() =>
        ctx.db
          .insert(RelaySchema.relayManagedTunnelLimits)
          .values({ userId: user.userId, maxTunnels, createdAt: nowIso, updatedAt: nowIso })
          .onConflictDoUpdate({
            target: RelaySchema.relayManagedTunnelLimits.userId,
            set: { maxTunnels, updatedAt: nowIso },
          }),
      );
    }),
  );

/** A computer with remote control on, whose host answers the relay. */
const turnOn = (user: Story.UserRef, host: Story.HostRef): ReadonlyArray<Story.StoryStep> => [
  ...Story.User.link(user, host),
  Story.Host.registerRecovery(host),
  Story.ok(),
  Story.Host.respondWith(host, {}),
];

/** A computer that joined the account with remote control off. */
const join = (user: Story.UserRef, host: Story.HostRef) =>
  Story.User.link(user, host, { managedTunnelsEnabled: false, registerResponder: false });

const prepare = (
  user: Story.UserRef,
  host: Story.HostRef,
  replaced: Story.HostRef,
): Story.StoryStep =>
  Story.do(`${user.userId} prepares to switch from ${replaced.id} to ${host.id}`, (state) =>
    Effect.asVoid(
      state.http("POST", swapPath(host), {
        headers: { ...bearer(state, user), "content-type": "application/json" },
        body: encodeJson({ replacedEnvironmentId: replaced.id }),
      }),
    ),
  );

const remember = (label: string, into: SwapRef): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    into.current = res.body as Swap;
  });

const cancel = (user: Story.UserRef, host: Story.HostRef, requestId: () => string) =>
  Story.do(`${user.userId} cancels the switch to ${host.id}`, (state) =>
    Effect.asVoid(
      state.http("DELETE", `${swapPath(host)}/${requestId()}`, { headers: bearer(state, user) }),
    ),
  );

const expectOk = (label: string, ok: boolean): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    expect((res.body as { readonly ok: boolean }).ok).toBe(ok);
  });

const expectRefused = (label: string, code: string): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(409);
    expect((res.body as { readonly code: string }).code).toBe(code);
  });

/** One link request: a challenge, the host's proof for it, and the link itself. */
const linkNow = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  host: Story.HostRef,
  swapId?: string,
  managedTunnelsEnabled = true,
) {
  const capabilities = {
    notificationsEnabled: true,
    liveActivitiesEnabled: true,
    managedTunnelsEnabled,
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
    managedTunnelsEnabled,
  });
  const linked = yield* state.http("POST", "/v1/client/environment-links", {
    headers,
    body: encodeJson({
      ...capabilities,
      proof,
      ...(swapId === undefined ? {} : { remoteControlSwapId: swapId }),
    }),
  });
  if (linked.status === 200) yield* state.recordLinkResponse(user, host, linked);
  return linked;
});

/** The link of the new computer, which names the swap. */
const linkWithSwap = (user: Story.UserRef, host: Story.HostRef, swap: SwapRef): Story.StoryStep =>
  Story.do(`${user.userId} links ${host.id} with its swap`, (state) =>
    Effect.asVoid(linkNow(state, user, host, idOf(swap)())),
  );

/**
 * Holds the next Cloudflare call of this kind until `release`. The request that makes it has
 * passed every check that runs before provisioning; its commit comes after the release.
 */
const holdNextTunnelOp = Effect.fn(function* (state: Story.StoryState, op: string) {
  const reached = yield* Deferred.make<void>();
  const released = yield* Deferred.make<void>();
  let held = false;
  state.ctx.cloudflare.onTunnelOp = (called) => {
    if (called !== op || held) return undefined;
    held = true;
    return Deferred.succeed(reached, undefined).pipe(Effect.andThen(Deferred.await(released)));
  };
  return {
    reached: Deferred.await(reached),
    release: Deferred.succeed(released, undefined),
  };
});

/** The new computer is linked with its tunnel, and its host registered the tunnel with the relay. */
const linkNewComputer = (
  user: Story.UserRef,
  host: Story.HostRef,
  swap: SwapRef,
): ReadonlyArray<Story.StoryStep> => [
  linkWithSwap(user, host, swap),
  Story.response(`${host.id} links with a tunnel`, (res) => {
    expect(res.status).toBe(200);
    expect((res.body as any).endpoint.providerKind).toBe("cloudflare_tunnel");
    expect((res.body as any).endpointRuntime).not.toBeNull();
  }),
  Story.Host.registerRecovery(host),
  Story.ok(),
];

/** The confirmation the new computer sends itself, with its environment credential. */
const confirmNow = (
  state: Story.StoryState,
  host: Story.HostRef,
  requestId: string,
  options?: { readonly cloudUser?: Story.UserRef; readonly credentialOf?: Story.HostRef },
) => {
  const linked = state.getLinkedHost(host);
  const credential = state.getLinkedHost(options?.credentialOf ?? host).environmentCredential;
  return state.http("POST", `/v1/environments/${host.id}/remote-control-swap`, {
    headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
    body: encodeJson({ cloudUserId: (options?.cloudUser ?? linked.owner).userId, requestId }),
  });
};

const confirm = (
  host: Story.HostRef,
  requestId: () => string,
  options?: { readonly cloudUser?: Story.UserRef; readonly credentialOf?: Story.HostRef },
): Story.StoryStep =>
  Story.do(`${host.id} confirms its swap`, (state) =>
    Effect.asVoid(confirmNow(state, host, requestId(), options)),
  );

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

const expectConnectable = (
  user: Story.UserRef,
  host: Story.HostRef,
  dpop: Story.DpopRef,
): ReadonlyArray<Story.StoryStep> => [
  Story.User.connect(user, host, { dpop }),
  Story.response(`a device connects to ${host.id}`, (res) => expect(res.status).toBe(200)),
];

const expectNotConnectable = (
  user: Story.UserRef,
  host: Story.HostRef,
  dpop: Story.DpopRef,
  reason: string,
): ReadonlyArray<Story.StoryStep> => [
  Story.User.connect(user, host, { dpop }),
  Story.response(`no device connects to ${host.id}`, (res) => {
    expect(res.status).toBe(403);
    expect((res.body as any).reason).toBe(reason);
  }),
];

const expectLimitRefusal = (label: string): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect((res.body as any).code).toBe("environment_link_limit_exceeded");
  });

/** The ordinary turn-on, as the switch on the computer sends it. */
const ordinaryTurnOn = (
  user: Story.UserRef,
  host: Story.HostRef,
): ReadonlyArray<Story.StoryStep> => [
  Story.User.startLink(user),
  Story.ok(),
  Story.User.completeLink(user, host),
];

type Rows = {
  readonly link: any;
  readonly allocation: any;
  readonly tunnelLive: boolean;
};

/** A computer's link row, its allocation row, and whether Cloudflare still holds its tunnel. */
const inspect = (
  label: string,
  user: Story.UserRef,
  host: Story.HostRef,
  check: (rows: Rows) => void,
): Story.StoryStep =>
  Story.do(label, (state) =>
    Effect.gen(function* () {
      const links = yield* Effect.promise(() =>
        state.ctx.db
          .select()
          .from(RelaySchema.relayEnvironmentLinks)
          .where(
            and(
              eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
              eq(RelaySchema.relayEnvironmentLinks.environmentId, host.id),
            ),
          ),
      );
      const allocations = yield* Effect.promise(() =>
        state.ctx.db
          .select()
          .from(RelaySchema.relayManagedEndpointAllocations)
          .where(
            and(
              eq(RelaySchema.relayManagedEndpointAllocations.userId, user.userId),
              eq(RelaySchema.relayManagedEndpointAllocations.environmentId, host.id),
            ),
          ),
      );
      const tunnelId = state.getLinkedHost(host).tunnelId;
      const tunnel = tunnelId === null ? undefined : state.ctx.cloudflare.tunnels.get(tunnelId);
      check({
        link: links[0] ?? null,
        allocation: allocations[0] ?? null,
        tunnelLive: tunnel !== undefined && tunnel.deletedAt === null,
      });
    }),
  );

const expectOn = (label: string, user: Story.UserRef, host: Story.HostRef) =>
  inspect(label, user, host, (rows) => {
    expect(rows.link.revokedAt).toBeNull();
    expect(rows.link.managedTunnelsEnabled).toBe(true);
    expect(rows.link.endpointProviderKind).toBe("cloudflare_tunnel");
    expect(rows.allocation).not.toBeNull();
    expect(rows.tunnelLive).toBe(true);
  });

/** A member of the account without a tunnel: the link stays, the allocation and the tunnel are gone. */
const expectMemberWithoutTunnel = (label: string, user: Story.UserRef, host: Story.HostRef) =>
  inspect(label, user, host, (rows) => {
    expect(rows.link.revokedAt).toBeNull();
    expect(rows.link.managedTunnelsEnabled).toBe(false);
    expect(rows.link.endpointProviderKind).toBe("manual");
    expect(rows.allocation).toBeNull();
    expect(rows.tunnelLive).toBe(false);
  });

const expectSwapRows = (label: string, user: Story.UserRef, count: number): Story.StoryStep =>
  Story.expect(label, ({ ctx }) =>
    Effect.promise(() =>
      ctx.db
        .select()
        .from(RelaySchema.relayBottegaRemoteControlSwaps)
        .where(eq(RelaySchema.relayBottegaRemoteControlSwaps.userId, user.userId)),
    ).pipe(Effect.map((rows) => expect(rows).toHaveLength(count))),
  );

const cleanupJobsFor = (state: Story.StoryState, host: Story.HostRef) =>
  state.ctx.queues.tunnelReleaseJobs.filter(
    (job: any) => job.kind === "remote_control_off" && job.environmentId === host.id,
  );

const drainQueue: Story.StoryStep = Story.do("drain the tunnel release queue", (state) =>
  state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie),
);

interface StateCheckSeen {
  readonly linkAlreadyOff: boolean;
  readonly tunnelStillThere: boolean;
}

const proofScope = (bodyText: string): unknown => {
  try {
    const proof = (JSON.parse(bodyText) as { readonly proof?: string }).proof ?? "";
    const payload = (proof.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(Buffer.from(payload, "base64").toString("utf8")) as any).scope;
  } catch {
    return undefined;
  }
};

/** Records each check-state notice that reaches the host, with the relay's state at that moment. */
const watchStateChecks = (
  user: Story.UserRef,
  host: Story.HostRef,
  seen: Array<StateCheckSeen>,
): Story.StoryStep =>
  Story.do(`watch the state checks that reach ${host.id}`, (state) =>
    Effect.sync(() => {
      const linked = state.getLinkedHost(host);
      const original = state.ctx.http.hostResponders.get(linked.hostname);
      if (original === undefined) throw new Error(`${host.id} has no responder`);
      state.ctx.http.hostResponders.set(linked.hostname, (recorded, raw) =>
        Effect.gen(function* () {
          const scope = proofScope(recorded.bodyText || "{}");
          if (Array.isArray(scope) && scope[0] === "environment:check-state") {
            const rows = yield* Effect.promise(() =>
              state.ctx.db
                .select()
                .from(RelaySchema.relayEnvironmentLinks)
                .where(
                  and(
                    eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
                    eq(RelaySchema.relayEnvironmentLinks.environmentId, host.id),
                  ),
                ),
            );
            const tunnel =
              linked.tunnelId === null
                ? undefined
                : state.ctx.cloudflare.tunnels.get(linked.tunnelId);
            seen.push({
              linkAlreadyOff: rows[0]?.endpointProviderKind !== "cloudflare_tunnel",
              tunnelStillThere: tunnel !== undefined && tunnel.deletedAt === null,
            });
          }
          return yield* original(recorded, raw);
        }),
      );
    }),
  );

describe("Switch remote control to this computer", () => {
  it.effect(
    "the old computer stays on and connectable until the new one confirms; then they change places",
    () => {
      const story = Story.make({ name: "swap-confirm", startTime: START });
      const user = Story.User.ref("user_swap");
      const hostA = Story.Host.ref("env-swap-a");
      const hostB = Story.Host.ref("env-swap-b");
      const dpop = Story.Dpop.ref("swap-client");
      const swap: SwapRef = { current: null };
      const seenByA: Array<StateCheckSeen> = [];

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        watchStateChecks(user, hostA, seenByA),
        join(user, hostB),

        // The account is full: the switch on B is refused, as it always was.
        ordinaryTurnOn(user, hostB),
        expectLimitRefusal("B's ordinary turn-on is refused"),

        // Prepare: the relay records the swap and nothing else changes.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        Story.expect("the swap is pending for 15 minutes", () =>
          Effect.sync(() => expect(swap.current?.expiresAt).toBe("2026-08-25T12:15:00.000Z")),
        ),
        prepare(user, hostB, hostA),
        Story.response("B asks again and gets the same swap", (res) =>
          expect(res.body).toEqual(swap.current),
        ),
        expectSwapRows("one swap is recorded", user, 1),

        // B links with the swap although the account is full, and gets its tunnel.
        linkNewComputer(user, hostB, swap),
        Story.Host.respondWith(hostB, {}),

        // Before the confirmation: A is on and connectable, B reads as off and is not.
        expectComputers("the account still lists only A as on", user, {
          [hostA.id]: "cloudflare_tunnel",
          [hostB.id]: "manual",
        }),
        expectConnectable(user, hostA, dpop),
        expectNotConnectable(user, hostB, dpop, "managed_endpoint_allocation_not_ready"),
        expectOn("A is untouched before the confirmation", user, hostA),
        Story.expect("nothing was queued or sent to A", (state) =>
          Effect.sync(() => {
            expect(cleanupJobsFor(state, hostA)).toHaveLength(0);
            expect(seenByA).toHaveLength(0);
          }),
        ),

        // Confirm: both are committed together.
        confirm(hostB, idOf(swap)),
        expectOk("B confirms", true),
        expectComputers("B is on and A is off", user, {
          [hostA.id]: "manual",
          [hostB.id]: "cloudflare_tunnel",
        }),
        expectConnectable(user, hostB, dpop),
        expectNotConnectable(user, hostA, dpop, "endpoint_provider_not_managed"),

        // A went off on the path of a normal turn-off: told first, through the tunnel that is
        // still there, and its teardown waits on the queue.
        Story.expect("A was told after its link went off and before its tunnel went", (state) =>
          Effect.sync(() => {
            expect(seenByA).toEqual([{ linkAlreadyOff: true, tunnelStillThere: true }]);
            expect(cleanupJobsFor(state, hostA)).toHaveLength(1);
            expect(cleanupJobsFor(state, hostB)).toHaveLength(0);
          }),
        ),
        inspect("A's tunnel waits for the queue", user, hostA, (rows) => {
          expect(rows.link.revokedAt).toBeNull();
          expect(rows.allocation).not.toBeNull();
          expect(rows.tunnelLive).toBe(true);
        }),
        drainQueue,
        expectMemberWithoutTunnel("A is a member without a tunnel", user, hostA),
        expectOn("B keeps its tunnel", user, hostB),

        // The answer was lost: B confirms again with the same id and gets the same success.
        confirm(hostB, idOf(swap)),
        expectOk("B confirms a second time", true),
        Story.expect("the repeated confirmation queued nothing and told nobody", (state) =>
          Effect.sync(() => {
            expect(cleanupJobsFor(state, hostA)).toHaveLength(0);
            expect(cleanupJobsFor(state, hostB)).toHaveLength(0);
            expect(seenByA).toHaveLength(1);
          }),
        ),
        expectOn("B is still on", user, hostB),

        // While the relay keeps the confirmed swap, the answer stays the same whatever happens
        // to either computer: someone turns B off, and B's repeated confirmation changes nothing.
        Story.User.turnOffRemoteControl(user, hostB),
        expectOk("the account turns B off", true),
        drainQueue,
        confirm(hostB, idOf(swap)),
        expectOk("B's late repeat still reads the stored success", true),
        expectMemberWithoutTunnel("B stays off", user, hostB),
        expectMemberWithoutTunnel("A stays off", user, hostA),
        Story.expect("the stored answer queued nothing and told nobody", (state) =>
          Effect.sync(() => {
            expect(cleanupJobsFor(state, hostA)).toHaveLength(0);
            expect(cleanupJobsFor(state, hostB)).toHaveLength(0);
            expect(seenByA).toHaveLength(1);
          }),
        ),
        turnOn(user, hostB),

        // Later the relay forgets the confirmed swap. A confirmation that arrives then is
        // refused, and it changes nothing: B asks for its state and reads that it is on.
        Story.advance("16 minutes"),
        Story.cron(),
        expectSwapRows("the confirmed swap is forgotten", user, 0),
        confirm(hostB, idOf(swap)),
        expectRefused("a confirmation after that is refused", "remote_control_swap_invalid"),
        expectOn("and B stays on", user, hostB),
        Story.Host.registerRecovery(hostB),
        Story.response("B reads that its remote control is on", (res) =>
          expect(res.status).toBe(200),
        ),
      );
    },
  );

  it.effect("while a swap is pending its two computers hold one place", () => {
    const story = Story.make({ name: "swap-one-place", startTime: START });
    const user = Story.User.ref("user_swap_place");
    const hostA = Story.Host.ref("env-swap-place-a");
    const hostA2 = Story.Host.ref("env-swap-place-a2");
    const hostB = Story.Host.ref("env-swap-place-b");
    const hostC = Story.Host.ref("env-swap-place-c");
    const swap: SwapRef = { current: null };
    const swapOfC: SwapRef = { current: null };

    return story(
      Story.User.exists(user),
      setLimit(user, 2),
      turnOn(user, hostA),
      turnOn(user, hostA2),
      join(user, hostB),
      join(user, hostC),

      prepare(user, hostB, hostA),
      remember("B prepares to replace A", swap),
      linkNewComputer(user, hostB, swap),

      // Three tunnels exist on an account of two, and C still cannot turn on.
      ordinaryTurnOn(user, hostC),
      expectLimitRefusal("C's ordinary turn-on is refused"),
      // An account has one pending swap. Every other pair is refused, also one that shares no
      // computer with it, and B cannot ask for another computer's place meanwhile.
      prepare(user, hostC, hostA),
      expectRefused("C cannot replace A too", "remote_control_swap_pending"),
      prepare(user, hostC, hostB),
      expectRefused("C cannot replace B", "remote_control_swap_pending"),
      prepare(user, hostC, hostA2),
      expectRefused("C cannot replace A2 either", "remote_control_swap_pending"),
      prepare(user, hostB, hostA2),
      expectRefused("B cannot change the computer it replaces", "remote_control_swap_pending"),
      prepare(user, hostB, hostA),
      Story.response("the same two computers get the same swap", (res) =>
        expect(res.body).toEqual(swap.current),
      ),
      expectSwapRows("B's swap is the only one", user, 1),
      expectOn("B kept the tunnel of its link", user, hostB),
      expectComputers("the old computers are still the ones that are on", user, {
        [hostA.id]: "cloudflare_tunnel",
        [hostA2.id]: "cloudflare_tunnel",
        [hostB.id]: "manual",
        [hostC.id]: "manual",
      }),

      // With B's swap confirmed, the account's next swap may start.
      confirm(hostB, idOf(swap)),
      expectOk("B confirms", true),
      prepare(user, hostC, hostA2),
      remember("C prepares to replace A2", swapOfC),
      linkNewComputer(user, hostC, swapOfC),
      confirm(hostC, idOf(swapOfC)),
      expectOk("C confirms", true),
      drainQueue,
      expectComputers("the account has two computers on again", user, {
        [hostA.id]: "manual",
        [hostA2.id]: "manual",
        [hostB.id]: "cloudflare_tunnel",
        [hostC.id]: "cloudflare_tunnel",
      }),
      // A is off now, so it cannot be replaced, and the account is full with B and C.
      prepare(user, hostA2, hostA),
      expectRefused(
        "a computer that is off cannot be replaced",
        "remote_control_swap_replaced_not_on",
      ),
      ordinaryTurnOn(user, hostA),
      expectLimitRefusal("A's ordinary turn-on is refused"),
    );
  });

  it.effect("a cancelled swap withdraws only the new computer's tunnel", () => {
    const story = Story.make({ name: "swap-cancel", startTime: START });
    const user = Story.User.ref("user_swap_cancel");
    const hostA = Story.Host.ref("env-swap-cancel-a");
    const hostB = Story.Host.ref("env-swap-cancel-b");
    const dpop = Story.Dpop.ref("swap-cancel-client");
    const first: SwapRef = { current: null };
    const second: SwapRef = { current: null };
    const third: SwapRef = { current: null };
    const seenByA: Array<StateCheckSeen> = [];

    return story(
      Story.User.exists(user),
      setLimit(user, 1),
      turnOn(user, hostA),
      watchStateChecks(user, hostA, seenByA),
      join(user, hostB),

      prepare(user, hostB, hostA),
      remember("B prepares to replace A", first),
      linkNewComputer(user, hostB, first),
      expectOn("B has its tunnel", user, hostB),

      cancel(user, hostB, idOf(first)),
      expectOk("B's client cancels", true),
      inspect("B's link is off at once, its tunnel waits for the queue", user, hostB, (rows) => {
        expect(rows.link.managedTunnelsEnabled).toBe(false);
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.tunnelLive).toBe(true);
      }),
      Story.expect("only B's teardown is queued", (state) =>
        Effect.sync(() => {
          expect(cleanupJobsFor(state, hostB)).toHaveLength(1);
          expect(cleanupJobsFor(state, hostA)).toHaveLength(0);
        }),
      ),
      drainQueue,
      expectMemberWithoutTunnel("B is a member without a tunnel again", user, hostB),
      expectSwapRows("the swap is gone", user, 0),
      expectOn("A is untouched", user, hostA),
      expectConnectable(user, hostA, dpop),
      Story.expect("A was never told anything", () =>
        Effect.sync(() => expect(seenByA).toHaveLength(0)),
      ),

      // What is left of the cancelled swap: nothing that a late request can use.
      cancel(user, hostB, idOf(first)),
      expectOk("a second cancel finds nothing", false),
      linkWithSwap(user, hostB, first),
      expectRefused(
        "a link that names the cancelled swap is refused",
        "remote_control_swap_invalid",
      ),
      confirm(hostB, idOf(first)),
      expectRefused(
        "a confirmation of the cancelled swap is refused",
        "remote_control_swap_invalid",
      ),
      expectMemberWithoutTunnel("B provisioned nothing for them", user, hostB),

      // A late cancel with an old id cannot end the swap B prepared after it.
      prepare(user, hostB, hostA),
      remember("B prepares again", second),
      Story.expect("the new swap has its own id", () =>
        Effect.sync(() => expect(second.current?.requestId).not.toBe(first.current?.requestId)),
      ),
      cancel(user, hostB, idOf(first)),
      expectOk("the old id cancels nothing", false),
      // A late link with the old id is refused before it changes anything.
      linkWithSwap(user, hostB, first),
      expectRefused("a link that names the old swap is refused", "remote_control_swap_invalid"),
      expectSwapRows("B's new swap still holds", user, 1),
      expectMemberWithoutTunnel("the refused link provisioned nothing", user, hostB),
      linkNewComputer(user, hostB, second),

      // The switch on B, turned on by hand while its swap is pending, names no swap: it needs
      // a place of its own, and the account has none. The swap is untouched.
      ordinaryTurnOn(user, hostB),
      expectLimitRefusal("B's ordinary turn-on is refused"),
      expectSwapRows("the swap is still pending", user, 1),
      expectOn("B keeps the tunnel of its swap", user, hostB),
      expectNotConnectable(user, hostB, dpop, "managed_endpoint_allocation_not_ready"),
      expectOn("A is still untouched", user, hostA),
      cancel(user, hostB, idOf(second)),
      expectOk("B's client cancels the second swap", true),
      drainQueue,
      expectMemberWithoutTunnel("B kept no tunnel", user, hostB),

      // A swap that was cancelled before its link was made leaves nothing to withdraw.
      prepare(user, hostB, hostA),
      remember("B prepares a third time", third),
      cancel(user, hostB, idOf(third)),
      expectOk("B cancels before linking", true),
      Story.expect("nothing is queued for a computer without a tunnel", (state) =>
        Effect.sync(() => expect(cleanupJobsFor(state, hostB)).toHaveLength(0)),
      ),
      expectOn("A is on at the end", user, hostA),
    );
  });

  it.effect("a swap that nobody confirms in 15 minutes is withdrawn by the cron", () => {
    const story = Story.make({ name: "swap-expiry", startTime: START });
    const user = Story.User.ref("user_swap_expiry");
    const hostA = Story.Host.ref("env-swap-expiry-a");
    const hostB = Story.Host.ref("env-swap-expiry-b");
    const dpop = Story.Dpop.ref("swap-expiry-client");
    const swap: SwapRef = { current: null };
    const late: SwapRef = { current: null };

    return story(
      Story.User.exists(user),
      setLimit(user, 1),
      turnOn(user, hostA),
      join(user, hostB),

      prepare(user, hostB, hostA),
      remember("B prepares to replace A", swap),
      linkNewComputer(user, hostB, swap),

      // One minute before the end the swap still holds.
      Story.advance("14 minutes"),
      Story.cron(),
      expectSwapRows("the swap is still pending", user, 1),
      expectOn("B still has its tunnel", user, hostB),

      // B never confirmed. The cron's queue drain removes its tunnel in the same run.
      Story.advance("1 minute"),
      Story.cron(),
      expectSwapRows("the cron ended the swap", user, 0),
      expectMemberWithoutTunnel("B is a member without a tunnel again", user, hostB),
      expectOn("A is untouched", user, hostA),
      expectConnectable(user, hostA, dpop),
      expectComputers("the account lists A as on and B as off", user, {
        [hostA.id]: "cloudflare_tunnel",
        [hostB.id]: "manual",
      }),

      // B's tunnel connects only now. Its confirmation is refused, and its host reads "off".
      confirm(hostB, idOf(swap)),
      expectRefused("the late confirmation is refused", "remote_control_swap_invalid"),
      Story.Host.registerRecovery(hostB),
      expectRefused("B reads that its remote control is off", "remote_control_off"),
      expectOn("A is still untouched", user, hostA),

      // A swap that ends before its link is made: the link is refused and provisions nothing.
      prepare(user, hostB, hostA),
      remember("B prepares again", late),
      Story.advance("15 minutes"),
      linkWithSwap(user, hostB, late),
      expectRefused("a link that names the expired swap is refused", "remote_control_swap_invalid"),
      expectMemberWithoutTunnel("B provisioned nothing", user, hostB),

      // A confirmation that meets its expired swap before the cron withdraws B itself.
      prepare(user, hostB, hostA),
      remember("B prepares a third time", swap),
      linkNewComputer(user, hostB, swap),
      Story.advance("15 minutes"),
      confirm(hostB, idOf(swap)),
      expectRefused(
        "the confirmation of an expired swap is refused",
        "remote_control_swap_invalid",
      ),
      drainQueue,
      expectMemberWithoutTunnel("and B is withdrawn at once", user, hostB),

      // A swap that expired with B's link still on is withdrawn before the next one is
      // recorded, so the link of the old swap cannot confirm the new one.
      prepare(user, hostB, hostA),
      remember("B prepares a fourth time", swap),
      linkNewComputer(user, hostB, swap),
      Story.advance("15 minutes"),
      prepare(user, hostB, hostA),
      remember("B prepares once more", late),
      Story.expect("the new swap has its own id", () =>
        Effect.sync(() => expect(late.current?.requestId).not.toBe(swap.current?.requestId)),
      ),
      expectSwapRows("the expired swap is gone", user, 1),
      inspect("B's link of the expired swap is off", user, hostB, (rows) => {
        expect(rows.link.managedTunnelsEnabled).toBe(false);
      }),
      confirm(hostB, idOf(late)),
      expectRefused(
        "a confirmation without a link for the new swap is refused",
        "remote_control_swap_invalid",
      ),
      drainQueue,
      expectMemberWithoutTunnel("B is a member without a tunnel", user, hostB),
      expectSwapRows("no swap is left", user, 0),
      expectOn("A is on at the end", user, hostA),
    );
  });

  it.effect(
    "a swap whose old computer was turned off or removed meanwhile is refused, and the new one is withdrawn",
    () => {
      const story = Story.make({ name: "swap-old-computer-gone", startTime: START });
      const user = Story.User.ref("user_swap_gone");
      const hostA = Story.Host.ref("env-swap-gone-a");
      const hostB = Story.Host.ref("env-swap-gone-b");
      const hostC = Story.Host.ref("env-swap-gone-c");
      const swap: SwapRef = { current: null };

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),
        join(user, hostC),

        // Someone turns A off from another device while B's tunnel is starting.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),
        Story.User.turnOffRemoteControl(user, hostA),
        expectOk("the account turns A off", true),
        drainQueue,
        // The place A gave back is free for anyone, and C takes it.
        turnOn(user, hostC),

        confirm(hostB, idOf(swap)),
        expectRefused("B's confirmation is refused", "remote_control_swap_invalid"),
        drainQueue,
        expectMemberWithoutTunnel("B is withdrawn", user, hostB),
        expectMemberWithoutTunnel("A stays off", user, hostA),
        expectOn("C keeps the place it took", user, hostC),
        expectSwapRows("the swap is gone", user, 0),

        // Someone signs C out of the account while B replaces it.
        prepare(user, hostB, hostC),
        remember("B prepares to replace C", swap),
        linkNewComputer(user, hostB, swap),
        Story.User.unlink(user, hostC),
        expectOk("the account removes C", true),

        confirm(hostB, idOf(swap)),
        expectRefused("B's confirmation is refused again", "remote_control_swap_invalid"),
        drainQueue,
        expectMemberWithoutTunnel("B is withdrawn again", user, hostB),
        expectSwapRows("the second swap is gone too", user, 0),

        // With the account empty, B turns on the ordinary way.
        turnOn(user, hostB),
        expectOn("B is on", user, hostB),
      );
    },
  );

  it.effect("prepare answers why it does not start a swap", () => {
    const story = Story.make({ name: "swap-prepare-refusals", startTime: START });
    const user = Story.User.ref("user_swap_refusals");
    const hostA = Story.Host.ref("env-swap-refusals-a");
    const hostB = Story.Host.ref("env-swap-refusals-b");
    const hostC = Story.Host.ref("env-swap-refusals-c");

    return story(
      Story.User.exists(user),
      turnOn(user, hostA),
      join(user, hostB),
      join(user, hostC),

      // The account has room (its limit is the default): B just turns on.
      prepare(user, hostB, hostA),
      expectRefused("the account is not full", "remote_control_swap_not_full"),
      expectSwapRows("nothing was recorded", user, 0),
      turnOn(user, hostB),

      // Full now. A computer that is off, or the computer itself, cannot be the one replaced,
      // and a computer that is on already has nothing to replace.
      setLimit(user, 2),
      prepare(user, hostC, hostC),
      expectRefused("C cannot replace itself", "remote_control_swap_replaced_not_on"),
      prepare(user, hostA, hostC),
      expectRefused("C is not on", "remote_control_swap_replaced_not_on"),
      prepare(user, hostB, hostA),
      expectRefused("B is on already", "remote_control_swap_not_full"),
      expectSwapRows("still nothing was recorded", user, 0),

      prepare(user, hostC, hostA),
      Story.response("C may replace A", (res) => expect(res.status).toBe(200)),
    );
  });

  it.effect("another account cannot prepare, cancel or confirm a swap", () => {
    const story = Story.make({ name: "swap-other-account", startTime: START });
    const user = Story.User.ref("user_swap_owner");
    const stranger = Story.User.ref("user_swap_stranger");
    const hostA = Story.Host.ref("env-swap-owner-a");
    const hostB = Story.Host.ref("env-swap-owner-b");
    const hostS = Story.Host.ref("env-swap-stranger-s");
    const swap: SwapRef = { current: null };

    return story(
      Story.User.exists(user),
      Story.User.exists(stranger),
      setLimit(user, 1),
      setLimit(stranger, 1),
      turnOn(user, hostA),
      join(user, hostB),
      turnOn(stranger, hostS),

      // The stranger names the owner's computers: neither is a computer of its account.
      prepare(stranger, hostB, hostA),
      expectRefused("a stranger cannot replace A", "remote_control_swap_replaced_not_on"),
      prepare(stranger, hostS, hostA),
      expectRefused("not with its own computer either", "remote_control_swap_replaced_not_on"),
      expectSwapRows("the stranger recorded nothing", stranger, 0),

      prepare(user, hostB, hostA),
      remember("B prepares to replace A", swap),
      linkNewComputer(user, hostB, swap),

      // The stranger learned the request id.
      cancel(stranger, hostB, idOf(swap)),
      expectOk("a stranger cancels nothing", false),
      confirm(hostB, idOf(swap), { cloudUser: stranger }),
      expectRefused(
        "B's credential for another account confirms nothing",
        "remote_control_swap_invalid",
      ),
      confirm(hostS, idOf(swap)),
      expectRefused("the stranger's computer confirms nothing", "remote_control_swap_invalid"),
      confirm(hostB, idOf(swap), { credentialOf: hostS }),
      Story.response("another computer's credential is not B's", (res) =>
        expect(res.status).toBe(401),
      ),
      expectSwapRows("the swap is still pending", user, 1),
      expectOn("A is untouched", user, hostA),
      expectOn("B keeps its tunnel", user, hostB),
      expectOn("the stranger's computer is untouched", stranger, hostS),

      confirm(hostB, idOf(swap)),
      expectOk("B itself confirms", true),
    );
  });

  it.effect(
    "a new computer that is turned off or gives up its tunnel before it confirms is withdrawn, and the old one stays on",
    () => {
      const story = Story.make({ name: "swap-new-computer-leaves", startTime: START });
      const user = Story.User.ref("user_swap_leaves");
      const hostA = Story.Host.ref("env-swap-leaves-a");
      const hostB = Story.Host.ref("env-swap-leaves-b");
      const dpop = Story.Dpop.ref("swap-leaves-client");
      const swap: SwapRef = { current: null };
      const seenByA: Array<StateCheckSeen> = [];

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        watchStateChecks(user, hostA, seenByA),
        join(user, hostB),

        // Someone turns B off from another device between B's link and its confirmation.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),
        Story.User.turnOffRemoteControl(user, hostB),
        expectOk("the account turns B off", true),
        confirm(hostB, idOf(swap)),
        expectRefused("B's confirmation is refused", "remote_control_swap_invalid"),
        expectSwapRows("the swap is gone", user, 0),
        drainQueue,
        expectMemberWithoutTunnel("B is a member without a tunnel", user, hostB),
        expectOn("A is untouched", user, hostA),
        expectConnectable(user, hostA, dpop),

        // B links again without a tunnel while its next swap is pending: it gives up remote
        // control itself, so the swap ends with that link and B was never connectable.
        prepare(user, hostB, hostA),
        remember("B prepares again", swap),
        linkNewComputer(user, hostB, swap),
        expectNotConnectable(user, hostB, dpop, "managed_endpoint_allocation_not_ready"),
        join(user, hostB),
        expectSwapRows("the swap ended with the link", user, 0),
        expectNotConnectable(user, hostB, dpop, "endpoint_provider_not_managed"),
        confirm(hostB, idOf(swap)),
        expectRefused("a confirmation after that is refused", "remote_control_swap_invalid"),
        drainQueue,
        expectMemberWithoutTunnel("B is a member without a tunnel again", user, hostB),
        expectOn("A is on at the end", user, hostA),
        expectConnectable(user, hostA, dpop),
        Story.expect("A was never told anything", () =>
          Effect.sync(() => expect(seenByA).toHaveLength(0)),
        ),
      );
    },
  );

  it.effect("a computer that waits for its confirmation does not count as on at sign-in", () => {
    const story = Story.make({ name: "swap-sign-in", startTime: START });
    const user = Story.User.ref("user_swap_sign_in");
    const hostA = Story.Host.ref("env-swap-sign-in-a");
    const hostB = Story.Host.ref("env-swap-sign-in-b");
    const hostC = Story.Host.ref("env-swap-sign-in-c");
    const swap: SwapRef = { current: null };
    const reserve = (host: Story.HostRef) =>
      Story.do(`${host.id} asks for its place at sign-in`, (state) =>
        Effect.asVoid(
          state.http("POST", `/v1/client/environment-links/${host.id}/remote-control-reservation`, {
            headers: bearer(state, user),
          }),
        ),
      );
    const expectDecision = (label: string, decision: "open" | "closed") =>
      Story.response(label, (res) => {
        expect(res.status).toBe(200);
        expect((res.body as { readonly decision: string }).decision).toBe(decision);
      });

    return story(
      Story.User.exists(user),
      setLimit(user, 1),
      turnOn(user, hostA),
      join(user, hostB),
      prepare(user, hostB, hostA),
      remember("B prepares to replace A", swap),
      linkNewComputer(user, hostB, swap),
      reserve(hostC),
      expectDecision("A is on, so the account is taken", "closed"),

      // A goes off and B never confirms. Until the cron withdraws B, its link still has a
      // tunnel, and that link is not a computer that is on.
      Story.User.turnOffRemoteControl(user, hostA),
      expectOk("the account turns A off", true),
      Story.advance("15 minutes"),
      reserve(hostC),
      expectDecision("no computer is on, so C may turn on at sign-in", "open"),
      Story.cron(),
      expectSwapRows("the cron ended the swap", user, 0),
      expectMemberWithoutTunnel("B is a member without a tunnel", user, hostB),
    );
  });

  it.effect(
    "an ordinary link of the old computer that is at Cloudflare during the confirmation does not turn it back on",
    () => {
      const story = Story.make({ name: "swap-old-relink-across-confirm", startTime: START });
      const user = Story.User.ref("user_swap_relink");
      const hostA = Story.Host.ref("env-swap-relink-a");
      const hostB = Story.Host.ref("env-swap-relink-b");
      const dpop = Story.Dpop.ref("swap-relink-client");
      const swap: SwapRef = { current: null };

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),
        Story.Host.respondWith(hostB, {}),
        Story.advance("1 second"),

        Story.do("A links again, and B confirms while that link is at Cloudflare", (state) =>
          Effect.gen(function* () {
            // A is on, so its link passes the early check without counting itself.
            const atCloudflare = yield* holdNextTunnelOp(state, "tunnel.list");
            const relink = yield* Effect.forkChild(linkNow(state, user, hostA));
            yield* atCloudflare.reached;

            yield* TestClock.adjust("1 second");
            const confirmed = yield* confirmNow(state, hostB, idOf(swap)());
            expect(confirmed.status).toBe(200);

            // A's tunnel is ready again, and its link reaches the commit with A turned off.
            yield* TestClock.adjust("1 second");
            yield* atCloudflare.release;
            const refused = yield* Fiber.join(relink);
            expect((refused.body as any).code).toBe("environment_link_limit_exceeded");
          }),
        ),
        drainQueue,
        expectMemberWithoutTunnel("A is off and its refused link left no tunnel", user, hostA),
        expectOn("B is the one computer that is on", user, hostB),
        expectComputers("the account's limit holds", user, {
          [hostA.id]: "manual",
          [hostB.id]: "cloudflare_tunnel",
        }),
        expectConnectable(user, hostB, dpop),
      );
    },
  );

  it.effect(
    "an ordinary link that passed the early check is admitted again at its commit, after a swap came and went",
    () => {
      const story = Story.make({ name: "swap-ordinary-link-commit", startTime: START });
      const user = Story.User.ref("user_swap_commit");
      const hostA = Story.Host.ref("env-swap-commit-a");
      const hostB = Story.Host.ref("env-swap-commit-b");
      const swap: SwapRef = { current: null };

      return story(
        Story.User.exists(user),
        setLimit(user, 2),
        turnOn(user, hostA),
        join(user, hostB),
        Story.advance("1 second"),

        Story.do(
          "B's ordinary link is at Cloudflare while the account gets full and a swap of B is prepared and cancelled",
          (state) =>
            Effect.gen(function* () {
              // The account has room for B, so its link passes the early check.
              const atCloudflare = yield* holdNextTunnelOp(state, "tunnel.create");
              const ordinary = yield* Effect.forkChild(linkNow(state, user, hostB));
              yield* atCloudflare.reached;

              yield* setLimit(user, 1).run(state);
              const prepared = yield* state.http("POST", swapPath(hostB), {
                headers: { ...bearer(state, user), "content-type": "application/json" },
                body: encodeJson({ replacedEnvironmentId: hostA.id }),
              });
              expect(prepared.status).toBe(200);
              swap.current = prepared.body as Swap;
              const cancelled = yield* state.http(
                "DELETE",
                `${swapPath(hostB)}/${swap.current.requestId}`,
                { headers: bearer(state, user) },
              );
              expect(cancelled.body).toEqual({ ok: true });

              // B's tunnel is made. Its link names no swap, and the account has no place left.
              yield* TestClock.adjust("1 second");
              yield* atCloudflare.release;
              const refused = yield* Fiber.join(ordinary);
              expect((refused.body as any).code).toBe("environment_link_limit_exceeded");
            }),
        ),
        drainQueue,
        expectSwapRows("no swap is left", user, 0),
        expectOn("A is on", user, hostA),
        expectComputers("B did not turn on", user, {
          [hostA.id]: "cloudflare_tunnel",
          [hostB.id]: "manual",
        }),
        Story.expect("the refused link left no tunnel", (state) =>
          Effect.sync(() => {
            const live = Array.from(state.ctx.cloudflare.tunnels.values()).filter(
              (tunnel) => tunnel.deletedAt === null,
            );
            expect(live.map((tunnel) => tunnel.id)).toEqual([state.getLinkedHost(hostA).tunnelId]);
          }),
        ),
      );
    },
  );

  it.effect(
    "a second link of the new computer that ends after the confirmation leaves the confirmed computer's tunnel",
    () => {
      const story = Story.make({ name: "swap-duplicate-link", startTime: START });
      const user = Story.User.ref("user_swap_duplicate");
      const hostA = Story.Host.ref("env-swap-duplicate-a");
      const hostB = Story.Host.ref("env-swap-duplicate-b");
      const dpop = Story.Dpop.ref("swap-duplicate-client");
      const swap: SwapRef = { current: null };
      const expectOneTunnelOfB = (label: string) =>
        Story.expect(label, (state) =>
          Effect.sync(() => {
            const live = Array.from(state.ctx.cloudflare.tunnels.values()).filter(
              (tunnel) => tunnel.deletedAt === null,
            );
            expect(live.map((tunnel) => tunnel.id)).toEqual([state.getLinkedHost(hostB).tunnelId]);
          }),
        );

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        Story.advance("1 second"),

        Story.do(
          "B's link is sent twice, and the first one is confirmed while the second is at Cloudflare",
          (state) =>
            Effect.gen(function* () {
              // The duplicate read B as off and passed the early check with the swap's id.
              const atCloudflare = yield* holdNextTunnelOp(state, "tunnel.list");
              const duplicate = yield* Effect.forkChild(linkNow(state, user, hostB, idOf(swap)()));
              yield* atCloudflare.reached;

              const linked = yield* linkNow(state, user, hostB, idOf(swap)());
              expect(linked.status).toBe(200);
              yield* Story.Host.registerRecovery(hostB).run(state);
              yield* Story.Host.respondWith(hostB, {}).run(state);
              const confirmed = yield* confirmNow(state, hostB, idOf(swap)());
              expect(confirmed.status).toBe(200);

              // The first link reserved the allocation after the duplicate did, so the
              // duplicate's provisioning stops at its next write and reaches no commit.
              yield* TestClock.adjust("1 second");
              yield* atCloudflare.release;
              const lost = yield* Fiber.join(duplicate);
              expect(lost.status).toBe(503);
            }),
        ),
        drainQueue,
        expectOn("B keeps the tunnel of its confirmed link", user, hostB),
        expectConnectable(user, hostB, dpop),
        Story.advance("1 second"),

        // A duplicate that reserved after the first link provisions the same tunnel again and
        // is refused at its commit, because the swap is confirmed. The story runner cannot hold
        // a request between its early check and its reservation, so this attempt is staged as
        // the reservation's story stages one: its provisioning, then its refusal.
        Story.do(
          "a later duplicate provisions B's tunnel again and is refused at commit",
          (state) =>
            state.ctx.run(
              Effect.gen(function* () {
                const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
                const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
                const owner = { userId: user.userId, environmentId: hostB.id };
                const provisioned = yield* provider.provision({
                  ...owner,
                  origin: { localHttpHost: "127.0.0.1", localHttpPort: 3773 },
                });
                expect(provisioned.allocation?.tunnelId).toBe(state.getLinkedHost(hostB).tunnelId);
                yield* swaps.withdrawRefusedLinkTunnel({
                  error: new RemoteControlSwaps.RemoteControlSwapInvalid(owner),
                  provisioned,
                });
              }),
            ),
        ),
        drainQueue,
        expectOneTunnelOfB("B's tunnel is the one tunnel left, and it is live"),
        expectOn("B is still on", user, hostB),
        expectConnectable(user, hostB, dpop),
        expectMemberWithoutTunnel("A is off", user, hostA),
      );
    },
  );

  it.effect(
    "a link without a tunnel that names its swap withdraws it in one step, and after the confirmation it is refused and changes nothing",
    () => {
      const story = Story.make({ name: "swap-named-without-tunnel", startTime: START });
      const user = Story.User.ref("user_swap_named");
      const hostA = Story.Host.ref("env-swap-named-a");
      const hostB = Story.Host.ref("env-swap-named-b");
      const dpop = Story.Dpop.ref("swap-named-client");
      const swap: SwapRef = { current: null };
      const early: { current: RemoteControlSwaps.RemoteControlLinkAdmission | null } = {
        current: null,
      };
      const linkWithoutTunnelNamingSwap = Story.do(
        "B links without a tunnel and names its swap",
        (state) => Effect.asVoid(linkNow(state, user, hostB, idOf(swap)(), false)),
      );

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),

        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),
        linkWithoutTunnelNamingSwap,
        Story.response("the link is made", (res) => {
          expect(res.status).toBe(200);
          expect((res.body as any).endpointRuntime).toBeNull();
        }),
        expectSwapRows("the swap went with that link", user, 0),
        inspect("B's link is off, and its tunnel waits for the queue", user, hostB, (rows) => {
          expect(rows.link.managedTunnelsEnabled).toBe(false);
          expect(rows.allocation).not.toBeNull();
        }),
        Story.expect("B's teardown is queued, and nothing for A", (state) =>
          Effect.sync(() => {
            expect(cleanupJobsFor(state, hostB)).toHaveLength(1);
            expect(cleanupJobsFor(state, hostA)).toHaveLength(0);
          }),
        ),
        drainQueue,
        expectMemberWithoutTunnel("B is a member without a tunnel", user, hostB),
        expectOn("A is untouched", user, hostA),

        // The same request after the swap was confirmed: B is on in A's place, and a request
        // that still names the swap must not turn B off.
        prepare(user, hostB, hostA),
        remember("B prepares again", swap),
        linkNewComputer(user, hostB, swap),
        Story.Host.respondWith(hostB, {}),
        // One such request passes its first check while the swap is pending. The runner cannot
        // hold a request between its two checks, so they run here as the linker runs them.
        Story.do("a request without a tunnel passes its first check", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
              early.current = yield* swaps.checkLink({
                userId: user.userId,
                environmentId: hostB.id,
                request: {
                  managedTunnelsEnabled: false,
                  remoteControlSwapId: idOf(swap)(),
                } as never,
              });
            }),
          ),
        ),
        confirm(hostB, idOf(swap)),
        expectOk("B confirms", true),
        drainQueue,
        Story.do("and is refused at its commit, after the confirmation", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
              const transactions = yield* RelayDb.RelayTransactions;
              const refused = yield* transactions
                .withTransaction(swaps.commitLink(early.current!, null, Effect.succeed("written")))
                .pipe(Effect.result);
              expect(refused).toMatchObject({
                _tag: "Failure",
                failure: { _tag: "RemoteControlSwapInvalid" },
              });
            }),
          ),
        ),
        expectOn("B is on, with its tunnel", user, hostB),
        linkWithoutTunnelNamingSwap,
        expectRefused(
          "a request that starts after the confirmation is refused",
          "remote_control_swap_invalid",
        ),
        expectOn("B is still on, with its tunnel", user, hostB),
        expectConnectable(user, hostB, dpop),
        expectMemberWithoutTunnel("A is off", user, hostA),
      );
    },
  );

  it.effect(
    "a second link attempt of a computer without a link never tears down the tunnel of a committed link",
    () => {
      const story = Story.make({ name: "swap-second-attempt-unlinked", startTime: START });
      const user = Story.User.ref("user_swap_unlinked");
      const hostA = Story.Host.ref("env-swap-unlinked-a");
      const hostB = Story.Host.ref("env-swap-unlinked-b");
      const dpop = Story.Dpop.ref("swap-unlinked-client");
      const swap: SwapRef = { current: null };
      const duplicate: { current: RemoteControlSwaps.RemoteControlLinkAdmission | null } = {
        current: null,
      };
      const liveTunnels = (state: Story.StoryState) =>
        Array.from(state.ctx.cloudflare.tunnels.values())
          .filter((tunnel) => tunnel.deletedAt === null)
          .map((tunnel) => tunnel.id);

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        // B never linked with this account, so each of its links first removes what an
        // earlier link left behind.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        Story.advance("1 second"),

        Story.do("B's first link is at Cloudflare when a second one starts", (state) =>
          Effect.gen(function* () {
            // The first attempt has made its tunnel and has not committed its link.
            const atCloudflare = yield* holdNextTunnelOp(state, "tunnel.getToken");
            const first = yield* Effect.forkChild(linkNow(state, user, hostB, idOf(swap)()));
            yield* atCloudflare.reached;

            // No link is committed, so the second attempt removes the first one's tunnel as
            // a leftover and links with its own.
            yield* TestClock.adjust("1 second");
            const second = yield* linkNow(state, user, hostB, idOf(swap)());
            expect(second.status).toBe(200);

            // The first attempt lost its allocation and reaches no commit.
            yield* atCloudflare.release;
            expect((yield* Fiber.join(first)).status).toBe(503);
          }),
        ),
        Story.expect("the account has A's tunnel and the one B's link serves", (state) =>
          Effect.sync(() =>
            expect(liveTunnels(state).toSorted()).toEqual(
              [state.getLinkedHost(hostA).tunnelId, state.getLinkedHost(hostB).tunnelId].toSorted(),
            ),
          ),
        ),
        Story.Host.registerRecovery(hostB),
        Story.ok(),
        Story.Host.respondWith(hostB, {}),
        Story.do("a duplicate of B's link passes its first check", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
              duplicate.current = yield* swaps.checkLink({
                userId: user.userId,
                environmentId: hostB.id,
                request: {
                  managedTunnelsEnabled: true,
                  remoteControlSwapId: idOf(swap)(),
                } as never,
              });
            }),
          ),
        ),
        confirm(hostB, idOf(swap)),
        expectOk("B confirms", true),
        drainQueue,
        Story.advance("1 second"),

        // Attempts that read B as unlinked before that commit reach their teardown only now.
        // The runner cannot hold a request there, so the step is run as the linker runs it:
        // with the request's first check from then, and the allocation it finds now.
        Story.do("late attempts' leftover teardown finds the committed link", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
              const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
              const owner = { userId: user.userId, environmentId: hostB.id };
              const target = yield* provider.prepareDeprovision(owner);
              expect(target?.tunnelId).toBe(state.getLinkedHost(hostB).tunnelId);
              // A duplicate that named the swap is refused: the swap is confirmed.
              expect(
                yield* swaps
                  .removeLeftoverTunnel({ admission: duplicate.current!, target })
                  .pipe(Effect.result),
              ).toMatchObject({ _tag: "Failure", failure: { _tag: "RemoteControlSwapInvalid" } });
              // An ordinary link of B is not refused: B is on. Nothing is in its way, and
              // nothing is removed for it.
              const ordinary = yield* swaps.checkLink({
                ...owner,
                request: { managedTunnelsEnabled: true } as never,
              });
              expect(yield* swaps.removeLeftoverTunnel({ admission: ordinary, target })).toBe(true);
            }),
          ),
        ),
        Story.expect("B's tunnel is the one tunnel left", (state) =>
          Effect.sync(() =>
            expect(liveTunnels(state)).toEqual([state.getLinkedHost(hostB).tunnelId]),
          ),
        ),
        expectOn("B is on", user, hostB),
        expectConnectable(user, hostB, dpop),
      );
    },
  );

  it.effect(
    "a confirmation is refused when another computer took the old computer's place meanwhile",
    () => {
      const story = Story.make({ name: "swap-place-taken", startTime: START });
      const user = Story.User.ref("user_swap_taken");
      const hostA = Story.Host.ref("env-swap-taken-a");
      const hostB = Story.Host.ref("env-swap-taken-b");
      const hostC = Story.Host.ref("env-swap-taken-c");
      const swap: SwapRef = { current: null };

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),
        join(user, hostC),
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),

        // A links without a tunnel. That link releases its tunnel before it writes the link,
        // and the runner cannot hold it between the two, so the state in between is set here:
        // A's allocation is gone and A's link still reads "on".
        Story.do("A's tunnel is released, and its link is not rewritten yet", (state) =>
          Effect.promise(() =>
            state.ctx.db
              .delete(RelaySchema.relayManagedEndpointAllocations)
              .where(
                and(
                  eq(RelaySchema.relayManagedEndpointAllocations.userId, user.userId),
                  eq(RelaySchema.relayManagedEndpointAllocations.environmentId, hostA.id),
                ),
              ),
          ),
        ),
        // The place A gave back is free for anyone, and C takes it.
        turnOn(user, hostC),
        expectOn("C is on", user, hostC),

        confirm(hostB, idOf(swap)),
        expectRefused("B's confirmation is refused", "remote_control_swap_invalid"),
        expectSwapRows("the swap is gone", user, 0),
        drainQueue,
        expectMemberWithoutTunnel("B is withdrawn", user, hostB),
        expectOn("C keeps the place it took", user, hostC),
        // The confirmation left A to its own link, which turns it off.
        inspect("A is as its own link left it", user, hostA, (rows) => {
          expect(rows.link.managedTunnelsEnabled).toBe(true);
          expect(rows.allocation).toBeNull();
        }),
      );
    },
  );

  it.effect(
    "a link whose allocation a teardown claimed after its provisioning is refused at its commit",
    () => {
      const story = Story.make({ name: "swap-commit-allocation", startTime: START });
      const user = Story.User.ref("user_swap_allocation");
      const hostB = Story.Host.ref("env-swap-allocation-b");
      const owner = { userId: user.userId, environmentId: hostB.id };
      const origin = { localHttpHost: "127.0.0.1", localHttpPort: 3773 };
      // The runner cannot hold a request between its provisioning and its commit, so the two
      // halves of one link attempt run here as the linker runs them.
      const attempt = Effect.fn(function* (teardownInBetween: boolean) {
        const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
        const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
        const transactions = yield* RelayDb.RelayTransactions;
        const admission = yield* swaps.checkLink({
          ...owner,
          request: { managedTunnelsEnabled: true } as never,
        });
        const provisioned = yield* provider.provision({ ...owner, origin });
        if (teardownInBetween) {
          // B is off, so a teardown that pinned this allocation may take it.
          expect(
            yield* RemoteControlCleanupQueue.removeTunnelNobodyUses(provisioned.allocation!),
          ).toBe("removed");
        }
        return yield* transactions
          .withTransaction(swaps.commitLink(admission, provisioned, Effect.succeed("written")))
          .pipe(Effect.result);
      });

      return story(
        Story.User.exists(user),
        setLimit(user, 2),
        join(user, hostB),
        Story.advance("1 second"),
        Story.do("the tunnel of a link attempt is claimed before the link commits", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const refused = yield* attempt(true);
              expect(refused).toMatchObject({
                _tag: "Failure",
                failure: { _tag: "ManagedEndpointProvisioningFailed", reason: "claim-lost" },
              });
            }),
          ),
        ),
        expectMemberWithoutTunnel(
          "B did not turn on, and nothing is left of the attempt",
          user,
          hostB,
        ),
        Story.advance("1 second"),
        Story.do("an attempt that nothing touched commits", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              expect(yield* attempt(false)).toMatchObject({ _tag: "Success", success: "written" });
            }),
          ),
        ),
      );
    },
  );

  it.effect(
    "a stale request of a computer without a link cannot remove the tunnel that a newer swap made",
    () => {
      const story = Story.make({ name: "swap-stale-unlinked", startTime: START });
      const user = Story.User.ref("user_swap_stale");
      const hostA = Story.Host.ref("env-swap-stale-a");
      const hostB = Story.Host.ref("env-swap-stale-b");
      const dpop = Story.Dpop.ref("swap-stale-client");
      const older: SwapRef = { current: null };
      const newer: SwapRef = { current: null };
      const stale: { current: RemoteControlSwaps.RemoteControlLinkAdmission | null } = {
        current: null,
      };

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        // B never linked with this account, so its link first removes what an earlier link left.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", older),
        // The runner cannot hold a request between its first check and its teardown, so the
        // stale request's steps run here in the linker's order: its first check now.
        Story.do("a link of B that names the swap passes its first check", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
              stale.current = yield* swaps.checkLink({
                userId: user.userId,
                environmentId: hostB.id,
                request: {
                  managedTunnelsEnabled: true,
                  remoteControlSwapId: idOf(older)(),
                } as never,
              });
            }),
          ),
        ),
        cancel(user, hostB, idOf(older)),
        expectOk("the client cancels that swap", true),
        prepare(user, hostB, hostA),
        remember("B prepares again", newer),
        Story.advance("1 second"),

        Story.do(
          "the stale request reaches its teardown while the newer swap's link is at Cloudflare",
          (state) =>
            Effect.gen(function* () {
              // The newer link has made its tunnel and has not committed.
              const atCloudflare = yield* holdNextTunnelOp(state, "tunnel.getToken");
              const link = yield* Effect.forkChild(linkNow(state, user, hostB, idOf(newer)()));
              yield* atCloudflare.reached;

              // The stale request's teardown: it finds the newer link's allocation as the
              // leftover of a computer without a link, and its own swap is gone.
              const refused = yield* state.ctx.run(
                Effect.gen(function* () {
                  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
                  const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
                  const target = yield* provider.prepareDeprovision({
                    userId: user.userId,
                    environmentId: hostB.id,
                  });
                  expect(target?.tunnelId).not.toBeNull();
                  return yield* swaps
                    .removeLeftoverTunnel({ admission: stale.current!, target })
                    .pipe(Effect.result);
                }),
              );
              expect(refused).toMatchObject({
                _tag: "Failure",
                failure: { _tag: "RemoteControlSwapInvalid" },
              });

              yield* atCloudflare.release;
              expect((yield* Fiber.join(link)).status).toBe(200);
            }),
        ),
        expectOn("the newer link has the tunnel it made", user, hostB),
        Story.Host.registerRecovery(hostB),
        Story.ok(),
        Story.Host.respondWith(hostB, {}),
        confirm(hostB, idOf(newer)),
        expectOk("B confirms the newer swap", true),
        expectConnectable(user, hostB, dpop),
      );
    },
  );

  it.effect(
    "a link without a tunnel that started before a swap removes nothing until its own write is committed",
    () => {
      const story = Story.make({ name: "swap-late-without-tunnel", startTime: START });
      const user = Story.User.ref("user_swap_late");
      const hostA = Story.Host.ref("env-swap-late-a");
      const hostB = Story.Host.ref("env-swap-late-b");
      const dpop = Story.Dpop.ref("swap-late-client");
      const swap: SwapRef = { current: null };
      type Admission = RemoteControlSwaps.RemoteControlLinkAdmission;
      const early: { failing: Admission | null; writing: Admission | null } = {
        failing: null,
        writing: null,
      };
      const linkAtDelete: Array<boolean | undefined> = [];
      // The second half of a link request, as the linker runs it: the commit around the
      // link's write, and what follows the transaction.
      const finishLink = Effect.fn(function* <E>(
        admission: Admission,
        writeLink: Effect.Effect<string, E, RelayDb.RelayDb>,
      ) {
        const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
        const transactions = yield* RelayDb.RelayTransactions;
        return yield* swaps
          .settleLink(
            admission,
            null,
            transactions.withTransaction(swaps.commitLink(admission, null, writeLink)),
          )
          .pipe(Effect.result);
      });
      // What the link's write does to the link row of a request without a tunnel.
      const writeLinkWithoutTunnel = Effect.gen(function* () {
        const db = yield* RelayDb.RelayDb;
        yield* db
          .update(RelaySchema.relayEnvironmentLinks)
          .set({
            managedTunnelsEnabled: false,
            endpointProviderKind: "manual",
            updatedAt: DateTime.formatIso(yield* DateTime.now),
          })
          .where(
            and(
              eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
              eq(RelaySchema.relayEnvironmentLinks.environmentId, hostB.id),
            ),
          );
        return "written";
      }).pipe(Effect.orDie);

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),
        // Two requests of B without a tunnel, which name no swap, pass their first check
        // while no swap is pending. The runner cannot hold a request there, so their steps
        // run here in the linker's order.
        Story.do("two links of B without a tunnel pass their first check", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const swaps = yield* RemoteControlSwaps.RemoteControlSwaps;
              const check = swaps.checkLink({
                userId: user.userId,
                environmentId: hostB.id,
                request: { managedTunnelsEnabled: false } as never,
              });
              early.failing = yield* check;
              early.writing = yield* check;
            }),
          ),
        ),

        // Meanwhile B switches: it links, confirms, and A goes off.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),
        Story.Host.respondWith(hostB, {}),
        confirm(hostB, idOf(swap)),
        expectOk("B confirms", true),
        drainQueue,
        expectMemberWithoutTunnel("A is off", user, hostA),
        Story.advance("1 second"),

        // The first request's write fails. It removed nothing before its commit, so B is on
        // with its tunnel, and no computer was lost.
        Story.do("the first late request's write fails", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const failed = yield* finishLink(
                early.failing!,
                Effect.fail("the link write failed" as const),
              );
              expect(failed).toMatchObject({ _tag: "Failure", failure: "the link write failed" });
            }),
          ),
        ),
        drainQueue,
        expectOn("B is still on, with its tunnel", user, hostB),
        expectConnectable(user, hostB, dpop),

        // The second request's write is committed: the user asked for B without a tunnel, and
        // B's tunnel is released only now.
        Story.do("the second late request's write is committed", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              expect(yield* finishLink(early.writing!, writeLinkWithoutTunnel)).toMatchObject({
                _tag: "Success",
                success: "written",
              });
            }),
          ),
        ),
        expectMemberWithoutTunnel("B is a member without a tunnel", user, hostB),
        expectMemberWithoutTunnel("A stays off", user, hostA),

        // The same order in a whole request: B turns on again and then links without a
        // tunnel. Cloudflare is asked to delete the tunnel only after the link is written.
        turnOn(user, hostB),
        Story.do("watch what B's link reads when its tunnel is deleted", (state) =>
          Effect.sync(() => {
            state.ctx.cloudflare.onTunnelOp = (op) =>
              op !== "tunnel.delete"
                ? undefined
                : Effect.promise(() =>
                    state.ctx.db
                      .select()
                      .from(RelaySchema.relayEnvironmentLinks)
                      .where(
                        and(
                          eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
                          eq(RelaySchema.relayEnvironmentLinks.environmentId, hostB.id),
                        ),
                      ),
                  ).pipe(
                    Effect.map((rows) => {
                      linkAtDelete.push(rows[0]?.managedTunnelsEnabled);
                    }),
                  );
          }),
        ),
        join(user, hostB),
        Story.expect("the tunnel went after the link was committed without it", () =>
          Effect.sync(() => expect(linkAtDelete).toEqual([false])),
        ),
        expectMemberWithoutTunnel("B is a member without a tunnel again", user, hostB),
      );
    },
  );

  it.effect(
    "a preference write on the new computer keeps its link for the swap, and a new credential does not",
    () => {
      const story = Story.make({ name: "swap-link-identity", startTime: START });
      const user = Story.User.ref("user_swap_identity");
      const hostA = Story.Host.ref("env-swap-identity-a");
      const hostB = Story.Host.ref("env-swap-identity-b");
      const dpop = Story.Dpop.ref("swap-identity-client");
      const swap: SwapRef = { current: null };
      const newCredential: { current: string | null } = { current: null };

      return story(
        Story.User.exists(user),
        setLimit(user, 1),
        turnOn(user, hostA),
        join(user, hostB),

        // B changes a preference between its link and its confirmation. That writes B's link
        // row, and the link is still the one that was made for the swap.
        prepare(user, hostB, hostA),
        remember("B prepares to replace A", swap),
        linkNewComputer(user, hostB, swap),
        Story.Host.respondWith(hostB, {}),
        Story.advance("1 second"),
        Story.do("B turns its live activities off", (state) =>
          Effect.asVoid(
            state.http("POST", `/v1/environments/${hostB.id}/live-activity-preference`, {
              headers: {
                authorization: `Bearer ${state.getLinkedHost(hostB).environmentCredential}`,
                "content-type": "application/json",
              },
              body: encodeJson({ cloudUserId: user.userId, liveActivitiesEnabled: false }),
            }),
          ),
        ),
        expectOk("the preference is written", true),
        inspect("the write moved the link row", user, hostB, (rows) => {
          expect(rows.link.liveActivitiesEnabled).toBe(false);
          expect(rows.link.updatedAt).toBe("2026-08-25T12:00:01.000Z");
        }),
        confirm(hostB, idOf(swap)),
        expectOk("B confirms", true),
        drainQueue,
        expectOn("B is on", user, hostB),
        expectConnectable(user, hostB, dpop),
        expectMemberWithoutTunnel("A is off", user, hostA),

        // The other way round: A takes B's place, and A is linked again outside the swap
        // before it confirms. A link issues a new credential, so the link that was made for
        // the swap is no longer A's link.
        prepare(user, hostA, hostB),
        remember("A prepares to replace B", swap),
        linkNewComputer(user, hostA, swap),
        Story.do("another link of A replaces its credential", (state) =>
          state.ctx.run(
            Effect.gen(function* () {
              const credentials = yield* EnvironmentCredentials.EnvironmentCredentials;
              const db = yield* RelayDb.RelayDb;
              const [linked] = yield* db
                .select({ key: RelaySchema.relayEnvironmentLinks.environmentPublicKey })
                .from(RelaySchema.relayEnvironmentLinks)
                .where(
                  and(
                    eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
                    eq(RelaySchema.relayEnvironmentLinks.environmentId, hostA.id),
                  ),
                );
              newCredential.current = yield* credentials.create({
                environmentId: hostA.id,
                environmentPublicKey: linked!.key,
              });
            }),
          ),
        ),
        Story.do("A confirms with the credential of that other link", (state) =>
          Effect.asVoid(
            state.http("POST", `/v1/environments/${hostA.id}/remote-control-swap`, {
              headers: {
                authorization: `Bearer ${newCredential.current}`,
                "content-type": "application/json",
              },
              body: encodeJson({ cloudUserId: user.userId, requestId: idOf(swap)() }),
            }),
          ),
        ),
        expectRefused("the confirmation is refused", "remote_control_swap_invalid"),
        // The confirmed swap of the first half is still kept for its repeated confirmations.
        expectSwapRows("A's swap is gone", user, 1),
        drainQueue,
        expectMemberWithoutTunnel("A is withdrawn", user, hostA),
        expectOn("B is untouched", user, hostB),
      );
    },
  );
});
