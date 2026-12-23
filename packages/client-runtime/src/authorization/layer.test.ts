import { AuthStandardClientScopes } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  type ExecutionEnvironmentDescriptor,
} from "@t3tools/contracts/environment";
import { type RelayEnvironmentConnectResponse } from "@t3tools/contracts/relay";
import { describe, expect, it } from "@effect/vitest";
// bottega: Import Deferred, Exit, Result, and TestClock for Relay ws-ticket timeout token-preservation tests.
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as TestClock from "effect/testing/TestClock";

import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RpcHttp from "../rpc/http.ts";
import * as ClientCapabilities from "../platform/capabilities.ts";
import * as RemoteEnvironmentAuthorization from "./service.ts";
import * as TokenStore from "./tokenStore.ts";
import { type ConnectionCredential } from "../connection/catalog.ts";
import * as ConnectionCredentialStore from "../connection/credentialStore.ts";
import {
  ConnectionTransientError,
  RelayConnectionTarget,
  type PreparedConnection,
} from "../connection/model.ts";

const ENVIRONMENT_ID = EnvironmentId.make("environment-1");
const ENDPOINT = {
  httpBaseUrl: "https://environment.example.test",
  wsBaseUrl: "wss://environment.example.test",
  providerKind: "cloudflare_tunnel" as const,
};
const DESCRIPTOR: ExecutionEnvironmentDescriptor = {
  environmentId: ENVIRONMENT_ID,
  label: "Remote environment",
  platform: {
    os: "linux",
    arch: "x64",
  },
  serverVersion: "0.0.0-test",
  capabilities: {
    repositoryIdentity: true,
  },
};
const BOOTSTRAP: RelayEnvironmentConnectResponse = {
  environmentId: ENVIRONMENT_ID,
  endpoint: ENDPOINT,
  credential: "relay-bootstrap",
  expiresAt: "2026-06-06T01:00:00.000Z",
};

type RecordedResponse = Response | ((init: RequestInit) => Response | Promise<Response>);

function recordedFetch(responses: ReadonlyArray<RecordedResponse>, descriptor?: object) {
  const calls: Array<readonly [RequestInfo | URL, RequestInit]> = [];
  let responseIndex = 0;
  const fetchFn = ((input, init) => {
    calls.push([input, init ?? {}]);
    if (descriptor !== undefined && String(input).endsWith("/.well-known/t3/environment")) {
      return Promise.resolve(Response.json(descriptor));
    }
    const response = responses[responseIndex++];
    return response === undefined
      ? Promise.reject(new Error(`Unexpected fetch call to ${String(input)}`))
      : Promise.resolve(typeof response === "function" ? response(init ?? {}) : response);
  }) satisfies typeof fetch;
  return { calls, fetchFn };
}

const websocketTicket = (ticket: string) =>
  Response.json({
    ticket,
    expiresAt: "2026-06-06T01:00:00.000Z",
  });

const accessToken = (token: string, scope = AuthStandardClientScopes.join(" ")) =>
  Response.json({
    access_token: token,
    issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
    token_type: "DPoP",
    expires_in: 3_600,
    scope,
  });

const authInvalid = () =>
  Response.json(
    {
      _tag: "EnvironmentAuthInvalidError",
      code: "auth_invalid",
      reason: "invalid_credential",
      traceId: "trace-auth-invalid",
    },
    { status: 401 },
  );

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

const makeHarness = Effect.fn("TestRemoteAuthorization.makeHarness")(function* (input: {
  readonly initialToken?: TokenStore.RemoteDpopAccessToken;
  readonly responses: ReadonlyArray<RecordedResponse>;
  /** Answers every descriptor read, so one that runs beside a ticket does not shift `responses`. */
  readonly descriptor?: object;
  readonly bootstrap?: RelayEnvironmentConnectResponse;
  readonly beforeBootstrap?: Effect.Effect<void, ManagedRelay.ManagedRelayClientError>;
  readonly beforePut?: Effect.Effect<void>;
  readonly clerkToken?: ClientCapabilities.CloudSession["Service"]["clerkToken"];
  // bottega: When set, the harness CloudSession carries the optional sign-in id member.
  readonly signInId?: string | Effect.Effect<Option.Option<string>>;
  readonly credentials?: ReadonlyArray<readonly [string, ConnectionCredential]>;
  readonly directWebSocketHeaders?: boolean;
  // bottega: Fast-path options for mobile Connect direct DPoP headers and 1-RTT host renewal.
  readonly directDpopWebSocketHeaders?: boolean;
  readonly connectDirectRenewal?: boolean;
}) {
  const tokens = yield* Ref.make(
    new Map(
      input.initialToken === undefined
        ? []
        : [[input.initialToken.environmentId, input.initialToken]],
    ),
  );
  const bootstrapCalls = yield* Ref.make(0);
  const relayInputs = yield* Ref.make<
    ReadonlyArray<Parameters<ManagedRelay.ManagedRelayClient["Service"]["connectEnvironment"]>[0]>
  >([]);
  const session = yield* Ref.make<Option.Option<ClientCapabilities.CloudSessionIdentity>>(
    Option.some({ accountId: "account-1" }),
  );
  const thumbprint = yield* Ref.make("thumbprint-1");
  const tokenReads = yield* Queue.unbounded<EnvironmentId>();
  const proofInputs = yield* Ref.make<
    ReadonlyArray<{
      readonly method: string;
      readonly url: string;
      readonly accessToken?: string;
    }>
  >([]);
  const fetch = recordedFetch(input.responses, input.descriptor);

  const tokenStore = TokenStore.RemoteDpopAccessTokenStore.of({
    get: (environmentId) =>
      Ref.get(tokens).pipe(
        Effect.map((current) => Option.fromUndefinedOr(current.get(environmentId))),
        Effect.tap(() => Queue.offer(tokenReads, environmentId)),
      ),
    put: (token) =>
      (input.beforePut ?? Effect.void).pipe(
        Effect.andThen(
          Ref.update(tokens, (current) => {
            const next = new Map(current);
            next.set(token.environmentId, token);
            return next;
          }),
        ),
      ),
    remove: (environmentId) =>
      Ref.update(tokens, (current) => {
        const next = new Map(current);
        next.delete(environmentId);
        return next;
      }),
  });
  const signer = ManagedRelay.ManagedRelayDpopSigner.of({
    thumbprint: Ref.get(thumbprint),
    createProof: (proofInput) =>
      Ref.update(proofInputs, (current) => [...current, proofInput]).pipe(
        Effect.as(`proof:${proofInput.url}`),
      ),
  });
  const unexpected = () => Effect.die("Unexpected relay request");
  const relay = ManagedRelay.ManagedRelayClient.of({
    relayUrl: "https://relay.example.test",
    listEnvironments: unexpected,
    listDevices: unexpected,
    createEnvironmentLinkChallenge: unexpected,
    linkEnvironment: unexpected,
    unlinkEnvironment: unexpected,
    turnOffEnvironmentRemoteControl: unexpected,
    // bottega: the relay client's two sign-in reservation requests.
    reserveEnvironmentRemoteControl: unexpected,
    releaseEnvironmentRemoteControlReservation: unexpected,
    // bottega: the relay client's two requests of a remote control swap.
    prepareEnvironmentRemoteControlSwap: unexpected,
    cancelEnvironmentRemoteControlSwap: unexpected,
    // bottega: the relay client's five requests of the account's plan.
    getPlan: unexpected,
    createPlanPurchaseLink: unexpected,
    createPlanOrdersLink: unexpected,
    getPlanPurchaseStatus: unexpected,
    listPlanOffers: unexpected,
    getT3ChatLink: unexpected,
    createT3ChatLinkRequest: unexpected,
    unlinkT3Chat: unexpected,
    listHostRequests: unexpected,
    approveHostRequest: unexpected,
    rejectHostRequest: unexpected,
    getEnvironmentStatus: unexpected,
    connectEnvironment: (request) =>
      Effect.gen(function* () {
        yield* Ref.update(bootstrapCalls, (count) => count + 1);
        yield* Ref.update(relayInputs, (current) => [...current, request]);
        yield* input.beforeBootstrap ?? Effect.void;
        return input.bootstrap ?? BOOTSTRAP;
      }),
    registerDevice: unexpected,
    unregisterDevice: unexpected,
    registerLiveActivity: unexpected,
    getAgentActivitySnapshot: unexpected,
    resetTokenCache: Effect.void,
  });
  const authLayer =
    input.directWebSocketHeaders === true ||
    input.directDpopWebSocketHeaders === true ||
    input.connectDirectRenewal === true
      ? RemoteEnvironmentAuthorization.layerWithOptions({
          ...(input.directWebSocketHeaders === true ? { directWebSocketHeaders: true } : {}),
          ...(input.directDpopWebSocketHeaders === true
            ? { directDpopWebSocketHeaders: true }
            : {}),
          ...(input.connectDirectRenewal === true ? { connectDirectRenewal: true } : {}),
        })
      : RemoteEnvironmentAuthorization.layerWithOptions();
  const layer = authLayer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        RpcHttp.layerRemoteHttpClient(fetch.fetchFn),
        Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, signer),
        Layer.succeed(ManagedRelay.ManagedRelayClient, relay),
        Layer.succeed(ClientCapabilities.CloudSession, {
          identity: Ref.get(session),
          clerkToken: input.clerkToken ?? Effect.succeed("clerk-session"),
          // bottega: The optional sign-in id member rides the Connect exchange test harness.
          ...(input.signInId !== undefined
            ? {
                signInId:
                  typeof input.signInId === "string"
                    ? Effect.succeedSome(input.signInId)
                    : input.signInId,
              }
            : {}),
        }),
        Layer.succeed(ClientCapabilities.RelayDeviceIdentity, {
          deviceId: Effect.succeedSome("device-1"),
        }),
        Layer.succeed(TokenStore.RemoteDpopAccessTokenStore, tokenStore),
        Layer.sync(ConnectionCredentialStore.ConnectionCredentialStore, () => {
          const stored = new Map(input.credentials);
          return ConnectionCredentialStore.make({
            get: (connectionId) =>
              Effect.sync(() => Option.fromUndefinedOr(stored.get(connectionId))),
            put: (connectionId, credential) =>
              Effect.sync(() => {
                stored.set(connectionId, credential);
              }),
            remove: (connectionId) =>
              Effect.sync(() => {
                stored.delete(connectionId);
              }),
          });
        }),
        Layer.succeed(
          ClientCapabilities.ClientPresentation,
          ClientCapabilities.ClientPresentation.of({
            metadata: {
              label: "Bottega Test",
              deviceType: "mobile",
              os: "test",
            },
          }),
        ),
      ),
    ),
  );
  return {
    layer,
    tokens,
    bootstrapCalls,
    proofInputs,
    fetch,
    relayInputs,
    session,
    thumbprint,
    tokenReads,
  };
});

const requestsTo = (harness: Effect.Success<ReturnType<typeof makeHarness>>, path: string) =>
  harness.fetch.calls.filter(([url]) => String(url).endsWith(path)).length;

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

      const authorized = yield* Effect.gen(function* () {
        const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
        return yield* remote.authorizeDpop({
          expectedEnvironmentId: ENVIRONMENT_ID,
        });
      }).pipe(Effect.provide(harness.layer));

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

        const dpop = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
        }).pipe(Effect.provide(harness.layer));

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

        const renewed = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
        }).pipe(Effect.provide(directHarness.layer));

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

        const fresh = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
        }).pipe(Effect.provide(fallbackHarness.layer));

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

        const authorized = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
        }).pipe(Effect.provide(harness.layer));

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

        const retry = yield* Effect.gen(function* () {
          const remote = yield* RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization;
          return yield* remote.authorizeDpop({ expectedEnvironmentId: ENVIRONMENT_ID });
        }).pipe(Effect.provide(harness.layer));

        expect(retry.socketUrl).toContain("wsTicket=recovered-ticket");
        expect(yield* Ref.get(harness.bootstrapCalls)).toBe(expectedBootstrapCalls);
      }),
  );
});
