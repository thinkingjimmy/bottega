/**
 * [INPUT]: The real relay runtime, fake Cloudflare, and in-memory Postgres.
 * [OUTPUT]: Proves only the first computer of an account turns remote control on at sign-in: the reserve decision, the link that uses it, release, expiry before and during a link, a stale id, the cleanup of a refused link next to a later attempt, and a link without a reservation.
 * [POS]: Story coverage for Bottega Connect remote control reservations (infra/relay/src/bottega/remoteControlReservations.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import * as RemoteControlReservations from "../src/bottega/remoteControlReservations.ts";
import * as RelaySchema from "../src/bottega/schema.ts";
import * as ManagedEndpointProvider from "../src/environments/ManagedEndpointProvider.ts";
import * as Crypto from "../testkit/story/Crypto.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-08-25T12:00:00.000Z";
const encodeJson = (value: unknown) => JSON.stringify(value);

interface Reservation {
  readonly decision: "open" | "closed";
  readonly requestId?: string;
  readonly expiresAt?: string;
}

/** Remembers the last reserve answer, so a later step can name its request id. */
const remember = (label: string, into: { current: Reservation | null }): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    into.current = res.body as Reservation;
  });

const idOf = (reservation: { current: Reservation | null }) => () => {
  const requestId = reservation.current?.requestId;
  if (requestId === undefined) throw new Error("no open reservation was remembered");
  return requestId;
};

const expectDecision = (label: string, decision: Reservation["decision"]): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    expect((res.body as Reservation).decision).toBe(decision);
  });

const expectReleased = (label: string, ok: boolean): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    expect((res.body as { readonly ok: boolean }).ok).toBe(ok);
  });

const bearer = (state: Story.StoryState, user: Story.UserRef) => ({
  authorization: `Bearer ${state.ensureUser(user).sessionToken}`,
});

const reservationPath = (host: Story.HostRef) =>
  `/v1/client/environment-links/${host.id}/remote-control-reservation`;

const reserveNow = (state: Story.StoryState, user: Story.UserRef, host: Story.HostRef) =>
  state.http("POST", reservationPath(host), { headers: bearer(state, user) });

const reserve = (user: Story.UserRef, host: Story.HostRef): Story.StoryStep =>
  Story.do(`${user.userId} reserves remote control for ${host.id}`, (state) =>
    Effect.asVoid(reserveNow(state, user, host)),
  );

const release = (user: Story.UserRef, host: Story.HostRef, requestId: () => string) =>
  Story.do(`${user.userId} releases the remote control reservation of ${host.id}`, (state) =>
    Effect.asVoid(
      state.http("DELETE", `${reservationPath(host)}/${requestId()}`, {
        headers: bearer(state, user),
      }),
    ),
  );

/** The sign-in link: a challenge, the host's proof for it, and the link request that names the reservation. */
const linkNamingNow = Effect.fn(function* (
  state: Story.StoryState,
  user: Story.UserRef,
  host: Story.HostRef,
  requestId: string,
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
    body: encodeJson({ ...capabilities, proof, remoteControlReservationId: requestId }),
  });
  if (linked.status === 200) yield* state.recordLinkResponse(user, host, linked);
  return linked;
});

const linkWithReservation = (
  user: Story.UserRef,
  host: Story.HostRef,
  reservation: { current: Reservation | null },
): Story.StoryStep =>
  Story.do(`${user.userId} links ${host.id} with its reservation`, (state) =>
    Effect.asVoid(linkNamingNow(state, user, host, idOf(reservation)())),
  );

const expectReservationRefused = (res: Story.StoryResponse) => {
  expect(res.status).toBe(409);
  expect((res.body as any)._tag).toBe("RelayRemoteControlReservationInvalidError");
  expect((res.body as any).code).toBe("remote_control_reservation_invalid");
};

const linkWithoutTunnel = (user: Story.UserRef, host: Story.HostRef) =>
  Story.User.link(user, host, { managedTunnelsEnabled: false, registerResponder: false });

const expectLinkedWithTunnel = (label: string): Story.StoryStep =>
  Story.response(label, (res) => {
    expect(res.status).toBe(200);
    expect((res.body as any).endpoint.providerKind).toBe("cloudflare_tunnel");
    expect((res.body as any).endpointRuntime).not.toBeNull();
  });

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

const expectReservationRows = (
  label: string,
  user: Story.UserRef,
  count: number,
): Story.StoryStep =>
  Story.expect(label, ({ ctx }) =>
    Effect.promise(() =>
      ctx.db
        .select()
        .from(RelaySchema.relayBottegaRemoteControlReservations)
        .where(eq(RelaySchema.relayBottegaRemoteControlReservations.userId, user.userId)),
    ).pipe(Effect.map((rows) => expect(rows).toHaveLength(count))),
  );

/** The computer has no link and no allocation, and Cloudflare holds `tunnels` live tunnels. */
const expectNothingProvisioned = (
  label: string,
  user: Story.UserRef,
  host: Story.HostRef,
  tunnels: number,
): Story.StoryStep =>
  Story.expect(label, ({ ctx }) =>
    Effect.gen(function* () {
      const allocations = yield* Effect.promise(() =>
        ctx.db
          .select()
          .from(RelaySchema.relayManagedEndpointAllocations)
          .where(
            and(
              eq(RelaySchema.relayManagedEndpointAllocations.userId, user.userId),
              eq(RelaySchema.relayManagedEndpointAllocations.environmentId, host.id),
            ),
          ),
      );
      const links = yield* Effect.promise(() =>
        ctx.db
          .select()
          .from(RelaySchema.relayEnvironmentLinks)
          .where(
            and(
              eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
              eq(RelaySchema.relayEnvironmentLinks.environmentId, host.id),
            ),
          ),
      );
      expect(allocations).toHaveLength(0);
      expect(links).toHaveLength(0);
      // A deleted tunnel stays in the fake's map with its deletion time.
      expect(
        Array.from(ctx.cloudflare.tunnels.values()).filter((tunnel) => tunnel.deletedAt === null),
      ).toHaveLength(tunnels);
    }),
  );

describe("Remote control at sign-in", () => {
  it.effect(
    "the first computer turns on with its reservation, the second joins with it off",
    () => {
      const story = Story.make({ name: "reservation-first-and-second", startTime: START });
      const user = Story.User.ref("user_rsv");
      const hostA = Story.Host.ref("env-rsv-a");
      const hostB = Story.Host.ref("env-rsv-b");
      const a: { current: Reservation | null } = { current: null };

      return story(
        Story.User.exists(user),

        reserve(user, hostA),
        remember("A is the first computer", a),
        Story.expect("the reservation is open for 15 minutes", () =>
          Effect.sync(() => {
            expect(a.current?.decision).toBe("open");
            expect(a.current?.expiresAt).toBe("2026-08-25T12:15:00.000Z");
          }),
        ),
        // Asking again does not make a second reservation or move the expiry.
        reserve(user, hostA),
        Story.response("A asks again and gets the same reservation", (res) =>
          expect(res.body).toEqual(a.current),
        ),
        // A reservation is not a tunnel: nothing exists at Cloudflare and the account lists nothing.
        expectNothingProvisioned("the reservation provisioned nothing", user, hostA, 0),

        linkWithReservation(user, hostA, a),
        expectLinkedWithTunnel("A links with its reservation and gets a tunnel"),
        expectReservationRows("the link used the reservation up", user, 0),

        reserve(user, hostB),
        expectDecision("B signs in while A is on", "closed"),
        linkWithoutTunnel(user, hostB),
        expectComputers("the account lists both computers, only A on", user, {
          [hostA.id]: "cloudflare_tunnel",
          [hostB.id]: "manual",
        }),

        // The switch on B, turned on by hand, names no reservation and works as it always did.
        Story.User.link(user, hostB),
        expectComputers("B turned on by hand", user, {
          [hostA.id]: "cloudflare_tunnel",
          [hostB.id]: "cloudflare_tunnel",
        }),
      );
    },
  );

  it.effect("two computers that sign in at the same moment: exactly one turns on", () => {
    const story = Story.make({ name: "reservation-concurrent", startTime: START });
    const user = Story.User.ref("user_rsv_race");
    const hosts = [Story.Host.ref("env-rsv-race-a"), Story.Host.ref("env-rsv-race-b")];

    return story(
      Story.User.exists(user),
      Story.do("both computers reserve at once", (state) =>
        Effect.forEach(hosts, (host) => reserveNow(state, user, host), {
          concurrency: "unbounded",
        }).pipe(
          Effect.map((responses) => {
            expect(responses.map((res) => res.status)).toEqual([200, 200]);
            expect(responses.map((res) => (res.body as Reservation).decision).toSorted()).toEqual([
              "closed",
              "open",
            ]);
          }),
        ),
      ),
      expectReservationRows("one reservation exists", user, 1),
    );
  });

  it.effect("a reservation keeps other sign-ins off until its own id releases it", () => {
    const story = Story.make({ name: "reservation-release", startTime: START });
    const user = Story.User.ref("user_rsv_release");
    const stranger = Story.User.ref("user_rsv_stranger");
    const hostA = Story.Host.ref("env-rsv-release-a");
    const hostB = Story.Host.ref("env-rsv-release-b");
    const hostC = Story.Host.ref("env-rsv-release-c");
    const first: { current: Reservation | null } = { current: null };
    const second: { current: Reservation | null } = { current: null };
    const b: { current: Reservation | null } = { current: null };

    return story(
      Story.User.exists(user),
      Story.User.exists(stranger),

      reserve(user, hostA),
      remember("A reserves", first),
      reserve(user, hostB),
      expectDecision("B signs in while A holds the reservation", "closed"),

      // The user cancelled the install on A: A gives the place back, and B can take it.
      release(user, hostA, idOf(first)),
      expectReleased("A releases with its id", true),
      reserve(user, hostB),
      remember("B reserves after the release", b),
      Story.expect("B's reservation is open", () =>
        Effect.sync(() => expect(b.current?.decision).toBe("open")),
      ),
      release(user, hostB, idOf(b)),
      expectReleased("B releases too", true),

      // A late release: A reserved again, and the release of its earlier reservation arrives now.
      reserve(user, hostA),
      remember("A reserves again", second),
      Story.expect("the second reservation has its own id", () =>
        Effect.sync(() => {
          expect(second.current?.decision).toBe("open");
          expect(second.current?.requestId).not.toBe(first.current?.requestId);
        }),
      ),
      release(user, hostA, idOf(first)),
      expectReleased("the old id releases nothing", false),
      // A late link: a link request that still names the earlier reservation arrives now. It
      // is refused, and it leaves the reservation A holds as it is.
      linkWithReservation(user, hostA, first),
      Story.response("a link that names the old id is refused", expectReservationRefused),
      expectNothingProvisioned("the late link provisioned nothing", user, hostA, 0),
      reserve(user, hostA),
      Story.response("A still holds its second reservation", (res) =>
        expect(res.body).toEqual(second.current),
      ),
      // Another account that learned the id cannot release it either.
      release(stranger, hostA, idOf(second)),
      expectReleased("a stranger releases nothing", false),
      reserve(user, hostB),
      expectDecision("A's second reservation still holds", "closed"),

      // A reservation only stops other sign-ins. C's switch, turned on by hand, is not one.
      Story.User.link(user, hostC),
      // A's reservation was valid when C turned on, so A still turns on with it.
      linkWithReservation(user, hostA, second),
      expectLinkedWithTunnel("A links with the reservation it holds"),
      expectComputers("A and C are on", user, {
        [hostA.id]: "cloudflare_tunnel",
        [hostC.id]: "cloudflare_tunnel",
      }),
    );
  });

  it.effect("an expired reservation stops nobody and no longer turns its computer on", () => {
    const story = Story.make({ name: "reservation-expiry", startTime: START });
    const user = Story.User.ref("user_rsv_expiry");
    const alone = Story.User.ref("user_rsv_alone");
    const hostA = Story.Host.ref("env-rsv-expiry-a");
    const hostB = Story.Host.ref("env-rsv-expiry-b");
    const hostD = Story.Host.ref("env-rsv-expiry-d");
    const a: { current: Reservation | null } = { current: null };
    const b: { current: Reservation | null } = { current: null };
    const d: { current: Reservation | null } = { current: null };

    return story(
      Story.User.exists(user),
      Story.User.exists(alone),

      // A reserves and then takes longer than 15 minutes to install the tunnel program.
      reserve(user, hostA),
      remember("A reserves", a),
      reserve(alone, hostD),
      remember("D reserves on another account", d),
      Story.advance("14 minutes"),
      reserve(user, hostB),
      expectDecision("B signs in a minute before A's reservation ends", "closed"),
      Story.advance("1 minute"),
      Story.cron(),
      expectReservationRows("the cron pruned A's expired reservation", user, 0),

      reserve(user, hostB),
      remember("B signs in after A's reservation ended", b),
      linkWithReservation(user, hostB, b),
      expectLinkedWithTunnel("B turns on"),

      // A finishes the install and links with the id it still remembers.
      linkWithReservation(user, hostA, a),
      Story.response("A's link is refused with the reservation reason", expectReservationRefused),
      expectNothingProvisioned("the refused link provisioned nothing for A", user, hostA, 1),
      expectReservationRows("and left no reservation behind", user, 0),
      linkWithoutTunnel(user, hostA),
      expectComputers("A joined with remote control off", user, {
        [hostA.id]: "manual",
        [hostB.id]: "cloudflare_tunnel",
      }),

      // D's reservation expired too, but nobody took the place: D is still its account's first
      // computer, so its link turns on.
      linkWithReservation(alone, hostD, d),
      expectLinkedWithTunnel("D links late on an account with no other computer"),
      expectReservationRows("D's link left no reservation behind", alone, 0),
    );
  });
  it.effect(
    "a reservation that ends while its link is being made does not turn a second computer on",
    () => {
      const story = Story.make({ name: "reservation-expires-mid-link", startTime: START });
      const user = Story.User.ref("user_rsv_midlink");
      const hostA = Story.Host.ref("env-rsv-midlink-a");
      const hostB = Story.Host.ref("env-rsv-midlink-b");
      const a: { current: Reservation | null } = { current: null };

      return story(
        Story.User.exists(user),
        reserve(user, hostA),
        remember("A reserves", a),
        // A installs the tunnel program for almost the whole 15 minutes.
        Story.advance("898 seconds"),

        Story.do(
          "A's link is at Cloudflare when its reservation ends, and B takes the place",
          (state) =>
            Effect.gen(function* () {
              const atCloudflare = yield* Deferred.make<void>();
              const cloudflareAnswers = yield* Deferred.make<void>();
              let held = false;
              // Only A's tunnel creation waits; the reservation was still valid when the link began.
              state.ctx.cloudflare.onTunnelOp = (op) => {
                if (op !== "tunnel.create" || held) return undefined;
                held = true;
                return Deferred.succeed(atCloudflare, undefined).pipe(
                  Effect.andThen(Deferred.await(cloudflareAnswers)),
                );
              };
              const linkA = yield* Effect.forkChild(linkNamingNow(state, user, hostA, idOf(a)()));
              yield* Deferred.await(atCloudflare);

              // 12:15:01. A's reservation has ended while Cloudflare makes its tunnel.
              yield* TestClock.adjust("3 seconds");
              const reservedB = yield* reserveNow(state, user, hostB);
              expect((reservedB.body as Reservation).decision).toBe("open");
              const linkedB = yield* linkNamingNow(
                state,
                user,
                hostB,
                (reservedB.body as Reservation).requestId ?? "",
              );
              expect(linkedB.status).toBe(200);

              // A's tunnel is made, and its link reaches the commit with the place gone.
              yield* Deferred.succeed(cloudflareAnswers, undefined);
              expectReservationRefused(yield* Fiber.join(linkA));
            }),
        ),
        // Exactly one computer is on: B's tunnel is the only one left, and A has no link.
        expectNothingProvisioned("A's tunnel went with its refused link", user, hostA, 1),
        expectComputers("only B is on", user, { [hostB.id]: "cloudflare_tunnel" }),
        // No decision deletes an expired reservation: not B's reserve, and not the first check
        // of a link, which runs before anything is provisioned. The row waits for the prune.
        expectReservationRows("A's expired reservation is still stored", user, 1),
        linkWithReservation(user, hostA, a),
        Story.response("A's second link is refused before provisioning", expectReservationRefused),
        expectReservationRows("the refused link deleted nothing", user, 1),
        Story.cron(),
        expectReservationRows("the cron pruned it", user, 0),
        linkWithoutTunnel(user, hostA),
        expectComputers("A joined with remote control off", user, {
          [hostA.id]: "manual",
          [hostB.id]: "cloudflare_tunnel",
        }),
      );
    },
  );
  it.effect(
    "the cleanup of a refused link leaves the tunnel of a later attempt of the same computer",
    () => {
      const story = Story.make({ name: "reservation-cleanup-pin", startTime: START });
      const user = Story.User.ref("user_rsv_pin");
      const hostA = Story.Host.ref("env-rsv-pin-a");
      const claim = {
        userId: user.userId,
        environmentId: hostA.id,
        requestId: "rcr_0123456789abcdef",
      };
      let firstAttempt: RemoteControlReservations.LinkTunnel | null = null;
      let firstProvisioned: ManagedEndpointProvider.ManagedEndpointProvisioningResult | null = null;
      const withProvider = <A, E>(
        state: Story.StoryState,
        use: (
          provider: ManagedEndpointProvider.ManagedEndpointProvider["Service"],
        ) => Effect.Effect<A, E>,
      ) => state.ctx.run(Effect.flatMap(ManagedEndpointProvider.ManagedEndpointProvider, use));

      return story(
        Story.User.exists(user),
        // A is a member with remote control off, so a later turn-on finds a link and does not
        // start with the teardown that a computer without a link gets.
        linkWithoutTunnel(user, hostA),
        // The first attempt, up to the moment before its commit: its tunnel is made, and it
        // remembers the allocation as it left it.
        Story.do("A's first link attempt makes its tunnel", (state) =>
          withProvider(state, (provider) =>
            Effect.gen(function* () {
              const provisioned = yield* provider.provision({
                ...claim,
                origin: { localHttpHost: "127.0.0.1", localHttpPort: 3773 },
              });
              firstProvisioned = provisioned;
              firstAttempt = yield* RemoteControlReservations.captureLinkTunnel(provider, {
                claim,
                provisioned,
                linkHasTunnel: false,
              });
              expect(firstAttempt).not.toBeNull();
            }),
          ),
        ),
        Story.advance("1 second"),

        Story.do(
          "A links again, and the first attempt's cleanup runs while that link is at Cloudflare",
          (state) =>
            Effect.gen(function* () {
              const atCloudflare = yield* Deferred.make<void>();
              const cloudflareAnswers = yield* Deferred.make<void>();
              let held = false;
              // The second attempt has reserved the allocation, which moves its updatedAt and not
              // its generation, and now looks its tunnel up.
              state.ctx.cloudflare.onTunnelOp = (op) => {
                if (op !== "tunnel.list" || held) return undefined;
                held = true;
                return Deferred.succeed(atCloudflare, undefined).pipe(
                  Effect.andThen(Deferred.await(cloudflareAnswers)),
                );
              };
              yield* Story.User.startLink(user).run(state);
              const secondAttempt = yield* Effect.forkChild(
                Story.User.completeLink(user, hostA).run(state),
              );
              yield* Deferred.await(atCloudflare);

              // Had the first attempt read the allocation only now, it would not take it for its own.

              const lateRead = yield* withProvider(state, (provider) =>
                RemoteControlReservations.captureLinkTunnel(provider, {
                  claim,

                  provisioned: firstProvisioned,

                  linkHasTunnel: false,
                }),
              );

              expect(lateRead).toBeNull();

              // The first attempt is refused at commit now, and gives back what it made.
              yield* withProvider(state, (provider) =>
                RemoteControlReservations.withdrawRefusedLinkTunnel(provider, {
                  error: new RemoteControlReservations.RemoteControlReservationInvalid(claim),
                  tunnel: firstAttempt,
                }),
              );

              yield* Deferred.succeed(cloudflareAnswers, undefined);
              yield* Fiber.join(secondAttempt);
            }),
        ),
        expectLinkedWithTunnel("the second attempt links with the tunnel it found"),
        Story.expect("one live tunnel, the one the second attempt serves", (state) =>
          Effect.sync(() => {
            const live = Array.from(state.ctx.cloudflare.tunnels.values()).filter(
              (tunnel) => tunnel.deletedAt === null,
            );
            expect(live.map((tunnel) => tunnel.id)).toEqual([state.getLinkedHost(hostA).tunnelId]);
          }),
        ),
        expectComputers("A is on", user, { [hostA.id]: "cloudflare_tunnel" }),
      );
    },
  );
});
