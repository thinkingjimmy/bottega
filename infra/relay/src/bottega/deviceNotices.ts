/**
 * [INPUT]: An authenticated environment and the login event that host verified.
 * [OUTPUT]: Event-specific read receipts and explicit, login-specific device confirmations.
 * [POS]: The relay never grants access here. It reads revocations but only writes notice rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  CONNECT_NOTICE_LIFETIME_MS,
  type ConnectNoticeResult,
  type RelayDeviceNoticeRequest,
} from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { and, eq, exists, gt, isNull, lt, lte, ne, notExists, or } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { RelayDb } from "../db.ts";
import { accountLock } from "../environments/ManagedTunnelLimits.ts";
import {
  relayAccountDeletions as deletion,
  relayEnvironmentLinks as link,
} from "../persistence/schema.ts";
import { deviceNotices as notice, revocations } from "./schema.ts";

const currentOrigin = and(
  eq(link.userId, notice.userId),
  eq(link.environmentId, notice.environmentId),
  isNull(link.revokedAt),
);

type Host = { readonly environmentId: string; readonly environmentPublicKey: string };

export const syncDeviceNotice = Effect.fn("relay.deviceNotices.sync")(function* (
  host: Host,
  request: RelayDeviceNoticeRequest,
): Effect.fn.Return<ConnectNoticeResult, never, RelayDb> {
  const { userId, signInId, proofKeyThumbprint, eventId, action, occurredAt } = request;
  const { environmentId } = host;
  const unavailable = { eventId, status: "unavailable", canConfirm: false } as const;
  if (action !== "forget" && isHidden("connect-notice-sync")) return unavailable;
  const db = yield* RelayDb;
  const login = and(eq(notice.userId, userId), eq(notice.signInId, signInId));
  const transaction = Effect.gen(function* () {
    // Serialize decisions with account revocation. A receipt can never acknowledge one.
    yield* db.execute(accountLock(userId));
    const now = yield* Clock.currentTimeMillis;
    const expiresAt = occurredAt + CONNECT_NOTICE_LIFETIME_MS;
    if (occurredAt > now || now >= expiresAt) return unavailable;
    const [active] = yield* db
      .select({ createdAt: link.createdAt })
      .from(link)
      .where(
        and(
          eq(link.userId, userId),
          eq(link.environmentId, environmentId),
          eq(link.environmentPublicKey, host.environmentPublicKey),
          isNull(link.revokedAt),
          notExists(db.select().from(deletion).where(eq(deletion.userId, userId))),
          notExists(
            db
              .select()
              .from(revocations)
              .where(
                and(
                  eq(revocations.userId, userId),
                  eq(revocations.signInId, signInId),
                  eq(revocations.proofKeyThumbprint, proofKeyThumbprint),
                ),
              ),
          ),
        ),
      )
      .for("share");
    if (!active || !(Date.parse(active.createdAt) <= occurredAt)) return unavailable;
    const receipts = yield* db
      .select()
      .from(notice)
      .where(
        and(login, gt(notice.expiresAt, now), exists(db.select().from(link).where(currentOrigin))),
      );
    const rows = receipts.filter((row) => row.proofKeyThumbprint === proofKeyThumbprint);
    const own = rows.find((row) => row.environmentId === environmentId && row.eventId === eventId);
    if (own && own.expiresAt !== expiresAt) return unavailable;
    if (own?.state === "retired") {
      // A lost response can cause another invalidation. No other action can revive a retired event.
      return action === "forget"
        ? ({ eventId, status: "read", canConfirm: false } as const)
        : unavailable;
    }
    // The new key can first reach another computer. A delayed older event cannot
    // invalidate the replacement. All receipts use the same lifetime from event time.
    if (
      action !== "forget" &&
      receipts.some(
        (row) =>
          row.proofKeyThumbprint !== proofKeyThumbprint &&
          row.state !== "retired" &&
          row.expiresAt < expiresAt,
      )
    ) {
      yield* db
        .update(notice)
        .set({ state: "retired" })
        .where(
          and(
            login,
            ne(notice.proofKeyThumbprint, proofKeyThumbprint),
            lt(notice.expiresAt, expiresAt),
          ),
        );
    }
    if (action === "inspect") {
      const recognized =
        !request.reauthorized &&
        rows.some((row) => row.state === "confirmed" && row.environmentId !== environmentId);
      return {
        eventId,
        status: own ? "read" : recognized ? "recognized" : "unread",
        canConfirm: own?.state !== "confirmed" && !recognized,
        ...(own?.state === "confirmed" || recognized ? { confirmed: true as const } : {}),
      } satisfies ConnectNoticeResult;
    }
    const state = action === "forget" ? "retired" : action === "confirm" ? "confirmed" : "read";
    if (!own || action === "forget" || (own.state === "read" && action === "confirm")) {
      yield* db
        .insert(notice)
        .values({ userId, signInId, proofKeyThumbprint, environmentId, eventId, state, expiresAt })
        .onConflictDoUpdate({
          target: [
            notice.userId,
            notice.signInId,
            notice.proofKeyThumbprint,
            notice.environmentId,
            notice.eventId,
          ],
          set: { state },
        });
    }
    return { eventId, status: "read", canConfirm: false } as const;
  });
  return yield* db.$client
    .withTransaction(transaction)
    .pipe(Effect.orElseSucceed(() => unavailable));
});

export const pruneDeviceNotices = Effect.gen(function* () {
  const db = yield* RelayDb;
  yield* db.delete(notice).where(
    or(
      lte(notice.expiresAt, yield* Clock.currentTimeMillis),
      notExists(db.select().from(link).where(currentOrigin)),
      exists(db.select().from(deletion).where(eq(deletion.userId, notice.userId))),
      exists(
        db
          .select()
          .from(revocations)
          .where(
            and(
              eq(revocations.userId, notice.userId),
              eq(revocations.signInId, notice.signInId),
              eq(revocations.proofKeyThumbprint, notice.proofKeyThumbprint),
            ),
          ),
      ),
    ),
  );
}).pipe(Effect.withSpan("relay.deviceNotices.prune"));
