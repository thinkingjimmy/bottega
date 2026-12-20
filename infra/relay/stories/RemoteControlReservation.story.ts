/**
 * [INPUT]: The real relay runtime, fake Cloudflare, and in-memory Postgres.
 * [OUTPUT]: Proves only the first computer of an account turns remote control on at sign-in: the reserve decision, the link that uses it, release, expiry, and a link without a reservation.
 * [POS]: Story coverage for Bottega Connect remote control reservations (infra/relay/src/bottega/remoteControlReservations.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import * as RelaySchema from "../src/bottega/schema.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-08-25T12:00:00.000Z";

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

const linkWithReservation = (
  user: Story.UserRef,
  host: Story.HostRef,
  reservation: { current: Reservation | null },
): ReadonlyArray<Story.StoryStep> => [
  Story.User.startLink(user),
  Story.ok(),
  Story.User.completeLink(user, host, { remoteControlReservationId: idOf(reservation) }),
];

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
      expect(ctx.cloudflare.tunnels.size).toBe(tunnels);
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

        Story.User.reserveRemoteControl(user, hostA),
        remember("A is the first computer", a),
        Story.expect("the reservation is open for 15 minutes", () =>
          Effect.sync(() => {
            expect(a.current?.decision).toBe("open");
            expect(a.current?.expiresAt).toBe("2026-08-25T12:15:00.000Z");
          }),
        ),
        // Asking again does not make a second reservation or move the expiry.
        Story.User.reserveRemoteControl(user, hostA),
        Story.response("A asks again and gets the same reservation", (res) =>
          expect(res.body).toEqual(a.current),
        ),
        // A reservation is not a tunnel: nothing exists at Cloudflare and the account lists nothing.
        expectNothingProvisioned("the reservation provisioned nothing", user, hostA, 0),

        linkWithReservation(user, hostA, a),
        expectLinkedWithTunnel("A links with its reservation and gets a tunnel"),
        expectReservationRows("the link used the reservation up", user, 0),

        Story.User.reserveRemoteControl(user, hostB),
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
        Effect.forEach(
          hosts,
          (host) =>
            state.http(
              "POST",
              `/v1/client/environment-links/${host.id}/remote-control-reservation`,
              { headers: { authorization: `Bearer ${state.ensureUser(user).sessionToken}` } },
            ),
          { concurrency: "unbounded" },
        ).pipe(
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

      Story.User.reserveRemoteControl(user, hostA),
      remember("A reserves", first),
      Story.User.reserveRemoteControl(user, hostB),
      expectDecision("B signs in while A holds the reservation", "closed"),

      // The user cancelled the install on A: A gives the place back, and B can take it.
      Story.User.releaseRemoteControlReservation(user, hostA, idOf(first)),
      expectReleased("A releases with its id", true),
      Story.User.reserveRemoteControl(user, hostB),
      remember("B reserves after the release", b),
      Story.expect("B's reservation is open", () =>
        Effect.sync(() => expect(b.current?.decision).toBe("open")),
      ),
      Story.User.releaseRemoteControlReservation(user, hostB, idOf(b)),
      expectReleased("B releases too", true),

      // A late release: A reserved again, and the release of its earlier reservation arrives now.
      Story.User.reserveRemoteControl(user, hostA),
      remember("A reserves again", second),
      Story.expect("the second reservation has its own id", () =>
        Effect.sync(() => {
          expect(second.current?.decision).toBe("open");
          expect(second.current?.requestId).not.toBe(first.current?.requestId);
        }),
      ),
      Story.User.releaseRemoteControlReservation(user, hostA, idOf(first)),
      expectReleased("the old id releases nothing", false),
      // Another account that learned the id cannot release it either.
      Story.User.releaseRemoteControlReservation(stranger, hostA, idOf(second)),
      expectReleased("a stranger releases nothing", false),
      Story.User.reserveRemoteControl(user, hostB),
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
      Story.User.reserveRemoteControl(user, hostA),
      remember("A reserves", a),
      Story.User.reserveRemoteControl(alone, hostD),
      remember("D reserves on another account", d),
      Story.advance("14 minutes"),
      Story.User.reserveRemoteControl(user, hostB),
      expectDecision("B signs in a minute before A's reservation ends", "closed"),
      Story.advance("1 minute"),
      Story.cron(),
      expectReservationRows("the cron pruned A's expired reservation", user, 0),

      Story.User.reserveRemoteControl(user, hostB),
      remember("B signs in after A's reservation ended", b),
      linkWithReservation(user, hostB, b),
      expectLinkedWithTunnel("B turns on"),

      // A finishes the install and links with the id it still remembers.
      linkWithReservation(user, hostA, a),
      Story.response("A's link is refused with the reservation reason", (res) => {
        expect(res.status).toBe(409);
        expect((res.body as any)._tag).toBe("RelayRemoteControlReservationInvalidError");
        expect((res.body as any).code).toBe("remote_control_reservation_invalid");
      }),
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
});
