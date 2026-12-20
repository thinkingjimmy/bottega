/**
 * [INPUT]: The relay database, the account lock and the capacity check of ManagedTunnelLimits, the two halves of a turn-off in remoteControl.ts, the cleanup queue, and secure random ids.
 * [OUTPUT]: RemoteControlSwaps (prepare, the two checks of a link, and what a connection and the account's listing read), confirmSwap, cancelSwap, finishExpiredSwaps, the cleanup of a link refused at commit, and what the endpoints answer.
 * [POS]: Bottega Connect "switch to this computer": on a full account a computer takes the place of another one, and the old one stays usable until the new one confirmed that its tunnel is connected.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type RelayClientEnvironmentRecord,
  type RelayEnvironmentLinkRequest,
  RelayInternalError,
  RelayRemoteControlSwapInvalidError,
  RelayRemoteControlSwapNotFullError,
  RelayRemoteControlSwapPendingError,
  RelayRemoteControlSwapReplacedNotOnError,
} from "@t3tools/contracts/relay";
import { and, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import * as EnvironmentLinks from "../environments/EnvironmentLinks.ts";
import type * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";
import * as ManagedTunnelLimits from "../environments/ManagedTunnelLimits.ts";
import { relayEnvironmentLinks, relayManagedEndpointAllocations } from "../persistence/schema.ts";
import {
  commitRemoteControlOff,
  finishRemoteControlOff,
  type RemoteControlOffCommit,
} from "./remoteControl.ts";
import {
  REMOTE_CONTROL_CLEANUP_DELAY_SECONDS,
  RemoteControlCleanupQueueSender,
} from "./remoteControlCleanupQueue.ts";
import { withdrawLinkTunnel } from "./remoteControlReservations.ts";
import { relayBottegaRemoteControlSwaps } from "./schema.ts";

// Long enough for the new computer to start its tunnel on a slow connection; short enough that
// a computer that gave up does not keep the account's other computers from switching for long.
const SWAP_MINUTES = 15;
// How long a confirmed swap still answers a repeated confirmation.
const CONFIRMED_MINUTES = 15;
const EXPIRED_BATCH_SIZE = 100;
// No environment has this id, so the capacity check counts every computer of the account.
const A_NEW_COMPUTER = "";

const swap = relayBottegaRemoteControlSwaps;
const link = relayEnvironmentLinks;

type Owner = { readonly userId: string; readonly environmentId: string };

export class RemoteControlSwapPersistenceError extends Schema.TaggedError<RemoteControlSwapPersistenceError>()(
  "RemoteControlSwapPersistenceError",
  {
    operation: Schema.Literals([
      "prepare",
      "check-link",
      "commit-link",
      "read",
      "confirm",
      "cancel",
      "finish-expired",
    ]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Remote control swap '${this.operation}' failed`;
  }
}

/** The account has room for the computer, so there is nothing to replace. */
export class RemoteControlSwapNotFull extends Schema.TaggedError<RemoteControlSwapNotFull>()(
  "RemoteControlSwapNotFull",
  { userId: Schema.String, environmentId: Schema.String },
) {
  override get message(): string {
    return `The account has room for environment '${this.environmentId}'`;
  }
}

/** The computer to replace does not have remote control on in this account. */
export class RemoteControlSwapReplacedNotOn extends Schema.TaggedError<RemoteControlSwapReplacedNotOn>()(
  "RemoteControlSwapReplacedNotOn",
  { userId: Schema.String, replacedEnvironmentId: Schema.String },
) {
  override get message(): string {
    return `Remote control is not on for environment '${this.replacedEnvironmentId}'`;
  }
}

/** One of the two computers is part of another computer's swap. */
export class RemoteControlSwapPending extends Schema.TaggedError<RemoteControlSwapPending>()(
  "RemoteControlSwapPending",
  { userId: Schema.String, environmentId: Schema.String },
) {
  override get message(): string {
    return `Another remote control swap blocks the swap of environment '${this.environmentId}'`;
  }
}

/** The swap that a link or a confirmation named does not hold. */
export class RemoteControlSwapInvalid extends Schema.TaggedError<RemoteControlSwapInvalid>()(
  "RemoteControlSwapInvalid",
  { userId: Schema.String, environmentId: Schema.String },
) {
  override get message(): string {
    return `The remote control swap of environment '${this.environmentId}' is no longer valid`;
  }
}

const isRemoteControlSwapInvalid = Schema.is(RemoteControlSwapInvalid);

/** A managed-tunnel link that names a swap: the account, the new computer, and the id it named. */
export interface RemoteControlSwapLinkClaim extends Owner {
  readonly requestId: string;
}

export class RemoteControlSwaps extends Context.Service<
  RemoteControlSwaps,
  {
    /**
     * Records a pending swap when the computer to replace is on, the account is full without
     * the swap, and neither computer is part of another computer's swap. The same two
     * computers get their pending swap again; an earlier swap of the new computer is replaced.
     */
    readonly prepare: (
      input: Owner & { readonly replacedEnvironmentId: string },
    ) => Effect.Effect<
      { readonly requestId: string; readonly expiresAt: string },
      | RemoteControlSwapNotFull
      | RemoteControlSwapReplacedNotOn
      | RemoteControlSwapPending
      | RemoteControlSwapPersistenceError
    >;
    /**
     * The first of two checks, before anything is provisioned. Null for a link that names no
     * swap. A link of a computer that does not name its own unconfirmed swap ends that swap
     * first, so the link passes the account's limit on its own or not at all.
     */
    readonly checkLink: (
      input: Owner & { readonly request: RelayEnvironmentLinkRequest },
    ) => Effect.Effect<
      RemoteControlSwapLinkClaim | null,
      RemoteControlSwapInvalid | RemoteControlSwapPersistenceError
    >;
    /**
     * The second check, in the transaction that writes the link and under the account lock:
     * provisioning ran without the lock, so the swap may have expired or been cancelled. The
     * swap stays pending; only the computer's confirmation ends it.
     */
    readonly commitLink: (
      claim: RemoteControlSwapLinkClaim | null,
    ) => Effect.Effect<void, RemoteControlSwapInvalid | RemoteControlSwapPersistenceError>;
    /** True for the new computer of a swap that is not confirmed: nobody connects to it yet. */
    readonly isUnconfirmed: (
      owner: Owner,
    ) => Effect.Effect<boolean, RemoteControlSwapPersistenceError>;
    /** The account's computers that wait for their confirmation. */
    readonly unconfirmedOf: (
      userId: string,
    ) => Effect.Effect<ReadonlySet<string>, RemoteControlSwapPersistenceError>;
  }
>()("t3code-relay/bottega/remoteControlSwaps") {}

const persistenceError =
  (operation: RemoteControlSwapPersistenceError["operation"]) => (cause: unknown) =>
    new RemoteControlSwapPersistenceError({ operation, cause });

const ownedBy = (owner: Owner) =>
  and(eq(link.userId, owner.userId), eq(link.environmentId, owner.environmentId));

/**
 * Takes back what a swap gave its new computer, for a caller that owns the transaction and
 * holds the account lock: a link that is on goes off the way a turn-off commits it, and a link
 * that never got its tunnel is touched, so the allocation the swap left reads as withdrawn to
 * the account's count. The result names what `finishRemoteControlOff` still has to do.
 */
const withdrawNewComputer = Effect.fnUntraced(function* (owner: Owner) {
  const db = yield* RelayDb.RelayDb;
  const turnedOff = yield* commitRemoteControlOff(owner);
  if (turnedOff !== null) return turnedOff;
  const allocations = yield* db
    .select({ updatedAt: relayManagedEndpointAllocations.updatedAt })
    .from(relayManagedEndpointAllocations)
    .where(
      and(
        eq(relayManagedEndpointAllocations.userId, owner.userId),
        eq(relayManagedEndpointAllocations.environmentId, owner.environmentId),
      ),
    )
    .limit(1);
  yield* db
    .update(link)
    .set({ updatedAt: DateTime.formatIso(yield* DateTime.now) })
    .where(and(ownedBy(owner), isNull(link.revokedAt)));
  return {
    httpBaseUrl: null,
    allocationUpdatedAt: allocations[0]?.updatedAt ?? null,
  } satisfies RemoteControlOffCommit;
});

const make = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  const random = yield* SecureRandom.SecureRandom;
  const tunnelLimits = yield* ManagedTunnelLimits.ManagedTunnelLimits;
  const cleanupQueue = yield* RemoteControlCleanupQueueSender;
  const withDb = Effect.provideService(RelayDb.RelayDb, db);

  const unconfirmedSwaps = (userId: string) =>
    db
      .select()
      .from(swap)
      .where(and(eq(swap.userId, userId), isNull(swap.confirmedAt)));

  const keepTyped =
    <E extends { readonly _tag: string }>(
      operation: RemoteControlSwapPersistenceError["operation"],
      isTyped: (cause: unknown) => cause is E,
    ) =>
    (cause: unknown) =>
      isTyped(cause) ? cause : persistenceError(operation)(cause);

  const isPrepareRefusal = Schema.is(
    Schema.Union([
      RemoteControlSwapNotFull,
      RemoteControlSwapReplacedNotOn,
      RemoteControlSwapPending,
    ]),
  );

  return RemoteControlSwaps.of({
    prepare: Effect.fn("relay.bottega.remote_control_swaps.prepare")(function* (input) {
      const { userId, environmentId, replacedEnvironmentId } = input;
      const decide = Effect.gen(function* () {
        yield* db.execute(ManagedTunnelLimits.accountLock(userId));
        const now = yield* DateTime.now;
        const nowIso = DateTime.formatIso(now);
        const unconfirmed = yield* unconfirmedSwaps(userId);
        const live = unconfirmed.filter((row) => row.expiresAt > nowIso);
        const same = live.find(
          (row) =>
            row.environmentId === environmentId &&
            row.replacedEnvironmentId === replacedEnvironmentId,
        );
        if (same !== undefined) return { requestId: same.requestId, expiresAt: same.expiresAt };

        const others = live.filter((row) => row.environmentId !== environmentId);
        if (
          others.some(
            (row) =>
              row.environmentId === replacedEnvironmentId ||
              row.replacedEnvironmentId === replacedEnvironmentId ||
              row.replacedEnvironmentId === environmentId,
          )
        ) {
          return yield* new RemoteControlSwapPending({ userId, environmentId });
        }

        // On means a committed link with a tunnel. The new computer of an unconfirmed swap
        // has such a link too, but nothing committed it yet.
        const on = yield* db
          .select({ environmentId: link.environmentId })
          .from(link)
          .where(
            and(
              eq(link.userId, userId),
              inArray(link.environmentId, [environmentId, replacedEnvironmentId]),
              isNull(link.revokedAt),
              eq(link.managedTunnelsEnabled, true),
            ),
          );
        const isOn = (id: string) =>
          on.some((row) => row.environmentId === id) &&
          !unconfirmed.some((row) => row.environmentId === id);
        if (environmentId === replacedEnvironmentId || !isOn(replacedEnvironmentId)) {
          return yield* new RemoteControlSwapReplacedNotOn({ userId, replacedEnvironmentId });
        }
        if (isOn(environmentId)) {
          return yield* new RemoteControlSwapNotFull({ userId, environmentId });
        }
        // One rule for "full": the check a new computer's link would meet. It runs while the
        // computer's earlier swap is still recorded, so that swap's tunnel does not count.
        const full = yield* tunnelLimits
          .withCapacity({ userId, environmentId: A_NEW_COMPUTER }, Effect.succeed(false))
          .pipe(
            Effect.catchTags({
              ManagedTunnelLimitExceeded: () => Effect.succeed(true),
            }),
          );
        if (!full) return yield* new RemoteControlSwapNotFull({ userId, environmentId });

        yield* db
          .delete(swap)
          .where(
            and(
              eq(swap.userId, userId),
              eq(swap.environmentId, environmentId),
              isNull(swap.confirmedAt),
            ),
          );
        const requestId = `rcs_${Base64Url.encode(yield* random.randomBytes(16))}`;
        const expiresAt = DateTime.formatIso(DateTime.add(now, { minutes: SWAP_MINUTES }));
        yield* db.insert(swap).values({
          requestId,
          userId,
          environmentId,
          replacedEnvironmentId,
          createdAt: nowIso,
          expiresAt,
        });
        return { requestId, expiresAt };
      });
      return yield* db.$client
        .withTransaction(decide)
        .pipe(Effect.mapError(keepTyped("prepare", isPrepareRefusal)));
    }),

    checkLink: Effect.fn("relay.bottega.remote_control_swaps.check_link")(function* (input) {
      const { userId, environmentId, request } = input;
      const owner = { userId, environmentId };
      const named = request.managedTunnelsEnabled ? request.remoteControlSwapId : undefined;
      const ownSwaps = and(
        eq(swap.userId, userId),
        eq(swap.environmentId, environmentId),
        isNull(swap.confirmedAt),
      );
      // Most links belong to no swap: they pay one read and take no lock.
      const mayHaveSwap = yield* db
        .select({ requestId: swap.requestId })
        .from(swap)
        .where(ownSwaps)
        .limit(1)
        .pipe(Effect.mapError(persistenceError("check-link")));
      if (mayHaveSwap.length === 0) {
        if (named === undefined) return null;
        return yield* new RemoteControlSwapInvalid(owner);
      }

      const decide = Effect.gen(function* () {
        yield* db.execute(ManagedTunnelLimits.accountLock(userId));
        const nowIso = DateTime.formatIso(yield* DateTime.now);
        const own = yield* db.select().from(swap).where(ownSwaps);
        const claimed = own.find((row) => row.requestId === named);
        if (claimed !== undefined) return { valid: claimed.expiresAt > nowIso, ended: null };
        if (own.length === 0) return { valid: false, ended: null };
        yield* db.delete(swap).where(ownSwaps);
        return {
          valid: false,
          // A link without a tunnel turns the computer off by itself.
          ended: request.managedTunnelsEnabled
            ? yield* withdrawNewComputer(owner).pipe(withDb)
            : null,
        };
      });
      const decision = yield* db.$client
        .withTransaction(decide)
        .pipe(Effect.mapError(persistenceError("check-link")));
      const pin = decision.ended?.allocationUpdatedAt ?? null;
      if (pin !== null) {
        // The link that follows provisions under a new pin, or is refused and leaves this
        // job the tunnel. A queue that refuses the job leaves the tunnel to the next link.
        yield* cleanupQueue
          .send(
            { kind: "remote_control_off", ...owner, allocationUpdatedAt: pin },
            { delaySeconds: REMOTE_CONTROL_CLEANUP_DELAY_SECONDS },
          )
          .pipe(
            Effect.catch(() =>
              Effect.logWarning("Could not queue the cleanup of an ended remote control swap", {
                environmentId,
              }),
            ),
          );
      }
      if (named === undefined) return null;
      if (!decision.valid) return yield* new RemoteControlSwapInvalid(owner);
      return { ...owner, requestId: named };
    }),

    commitLink: Effect.fn("relay.bottega.remote_control_swaps.commit_link")(function* (claim) {
      if (claim === null) return;
      yield* Effect.gen(function* () {
        yield* db.execute(ManagedTunnelLimits.accountLock(claim.userId));
        const nowIso = DateTime.formatIso(yield* DateTime.now);
        const rows = yield* db
          .select({ expiresAt: swap.expiresAt })
          .from(swap)
          .where(
            and(
              eq(swap.requestId, claim.requestId),
              eq(swap.userId, claim.userId),
              eq(swap.environmentId, claim.environmentId),
              isNull(swap.confirmedAt),
            ),
          )
          .limit(1);
        const pending = rows[0];
        if (pending === undefined || pending.expiresAt <= nowIso) {
          return yield* new RemoteControlSwapInvalid({
            userId: claim.userId,
            environmentId: claim.environmentId,
          });
        }
      }).pipe(Effect.mapError(keepTyped("commit-link", isRemoteControlSwapInvalid)));
    }),

    isUnconfirmed: Effect.fn("relay.bottega.remote_control_swaps.is_unconfirmed")(
      function* (owner) {
        const rows = yield* db
          .select({ requestId: swap.requestId })
          .from(swap)
          .where(
            and(
              eq(swap.userId, owner.userId),
              eq(swap.environmentId, owner.environmentId),
              isNull(swap.confirmedAt),
            ),
          )
          .limit(1)
          .pipe(Effect.mapError(persistenceError("read")));
        return rows.length > 0;
      },
    ),

    unconfirmedOf: Effect.fn("relay.bottega.remote_control_swaps.unconfirmed_of")(
      function* (userId) {
        const rows = yield* db
          .select({ environmentId: swap.environmentId })
          .from(swap)
          .where(and(eq(swap.userId, userId), isNull(swap.confirmedAt)))
          .pipe(Effect.mapError(persistenceError("read")));
        return new Set(rows.map((row) => row.environmentId));
      },
    ),
  });
});

export const layer = Layer.effect(RemoteControlSwaps, make);

/** After the transaction that withdrew a new computer: it is told, and its tunnel is queued for teardown. */
const finishWithdrawal = (owner: Owner, withdrawn: RemoteControlOffCommit) =>
  finishRemoteControlOff(owner, withdrawn).pipe(
    // The swap is over either way. A cleanup that failed inline leaves a tunnel that the
    // relay does not mint for; the computer's next link reuses or removes it.
    Effect.catch((error) =>
      Effect.logWarning("Could not clean up the tunnel of a withdrawn remote control swap", {
        environmentId: owner.environmentId,
        errorTag: error._tag,
      }),
    ),
  );

/**
 * The new computer proved that its tunnel is connected. Under the account lock both links are
 * checked again and committed together; the replaced computer goes off as in a normal
 * turn-off. A swap that cannot be committed withdraws only the new computer.
 */
export const confirmSwap = Effect.fn("relay.bottega.remote_control_swaps.confirm")(function* (
  input: Owner & { readonly environmentPublicKey: string; readonly requestId: string },
) {
  const db = yield* RelayDb.RelayDb;
  const owner = { userId: input.userId, environmentId: input.environmentId };
  const decide = Effect.gen(function* () {
    yield* db.execute(ManagedTunnelLimits.accountLock(input.userId));
    const now = yield* DateTime.now;
    const nowIso = DateTime.formatIso(now);
    const [swaps, links] = yield* Effect.all([
      db
        .select()
        .from(swap)
        .where(
          and(
            eq(swap.requestId, input.requestId),
            eq(swap.userId, input.userId),
            eq(swap.environmentId, input.environmentId),
          ),
        )
        .limit(1),
      db
        .select({
          environmentPublicKey: link.environmentPublicKey,
          on: link.managedTunnelsEnabled,
        })
        .from(link)
        .where(and(ownedBy(owner), isNull(link.revokedAt)))
        .limit(1),
    ]);
    const row = swaps[0];
    const newLink = links[0];
    // The credential proves the computer; its link proves that the computer is this account's.
    if (
      row === undefined ||
      newLink === undefined ||
      newLink.environmentPublicKey !== input.environmentPublicKey
    ) {
      return { _tag: "invalid" } as const;
    }
    if (row.confirmedAt !== null) {
      // The same answer again while the confirmation still stands.
      return newLink.on
        ? ({ _tag: "confirmed", replaced: null } as const)
        : ({ _tag: "invalid" } as const);
    }
    const replacedOwner = { userId: input.userId, environmentId: row.replacedEnvironmentId };
    const replaced =
      row.expiresAt > nowIso && newLink.on ? yield* commitRemoteControlOff(replacedOwner) : null;
    if (replaced === null) {
      yield* db.delete(swap).where(eq(swap.requestId, row.requestId));
      return { _tag: "withdrawn", withdrawn: yield* withdrawNewComputer(owner) } as const;
    }
    yield* db
      .update(swap)
      .set({
        confirmedAt: nowIso,
        expiresAt: DateTime.formatIso(DateTime.add(now, { minutes: CONFIRMED_MINUTES })),
      })
      .where(eq(swap.requestId, row.requestId));
    return { _tag: "confirmed", replaced: { owner: replacedOwner, committed: replaced } } as const;
  });
  const outcome = yield* db.$client
    .withTransaction(decide)
    .pipe(Effect.mapError(persistenceError("confirm")));
  if (outcome._tag === "confirmed") {
    if (outcome.replaced !== null) {
      yield* finishRemoteControlOff(outcome.replaced.owner, outcome.replaced.committed);
    }
    return { ok: true };
  }
  if (outcome._tag === "withdrawn") yield* finishWithdrawal(owner, outcome.withdrawn);
  return yield* new RemoteControlSwapInvalid(owner);
});

/**
 * Withdraws a pending swap by its id. False when no pending swap has it: a late cancel cannot
 * end a newer swap of the computer, and a confirmed swap is not undone.
 */
export const cancelSwap = Effect.fn("relay.bottega.remote_control_swaps.cancel")(function* (
  input: Owner & { readonly requestId: string },
) {
  const db = yield* RelayDb.RelayDb;
  const owner = { userId: input.userId, environmentId: input.environmentId };
  const withdraw = Effect.gen(function* () {
    yield* db.execute(ManagedTunnelLimits.accountLock(input.userId));
    const cancelled = yield* db
      .delete(swap)
      .where(
        and(
          eq(swap.requestId, input.requestId),
          eq(swap.userId, input.userId),
          eq(swap.environmentId, input.environmentId),
          isNull(swap.confirmedAt),
        ),
      )
      .returning({ requestId: swap.requestId });
    return cancelled.length === 0 ? null : yield* withdrawNewComputer(owner);
  });
  const withdrawn = yield* db.$client
    .withTransaction(withdraw)
    .pipe(Effect.mapError(persistenceError("cancel")));
  if (withdrawn === null) return false;
  yield* finishWithdrawal(owner, withdrawn);
  return true;
});

/**
 * The cron's part: a pending swap that nobody confirmed in time is withdrawn like a cancelled
 * one, and a confirmed swap that answered long enough is forgotten. Returns how many pending
 * swaps it withdrew.
 */
export const finishExpiredSwaps = Effect.fn("relay.bottega.remote_control_swaps.finish_expired")(
  function* () {
    const db = yield* RelayDb.RelayDb;
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const failed = persistenceError("finish-expired");
    yield* db
      .delete(swap)
      .where(and(isNotNull(swap.confirmedAt), lte(swap.expiresAt, nowIso)))
      .pipe(Effect.mapError(failed));
    const expired = yield* db
      .select({
        requestId: swap.requestId,
        userId: swap.userId,
        environmentId: swap.environmentId,
      })
      .from(swap)
      .where(and(isNull(swap.confirmedAt), lte(swap.expiresAt, nowIso)))
      .limit(EXPIRED_BATCH_SIZE)
      .pipe(Effect.mapError(failed));
    let withdrawnCount = 0;
    for (const row of expired) {
      const owner = { userId: row.userId, environmentId: row.environmentId };
      const withdraw = Effect.gen(function* () {
        yield* db.execute(ManagedTunnelLimits.accountLock(row.userId));
        // Deleted only as it was read: a confirmation that won the lock keeps its swap.
        const ended = yield* db
          .delete(swap)
          .where(and(eq(swap.requestId, row.requestId), isNull(swap.confirmedAt)))
          .returning({ requestId: swap.requestId });
        return ended.length === 0 ? null : yield* withdrawNewComputer(owner);
      });
      const withdrawn = yield* db.$client.withTransaction(withdraw).pipe(Effect.mapError(failed));
      if (withdrawn === null) continue;
      withdrawnCount += 1;
      yield* finishWithdrawal(owner, withdrawn);
    }
    return withdrawnCount;
  },
);

/**
 * Removes the tunnel of a link refused at commit for its swap, only as that attempt's own
 * provisioning left it. `linkHasTunnel`: the computer's committed link already serves the tunnel.
 */
export const withdrawRefusedLinkTunnel = (
  provider: ManagedEndpointProvider.ManagedEndpointProvider["Service"],
  input: {
    readonly error: unknown;
    readonly provisioned: ManagedEndpointProvider.ManagedEndpointProvisioningResult | null;
    readonly linkHasTunnel: boolean;
  },
) => (isRemoteControlSwapInvalid(input.error) ? withdrawLinkTunnel(provider, input) : Effect.void);

const currentTraceId = Effect.currentParentSpan.pipe(
  Effect.map((span) => span.traceId),
  Effect.orElseSucceed(() => "unavailable"),
);

const persistenceFailed = (traceId: string) =>
  new RelayInternalError({ code: "internal_error", reason: "persistence_failed", traceId });

const swapInvalid = (traceId: string) =>
  new RelayRemoteControlSwapInvalidError({ code: "remote_control_swap_invalid", traceId });

/** What the link endpoints answer for this module's two failures. */
export const linkErrorCases = {
  RemoteControlSwapInvalid: (_error: RemoteControlSwapInvalid, traceId: string) =>
    swapInvalid(traceId),
  RemoteControlSwapPersistenceError: (_error: RemoteControlSwapPersistenceError, traceId: string) =>
    persistenceFailed(traceId),
} as const;

/** The prepare endpoint's answer. */
export const prepareForClient = (input: Owner & { readonly replacedEnvironmentId: string }) =>
  Effect.flatMap(currentTraceId, (traceId) =>
    RemoteControlSwaps.use((swaps) => swaps.prepare(input)).pipe(
      Effect.catchTags({
        RemoteControlSwapNotFull: () =>
          Effect.fail(
            new RelayRemoteControlSwapNotFullError({
              code: "remote_control_swap_not_full",
              traceId,
            }),
          ),
        RemoteControlSwapReplacedNotOn: () =>
          Effect.fail(
            new RelayRemoteControlSwapReplacedNotOnError({
              code: "remote_control_swap_replaced_not_on",
              traceId,
            }),
          ),
        RemoteControlSwapPending: () =>
          Effect.fail(
            new RelayRemoteControlSwapPendingError({
              code: "remote_control_swap_pending",
              traceId,
            }),
          ),
        RemoteControlSwapPersistenceError: () => Effect.fail(persistenceFailed(traceId)),
      }),
    ),
  );

/** The cancel endpoint's answer. */
export const cancelForClient = (input: Owner & { readonly requestId: string }) =>
  Effect.flatMap(currentTraceId, (traceId) =>
    cancelSwap(input).pipe(
      Effect.map((ok) => ({ ok })),
      Effect.catchTags({
        RemoteControlSwapPersistenceError: () => Effect.fail(persistenceFailed(traceId)),
      }),
    ),
  );

/** The confirm endpoint's answer. */
export const confirmForEnvironment = (
  input: Owner & { readonly environmentPublicKey: string; readonly requestId: string },
) =>
  Effect.flatMap(currentTraceId, (traceId) =>
    confirmSwap(input).pipe(
      Effect.catchTags({
        RemoteControlSwapInvalid: () => Effect.fail(swapInvalid(traceId)),
        RemoteControlSwapPersistenceError: () => Effect.fail(persistenceFailed(traceId)),
        // The swap is committed; the replaced computer's tunnel waits for the next cleanup.
        ManagedEndpointDeprovisioningFailed: () => Effect.succeed({ ok: true }),
      }),
    ),
  );

/**
 * The account's listing for its clients: the new computer of an unconfirmed swap reads as a
 * computer whose remote control is off, because nothing can connect to it yet.
 */
export const listForClient = (input: {
  readonly userId: string;
  readonly environments: ReadonlyArray<RelayClientEnvironmentRecord>;
}) =>
  RemoteControlSwaps.use((swaps) => swaps.unconfirmedOf(input.userId)).pipe(
    Effect.map((unconfirmed) =>
      input.environments.map((environment) =>
        unconfirmed.has(environment.environmentId) &&
        environment.endpoint.providerKind === "cloudflare_tunnel"
          ? {
              ...environment,
              endpoint: { ...environment.endpoint, providerKind: "manual" as const },
            }
          : environment,
      ),
    ),
    // The listing is what the account's devices connect by: an unreadable swap table must
    // not take it away, and the connect itself is refused for an unconfirmed computer.
    Effect.catch((error) =>
      Effect.logWarning("Could not read the account's unconfirmed remote control swaps", {
        errorTag: error._tag,
      }).pipe(Effect.as(input.environments)),
    ),
  );

/** The lookup failure a connection reports when the swap table cannot be read. */
export const connectLookupError = (owner: Owner) => (cause: RemoteControlSwapPersistenceError) =>
  new EnvironmentLinks.EnvironmentLinkLookupPersistenceError({ ...owner, cause });
