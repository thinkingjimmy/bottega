/**
 * [INPUT]: The relay database, the account lock and the capacity check of ManagedTunnelLimits, the two halves of a turn-off in remoteControl.ts, the guarded tunnel teardown and its queue, Billing for the plan protocol, the place decision with billing on and the trial's start, and secure random ids.
 * [OUTPUT]: RemoteControlSwaps: prepare, the two checks of every link (before provisioning, and in the transaction that writes it), the teardown of a link refused at its commit, confirm, cancel, the cron's finishExpired, and what the endpoints answer.
 * [POS]: Bottega Connect "switch to this computer": on a full account a computer takes the place of another one, and the old one stays usable until the new one confirmed that its tunnel is connected. Also the one place that decides, at commit, whether a link may turn a computer on, and so the place that records an account's first turn-on for billing.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  RelayPlanExpiredError,
  RelayRemoteControlSwapInvalidError,
  RelayRemoteControlSwapNotFullError,
  RelayRemoteControlSwapPendingError,
  RelayRemoteControlSwapReplacedNotOnError,
} from "@t3tools/contracts";
import { type RelayEnvironmentLinkRequest, RelayInternalError } from "@t3tools/contracts/relay";
import { and, eq, inArray, isNotNull, isNull, lte, not } from "drizzle-orm";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import * as EnvironmentConnector from "../environments/EnvironmentConnector.ts";
import * as ManagedEndpointAllocations from "../environments/ManagedEndpointAllocations.ts";
import * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";
import * as ManagedTunnelLimits from "../environments/ManagedTunnelLimits.ts";
import {
  relayEnvironmentCredentials,
  relayEnvironmentLinks,
  relayManagedEndpointAllocations,
} from "../persistence/schema.ts";
import {
  commitRemoteControlOff,
  finishRemoteControlOff,
  type RemoteControlOffCommit,
} from "./remoteControl.ts";
import {
  RemoteControlCleanupQueueSender,
  removeTunnelNobodyUses,
} from "./remoteControlCleanupQueue.ts";
import * as Billing from "./billing/Billing.ts";
import { RemoteControlReservationInvalid } from "./remoteControlReservations.ts";
import { awaitsSwapConfirmation } from "./remoteControlSwapPlaces.ts";
import { relayBottegaRemoteControlSwaps } from "./schema.ts";

// Long enough for the new computer to start its tunnel on a slow connection; short enough that
// a computer that gave up does not keep the account from switching for long.
const SWAP_MINUTES = 15;
// How long a confirmed swap still answers a repeated confirmation.
const CONFIRMED_MINUTES = 15;
const EXPIRED_BATCH_SIZE = 100;

const swap = relayBottegaRemoteControlSwaps;
const link = relayEnvironmentLinks;
const credential = relayEnvironmentCredentials;

type Owner = { readonly userId: string; readonly environmentId: string };
type SwapRow = typeof swap.$inferSelect;

export class RemoteControlSwapPersistenceError extends Schema.TaggedError<RemoteControlSwapPersistenceError>()(
  "RemoteControlSwapPersistenceError",
  {
    operation: Schema.Literals([
      "prepare",
      "check-link",
      "commit-link",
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

/** The account has another swap that is neither confirmed nor ended. */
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

// The refusals of a link's commit. Each one rolled the link back and leaves this attempt's tunnel.
const isRefusedAtCommit = Schema.is(
  Schema.Union([
    RemoteControlSwapInvalid,
    RemoteControlReservationInvalid,
    ManagedTunnelLimits.ManagedTunnelLimitExceeded,
    Billing.PlanExpired,
    Billing.PlanFull,
  ]),
);

/** The account has no place for the computer: the limit with billing off, the plan with it on. */
type NoPlace = ManagedTunnelLimits.ManagedTunnelLimitExceeded | Billing.PlanRefusal;

/** What the commit of a link without a tunnel took from the computer; the rest follows the transaction. */
type Released = { readonly owner: Owner; readonly committed: RemoteControlOffCommit };

/**
 * What the commit of a link without a tunnel leaves to do once it is committed: finish the
 * withdrawal of the computer's swap, or release the tunnel the computer had.
 */
type AfterCommit =
  | { readonly _tag: "withdrawn"; readonly released: Released }
  | {
      readonly _tag: "release";
      readonly target: ManagedEndpointProvider.ManagedEndpointDeprovisionTarget;
    };

/** What a link asks for, as its checks need it. `swapRequestId` is the swap it named. */
export interface RemoteControlLinkAdmission extends Owner {
  readonly managedTunnelsEnabled: boolean;
  readonly swapRequestId: string | null;
  readonly afterCommit: Ref.Ref<AfterCommit | null>;
  /**
   * The account's plan as it was read before the transaction that is about to check the
   * link. Null with billing off, and for a link without a tunnel, which needs no place.
   */
  readonly plan: Ref.Ref<Billing.PlanReading | null>;
  /** Set by the commit that recorded the account's first turn-on: its report is due. */
  readonly firstTurnOn: Ref.Ref<boolean>;
}

/**
 * No link removes a tunnel before its own commit: a link without a tunnel releases the
 * tunnel its computer had after the transaction, through the guarded teardown. The linker
 * reads this where upstream released the tunnel first.
 */
export const releasesTunnelAfterCommit: boolean = true;

type Provisioned = ManagedEndpointProvider.ManagedEndpointProvisioningResult | null;

type PrepareRefusal =
  | RemoteControlSwapNotFull
  | RemoteControlSwapReplacedNotOn
  | RemoteControlSwapPending
  // With billing on: an account whose plan has ended cannot switch.
  | Billing.PlanExpired;

export class RemoteControlSwaps extends Context.Service<
  RemoteControlSwaps,
  {
    /**
     * Records the account's one pending swap when the computer to replace is on and the
     * account is full for the new computer. The same two computers get their pending swap
     * again; every other prepare is refused while one is pending. A swap that expired is
     * withdrawn first.
     */
    readonly prepare: (
      input: Owner & { readonly replacedEnvironmentId: string },
    ) => Effect.Effect<
      { readonly requestId: string; readonly expiresAt: string },
      PrepareRefusal | RemoteControlSwapPersistenceError
    >;
    /**
     * The first check, before anything is provisioned or torn down, and it changes nothing. A
     * link that names an id that is not this computer's live swap is refused.
     */
    readonly checkLink: (
      input: Owner & { readonly request: RelayEnvironmentLinkRequest },
    ) => Effect.Effect<
      RemoteControlLinkAdmission,
      RemoteControlSwapInvalid | RemoteControlSwapPersistenceError
    >;
    /**
     * Removes what an earlier link of a computer without a link left, before its next link
     * provisions and adopts that tunnel by name. A request that its commit would refuse fails
     * here with that refusal and removes nothing. False when another teardown has the
     * allocation. A tunnel that a committed link serves by now stays.
     */
    readonly removeLeftoverTunnel: (input: {
      readonly admission: RemoteControlLinkAdmission;
      readonly target: ManagedEndpointProvider.ManagedEndpointDeprovisionTarget | null;
    }) => Effect.Effect<
      boolean,
      | ManagedEndpointProvider.ManagedEndpointDeprovisioningFailed
      | RemoteControlSwapInvalid
      | NoPlace
    >;
    /**
     * The second check, around `writeLink` in the link's transaction and under the account
     * lock: provisioning ran without it. A link with a tunnel needs its swap live or a place
     * of its own, and its allocation as its provisioning left it. A link without a tunnel
     * withdraws its computer's pending swap here, or remembers the tunnel to release.
     */
    readonly commitLink: <A, E, R>(
      admission: RemoteControlLinkAdmission,
      provisioned: Provisioned,
      writeLink: Effect.Effect<A, E, R>,
    ) => Effect.Effect<
      A,
      | E
      | RemoteControlSwapInvalid
      | NoPlace
      // Left the transaction to read the plan again; settleLink runs the commit once more.
      | Billing.PlanUnconfirmed
      | ManagedEndpointProvider.ManagedEndpointProvisioningFailed
      | RemoteControlSwapPersistenceError,
      R
    >;
    /**
     * Around the link's transaction, for what follows it: a refused link gives back the
     * tunnel this attempt made, and a committed link without a tunnel finishes its swap's
     * withdrawal or releases the tunnel its computer had. With billing on it reads the plan
     * before `committed` opens its transaction, and queues the report of a first turn-on.
     */
    readonly settleLink: <A, E, R>(
      admission: RemoteControlLinkAdmission,
      provisioned: Provisioned,
      committed: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, Exclude<E, Billing.PlanUnconfirmed>, R>;
    /** After a link's transaction failed: a refused link gives back the tunnel this attempt made. */
    readonly withdrawRefusedLinkTunnel: (input: {
      readonly error: unknown;
      readonly provisioned: Provisioned;
    }) => Effect.Effect<void>;
    /**
     * The new computer proved that its tunnel is connected. Both links are locked and checked;
     * the replaced computer goes off as in a normal turn-off, in the transaction that confirms
     * the swap. A swap that cannot be committed withdraws only the new computer. A swap that
     * is confirmed already answers the same success and changes nothing.
     */
    readonly confirm: (
      input: Owner & { readonly environmentPublicKey: string; readonly requestId: string },
    ) => Effect.Effect<
      { readonly ok: true },
      RemoteControlSwapInvalid | RemoteControlSwapPersistenceError
    >;
    /**
     * Withdraws a pending swap by its id. False when no pending swap has it: a late cancel
     * cannot end a newer swap, and a confirmed swap is not undone.
     */
    readonly cancel: (
      input: Owner & { readonly requestId: string },
    ) => Effect.Effect<boolean, RemoteControlSwapPersistenceError>;
    /**
     * The cron's part: a pending swap that nobody confirmed in time is withdrawn like a
     * cancelled one, and a confirmed swap that answered long enough is forgotten. Returns how
     * many pending swaps it withdrew.
     */
    readonly finishExpired: Effect.Effect<number, RemoteControlSwapPersistenceError>;
  }
>()("t3code-relay/bottega/remoteControlSwaps") {}

const persistenceError =
  (operation: RemoteControlSwapPersistenceError["operation"]) => (cause: unknown) =>
    new RemoteControlSwapPersistenceError({ operation, cause });

const keepTyped =
  <E>(
    operation: RemoteControlSwapPersistenceError["operation"],
    isTyped: (cause: unknown) => cause is E,
  ) =>
  (cause: unknown) =>
    isTyped(cause) ? cause : persistenceError(operation)(cause);

const ownedBy = (owner: Owner) =>
  and(eq(link.userId, owner.userId), eq(link.environmentId, owner.environmentId));

const make = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  const random = yield* SecureRandom.SecureRandom;
  const tunnelLimits = yield* ManagedTunnelLimits.ManagedTunnelLimits;
  const cleanupQueue = yield* RemoteControlCleanupQueueSender;
  const connector = yield* EnvironmentConnector.EnvironmentConnector;
  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
  const allocations = yield* ManagedEndpointAllocations.ManagedEndpointAllocations;
  const billing = yield* Billing.Billing;

  // What the two halves of a turn-off and the tunnel teardown read from their context.
  const withTurnOffServices = <A, E>(
    effect: Effect.Effect<
      A,
      E,
      | RelayDb.RelayDb
      | RemoteControlCleanupQueueSender
      | EnvironmentConnector.EnvironmentConnector
      | ManagedEndpointProvider.ManagedEndpointProvider
      | ManagedEndpointAllocations.ManagedEndpointAllocations
    >,
  ) =>
    effect.pipe(
      Effect.provideService(ManagedEndpointAllocations.ManagedEndpointAllocations, allocations),
      Effect.provideService(RelayDb.RelayDb, db),
      Effect.provideService(RemoteControlCleanupQueueSender, cleanupQueue),
      Effect.provideService(EnvironmentConnector.EnvironmentConnector, connector),
      Effect.provideService(ManagedEndpointProvider.ManagedEndpointProvider, provider),
    );

  /**
   * Why a link of `owner` would get no place at its commit now, or null. Needs the account
   * lock. With billing off the tunnel limit decides, and the computer's own allocation is no
   * place: only a link that is on is. With billing on the plan decides, as it was read
   * before the caller's transaction; it asks nobody here.
   */
  const refusedForLimit = (
    owner: Owner & { readonly swapRequestId?: string | undefined },
    plan: Billing.PlanReading | null,
  ): Effect.Effect<
    NoPlace | null,
    | Billing.PlanUnconfirmed
    | Billing.BillingPersistenceError
    | ManagedTunnelLimits.ManagedTunnelLimitPersistenceError
  > =>
    plan === null
      ? tunnelLimits
          .withCapacity({ ...owner, ownAllocationHoldsPlace: false }, Effect.succeed(null))
          .pipe(
            Effect.catchTags({
              ManagedTunnelLimitExceeded: (exceeded) => Effect.succeed<NoPlace>(exceeded),
              PlanExpired: (expired) => Effect.succeed<NoPlace>(expired),
              PlanFull: (full) => Effect.succeed<NoPlace>(full),
            }),
          )
      : billing.placeRefusal({ ...owner, plan }).pipe(
          Effect.map((refusal) =>
            refusal?._tag === "NoPlanLimit"
              ? new ManagedTunnelLimits.ManagedTunnelLimitExceeded({
                  userId: owner.userId,
                  environmentId: owner.environmentId,
                  maxTunnels: refusal.maxTunnels,
                  activeTunnels: refusal.activeTunnels,
                })
              : refusal,
          ),
        );

  /**
   * The plan protocol for a link's checks. A link with a tunnel is checked with the plan as
   * it was read before `check` opens its transaction, and once more with a fresh one when
   * the check would refuse from the cache. A link without a tunnel needs no place and no plan.
   */
  const withPlanOf = <A, E, R>(
    admission: RemoteControlLinkAdmission,
    check: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, Exclude<E, Billing.PlanUnconfirmed>, R> =>
    admission.managedTunnelsEnabled
      ? billing.withPlan(admission, (plan) =>
          Ref.set(admission.plan, plan).pipe(Effect.andThen(check)),
        )
      : Billing.onPlanUnconfirmed(check, (unconfirmed) => Effect.die(unconfirmed));

  /** A typed failure of the plan protocol passes; every other failure is the operation's. */
  const keepUnconfirmed =
    (operation: RemoteControlSwapPersistenceError["operation"]) => (cause: unknown) =>
      Billing.isPlanUnconfirmed(cause) ? cause : persistenceError(operation)(cause);

  /** The live links of some of the account's computers, locked until the transaction ends. */
  const lockLinks = (userId: string, environmentIds: ReadonlyArray<string>) =>
    db
      .select({
        environmentId: link.environmentId,
        environmentPublicKey: link.environmentPublicKey,
        on: link.managedTunnelsEnabled,
      })
      .from(link)
      .where(
        and(
          eq(link.userId, userId),
          inArray(link.environmentId, [...environmentIds]),
          isNull(link.revokedAt),
        ),
      )
      .orderBy(link.environmentId)
      .for("update");

  /**
   * The one withdrawal of a pending swap, under the account lock: its row goes and the new
   * computer's link goes off together, so the computer is never usable unconfirmed. A link
   * without a tunnel is touched, so the allocation an attempt left reads as withdrawn.
   */
  const withdraw = Effect.fnUntraced(function* (row: SwapRow) {
    const owner = { userId: row.userId, environmentId: row.environmentId };
    yield* lockLinks(row.userId, [row.environmentId, row.replacedEnvironmentId]);
    yield* db.delete(swap).where(eq(swap.requestId, row.requestId));
    const turnedOff = yield* commitRemoteControlOff(owner).pipe(
      Effect.provideService(RelayDb.RelayDb, db),
    );
    if (turnedOff !== null) return { owner, committed: turnedOff } satisfies Released;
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
    const committed: RemoteControlOffCommit = {
      httpBaseUrl: null,
      allocationUpdatedAt: allocations[0]?.updatedAt ?? null,
    };
    return { owner, committed } satisfies Released;
  });

  /** After the transaction that withdrew a new computer: it is told, and its tunnel is queued for teardown. */
  const finishWithdrawal = ({ owner, committed }: Released) =>
    finishRemoteControlOff(owner, committed).pipe(
      withTurnOffServices,
      // The swap is over either way. A cleanup that failed inline leaves a tunnel that the
      // relay does not mint for; the computer's next link reuses or removes it.
      Effect.catch((error) =>
        Effect.logWarning("Could not clean up the tunnel of a withdrawn remote control swap", {
          environmentId: owner.environmentId,
          errorTag: error._tag,
        }),
      ),
    );

  const pendingSwapOf = (owner: Owner) =>
    db
      .select()
      .from(swap)
      .where(
        and(
          eq(swap.userId, owner.userId),
          eq(swap.environmentId, owner.environmentId),
          isNull(swap.confirmedAt),
        ),
      )
      .limit(1);

  /** Withdraws the swap with this id if it is still pending, in its own transaction. */
  const withdrawPending = (
    operation: RemoteControlSwapPersistenceError["operation"],
    input: Owner & { readonly requestId: string },
  ) =>
    db.$client
      .withTransaction(
        Effect.gen(function* () {
          yield* db.execute(ManagedTunnelLimits.accountLock(input.userId));
          const [row] = yield* pendingSwapOf(input);
          return row === undefined || row.requestId !== input.requestId
            ? null
            : yield* withdraw(row);
        }),
      )
      .pipe(
        Effect.mapError(persistenceError(operation)),
        Effect.tap((withdrawn) => (withdrawn === null ? Effect.void : finishWithdrawal(withdrawn))),
        Effect.map((withdrawn) => withdrawn !== null),
      );

  /**
   * What the commit of this link refuses it for, read under the account lock that the caller
   * holds. One rule for the commit and for a teardown that runs before it.
   */
  const refusalAtCommit = Effect.fnUntraced(function* (admission: RemoteControlLinkAdmission) {
    const { userId, environmentId, swapRequestId } = admission;
    const owner = { userId, environmentId };
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const plan = yield* Ref.get(admission.plan);
    const [ownLink] = yield* lockLinks(userId, [environmentId]);
    const [pending] = yield* pendingSwapOf(owner);
    const answer = (refusal: RemoteControlSwapInvalid | NoPlace | null) => ({ pending, refusal });
    if (!admission.managedTunnelsEnabled) {
      // A link without a tunnel that names a swap is that swap's withdrawal, or nothing.
      return answer(
        swapRequestId !== null && pending?.requestId !== swapRequestId
          ? new RemoteControlSwapInvalid(owner)
          : null,
      );
    }
    if (swapRequestId !== null) {
      if (
        pending === undefined ||
        pending.requestId !== swapRequestId ||
        pending.expiresAt <= nowIso
      ) {
        return answer(new RemoteControlSwapInvalid(owner));
      }
      return answer(yield* refusedForLimit({ ...owner, swapRequestId }, plan));
    }
    // On means a committed link with a tunnel that no swap still has to confirm. With billing
    // on the plan decides this too, after it checked that the plan has not ended.
    if (plan === null && ownLink?.on === true && pending === undefined) return answer(null);
    return answer(yield* refusedForLimit(owner, plan));
  });

  /** The admission of a link that turns the computer on, under the account lock. */
  const admit = Effect.fnUntraced(function* (
    admission: RemoteControlLinkAdmission,
    provisioned: Provisioned,
  ) {
    const { userId, environmentId, swapRequestId } = admission;
    const owner = { userId, environmentId };
    yield* db.execute(ManagedTunnelLimits.accountLock(userId));
    const { pending, refusal } = yield* refusalAtCommit(admission);
    if (refusal !== null) return yield* refusal;
    // The link has a place of its own, so the computer no longer needs the one it asked for.
    if (swapRequestId === null && pending !== undefined) {
      yield* db.delete(swap).where(eq(swap.requestId, pending.requestId));
    }
    // A teardown claims its allocation under this lock. A link whose allocation is no longer
    // as its own provisioning left it would serve a tunnel that is going away, or another
    // attempt's: it is refused like a provisioning that lost its claim, and tears nothing down.
    const made = provisioned?.allocation;
    if (made === undefined) return;
    const [current] = yield* db
      .select({
        generation: relayManagedEndpointAllocations.generation,
        updatedAt: relayManagedEndpointAllocations.updatedAt,
      })
      .from(relayManagedEndpointAllocations)
      .where(
        and(
          eq(relayManagedEndpointAllocations.userId, userId),
          eq(relayManagedEndpointAllocations.environmentId, environmentId),
        ),
      )
      .limit(1);
    if (current?.generation !== made.generation || current.updatedAt !== made.updatedAt) {
      return yield* new ManagedEndpointProvider.ManagedEndpointProvisioningFailed({
        ...owner,
        stage: "mark-allocation-ready",
        reason: "claim-lost",
        hostname: made.hostname,
        tunnelName: made.tunnelName,
      });
    }
  });
  const isAdmissionRefusal = Schema.is(
    Schema.Union([
      RemoteControlSwapInvalid,
      ManagedTunnelLimits.ManagedTunnelLimitExceeded,
      Billing.PlanExpired,
      Billing.PlanFull,
      Billing.PlanUnconfirmed,
      ManagedEndpointProvider.ManagedEndpointProvisioningFailed,
    ]),
  );

  /**
   * The commit of a link without a tunnel, under the account lock. For a computer whose swap
   * is pending this is the swap's withdrawal, in the transaction that writes the link. Any
   * other computer's tunnel is remembered here and released after the commit, so a request
   * whose commit fails has removed nothing.
   */
  const giveUpRemoteControl = Effect.fnUntraced(function* (admission: RemoteControlLinkAdmission) {
    const { userId, environmentId } = admission;
    yield* db.execute(ManagedTunnelLimits.accountLock(userId));
    const { pending, refusal } = yield* refusalAtCommit(admission);
    if (refusal !== null) return yield* refusal;
    if (pending !== undefined) {
      const released = yield* withdraw(pending);
      yield* Ref.set(admission.afterCommit, { _tag: "withdrawn", released });
      return;
    }
    const target = yield* allocations.get({ userId, environmentId });
    if (target !== null) yield* Ref.set(admission.afterCommit, { _tag: "release", target });
  });

  /**
   * The credential of a computer's key that is not revoked. Each link issues a new one and
   * revokes the one before, and nothing else does: a preference write keeps it.
   */
  const currentCredentialOf = (environmentId: string, environmentPublicKey: string) =>
    db
      .select({ credentialId: credential.credentialId })
      .from(credential)
      .where(
        and(
          eq(credential.environmentId, environmentId),
          eq(credential.environmentPublicKey, environmentPublicKey),
          isNull(credential.revokedAt),
        ),
      )
      .limit(1)
      .pipe(Effect.map((rows) => rows[0]?.credentialId ?? null));

  /** The swap remembers the link that was made for it, by the credential that link issued. */
  const rememberLink = Effect.fnUntraced(function* (admission: RemoteControlLinkAdmission) {
    if (admission.swapRequestId === null) return;
    const [written] = yield* db
      .select({ environmentPublicKey: link.environmentPublicKey })
      .from(link)
      .where(and(ownedBy(admission), isNull(link.revokedAt)))
      .limit(1);
    yield* db
      .update(swap)
      .set({
        linkCredentialId:
          written === undefined
            ? null
            : yield* currentCredentialOf(admission.environmentId, written.environmentPublicKey),
      })
      .where(eq(swap.requestId, admission.swapRequestId));
  });

  const withdrawRefusedLinkTunnel = Effect.fn(
    "relay.bottega.remote_control_swaps.withdraw_refused_link_tunnel",
  )(function* (input: { readonly error: unknown; readonly provisioned: Provisioned }) {
    const allocation = input.provisioned?.allocation;
    if (allocation === undefined || !isRefusedAtCommit(input.error)) return;
    // A failure is logged; the computer's next link reuses or removes what is left.
    yield* removeTunnelNobodyUses(allocation).pipe(
      withTurnOffServices,
      Effect.catch((error) =>
        Effect.logWarning("Could not remove the tunnel of a link refused at commit", {
          environmentId: allocation.environmentId,
          errorTag: error._tag,
        }),
      ),
    );
  });

  return RemoteControlSwaps.of({
    prepare: Effect.fn("relay.bottega.remote_control_swaps.prepare")(function* (input) {
      const { userId, environmentId, replacedEnvironmentId } = input;
      const decide = Effect.fnUntraced(function* (plan: Billing.PlanReading | null) {
        yield* db.execute(ManagedTunnelLimits.accountLock(userId));
        const now = yield* DateTime.now;
        const nowIso = DateTime.formatIso(now);
        const unconfirmed = yield* db
          .select()
          .from(swap)
          .where(and(eq(swap.userId, userId), isNull(swap.confirmedAt)));
        // The withdrawal of an expired swap is committed with every answer below.
        const withdrawn: Array<Released> = [];
        const refuse = (error: PrepareRefusal) => ({ withdrawn, error, prepared: null });
        for (const row of unconfirmed) {
          if (row.expiresAt <= nowIso) withdrawn.push(yield* withdraw(row));
        }
        const pending = unconfirmed.find((row) => row.expiresAt > nowIso);
        if (pending !== undefined) {
          return pending.environmentId === environmentId &&
            pending.replacedEnvironmentId === replacedEnvironmentId
            ? {
                withdrawn,
                error: null,
                prepared: { requestId: pending.requestId, expiresAt: pending.expiresAt },
              }
            : refuse(new RemoteControlSwapPending({ userId, environmentId }));
        }

        const on = yield* db
          .select({ environmentId: link.environmentId })
          .from(link)
          .where(
            and(
              eq(link.userId, userId),
              inArray(link.environmentId, [environmentId, replacedEnvironmentId]),
              isNull(link.revokedAt),
              eq(link.managedTunnelsEnabled, true),
              not(awaitsSwapConfirmation),
            ),
          );
        const isOn = (id: string) => on.some((row) => row.environmentId === id);
        if (environmentId === replacedEnvironmentId || !isOn(replacedEnvironmentId)) {
          return refuse(new RemoteControlSwapReplacedNotOn({ userId, replacedEnvironmentId }));
        }
        // One rule for "full": the commit of an ordinary link of this computer would be refused.
        const noPlace = isOn(environmentId)
          ? null
          : yield* refusedForLimit({ userId, environmentId }, plan);
        if (noPlace === null) {
          return refuse(new RemoteControlSwapNotFull({ userId, environmentId }));
        }
        // A plan that has ended has no place to switch.
        if (noPlace._tag === "PlanExpired") return refuse(noPlace);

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
        return { withdrawn, error: null, prepared: { requestId, expiresAt } };
      });
      // The plan is read before the transaction, and again when it would refuse from the cache.
      const decision = yield* billing.withPlan({ userId, environmentId }, (plan) =>
        db.$client.withTransaction(decide(plan)).pipe(Effect.mapError(keepUnconfirmed("prepare"))),
      );
      yield* Effect.forEach(decision.withdrawn, finishWithdrawal, { discard: true });
      if (decision.error !== null) return yield* decision.error;
      return decision.prepared;
    }),

    checkLink: Effect.fn("relay.bottega.remote_control_swaps.check_link")(function* (input) {
      const { userId, environmentId, request } = input;
      const named = request.remoteControlSwapId;
      const admission = {
        userId,
        environmentId,
        managedTunnelsEnabled: request.managedTunnelsEnabled,
        swapRequestId: named ?? null,
        afterCommit: yield* Ref.make<AfterCommit | null>(null),
        plan: yield* Ref.make<Billing.PlanReading | null>(null),
        firstTurnOn: yield* Ref.make(false),
      } satisfies RemoteControlLinkAdmission;
      // Most links name no swap: they read nothing here.
      if (named === undefined) return admission;
      const [pending] = yield* pendingSwapOf(admission).pipe(
        Effect.mapError(persistenceError("check-link")),
      );
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      if (pending === undefined || pending.requestId !== named || pending.expiresAt <= nowIso) {
        return yield* new RemoteControlSwapInvalid({ userId, environmentId });
      }
      return admission;
    }),

    removeLeftoverTunnel: Effect.fn("relay.bottega.remote_control_swaps.remove_leftover_tunnel")(
      function* ({ admission, target }) {
        if (target === null) return true;
        // The teardown keeps every failure of its claim as its own, so a refusal from a
        // cached plan comes back as a value and leaves the transaction from here.
        const removal = yield* withPlanOf(
          admission,
          removeTunnelNobodyUses(
            target,
            refusalAtCommit(admission).pipe(
              Effect.map(({ refusal }) => refusal),
              Effect.catchIf(Billing.isPlanUnconfirmed, (unconfirmed) =>
                Effect.succeed(unconfirmed),
              ),
            ),
          ).pipe(
            withTurnOffServices,
            Effect.filterOrFail(
              (outcome) =>
                typeof outcome === "string" || !Billing.isPlanUnconfirmed(outcome.refused),
              () => new Billing.PlanUnconfirmed(),
            ),
          ),
        );
        if (typeof removal !== "string") {
          // The plan protocol took the unconfirmed case out, so this is a refusal.
          return Billing.isPlanUnconfirmed(removal.refused)
            ? yield* Effect.die(removal.refused)
            : yield* removal.refused;
        }
        return removal !== "lost";
      },
    ),

    commitLink: Effect.fn("relay.bottega.remote_control_swaps.commit_link")(function* <A, E, R>(
      admission: RemoteControlLinkAdmission,
      provisioned: Provisioned,
      writeLink: Effect.Effect<A, E, R>,
    ) {
      if (!admission.managedTunnelsEnabled) {
        yield* giveUpRemoteControl(admission).pipe(
          Effect.mapError(keepTyped("commit-link", Schema.is(RemoteControlSwapInvalid))),
        );
        return yield* writeLink;
      }
      yield* admit(admission, provisioned).pipe(
        Effect.mapError(keepTyped("commit-link", isAdmissionRefusal)),
      );
      const written = yield* writeLink;
      yield* rememberLink(admission).pipe(Effect.mapError(persistenceError("commit-link")));
      // The account's first turn-on, written with the link: a link that rolls back wrote nothing.
      yield* billing.recordFirstOpened(admission.userId).pipe(
        Effect.flatMap((recorded) => Ref.set(admission.firstTurnOn, recorded)),
        Effect.mapError(persistenceError("commit-link")),
      );
      return written;
    }),

    settleLink: Effect.fn("relay.bottega.remote_control_swaps.settle_link")(function* <A, E, R>(
      admission: RemoteControlLinkAdmission,
      provisioned: Provisioned,
      committed: Effect.Effect<A, E, R>,
    ) {
      // The commit decides with the plan as it is now, after provisioning.
      const written = yield* withPlanOf(admission, committed).pipe(
        Effect.tapError((error) => withdrawRefusedLinkTunnel({ error, provisioned })),
      );
      if (yield* Ref.get(admission.firstTurnOn)) {
        // The report runs after the response, on the queue. A job that cannot be queued is
        // not lost: the cron reports every start the billing service has not accepted.
        yield* cleanupQueue
          .send({ kind: "billing_trial_start", userId: admission.userId })
          .pipe(
            Effect.catch(() =>
              Effect.logWarning("Could not queue the report of a trial start; the cron reports it"),
            ),
          );
      }
      const afterCommit = yield* Ref.get(admission.afterCommit);
      if (afterCommit?._tag === "withdrawn") yield* finishWithdrawal(afterCommit.released);
      if (afterCommit?._tag === "release") {
        // The link is committed without a tunnel. A failure is logged; the computer's next
        // link reuses or removes what is left.
        yield* removeTunnelNobodyUses(afterCommit.target).pipe(
          withTurnOffServices,
          Effect.catch((error) =>
            Effect.logWarning("Could not release the tunnel of a link without a tunnel", {
              environmentId: admission.environmentId,
              errorTag: error._tag,
            }),
          ),
        );
      }
      return written;
    }),

    withdrawRefusedLinkTunnel,

    confirm: Effect.fn("relay.bottega.remote_control_swaps.confirm")(function* (input) {
      const owner = { userId: input.userId, environmentId: input.environmentId };
      const decide = Effect.fnUntraced(function* (plan: Billing.PlanReading | null) {
        yield* db.execute(ManagedTunnelLimits.accountLock(input.userId));
        const now = yield* DateTime.now;
        const nowIso = DateTime.formatIso(now);
        // The credential proves the computer, and only that computer learned the id.
        const [row] = yield* db
          .select()
          .from(swap)
          .where(
            and(
              eq(swap.requestId, input.requestId),
              eq(swap.userId, input.userId),
              eq(swap.environmentId, input.environmentId),
            ),
          )
          .limit(1);
        if (row === undefined) return { _tag: "invalid" } as const;
        // The stored answer, whatever happened to either computer since.
        if (row.confirmedAt !== null) return { _tag: "confirmed", replaced: null } as const;

        const locked = yield* lockLinks(input.userId, [
          row.environmentId,
          row.replacedEnvironmentId,
        ]);
        const newLink = locked.find((linked) => linked.environmentId === row.environmentId);
        const oldLink = locked.find((linked) => linked.environmentId === row.replacedEnvironmentId);
        // Another key holds this computer's link now: its credential ends nothing.
        if (newLink !== undefined && newLink.environmentPublicKey !== input.environmentPublicKey) {
          return { _tag: "invalid" } as const;
        }
        // The link made for this swap is still the computer's link: no link since replaced
        // the credential it issued. A preference write changes the link row and not that.
        const linkedForThisSwap =
          newLink !== undefined &&
          newLink.on &&
          row.linkCredentialId !== null &&
          row.linkCredentialId ===
            (yield* currentCredentialOf(row.environmentId, newLink.environmentPublicKey));
        // The place the two computers share must still be there: the replaced computer's
        // link can read "on" a moment after its tunnel went and another computer took the place.
        const placeTaken =
          row.expiresAt > nowIso && linkedForThisSwap && oldLink?.on === true
            ? yield* refusedForLimit({ ...owner, swapRequestId: row.requestId }, plan)
            : true;
        if (placeTaken !== null) {
          return { _tag: "withdrawn", withdrawn: yield* withdraw(row) } as const;
        }
        const replacedOwner = { userId: input.userId, environmentId: row.replacedEnvironmentId };
        const replaced = yield* commitRemoteControlOff(replacedOwner).pipe(
          Effect.provideService(RelayDb.RelayDb, db),
        );
        yield* db
          .update(swap)
          .set({
            confirmedAt: nowIso,
            expiresAt: DateTime.formatIso(DateTime.add(now, { minutes: CONFIRMED_MINUTES })),
          })
          .where(eq(swap.requestId, row.requestId));
        return {
          _tag: "confirmed",
          replaced: { owner: replacedOwner, committed: replaced },
        } as const;
      });
      const outcome = yield* billing.withPlan(owner, (plan) =>
        db.$client.withTransaction(decide(plan)).pipe(Effect.mapError(keepUnconfirmed("confirm"))),
      );
      if (outcome._tag === "confirmed") {
        const replaced = outcome.replaced;
        if (replaced !== null && replaced.committed !== null) {
          yield* finishRemoteControlOff(replaced.owner, replaced.committed).pipe(
            withTurnOffServices,
            // The swap is committed; the replaced computer's tunnel waits for the next cleanup.
            Effect.catch((error) =>
              Effect.logWarning("Could not clean up the tunnel of a replaced computer", {
                environmentId: replaced.owner.environmentId,
                errorTag: error._tag,
              }),
            ),
          );
        }
        return { ok: true as const };
      }
      if (outcome._tag === "withdrawn") yield* finishWithdrawal(outcome.withdrawn);
      return yield* new RemoteControlSwapInvalid(owner);
    }),

    cancel: Effect.fn("relay.bottega.remote_control_swaps.cancel")(function* (input) {
      return yield* withdrawPending("cancel", input);
    }),

    finishExpired: Effect.gen(function* () {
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
        // Withdrawn only as it was read: a confirmation that won the lock keeps its swap.
        if (yield* withdrawPending("finish-expired", row)) withdrawnCount += 1;
      }
      return withdrawnCount;
    }).pipe(Effect.withSpan("relay.bottega.remote_control_swaps.finish_expired")),
  });
});

export const layer = Layer.effect(RemoteControlSwaps, make);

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
        PlanExpired: (expired) =>
          Effect.fail(
            new RelayPlanExpiredError({
              code: "plan_expired",
              expiredAt: expired.expiredAt,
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
    RemoteControlSwaps.use((swaps) => swaps.cancel(input)).pipe(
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
    RemoteControlSwaps.use((swaps) => swaps.confirm(input)).pipe(
      Effect.catchTags({
        RemoteControlSwapInvalid: () => Effect.fail(swapInvalid(traceId)),
        RemoteControlSwapPersistenceError: () => Effect.fail(persistenceFailed(traceId)),
      }),
    ),
  );
