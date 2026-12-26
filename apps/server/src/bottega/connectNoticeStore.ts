/**
 * [INPUT]: The host database, a just-trusted device key and its verified mint identity, if any.
 * [OUTPUT]: An immutable event id per grant, with an explicit marker for a manual approval.
 * [POS]: Runs inside the transaction that records device trust. It never changes trust itself.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ConnectNoticeIdentity } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

const isIdentity = Schema.is(ConnectNoticeIdentity);
const isSignInId = Schema.is(ConnectNoticeIdentity.fields.signInId);

export interface NoticeRow {
  readonly eventId: string;
  readonly proofKeyThumbprint: string;
  readonly userId: string | null;
  readonly signInId: string | null;
  readonly occurredAt: number;
  readonly reauthorized: number;
}

export const recordConnectNotice = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  key: string,
  now: number,
  approved: boolean,
  identity?: ConnectNoticeIdentity,
) {
  const [device] = yield* sql<{ signInId: string | null }>`
    SELECT json_extract(client_json, '$.signInId') AS signInId
    FROM auth_connect_devices WHERE proof_key_thumbprint = ${key}
  `;
  if (!device) return;
  const signInId = isSignInId(device.signInId) ? device.signInId : null;
  const userId = isIdentity(identity) && identity.signInId === signInId ? identity.userId : null;
  if (userId !== null) {
    // An authenticated key replacement ends the old confirmation, never the old grant itself.
    yield* sql`UPDATE bottega_connect_notices SET retired = 1 WHERE retired = 0
      AND user_id = ${userId} AND sign_in_id = ${signInId} AND proof_key_thumbprint <> ${key}`;
  }
  const [prior] = yield* sql<
    Pick<NoticeRow, "signInId" | "userId" | "eventId"> & { approved: number }
  >`
    SELECT event_id AS eventId, sign_in_id AS signInId, user_id AS userId, approved
    FROM bottega_connect_notices WHERE proof_key_thumbprint = ${key} AND retired = 0
  `;
  if (prior && prior.signInId === signInId) {
    if (prior.userId === userId) return;
    // A waiting request can be approved before the first verified exchange.
    if (prior.approved && prior.userId === null) {
      yield* sql`UPDATE bottega_connect_notices SET user_id = ${userId} WHERE event_id = ${prior.eventId}`;
      return;
    }
  }
  if (prior) {
    yield* sql`UPDATE bottega_connect_notices SET retired = 1 WHERE event_id = ${prior.eventId}`;
  }
  yield* sql`
    INSERT INTO bottega_connect_notices
      (event_id, proof_key_thumbprint, user_id, sign_in_id, occurred_at, approved, reauthorized)
    VALUES (lower(hex(randomblob(16))), ${key}, ${userId}, ${signInId}, ${now}, ${approved ? 1 : 0},
      EXISTS (SELECT 1 FROM bottega_connect_notices
        WHERE retired <> 0 AND user_id IS ${userId} AND sign_in_id IS ${signInId}
          AND (user_id IS NOT NULL OR proof_key_thumbprint = ${key})))
  `;
});
