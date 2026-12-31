import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  type ExecutionEnvironmentDescriptor,
} from "@t3tools/contracts/environment";
import { describe, expect, it } from "@effect/vitest";
// bottega: Import Deferred, Exit, Result, and TestClock for Relay ws-ticket timeout token-preservation tests.
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as TestClock from "effect/testing/TestClock";

import * as RemoteEnvironmentAuthorization from "./service.ts";
import * as TokenStore from "./tokenStore.ts";
import {
  ConnectionTransientError,
  RelayConnectionTarget,
  type PreparedConnection,
} from "../connection/model.ts";

// bottega: Share the isolated authorization harness with LAN renewal tests.
import {
  ENVIRONMENT_ID,
  ENDPOINT,
  BOOTSTRAP,
  DESCRIPTOR,
  accessToken,
  authInvalid,
  makeHarness,
  requestsTo,
} from "../bottega/connectAuthorization.testkit.ts";

const websocketTicket = (ticket: string) =>
  Response.json({
    ticket,
    expiresAt: "2026-06-06T01:00:00.000Z",
  });

const persistedToken = (
  input: {
    readonly environmentId?: EnvironmentId;
    readonly accessToken?: string;
    readonly expiresAtEpochMs?: number;
    readonly dpopThumbprint?: string;
    readonly endpoint?: typeof ENDPOINT;
    readonly descriptor?: ExecutionEnvironmentDescriptor;
  } = {},
) =>
  new TokenStore.RemoteDpopAccessToken({
    environmentId: input.environmentId ?? ENVIRONMENT_ID,
    accountId: "account-1",
    label: DESCRIPTOR.label,
    endpoint: input.endpoint ?? ENDPOINT,
    accessToken: input.accessToken ?? "cached-access-token",
    expiresAtEpochMs: input.expiresAtEpochMs ?? Number.MAX_SAFE_INTEGER,
    dpopThumbprint: input.dpopThumbprint ?? "thumbprint-1",
    ...(input.descriptor !== undefined ? { descriptor: input.descriptor } : {}),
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

describe("RemoteEnvironmentAuthorization", () => {
  // bottega: The sign-in id goes only on the Connect exchange, never to paired servers.
  it.effect.each([
    { label: "sends client_sign_in_id when the session has one", signInId: "signin-1" },
    { label: "omits client_sign_in_id when the session has none", signInId: undefined },
  ])("$label", ({ signInId }) =>
    Effect.gen(function* () {
      let presentedSignInId: string | null = null;
      const exchange = (init: RequestInit) => {
        const fields = new URLSearchParams(
          init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : String(init.body),
        );
        presentedSignInId = fields.get("client_sign_in_id");
        return accessToken("signed-access-token");
      };
      const harness = yield* makeHarness({
        responses: [Response.json(DESCRIPTOR), exchange, websocketTicket("signin-ticket")],
        ...(signInId !== undefined ? { signInId } : {}),
      });

      const authorized = expectAuthorized(
        yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({
            expectedEnvironmentId: ENVIRONMENT_ID,
          });
        }).pipe(Effect.provide(harness.layer)),
      );

      expect(authorized.socketUrl).toContain("wsTicket=signin-ticket");
      expect(presentedSignInId).toBe(signInId ?? null);
    }),
  );

  // bottega: Connect fast-path authorization tests (0-RTT direct DPoP headers, 1-RTT direct renewal,
  // 503 Relay endpoint refresh, wsTicket fallback, stale incompatible descriptor recovery, signInId re-read).
  it.effect(
    "authorizes cached HTTPS Connect tokens with 0 HTTP RTTs under directDpopWebSocketHeaders while keeping Bearer on tickets",
    () =>
      Effect.gen(function* () {
        const compatibleDescriptor: ExecutionEnvironmentDescriptor = {
          ...DESCRIPTOR,
          orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
        };
        const harness = yield* makeHarness({
          initialToken: persistedToken({ descriptor: compatibleDescriptor }),
          responses: [Response.json(compatibleDescriptor), websocketTicket("bearer-ticket")],
          directDpopWebSocketHeaders: true,
        });

        const dpop = expectAuthorized(
          yield* Effect.gen(function* () {
            const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
            return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
          }).pipe(Effect.provide(harness.layer)),
        );

        expect(dpop.socketUrl).toBe(`${ENDPOINT.wsBaseUrl}/ws`);
        expect(dpop.socketHeaders).toEqual({
          authorization: "DPoP cached-access-token",
          dpop: `proof:${ENDPOINT.httpBaseUrl}/ws`,
        });
        expect(dpop.descriptor).toEqual(compatibleDescriptor);
        expect(harness.fetch.calls).toHaveLength(0);
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(0);

        // Bearer routes remain on ticket upgrades when only directDpopWebSocketHeaders is set.
        const bearer = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeBearer({
            expectedEnvironmentId: ENVIRONMENT_ID,
            httpBaseUrl: ENDPOINT.httpBaseUrl,
            wsBaseUrl: ENDPOINT.wsBaseUrl,
            bearerToken: "bearer-secret",
            connectionMethod: "direct",
          });
        }).pipe(Effect.provide(harness.layer));

        expect(bearer.socketHeaders).toBeUndefined();
        expect(bearer.socketUrl).toContain("wsTicket=bearer-ticket");
      }),
  );

  it.effect(
    "renews expired Connect tokens in 1 RTT directly on HTTPS hosts and re-reads signInId after Relay wait on fallback",
    () =>
      Effect.gen(function* () {
        const compatibleDescriptor: ExecutionEnvironmentDescriptor = {
          ...DESCRIPTOR,
          orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
        };
        const directHarness = yield* makeHarness({
          initialToken: persistedToken({
            accessToken: "expired-token",
            expiresAtEpochMs: 0,
            descriptor: compatibleDescriptor,
          }),
          responses: [accessToken("renewed-direct-token")],
          directDpopWebSocketHeaders: true,
          connectDirectRenewal: true,
        });

        const renewed = expectAuthorized(
          yield* Effect.gen(function* () {
            const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
            return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
          }).pipe(Effect.provide(directHarness.layer)),
        );

        expect(renewed.httpAuthorization).toMatchObject({
          _tag: "Dpop",
          accessToken: "renewed-direct-token",
        });
        expect(yield* Ref.get(directHarness.bootstrapCalls)).toBe(0);
        expect(requestsTo(directHarness, "/oauth/token")).toBe(1);

        // When direct renewal fails and Relay bootstrap runs after Clerk loads, signInId is re-read before /oauth/token.
        const signInIdRef = yield* Ref.make<Option.Option<string>>(Option.none());
        let exchangedSignInId: string | null = null;
        const fallbackHarness = yield* makeHarness({
          initialToken: persistedToken({
            accessToken: "expired-token",
            expiresAtEpochMs: 0,
          }),
          clerkToken: Ref.set(signInIdRef, Option.some("late-sign-in-id")).pipe(
            Effect.as("clerk-jwt"),
          ),
          signInId: Ref.get(signInIdRef),
          descriptor: compatibleDescriptor,
          responses: [
            authInvalid(),
            (init) => {
              const form = new URLSearchParams(String(init.body ?? ""));
              exchangedSignInId = form.get("client_sign_in_id");
              return accessToken("fresh-relay-token");
            },
          ],
          directDpopWebSocketHeaders: true,
          connectDirectRenewal: true,
        });

        const fresh = expectAuthorized(
          yield* Effect.gen(function* () {
            const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
            return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
          }).pipe(Effect.provide(fallbackHarness.layer)),
        );

        expect(fresh.httpAuthorization).toMatchObject({
          _tag: "Dpop",
          accessToken: "fresh-relay-token",
        });
        expect(yield* Ref.get(fallbackHarness.bootstrapCalls)).toBe(1);
        expect(exchangedSignInId).toBe("late-sign-in-id");
      }),
  );

  it.effect(
    "refreshes stale Relay tunnel endpoints on 503 during direct DPoP WS recovery and falls back to wsTicket when headers are stripped",
    () =>
      Effect.gen(function* () {
        const compatibleDescriptor: ExecutionEnvironmentDescriptor = {
          ...DESCRIPTOR,
          orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
        };
        const movedEndpoint = {
          httpBaseUrl: "https://moved-tunnel.example.test",
          wsBaseUrl: "wss://moved-tunnel.example.test",
          providerKind: "cloudflare_tunnel" as const,
        };
        const staleHarness = yield* makeHarness({
          initialToken: persistedToken({ descriptor: compatibleDescriptor }),
          bootstrap: { ...BOOTSTRAP, endpoint: movedEndpoint },
          responses: [
            new Response("tunnel down", { status: 503 }),
            new Response("tunnel down", { status: 503 }),
            Response.json(compatibleDescriptor),
            accessToken("moved-token"),
          ],
          directDpopWebSocketHeaders: true,
          connectDirectRenewal: true,
        });

        const stalePrepared: PreparedConnection = {
          environmentId: ENVIRONMENT_ID,
          label: DESCRIPTOR.label,
          httpBaseUrl: ENDPOINT.httpBaseUrl,
          socketUrl: `${ENDPOINT.wsBaseUrl}/ws?orchestrationProtocol=${ORCHESTRATION_PROTOCOL_VERSION}`,
          socketHeaders: { authorization: "DPoP cached-access-token", dpop: "proof" },
          httpAuthorization: {
            _tag: "Dpop",
            accessToken: "cached-access-token",
            expiresAtEpochMs: Number.MAX_SAFE_INTEGER,
          },
          target: new RelayConnectionTarget({
            environmentId: ENVIRONMENT_ID,
            label: DESCRIPTOR.label,
          }),
          descriptor: compatibleDescriptor,
        };

        const refreshed = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.recoverDirectDpopWebSocketFailure!(
            stalePrepared,
            new ConnectionTransientError({ reason: "transport", detail: "ws failed" }),
          );
        }).pipe(Effect.provide(staleHarness.layer));

        expect(yield* Ref.get(staleHarness.bootstrapCalls)).toBe(1);
        expect(refreshed.httpBaseUrl).toBe(movedEndpoint.httpBaseUrl);
        expect(refreshed.socketUrl).toContain(movedEndpoint.wsBaseUrl);
        expect(refreshed.httpAuthorization).toMatchObject({
          _tag: "Dpop",
          accessToken: "moved-token",
        });

        // When the host answers HTTP normally, recovery falls back to wsTicket without calling Relay.
        const proxyHarness = yield* makeHarness({
          descriptor: compatibleDescriptor,
          responses: [websocketTicket("fallback-ticket-1")],
          directDpopWebSocketHeaders: true,
        });
        const ticketFallback = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.recoverDirectDpopWebSocketFailure!(
            stalePrepared,
            new ConnectionTransientError({ reason: "transport", detail: "ws failed" }),
          );
        }).pipe(Effect.provide(proxyHarness.layer));

        expect(yield* Ref.get(proxyHarness.bootstrapCalls)).toBe(0);
        expect(ticketFallback.socketHeaders).toBeUndefined();
        expect(ticketFallback.socketUrl).toContain("wsTicket=fallback-ticket-1");
      }),
  );

  it.effect(
    "re-fetches live descriptor instead of reusing a cached incompatible descriptor and skips backfill after sign-out",
    () =>
      Effect.gen(function* () {
        const incompatibleDescriptor: ExecutionEnvironmentDescriptor = {
          ...DESCRIPTOR,
          orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION - 1,
        };
        const updatedDescriptor: ExecutionEnvironmentDescriptor = {
          ...DESCRIPTOR,
          orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
        };
        const harness = yield* makeHarness({
          initialToken: persistedToken({ descriptor: incompatibleDescriptor }),
          descriptor: updatedDescriptor,
          responses: [],
          directDpopWebSocketHeaders: true,
        });

        const authorized = expectAuthorized(
          yield* Effect.gen(function* () {
            const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
            return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
          }).pipe(Effect.provide(harness.layer)),
        );

        expect(authorized.descriptor).toEqual(updatedDescriptor);
        expect(requestsTo(harness, "/.well-known/t3/environment")).toBe(1);
        expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.descriptor).toEqual(
          updatedDescriptor,
        );

        // Slow descriptor backfill must not resurrect a token removed during sign-out.
        let releaseDescriptor!: () => void;
        const descriptorWait = new Promise<void>((resolve) => {
          releaseDescriptor = resolve;
        });
        const backfillHarness = yield* makeHarness({
          initialToken: persistedToken(),
          responses: [() => descriptorWait.then(() => Response.json(updatedDescriptor))],
          directDpopWebSocketHeaders: true,
        });
        const pending = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
        }).pipe(Effect.provide(backfillHarness.layer), Effect.forkChild);
        yield* Effect.yieldNow;
        yield* Ref.set(backfillHarness.session, Option.none());
        yield* Ref.set(backfillHarness.tokens, new Map());
        releaseDescriptor();
        yield* Fiber.join(pending).pipe(Effect.ignore);
        expect((yield* Ref.get(backfillHarness.tokens)).has(ENVIRONMENT_ID)).toBe(false);
      }),
  );

  // bottega: Keep valid cached and freshly minted Relay DPoP tokens across transient ws-ticket timeouts.
  it.effect.each([
    {
      label: "cached",
      initialToken: persistedToken(),
      expectedToken: "cached-access-token",
      expectedBootstrapCalls: 0,
      timeoutAdvance: "5100 millis" as const,
      makeResponses: (hang: () => Promise<Response>) => [hang, websocketTicket("recovered-ticket")],
    },
    {
      label: "freshly minted",
      initialToken: undefined,
      expectedToken: "fresh-relay-token",
      expectedBootstrapCalls: 1,
      timeoutAdvance: "10100 millis" as const,
      makeResponses: (hang: () => Promise<Response>) => [
        accessToken("fresh-relay-token"),
        hang,
        websocketTicket("recovered-ticket"),
      ],
    },
  ])(
    "keeps a $label Relay DPoP token across transient ws-ticket timeout and reuses it on retry",
    ({ initialToken, expectedToken, expectedBootstrapCalls, timeoutAdvance, makeResponses }) =>
      Effect.gen(function* () {
        const wsTicketStarted = yield* Deferred.make<void>();
        const neverResolving = () => {
          Deferred.doneUnsafe(wsTicketStarted, Exit.void);
          return new Promise<Response>(() => {});
        };
        const harness = yield* makeHarness({
          ...(initialToken === undefined ? {} : { initialToken }),
          descriptor: DESCRIPTOR,
          responses: makeResponses(neverResolving),
        });

        const firstFiber = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote
            .authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID })
            .pipe(Effect.result);
        }).pipe(Effect.provide(harness.layer), Effect.forkChild);

        yield* Deferred.await(wsTicketStarted);
        yield* TestClock.adjust(timeoutAdvance);
        const firstResult = yield* Fiber.join(firstFiber);

        expect(Result.isFailure(firstResult)).toBe(true);
        if (Result.isFailure(firstResult)) {
          expect(firstResult.failure).toMatchObject({
            _tag: "ConnectionTransientError",
            reason: "timeout",
          });
        }
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(expectedBootstrapCalls);
        expect((yield* Ref.get(harness.tokens)).get(ENVIRONMENT_ID)?.accessToken).toBe(
          expectedToken,
        );

        const retry = expectAuthorized(
          yield* Effect.gen(function* () {
            const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
            return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
          }).pipe(Effect.provide(harness.layer)),
        );

        expect(retry.socketUrl).toContain("wsTicket=recovered-ticket");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(expectedBootstrapCalls);
      }),
  );
});
