/**
 * [INPUT]: Controlled relay responses, signing identity, credential storage and fetch results.
 * [OUTPUT]: The shared remote authorization harness for token, WebSocket and LAN tests.
 * [POS]: Exercises the client authorization layer without platform accounts or network access.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthStandardClientScopes } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import type { RelayEnvironmentConnectResponse } from "@t3tools/contracts/relay";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";

import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as TokenStore from "../authorization/tokenStore.ts";
import type { ConnectionCredential } from "../connection/catalog.ts";
import * as ConnectionCredentialStore from "../connection/credentialStore.ts";
import * as ClientCapabilities from "../platform/capabilities.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RpcHttp from "../rpc/http.ts";

const DEVICE_ID = "device-1";
export const ENVIRONMENT_ID = EnvironmentId.make("environment-1");
export const ENDPOINT = {
  httpBaseUrl: "https://environment.example.test",
  wsBaseUrl: "wss://environment.example.test",
  providerKind: "cloudflare_tunnel" as const,
};
export const DESCRIPTOR: ExecutionEnvironmentDescriptor = {
  environmentId: ENVIRONMENT_ID,
  label: ENVIRONMENT_ID,
  platform: {
    os: "linux",
    arch: "x64",
  },
  serverVersion: "0.0.0-test",
  capabilities: {
    repositoryIdentity: true,
  },
};
export const BOOTSTRAP: RelayEnvironmentConnectResponse = {
  environmentId: ENVIRONMENT_ID,
  endpoint: ENDPOINT,
  credential: "relay-bootstrap",
  expiresAt: "2026-06-06T01:00:00.000Z",
};

type RecordedResponse = Response | ((init: RequestInit) => Response | Promise<Response>);

function recordedFetch(
  responses: ReadonlyArray<RecordedResponse>,
  descriptor?: object | ((origin: string) => object),
) {
  const calls: Array<readonly [RequestInfo | URL, RequestInit]> = [];
  let responseIndex = 0;
  const fetchFn = ((input, init) => {
    calls.push([input, init ?? {}]);
    if (descriptor !== undefined && String(input).endsWith("/.well-known/t3/environment")) {
      const answer =
        typeof descriptor === "function" ? descriptor(new URL(String(input)).origin) : descriptor;
      return Promise.resolve(answer instanceof Response ? answer : Response.json(answer));
    }
    const response = responses[responseIndex++];
    return response === undefined
      ? Promise.reject(new Error(`Unexpected fetch call to ${String(input)}`))
      : Promise.resolve(typeof response === "function" ? response(init ?? {}) : response);
  }) satisfies typeof fetch;
  return { calls, fetchFn };
}

export const accessToken = (token: string, scope = AuthStandardClientScopes.join(" ")) =>
  Response.json({
    access_token: token,
    issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
    token_type: "DPoP",
    expires_in: 3_600,
    scope,
  });

export const authInvalid = () =>
  Response.json(
    {
      _tag: "EnvironmentAuthInvalidError",
      code: "auth_invalid",
      reason: "invalid_credential",
      traceId: "trace-auth-invalid",
    },
    { status: 401 },
  );

export const makeHarness = Effect.fn("TestRemoteAuthorization.makeHarness")(function* (input: {
  readonly initialToken?: TokenStore.RemoteDpopAccessToken;
  readonly responses: ReadonlyArray<RecordedResponse>;
  /** Answers every descriptor read, so one that runs beside a ticket does not shift `responses`. */
  readonly descriptor?: object | ((origin: string) => object);
  // Issue a distinct one-time credential on each relay request.
  readonly bootstrap?:
    | RelayEnvironmentConnectResponse
    | ((n: number) => RelayEnvironmentConnectResponse);
  readonly beforeBootstrap?: Effect.Effect<void, ManagedRelay.ManagedRelayClientError>;
  readonly beforePut?: Effect.Effect<void>;
  readonly clerkToken?: ClientCapabilities.CloudSession["Service"]["clerkToken"];
  // When set, the harness CloudSession carries the optional sign-in id member.
  readonly signInId?: string | Effect.Effect<Option.Option<string>>;
  readonly credentials?: ReadonlyArray<readonly [string, ConnectionCredential]>;
  readonly directWebSocketHeaders?: boolean;
  // Fast-path options for mobile Connect direct DPoP headers and 1-RTT host renewal.
  readonly directDpopWebSocketHeaders?: boolean;
  readonly connectDirectRenewal?: boolean;
  // Opt in to LAN renewal only for tests of the gated behavior.
  readonly connectLanRenewal?: boolean;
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
    // the relay client's two sign-in reservation requests.
    reserveEnvironmentRemoteControl: unexpected,
    releaseEnvironmentRemoteControlReservation: unexpected,
    // the relay client's two requests of a remote control swap.
    prepareEnvironmentRemoteControlSwap: unexpected,
    cancelEnvironmentRemoteControlSwap: unexpected,
    // the relay client's five requests of the account's plan.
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
        // Reserve the sequence number before any concurrent exchange can start.
        const index = yield* Ref.getAndUpdate(bootstrapCalls, (count) => count + 1);
        yield* Ref.update(relayInputs, (current) => [...current, request]);
        yield* input.beforeBootstrap ?? Effect.void;
        // The relay never hands the same credential to two routes.
        return typeof input.bootstrap === "function"
          ? input.bootstrap(index)
          : (input.bootstrap ?? BOOTSTRAP);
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
          // Exercise the same rollout switch as the connection layer.
          ...(input.connectLanRenewal === true ? { connectLanRenewal: true } : {}),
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
          // The optional sign-in id member rides the Connect exchange test harness.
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
          deviceId: Effect.succeedSome(DEVICE_ID),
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
              label: DEVICE_ID,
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

export const requestsTo = (harness: Effect.Success<ReturnType<typeof makeHarness>>, path: string) =>
  harness.fetch.calls.filter(([url]) => String(url).endsWith(path)).length;
