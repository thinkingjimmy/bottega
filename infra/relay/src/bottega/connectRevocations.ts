/**
 * [INPUT]: Authenticated account or environment, active links and the relay database.
 * [OUTPUT]: Durable per-login revocations, signed wakeups, complete checks and per-host receipts.
 * [POS]: Connect relay. The account lock orders publication, checks, receipts and deletion.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ConnectRevocationCheck,
  ConnectRevocationProgress,
  ConnectRevocationReceipt,
  ConnectRevocationSubmission,
} from "@t3tools/contracts/bottega";
import {
  RelayClientPrincipal,
  RelayEnvironmentPrincipal,
  RelayInternalError,
} from "@t3tools/contracts/relay";
import { hostKeyThumbprint } from "@t3tools/shared/hostRequest";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HttpApiError from "effect/http-api/HttpApiError";

import { RelayDb } from "../db.ts";
import { EnvironmentLinks } from "../environments/EnvironmentLinks.ts";
import { linkCreator } from "./connectLogin.ts";
import { EnvironmentConnector } from "../environments/EnvironmentConnector.ts";
import { accountLock } from "../environments/ManagedTunnelLimits.ts";
import { relayAccountDeletions, relayEnvironmentLinks as link } from "../persistence/schema.ts";
import { outstanding, revocations } from "./revocationSchema.ts";

const isDenied = Schema.is(HttpApiError.Unauthorized);
const denied = () => new HttpApiError.Unauthorized({});
const persistenceError = (error: unknown) =>
  isDenied(error)
    ? error
    : new RelayInternalError({
        code: "internal_error",
        reason: "persistence_failed",
        traceId: "unavailable",
      });

const serialized = <A, E, R>(userId: string, action: Effect.Effect<A, E, R>) =>
  RelayDb.use((db) =>
    db.$client.withTransaction(Effect.andThen(db.execute(accountLock(userId)), action)),
  ).pipe(Effect.mapError(persistenceError));

const latest = (userId: string) =>
  RelayDb.use((db) =>
    db
      .select({ version: revocations.version })
      .from(revocations)
      .where(eq(revocations.userId, userId))
      .orderBy(desc(revocations.version))
      .limit(1)
      .pipe(Effect.map(([row]) => row?.version ?? 0)),
  );

const login = (userId: string, proofKey: string, signInId: string | undefined) =>
  and(
    eq(revocations.userId, userId),
    eq(revocations.proofKeyThumbprint, proofKey),
    signInId === undefined ? undefined : eq(revocations.signInId, signInId),
  );

// A pre-upgrade token with no session binding cannot mint again for a revoked key.
export const requireActiveLogin = Effect.fnUntraced(function* (
  userId: string,
  proofKey: string,
  signInId: string | undefined,
) {
  const db = yield* RelayDb;
  const [revoked] = yield* db
    .select({ version: revocations.version })
    .from(revocations)
    .where(login(userId, proofKey, signInId))
    .limit(1)
    .pipe(Effect.mapError(persistenceError));
  if (revoked) return yield* denied();
});

// Keep teardown errors separate from the durable receipt. A retry after a lost reply
// must never authorize the deletion of a replacement link, even under the same key.
export const removeLink = Effect.fnUntraced(
  function* <E, R>(
    { userId, target }: ConnectRevocationSubmission,
    unlink: (input: {
      userId: string;
      environmentId: EnvironmentId;
      expectedCreator: string;
    }) => Effect.Effect<boolean, E, R>,
  ) {
    const { environmentId, proofKeyThumbprint, signInId } = target;
    const expectedCreator = linkCreator(proofKeyThumbprint, signInId);
    if (!environmentId || !expectedCreator) return "unverified" as const;
    const links = yield* EnvironmentLinks;
    const current = yield* links.getForUser({ userId, environmentId });
    if (current && !current.connectLogin) return "unverified" as const;
    if (
      current &&
      (current.connectLogin?.signInId !== signInId ||
        current.connectLogin.proofKeyThumbprint !== proofKeyThumbprint)
    )
      return "replaced" as const;
    const removed = yield* unlink({ userId, environmentId, expectedCreator });
    return removed || !current ? ("removed" as const) : ("failed" as const);
  },
  Effect.orElseSucceed(() => "failed" as const),
);

export const submit = Effect.fnUntraced(function* ({
  userId,
  target,
  expectedHosts = [],
}: ConnectRevocationSubmission) {
  if (
    (yield* RelayClientPrincipal).userId !== userId ||
    target.environmentId === target.proofKeyThumbprint
  ) {
    return yield* denied();
  }
  const db = yield* RelayDb;
  const publication = yield* serialized(
    userId,
    Effect.gen(function* () {
      const [deleted] = yield* db
        .select({ id: relayAccountDeletions.userId })
        .from(relayAccountDeletions)
        .where(eq(relayAccountDeletions.userId, userId));
      if (deleted) return yield* denied();
      const [existing] = yield* db
        .select()
        .from(revocations)
        .where(login(userId, target.proofKeyThumbprint, target.signInId));
      if (
        existing &&
        existing.targetEnvironmentId !== null &&
        existing.targetEnvironmentId !== target.environmentId
      ) {
        return yield* denied();
      }
      const version = existing?.version ?? (yield* latest(userId)) + 1;
      const hosts = yield* db
        .select({
          id: link.environmentId,
          publicKey: link.environmentPublicKey,
          provider: link.endpointProviderKind,
          enabled: link.managedTunnelsEnabled,
          url: link.endpointHttpBaseUrl,
        })
        .from(link)
        .where(and(eq(link.userId, userId), isNull(link.revokedAt)));
      if (!existing) {
        const recipients = hosts.filter((host) => host.id !== target.environmentId);
        yield* db.insert(revocations).values({
          userId,
          version,
          signInId: target.signInId,
          proofKeyThumbprint: target.proofKeyThumbprint,
          targetEnvironmentId: recipients.length ? (target.environmentId ?? null) : null,
        });
        for (const host of recipients) {
          const hostKey = hostKeyThumbprint(host.publicKey);
          if (!hostKey) return yield* denied();
          yield* db
            .insert(outstanding)
            .values({ userId, version, environmentId: host.id, hostKey });
        }
      }
      const rows = yield* db
        .select()
        .from(outstanding)
        .where(and(eq(outstanding.userId, userId), eq(outstanding.version, version)))
        .orderBy(asc(outstanding.environmentId));
      const pending = rows.map((row) => ({
        environmentId: EnvironmentId.make(row.environmentId),
        status: row.failed ? ("failed" as const) : ("pending" as const),
      }));
      const known = new Set([...hosts.map((h) => h.id), ...rows.map((row) => row.environmentId)]);
      const unverifiedHosts = [...new Set(expectedHosts)].filter(
        (id) => id !== target.environmentId && !known.has(id),
      );
      const notices = hosts.filter(
        (host) =>
          host.enabled &&
          host.provider === "cloudflare_tunnel" &&
          rows.some(
            (row) =>
              row.environmentId === host.id && row.hostKey === hostKeyThumbprint(host.publicKey),
          ),
      );
      return {
        progress: {
          userId,
          version,
          complete: true,
          count: pending.length,
          unverifiedHosts,
          pending,
        } satisfies ConnectRevocationProgress,
        notices,
      };
    }),
  );

  // Never wait for a tunnel under the account lock. An old host's 2xx is not an acknowledgement.
  const connector = yield* EnvironmentConnector;
  yield* Effect.forEach(
    publication.notices,
    (host) =>
      connector
        .notifyStateChanged({
          userId,
          environmentId: host.id,
          httpBaseUrl: host.url,
          revocationVersion: publication.progress.version,
        })
        .pipe(Effect.timeoutOption("2 seconds")),
    { concurrency: 8, discard: true },
  );
  return publication.progress;
});

const requireLink = Effect.fnUntraced(function* (userId: string, environmentId: EnvironmentId) {
  const db = yield* RelayDb;
  const principal = yield* RelayEnvironmentPrincipal;
  const hostKey = hostKeyThumbprint(principal.environmentPublicKey);
  if (principal.environmentId !== environmentId || !hostKey) return yield* denied();
  const [active] = yield* db
    .select({ id: link.environmentId })
    .from(link)
    .where(
      and(
        eq(link.userId, userId),
        eq(link.environmentId, environmentId),
        eq(link.environmentPublicKey, principal.environmentPublicKey),
        isNull(link.revokedAt),
      ),
    );
  if (!active) return yield* denied();
  return hostKey;
});

export const check = (environmentId: EnvironmentId, input: ConnectRevocationCheck) =>
  serialized(
    input.userId,
    Effect.gen(function* () {
      const { userId } = input;
      const hostKey = yield* requireLink(userId, environmentId);
      const db = yield* RelayDb;
      const version = yield* latest(userId);
      if (input.version !== null && input.version > version) return yield* denied();
      const rows = yield* db
        .select({ record: revocations, key: outstanding.hostKey })
        .from(outstanding)
        .innerJoin(
          revocations,
          and(
            eq(outstanding.userId, revocations.userId),
            eq(outstanding.version, revocations.version),
          ),
        )
        .where(and(eq(outstanding.userId, userId), eq(outstanding.environmentId, environmentId)))
        .orderBy(asc(outstanding.version));
      if (rows.some((row) => row.key !== hostKey)) return yield* denied();
      const records = rows.map(({ record }) => ({
        version: record.version,
        signInId: record.signInId,
        proofKeyThumbprint: record.proofKeyThumbprint,
        ...(record.targetEnvironmentId
          ? { environmentId: EnvironmentId.make(record.targetEnvironmentId) }
          : {}),
      }));
      return {
        userId,
        environmentId,
        version,
        checkedAt: DateTime.formatIso(yield* DateTime.now),
        complete: true as const,
        unchanged: version === input.version && records.length === 0,
        count: records.length,
        records,
      };
    }),
  );

export const acknowledge = (environmentId: EnvironmentId, input: ConnectRevocationReceipt) =>
  serialized(
    input.userId,
    Effect.gen(function* () {
      const { userId, version, applied } = input;
      const hostKey = yield* requireLink(userId, environmentId);
      const db = yield* RelayDb;
      const [record] = yield* db
        .select()
        .from(revocations)
        .where(and(eq(revocations.userId, userId), eq(revocations.version, version)));
      if (!record || record.targetEnvironmentId === environmentId) return yield* denied();
      const batch = and(eq(outstanding.userId, userId), eq(outstanding.version, version));
      const recipient = and(batch, eq(outstanding.environmentId, environmentId));
      const [row] = yield* db.select().from(outstanding).where(recipient);
      if (!row) return { version, acknowledged: true };
      if (row.hostKey !== hostKey) return yield* denied();
      if (!applied) {
        yield* db.update(outstanding).set({ failed: true }).where(recipient);
        return { version, acknowledged: false };
      }
      yield* db.delete(outstanding).where(recipient);
      if (
        record.targetEnvironmentId &&
        !(yield* db.select().from(outstanding).where(batch).limit(1)).length
      ) {
        yield* db
          .update(revocations)
          .set({ targetEnvironmentId: null })
          .where(and(eq(revocations.userId, userId), eq(revocations.version, version)));
      }
      return { version, acknowledged: true };
    }),
  );

export const deleteRevocations = Effect.fnUntraced(function* (userId: string) {
  const db = yield* RelayDb;
  yield* db.execute(accountLock(userId));
  yield* db.delete(outstanding).where(eq(outstanding.userId, userId));
  yield* db.delete(revocations).where(eq(revocations.userId, userId));
});
