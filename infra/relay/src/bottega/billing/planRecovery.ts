/**
 * [INPUT]: Billing and the tunnel limit for the place decision, the tunnel provider for the release of a tunnel, the relay database for a computer's pending swap and for the computer a purchase was started on, and the relay's wire shapes.
 * [OUTPUT]: What the plan means for a computer that asks for its tunnel: the place decision before a registration reconciles (admitRegistration) and again after a recovery provisioned (confirmRecovery, which gives back the tunnel that attempt made), and what both endpoints answer for a refusal of the plan, with the time to ask again (recoveryRefusal).
 * [POS]: Bottega Connect billing: the tunnel recovery. Both checks run the same decision as the capacity check of a recovery, ManagedTunnelLimits.withCapacity, so a registration and a recovery give one answer. With billing off both do nothing.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  RelayPlanExpiredError,
  RelayPlanFullError,
  type RelayPlanComputer,
} from "@t3tools/contracts/bottega";
import { and, eq, gt, isNull } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as RelayDb from "../../db.ts";
import * as ManagedEndpointProvider from "../../environments/ManagedEndpointProvider.ts";
import * as ManagedTunnelLimits from "../../environments/ManagedTunnelLimits.ts";
import { relayBottegaRemoteControlSwaps } from "../schema.ts";
import { Billing, type PlanRefusal } from "./Billing.ts";
import * as PurchaseStarts from "./purchaseStarts.ts";

const DAY_MILLIS = 24 * 60 * 60 * 1_000;
// How long a computer that its plan refused waits before it asks for its tunnel again, by the
// time since the plan ended. The relay decides, so a change needs no new release of the app.
const RETRY_FIRST_WEEK_SECONDS = 5 * 60;
const RETRY_FIRST_MONTH_SECONDS = 60 * 60;
const RETRY_LATER_SECONDS = 24 * 60 * 60;
const RETRY_AFTER_PURCHASE_SECONDS = 10;

const swap = relayBottegaRemoteControlSwaps;

const currentTraceId = Effect.currentParentSpan.pipe(
  Effect.map((span) => span.traceId),
  Effect.orElseSucceed(() => "unavailable"),
);

type Computer = { readonly userId: string; readonly environmentId: string };

const epochMillis = (iso: string | null) =>
  iso === null ? null : Option.getOrNull(Option.map(DateTime.make(iso), DateTime.toEpochMillis));

/**
 * The place decision of a link, for a computer that asks for its tunnel: under the account
 * lock, with the plan read before it and read again when it could not decide. A failure of
 * the decision itself is a failure of the provisioning's limit check, as in the provider.
 */
const requirePlace = Effect.fnUntraced(function* (
  computer: Computer,
  swapRequestId?: string | undefined,
) {
  const limits = yield* ManagedTunnelLimits.ManagedTunnelLimits;
  yield* limits
    .withCapacity(
      { userId: computer.userId, environmentId: computer.environmentId, swapRequestId },
      Effect.void,
    )
    .pipe(
      Effect.catchTags({
        ManagedTunnelLimitPersistenceError: (cause) =>
          Effect.fail(
            new ManagedEndpointProvider.ManagedEndpointProvisioningFailed({
              userId: computer.userId,
              environmentId: computer.environmentId,
              stage: "check-tunnel-limit",
              cause,
            }),
          ),
      }),
    );
});

/**
 * For the recovery that provisions nothing, before it asks Cloudflare: the plan has not
 * ended and has a place for the computer. A computer that is on holds its place. The new
 * computer of a swap that is still pending shares the place of the one it replaces, as its
 * link did; after the swap expired it has none.
 */
export const admitRegistration = Effect.fnUntraced(function* (computer: Computer) {
  const billing = yield* Billing;
  if (!billing.enabled) return;
  const db = yield* RelayDb.RelayDb;
  const nowIso = DateTime.formatIso(yield* DateTime.now);
  const [pending] = yield* db
    .select({ requestId: swap.requestId })
    .from(swap)
    .where(
      and(
        eq(swap.userId, computer.userId),
        eq(swap.environmentId, computer.environmentId),
        isNull(swap.confirmedAt),
        gt(swap.expiresAt, nowIso),
      ),
    )
    .limit(1)
    .pipe(
      Effect.mapError(
        (cause) =>
          new ManagedEndpointProvider.ManagedEndpointProvisioningFailed({
            userId: computer.userId,
            environmentId: computer.environmentId,
            stage: "check-tunnel-limit",
            cause,
          }),
      ),
    );
  yield* requirePlace(computer, pending?.requestId);
});

/**
 * For the recovery that provisions, after Cloudflare and before its success: the place
 * decision once more, because the plan can end while the tunnel is made. A refusal gives
 * back the tunnel this attempt made, by the release that is pinned to that tunnel and its
 * allocation and keeps a tunnel that is connected; a tunnel the attempt only reused stays.
 */
export const confirmRecovery = Effect.fnUntraced(function* (
  computer: Computer,
  recovered: ManagedEndpointProvider.ManagedEndpointProvisioningResult,
) {
  const billing = yield* Billing;
  if (!billing.enabled) return;
  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
  // The allocation as this attempt's provisioning left it; absent for a tunnel it reused.
  const made = recovered.allocation;
  const madeTunnelId = made === undefined ? undefined : recovered.runtime.tunnelId;
  yield* requirePlace(computer).pipe(
    Effect.tapError((refusal) =>
      made === undefined ||
      madeTunnelId === undefined ||
      (refusal._tag !== "PlanExpired" && refusal._tag !== "PlanFull")
        ? Effect.void
        : provider
            .release({
              userId: computer.userId,
              environmentId: computer.environmentId,
              expectedTunnelId: madeTunnelId,
              // A write since, such as the computer's next attempt, keeps its tunnel.
              expected: { generation: made.generation, updatedAt: made.updatedAt },
            })
            .pipe(
              // The refusal is the answer. A tunnel that stays has no computer that was
              // given its token; the computer's next recovery reuses or replaces it.
              Effect.catch((error) =>
                Effect.logWarning("Could not release the tunnel of a recovery the plan refused", {
                  environmentId: computer.environmentId,
                  errorTag: error._tag,
                }),
              ),
            ),
    ),
  );
});

/**
 * How long a computer that its plan refused waits before it asks for its tunnel again. A
 * computer a purchase was started on asks again fast for half an hour. Otherwise the wait
 * grows with the time since the plan ended; a plan whose computers are all in use, and a
 * plan with no end time, wait the shortest interval.
 */
const retrySeconds = (input: {
  readonly nowMillis: number;
  readonly expiredAt: string | null;
  readonly purchaseStartedAt: string | null;
}) => {
  const purchaseStarted = epochMillis(input.purchaseStartedAt);
  if (
    purchaseStarted !== null &&
    input.nowMillis - purchaseStarted < PurchaseStarts.FOLLOW_UP_MILLIS
  ) {
    return RETRY_AFTER_PURCHASE_SECONDS;
  }
  const ended = epochMillis(input.expiredAt);
  const endedDays = ended === null ? 0 : (input.nowMillis - ended) / DAY_MILLIS;
  if (endedDays < 7) return RETRY_FIRST_WEEK_SECONDS;
  return endedDays <= 30 ? RETRY_FIRST_MONTH_SECONDS : RETRY_LATER_SECONDS;
};

/**
 * What both recovery endpoints answer for a refusal of the plan: the typed refusal with
 * `retryAt`. A purchase start that cannot be read leaves the usual interval.
 */
export const recoveryRefusal = Effect.fnUntraced(function* (refusal: PlanRefusal) {
  const db = yield* RelayDb.RelayDb;
  const purchaseStartedAt = yield* PurchaseStarts.startedAt(db, refusal).pipe(
    Effect.orElseSucceed(() => null),
  );
  const now = yield* DateTime.now;
  const retryAt = DateTime.formatIso(
    DateTime.add(now, {
      seconds: retrySeconds({
        nowMillis: DateTime.toEpochMillis(now),
        expiredAt: refusal._tag === "PlanExpired" ? refusal.expiredAt : null,
        purchaseStartedAt,
      }),
    }),
  );
  const traceId = yield* currentTraceId;
  if (refusal._tag === "PlanExpired") {
    return yield* new RelayPlanExpiredError({
      code: "plan_expired",
      expiredAt: refusal.expiredAt,
      retryAt,
      traceId,
    });
  }
  return yield* new RelayPlanFullError({
    code: "plan_full",
    limit: refusal.limit,
    computersOn: refusal.computersOn as ReadonlyArray<RelayPlanComputer>,
    retryAt,
    traceId,
  });
});
