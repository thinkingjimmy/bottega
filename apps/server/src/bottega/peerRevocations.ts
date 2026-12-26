/**
 * [INPUT]: Peer link rows, the local secret store, and receiver-confirmed session revocations.
 * [OUTPUT]: Per-session pending receipts and independent retries for sign-out.
 * [POS]: A paused host can finish sign-out without exposing retired sessions to link lookup.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PeerLinkError, PeerRevocation } from "@t3tools/contracts/peerLink";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Semaphore from "effect/Semaphore";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";

import type { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import { LEGACY_PEER_REFERENCE_PREFIX } from "./revokeRetiredPeerSession.ts";

type RetiredGrant = PeerRevocation & {
  readonly secret_name: string;
  readonly urls_json: string;
  readonly replacement_urls: string | null;
  readonly pending: number;
};
export type RetireForSignOut = (
  receipt: { readonly userId: string; readonly version: number },
  first?: {
    readonly environmentId: EnvironmentId;
    readonly applied: Effect.Effect<unknown, SqlError.SqlError>;
  },
) => Effect.Effect<boolean, PeerLinkError>;

export function makePeerRevocations(
  sql: SqlClient.SqlClient,
  secrets: ServerSecretStore["Service"],
  lock: Semaphore.Semaphore,
  revokeAtPeer: (id: EnvironmentId, urls: string, token: string) => Effect.Effect<boolean>,
  failStorage: (cause: unknown) => Effect.Effect<never, PeerLinkError>,
) {
  const identifyLegacyGrant = (environmentId: EnvironmentId) =>
    sql`
    UPDATE peer_environment_links SET peer_session_id=${LEGACY_PEER_REFERENCE_PREFIX} || lower(hex(randomblob(16)))
    WHERE environment_id=${environmentId} AND peer_session_id IS NULL
  `.pipe(Effect.catch(failStorage));
  const pendingRevocations = sql<PeerRevocation>`
    SELECT environment_id AS environmentId, session_id AS sessionId
    FROM bottega_pending_peer_revocations ORDER BY environment_id, session_id
  `.pipe(NodeSqliteClient.readOnly, Effect.catch(failStorage));
  const confirmRevocation = Effect.fn("peerRevocations.confirm")(function* ({
    environmentId,
    sessionId,
  }: PeerRevocation) {
    // Commit the receiver's confirmation before any irreversible file operation.
    const [retired] = yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`DELETE FROM bottega_pending_peer_revocations
        WHERE environment_id=${environmentId} AND session_id=${sessionId}`;
        yield* sql`UPDATE peer_environment_links SET revocation_error=NULL
        WHERE environment_id=${environmentId} AND revocation_error IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM bottega_pending_peer_revocations WHERE environment_id=${environmentId})`;
        return yield* sql<{
          secret_name: string;
        }>`SELECT secret_name FROM bottega_sign_out_delegations
      WHERE environment_id=${environmentId} AND session_id=${sessionId}`;
      }),
    );
    // A confirmed row doubles as a cleanup journal. Removing a missing secret is safe.
    if (retired) {
      yield* secrets.remove(retired.secret_name);
      yield* sql`DELETE FROM bottega_sign_out_delegations
        WHERE environment_id=${environmentId} AND session_id=${sessionId} AND secret_name=${retired.secret_name}`;
    }
  }, Effect.catch(failStorage));

  const drop = Effect.fn("peerRevocations.drop")(function* (environmentId: EnvironmentId) {
    yield* identifyLegacyGrant(environmentId);
    return yield* sql<{
      secret_name: string;
      urls_json: string;
      peer_session_id: PeerRevocation["sessionId"];
    }>`
      DELETE FROM peer_environment_links WHERE environment_id = ${environmentId}
      RETURNING secret_name, urls_json, peer_session_id`;
  });
  const removeGrant = (environmentId: EnvironmentId) =>
    lock
      .withPermits(1)(sql.withTransaction(drop(environmentId)))
      .pipe(Effect.catch(failStorage));

  const retireForSignOut: RetireForSignOut = Effect.fn("peerRevocations.retireForSignOut")(
    function* (
      { userId, version }: Parameters<RetireForSignOut>[0],
      first?: Parameters<RetireForSignOut>[1],
    ) {
      // The denial's applied version and the original session reference must survive a crash together.
      if (first) {
        yield* lock.withPermits(1)(
          sql.withTransaction(
            Effect.gen(function* () {
              const [row] = yield* drop(first.environmentId);
              if (row)
                yield* sql`INSERT INTO bottega_sign_out_delegations
          (account,version,environment_id,session_id,secret_name,urls_json)
          VALUES (${userId},${version},${first.environmentId},${row.peer_session_id},${row.secret_name},${row.urls_json})`;
              yield* first.applied;
            }),
          ),
        );
      }
      const [row] = yield* sql<RetiredGrant>`
      SELECT old.environment_id AS environmentId, old.session_id AS sessionId,
        old.secret_name, old.urls_json, active.urls_json AS replacement_urls,
        EXISTS(SELECT 1 FROM bottega_pending_peer_revocations p
          WHERE p.environment_id=old.environment_id AND p.session_id=old.session_id) AS pending
      FROM bottega_sign_out_delegations old
      LEFT JOIN peer_environment_links active ON active.environment_id=old.environment_id
      WHERE old.account=${userId} AND old.version=${version}`;
      if (!row) return true;
      if (!row.pending) {
        yield* confirmRevocation(row);
        return true;
      }
      const token = yield* secrets.get(row.secret_name);
      if (Option.isNone(token)) return false;
      // A managed tunnel may disappear at sign-out. A newly verified route can
      // deliver the old revocation, never the replacement grant or its token.
      const retired = new TextDecoder().decode(token.value);
      const ended =
        (row.replacement_urls !== null &&
          row.replacement_urls !== row.urls_json &&
          (yield* revokeAtPeer(row.environmentId, row.replacement_urls, retired))) ||
        (yield* revokeAtPeer(row.environmentId, row.urls_json, retired));
      if (ended) yield* confirmRevocation(row);
      return ended;
    },
    Effect.catch(failStorage),
  );
  return {
    identifyLegacyGrant,
    pendingRevocations,
    confirmRevocation,
    retireForSignOut,
    removeGrant,
  };
}
