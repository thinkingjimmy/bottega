/**
 * [INPUT]: The relay database, the account lock of ManagedTunnelLimits, the environment links, the managed endpoint provider, and secure random ids.
 * [OUTPUT]: RemoteControlReservations: reserve, release, the check a sign-in link passes before provisioning and again when it commits, the capture and the cleanup of the tunnel of a link refused at commit, the prune of expired rows, and what the client endpoints answer.
 * [POS]: Bottega Connect remote control: only the first computer of an account turns remote control on at sign-in, also when two sign in at once.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  RelayEnvironmentLinkFailedError,
  type RelayEnvironmentLinkRequest,
  RelayRemoteControlReservationInvalidError,
} from "@t3tools/contracts/relay";
import { and, eq, gt, isNull, lte, ne } from "drizzle-orm";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import type * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";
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
    operation: Schema.Literals(["reserve", "release", "check-link", "commit-link", "prune"]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Remote control reservation '${this.operation}' failed`;
  }
}

/** The link named a reservation that no longer holds, and the account's place is taken. */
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

/** A managed-tunnel link that names a reservation: the account, the computer, and the id it named. */
export interface RemoteControlLinkClaim {
  readonly userId: string;
  readonly environmentId: string;
  readonly requestId: string;
}

export class RemoteControlReservations extends Context.Service<
  RemoteControlReservations,
  {
    /**
     * "open" only when no other computer of the account has remote control on and none holds a
     * reservation. A still-valid reservation of the same computer is returned again. An account
     * never has more than one reservation.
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
     * The first of two checks, before anything is provisioned. It changes no reservation.
     * Null for a link that names no reservation: that link turns on as it always did.
     */
    readonly checkLink: (input: {
      readonly userId: string;
      readonly environmentId: string;
      readonly request: RelayEnvironmentLinkRequest;
    }) => Effect.Effect<
      RemoteControlLinkClaim | null,
      RemoteControlReservationInvalid | RemoteControlReservationPersistenceError
    >;
    /**
     * The second check, in the transaction that writes the link and under the account lock:
     * provisioning ran without the lock, so the reservation may have expired and the place may
     * be another computer's by now. A link that passes deletes its reservation; a link that
     * fails rolls its transaction back.
     */
    readonly commitLink: (
      claim: RemoteControlLinkClaim | null,
    ) => Effect.Effect<
      void,
      RemoteControlReservationInvalid | RemoteControlReservationPersistenceError
    >;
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
   * The account's state for one decision, under the account lock and without a write: expired
   * reservations are left out and wait for the prune. Reservations are read before links, so
   * a decision that misses a reservation its link just deleted sees that link.
   */
  const readAccount = Effect.fnUntraced(function* (input: {
    readonly userId: string;
    readonly environmentId: string;
  }) {
    yield* db.execute(accountLock(input.userId));
    const now = yield* DateTime.now;
    const nowIso = DateTime.formatIso(now);
    const reservations = yield* db
      .select({
        requestId: reservation.requestId,
        environmentId: reservation.environmentId,
        expiresAt: reservation.expiresAt,
      })
      .from(reservation)
      .where(and(eq(reservation.userId, input.userId), gt(reservation.expiresAt, nowIso)));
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
      nowIso,
      reservations,
      // Nobody holds a reservation, this computer included, and no other computer is on.
      free: reservations.length === 0 && otherComputerOn.length === 0,
    };
  });

  /**
   * One rule for both checks of a link. The link passes when the id it names is this
   * computer's live reservation. An id that is not (expired, released, or an earlier one of
   * this computer) passes only on a free account, where this computer is the first anyway;
   * it never touches a reservation that is live.
   */
  const admitLink = Effect.fnUntraced(function* (claim: RemoteControlLinkClaim) {
    const account = yield* readAccount(claim);
    const owned = account.reservations.some(
      (row) => row.requestId === claim.requestId && row.environmentId === claim.environmentId,
    );
    if (!owned && !account.free) {
      return yield* new RemoteControlReservationInvalid({
        userId: claim.userId,
        environmentId: claim.environmentId,
      });
    }
  });

  const linkError =
    (operation: RemoteControlReservationPersistenceError["operation"]) => (cause: unknown) =>
      isRemoteControlReservationInvalid(cause) ? cause : persistenceError(operation)(cause);

  return RemoteControlReservations.of({
    reserve: Effect.fn("relay.bottega.remote_control_reservations.reserve")(function* (input) {
      const decide = Effect.gen(function* () {
        const account = yield* readAccount(input);
        const own = account.reservations.find((row) => row.environmentId === input.environmentId);
        if (own !== undefined) {
          return { decision: "open", requestId: own.requestId, expiresAt: own.expiresAt } as const;
        }
        if (!account.free) return { decision: "closed" } as const;
        const requestId = `rcr_${Base64Url.encode(yield* random.randomBytes(16))}`;
        const expiresAt = DateTime.formatIso(
          DateTime.add(account.now, { minutes: RESERVATION_MINUTES }),
        );
        yield* db.insert(reservation).values({
          requestId,
          userId: input.userId,
          environmentId: input.environmentId,
          createdAt: account.nowIso,
          expiresAt,
        });
        return { decision: "open", requestId, expiresAt } as const;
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

    checkLink: Effect.fn("relay.bottega.remote_control_reservations.check_link")(function* (input) {
      const requestId = input.request.remoteControlReservationId;
      if (!input.request.managedTunnelsEnabled || requestId === undefined) return null;
      const claim = { userId: input.userId, environmentId: input.environmentId, requestId };
      yield* db.$client
        .withTransaction(admitLink(claim))
        .pipe(Effect.mapError(linkError("check-link")));
      return claim;
    }),

    commitLink: Effect.fn("relay.bottega.remote_control_reservations.commit_link")(
      function* (claim) {
        if (claim === null) return;
        yield* Effect.gen(function* () {
          yield* admitLink(claim);
          // The reservation goes with the link's commit: from here the link itself keeps the
          // account's other sign-ins off.
          yield* db
            .delete(reservation)
            .where(
              and(
                eq(reservation.requestId, claim.requestId),
                eq(reservation.userId, claim.userId),
                eq(reservation.environmentId, claim.environmentId),
              ),
            );
        }).pipe(Effect.mapError(linkError("commit-link")));
      },
    ),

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

/** What the link endpoints answer for this module's two failures. */
export const linkErrorCases = {
  RemoteControlReservationInvalid: (_error: RemoteControlReservationInvalid, traceId: string) =>
    new RelayRemoteControlReservationInvalidError({
      code: "remote_control_reservation_invalid",
      traceId,
    }),
  RemoteControlReservationPersistenceError: (
    _error: RemoteControlReservationPersistenceError,
    traceId: string,
  ) =>
    new RelayEnvironmentLinkFailedError({
      code: "environment_link_failed",
      reason: "link_persistence_failed",
      traceId,
    }),
} as const;

/** The reserve endpoint's answer. */
export const reserveForClient = (input: {
  readonly userId: string;
  readonly environmentId: string;
}) => RemoteControlReservations.use((reservations) => reservations.reserve(input));

/** The release endpoint's answer. */
export const releaseForClient = (input: {
  readonly userId: string;
  readonly environmentId: string;
  readonly requestId: string;
}) =>
  RemoteControlReservations.use((reservations) => reservations.release(input)).pipe(
    Effect.map((released) => ({ ok: released })),
  );

/** The allocation one link attempt provisioned, as that attempt left it. */
export type LinkTunnel = ManagedEndpointProvider.ManagedEndpointDeprovisionTarget;

/**
 * What a link refused at commit may take down, read right after provisioning. Null when the
 * computer's committed link serves the tunnel, and when another attempt touched the row
 * already: provisioning ends with one write that sets `readyAt` and `updatedAt` together.
 */
export const captureLinkTunnel = Effect.fn(
  "relay.bottega.remote_control_reservations.capture_link_tunnel",
)(function* (
  provider: ManagedEndpointProvider.ManagedEndpointProvider["Service"],
  input: {
    readonly claim: RemoteControlLinkClaim | null;
    readonly provisioned: ManagedEndpointProvider.ManagedEndpointProvisioningResult | null;
    readonly linkHasTunnel: boolean;
  },
) {
  const { claim, provisioned } = input;
  if (claim === null || provisioned === null || input.linkHasTunnel) return null;
  const allocation = yield* provider.prepareDeprovision(claim).pipe(
    Effect.catch((error) =>
      Effect.logWarning("Could not read the allocation a sign-in link provisioned", {
        environmentId: claim.environmentId,
        errorTag: error._tag,
      }).pipe(Effect.as(null)),
    ),
  );
  return allocation !== null &&
    allocation.tunnelId === provisioned.runtime.tunnelId &&
    allocation.updatedAt === allocation.readyAt
    ? allocation
    : null;
});

/**
 * Removes the tunnel of a link refused at commit, only as that attempt left it: the claim pins
 * the generation and `updatedAt`, which every provisioning write moves, so a later attempt of
 * the computer keeps its tunnel. A failure is logged; the next link reuses or removes the rest.
 */
export const withdrawRefusedLinkTunnel = Effect.fn(
  "relay.bottega.remote_control_reservations.withdraw_refused_link_tunnel",
)(function* (
  provider: ManagedEndpointProvider.ManagedEndpointProvider["Service"],
  input: { readonly error: unknown; readonly tunnel: LinkTunnel | null },
) {
  const { tunnel } = input;
  if (!isRemoteControlReservationInvalid(input.error) || tunnel === null) return;
  yield* provider
    .deprovision({
      userId: tunnel.userId,
      environmentId: tunnel.environmentId,
      target: tunnel,
      forceDisconnect: true,
      expectedUpdatedAt: tunnel.updatedAt,
    })
    .pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not remove the tunnel of a link refused for its reservation", {
          environmentId: tunnel.environmentId,
          errorTag: error._tag,
        }),
      ),
    );
});
