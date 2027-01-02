/**
 * [INPUT]: Cached DPoP tokens, DPoP signers, HTTP clients, and prepared connection metadata.
 * [OUTPUT]: Direct DPoP WebSocket headers, direct host Connect token renewal, verified HTTPS descriptor reuse/backfill, direct DPoP WS recovery, cached Relay token preservation policy, opening-session pipelining policy, and session-pending helpers.
 * [POS]: Concentrates Bottega's Connect connection fast-path logic outside inherited client-runtime files.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthAccessTokenType,
  type AuthAccessTokenResult,
  type AuthClientPresentationMetadata,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import type { RelayManagedEndpoint } from "@t3tools/contracts/relay";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import { msg } from "gt-i18n";

import {
  exchangeRemoteDpopAccessToken,
  type RemoteEnvironmentAuthError,
  resolveRemoteDpopWebSocketConnectionUrl,
} from "../authorization/remote.ts";
import * as TokenStore from "../authorization/tokenStore.ts";
import type { DpopConnectionCredential } from "../connection/catalog.ts";
import {
  appendOrchestrationProtocol,
  orchestrationProtocolCompatibilityError,
} from "../connection/compatibility.ts";
import { environmentMismatchError, mapRemoteDpopEnvironmentError } from "../connection/errors.ts";
import {
  ConnectionTransientError,
  type ConnectionAttemptError,
  type PreparedConnection,
  type PreparedHttpAuthorization,
} from "../connection/model.ts";
import { environmentEndpointUrl } from "../environment/endpoint.ts";
import { translatableDetail } from "../errors/translatable.ts";

/** Shorter LAN probe head start for Connect-first mobile clients before racing Connect. */
export const MOBILE_CONNECT_ROUTE_CHECK_HEAD_START_MS = 120;

/** Timeout for cached Relay endpoint ws-ticket requests before treating the attempt as timed out. */
export const CACHED_RELAY_SOCKET_TIMEOUT_MS = 5_000;

const DIRECT_CONNECT_RENEWAL_TIMEOUT_MS = 4_000;

export interface IssuedDpopToken {
  readonly token: TokenStore.RemoteDpopAccessToken;
  readonly descriptor?: ExecutionEnvironmentDescriptor;
}

export type ConnectRenewalResult = IssuedDpopToken | "unreachable" | "bootstrap" | "rejected";

export const connectAuthorizationUnavailable = () =>
  new ConnectionTransientError({
    reason: "remote-unavailable",
    ...translatableDetail(msg("The environment could not authorize the connection.")),
    hop: "server",
  });

/** Only the relay's managed HTTPS origin can receive a Connect access token for renewal. */
export function connectTunnelOrigin(endpoint: RelayManagedEndpoint): string | undefined {
  let http: URL;
  let ws: URL;
  try {
    http = new URL(endpoint.httpBaseUrl);
    ws = new URL(endpoint.wsBaseUrl);
  } catch {
    return undefined;
  }
  if (
    endpoint.providerKind !== "cloudflare_tunnel" ||
    http.protocol !== "https:" ||
    ws.protocol !== "wss:" ||
    http.host !== ws.host ||
    http.username ||
    http.password ||
    http.search ||
    http.hash ||
    ws.username ||
    ws.password ||
    ws.search ||
    ws.hash
  ) {
    return undefined;
  }
  return http.origin;
}

/** The host reports remaining seconds at issuance. Never add the response trip to that lifetime. */
export const connectTokenLifetime = Effect.fnUntraced(function* (
  access: AuthAccessTokenResult,
  startedAt: number,
) {
  const checkedAt = access.connect_checked_at;
  const expiresAtEpochMs = startedAt + access.expires_in * 1_000;
  if (
    access.token_type !== "DPoP" ||
    !Number.isSafeInteger(expiresAtEpochMs) ||
    expiresAtEpochMs <= (yield* Clock.currentTimeMillis) ||
    (checkedAt !== undefined && !Number.isFinite(Date.parse(checkedAt))) ||
    (access.connect_renewal_capped && checkedAt === undefined)
  ) {
    return yield* connectAuthorizationUnavailable();
  }
  return {
    expiresAtEpochMs,
    ...(checkedAt !== undefined ? { connectCheckedAt: checkedAt } : {}),
    ...(access.connect_renewal_capped ? { connectRenewalCapped: true as const } : {}),
  };
});

export function isConnectRefusal(
  error: ConnectionAttemptError | RemoteEnvironmentAuthError,
): boolean {
  return (
    error._tag === "EnvironmentAuthInvalidError" &&
    (error.connectRefusalReason !== undefined ||
      error.credentialFailureReason === "session_revoked")
  );
}

/**
 * A pure timeout on a cached Relay ws-ticket indicates a transient network blip rather than
 * a revoked token or rotated tunnel (which returns 401 or 503/530), so keep the cached token.
 */
export function shouldPreserveCachedRelayTokenOnSocketFailure(
  error: { readonly _tag: string },
  staleRelayDescriptor: boolean,
): boolean {
  return !staleRelayDescriptor && error._tag === "RemoteEnvironmentAuthTimeoutError";
}

/** The host never judged the token: no answer came, or only the tunnel's own error page. */
export const isUndelivered = (error: RemoteEnvironmentAuthError | ConnectionAttemptError) =>
  error._tag === "RemoteEnvironmentAuthTimeoutError" ||
  error._tag === "RemoteEnvironmentAuthFetchError" ||
  (error._tag === "RemoteEnvironmentAuthUndeclaredStatusError" && error.status >= 500);

/**
 * After minting a fresh Relay token, only evict it if the host explicitly rejected the token or
 * returned an undeclared HTTP status, not when the request never reached it.
 */
export function shouldEvictMintedRelayTokenOnSocketFailure(
  error: RemoteEnvironmentAuthError | ConnectionAttemptError,
): boolean {
  return (
    error._tag === "ConnectionBlockedError" ||
    error._tag === "EnvironmentAuthInvalidError" ||
    (error._tag === "RemoteEnvironmentAuthUndeclaredStatusError" && !isUndelivered(error))
  );
}

function rpcSocketUrl(wsBaseUrl: string): URL {
  const url = new URL(wsBaseUrl);
  if (url.pathname === "" || url.pathname === "/") {
    url.pathname = "/ws";
  }
  return url;
}

/**
 * Signs a single GET /ws DPoP proof so native WebSockets supporting custom headers
 * skip the POST /api/auth/websocket-ticket/rpc round trip completely.
 */
export const resolveDirectDpopWebSocketConnection = Effect.fn(
  "bottega.connectFastPath.resolveDirectDpopWebSocketConnection",
)(function* <E>(input: {
  readonly wsBaseUrl: string;
  readonly accessToken: string;
  readonly createProof: (input: {
    readonly method: "GET";
    readonly url: string;
    readonly accessToken: string;
  }) => Effect.Effect<string, E>;
}) {
  const url = rpcSocketUrl(input.wsBaseUrl);
  const proofUrl = `${url.protocol === "wss:" ? "https:" : "http:"}//${url.host}${url.pathname}`;
  const upgradeProof = yield* input.createProof({
    method: "GET",
    url: proofUrl,
    accessToken: input.accessToken,
  });
  return {
    socketUrl: url.toString(),
    socketHeaders: {
      authorization: `DPoP ${input.accessToken}`,
      dpop: upgradeProof,
    } as Readonly<Record<string, string>>,
  };
});

/**
 * Reuses a cached HTTPS Relay descriptor only when it matches the environment and is already
 * protocol-compatible, so updated hosts never stay stuck behind a stale incompatibility block.
 */
export function canReuseCachedRelayDescriptor(
  token: Pick<TokenStore.RemoteDpopAccessToken, "environmentId" | "endpoint" | "descriptor">,
): ExecutionEnvironmentDescriptor | undefined {
  if (!token.endpoint.httpBaseUrl.startsWith("https:")) {
    return undefined;
  }
  if (token.descriptor?.environmentId !== token.environmentId) {
    return undefined;
  }
  if (orchestrationProtocolCompatibilityError(token.descriptor) !== null) {
    return undefined;
  }
  return token.descriptor;
}

/**
 * Persists a verified, protocol-compatible HTTPS descriptor onto the matching stored token only
 * when the signed-in account and stored access token have not changed since the lookup began.
 */
export const backfillVerifiedHttpsDescriptor = Effect.fn(
  "bottega.connectFastPath.backfillVerifiedHttpsDescriptor",
)(function* (input: {
  readonly token: TokenStore.RemoteDpopAccessToken;
  readonly descriptor: ExecutionEnvironmentDescriptor;
  readonly expectedAccountId: string;
  readonly currentAccountId: Effect.Effect<Option.Option<string>>;
  readonly tokenStore: TokenStore.RemoteDpopAccessTokenStore["Service"];
}) {
  if (
    !input.token.endpoint.httpBaseUrl.startsWith("https:") ||
    input.descriptor.environmentId !== input.token.environmentId ||
    orchestrationProtocolCompatibilityError(input.descriptor) !== null
  ) {
    return;
  }
  const activeAccountId = yield* input.currentAccountId;
  if (Option.isNone(activeAccountId) || activeAccountId.value !== input.expectedAccountId) {
    return;
  }
  const stored = yield* input.tokenStore.get(input.token.environmentId);
  if (
    Option.isNone(stored) ||
    !TokenStore.sameTokenRevision(stored.value, input.token) ||
    stored.value.accountId !== input.expectedAccountId
  ) {
    return;
  }
  const origin = connectTunnelOrigin(stored.value.endpoint);
  const verified = new TokenStore.RemoteDpopAccessToken({
    ...stored.value,
    descriptor: input.descriptor,
    ...(origin ? { verifiedConnectOrigin: origin } : {}),
  });
  if (TokenStore.sameTokenRevision(stored.value, verified)) return;
  yield* input.tokenStore.put(verified, stored.value);
  // Guard against a concurrent sign-out or account switch racing with tokenStore.put.
  const afterAccountId = yield* input.currentAccountId;
  if (Option.isNone(afterAccountId) || afterAccountId.value !== input.expectedAccountId) {
    const written = yield* input.tokenStore.get(input.token.environmentId);
    if (Option.isSome(written) && TokenStore.sameTokenRevision(written.value, verified)) {
      yield* input.tokenStore.remove(input.token.environmentId, verified);
    }
  }
});

/** A host that checks revocations, and a tunnel that this device has not used with this login. */
const isTunnelUnchecked = (token: TokenStore.RemoteDpopAccessToken) =>
  token.connectCheckedAt !== undefined && token.verifiedConnectOrigin === undefined;

/**
 * Whether an expired or soon-to-expire cached Connect token is eligible for direct renewal against
 * its HTTPS tunnel before falling back to Clerk + Relay. A tunnel that was never used is checked
 * before the token is sent to it.
 */
export function canAttemptDirectConnectRenewal(
  cached: Option.Option<TokenStore.RemoteDpopAccessToken>,
  input: {
    readonly expectedEnvironmentId: EnvironmentId;
    readonly accountId: string;
    readonly thumbprint: string;
    readonly signInId?: string | undefined;
    readonly learned?: boolean;
    readonly rejectedAccessToken?: string | undefined;
  },
): TokenStore.RemoteDpopAccessToken | undefined {
  if (Option.isNone(cached)) return undefined;
  const token = cached.value;
  const origin = connectTunnelOrigin(token.endpoint);
  if (
    token.environmentId !== input.expectedEnvironmentId ||
    token.accountId !== input.accountId ||
    token.dpopThumbprint !== input.thumbprint ||
    token.accessToken === input.rejectedAccessToken ||
    token.signInId !== input.signInId ||
    origin === undefined ||
    (token.verifiedConnectOrigin !== undefined && token.verifiedConnectOrigin !== origin) ||
    ((input.learned || token.connectCheckedAt !== undefined) &&
      (!token.signInId ||
        token.connectCheckedAt === undefined ||
        !Number.isFinite(Date.parse(token.connectCheckedAt)) ||
        (!isTunnelUnchecked(token) && canReuseCachedRelayDescriptor(token) === undefined)))
  ) {
    return undefined;
  }
  return token;
}

/**
 * Attempts direct 1-RTT Connect token renewal on the known HTTPS host.
 * Only a transport failure permits use of the unexpired token if relay bootstrap also fails.
 * Propagates explicit host Connect refusals (signed_out / disconnected) immediately.
 */
const tryDirectConnectTokenRenewal = Effect.fn(
  "bottega.connectFastPath.tryDirectConnectTokenRenewal",
)(function* <E>(input: {
  readonly cached: TokenStore.RemoteDpopAccessToken;
  readonly accountId: string;
  readonly thumbprint: string;
  readonly clientMetadata: AuthClientPresentationMetadata;
  readonly createProof: (input: {
    readonly method: "POST";
    readonly url: string;
  }) => Effect.Effect<string, E>;
  readonly httpClient: HttpClient.HttpClient;
}): Effect.fn.Return<ConnectRenewalResult, ConnectionAttemptError | E> {
  const proof = yield* input.createProof({
    method: "POST",
    url: environmentEndpointUrl(input.cached.endpoint.httpBaseUrl, "/oauth/token"),
  });
  const startedAt = yield* Clock.currentTimeMillis;
  const accessResult = yield* exchangeRemoteDpopAccessToken({
    httpBaseUrl: input.cached.endpoint.httpBaseUrl,
    credential: input.cached.accessToken,
    credentialType: AuthAccessTokenType,
    dpopProof: proof,
    clientMetadata: input.clientMetadata,
    timeoutMs: DIRECT_CONNECT_RENEWAL_TIMEOUT_MS,
  }).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.provideService(HttpClient.HttpClient, input.httpClient),
    Effect.withSpan("environment.authorization.connectDirectRenewal"),
    Effect.result,
  );
  if (Result.isFailure(accessResult)) {
    const failure = accessResult.failure;
    if (isConnectRefusal(failure) || failure._tag === "EnvironmentConnectCheckPendingError") {
      return yield* mapRemoteDpopEnvironmentError(failure, "relay");
    }
    if (failure._tag === "EnvironmentAuthInvalidError") return "rejected";
    return isUndelivered(failure) ? "unreachable" : "bootstrap";
  }
  const lifetime = yield* connectTokenLifetime(accessResult.success, startedAt);
  // A rolling downgrade must go through relay authorization again.
  const previous = input.cached.connectCheckedAt;
  if (previous !== undefined) {
    const next = lifetime.connectCheckedAt;
    if (next === undefined || Date.parse(next) < Date.parse(previous)) return "bootstrap";
    if (
      input.cached.connectRenewalCapped &&
      Date.parse(next) === Date.parse(previous) &&
      (!lifetime.connectRenewalCapped || lifetime.expiresAtEpochMs > input.cached.expiresAtEpochMs)
    ) {
      return yield* connectAuthorizationUnavailable();
    }
  }
  const cachedDescriptor = canReuseCachedRelayDescriptor(input.cached);
  const renewed = new TokenStore.RemoteDpopAccessToken({
    environmentId: input.cached.environmentId,
    accountId: input.accountId,
    label: input.cached.label,
    endpoint: input.cached.endpoint,
    accessToken: accessResult.success.access_token,
    ...lifetime,
    ...(input.cached.signInId ? { signInId: input.cached.signInId } : {}),
    ...(input.cached.verifiedConnectOrigin
      ? { verifiedConnectOrigin: input.cached.verifiedConnectOrigin }
      : {}),
    dpopThumbprint: input.thumbprint,
    ...(cachedDescriptor !== undefined ? { descriptor: cachedDescriptor } : {}),
  });
  return {
    token: renewed,
    ...(cachedDescriptor !== undefined ? { descriptor: cachedDescriptor } : {}),
  };
});

/**
 * Renews through the token's HTTPS tunnel. The relay named that address and TLS proves it, but a
 * device that only used the LAN has not seen which computer answers there. So its descriptor is
 * read first, without the token, and the renewed token keeps the result.
 */
export const renewThroughConnectTunnel = Effect.fnUntraced(
  function* <E>(
    input: Parameters<typeof tryDirectConnectTokenRenewal<E>>[0] & {
      readonly fetchDescriptor: (
        httpBaseUrl: string,
      ) => Effect.Effect<ExecutionEnvironmentDescriptor, ConnectionAttemptError>;
    },
  ): Effect.fn.Return<ConnectRenewalResult, ConnectionAttemptError | E> {
    if (!isTunnelUnchecked(input.cached)) return yield* tryDirectConnectTokenRenewal(input);
    const origin = connectTunnelOrigin(input.cached.endpoint);
    const answer = yield* input.fetchDescriptor(input.cached.endpoint.httpBaseUrl).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, {
        redirect: "error",
        cache: "no-store",
      }),
      Effect.option,
    );
    if (Option.isNone(answer)) return "unreachable";
    const cached = new TokenStore.RemoteDpopAccessToken({
      ...input.cached,
      descriptor: answer.value,
      ...(origin ? { verifiedConnectOrigin: origin } : {}),
    });
    if (canReuseCachedRelayDescriptor(cached) === undefined) return "bootstrap";
    return yield* tryDirectConnectTokenRenewal({ ...input, cached });
  },
  (renewal) =>
    // The check and the renewal share the one wait that a route walk allows.
    renewal.pipe(
      Effect.timeoutOption(DIRECT_CONNECT_RENEWAL_TIMEOUT_MS),
      Effect.map(Option.getOrElse(() => "unreachable" as const)),
    ),
);

/**
 * Recovers once from a direct-header DPoP WebSocket upgrade transport failure:
 * - falls back to `wsTicket` when the token is valid (e.g. proxy stripped upgrade headers);
 * - checks live compatibility and environment identity;
 * - refreshes stale Relay tunnel endpoints or rejected tokens through Relay (or direct renewal).
 */
export const recoverDirectDpopWebSocketFailure = Effect.fn(
  "bottega.connectFastPath.recoverDirectDpopWebSocketFailure",
)(function* (input: {
  readonly prepared: PreparedConnection;
  readonly capped: boolean;
  readonly transportError: ConnectionAttemptError;
  readonly probeTimeoutMs: number;
  readonly httpClient: HttpClient.HttpClient;
  readonly createProof: (proof: {
    readonly method: "GET" | "POST";
    readonly url: string;
    readonly accessToken: string;
  }) => Effect.Effect<string, ConnectionAttemptError>;
  readonly fetchDescriptor: (
    httpBaseUrl: string,
    connectionMethod: "direct" | "relay",
    timeoutMs: number,
  ) => Effect.Effect<ExecutionEnvironmentDescriptor, ConnectionAttemptError>;
  readonly renewDirectDpopToken: (
    connection: { readonly connectionId: string; readonly httpBaseUrl: string },
    rejectedAccessToken: string,
  ) => Effect.Effect<DpopConnectionCredential, ConnectionAttemptError>;
  readonly directHttpAuthorization: (
    connection: { readonly connectionId: string; readonly httpBaseUrl: string },
    credential: DpopConnectionCredential,
  ) => PreparedHttpAuthorization;
  readonly reauthorizeDpop: (params: {
    readonly expectedEnvironmentId: EnvironmentId;
    readonly rejectedAccessToken: string;
    /** The tunnel never delivered the token, so the host did not reject it. */
    readonly undelivered: boolean;
    readonly directEndpoint?: { readonly httpBaseUrl: string; readonly wsBaseUrl: string };
  }) => Effect.Effect<
    Omit<PreparedConnection, "target"> & { readonly descriptor?: ExecutionEnvironmentDescriptor },
    ConnectionAttemptError
  >;
}): Effect.fn.Return<PreparedConnection, ConnectionAttemptError> {
  const { prepared, transportError } = input;
  if (prepared.httpAuthorization?._tag !== "Dpop") {
    return yield* transportError;
  }
  const auth = prepared.httpAuthorization;
  const isRelayTarget = prepared.target._tag === "RelayConnectionTarget";
  const connectionMethod = isRelayTarget ? "relay" : "direct";
  const wsBaseUrl = `${prepared.httpBaseUrl.startsWith("https:") ? "wss:" : "ws:"}//${new URL(prepared.httpBaseUrl).host}/`;
  const probeDescriptor = yield* input
    .fetchDescriptor(prepared.httpBaseUrl, connectionMethod, input.probeTimeoutMs)
    .pipe(Effect.option, Effect.forkChild);
  const ticketResult = yield* resolveRemoteDpopWebSocketConnectionUrl({
    wsBaseUrl,
    httpBaseUrl: prepared.httpBaseUrl,
    accessToken: auth.accessToken,
    createProof: input.createProof,
    timeoutMs: input.probeTimeoutMs,
  }).pipe(Effect.provideService(HttpClient.HttpClient, input.httpClient), Effect.result);
  const liveDescriptor = yield* Fiber.join(probeDescriptor);
  if (Option.isSome(liveDescriptor)) {
    if (liveDescriptor.value.environmentId !== prepared.environmentId) {
      return yield* environmentMismatchError({
        expected: prepared.environmentId,
        actual: liveDescriptor.value.environmentId,
      });
    }
    const compatibilityError = orchestrationProtocolCompatibilityError(liveDescriptor.value);
    if (compatibilityError !== null) {
      return yield* compatibilityError;
    }
  }
  if (Result.isSuccess(ticketResult)) {
    // Token is valid and host answered HTTP: fall back to wsTicket in case a proxy stripped WS headers.
    const { socketHeaders: _headers, ...withoutHeaders } = prepared;
    return {
      ...withoutHeaders,
      ...(Option.isSome(liveDescriptor) ? { descriptor: liveDescriptor.value } : {}),
      socketUrl: appendOrchestrationProtocol(ticketResult.success),
    } satisfies PreparedConnection;
  }
  const failure = ticketResult.failure;
  if (failure._tag === "ConnectionBlockedError") {
    return yield* failure;
  }
  if (failure._tag === "EnvironmentAuthInvalidError" && isConnectRefusal(failure)) {
    return yield* mapRemoteDpopEnvironmentError(failure, connectionMethod);
  }
  if (auth.directConnection !== undefined) {
    if (failure._tag !== "EnvironmentAuthInvalidError") {
      return yield* transportError;
    }
    const renewed = yield* input.renewDirectDpopToken(auth.directConnection, auth.accessToken);
    const socket = yield* resolveDirectDpopWebSocketConnection({
      wsBaseUrl,
      accessToken: renewed.accessToken,
      createProof: input.createProof,
    });
    return {
      ...prepared,
      ...socket,
      ...(Option.isSome(liveDescriptor) ? { descriptor: liveDescriptor.value } : {}),
      socketUrl: appendOrchestrationProtocol(socket.socketUrl),
      httpAuthorization: input.directHttpAuthorization(auth.directConnection, renewed),
    } satisfies PreparedConnection;
  }
  // On a Relay route, a 503/transport/timeout failure can mean the cached tunnel endpoint moved,
  // so refresh through Relay just as the ticket path does; on a direct route, only re-auth on 401.
  if ((!isRelayTarget || input.capped) && failure._tag !== "EnvironmentAuthInvalidError") {
    return yield* transportError;
  }
  const fresh = yield* input.reauthorizeDpop({
    expectedEnvironmentId: prepared.environmentId,
    rejectedAccessToken: auth.accessToken,
    undelivered: isRelayTarget && isUndelivered(failure),
    ...(!isRelayTarget ? { directEndpoint: { httpBaseUrl: prepared.httpBaseUrl, wsBaseUrl } } : {}),
  });
  const compatibilityError =
    fresh.descriptor === undefined
      ? null
      : orchestrationProtocolCompatibilityError(fresh.descriptor);
  if (compatibilityError !== null) {
    return yield* compatibilityError;
  }
  return {
    ...fresh,
    target: prepared.target,
    socketUrl: appendOrchestrationProtocol(fresh.socketUrl),
  } satisfies PreparedConnection;
});

/**
 * Pipelines subscribeShell on the opening WebSocket for direct routes AND for Connect routes
 * that already hold a resumable cached shell, skipping the wasted early HTTP request.
 */
export function shouldPipelineOpeningShell(input: {
  readonly hasOpeningSession: boolean;
  readonly prepared: PreparedConnection | null;
  readonly hasDescriptorIdentity: boolean;
  readonly hasResumableCache: boolean;
}): boolean {
  if (!input.hasOpeningSession || input.prepared === null || !input.hasDescriptorIdentity) {
    return false;
  }
  if (input.prepared.target._tag !== "RelayConnectionTarget") {
    return true;
  }
  return input.hasResumableCache;
}

/**
 * Cold-start attempts that fire before the cloud account loads should not escalate retry
 * backoff or brand the environment with a connection error before credentials arrive.
 */
export function isSessionPendingFailure(error: ConnectionAttemptError | null | undefined): boolean {
  return error?._tag === "ConnectionTransientError" && error.reason === "session-pending";
}
