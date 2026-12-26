/**
 * [INPUT]: The access principal, durable host trust events and an authenticated relay link.
 * [OUTPUT]: Exact-event reads and explicit confirmations from earlier, separate managers.
 * [POS]: The host resolves the account and key locally. No notice operation writes access data.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthAccessWriteScope, CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import {
  CONNECT_NOTICE_LIFETIME_MS,
  RelayDeviceNoticeRequest,
  type ConnectNoticeRequest,
  type ConnectNoticeResult,
} from "@t3tools/contracts/bottega";
import {
  EnvironmentHttpApi,
  type EnvironmentSessionPrincipalShape,
} from "@t3tools/contracts/environmentHttp";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { isSecureRelayUrl } from "@t3tools/shared/relayUrl";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { PairingGrantStore } from "../auth/PairingGrantStore.ts";
import { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import { requireEnvironmentScope } from "../auth/http.ts";
import { CLOUD_LINKED_USER_ID, CLOUD_LINK_REVOKED, readRelayConnection } from "../cloud/config.ts";
import { ServerEnvironmentIdentity } from "../environment/ServerEnvironment.ts";
import { makeRelayEnvironmentClient } from "../relay/relayEnvironmentClient.ts";
import type { NoticeRow } from "./connectNoticeStore.ts";

const unavailable = (eventId: string): ConnectNoticeResult => ({
  eventId,
  status: "unavailable",
  canConfirm: false,
});

const isRequest = Schema.is(RelayDeviceNoticeRequest);

function toRequest(row: NoticeRow, action: RelayDeviceNoticeRequest["action"]) {
  const request = { ...row, action, reauthorized: row.reauthorized === 1 };
  return isRequest(request) ? request : null;
}

export const resolveNoticeRequest = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  actor: EnvironmentSessionPrincipalShape,
  { eventId, action }: ConnectNoticeRequest,
) {
  if (!actor.scopes.has(AuthAccessWriteScope)) return null;
  // A later manager can see existing receipts but cannot write one for an older event.
  const inspect = action === "inspect" ? 1 : 0;
  const [row] = yield* sql<NoticeRow>`
    SELECT n.event_id AS eventId, n.user_id AS userId, n.sign_in_id AS signInId,
      n.proof_key_thumbprint AS proofKeyThumbprint, n.occurred_at AS occurredAt, n.reauthorized
    FROM bottega_connect_notices n
    JOIN auth_sessions s ON s.session_id = ${actor.sessionId} AND s.subject = ${actor.subject}
    WHERE n.event_id = ${eventId} AND n.retired = 0 AND n.approved = 0
      AND s.revoked_at IS NULL AND s.expires_at > ${DateTime.formatIso(yield* DateTime.now)}
      AND NOT EXISTS (SELECT 1 FROM bottega_connect_denials d
        WHERE d.account = n.user_id AND d.device = n.proof_key_thumbprint AND d.login = n.sign_in_id)
      AND (
        (s.subject = 'desktop-bootstrap' AND s.proof_key_thumbprint IS NULL
          AND (${inspect} = 1 OR s.issued_at < strftime('%Y-%m-%dT%H:%M:%fZ', n.occurred_at / 1000.0, 'unixepoch')))
        OR (s.subject = ${CLOUD_CONNECT_SUBJECT} AND s.client_peer_link = 0
          AND s.proof_key_thumbprint = ${actor.proofKeyThumbprint ?? null}
          AND s.proof_key_thumbprint <> n.proof_key_thumbprint AND s.client_sign_in_id <> n.sign_in_id
          AND EXISTS (SELECT 1 FROM bottega_connect_notices m
            WHERE m.proof_key_thumbprint = s.proof_key_thumbprint AND m.retired = 0
              AND m.sign_in_id = s.client_sign_in_id AND m.user_id = n.user_id
              AND (${inspect} = 1 OR m.occurred_at < n.occurred_at)
              AND NOT EXISTS (SELECT 1 FROM bottega_connect_denials d
                WHERE d.account = m.user_id AND d.device = m.proof_key_thumbprint AND d.login = m.sign_in_id)))
      )`;
  return row ? toRequest(row, action) : null;
});

export const makeDeviceNoticeSync = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const grants = yield* PairingGrantStore;
  const secrets = yield* ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const environmentId = yield* (yield* ServerEnvironmentIdentity).getEnvironmentId;
  const send = Effect.fnUntraced(
    function* (payload: RelayDeviceNoticeRequest) {
      const connection = yield* readRelayConnection.pipe(
        Effect.provideService(ServerSecretStore, secrets),
      );
      const owner = yield* secrets.get(CLOUD_LINKED_USER_ID);
      if (
        !connection ||
        !isSecureRelayUrl(connection.url) ||
        Option.isNone(owner) ||
        new TextDecoder().decode(owner.value) !== payload.userId ||
        Option.isSome(yield* secrets.get(CLOUD_LINK_REVOKED))
      )
        return unavailable(payload.eventId);
      const client = yield* makeRelayEnvironmentClient(connection).pipe(
        Effect.provideService(HttpClient.HttpClient, http),
      );
      const result = yield* client.server
        .syncDeviceNotice({ params: { environmentId }, payload })
        .pipe(
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
          Effect.timeout("3 seconds"),
        );
      return result.eventId === payload.eventId ? result : unavailable(payload.eventId);
    },
    (effect, payload) => effect.pipe(Effect.orElseSucceed(() => unavailable(payload.eventId))),
  );

  // A missed invalidation is retried on the next access change or restart, never by a new timer.
  const retirement = yield* Semaphore.make(1);
  const retire = Effect.gen(function* () {
    const cutoff = (yield* Clock.currentTimeMillis) - CONNECT_NOTICE_LIFETIME_MS;
    yield* sql`DELETE FROM bottega_connect_notices
      WHERE retired <> 0 AND (occurred_at <= ${cutoff} OR user_id IS NULL)`;
    const pending = yield* sql<NoticeRow>`
      SELECT event_id AS eventId, user_id AS userId, sign_in_id AS signInId,
        proof_key_thumbprint AS proofKeyThumbprint, occurred_at AS occurredAt, reauthorized
      FROM bottega_connect_notices n WHERE retired = 1
        AND NOT EXISTS (SELECT 1 FROM bottega_connect_denials d
          WHERE d.account = n.user_id AND d.device = n.proof_key_thumbprint AND d.login = n.sign_in_id)`;
    for (const row of pending) {
      const request = toRequest(row, "forget");
      if (request && (yield* send(request)).status === "read") {
        yield* sql`UPDATE bottega_connect_notices SET retired = 2 WHERE event_id = ${row.eventId}`;
      }
    }
  }).pipe(retirement.withPermits(1), Effect.ignore);
  yield* grants.streamChanges.pipe(
    Stream.filter((event) => event.type === "connectDevicesChanged"),
    Stream.runForEach(() => retire),
    Effect.forkScoped({ startImmediately: true }),
  );
  yield* retire.pipe(Effect.forkScoped);

  return Effect.fnUntraced(
    function* (actor: EnvironmentSessionPrincipalShape, request: ConnectNoticeRequest) {
      const fallback = unavailable(request.eventId);
      if (isHidden("connect-notice-sync")) return fallback;
      const payload = yield* resolveNoticeRequest(sql, actor, request);
      if (!payload) return fallback;
      const result = yield* send(payload);
      if (result.status === "unavailable" || !(yield* resolveNoticeRequest(sql, actor, request)))
        return fallback;
      if (request.action !== "inspect") yield* grants.notifyDeviceNoticeChange;
      else if (
        result.canConfirm &&
        !(yield* resolveNoticeRequest(sql, actor, { ...request, action: "confirm" }))
      ) {
        return { ...result, canConfirm: false };
      }
      return result;
    },
    (effect, _, request) => effect.pipe(Effect.orElseSucceed(() => unavailable(request.eventId))),
  );
});

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "deviceNotices",
  Effect.fnUntraced(function* (handlers) {
    const sync = yield* makeDeviceNoticeSync;
    return handlers.handle(
      "syncDeviceNotice",
      Effect.fn("environment.deviceNotices.sync")(function* ({ payload }) {
        const actor = yield* requireEnvironmentScope(AuthAccessWriteScope);
        return yield* sync(actor, payload);
      }),
    );
  }),
);
