/**
 * [INPUT]: A linked test host, the relay HTTP client with a local transport and live session stores.
 * [OUTPUT]: Ordering, isolation and replay tests for Connect revocations racing with renewal.
 * [POS]: Exercises the host adapter without signing in to an external account or starting a tunnel.
 * [PROTOCOL]: Update this header when making changes.
 */
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as Socket from "effect/socket/Socket";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as TestClock from "effect/testing/TestClock";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import { linkComputerWithRemoteControlOn } from "../auth/connectSecrets.testkit.ts";
import { makeDpopKey } from "../auth/dpop.testkit.ts";
import * as HostPowerMonitor from "../background/HostPowerMonitor.ts";
import { RELAY_URL_SECRET } from "../cloud/config.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { startConnectChecks } from "./connectCheckRelay.ts";

const host = EnvironmentAuth.layer.pipe(
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provide(ServerEnvironment.layerIdentity),
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "bottega-host-checks-" })),
  // TestClock drives both time sources. The Linux uptime path has separate clock samples.
  Layer.provide(Layer.succeed(HostProcess.Platform, "darwin")),
  Layer.provide(
    ConfigProvider.layer(ConfigProvider.fromUnknown({ BOTTEGA_CONNECT_HOST_CHECKS: true })),
  ),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

it.effect(
  "waits for revocation before forwarding bytes or acknowledging, and replays a lost receipt safely",
  () =>
    Effect.gen(function* () {
      const auth = yield* EnvironmentAuth.EnvironmentAuth;
      const sessions = yield* SessionStore.SessionStore;
      const store = yield* sessions.connectStore;
      const checks = yield* auth.connectChecks;
      const secrets = yield* ServerSecretStore.ServerSecretStore;
      yield* linkComputerWithRemoteControlOn(secrets);
      yield* secrets.set(RELAY_URL_SECRET, new TextEncoder().encode("https://relay.test"));
      const key = makeDpopKey();
      const peer = EnvironmentId.make("peer");
      const userId = "user_linked_1";
      const original = connectSignInId("original");
      const nextLogin = connectSignInId("next");
      let record = {
        version: 1,
        signInId: original,
        proofKeyThumbprint: key.thumbprint,
        environmentId: peer,
      };
      const sent: string[] = [];
      let revoked = false;
      let peerPending = false;
      let lost = true;
      let unauthorized = false;
      const pending = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      const transport = HttpClient.make((request) =>
        Effect.gen(function* () {
          expect(request.headers.authorization).toBe("Bearer env-cred-1");
          const payload =
            request.body._tag === "Uint8Array"
              ? JSON.parse(new TextDecoder().decode(request.body.body))
              : null;
          if (request.url.endsWith("/revocations/ack")) {
            if (peerPending) {
              sent.push(payload.applied ? "premature receipt" : "pending");
              expect(yield* store.load).toMatchObject({ version: record.version, pending: null });
              return HttpClientResponse.fromWeb(
                request,
                Response.json({ version: record.version, acknowledged: false }),
              );
            }
            expect(payload).toEqual({ userId, version: record.version, applied: true });
            expect(yield* store.load).toMatchObject({ version: record.version, pending: null });
            expect(yield* store.deniedVersion(userId, key.thumbprint, original)).toBe(1);
            const live = yield* auth.listSessions();
            expect(live.some((s) => s.client.signInId === original || s.client.peerLink)).toBe(
              false,
            );
            sent.push("receipt");
            return HttpClientResponse.fromWeb(
              request,
              lost
                ? new Response("unavailable", { status: 503 })
                : Response.json({ version: record.version, acknowledged: true }),
            );
          }
          expect(request.url).toBe(
            "https://relay.test/v1/environments/" + checks.environmentId + "/revocations/check",
          );
          expect(payload.userId).toBe(userId);
          if (unauthorized) {
            return HttpClientResponse.fromWeb(
              request,
              Response.json(
                {
                  _tag: "RelayAuthInvalidError",
                  code: "auth_invalid",
                  reason: "invalid_bearer",
                  traceId: "example",
                },
                { status: 401 },
              ),
            );
          }
          if (revoked) {
            yield* Deferred.succeed(pending, undefined);
            yield* Deferred.await(release);
          }
          return HttpClientResponse.fromWeb(
            request,
            Response.json({
              userId,
              environmentId: checks.environmentId,
              complete: true,
              unchanged: false,
              checkedAt: DateTime.formatIso(yield* DateTime.now),
              version: revoked ? record.version : 0,
              count: revoked ? 1 : 0,
              records: revoked ? [record] : [],
            }),
          );
        }).pipe(Effect.orDie),
      );

      const lock = yield* Semaphore.make(1);
      yield* startConnectChecks(lock.withPermits(1), {
        retireForSignOut: (_, first) =>
          Effect.gen(function* () {
            if (first) {
              expect(first.environmentId).toBe(peer);
              yield* first.applied.pipe(Effect.orDie);
              peerPending = true;
              sent.push("unlink");
            } else if (sent.filter((action) => action === "pending").length === 2) {
              peerPending = false;
            }
            return !peerPending;
          }),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(HttpClient.HttpClient, transport),
            Layer.effect(HostPowerMonitor.HostPowerMonitor, HostPowerMonitor.make()),
            ServerSettingsService.layerTest(),
          ),
        ),
      );
      expect((yield* checks.awaitWindow)?.evidence.version).toBe(0);
      const exchange = Effect.fnUntraced(function* (signInId: string, presented?: string) {
        const mint = yield* auth.issueConnectCredential({
          proofKeyThumbprint: key.thumbprint,
          requireApproval: false,
          relay: { userId, signInId },
        });
        return yield* auth.exchangeBootstrapCredentialForAccessToken(
          mint.credential,
          undefined,
          {
            deviceType: "desktop",
            environmentId: peer,
            ...(presented ? { signInId: presented } : {}),
          },
          { proofKeyThumbprint: key.thumbprint },
        );
      });
      expect((yield* exchange(original, nextLogin).pipe(Effect.flip))._tag).toBe(
        "ServerAuthInvalidCredentialError",
      );
      const initial = yield* exchange(original);
      const [phone] = yield* auth.listConnectDevices();
      expect(phone?.notice).toMatchObject({ verified: true, approved: false });
      expect(phone?.client?.signInId).toBe(original);
      const session = yield* sessions.verify(initial.access_token);
      yield* sessions.issue({
        subject: "mcp-client",
        peerLink: true,
        client: { deviceType: "bot", environmentId: peer },
      });
      const independent = yield* sessions.issue({
        subject: "one-time-token",
        proofKeyThumbprint: key.thumbprint,
      });
      const socket = sessions.guardSocket(session)(
        Socket.make({
          reader: Effect.succeed({
            pull: Effect.succeed(["command"] as const),
            upgrade: () => Effect.void,
          }),
          writer: Effect.succeed({
            write: () =>
              Effect.sync(() => {
                sent.push("frame");
              }),
            writeAll: () =>
              Effect.sync(() => {
                sent.push("frames");
              }),
          }),
        }),
      );
      const reader = yield* socket.reader;
      const writer = yield* socket.writer;
      const consuming = yield* Deferred.make<void>();
      const consumed = yield* Deferred.make<void>();
      const renewal = yield* Effect.forkChild(
        auth
          .renewAccessToken(
            initial.access_token,
            key.thumbprint,
            Deferred.succeed(consuming, undefined).pipe(Effect.andThen(Deferred.await(consumed))),
          )
          .pipe(Effect.result),
      );
      yield* Deferred.await(consuming);
      yield* TestClock.adjust("1 second");
      revoked = true;
      const request = yield* Effect.forkChild(checks.request({ account: userId, version: 1 }));
      yield* Deferred.await(pending);
      const read = yield* Effect.forkChild(reader.pull, { startImmediately: true });
      const write = yield* Effect.forkChild(writer.write("private"), { startImmediately: true });
      const verify = yield* Effect.forkChild(
        sessions.verify(initial.access_token).pipe(Effect.result),
      );
      expect(read.pollUnsafe()).toBeUndefined();
      expect(write.pollUnsafe()).toBeUndefined();
      yield* Deferred.succeed(consumed, undefined);
      expect((yield* Fiber.join(renewal))._tag).toBe("Failure");
      yield* Deferred.succeed(release, undefined);
      expect(yield* Fiber.join(request)).toBe(false);
      expect((yield* Fiber.await(read))._tag).toBe("Failure");
      expect((yield* Fiber.await(write))._tag).toBe("Failure");
      expect((yield* Fiber.join(verify))._tag).toBe("Failure");
      expect(sent).toEqual(["unlink", "pending"]);
      // The old login is blocked, but a different manager can reconcile the retired session.
      expect((yield* checks.window)?.evidence.version).toBe(record.version);
      const next = yield* exchange(nextLogin);
      expect((yield* sessions.verify(next.access_token)).client.signInId).toBe(nextLogin);
      yield* TestClock.adjust("100 millis");
      expect(yield* checks.request("poll")).toBe(false);
      expect(sent).toEqual(["unlink", "pending", "pending"]);
      yield* TestClock.adjust("100 millis");
      expect(yield* checks.request("poll")).toBe(false);
      expect(sent.splice(0)).toEqual(["unlink", "pending", "pending", "receipt"]);
      expect((yield* sessions.verify(independent.token)).sessionId).toBe(independent.sessionId);
      const refused = yield* auth
        .renewAccessToken(initial.access_token, key.thumbprint, Effect.void)
        .pipe(Effect.flip);
      expect(refused).toMatchObject({ connectRefusalReason: "signed_out" });
      const [replacement] = yield* auth.listConnectDevices();
      expect(replacement?.notice?.verified).toBe(true);
      expect(replacement?.notice?.eventId).not.toBe(phone?.notice?.eventId);
      lost = false;
      yield* TestClock.adjust("1 second");
      expect(yield* checks.request("poll")).toBe(true);
      expect(sent).toEqual(["receipt"]);
      expect((yield* sessions.verify(next.access_token)).client.signInId).toBe(nextLogin);
      expect(yield* exchange(original).pipe(Effect.flip)).toMatchObject({
        connectRefusalReason: "signed_out",
      });
      // The peer has already connected on a new login and a different device key.
      record = {
        ...record,
        version: 2,
        proofKeyThumbprint: "retired-key",
        signInId: connectSignInId("retired"),
      };
      yield* TestClock.adjust("1 second");
      expect(yield* checks.request("poll")).toBe(true);
      expect(sent).toEqual(["receipt", "receipt"]);
      expect((yield* sessions.verify(next.access_token)).client.signInId).toBe(nextLogin);
      // A stop between saving the denial and removing the row must not resurrect HTTP access.
      yield* store.deny(userId, { proofKeyThumbprint: key.thumbprint, signInId: nextLogin });
      expect((yield* sessions.verify(next.access_token).pipe(Effect.result))._tag).toBe("Failure");
      unauthorized = true;
      yield* checks.request("poll");
      expect(yield* checks.window).toBeUndefined();
      expect((yield* sessions.verify(next.access_token).pipe(Effect.result))._tag).toBe("Failure");
      expect((yield* sessions.verify(independent.token)).sessionId).toBe(independent.sessionId);
    }).pipe(Effect.provide(host)),
);
