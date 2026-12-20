/**
 * [INPUT]: The real relay runtime, fake Cloudflare, and in-memory Postgres.
 * [OUTPUT]: Proves "switch to this computer" on a full account: the old computer stays usable until the new one confirms, the two count as one meanwhile, and a swap that is cancelled, expires, or loses its old computer withdraws only what it made.
 * [POS]: Story coverage for Bottega Connect remote control swaps (infra/relay/src/bottega/remoteControlSwaps.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as RelaySchema from "../src/bottega/schema.ts";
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

/** The link of the new computer: a challenge, the host's proof for it, and the link request that names the swap. */
const linkWithSwap = (user: Story.UserRef, host: Story.HostRef, swap: SwapRef): Story.StoryStep =>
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
        body: encodeJson({ ...capabilities, proof, remoteControlSwapId: idOf(swap)() }),
      });
      if (linked.status === 200) yield* state.recordLinkResponse(user, host, linked);
    }),
  );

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
const confirm = (
  host: Story.HostRef,
  requestId: () => string,
  options?: { readonly cloudUser?: Story.UserRef; readonly credentialOf?: Story.HostRef },
): Story.StoryStep =>
  Story.do(`${host.id} confirms its swap`, (state) =>
    Effect.gen(function* () {
      const linked = state.getLinkedHost(host);
      const credential = state.getLinkedHost(options?.credentialOf ?? host).environmentCredential;
      yield* state.http("POST", `/v1/environments/${host.id}/remote-control-swap`, {
        headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
        body: encodeJson({
          cloudUserId: (options?.cloudUser ?? linked.owner).userId,
          requestId: requestId(),
        }),
      });
    }),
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
      // Nobody else replaces A, and B is not a computer that is on yet.
      prepare(user, hostC, hostA),
      expectRefused("C cannot replace A too", "remote_control_swap_pending"),
      prepare(user, hostC, hostB),
      expectRefused("C cannot replace B", "remote_control_swap_pending"),
      expectSwapRows("B's swap is the only one", user, 1),

      // The account's other computer is not part of B's swap: C may replace it.
      prepare(user, hostC, hostA2),
      remember("C prepares to replace A2", swapOfC),
      linkNewComputer(user, hostC, swapOfC),
      expectComputers("both old computers are still the ones that are on", user, {
        [hostA.id]: "cloudflare_tunnel",
        [hostA2.id]: "cloudflare_tunnel",
        [hostB.id]: "manual",
        [hostC.id]: "manual",
      }),

      confirm(hostB, idOf(swap)),
      expectOk("B confirms", true),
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
      expectSwapRows("B's new swap still holds", user, 1),

      // The switch on B, turned on by hand while its swap is pending, ends the swap first:
      // the account is full without it, so the turn-on is refused and B keeps no tunnel.
      linkNewComputer(user, hostB, second),
      ordinaryTurnOn(user, hostB),
      expectLimitRefusal("B's ordinary turn-on is refused"),
      expectSwapRows("the swap ended", user, 0),
      drainQueue,
      expectMemberWithoutTunnel("B kept no tunnel", user, hostB),
      expectOn("A is still untouched", user, hostA),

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
});
