import { and, count, eq, exists, gt, gte, isNotNull, isNull, ne, not, or, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlError from "effect/sql/SqlError";
import { DEFAULT_MANAGED_TUNNEL_LIMIT, T3CHAT_PLAN_TUNNEL_LIMITS } from "@t3tools/contracts/relay";

// bottega: with billing on, the account's plan decides instead of this module.
import * as Billing from "../bottega/billing/Billing.ts";
// bottega: the two computers of an unconfirmed swap hold one place.
import { holdsOwnPlace } from "../bottega/remoteControlSwapPlaces.ts";
import * as RelayDb from "../db.ts";
import {
  relayEnvironmentLinks,
  relayManagedEndpointAllocations,
  relayManagedTunnelLimits,
} from "../persistence/schema.ts";
import * as T3ChatAccounts from "../t3chat/T3ChatAccounts.ts";

// Reserve-to-tunnel takes two Cloudflare calls capped at 8 seconds each; a reservation older than this was abandoned.
const MANAGED_TUNNEL_PENDING_WINDOW_MINUTES = 15;

export class ManagedTunnelLimitPersistenceError extends Schema.TaggedError<ManagedTunnelLimitPersistenceError>()(
  "ManagedTunnelLimitPersistenceError",
  {
    operation: Schema.Literals(["transaction", "lock-user", "load-limit", "count-tunnels"]),
    userId: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Managed tunnel limit '${this.operation}' failed for user '${this.userId}'`;
  }
}

export class ManagedTunnelLimitExceeded extends Schema.TaggedError<ManagedTunnelLimitExceeded>()(
  "ManagedTunnelLimitExceeded",
  {
    userId: Schema.String,
    environmentId: Schema.String,
    maxTunnels: Schema.Number,
    activeTunnels: Schema.Number,
  },
) {
  override get message(): string {
    return `Managed tunnel limit reached for user '${this.userId}': ${this.activeTunnels} of ${this.maxTunnels} tunnels in use`;
  }
}

const allocation = relayManagedEndpointAllocations;

// bottega: one lock per account, shared with the remote control reservation decision.
export const accountLock = (userId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`managed-tunnel-limit:${userId}`}, 0))`;

const withdrawnLink = (since: typeof allocation.updatedAt) =>
  exists(
    new QueryBuilder()
      .select({ userId: relayEnvironmentLinks.userId })
      .from(relayEnvironmentLinks)
      .where(
        and(
          eq(relayEnvironmentLinks.userId, allocation.userId),
          eq(relayEnvironmentLinks.environmentId, allocation.environmentId),
          or(
            isNotNull(relayEnvironmentLinks.revokedAt),
            eq(relayEnvironmentLinks.managedTunnelsEnabled, false),
          ),
          gte(relayEnvironmentLinks.updatedAt, since),
        ),
      ),
  );

// Counts allocations, not links: a link is written only after its tunnel exists.
// `environment` is `ne` for the user's other environments or `eq` for this one, which relinks without counting itself.
// updatedAt moves only on provisioning writes and release, never on teardown claims, so a link
// withdrawn at or after it means cleanup is owed; an older withdrawal means a relink that never finished.
export const countedAllocations = (input: {
  readonly userId: string;
  readonly environmentId: string;
  readonly pendingCutoff: string;
  readonly environment: typeof eq;
  // bottega: a link that names its live swap shares the place of the computer it replaces.
  readonly swapRequestId?: string | undefined;
}) =>
  and(
    eq(allocation.userId, input.userId),
    input.environment(allocation.environmentId, input.environmentId),
    // bottega: the new computer of an unconfirmed swap holds no place of its own.
    holdsOwnPlace(input),
    or(
      // Reserved but not yet holding a tunnel. Release writes updatedAt = tunnelReleasedAt and
      // a relink reserves before rewriting its link, so only a newer reservation counts here.
      and(
        gt(allocation.updatedAt, input.pendingCutoff),
        or(
          isNull(allocation.tunnelReleasedAt),
          gt(allocation.updatedAt, allocation.tunnelReleasedAt),
        ),
        not(withdrawnLink(allocation.updatedAt)),
      ),
      and(
        isNotNull(allocation.tunnelId),
        isNull(allocation.tunnelReleasedAt),
        not(withdrawnLink(allocation.updatedAt)),
      ),
    ),
  );

interface CapacityInput {
  readonly userId: string;
  readonly environmentId: string;
  // bottega: see countedAllocations.
  readonly swapRequestId?: string | undefined;
  // bottega: false when a link asks again at its commit. What the attempt provisioned a
  // moment ago is then not a place the computer already held.
  readonly ownAllocationHoldsPlace?: boolean | undefined;
}

export class ManagedTunnelLimits extends Context.Service<
  ManagedTunnelLimits,
  {
    /** Runs `reserve` only while the user is under their limit, serialized per user in one transaction. */
    readonly withCapacity: <A, E, R>(
      input: CapacityInput,
      reserve: Effect.Effect<A, E, R>,
    ) => Effect.Effect<
      A,
      // bottega: the two refusals of a plan, only with billing on.
      E | ManagedTunnelLimitExceeded | ManagedTunnelLimitPersistenceError | Billing.PlanRefusal,
      R
    >;
    /** The user's manual cap, which replaces the default and any Bottega account plan cap. */
    readonly getOverride: (input: {
      readonly userId: string;
    }) => Effect.Effect<number | null, ManagedTunnelLimitPersistenceError>;
  }
>()("t3code-relay/environments/ManagedTunnelLimits") {}

const make = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  const t3Chat = yield* T3ChatAccounts.T3ChatAccounts;
  // bottega: see withCapacity.
  const billing = yield* Billing.Billing;

  // Asked only at the cap, so most links never call Bottega account. Any failure keeps the lower cap.
  const t3ChatTunnelLimit = (userId: string) =>
    t3Chat.getLink({ userId }).pipe(
      Effect.map((link) =>
        link && link.plan !== "free" ? T3CHAT_PLAN_TUNNEL_LIMITS[link.plan] : 0,
      ),
      Effect.catch((error) =>
        Effect.logWarning("Bottega account plan check failed", {
          userId,
          error: error.message,
        }).pipe(Effect.as(0)),
      ),
    );

  const loadOverride = (userId: string) =>
    db
      .select({ maxTunnels: relayManagedTunnelLimits.maxTunnels })
      .from(relayManagedTunnelLimits)
      .where(eq(relayManagedTunnelLimits.userId, userId))
      .limit(1)
      .pipe(
        Effect.map((rows) => rows[0]?.maxTunnels ?? null),
        Effect.mapError(
          (cause) =>
            new ManagedTunnelLimitPersistenceError({ operation: "load-limit", userId, cause }),
        ),
      );

  return ManagedTunnelLimits.of({
    getOverride: Effect.fn("relay.managed_tunnel_limits.get_override")(function* (input) {
      return yield* loadOverride(input.userId);
    }),
    withCapacity: Effect.fn("relay.managed_tunnel_limits.with_capacity")(function* <A, E, R>(
      input: CapacityInput,
      reserve: Effect.Effect<A, E, R>,
    ): Effect.fn.Return<
      A,
      // bottega: see the service.
      E | ManagedTunnelLimitExceeded | ManagedTunnelLimitPersistenceError | Billing.PlanRefusal,
      R
    > {
      // bottega: with billing on, the account's plan decides in Bottega's module, which counts
      // the computers that are on and asks the billing service outside any transaction. Null
      // means billing is off: everything below runs exactly as before.
      const byPlan = billing.withCapacity(input, reserve, {
        lock: accountLock(input.userId),
        exceeded: (limit) =>
          new ManagedTunnelLimitExceeded({
            userId: input.userId,
            environmentId: input.environmentId,
            ...limit,
          }),
        persistence: (cause) =>
          new ManagedTunnelLimitPersistenceError({
            operation: "transaction",
            userId: input.userId,
            cause,
          }),
      });
      if (byPlan !== null) return yield* byPlan;
      const checkAndReserve = Effect.gen(function* () {
        // Held until commit, so the count below sees every reservation that took the lock first.
        yield* db
          .execute(
            // bottega: the statement is exported above, so both users take one lock.
            accountLock(input.userId),
          )
          .pipe(
            Effect.mapError(
              (cause) =>
                new ManagedTunnelLimitPersistenceError({
                  operation: "lock-user",
                  userId: input.userId,
                  cause,
                }),
            ),
          );

        const override = yield* loadOverride(input.userId);
        const baseMaxTunnels = override ?? DEFAULT_MANAGED_TUNNEL_LIMIT;

        const pendingCutoff = DateTime.formatIso(
          DateTime.subtract(yield* DateTime.now, {
            minutes: MANAGED_TUNNEL_PENDING_WINDOW_MINUTES,
          }),
        );
        const countSlots = (environment: typeof eq) =>
          db
            .select({ slots: count() })
            .from(allocation)
            .where(countedAllocations({ ...input, pendingCutoff, environment }))
            .pipe(
              Effect.map((rows) => rows[0]?.slots ?? 0),
              Effect.mapError(
                (cause) =>
                  new ManagedTunnelLimitPersistenceError({
                    operation: "count-tunnels",
                    userId: input.userId,
                    cause,
                  }),
              ),
            );
        const activeTunnels = yield* countSlots(ne);
        if (activeTunnels < baseMaxTunnels) return yield* reserve;

        // An environment that already holds a counted slot relinks without asking Bottega account,
        // so a downgrade or a Bottega account outage only blocks new environments.
        // bottega: not at a link's commit, see CapacityInput.
        if (input.ownAllocationHoldsPlace !== false && (yield* countSlots(eq)) > 0) {
          return yield* reserve;
        }

        // A manual override is the exact cap; a Bottega account plan raises only the default.
        // Runs under the user lock, bounded by the Bottega account request timeout.
        const maxTunnels =
          t3Chat.available && override === null
            ? Math.max(baseMaxTunnels, yield* t3ChatTunnelLimit(input.userId))
            : baseMaxTunnels;
        if (activeTunnels >= maxTunnels) {
          return yield* new ManagedTunnelLimitExceeded({
            userId: input.userId,
            environmentId: input.environmentId,
            maxTunnels,
            activeTunnels,
          });
        }
        return yield* reserve;
      });

      // Statements inside map their own SqlErrors, so any left here come from opening or committing the transaction.
      return yield* db.$client.withTransaction(checkAndReserve).pipe(
        Effect.mapError((cause) =>
          SqlError.isSqlError(cause)
            ? new ManagedTunnelLimitPersistenceError({
                operation: "transaction",
                userId: input.userId,
                cause,
              })
            : cause,
        ),
      );
    }),
  });
});

export const layer = Layer.effect(ManagedTunnelLimits, make);
