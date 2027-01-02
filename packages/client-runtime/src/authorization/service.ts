import { msg } from "gt-i18n";
import { translatableDetail } from "../errors/translatable.ts";
import { AuthAccessTokenType, connectDeviceVerificationCode } from "@t3tools/contracts/auth";
import { type ClientConnectionMethod, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import { RelayEnvironmentConnectScope } from "@t3tools/contracts/relay";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import {
  directWebSocketUrl,
  exchangeRemoteDpopAccessToken,
  type RemoteEnvironmentAuthError,
  resolveDirectBearerWebSocketConnection,
  resolveDirectDpopWebSocketConnection,
  resolveRemoteDpopWebSocketConnectionUrl,
  resolveRemoteWebSocketConnectionUrl,
} from "./remote.ts";
import {
  credentialMissingError,
  environmentMismatchError,
  mapManagedRelayError,
  mapRemoteDpopEnvironmentError,
  mapRemoteEnvironmentError,
} from "../connection/errors.ts";
import { DpopConnectionCredential } from "../connection/catalog.ts";
import * as ConnectionCredentialStore from "../connection/credentialStore.ts";
import {
  ConnectionBlockedError,
  ConnectionTransientError,
  type ConnectionAttemptError,
  type DirectDpopConnection,
} from "../connection/model.ts";
import { isLanAddress } from "../connection/routes.ts";
import { fetchRemoteEnvironmentDescriptor } from "../environment/descriptor.ts";
import { environmentEndpointUrl } from "../environment/endpoint.ts";
import * as ClientCapabilities from "../platform/capabilities.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import * as TokenStore from "./tokenStore.ts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";

import {
  DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS,
  type PreparedConnection,
  type PreparedHttpAuthorization,
} from "../connection/model.ts";
// bottega: Connect fast path helpers (direct DPoP WS headers, direct host Connect renewal, cached HTTPS descriptors, WS recovery, cached Relay token preservation).
import {
  backfillVerifiedHttpsDescriptor,
  CACHED_RELAY_SOCKET_TIMEOUT_MS,
  connectTokenLifetime,
  connectTunnelOrigin,
  isConnectRefusal,
  type IssuedDpopToken,
  canReuseCachedRelayDescriptor,
  recoverDirectDpopWebSocketFailure,
  resolveDirectDpopWebSocketConnection as resolveBottegaDirectDpopWebSocketConnection,
  isUndelivered,
  shouldEvictMintedRelayTokenOnSocketFailure,
  shouldPreserveCachedRelayTokenOnSocketFailure,
  renewThroughConnectTunnel,
} from "../bottega/connectFastPath.ts";

// bottega: Keep renewal sharing separate from route-local bootstrap and identity checks.
import { renewSocketToken } from "../bottega/connectSocketRenewal.ts";
import type { RpcSession } from "../rpc/session.ts";
import { makeConnectTokenCache, type ConnectGrant } from "../bottega/connectTokenCache.ts";

export interface AuthorizedRemoteEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly httpBaseUrl: string;
  readonly socketUrl: string;
  readonly socketHeaders?: Readonly<Record<string, string>>;
  readonly httpAuthorization: PreparedHttpAuthorization;
  readonly descriptor?: ExecutionEnvironmentDescriptor;
}

/**
 * Both ways to go on from one checked address and DPoP token, where the socket can set headers.
 * Neither has started: whoever opens the socket decides when, and may run both.
 */
export interface HeadersOrTicket<A> {
  readonly withHeaders: Effect.Effect<A, ConnectionAttemptError>;
  /** Everything a client without headers does from here on. */
  readonly withTicket: Effect.Effect<A, ConnectionAttemptError>;
}

export type AuthorizedSocket =
  | AuthorizedRemoteEnvironment
  | HeadersOrTicket<AuthorizedRemoteEnvironment>;

export interface RemoteEnvironmentAuthorizationOptions {
  /**
   * Authenticate the WebSocket upgrade with headers instead of a ticket, on direct addresses.
   * Needs a `Socket.WebSocketConstructor` that accepts `{ headers }`. `"dpop"` leaves Bearer
   * tokens on tickets: only a DPoP upgrade has a ticket ready in case it does not open.
   */
  readonly directWebSocketHeaders?: boolean | "dpop";
  // bottega: Send DPoP upgrade headers directly without affecting existing Bearer ticket flows.
  readonly directDpopWebSocketHeaders?: boolean;
  // bottega: Allow expired Connect DPoP tokens to renew directly on linked HTTPS hosts before falling back to Relay.
  readonly connectDirectRenewal?: boolean;
  // bottega: LAN renewal additionally requires a host that enforces revocation checks.
  readonly connectLanRenewal?: boolean;
}

export interface AuthorizedRemoteHttpEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly httpBaseUrl: string;
  readonly httpAuthorization: Extract<PreparedHttpAuthorization, { readonly _tag: "Dpop" }>;
}

export class RemoteEnvironmentAuthorization extends Context.Service<
  RemoteEnvironmentAuthorization,
  {
    readonly authorizeBearer: (input: {
      readonly expectedEnvironmentId: EnvironmentId;
      readonly httpBaseUrl: string;
      readonly wsBaseUrl: string;
      readonly bearerToken: string;
      readonly connectionMethod: ClientConnectionMethod;
    }) => Effect.Effect<AuthorizedRemoteEnvironment, ConnectionAttemptError>;
    readonly authorizeDpop: (input: {
      readonly expectedEnvironmentId: EnvironmentId;
      /**
       * The access token is not bound to an origin, and each proof is minted
       * for the URL it signs, so a token from the relay also works on the
       * environment's LAN or tailnet address.
       */
      readonly directEndpoint?: { readonly httpBaseUrl: string; readonly wsBaseUrl: string };
    }) => Effect.Effect<AuthorizedSocket, ConnectionAttemptError>;
    /** A saved address paired with this device's DPoP key, which renews with the host itself. */
    readonly authorizeDirectDpop: (input: {
      readonly expectedEnvironmentId: EnvironmentId;
      readonly connectionId: string;
      readonly httpBaseUrl: string;
      readonly wsBaseUrl: string;
    }) => Effect.Effect<AuthorizedSocket, ConnectionAttemptError>;
    readonly authorizeDirectDpopHttp: (
      connection: DirectDpopConnection,
      rejectedAccessToken?: string,
    ) => Effect.Effect<
      Extract<PreparedHttpAuthorization, { readonly _tag: "Dpop" }>,
      ConnectionAttemptError
    >;
    readonly authorizeDpopHttp: (input: {
      readonly expectedEnvironmentId: EnvironmentId;
      readonly rejectedAccessToken?: string;
      readonly directHttpBaseUrl?: string;
      // bottega: An old connection cannot borrow a newer login for HTTP.
      readonly authorization?: PreparedHttpAuthorization;
    }) => Effect.Effect<AuthorizedRemoteHttpEnvironment, ConnectionAttemptError>;
    /**
     * Lets the next direct authorization of this address skip its own descriptor
     * read. Kept only where the address reaches the same machine on every network.
     */
    readonly rememberCheckedDescriptor: (
      httpBaseUrl: string,
      descriptor: Option.Option<ExecutionEnvironmentDescriptor>,
      keepsItsHost: boolean,
    ) => Effect.Effect<void>;
    /**
     * Renews a live socket's token before it expires, so the server moves the
     * socket to the new session instead of closing it. Runs until interrupted.
     */
    readonly renewDpopBeforeExpiry: (input: {
      readonly expectedEnvironmentId: EnvironmentId;
      readonly expiresAtEpochMs: number;
      /** A learned route still needs cloud bootstrap, unlike a directly paired connection. */
      readonly directHttpBaseUrl?: string;
      readonly directConnection?: DirectDpopConnection;
      // bottega: Check notifications belong to this grant on this socket.
      readonly authorization?: PreparedHttpAuthorization;
      readonly session?: RpcSession;
    }) => Effect.Effect<void, ConnectionAttemptError>;
    // bottega: Fence renewal immediately when a request reports a host refusal.
    readonly refuseConnectAccess?: (
      authorization: PreparedHttpAuthorization,
      error: ConnectionAttemptError,
    ) => Effect.Effect<void, ConnectionAttemptError>;
    // bottega: Recover from a direct DPoP WebSocket header handshake failure (401 eviction/re-auth, 426 compatibility, or wsTicket fallback).
    readonly recoverDirectDpopWebSocketFailure?: (
      prepared: PreparedConnection,
      transportError: ConnectionAttemptError,
    ) => Effect.Effect<PreparedConnection, ConnectionAttemptError>;
  }
>()("@t3tools/client-runtime/authorization/service/RemoteEnvironmentAuthorization") {}

const CACHED_ENDPOINT_SOCKET_TIMEOUT_MS = 3_000;
const CLOUD_SESSION_LOAD_GRACE_NANOS = 30_000_000_000n;
const CHECKED_DESCRIPTOR_TTL_NANOS = 5_000_000_000n;
// A LAN host answers well inside this, so one the device has left frees its attempt sooner. Loopback
// gets the ordinary timeout: a silent server there is busy, not out of reach.
const LAN_DESCRIPTOR_TIMEOUT_MS = 3_000;

function mapDpopSocketError(
  error: RemoteEnvironmentAuthError | ConnectionAttemptError,
  connectionMethod: "relay" | "direct",
) {
  return error._tag === "ConnectionTransientError" || error._tag === "ConnectionBlockedError"
    ? error
    : mapRemoteDpopEnvironmentError(error, connectionMethod);
}

function approvalPendingError(
  hostLabel: string,
  thumbprint: string,
  traceId: string,
  via: "relay" | "direct",
) {
  const verificationCode = connectDeviceVerificationCode(thumbprint);
  return new ConnectionTransientError({
    reason: "approval-pending",
    ...translatableDetail(
      msg`Approve this device on ${{ host: hostLabel }}. It shows code ${{ verificationCode }}.`,
    ),
    verificationCode,
    traceId,
    hop: "server",
    via,
    failureCause: "approval_pending",
  });
}

const fetchDescriptor = Effect.fn("clientRuntime.connection.remote.fetchDescriptor")(function* (
  httpBaseUrl: string,
  connectionMethod: ClientConnectionMethod,
  timeoutMs?: number,
) {
  return yield* fetchRemoteEnvironmentDescriptor({
    httpBaseUrl,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }).pipe(Effect.mapError((error) => mapRemoteEnvironmentError(error, connectionMethod)));
});

const makeWithOptions = Effect.fn("RemoteEnvironmentAuthorization.make")(function* (
  options: RemoteEnvironmentAuthorizationOptions = {},
) {
  const serviceScope = yield* Scope.Scope;
  const signer = yield* ManagedRelay.ManagedRelayDpopSigner;
  const relay = yield* ManagedRelay.ManagedRelayClient;
  const cloudSession = yield* ClientCapabilities.CloudSession;
  const deviceIdentity = yield* ClientCapabilities.RelayDeviceIdentity;
  const presentation = yield* ClientCapabilities.ClientPresentation;
  const tokenStore = yield* TokenStore.RemoteDpopAccessTokenStore;
  const credentials = yield* ConnectionCredentialStore.ConnectionCredentialStore;
  const httpClient = yield* HttpClient.HttpClient;
  const tokenLock = yield* Semaphore.make(1);
  const startedAt = yield* Clock.monotonicTimeNanos;
  const directTokenLocks = yield* KeyedLock.make<string>();
  // A route or host check hands its descriptor to the connect it leads to, once,
  // so the connect skips a round trip. Only over HTTPS or loopback: any other
  // plain http address can belong to another machine after a network change.
  const checkedDescriptors = new Map<
    string,
    { readonly descriptor: ExecutionEnvironmentDescriptor; readonly at: bigint }
  >();

  /**
   * A saved LAN address can belong to another machine on a different network.
   */
  const verifyDirectEndpoint = Effect.fn("clientRuntime.connection.remote.verifyDirectEndpoint")(
    function* (input: {
      readonly expectedEnvironmentId: EnvironmentId;
      readonly httpBaseUrl: string;
      readonly connectionMethod: ClientConnectionMethod;
    }) {
      const checked = checkedDescriptors.get(input.httpBaseUrl);
      checkedDescriptors.delete(input.httpBaseUrl);
      // A remembered mismatch still reads again, so a host that answers for the
      // right environment a moment later is not blocked.
      const descriptor =
        checked !== undefined &&
        checked.descriptor.environmentId === input.expectedEnvironmentId &&
        (yield* Clock.monotonicTimeNanos) - checked.at <= CHECKED_DESCRIPTOR_TTL_NANOS
          ? checked.descriptor
          : yield* fetchDescriptor(
              input.httpBaseUrl,
              input.connectionMethod,
              input.connectionMethod === "direct" && isLanAddress(input.httpBaseUrl)
                ? LAN_DESCRIPTOR_TIMEOUT_MS
                : undefined,
            ).pipe(Effect.provideService(HttpClient.HttpClient, httpClient));
      if (descriptor.environmentId !== input.expectedEnvironmentId) {
        return yield* environmentMismatchError({
          expected: input.expectedEnvironmentId,
          actual: descriptor.environmentId,
        });
      }
      return descriptor;
    },
  );

  const authorizeBearer = Effect.fn("clientRuntime.connection.remote.authorizeBearer")(
    function* (input: {
      readonly expectedEnvironmentId: Parameters<
        RemoteEnvironmentAuthorization["Service"]["authorizeBearer"]
      >[0]["expectedEnvironmentId"];
      readonly httpBaseUrl: string;
      readonly wsBaseUrl: string;
      readonly bearerToken: string;
      readonly connectionMethod: ClientConnectionMethod;
    }) {
      const descriptor = yield* verifyDirectEndpoint(input);
      const socket =
        options.directWebSocketHeaders === true
          ? yield* resolveDirectBearerWebSocketConnection({
              wsBaseUrl: input.wsBaseUrl,
              bearerToken: input.bearerToken,
            })
          : {
              socketUrl: yield* resolveRemoteWebSocketConnectionUrl({
                wsBaseUrl: input.wsBaseUrl,
                httpBaseUrl: input.httpBaseUrl,
                bearerToken: input.bearerToken,
              }).pipe(
                Effect.mapError(mapRemoteEnvironmentError),
                Effect.provideService(HttpClient.HttpClient, httpClient),
              ),
            };
      return {
        environmentId: descriptor.environmentId,
        label: descriptor.label,
        httpBaseUrl: input.httpBaseUrl,
        ...socket,
        descriptor,
        httpAuthorization: {
          _tag: "Bearer" as const,
          token: input.bearerToken,
        },
      };
    },
  );

  const proofError = (detail: string) => () =>
    new ConnectionBlockedError({ reason: "configuration", ...translatableDetail(detail) });

  const createSocketProof = (proof: Parameters<typeof signer.createProof>[0]) =>
    signer
      .createProof(proof)
      .pipe(
        Effect.mapError(proofError(msg("Could not create the websocket authorization proof."))),
      );

  const createDpopSocket = Effect.fn("clientRuntime.connection.remote.createDpopSocket")(
    function* (
      token: TokenStore.RemoteDpopAccessToken,
      timeoutMs?: number,
      directEndpoint?: { readonly httpBaseUrl: string; readonly wsBaseUrl: string },
    ) {
      const endpoint = directEndpoint ?? token.endpoint;
      // bottega: Skip POST /api/auth/websocket-ticket/rpc when DPoP upgrade headers are enabled.
      if (options.directDpopWebSocketHeaders === true) {
        return yield* resolveBottegaDirectDpopWebSocketConnection({
          wsBaseUrl: endpoint.wsBaseUrl,
          accessToken: token.accessToken,
          createProof: createSocketProof,
        });
      }
      const socketUrl = yield* resolveRemoteDpopWebSocketConnectionUrl({
        wsBaseUrl: endpoint.wsBaseUrl,
        httpBaseUrl: endpoint.httpBaseUrl,
        accessToken: token.accessToken,
        createProof: createSocketProof,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      });
      return { socketUrl };
    },
    Effect.provideService(HttpClient.HttpClient, httpClient),
  );

  const sessionChanged = () =>
    new ConnectionBlockedError({
      reason: "authentication",
      ...translatableDetail(
        msg("Your cloud sign-in changed. Sign in again to authorize the environment."),
      ),
    });

  // A missing identity before the attempt captures one means the cloud session
  // has not loaded, not a sign-out, so both errors stay transient and retry.
  // Only a captured identity that goes away or changes is evidence of one.
  const sessionPending = () =>
    new ConnectionTransientError({
      reason: "session-pending",
      ...translatableDetail(msg("Waiting for the Bottega Connect sign-in to load.")),
    });

  const signInMissing = () =>
    new ConnectionTransientError({
      reason: "session-pending",
      hop: "device",
      failureCause: "sign_in_missing",
      ...translatableDetail(msg("The Bottega Connect sign-in did not load.")),
    });

  const assertSession = Effect.fnUntraced(function* (
    identity: ClientCapabilities.CloudSessionIdentity,
  ) {
    const current = yield* cloudSession.identity;
    if (Option.isNone(current) || current.value !== identity) {
      return yield* sessionChanged();
    }
  });

  const obtainBootstrap = Effect.fn("relay.connection.bootstrap.obtain")(function* (
    environmentId: EnvironmentId,
    identity: ClientCapabilities.CloudSessionIdentity,
  ) {
    yield* assertSession(identity);
    const clerkToken = yield* cloudSession.clerkToken.pipe(
      // The sign-in service failed here, before any request reached the host.
      Effect.mapError((error) =>
        error._tag === "ConnectionTransientError"
          ? new ConnectionTransientError({ ...error, hop: "relay" })
          : error,
      ),
      Effect.withSpan("relay.connection.cloudSessionToken.resolve"),
    );
    const deviceId = yield* deviceIdentity.deviceId.pipe(
      Effect.withSpan("relay.connection.deviceIdentity.resolve"),
    );
    yield* assertSession(identity);
    const connected = yield* relay
      .connectEnvironment({
        clerkToken,
        scopes: [RelayEnvironmentConnectScope],
        environmentId,
        ...(Option.isSome(deviceId) ? { deviceId: deviceId.value } : {}),
      })
      .pipe(Effect.mapError(mapManagedRelayError));
    if (connected.environmentId !== environmentId) {
      return yield* environmentMismatchError({
        expected: environmentId,
        actual: connected.environmentId,
      });
    }
    yield* assertSession(identity);
    return connected;
  });

  // bottega: A bootstrap always belongs to exactly one verified data route.
  const exchangeDpopToken = Effect.fn("clientRuntime.connection.remote.exchangeDpopToken")(
    function* (grant: ConnectGrant, directHttpBaseUrl?: string) {
      const { environmentId, identity, thumbprint } = grant;
      const bootstrap = yield* obtainBootstrap(environmentId, identity);
      const httpBaseUrl = directHttpBaseUrl ?? bootstrap.endpoint.httpBaseUrl;
      const connectionMethod = directHttpBaseUrl === undefined ? "relay" : "direct";
      // A LAN address can change hosts during the cloud call. Check it again before signing.
      const precheckedDescriptor =
        directHttpBaseUrl !== undefined
          ? yield* fetchDescriptor(httpBaseUrl, "direct").pipe(
              Effect.provideService(FetchHttpClient.RequestInit, { cache: "no-store" }),
              Effect.provideService(HttpClient.HttpClient, httpClient),
              Effect.withSpan("environment.authorization.descriptor"),
            )
          : undefined;
      if (
        precheckedDescriptor !== undefined &&
        precheckedDescriptor.environmentId !== environmentId
      ) {
        return yield* environmentMismatchError({
          expected: environmentId,
          actual: precheckedDescriptor.environmentId,
        });
      }
      // bottega: Fetch descriptor in parallel with /oauth/token exchange to save a full RTT on Relay bootstrap.
      const readingDescriptor =
        precheckedDescriptor !== undefined
          ? undefined
          : yield* fetchDescriptor(httpBaseUrl, "relay").pipe(
              Effect.provideService(HttpClient.HttpClient, httpClient),
              Effect.withSpan("environment.authorization.descriptor"),
              Effect.forkChild,
            );
      if (readingDescriptor !== undefined) yield* Effect.yieldNow;
      const bootstrapProof = yield* signer
        .createProof({
          method: "POST",
          url: environmentEndpointUrl(httpBaseUrl, "/oauth/token"),
        })
        .pipe(
          Effect.mapError(
            () =>
              new ConnectionBlockedError({
                reason: "configuration",
                ...translatableDetail(msg("Could not create the environment authorization proof.")),
              }),
          ),
          Effect.onError(() =>
            readingDescriptor !== undefined ? Fiber.interrupt(readingDescriptor) : Effect.void,
          ),
        );
      yield* assertSession(identity);
      // bottega: Read signInId immediately before /oauth/token so updates during Clerk wait or proof signing are included.
      const signInId = yield* currentSignInId;
      if (grant.signInId === undefined) grant.signInId = signInId;
      yield* connectTokens.check(grant);
      const clientMetadata = { ...presentation.metadata, ...(signInId ? { signInId } : {}) };
      const started = yield* Clock.currentTimeMillis;
      // bottega: The sign-in id goes only on this Connect exchange, never to paired servers.
      const accessResult = yield* exchangeRemoteDpopAccessToken({
        httpBaseUrl,
        credential: bootstrap.credential,
        dpopProof: bootstrapProof,
        clientMetadata,
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, httpClient),
        // bottega: The verified route must handle the credential itself.
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.withSpan("environment.authorization.accessToken.exchange"),
        Effect.result,
      );
      if (Result.isFailure(accessResult)) {
        const error = accessResult.failure;
        if (error._tag === "EnvironmentConnectApprovalPendingError") {
          const hostLabel =
            precheckedDescriptor !== undefined
              ? precheckedDescriptor.label
              : Option.match(yield* Fiber.join(readingDescriptor!).pipe(Effect.option), {
                  onNone: () => environmentId,
                  onSome: (d) => d.label,
                });
          return yield* approvalPendingError(
            hostLabel,
            thumbprint,
            error.traceId,
            connectionMethod,
          );
        }
        if (readingDescriptor !== undefined) yield* Fiber.interrupt(readingDescriptor);
        return yield* mapRemoteDpopEnvironmentError(error, connectionMethod);
      }
      const access = accessResult.success;
      const descriptor = precheckedDescriptor ?? (yield* Fiber.join(readingDescriptor!));
      if (descriptor.environmentId !== environmentId) {
        return yield* environmentMismatchError({
          expected: environmentId,
          actual: descriptor.environmentId,
        });
      }
      // bottega: A LAN descriptor cannot vouch for the HTTPS endpoint returned by the relay.
      const origin =
        directHttpBaseUrl === undefined ? connectTunnelOrigin(bootstrap.endpoint) : undefined;
      const lifetime = yield* connectTokenLifetime(access, started);
      const token = new TokenStore.RemoteDpopAccessToken({
        environmentId: descriptor.environmentId,
        accountId: identity.accountId,
        label: descriptor.label,
        endpoint: bootstrap.endpoint,
        accessToken: access.access_token,
        // bottega: Persist the host deadline even when an exchange used the LAN.
        ...lifetime,
        ...(signInId ? { signInId } : {}),
        dpopThumbprint: thumbprint,
        // bottega: Only an HTTPS exchange can establish a verified renewal origin.
        ...(origin ? { verifiedConnectOrigin: origin, descriptor } : {}),
      });
      return { token, descriptor } satisfies IssuedDpopToken;
    },
  );

  // bottega: Share just the cached HTTPS renewal. Bootstrap exchanges remain per-route.
  const currentSignInId =
    cloudSession.signInId?.pipe(Effect.map(Option.getOrUndefined)) ?? Effect.undefined;
  const connectTokens = makeConnectTokenCache({
    store: tokenStore,
    lock: tokenLock,
    scope: serviceScope,
    identity: Effect.gen(function* () {
      const session = yield* cloudSession.identity;
      if (Option.isSome(session)) return session.value;
      const elapsed = (yield* Clock.monotonicTimeNanos) - startedAt;
      return yield* elapsed < CLOUD_SESSION_LOAD_GRACE_NANOS ? sessionPending() : signInMissing();
    }),
    signInId: currentSignInId,
    thumbprint: signer.thumbprint.pipe(
      Effect.mapError(
        () =>
          new ConnectionBlockedError({
            reason: "configuration",
            ...translatableDetail(msg("Could not load the environment authorization key.")),
          }),
      ),
      Effect.withSpan("environment.authorization.dpopKey.resolve"),
    ),
    assertSession,
    sessionChanged,
    directRenewal: options.connectDirectRenewal === true,
    lanRenewal: options.connectLanRenewal === true,
    bootstrap: exchangeDpopToken,
    renew: (grant, cached) =>
      renewThroughConnectTunnel({
        cached,
        fetchDescriptor: (httpBaseUrl) =>
          fetchDescriptor(httpBaseUrl, "relay").pipe(
            Effect.provideService(HttpClient.HttpClient, httpClient),
          ),
        accountId: grant.identity.accountId,
        thumbprint: grant.thumbprint,
        clientMetadata: {
          ...presentation.metadata,
          ...(grant.signInId ? { signInId: grant.signInId } : {}),
        },
        createProof: (proof) =>
          signer.createProof(proof).pipe(
            Effect.mapError(
              proofError(msg("Could not create the environment authorization proof.")),
            ),
            Effect.tap(() => connectTokens.check(grant)),
          ),
        httpClient,
      }),
    timeout: () =>
      new ConnectionTransientError({
        reason: "timeout",
        ...translatableDetail(msg("Timed out renewing the environment credential.")),
      }),
  });
  const getDpopToken = connectTokens.get;
  const refuseConnectAccess = (
    authorization: PreparedHttpAuthorization,
    error: ConnectionAttemptError,
  ) => {
    const grant = connectTokens.bindings.get(authorization);
    return grant ? connectTokens.refuse(grant, error) : Effect.void;
  };

  // Requests for the same credential share a renewal without waiting on other hosts.
  const directDpopToken = Effect.fn("clientRuntime.connection.remote.directDpopToken")(function* (
    connection: DirectDpopConnection,
    rejectedAccessToken?: string,
  ) {
    return yield* directTokenLocks.withLock(
      connection.connectionId,
      Effect.gen(function* () {
        const stored = yield* credentials.get(connection.connectionId);
        if (Option.isNone(stored) || stored.value._tag !== "DpopConnectionCredential") {
          return yield* credentialMissingError(connection.connectionId);
        }
        const current = stored.value;
        const now = yield* Clock.currentTimeMillis;
        if (
          current.accessToken !== rejectedAccessToken &&
          current.expiresAtEpochMs - DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS > now
        ) {
          return current;
        }
        const proof = yield* signer
          .createProof({
            method: "POST",
            url: environmentEndpointUrl(connection.httpBaseUrl, "/oauth/token"),
          })
          .pipe(
            Effect.mapError(
              proofError(msg("Could not create the environment authorization proof.")),
            ),
          );
        const access = yield* exchangeRemoteDpopAccessToken({
          httpBaseUrl: connection.httpBaseUrl,
          credential: current.accessToken,
          credentialType: AuthAccessTokenType,
          dpopProof: proof,
        }).pipe(
          Effect.mapError((error) => mapRemoteDpopEnvironmentError(error, "direct")),
          Effect.provideService(HttpClient.HttpClient, httpClient),
          Effect.withSpan("environment.authorization.directRenewal"),
        );
        const renewed = new DpopConnectionCredential({
          accessToken: access.access_token,
          expiresAtEpochMs: (yield* Clock.currentTimeMillis) + access.expires_in * 1_000,
        });
        yield* credentials.put(connection.connectionId, renewed);
        return renewed;
      }),
    );
  });

  const dpopSocketHeaders =
    options.directDpopWebSocketHeaders !== true &&
    (options.directWebSocketHeaders === true || options.directWebSocketHeaders === "dpop");

  // The token may only leave while the check of its address is fresh. A ticket request leaves at
  // once, so a socket with headers does too, or not at all.
  const dpopHeaderSocket = Effect.fnUntraced(function* (wsBaseUrl: string, accessToken: string) {
    if (!dpopSocketHeaders) return Option.none();
    const building = yield* directWebSocketUrl({ wsBaseUrl }).pipe(
      Effect.forkChild({ startImmediately: true }),
    );
    const url = building.pollUnsafe();
    return url === undefined || Exit.isFailure(url)
      ? Option.none()
      : Option.some(
          resolveDirectDpopWebSocketConnection({
            url: url.value,
            accessToken,
            createProof: createSocketProof,
          }),
        );
  });

  const directHttpAuthorization = (
    connection: DirectDpopConnection,
    credential: DpopConnectionCredential,
  ) =>
    ({
      _tag: "Dpop",
      accessToken: credential.accessToken,
      expiresAtEpochMs: credential.expiresAtEpochMs,
      directConnection: connection,
    }) as const;

  const authorizeDirectDpop = Effect.fn("clientRuntime.connection.remote.authorizeDirectDpop")(
    function* (
      input: Parameters<RemoteEnvironmentAuthorization["Service"]["authorizeDirectDpop"]>[0],
    ) {
      const descriptor = yield* verifyDirectEndpoint({
        expectedEnvironmentId: input.expectedEnvironmentId,
        httpBaseUrl: input.httpBaseUrl,
        connectionMethod: "direct",
      });
      const connection = { connectionId: input.connectionId, httpBaseUrl: input.httpBaseUrl };
      const minted = yield* directDpopToken(connection);
      const authorized = (
        credential: DpopConnectionCredential,
        socket: Pick<AuthorizedRemoteEnvironment, "socketUrl" | "socketHeaders">,
      ) => ({
        environmentId: descriptor.environmentId,
        label: descriptor.label,
        httpBaseUrl: input.httpBaseUrl,
        ...socket,
        descriptor,
        httpAuthorization: directHttpAuthorization(connection, credential),
      });
      const openSocket = (credential: DpopConnectionCredential) =>
        // bottega: Send DPoP upgrade headers directly when enabled for DPoP routes.
        (options.directDpopWebSocketHeaders === true
          ? resolveBottegaDirectDpopWebSocketConnection({
              wsBaseUrl: input.wsBaseUrl,
              accessToken: credential.accessToken,
              createProof: createSocketProof,
            })
          : resolveRemoteDpopWebSocketConnectionUrl({
              wsBaseUrl: input.wsBaseUrl,
              httpBaseUrl: input.httpBaseUrl,
              accessToken: credential.accessToken,
              createProof: createSocketProof,
            }).pipe(
              Effect.map((socketUrl) => ({ socketUrl })),
              Effect.provideService(HttpClient.HttpClient, httpClient),
            )
        ).pipe(Effect.result);
      const withTicket = Effect.gen(function* () {
        let credential = minted;
        let socket = yield* openSocket(credential);
        // A token the host refuses before its expiry, such as after a clock jump, renews once.
        if (
          Result.isFailure(socket) &&
          socket.failure._tag === "EnvironmentAuthInvalidError" &&
          socket.failure.reason === "invalid_credential" &&
          socket.failure.credentialFailureReason !== "session_revoked" &&
          socket.failure.dpopFailureReason === undefined
        ) {
          credential = yield* directDpopToken(connection, credential.accessToken);
          socket = yield* openSocket(credential);
        }
        if (Result.isFailure(socket)) {
          const failure = socket.failure;
          return yield* failure._tag === "ConnectionBlockedError"
            ? failure
            : mapRemoteDpopEnvironmentError(failure, "direct");
        }
        return authorized(credential, socket.success);
      });
      const headerSocket = yield* dpopHeaderSocket(input.wsBaseUrl, minted.accessToken);
      if (Option.isNone(headerSocket)) return yield* withTicket;
      return {
        withHeaders: Effect.map(headerSocket.value, (socket) => authorized(minted, socket)),
        withTicket,
      };
    },
  );

  // bottega: Keep connection ownership local to this service, out of the wire format.
  const httpAuthorization = (
    grant: ConnectGrant,
    token: TokenStore.RemoteDpopAccessToken,
    httpBaseUrl = token.endpoint.httpBaseUrl,
  ): AuthorizedRemoteHttpEnvironment => {
    const authorization = {
      _tag: "Dpop" as const,
      accessToken: token.accessToken,
      expiresAtEpochMs: token.expiresAtEpochMs,
    };
    connectTokens.bindings.set(authorization, grant);
    return {
      environmentId: token.environmentId,
      label: token.label,
      httpBaseUrl,
      httpAuthorization: authorization,
    };
  };

  const authorizeDpop = Effect.fn("clientRuntime.connection.remote.authorizeDpop")(function* (
    input: Parameters<RemoteEnvironmentAuthorization["Service"]["authorizeDpop"]>[0] & {
      readonly rejectedAccessToken?: string;
      // bottega: Ticket fallback is still part of the original sign-in.
      readonly expectedGrant?: ConnectGrant;
    },
  ) {
    const endpoint = input.directEndpoint;
    const connectionMethod = endpoint === undefined ? "relay" : "direct";
    const directDescriptor =
      endpoint === undefined
        ? undefined
        : yield* verifyDirectEndpoint({
            expectedEnvironmentId: input.expectedEnvironmentId,
            httpBaseUrl: endpoint.httpBaseUrl,
            connectionMethod: "direct",
          });
    // bottega: The live descriptor belongs to the data route even when renewal ran elsewhere.
    const authorized = (
      grant: ConnectGrant,
      token: TokenStore.RemoteDpopAccessToken,
      socket: {
        readonly socketUrl: string;
        readonly socketHeaders?: Readonly<Record<string, string>>;
      },
      descriptor: ExecutionEnvironmentDescriptor,
    ) => ({ ...httpAuthorization(grant, token, endpoint?.httpBaseUrl), ...socket, descriptor });
    // A cached token comes without a descriptor. That read needs no ticket, so
    // it runs beside the ticket request, and a failed ticket abandons it.
    type OpenSocketResult = Result.Result<
      ReturnType<typeof authorized>,
      RemoteEnvironmentAuthError | ConnectionAttemptError
    >;
    // bottega: The tunnel leads to another computer, or its descriptor could not be read.
    let staleRelayDescriptor = false;
    const openSocket = Effect.fnUntraced(function* (
      issued: IssuedDpopToken & { readonly grant: ConnectGrant },
      timeoutMs?: number,
    ): Effect.fn.Return<OpenSocketResult, ConnectionAttemptError> {
      staleRelayDescriptor = false;
      const socket = createDpopSocket(issued.token, timeoutMs, endpoint).pipe(Effect.result);
      // bottega: Reuse the persisted HTTPS tunnel descriptor only under direct DPoP WS headers (0 pre-upgrade RTTs); ticket upgrades fetch the live descriptor in parallel at zero extra RTT cost.
      const cachedRelayDescriptor =
        options.directDpopWebSocketHeaders === true && endpoint === undefined
          ? canReuseCachedRelayDescriptor(issued.token)
          : undefined;
      // bottega: Never use a cached tunnel descriptor in place of the checked LAN host.
      const known = directDescriptor ?? issued.descriptor ?? cachedRelayDescriptor;
      if (known !== undefined) {
        return Result.map(yield* socket, (resolved) =>
          authorized(issued.grant, issued.token, resolved, known),
        );
      }
      const reading = yield* fetchDescriptor(issued.token.endpoint.httpBaseUrl, "relay").pipe(
        Effect.provideService(HttpClient.HttpClient, httpClient),
        Effect.forkChild,
      );
      const opened = yield* socket;
      if (Result.isFailure(opened)) {
        yield* Fiber.interrupt(reading);
        return Result.fail(opened.failure);
      }
      // bottega: A tunnel whose descriptor fails is given up on like one that refuses the ticket.
      const read = yield* Fiber.join(reading).pipe(Effect.result);
      if (Result.isFailure(read)) {
        staleRelayDescriptor = true;
        return Result.fail(read.failure);
      }
      const descriptor = read.success;
      if (descriptor.environmentId !== input.expectedEnvironmentId) {
        staleRelayDescriptor = true;
        return Result.fail(
          environmentMismatchError({
            expected: input.expectedEnvironmentId,
            actual: descriptor.environmentId,
          }),
        );
      }
      // bottega: Backfill verified HTTPS descriptor only while account and stored token still match.
      if (endpoint === undefined) {
        yield* tokenLock
          .withPermits(1)(
            backfillVerifiedHttpsDescriptor({
              token: issued.token,
              descriptor,
              expectedAccountId: issued.grant.identity.accountId,
              currentAccountId: connectTokens
                .check(issued.grant)
                .pipe(Effect.as(issued.grant.identity.accountId), Effect.option),
              tokenStore,
            }),
          )
          .pipe(Effect.ignore);
      }
      return Result.succeed(authorized(issued.grant, issued.token, opened.success, descriptor));
    });
    const request = {
      expectedEnvironmentId: input.expectedEnvironmentId,
      // bottega: Never retry a rejected socket under a replacement account.
      ...(input.expectedGrant ? { expectedGrant: input.expectedGrant } : {}),
      ...(endpoint === undefined ? {} : { directHttpBaseUrl: endpoint.httpBaseUrl }),
    };
    // bottega: Only the connection manager can recover an expired capped authorization.
    const minted = yield* getDpopToken(
      {
        ...request,
        ...(input.rejectedAccessToken ? { rejectedAccessToken: input.rejectedAccessToken } : {}),
      },
      "dial",
    );
    const withTicket = Effect.gen(function* () {
      let selected = minted;
      if (selected.fromCache) {
        const cachedSocket = yield* openSocket(
          selected,
          // bottega: Give cached Relay ws-ticket requests 5s while keeping direct LAN probes at 3s.
          endpoint === undefined
            ? CACHED_RELAY_SOCKET_TIMEOUT_MS
            : CACHED_ENDPOINT_SOCKET_TIMEOUT_MS,
        );
        if (Result.isSuccess(cachedSocket)) {
          yield* connectTokens.check(selected.grant);
          return cachedSocket.success;
        }
        // bottega: An explicit refusal applies to all routes using this grant.
        if (isConnectRefusal(cachedSocket.failure)) {
          const error = mapDpopSocketError(cachedSocket.failure, connectionMethod);
          yield* connectTokens.refuse(selected.grant, error);
          return yield* error;
        }
        if (cachedSocket.failure._tag === "ConnectionBlockedError" && !staleRelayDescriptor) {
          return yield* mapDpopSocketError(cachedSocket.failure, connectionMethod);
        }
        // An unreachable direct address says nothing about the token, so keep
        // it for the Bottega Connect route rather than forcing a relay round trip.
        // bottega: A tunnel outage cannot invalidate a capped credential usable on LAN.
        if (
          (endpoint !== undefined || selected.token.connectRenewalCapped) &&
          cachedSocket.failure._tag !== "EnvironmentAuthInvalidError"
        ) {
          return yield* mapDpopSocketError(cachedSocket.failure, connectionMethod);
        }
        // bottega: Keep a valid cached Relay token across transient ws-ticket timeouts instead of forcing Clerk + Relay re-bootstrap.
        if (
          endpoint === undefined &&
          shouldPreserveCachedRelayTokenOnSocketFailure(cachedSocket.failure, staleRelayDescriptor)
        ) {
          return yield* mapDpopSocketError(cachedSocket.failure, connectionMethod);
        }
        yield* connectTokens.check(selected.grant);
        // bottega: A token that never reached the host stays usable on direct addresses.
        const undelivered = staleRelayDescriptor || isUndelivered(cachedSocket.failure);
        if (undelivered) {
          yield* connectTokens.markTunnelFailed(
            selected.grant,
            selected.token.endpoint.httpBaseUrl,
          );
        }
        selected = yield* getDpopToken(
          {
            ...request,
            expectedGrant: selected.grant,
            ...(undelivered ? {} : { rejectedAccessToken: selected.token.accessToken }),
          },
          "dial",
        );
      }
      const socket = yield* openSocket(selected);
      if (Result.isFailure(socket)) {
        // bottega: Never bootstrap around a host refusal or a pending revocation check.
        if (isConnectRefusal(socket.failure)) {
          const error = mapDpopSocketError(socket.failure, connectionMethod);
          yield* connectTokens.refuse(selected.grant, error);
          return yield* error;
        }
        // bottega: An error page of the tunnel gives up on the tunnel, not on the token.
        if (
          endpoint === undefined &&
          !selected.token.connectRenewalCapped &&
          (staleRelayDescriptor ||
            (socket.failure._tag === "RemoteEnvironmentAuthUndeclaredStatusError" &&
              isUndelivered(socket.failure)))
        ) {
          yield* connectTokens.markTunnelFailed(
            selected.grant,
            selected.token.endpoint.httpBaseUrl,
          );
        }
        // bottega: Keep freshly minted Relay tokens across transient ws-ticket timeouts/network blips.
        else if (
          socket.failure._tag === "ConnectionBlockedError" ||
          (endpoint === undefined &&
            !selected.token.connectRenewalCapped &&
            shouldEvictMintedRelayTokenOnSocketFailure(socket.failure))
        ) {
          yield* tokenLock.withPermits(1)(
            connectTokens.discard(selected.grant, selected.token.accessToken),
          );
        }
        return yield* mapDpopSocketError(socket.failure, connectionMethod);
      }
      yield* connectTokens.check(selected.grant);
      return socket.success;
    });
    // Only on a direct address. On a tunnel, the ticket request is what finds a retired
    // tunnel or a refused token before a socket opens, without waiting on the descriptor.
    if (endpoint === undefined || directDescriptor === undefined) return yield* withTicket;
    const headerSocket = yield* dpopHeaderSocket(endpoint.wsBaseUrl, minted.token.accessToken);
    if (Option.isNone(headerSocket)) return yield* withTicket;
    const withHeaders = Effect.gen(function* () {
      const socket = yield* headerSocket.value;
      yield* connectTokens.check(minted.grant);
      return {
        ...httpAuthorization(minted.grant, minted.token, endpoint.httpBaseUrl),
        ...socket,
        descriptor: minted.descriptor ?? directDescriptor,
      };
    });
    return { withHeaders, withTicket };
  });

  return RemoteEnvironmentAuthorization.of({
    authorizeBearer,
    // Untraced: it runs on every route and host check.
    rememberCheckedDescriptor: Effect.fnUntraced(function* (httpBaseUrl, descriptor, keepsItsHost) {
      if (Option.isNone(descriptor) || !keepsItsHost) {
        checkedDescriptors.delete(httpBaseUrl);
        return;
      }
      checkedDescriptors.set(httpBaseUrl, {
        descriptor: descriptor.value,
        at: yield* Clock.monotonicTimeNanos,
      });
    }),
    authorizeDpop: Effect.fn("environment.authorization")(function (input) {
      return authorizeDpop(input);
    }),
    authorizeDirectDpop,
    authorizeDirectDpopHttp: Effect.fn("environment.authorization.directHttp")(
      function* (connection, rejectedAccessToken) {
        const credential = yield* directDpopToken(connection, rejectedAccessToken);
        return directHttpAuthorization(connection, credential);
      },
    ),
    // bottega: HTTP shares the live connection's grant and its refusal fence.
    refuseConnectAccess,
    authorizeDpopHttp: Effect.fnUntraced(function* (input) {
      return yield* getDpopToken(input).pipe(
        Effect.map(({ token, grant }) => httpAuthorization(grant, token, input.directHttpBaseUrl)),
        Effect.withSpan("environment.authorization.http"),
      );
    }),
    // bottega: Delegate direct DPoP WebSocket recovery (wsTicket fallback, 401/503 Relay refresh, compatibility) to connectFastPath.
    recoverDirectDpopWebSocketFailure: Effect.fn(
      "environment.authorization.recoverDirectDpopWebSocketFailure",
    )(function* (prepared: PreparedConnection, transportError: ConnectionAttemptError) {
      const grant =
        prepared.httpAuthorization && connectTokens.bindings.get(prepared.httpAuthorization);
      if (grant) yield* connectTokens.check(grant);
      return yield* recoverDirectDpopWebSocketFailure({
        prepared,
        // bottega: WebSocket header fallback follows the ticket path's cap policy.
        capped: grant?.activeToken?.connectRenewalCapped === true,
        transportError,
        probeTimeoutMs: CACHED_ENDPOINT_SOCKET_TIMEOUT_MS,
        httpClient,
        createProof: (proof) =>
          signer
            .createProof(proof)
            .pipe(
              Effect.mapError(
                proofError(msg("Could not create the websocket authorization proof.")),
              ),
            ),
        fetchDescriptor: (httpBaseUrl, connectionMethod, timeoutMs) =>
          fetchDescriptor(httpBaseUrl, connectionMethod, timeoutMs).pipe(
            Effect.provideService(HttpClient.HttpClient, httpClient),
          ),
        renewDirectDpopToken: directDpopToken,
        directHttpAuthorization,
        // bottega: Rejection is applied under the same lock as renewal and bootstrap.
        reauthorizeDpop: Effect.fnUntraced(function* ({
          expectedEnvironmentId,
          rejectedAccessToken,
          undelivered,
          directEndpoint,
        }) {
          // bottega: Without a grant the token cannot carry the note, so it is replaced as if refused.
          const delivered = !undelivered || !grant;
          if (!delivered) {
            yield* connectTokens.markTunnelFailed(grant, prepared.httpBaseUrl);
          }
          const result = yield* authorizeDpop({
            expectedEnvironmentId,
            ...(delivered ? { rejectedAccessToken } : {}),
            ...(grant ? { expectedGrant: grant } : {}),
            ...(directEndpoint !== undefined ? { directEndpoint } : {}),
          });
          return "withTicket" in result ? yield* result.withTicket : result;
        }),
      }).pipe(
        Effect.tap(() => (grant ? connectTokens.check(grant) : Effect.void)),
        Effect.tapError((error) => (grant ? connectTokens.refuse(grant, error) : Effect.void)),
      );
    }),
    // bottega: A capped credential waits for a new host check instead of retrying every five seconds.
    renewDpopBeforeExpiry: Effect.fnUntraced(function* (input) {
      const direct = input.directConnection;
      const grant = input.authorization && connectTokens.bindings.get(input.authorization);
      return yield* renewSocketToken(input, grant, (checkedAt) =>
        direct
          ? directDpopToken(direct)
          : getDpopToken(input, "socket", checkedAt).pipe(Effect.map(({ token }) => token)),
      );
    }),
  });
});

export const layerWithOptions = (options: RemoteEnvironmentAuthorizationOptions = {}) =>
  Layer.effect(RemoteEnvironmentAuthorization, makeWithOptions(options));
