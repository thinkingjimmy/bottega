/**
 * [INPUT]: The relay database, the account lock of ManagedTunnelLimits, the environment links, and secure random ids.
 * [OUTPUT]: RemoteControlReservations: reserve, release, the hold a sign-in link takes and gives back, and the prune of expired rows.
 * [POS]: Bottega Connect remote control: only the first computer of an account turns remote control on at sign-in, also when two sign in at once.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RelayEnvironmentLinkRequest } from "@t3tools/contracts/relay";
import { and, eq, isNull, lte, ne } from "drizzle-orm";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import { accountLock } from "../environments/ManagedTunnelLimits.ts";
import { relayEnvironmentLinks } from "../persistence/schema.ts";
import { relayBottegaRemoteControlReservations } from "./schema.ts";

// Long enough to install the tunnel program on a slow connection; short enough that a computer
// that gave up without releasing does not keep the account's next sign-in off for long.
const RESERVATION_MINUTES = 15;

const reservation = relayBottegaRemoteControlReservations;

export class RemoteControlReservationPersistenceError extends Schema.TaggedError<RemoteControlReservationPersistenceError>()(
  "RemoteControlReservationPersistenceError",
  {
    operation: Schema.Literals(["reserve", "release", "hold-for-link", "consume", "prune"]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Remote control reservation '${this.operation}' failed`;
  }
}

/** The link named a reservation that no longer holds, and another computer took the place meanwhile. */
export class RemoteControlReservationInvalid extends Schema.TaggedError<RemoteControlReservationInvalid>()(
  "RemoteControlReservationInvalid",
  {
    userId: Schema.String,
    environmentId: Schema.String,
  },
) {
  override get message(): string {
    return `Remote control reservation of environment '${this.environmentId}' is no longer valid`;
  }
}

const isRemoteControlReservationInvalid = Schema.is(RemoteControlReservationInvalid);

export type RemoteControlReservationDecision =
  | { readonly decision: "open"; readonly requestId: string; readonly expiresAt: string }
  | { readonly decision: "closed" };

export class RemoteControlReservations extends Context.Service<
  RemoteControlReservations,
  {
    /**
     * "open" only when no other computer of the account has remote control on and none holds a
     * reservation. A still-valid reservation of the same computer is returned again.
     */
    readonly reserve: (input: {
      readonly userId: string;
      readonly environmentId: string;
    }) => Effect.Effect<RemoteControlReservationDecision, RemoteControlReservationPersistenceError>;
    /** False when no reservation has this id: a late release cannot drop a newer reservation. */
    readonly release: (input: {
      readonly userId: string;
      readonly environmentId: string;
      readonly requestId: string;
    }) => Effect.Effect<boolean, RemoteControlReservationPersistenceError>;
    /**
     * The check a managed-tunnel link that names a reservation passes before anything is
     * provisioned. Answers the id of the reservation that keeps the place until the link commits,
     * or null for a link that names none: that link turns on as it always did.
     */
    readonly holdForLink: (input: {
      readonly userId: string;
      readonly environmentId: string;
      readonly request: RelayEnvironmentLinkRequest;
    }) => Effect.Effect<
      string | null,
      RemoteControlReservationInvalid | RemoteControlReservationPersistenceError
    >;
    /** Runs in the transaction that writes the link, so the place is never free in between. */
    readonly consume: (
      hold: string | null,
    ) => Effect.Effect<void, RemoteControlReservationPersistenceError>;
    readonly pruneExpired: Effect.Effect<number, RemoteControlReservationPersistenceError>;
  }
>()("t3code-relay/bottega/remoteControlReservations") {}

const make = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  const random = yield* SecureRandom.SecureRandom;

  const persistenceError =
    (operation: RemoteControlReservationPersistenceError["operation"]) => (cause: unknown) =>
      new RemoteControlReservationPersistenceError({ operation, cause });

  /**
   * The account's state for one decision, read under the account lock. Reservations are read
   * before links: the link commit deletes its reservation and writes its link in one
   * transaction, so a decision that no longer sees the reservation sees the link.
   */
  const readAccount = Effect.fnUntraced(function* (input: {
    readonly userId: string;
    readonly environmentId: string;
  }) {
    yield* db.execute(accountLock(input.userId));
    const now = yield* DateTime.now;
    const nowIso = DateTime.formatIso(now);
    yield* db
      .delete(reservation)
      .where(and(eq(reservation.userId, input.userId), lte(reservation.expiresAt, nowIso)));
    const valid = yield* db
      .select({
        requestId: reservation.requestId,
        environmentId: reservation.environmentId,
        expiresAt: reservation.expiresAt,
      })
      .from(reservation)
      .where(eq(reservation.userId, input.userId));
    // On means a committed link with a tunnel; a computer that sleeps still counts.
    const otherComputerOn = yield* db
      .select({ environmentId: relayEnvironmentLinks.environmentId })
      .from(relayEnvironmentLinks)
      .where(
        and(
          eq(relayEnvironmentLinks.userId, input.userId),
          ne(relayEnvironmentLinks.environmentId, input.environmentId),
          isNull(relayEnvironmentLinks.revokedAt),
          eq(relayEnvironmentLinks.managedTunnelsEnabled, true),
        ),
      )
      .limit(1);
    return {
      now,
      own: valid.filter((row) => row.environmentId === input.environmentId),
      taken:
        otherComputerOn.length > 0 ||
        valid.some((row) => row.environmentId !== input.environmentId),
    };
  });

  /**
   * Replaces the computer's reservations with one under `requestId`. The caller holds the
   * account lock. Null when the id is another account's: ids are unique across accounts.
   */
  const insertReservation = Effect.fnUntraced(function* (input: {
    readonly userId: string;
    readonly environmentId: string;
    readonly requestId: string;
    readonly now: DateTime.Utc;
  }) {
    const expiresAt = DateTime.formatIso(DateTime.add(input.now, { minutes: RESERVATION_MINUTES }));
    yield* db
      .delete(reservation)
      .where(
        and(
          eq(reservation.userId, input.userId),
          eq(reservation.environmentId, input.environmentId),
        ),
      );
    const inserted = yield* db
      .insert(reservation)
      .values({
        requestId: input.requestId,
        userId: input.userId,
        environmentId: input.environmentId,
        createdAt: DateTime.formatIso(input.now),
        expiresAt,
      })
      .onConflictDoNothing()
      .returning({ requestId: reservation.requestId });
    return inserted.length > 0 ? { requestId: input.requestId, expiresAt } : null;
  });

  return RemoteControlReservations.of({
    reserve: Effect.fn("relay.bottega.remote_control_reservations.reserve")(function* (input) {
      const decide = Effect.gen(function* () {
        const account = yield* readAccount(input);
        const own = account.own[0];
        if (own !== undefined) {
          return { decision: "open", requestId: own.requestId, expiresAt: own.expiresAt } as const;
        }
        if (account.taken) return { decision: "closed" } as const;
        const requestId = `rcr_${Base64Url.encode(yield* random.randomBytes(16))}`;
        const created = yield* insertReservation({ ...input, requestId, now: account.now });
        // 128 random bits do not collide; a closed answer is the safe one if they ever do.
        return created === null
          ? ({ decision: "closed" } as const)
          : ({ decision: "open", ...created } as const);
      });
      return yield* db.$client
        .withTransaction(decide)
        .pipe(Effect.mapError(persistenceError("reserve")));
    }),

    release: Effect.fn("relay.bottega.remote_control_reservations.release")(function* (input) {
      const released = yield* db
        .delete(reservation)
        .where(
          and(
            eq(reservation.requestId, input.requestId),
            eq(reservation.userId, input.userId),
            eq(reservation.environmentId, input.environmentId),
          ),
        )
        .returning({ requestId: reservation.requestId })
        .pipe(Effect.mapError(persistenceError("release")));
      return released.length > 0;
    }),

    holdForLink: Effect.fn("relay.bottega.remote_control_reservations.hold_for_link")(
      function* (input) {
        const requestId = input.request.remoteControlReservationId;
        if (!input.request.managedTunnelsEnabled || requestId === undefined) return null;
        const hold = Effect.gen(function* () {
          const account = yield* readAccount(input);
          if (account.own.some((row) => row.requestId === requestId)) return requestId;
          // The reservation is gone. When nobody took the place, this computer is still the
          // account's first: the same id reserves again, so the place stays taken while the
          // tunnel is made and the client can still release it by the id it knows.
          const renewed = account.taken
            ? null
            : yield* insertReservation({ ...input, requestId, now: account.now });
          if (renewed === null) {
            return yield* new RemoteControlReservationInvalid({
              userId: input.userId,
              environmentId: input.environmentId,
            });
          }
          return requestId;
        });
        return yield* db.$client
          .withTransaction(hold)
          .pipe(
            Effect.mapError((cause) =>
              isRemoteControlReservationInvalid(cause)
                ? cause
                : persistenceError("hold-for-link")(cause),
            ),
          );
      },
    ),

    consume: Effect.fn("relay.bottega.remote_control_reservations.consume")(function* (hold) {
      if (hold === null) return;
      yield* db
        .delete(reservation)
        .where(eq(reservation.requestId, hold))
        .pipe(Effect.mapError(persistenceError("consume")));
    }),

    pruneExpired: Effect.gen(function* () {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const pruned = yield* db
        .delete(reservation)
        .where(lte(reservation.expiresAt, nowIso))
        .returning({ requestId: reservation.requestId })
        .pipe(Effect.mapError(persistenceError("prune")));
      return pruned.length;
    }).pipe(Effect.withSpan("relay.bottega.remote_control_reservations.prune_expired")),
  });
});

export const layer = Layer.effect(RemoteControlReservations, make);
