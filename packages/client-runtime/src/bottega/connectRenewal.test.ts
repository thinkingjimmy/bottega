/**
 * [INPUT]: Controllable clock, isolated Connect catalog and authenticated socket notifications.
 * [OUTPUT]: LAN renewal, expiry, cancellation, fallback and revocation regression tests.
 * [POS]: Drives the shared authorization service and connection driver on simulated routes.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import {
  AuthAccessTokenType,
  AuthEnvironmentBootstrapTokenType,
  AuthStandardClientScopes,
} from "@t3tools/contracts/auth";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { makeFakePlatform } from "../../testkit/FakePlatform.ts";
import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as TokenStore from "../authorization/tokenStore.ts";
import { BearerConnectionProfile } from "../connection/catalog.ts";
import * as Driver from "../connection/driver.ts";
import {
  BearerConnectionTarget,
  ConnectionBlockedError,
  ConnectionTransientError,
  RelayConnectionTarget,
  type PreparedConnection,
} from "../connection/model.ts";
import * as Resolver from "../connection/resolver.ts";
import {
  ConnectionCatalogDocument,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
  putRemoteDpopTokenInCatalog,
} from "../platform/storageDocument.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RpcSession from "../rpc/session.ts";
import { fetchEnvironmentSessionState } from "../state/environmentSessions.ts";
import {
  ENVIRONMENT_ID,
  ENDPOINT,
  BOOTSTRAP,
  DESCRIPTOR,
  accessToken,
  authInvalid,
  makeHarness,
  requestsTo,
} from "./connectAuthorization.testkit.ts";

const catalogCodec = Schema.fromJsonString(ConnectionCatalogDocument);
const checkTime = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));
const checkedToken = (token: string, expiresIn = 3_600, capped = false, checkedAt = 0) =>
  Response.json({
    access_token: token,
    issued_token_type: AuthAccessTokenType,
    token_type: "DPoP",
    expires_in: expiresIn,
    scope: AuthStandardClientScopes.join(" "),
    connect_checked_at: checkTime(checkedAt),
    ...(capped ? { connect_renewal_capped: true } : {}),
  });

const directEndpoint = {
  httpBaseUrl: "http://lan.example.test",
  wsBaseUrl: "ws://lan.example.test",
};
const connectRequest = { expectedEnvironmentId: ENVIRONMENT_ID };
const lanRequest = { ...connectRequest, directHttpBaseUrl: directEndpoint.httpBaseUrl };
const checkedHost = {
  descriptor: { ...DESCRIPTOR, orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION },
  directDpopWebSocketHeaders: true,
  connectDirectRenewal: true,
  connectLanRenewal: true,
  signInId: "signin-1",
};
const gatedResponse = Effect.gen(function* () {
  const requested = yield* Deferred.make<void>();
  const response = Promise.withResolvers<Response>();
  return {
    requested: Deferred.await(requested),
    resolve: response.resolve,
    fetch: () => {
      Deferred.doneUnsafe(requested, Exit.void);
      return response.promise;
    },
  };
});
const rejectedConnect = (reason: "signed_out" | "disconnected") =>
  Response.json(
    {
      _tag: "EnvironmentAuthInvalidError",
      code: "auth_invalid",
      reason: "invalid_credential",
      connectRefusalReason: reason,
      traceId: "refused",
    },
    { status: 401 },
  );

const revokedSession = () =>
  Response.json(
    {
      _tag: "EnvironmentAuthInvalidError",
      code: "auth_invalid",
      reason: "invalid_credential",
      credentialFailureReason: "session_revoked",
      traceId: "ended",
    },
    { status: 401 },
  );

const learned = (endpoint = directEndpoint) => {
  const profile = new BearerConnectionProfile({
    ...endpoint,
    environmentId: ENVIRONMENT_ID,
    label: DESCRIPTOR.label,
    connectionId: endpoint.httpBaseUrl,
    learned: true,
    authorization: "t3-connect",
  });
  return {
    enabled: true,
    profile: Option.some(profile),
    target: new BearerConnectionTarget({
      environmentId: ENVIRONMENT_ID,
      label: profile.label,
      connectionId: profile.connectionId,
    }),
  };
};

const makeDriver = Effect.fnUntraced(function* (ready: Effect.Effect<void> = Effect.void) {
  const platform = yield* makeFakePlatform();
  const resolver = yield* Resolver.make.pipe(Effect.provide(platform.makeLayer()));
  const checks = yield* Queue.unbounded<{ checkedAt: string }>();
  const observed = yield* Deferred.make<string>();
  const closed = yield* Deferred.make<never, ConnectionTransientError | ConnectionBlockedError>();
  const sockets: PreparedConnection[] = [];
  const driver = yield* Driver.make.pipe(
    Effect.provideService(Resolver.ConnectionResolver, resolver),
    Effect.provideService(RpcSession.RpcSessionFactory, {
      connect: (prepared) =>
        Effect.sync(() => {
          sockets.push(prepared);
          return {
            client: {
              [WS_METHODS.subscribeConnectChecks]: () =>
                Stream.fromQueue(checks).pipe(
                  Stream.tap(({ checkedAt }) => Deferred.succeed(observed, checkedAt)),
                ),
            },
            ready,
            closed: Deferred.await(closed),
          } as unknown as RpcSession.RpcSession;
        }),
    }),
  );
  return { driver, sockets, checks, closed, observed };
});

const expectAuthorized = (
  result: RemoteEnvironmentAuthorization.AuthorizedSocket,
): RemoteEnvironmentAuthorization.AuthorizedRemoteEnvironment => {
  expect("withTicket" in result).toBe(false);
  if ("withTicket" in result) {
    throw new Error("Expected direct AuthorizedRemoteEnvironment result");
  }
  return result;
};

describe("Connect LAN renewal", () => {
  // The tunnel carries only renewal. The socket and HTTP data stay on the learned route.
  it.effect("renews a learned route through the original verified HTTPS tunnel after restart", () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("initial"), checkedToken("renewed")],
      });
      yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization.pipe(
        Effect.flatMap((remote) => remote.authorizeDpop(connectRequest)),
        Effect.provide(harness.layer),
      );
      yield* TestClock.adjust("60 minutes");
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        const http = yield* remote.authorizeDpopHttp(lanRequest);
        const socket = expectAuthorized(
          yield* remote.authorizeDpop({ ...connectRequest, directEndpoint }),
        );
        expect(http.httpBaseUrl).toBe(directEndpoint.httpBaseUrl);
        expect(http.httpAuthorization.accessToken).toBe("renewed");
        expect(socket.socketUrl).toBe(`${directEndpoint.wsBaseUrl}/ws`);
        expect(socket.socketHeaders?.authorization).toBe("DPoP renewed");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        const exchanges = harness.fetch.calls.filter(([url]) =>
          String(url).endsWith("/oauth/token"),
        );
        expect(exchanges.map(([url]) => String(url))).toEqual([
          `${ENDPOINT.httpBaseUrl}/oauth/token`,
          `${ENDPOINT.httpBaseUrl}/oauth/token`,
        ]);
        expect(exchanges[1]?.[1].redirect).toBe("error");
        const form = new URLSearchParams(String(exchanges[1]![1].body));
        expect(form.get("subject_token_type")).toBe(AuthAccessTokenType);
        expect(form.get("subject_token")).toBe("initial");
        expect(form.get("client_sign_in_id")).toBe(checkedHost.signInId);
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect.each([
    { token_type: "Bearer" },
    { connect_renewal_capped: true },
    { connect_checked_at: "invalid" },
    { expires_in: 0 },
  ])("never stores an invalid Connect response %j", (invalid) =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [
          Response.json({
            access_token: "invalid",
            issued_token_type: AuthAccessTokenType,
            token_type: "DPoP",
            expires_in: 60,
            scope: AuthStandardClientScopes.join(" "),
            ...invalid,
          }),
        ],
      });
      yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization.pipe(
        Effect.flatMap((remote) => remote.authorizeDpopHttp(connectRequest)),
        Effect.flip,
        Effect.provide(harness.layer),
      );
      expect((yield* Ref.get(harness.tokens)).size).toBe(0);
    }),
  );

  it.effect(
    "reuses a capped token until its actual deadline across a restart and route change",
    () =>
      Effect.gen(function* () {
        const harness = yield* makeHarness({
          ...checkedHost,
          responses: [checkedToken("limited", 60, true)],
        });
        yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization.pipe(
          Effect.flatMap((remote) => remote.authorizeDpop(connectRequest)),
          Effect.provide(harness.layer),
        );
        const stored = (yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)!;
        const catalog = putRemoteDpopTokenInCatalog(
          {
            ...EMPTY_CONNECTION_CATALOG_DOCUMENT,
            targets: [
              new RelayConnectionTarget({ environmentId: ENVIRONMENT_ID, label: DESCRIPTOR.label }),
            ],
          },
          stored,
        );
        const encoded = yield* Schema.encodeEffect(catalogCodec)(catalog);
        const initialToken = (yield* Schema.decodeEffect(catalogCodec)(encoded))
          .remoteDpopTokens[0]!;
        const restarted = yield* makeHarness({ ...checkedHost, initialToken, responses: [] });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop({ ...connectRequest, directEndpoint });
          yield* TestClock.adjust("59999 millis");
          const current = yield* remote.authorizeDpopHttp(lanRequest);
          expect(current.httpAuthorization.accessToken).toBe("limited");
          yield* TestClock.adjust("1 milli");
          const error = yield* remote.authorizeDpopHttp(lanRequest).pipe(Effect.flip);
          expect(error._tag).toBe("ConnectionTransientError");
          expect(requestsTo(restarted, "/oauth/token")).toBe(0);
          expect(yield* Ref.get(restarted.bootstrapCalls)).toBe(0);
        }).pipe(Effect.provide(restarted.layer));
      }),
  );

  it.effect(
    "records a fresh check during initial sync on the same session that becomes ready",
    () =>
      Effect.gen(function* () {
        const response = yield* gatedResponse;
        const harness = yield* makeHarness({
          ...checkedHost,
          responses: [checkedToken("limited", 50, true), response.fetch],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop(connectRequest);
          const ready = yield* Deferred.make<void>();
          const opening = yield* Deferred.make<RpcSession.RpcSession>();
          const { driver, checks, observed } = yield* makeDriver(Deferred.await(ready));
          const lease = yield* driver
            .connect(learned(), (progress) =>
              progress.stage === "synchronizing" && progress.session
                ? Deferred.succeed(opening, progress.session).pipe(Effect.asVoid)
                : Effect.void,
            )
            .pipe(Effect.forkChild);
          const session = yield* Deferred.await(opening);
          yield* Queue.offer(checks, { checkedAt: checkTime(1) });
          expect(yield* Deferred.await(observed)).toBe(checkTime(1));
          yield* TestClock.adjust("1 second");
          expect(requestsTo(harness, "/oauth/token")).toBe(1);
          yield* Deferred.succeed(ready, undefined);
          expect((yield* Fiber.join(lease)).session).toBe(session);
          yield* response.requested;
          response.resolve(checkedToken("extended", 3600, false, 1));
          expect((yield* remote.authorizeDpopHttp(lanRequest)).httpAuthorization.accessToken).toBe(
            "extended",
          );
        }).pipe(Effect.scoped, Effect.provide(harness.layer));
      }),
  );

  it.effect.each([true, false])(
    "resumes a capped LAN socket once on a newer check (early=%s)",
    (early) =>
      Effect.gen(function* () {
        const response = yield* gatedResponse;
        const harness = yield* makeHarness({
          ...checkedHost,
          responses: [
            checkedToken("limited", 50, true),
            response.fetch,
            checkedToken("next", 3600, false, 2),
          ],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop(connectRequest);
          const { driver, checks, sockets } = yield* makeDriver();
          const check = { checkedAt: checkTime(1) };
          yield* Queue.offer(checks, { checkedAt: checkTime(0) });
          if (early) yield* Queue.offer(checks, check);
          const lease = yield* driver.connect(learned(), () => Effect.void);
          if (!early) {
            yield* TestClock.adjust("20 seconds");
            expect(requestsTo(harness, "/oauth/token")).toBe(1);
          }
          yield* Queue.offer(checks, check);
          yield* Queue.offer(checks, check);
          yield* response.requested;
          const concurrent = yield* remote.authorizeDpopHttp(lanRequest).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 second");
          response.resolve(checkedToken("extended", 3600, false, 1));
          expect((yield* Fiber.join(concurrent)).httpAuthorization.accessToken).toBe("extended");
          yield* TestClock.adjust("51 seconds");
          expect(requestsTo(harness, "/oauth/token")).toBe(2);
          expect(sockets).toEqual([lease.prepared]);
          expect((yield* remote.authorizeDpopHttp(lanRequest)).httpAuthorization.accessToken).toBe(
            "extended",
          );
          yield* TestClock.adjust("59 minutes");
          expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe("next");
          expect(sockets).toHaveLength(1);
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        }).pipe(Effect.scoped, Effect.provide(harness.layer));
      }),
  );

  it.effect(
    "shares renewal across LAN, relay, HTTP and a live socket even when a waiter cancels",
    () =>
      Effect.gen(function* () {
        const response = yield* gatedResponse;
        const harness = yield* makeHarness({
          ...checkedHost,
          responses: [
            checkedToken("initial", 120),
            response.fetch,
            Response.json({
              authenticated: true,
              auth: {
                policy: "remote-reachable",
                bootstrapMethods: [],
                sessionMethods: [],
                sessionCookieName: "test",
              },
            }),
          ],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop(connectRequest);
          const { driver, sockets } = yield* makeDriver();
          const lease = yield* driver.connect(learned(), () => Effect.void);
          yield* TestClock.adjust("60 seconds");
          yield* response.requested;
          const waiting = yield* remote.authorizeDpopHttp(lanRequest).pipe(Effect.forkChild);
          const second = yield* remote
            .authorizeDpopHttp({
              ...connectRequest,
              directHttpBaseUrl: "http://second.example.test",
            })
            .pipe(Effect.forkChild);
          const relay = yield* remote.authorizeDpopHttp(connectRequest).pipe(Effect.forkChild);
          const http = yield* fetchEnvironmentSessionState({
            prepared: lease.prepared,
            remoteAuthorization: Option.some(remote),
            signer: yield* Effect.serviceOption(ManagedRelay.ManagedRelayDpopSigner),
          }).pipe(Effect.forkChild);
          yield* TestClock.adjust("1 second");
          yield* Fiber.interrupt(waiting);
          response.resolve(checkedToken("shared", 50, true));
          expect((yield* Fiber.join(http)).authenticated).toBe(true);
          for (const task of [second, relay]) {
            const { httpAuthorization } = yield* Fiber.join(task);
            expect(httpAuthorization).toMatchObject({
              accessToken: "shared",
              expiresAtEpochMs: 110_000,
            });
          }
          const last = harness.fetch.calls.at(-1)!;
          expect(String(last[0])).toBe(`${directEndpoint.httpBaseUrl}/api/auth/session`);
          expect(new Headers(last[1].headers).get("authorization")).toBe("DPoP shared");
          yield* TestClock.adjust("49 seconds");
          const closed = yield* lease.session.closed.pipe(Effect.flip);
          expect(closed._tag).toBe("ConnectionTransientError");
          expect(requestsTo(harness, "/oauth/token")).toBe(2);
          expect(sockets).toHaveLength(1);
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        }).pipe(Effect.scoped, Effect.provide(harness.layer));
      }),
  );

  it.effect.each(["login", "account", "key", "tunnel", "refusal"] as const)(
    "does not revive an old renewal after a change of %s",
    (change) =>
      Effect.gen(function* () {
        const response = yield* gatedResponse;
        const login = yield* Ref.make(Option.some(checkedHost.signInId));
        const harness = yield* makeHarness({
          ...checkedHost,
          signInId: Ref.get(login),
          responses: [checkedToken("initial"), response.fetch, checkedToken("replacement")],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          const initial = expectAuthorized(yield* remote.authorizeDpop(connectRequest));
          yield* TestClock.adjust("59 minutes");
          const pending = yield* remote
            .authorizeDpopHttp(lanRequest)
            .pipe(Effect.result, Effect.forkChild);
          yield* response.requested;
          switch (change) {
            case "login":
              yield* Ref.set(login, Option.some("signin-2"));
              break;
            case "account":
              yield* Ref.set(harness.session, Option.some({ accountId: "account-2" }));
              break;
            case "key":
              yield* Ref.set(harness.thumbprint, "key-2");
              break;
            case "tunnel": {
              const origin = "https://new.example.test";
              const stored = (yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)!;
              const rotated = new TokenStore.RemoteDpopAccessToken({
                ...stored,
                endpoint: { ...ENDPOINT, httpBaseUrl: origin, wsBaseUrl: "wss://new.example.test" },
                verifiedConnectOrigin: origin,
              });
              yield* Ref.set(harness.tokens, new Map([[ENVIRONMENT_ID, rotated]]));
              break;
            }
            case "refusal":
              yield* remote.refuseConnectAccess!(
                initial.httpAuthorization,
                new ConnectionBlockedError({
                  reason: "authentication",
                  failureCause: "session_revoked",
                  detail: "Revoked",
                }),
              );
          }
          if (change !== "refusal") {
            const fresh = yield* remote.authorizeDpopHttp(lanRequest);
            expect(fresh.httpAuthorization.accessToken).toBe("replacement");
            if (change === "tunnel") {
              expect(String(harness.fetch.calls.at(-1)?.[0])).toBe(
                "https://new.example.test/oauth/token",
              );
            }
          }
          response.resolve(checkedToken("late"));
          expect(Result.isFailure(yield* Fiber.join(pending))).toBe(true);
          expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe(
            change === "refusal" ? undefined : "replacement",
          );
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect.each(["signed_out", "disconnected"] as const)("stops every route on %s", (reason) =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("initial"), rejectedConnect(reason)],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        yield* TestClock.adjust("59 minutes");
        for (const request of [lanRequest, connectRequest]) {
          const error = yield* remote.authorizeDpopHttp(request).pipe(Effect.flip);
          expect(error.failureCause).toBe(`device_${reason}`);
        }
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        expect((yield* Ref.get(harness.tokens)).size).toBe(0);
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  // A pause of remote control ends the sessions and keeps the trust in the device.
  it.effect.each([
    { after: "remote control is back", again: false },
    { after: "the host refuses the new session too", again: true },
  ])("asks the relay once when the host ended the saved session: $after", ({ again }) =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [
          checkedToken("initial"),
          revokedSession(),
          again ? revokedSession() : checkedToken("resumed"),
        ],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        yield* TestClock.adjust("59 minutes");
        const { driver } = yield* makeDriver();
        const connecting = driver.connect(learned(), () => Effect.void);
        if (again) {
          expect((yield* Effect.flip(connecting)).failureCause).toBe("session_revoked");
          // An HTTP request never goes around the refusal.
          const http = yield* remote.authorizeDpopHttp(lanRequest).pipe(Effect.flip);
          expect(http.failureCause).toBe("session_revoked");
        } else {
          const { prepared } = yield* connecting;
          expect(prepared.httpAuthorization).toMatchObject({ accessToken: "resumed" });
        }
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(2);
      }).pipe(Effect.scoped, Effect.provide(harness.layer));
    }),
  );

  it.effect.each([59, 60])(
    "spends one four-second budget at minute %s and keeps valid access only until expiry",
    (minute) =>
      Effect.gen(function* () {
        const started = yield* Deferred.make<void>();
        const harness = yield* makeHarness({
          ...checkedHost,
          responses: [
            checkedToken("initial"),
            () => {
              Deferred.doneUnsafe(started, Exit.void);
              return new Promise<Response>(() => {});
            },
            checkedToken("next-round"),
          ],
          beforeBootstrap: Effect.suspend(() =>
            Deferred.isDoneUnsafe(started)
              ? Effect.fail(
                  new ManagedRelay.ManagedRelayRequestTimeoutError({
                    activity: "Relay environment connection",
                    timeoutMs: 10_000,
                    traceId: null,
                  }),
                )
              : Effect.void,
          ),
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop(connectRequest);
          yield* TestClock.adjust(`${minute} minutes`);
          const { driver } = yield* makeDriver();
          const entry = {
            ...learned(),
            alternateRoutes: [
              learned({
                httpBaseUrl: "http://other.example.test",
                wsBaseUrl: "ws://other.example.test",
              }),
              {
                target: new RelayConnectionTarget({
                  environmentId: ENVIRONMENT_ID,
                  label: DESCRIPTOR.label,
                }),
                profile: Option.none(),
              },
            ],
          };
          const walk = driver.connect(entry, () => Effect.void);
          const first = yield* walk.pipe(Effect.result, Effect.forkChild);
          yield* Deferred.await(started);
          yield* TestClock.adjust("4 seconds");
          const outcome = yield* Fiber.join(first);
          expect(requestsTo(harness, "/oauth/token")).toBe(2);
          if (minute === 59) {
            expect(Result.getOrThrow(outcome).prepared.httpAuthorization).toMatchObject({
              accessToken: "initial",
              expiresAtEpochMs: 3_600_000,
            });
            expect(yield* Ref.get(harness.bootstrapCalls)).toBe(2);
            return;
          }
          expect(Result.isFailure(outcome)).toBe(true);
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(4);
          const next = yield* walk;
          expect(next.prepared.httpAuthorization).toMatchObject({ accessToken: "next-round" });
        }).pipe(Effect.scoped, Effect.provide(harness.layer));
      }),
  );

  it.effect(
    "keeps each bootstrap and its target verification on its own route after a shared timeout",
    () =>
      Effect.gen(function* () {
        const response = yield* gatedResponse;
        const harness = yield* makeHarness({
          ...checkedHost,
          bootstrap: (n) => ({ ...BOOTSTRAP, credential: `one-use-${n}` }),
          responses: [
            checkedToken("initial"),
            response.fetch,
            checkedToken("first"),
            checkedToken("second"),
            checkedToken("third"),
          ],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop(connectRequest);
          yield* TestClock.adjust("59 minutes");
          const other = { ...lanRequest, directHttpBaseUrl: "http://second.example.test" };
          const requests = yield* Effect.forEach(
            [lanRequest, other, connectRequest],
            (request) => remote.authorizeDpopHttp(request),
            { concurrency: "unbounded" },
          ).pipe(Effect.forkChild);
          yield* response.requested;
          yield* TestClock.adjust("4 seconds");
          const routes = [
            directEndpoint.httpBaseUrl,
            other.directHttpBaseUrl,
            ENDPOINT.httpBaseUrl,
          ];
          expect((yield* Fiber.join(requests)).map((request) => request.httpBaseUrl)).toEqual(
            routes,
          );
          const exchanges = harness.fetch.calls.filter(([url]) =>
            String(url).endsWith("/oauth/token"),
          );
          expect(exchanges).toHaveLength(5);
          const credentials = exchanges.slice(2).map(([url, init]) => {
            const form = new URLSearchParams(String(init.body));
            const origin = new URL(String(url)).origin;
            expect(
              harness.fetch.calls.some(
                ([request]) => String(request) === `${origin}/.well-known/t3/environment`,
              ),
            ).toBe(true);
            expect(form.get("subject_token_type")).toBe(AuthEnvironmentBootstrapTokenType);
            return form.get("subject_token");
          });
          expect(credentials.toSorted()).toEqual(["one-use-1", "one-use-2", "one-use-3"]);
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  // A device that always found its computer on the LAN has never used the tunnel.
  it.effect(
    "renews through a tunnel it checks first, without the relay or the account sign-in",
    () =>
      Effect.gen(function* () {
        const signedIn = yield* Ref.make(true);
        const harness = yield* makeHarness({
          ...checkedHost,
          clerkToken: Ref.get(signedIn).pipe(
            Effect.flatMap((on) => (on ? Effect.succeed("clerk") : Effect.die("asked to sign in"))),
          ),
          responses: [checkedToken("initial"), checkedToken("renewed"), checkedToken("again")],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpopHttp(lanRequest);
          yield* Ref.set(signedIn, false);
          for (const token of ["renewed", "again"]) {
            yield* TestClock.adjust("59 minutes");
            const http = yield* remote.authorizeDpopHttp(lanRequest);
            expect(http.httpAuthorization.accessToken).toBe(token);
            expect(http.httpBaseUrl).toBe(directEndpoint.httpBaseUrl);
          }
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
          const toTunnel = harness.fetch.calls.filter(([url]) =>
            String(url).startsWith(ENDPOINT.httpBaseUrl),
          );
          expect(toTunnel.map(([url]) => new URL(String(url)).pathname)).toEqual([
            "/.well-known/t3/environment",
            "/oauth/token",
            "/oauth/token",
          ]);
          expect(toTunnel.map(([, init]) => init.redirect)).toEqual(["error", "error", "error"]);
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect.each([
    ["another computer", { ...checkedHost.descriptor, environmentId: "other" }],
    ["no Bottega", Response.json({}, { status: 530 })],
  ] as const)("sends no token to a tunnel that answers as %s", ([, answer]) =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        descriptor: (origin) => (origin === ENDPOINT.httpBaseUrl ? answer : checkedHost.descriptor),
        responses: [checkedToken("initial"), checkedToken("fresh")],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpopHttp(lanRequest);
        yield* TestClock.adjust("59 minutes");
        const http = yield* remote.authorizeDpopHttp(lanRequest);
        expect(http.httpAuthorization.accessToken).toBe("fresh");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(2);
        const toTunnel = harness.fetch.calls.filter(([url]) =>
          String(url).startsWith(ENDPOINT.httpBaseUrl),
        );
        expect(toTunnel.map(([url]) => new URL(String(url)).pathname)).toEqual([
          "/.well-known/t3/environment",
        ]);
        expect(JSON.stringify([...new Headers(toTunnel[0]![1].headers)])).not.toMatch(
          /initial|dpop|authorization/iu,
        );
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  // With header sockets the descriptor is the only request that shows a tunnel is gone.
  it.effect.each([
    ["another computer", { ...checkedHost.descriptor, environmentId: "other" }],
    ["an error page", Response.json({}, { status: 530 })],
  ] as const)("asks the relay when the tunnel answers as %s, and keeps the LAN", ([, answer]) =>
    Effect.gen(function* () {
      const relayAway = yield* Ref.make(false);
      const unavailable = new ManagedRelay.ManagedRelayRequestTimeoutError({
        activity: "Relay environment connection",
        timeoutMs: 10_000,
        traceId: null,
      });
      const harness = yield* makeHarness({
        ...checkedHost,
        descriptor: (origin) =>
          origin === ENDPOINT.httpBaseUrl
            ? answer instanceof Response
              ? answer.clone()
              : answer
            : checkedHost.descriptor,
        beforeBootstrap: Ref.get(relayAway).pipe(
          Effect.flatMap((away) => (away ? Effect.fail(unavailable) : Effect.void)),
        ),
        responses: [checkedToken("initial")],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpopHttp(lanRequest);
        yield* Ref.set(relayAway, true);
        for (const asked of [2, 3]) {
          yield* remote.authorizeDpop(connectRequest).pipe(Effect.flip);
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(asked);
        }
        const lan = yield* remote.authorizeDpopHttp(lanRequest);
        expect(lan.httpAuthorization.accessToken).toBe("initial");
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect.each(["older host", "disabled", "manual", "different origin", "no login"] as const)(
    "uses relay bootstrap for a learned address when renewal is %s",
    (mode) =>
      Effect.gen(function* () {
        const harness = yield* makeHarness({
          ...checkedHost,
          connectLanRenewal: mode !== "disabled",
          ...(mode === "manual"
            ? {
                bootstrap: {
                  ...BOOTSTRAP,
                  endpoint: { ...ENDPOINT, providerKind: "manual" as const },
                },
              }
            : {}),
          ...(mode === "different origin"
            ? {
                bootstrap: {
                  ...BOOTSTRAP,
                  endpoint: { ...ENDPOINT, wsBaseUrl: "wss://other.example.test" },
                },
              }
            : {}),
          ...(mode === "no login" ? { signInId: Effect.succeedNone } : {}),
          responses: [
            mode === "older host" ? accessToken("initial") : checkedToken("initial"),
            checkedToken("fresh"),
          ],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpopHttp(connectRequest);
          yield* TestClock.adjust("59 minutes");
          yield* remote.authorizeDpopHttp(lanRequest);
          const [url, init] = harness.fetch.calls.at(-1)!;
          expect(String(url)).toBe(`${directEndpoint.httpBaseUrl}/oauth/token`);
          expect(new URLSearchParams(String(init.body)).get("subject_token")).toBe(
            BOOTSTRAP.credential,
          );
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(2);
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect("rejects a late ticket recovery under a different account", () =>
    Effect.gen(function* () {
      const response = yield* gatedResponse;
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("initial"), response.fetch, checkedToken("different")],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        const prepared = expectAuthorized(yield* remote.authorizeDpop(connectRequest));
        const recovery = yield* remote.recoverDirectDpopWebSocketFailure!(
          {
            ...prepared,
            target: new RelayConnectionTarget({
              environmentId: ENVIRONMENT_ID,
              label: DESCRIPTOR.label,
            }),
          },
          new ConnectionTransientError({ reason: "transport", detail: "Closed" }),
        ).pipe(Effect.result, Effect.forkChild);
        yield* response.requested;
        yield* Ref.set(harness.session, Option.some({ accountId: "different" }));
        response.resolve(authInvalid());
        expect(Result.isFailure(yield* Fiber.join(recovery))).toBe(true);
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("returns to the relay if the tunnel stops advertising the check policy", () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("initial"), accessToken("unchecked"), checkedToken("fresh")],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        yield* TestClock.adjust("60 minutes");
        const http = yield* remote.authorizeDpopHttp(lanRequest);
        expect(http.httpAuthorization.accessToken).toBe("fresh");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(2);
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("does not turn a pending revocation check into a fresh grant", () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [
          checkedToken("initial", 120),
          Response.json(
            {
              _tag: "EnvironmentConnectCheckPendingError",
              code: "connect_check_pending",
            },
            { status: 503 },
          ),
          checkedToken("extended"),
        ],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        const { driver, sockets } = yield* makeDriver();
        yield* driver.connect(learned(), () => Effect.void);
        yield* TestClock.adjust("60 seconds");
        expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe("initial");
        yield* TestClock.adjust("5 seconds");
        expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe("extended");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        expect(sockets).toHaveLength(1);
      }).pipe(Effect.scoped, Effect.provide(harness.layer));
    }),
  );

  it.effect.each([false, true])(
    "keeps a capped token on a transient relay ticket failure (headers=%s)",
    (headers) =>
      Effect.gen(function* () {
        const harness = yield* makeHarness({
          ...checkedHost,
          directDpopWebSocketHeaders: headers,
          responses: [checkedToken("limited", 50, true), new Response("offline", { status: 503 })],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpopHttp(connectRequest);
          if (headers) {
            const prepared = expectAuthorized(yield* remote.authorizeDpop(connectRequest));
            yield* remote.recoverDirectDpopWebSocketFailure!(
              {
                ...prepared,
                target: new RelayConnectionTarget({
                  environmentId: ENVIRONMENT_ID,
                  label: DESCRIPTOR.label,
                }),
              },
              new ConnectionTransientError({ reason: "transport", detail: "Closed" }),
            ).pipe(Effect.flip);
          } else {
            yield* remote.authorizeDpop(connectRequest).pipe(Effect.flip);
          }
          expect(requestsTo(harness, "/oauth/token")).toBe(1);
          expect((yield* remote.authorizeDpopHttp(lanRequest)).httpAuthorization.accessToken).toBe(
            "limited",
          );
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        }).pipe(Effect.provide(harness.layer));
      }),
  );

  it.effect("does not let an HTTP waiter keep a capped renewal alive after its deadline", () =>
    Effect.gen(function* () {
      const response = yield* gatedResponse;
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("limited", 50, true), response.fetch],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        const { driver, checks } = yield* makeDriver();
        const lease = yield* driver.connect(learned(), () => Effect.void);
        yield* TestClock.adjust("49 seconds");
        yield* Queue.offer(checks, { checkedAt: checkTime(1) });
        yield* response.requested;
        const http = yield* remote
          .authorizeDpopHttp(lanRequest)
          .pipe(Effect.result, Effect.forkChild);
        yield* TestClock.adjust("1 second");
        expect((yield* lease.session.closed.pipe(Effect.flip))._tag).toBe(
          "ConnectionTransientError",
        );
        response.resolve(checkedToken("late", 3600, false, 1));
        expect(Result.isFailure(yield* Fiber.join(http))).toBe(true);
        const failure = yield* remote
          .authorizeDpopHttp({
            ...lanRequest,
            rejectedAccessToken: "limited",
          })
          .pipe(Effect.flip);
        expect(failure._tag).toBe("ConnectionTransientError");
        expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe("limited");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
      }).pipe(Effect.scoped, Effect.provide(harness.layer));
    }),
  );

  it.effect("rolls back a renewal if its last waiter leaves during the cache write", () =>
    Effect.gen(function* () {
      const writing = yield* Deferred.make<void>();
      const finish = yield* Deferred.make<void>();
      let blockWrite = false;
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("initial"), checkedToken("late")],
        beforePut: Effect.suspend(() =>
          blockWrite
            ? Deferred.succeed(writing, undefined).pipe(Effect.andThen(Deferred.await(finish)))
            : Effect.void,
        ),
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        yield* TestClock.adjust("59 minutes");
        blockWrite = true;
        const pending = yield* remote.authorizeDpopHttp(lanRequest).pipe(Effect.forkChild);
        yield* Deferred.await(writing);
        const leaving = yield* Fiber.interrupt(pending).pipe(Effect.forkChild);
        yield* TestClock.adjust("1 milli");
        yield* Deferred.succeed(finish, undefined);
        yield* Fiber.join(leaving);
        expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe("initial");
      }).pipe(Effect.provide(harness.layer));
    }),
  );

  it.effect("stops the old socket if the login disappears before a check notification", () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness({
        ...checkedHost,
        responses: [checkedToken("limited", 50, true)],
      });
      yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        yield* remote.authorizeDpop(connectRequest);
        const { driver } = yield* makeDriver();
        const lease = yield* driver.connect(learned(), () => Effect.void);
        yield* Ref.set(harness.session, Option.none());
        const error = yield* remote
          .authorizeDpopHttp({
            ...lanRequest,
            authorization: lease.prepared.httpAuthorization!,
          })
          .pipe(Effect.flip);
        expect(error._tag).toBe("ConnectionBlockedError");
        expect(requestsTo(harness, "/oauth/token")).toBe(1);
      }).pipe(Effect.scoped, Effect.provide(harness.layer));
    }),
  );

  it.effect.each(["expired", "closed", "account", "revoked", "socket refusal"] as const)(
    "stops the capped socket and ignores late checks when %s",
    (stop) =>
      Effect.gen(function* () {
        const response = yield* gatedResponse;
        const harness = yield* makeHarness({
          ...checkedHost,
          responses: [checkedToken("limited", 50, true), response.fetch],
        });
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          yield* remote.authorizeDpop(connectRequest);
          const { driver, checks, closed } = yield* makeDriver();
          const lease = yield* driver.connect(learned(), () => Effect.void);
          const finished = yield* lease.session.closed.pipe(Effect.flip, Effect.forkChild);
          const check = { checkedAt: checkTime(1) };
          yield* Queue.offer(checks, { checkedAt: checkTime(0) });
          yield* TestClock.adjust("10 seconds");
          if (stop === "closed") {
            yield* Deferred.fail(
              closed,
              new ConnectionTransientError({ reason: "transport", detail: "Closed" }),
            );
          } else if (stop === "socket refusal") {
            yield* Deferred.fail(
              closed,
              new ConnectionBlockedError({
                reason: "authentication",
                failureCause: "device_signed_out",
                detail: "Signed out",
              }),
            );
          } else if (stop === "account") {
            yield* Ref.set(harness.session, Option.some({ accountId: "account-2" }));
          } else if (stop === "revoked") {
            yield* Queue.offer(checks, check);
            yield* response.requested;
            yield* remote.refuseConnectAccess!(
              lease.prepared.httpAuthorization!,
              new ConnectionBlockedError({
                reason: "authentication",
                failureCause: "session_revoked",
                detail: "Revoked",
              }),
            );
          } else {
            yield* TestClock.adjust("40 seconds");
          }
          yield* Queue.offer(checks, check);
          yield* TestClock.adjust("1 second");
          expect(finished.pollUnsafe()).toBeDefined();
          const error = yield* Fiber.join(finished);
          if (stop === "socket refusal") {
            expect((yield* Ref.get(harness.tokens)).size).toBe(0);
            expect(
              (yield* remote.authorizeDpopHttp(lanRequest).pipe(Effect.flip)).failureCause,
            ).toBe("device_signed_out");
          }
          if (stop === "revoked") expect(error.failureCause).toBe("session_revoked");
          response.resolve(checkedToken("late"));
          yield* TestClock.adjust("1 second");
          expect(requestsTo(harness, "/oauth/token")).toBe(stop === "revoked" ? 2 : 1);
          expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).not.toBe(
            "late",
          );
          expect(yield* Ref.get(harness.bootstrapCalls)).toBe(1);
        }).pipe(Effect.scoped, Effect.provide(harness.layer));
      }),
  );
});
