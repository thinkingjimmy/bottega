/**
 * [INPUT]: A host access snapshot, the current authenticated principal and a test relay.
 * [OUTPUT]: Coverage for the management and prior-trust boundary on both reads and confirmations.
 * [POS]: A login must not be able to suppress the alert it generated.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthAccessWriteScope, CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as Layer from "effect/Layer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as PairingGrantStore from "../auth/PairingGrantStore.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { ServerEnvironmentIdentity } from "../environment/ServerEnvironment.ts";
import {
  CLOUD_LINKED_USER_ID,
  CLOUD_LINK_REVOKED,
  RELAY_URL_SECRET,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";

import * as ServerConfig from "../config.ts";
import { layerMemory } from "../persistence/Sqlite.ts";
import { makeDeviceNoticeSync, resolveNoticeRequest } from "./deviceNotices.ts";

it.effect("requires another, earlier manager and a verified login for every shared mutation", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const key = "k".repeat(43);
    const other = "x".repeat(43);
    const eventId = "a".repeat(32);
    const login = "b".repeat(32);
    const actorLogin = "c".repeat(32);
    const sessionId = AuthSessionId.make("manager");
    yield* sql`INSERT INTO auth_sessions
      (session_id, subject, scopes, method, client_device_type, issued_at, expires_at,
        proof_key_thumbprint, client_sign_in_id)
      VALUES (${sessionId}, ${CLOUD_CONNECT_SUBJECT}, '["access:write"]', 'dpop-access-token',
        'mobile', '1970-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', ${other}, ${actorLogin})`;
    yield* sql`INSERT INTO bottega_connect_notices
      (event_id, proof_key_thumbprint, user_id, sign_in_id, occurred_at, approved, reauthorized)
      VALUES (${eventId}, ${key}, 'owner', ${login}, 200, 0, 0),
      (${"d".repeat(32)}, ${other}, 'owner', ${actorLogin}, 100, 0, 0)`;
    const manager = {
      sessionId,
      subject: CLOUD_CONNECT_SUBJECT,
      proofKeyThumbprint: other,
      method: "dpop-access-token" as const,
      scopes: new Set([AuthAccessWriteScope]),
    };
    for (const action of ["read", "confirm"] as const) {
      const request = { eventId, action };
      expect(yield* resolveNoticeRequest(sql, manager, request)).toMatchObject({
        action,
        proofKeyThumbprint: key,
        userId: "owner",
        signInId: login,
      });
      expect(
        yield* resolveNoticeRequest(sql, { ...manager, scopes: new Set() }, request),
      ).toBeNull();
      expect(
        yield* resolveNoticeRequest(sql, { ...manager, proofKeyThumbprint: key }, request),
      ).toBeNull();
    }
    const request = { eventId, action: "confirm" } as const;
    yield* sql`INSERT INTO bottega_connect_denials(account,device,login) VALUES ('owner', ${other}, ${actorLogin})`;
    expect(yield* resolveNoticeRequest(sql, manager, request)).toBeNull();
    yield* sql`DELETE FROM bottega_connect_denials`;
    yield* sql`UPDATE bottega_connect_notices SET occurred_at = 200 WHERE proof_key_thumbprint = ${other}`;
    expect(yield* resolveNoticeRequest(sql, manager, request)).toBeNull();
    expect(yield* resolveNoticeRequest(sql, manager, { eventId, action: "read" })).toBeNull();
    // An existing read is visible to a later manager, but that manager cannot write one.
    expect(yield* resolveNoticeRequest(sql, manager, { eventId, action: "inspect" })).toMatchObject(
      { eventId },
    );
    yield* sql`UPDATE bottega_connect_notices SET occurred_at = 100, user_id = 'other' WHERE proof_key_thumbprint = ${other}`;
    expect(yield* resolveNoticeRequest(sql, manager, request)).toBeNull();
    yield* sql`UPDATE bottega_connect_notices SET user_id = 'owner', sign_in_id = ${login} WHERE proof_key_thumbprint = ${other}`;
    expect(yield* resolveNoticeRequest(sql, manager, request)).toBeNull();
    const desktop = {
      subject: "desktop-bootstrap",
      sessionId: AuthSessionId.make("desktop"),
      method: "bearer-access-token" as const,
      scopes: manager.scopes,
    };
    yield* sql`INSERT INTO auth_sessions
      (session_id, subject, scopes, method, client_device_type, issued_at, expires_at)
      VALUES (${desktop.sessionId}, ${desktop.subject}, '["access:write"]', ${desktop.method},
        'desktop', '1970-01-01T00:00:00.001Z', '2100-01-01T00:00:00.000Z')`;
    expect(yield* resolveNoticeRequest(sql, desktop, request)).toMatchObject({ eventId });
    yield* sql`UPDATE auth_sessions SET revoked_at = '1970-01-01T00:00:00.002Z' WHERE session_id = ${desktop.sessionId}`;
    expect(yield* resolveNoticeRequest(sql, desktop, request)).toBeNull();
    yield* sql`UPDATE bottega_connect_notices SET user_id = NULL WHERE event_id = ${eventId}`;
    expect(yield* resolveNoticeRequest(sql, manager, request)).toBeNull();
  }).pipe(Effect.provide(layerMemory)),
);

it.effect(
  "sends only the host's verified tuple, stops on a link change and invalidates retired events",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const eventId = "a".repeat(32);
      const login = "b".repeat(32);
      const key = "c".repeat(43);
      const retired = "d".repeat(32);
      const actor = {
        subject: "desktop-bootstrap",
        sessionId: AuthSessionId.make("desktop"),
        method: "bearer-access-token" as const,
        scopes: new Set([AuthAccessWriteScope]),
      };
      yield* sql`INSERT INTO auth_sessions
      (session_id, subject, scopes, method, client_device_type, issued_at, expires_at)
      VALUES (${actor.sessionId}, ${actor.subject}, '["access:write"]', ${actor.method},
        'desktop', '1970-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z')`;
      yield* sql`INSERT INTO bottega_connect_notices
      (event_id, proof_key_thumbprint, user_id, sign_in_id, occurred_at, approved, reauthorized, retired)
      VALUES (${eventId}, ${key}, 'owner', ${login}, 200, 0, 0, 0),
             (${retired}, ${key}, 'owner', ${login}, 100, 0, 0, 1),
             (${"e".repeat(32)}, ${key}, 'owner', ${login}, -3000000000, 0, 0, 1)`;
      const secrets = yield* ServerSecretStore.ServerSecretStore;
      const set = (name: string, value: string) =>
        secrets.set(name, new TextEncoder().encode(value));
      yield* set(CLOUD_LINKED_USER_ID, "owner");
      yield* set(RELAY_URL_SECRET, "https://relay.example.test");
      yield* set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "test-credential");
      const calls = yield* Queue.unbounded<unknown>();
      const grants = yield* PairingGrantStore.PairingGrantStore;
      const changes = yield* Queue.unbounded<string>();
      yield* grants.streamChanges.pipe(
        Stream.runForEach((change) => Queue.offer(changes, change.type)),
        Effect.forkScoped({ startImmediately: true }),
      );
      const sync = yield* makeDeviceNoticeSync.pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(ServerEnvironmentIdentity, {
              getEnvironmentId: Effect.succeed(EnvironmentId.make("test-host")),
            }),
            Layer.succeed(
              HttpClient.HttpClient,
              HttpClient.make((request) =>
                Effect.gen(function* () {
                  expect(request.url).toBe(
                    "https://relay.example.test/v1/environments/test-host/device-notices",
                  );
                  expect(request.headers.authorization).toBe("Bearer test-credential");
                  const raw =
                    request.body._tag === "Uint8Array" ? request.body.body : new Uint8Array();
                  const body = JSON.parse(new TextDecoder().decode(raw)) as { eventId: string };
                  yield* Queue.offer(calls, body);
                  return HttpClientResponse.fromWeb(
                    request,
                    Response.json({ eventId: body.eventId, status: "read", canConfirm: false }),
                  );
                }),
              ),
            ),
          ),
        ),
      );
      const action = { eventId, action: "confirm" } as const;
      expect((yield* sync(actor, action)).status).toBe("read");
      expect(yield* Queue.take(changes)).toBe("connectDevicesChanged");
      const target = {
        userId: "owner",
        signInId: login,
        proofKeyThumbprint: key,
        reauthorized: false,
      };
      const sent = [yield* Queue.take(calls), yield* Queue.take(calls)];
      expect(sent).toContainEqual({ ...target, ...action, occurredAt: 200 });
      expect(sent).toContainEqual({
        ...target,
        eventId: retired,
        action: "forget",
        occurredAt: 100,
      });
      expect(
        yield* sql`SELECT event_id FROM bottega_connect_notices WHERE retired <> 0`,
      ).toHaveLength(1);
      yield* set(CLOUD_LINKED_USER_ID, "other");
      expect((yield* sync(actor, action)).status).toBe("unavailable");
      yield* set(CLOUD_LINKED_USER_ID, "owner");
      yield* set(CLOUD_LINK_REVOKED, "true");
      expect((yield* sync(actor, action)).status).toBe("unavailable");
      expect(yield* Queue.size(calls)).toBe(0);
      expect(yield* Queue.size(changes)).toBe(0);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(PairingGrantStore.layer, ServerSecretStore.layer).pipe(
          Layer.provideMerge(layerMemory),
          Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "connect-notices-test-" })),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
    ),
);
