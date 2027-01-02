/**
 * [INPUT]: Connect login, device key, persisted DPoP token and route-specific bootstrap exchange.
 * [OUTPUT]: Shared HTTPS renewals, independent bootstrap exchanges and invalidation of stale work.
 * [POS]: One cache owner per remote authorization service, shared by RPC and HTTP.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import type * as Semaphore from "effect/Semaphore";

import {
  RemoteDpopAccessToken,
  type RemoteDpopAccessTokenStore,
  sameTokenRevision as sameRevision,
} from "../authorization/tokenStore.ts";
import {
  DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS,
  type ConnectionAttemptError,
  type ConnectionBlockedError,
  type ConnectionTransientError,
  type PreparedHttpAuthorization,
} from "../connection/model.ts";
import type { CloudSessionIdentity } from "../platform/capabilities.ts";
import {
  canAttemptDirectConnectRenewal,
  connectAuthorizationUnavailable,
  connectTunnelOrigin,
  type IssuedDpopToken,
  type ConnectRenewalResult,
} from "./connectFastPath.ts";

interface Flight {
  readonly fiber: Fiber.Fiber<ConnectRenewalResult, ConnectionAttemptError>;
  waiters: number;
}

interface Revision {
  token: RemoteDpopAccessToken | undefined;
  readonly pending: Map<string, Flight>;
}

const DPOP_AUTHORIZATION_TIMEOUT_MS = 30_000;

export interface ConnectGrant {
  readonly environmentId: EnvironmentId;
  readonly identity: CloudSessionIdentity;
  readonly thumbprint: string;
  signInId: string | undefined;
  revision: Revision;
  activeToken?: RemoteDpopAccessToken;
  readonly stopped: Deferred.Deferred<never, ConnectionBlockedError>;
  refused?: ConnectionBlockedError;
  changed: Deferred.Deferred<void>;
  attemptedCheck?: number;
}

interface TokenRequest {
  readonly expectedEnvironmentId: EnvironmentId;
  readonly expectedGrant?: ConnectGrant;
  readonly directHttpBaseUrl?: string;
  readonly rejectedAccessToken?: string;
  readonly authorization?: PreparedHttpAuthorization;
}

// A driver walk includes sequential, parallel and cooled-down routes. The live socket and
// independent HTTP callers only share in-flight work, never a previous walk's timeout.
export const ConnectRenewalRound = Context.Reference<Map<ConnectGrant, Set<string>> | undefined>(
  "@t3tools/client-runtime/bottega/ConnectRenewalRound",
  { defaultValue: () => undefined },
);

const signalChange = (grant: ConnectGrant) => {
  const previous = grant.changed;
  grant.changed = Deferred.makeUnsafe();
  Deferred.doneUnsafe(previous, Effect.void);
};

function belongsTo(
  grant: ConnectGrant,
  token: RemoteDpopAccessToken | undefined,
): token is RemoteDpopAccessToken {
  return (
    token !== undefined &&
    token.environmentId === grant.environmentId &&
    token.accountId === grant.identity.accountId &&
    token.dpopThumbprint === grant.thumbprint &&
    token.signInId === grant.signInId
  );
}

const isGrantRefusal = (error: ConnectionAttemptError): error is ConnectionBlockedError =>
  error._tag === "ConnectionBlockedError" &&
  (error.failureCause === "device_signed_out" ||
    error.failureCause === "device_disconnected" ||
    error.failureCause === "session_revoked");

// The host ended the session and kept its trust in the device, as when remote control pauses.
const isEndedSession = ({ refused }: ConnectGrant) => refused?.failureCause === "session_revoked";

// The host can take this device again, so a new walk asks the relay. A sign-out stays final.
const canAskAgain = (grant: ConnectGrant) =>
  grant.refused?.failureCause === "device_disconnected" || isEndedSession(grant);

/**
 * One walk over the routes of a computer. When the host ended the session this walk used, a
 * second walk asks the relay for a new one, so a paused computer comes back in one attempt.
 */
export const withConnectRenewalRound = <A, R>(walk: Effect.Effect<A, ConnectionAttemptError, R>) =>
  Effect.suspend(() => {
    let round = new Map<ConnectGrant, Set<string>>();
    return Effect.suspend(() => {
      round = new Map();
      return Effect.provideService(walk, ConnectRenewalRound, round);
    }).pipe(Effect.retry({ times: 1, while: () => [...round.keys()].some(isEndedSession) }));
  });

export function makeConnectTokenCache(input: {
  readonly store: RemoteDpopAccessTokenStore["Service"];
  readonly lock: Semaphore.Semaphore;
  readonly scope: Scope.Scope;
  readonly identity: Effect.Effect<CloudSessionIdentity, ConnectionAttemptError>;
  readonly signInId: Effect.Effect<string | undefined>;
  readonly thumbprint: Effect.Effect<string, ConnectionAttemptError>;
  readonly assertSession: (
    identity: CloudSessionIdentity,
  ) => Effect.Effect<void, ConnectionAttemptError>;
  readonly sessionChanged: () => ConnectionBlockedError;
  readonly directRenewal: boolean;
  readonly lanRenewal: boolean;
  readonly renew: (
    grant: ConnectGrant,
    token: RemoteDpopAccessToken,
  ) => Effect.Effect<ConnectRenewalResult, ConnectionAttemptError>;
  readonly bootstrap: (
    grant: ConnectGrant,
    directHttpBaseUrl?: string,
  ) => Effect.Effect<IssuedDpopToken, ConnectionAttemptError>;
  readonly timeout: () => ConnectionAttemptError;
}) {
  const grants = new Map<EnvironmentId, ConnectGrant>();
  const bindings = new WeakMap<PreparedHttpAuthorization, ConnectGrant>();

  const stop = (grant: ConnectGrant, error: ConnectionBlockedError) => {
    grant.refused ??= error;
    Deferred.doneUnsafe(grant.stopped, Effect.fail(grant.refused));
    signalChange(grant);
  };

  const check = Effect.fnUntraced(function* (grant: ConnectGrant) {
    yield* input.assertSession(grant.identity);
    const signInId = yield* input.signInId;
    const thumbprint = yield* input.thumbprint;
    if (grant.refused) return yield* grant.refused;
    if (
      grants.get(grant.environmentId) !== grant ||
      grant.signInId !== signInId ||
      grant.thumbprint !== thumbprint
    ) {
      return yield* input.sessionChanged();
    }
  });

  // Only the credential store survives a restart. A replacement from outside this service
  // (for example catalog removal) must also invalidate the captured revision.
  const read = Effect.fnUntraced(function* (grant: ConnectGrant) {
    const token = Option.getOrUndefined(yield* input.store.get(grant.environmentId));
    if (!sameRevision(grant.revision.token, token)) {
      grant.revision = { token, pending: new Map() };
    }
    return grant.revision;
  });

  const discard = Effect.fnUntraced(function* (grant: ConnectGrant, accessToken: string) {
    const { token } = yield* read(grant);
    if (token?.accessToken !== accessToken || !belongsTo(grant, token)) return;
    yield* input.store.remove(grant.environmentId, token);
    grant.revision = { token: undefined, pending: new Map() };
    signalChange(grant);
  });

  // The host refused nothing, so direct addresses go on with the saved token. Bottega Connect asks
  // the relay for a new one, which can name another tunnel. Exchanges in flight stay valid.
  const markTunnelFailed = Effect.fn("bottega.connectTokenCache.markTunnelFailed")(
    function* (grant: ConnectGrant, tunnelUrl: string) {
      const revision = yield* read(grant);
      const { token } = revision;
      if (!belongsTo(grant, token) || token.endpoint.httpBaseUrl !== tunnelUrl) return;
      if (token.tunnelFailed) return;
      const marked = new RemoteDpopAccessToken({ ...token, tunnelFailed: true });
      yield* input.store.put(marked, token);
      revision.token = marked;
    },
    // Another window can save a newer token for the same tunnel between the read and the write.
    (marking) =>
      input.lock.withPermit(
        marking.pipe(Effect.retry({ times: 1 }), Effect.ignore, Effect.uninterruptible),
      ),
  );

  const refuse = Effect.fnUntraced(function* (grant: ConnectGrant, error: ConnectionAttemptError) {
    if (grant.refused || !isGrantRefusal(error) || grants.get(grant.environmentId) !== grant) {
      return;
    }
    // Notify the socket before waiting on a write. A writer rechecks this fence after put.
    stop(grant, error);
    yield* input.lock.withPermit(
      Effect.gen(function* () {
        const token = (yield* read(grant)).token;
        if (token && grants.get(grant.environmentId) === grant) {
          yield* discard(grant, token.accessToken);
        }
      }),
    );
  }, Effect.uninterruptible);

  const persist = Effect.fnUntraced(function* (
    grant: ConnectGrant,
    revision: Revision,
    issued: IssuedDpopToken,
    key: string,
    deadline: number,
  ) {
    yield* check(grant);
    const current = yield* read(grant);
    const renewal = key === "renew";
    if (current !== revision) {
      // Two routes may finish their own bootstraps. Never replace a newer tunnel or an eviction.
      if (
        !renewal &&
        belongsTo(grant, current.token) &&
        current.token.expiresAtEpochMs > (yield* Clock.currentTimeMillis)
      ) {
        return { ...issued, token: current.token };
      }
      return yield* connectAuthorizationUnavailable();
    }
    let { token } = issued;
    const expires = Math.min(token.expiresAtEpochMs, deadline);
    if (expires <= (yield* Clock.currentTimeMillis)) {
      return yield* connectAuthorizationUnavailable();
    }
    // A LAN bootstrap can retain a previous HTTPS verification, never manufacture one.
    const previous = revision.token;
    if (
      !renewal &&
      !token.verifiedConnectOrigin &&
      belongsTo(grant, previous) &&
      previous.verifiedConnectOrigin &&
      previous.verifiedConnectOrigin === connectTunnelOrigin(token.endpoint)
    ) {
      token = new RemoteDpopAccessToken({
        ...token,
        verifiedConnectOrigin: previous.verifiedConnectOrigin,
        ...(previous.descriptor ? { descriptor: previous.descriptor } : {}),
      });
    }
    if (!revision.pending.has(key)) return yield* connectAuthorizationUnavailable();
    yield* input.store
      .put(token, previous)
      .pipe(Effect.withSpan("environment.authorization.accessToken.persist"));
    yield* check(grant).pipe(
      Effect.onError(() => discard(grant, token.accessToken).pipe(Effect.ignore)),
    );
    // Native secure storage can finish writing after the last waiting route has closed.
    if (!revision.pending.has(key) || expires <= (yield* Clock.currentTimeMillis)) {
      if (sameRevision(Option.getOrUndefined(yield* input.store.get(grant.environmentId)), token)) {
        if (belongsTo(grant, previous)) yield* input.store.put(previous, token);
        else yield* input.store.remove(grant.environmentId, token);
      }
      return yield* connectAuthorizationUnavailable();
    }
    grant.revision = { token, pending: new Map() };
    grant.activeToken = token;
    signalChange(grant);
    return { ...issued, token };
  });

  const resolveGrant = Effect.fnUntraced(function* (
    environmentId: EnvironmentId,
    expected: ConnectGrant | undefined,
    dialing: boolean,
  ) {
    if (expected) {
      yield* input
        .assertSession(expected.identity)
        .pipe(Effect.tapError(() => Effect.sync(() => stop(expected, input.sessionChanged()))));
    }
    const identity = yield* input.identity;
    const signInId = yield* input.signInId;
    const thumbprint = yield* input.thumbprint;
    yield* input.assertSession(identity);
    const owner = grants.get(environmentId);
    const round = dialing ? yield* ConnectRenewalRound : undefined;
    let grant = owner;
    if (
      !grant ||
      grant.identity !== identity ||
      grant.thumbprint !== thumbprint ||
      grant.signInId !== signInId ||
      (round && canAskAgain(grant) && !round.has(grant))
    ) {
      if (owner) stop(owner, input.sessionChanged());
      if (expected) return yield* input.sessionChanged();
      grant = {
        environmentId,
        identity,
        signInId,
        thumbprint,
        revision: { token: undefined, pending: new Map() },
        changed: Deferred.makeUnsafe(),
        stopped: Deferred.makeUnsafe(),
      };
      grants.set(environmentId, grant);
      // Even a same-account sign-in must not inherit the former in-memory session's token.
      if (owner && owner.identity !== identity && owner.revision.token) {
        yield* discard(grant, owner.revision.token.accessToken);
      }
    }
    if (expected && expected !== grant) return yield* input.sessionChanged();
    if (grant.refused) return yield* grant.refused;
    if (round && !round.has(grant)) round.set(grant, new Set());
    return { grant, attempts: round?.get(grant) };
  });

  const select = Effect.fnUntraced(function* (
    request: TokenRequest,
    mode: "http" | "dial" | "socket",
    expected: ConnectGrant | undefined,
    checkedAt: number | undefined,
    fallbackFrom: Revision | undefined,
  ) {
    const environmentId = request.expectedEnvironmentId;
    const { grant, attempts } = yield* resolveGrant(environmentId, expected, mode === "dial");
    const initial = (yield* read(grant)).token;
    const now = yield* Clock.currentTimeMillis;
    // A late HTTP 401 must not turn an expired cap into an independent bootstrap.
    if (
      mode !== "dial" &&
      belongsTo(grant, initial) &&
      initial.connectRenewalCapped &&
      initial.expiresAtEpochMs <= now
    ) {
      return yield* connectAuthorizationUnavailable();
    }
    if (initial && initial.accessToken === request.rejectedAccessToken) {
      yield* discard(grant, initial.accessToken);
    }
    const revision = grant.revision;
    const cached = belongsTo(grant, revision.token) ? revision.token : undefined;
    const fallback = fallbackFrom !== undefined;
    const capped = cached?.connectRenewalCapped === true;
    const newerCheck =
      capped &&
      checkedAt !== undefined &&
      cached.connectCheckedAt !== undefined &&
      checkedAt > Date.parse(cached.connectCheckedAt) &&
      checkedAt > (grant.attemptedCheck ?? -Infinity);
    const learned = request.directHttpBaseUrl !== undefined;
    const joining = revision.pending.has("renew") && (!learned || input.lanRenewal);
    const tunnelFailed = !learned && cached?.tunnelFailed === true;
    if (
      cached &&
      !tunnelFailed &&
      cached.expiresAtEpochMs > now + (capped ? 0 : DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS) &&
      !newerCheck &&
      !joining &&
      fallbackFrom !== revision
    ) {
      if (!sameRevision(grant.activeToken, cached)) {
        grant.activeToken = cached;
        signalChange(grant);
      }
      return { grant, cached } as const;
    }
    if (fallback && fallbackFrom !== revision) return yield* connectAuthorizationUnavailable();
    const eligible =
      !fallback &&
      !tunnelFailed &&
      input.directRenewal &&
      (!learned || input.lanRenewal) &&
      (!capped || newerCheck || joining)
        ? canAttemptDirectConnectRenewal(Option.fromUndefinedOr(cached), {
            expectedEnvironmentId: environmentId,
            accountId: grant.identity.accountId,
            thumbprint: grant.thumbprint,
            signInId: grant.signInId,
            learned,
            rejectedAccessToken: request.rejectedAccessToken,
          })
        : undefined;
    const renewable =
      eligible && (joining || !attempts?.has(eligible.endpoint.httpBaseUrl)) ? eligible : undefined;
    if (renewable) attempts?.add(renewable.endpoint.httpBaseUrl);
    if (newerCheck && !joining) grant.attemptedCheck = checkedAt;
    const key = renewable ? "renew" : learned ? `direct:${request.directHttpBaseUrl}` : "relay";
    let flight = revision.pending.get(key);
    if (!flight) {
      const exchange = renewable
        ? input.renew(grant, renewable)
        : input.bootstrap(grant, request.directHttpBaseUrl);
      // A concurrent HTTP reader cannot extend a capped socket's renewal window.
      const deadline =
        capped && cached.expiresAtEpochMs > now
          ? Math.min(cached.expiresAtEpochMs, now + DPOP_AUTHORIZATION_TIMEOUT_MS)
          : now + DPOP_AUTHORIZATION_TIMEOUT_MS;
      const fiber = yield* exchange.pipe(
        Effect.flatMap((issued): Effect.Effect<ConnectRenewalResult, ConnectionAttemptError> => {
          if (issued === "rejected" && renewable) {
            return input.lock
              .withPermit(discard(grant, renewable.accessToken))
              .pipe(Effect.as(issued));
          }
          if (typeof issued === "string") return Effect.succeed(issued);
          return input.lock.withPermit(
            persist(grant, revision, issued, key, deadline).pipe(Effect.uninterruptible),
          );
        }),
        Effect.tapError((error) => refuse(grant, error)),
        Effect.timeoutOrElse({
          duration: deadline - now,
          orElse: () => Effect.fail(input.timeout()),
        }),
        Effect.ensuring(
          Effect.sync(() => {
            if (revision.pending.get(key) === flight) revision.pending.delete(key);
          }),
        ),
        Effect.interruptible,
        Effect.forkIn(input.scope),
      );
      flight = { fiber, waiters: 0 };
      revision.pending.set(key, flight);
    }
    flight.waiters++;
    return { grant, flight, key, revision } as const;
  });

  // Early renewal cannot shorten a still-valid credential when both network paths are down.
  const useRemainingLifetime = Effect.fnUntraced(function* (
    error: ConnectionTransientError,
    grant: ConnectGrant,
    revision: Revision | undefined,
  ) {
    const token = revision?.token;
    if (
      (error.hop !== "relay" && error.hop !== "tunnel") ||
      !belongsTo(grant, token) ||
      revision !== (yield* input.lock.withPermit(read(grant))) ||
      token.expiresAtEpochMs <= (yield* Clock.currentTimeMillis)
    ) {
      return yield* error;
    }
    grant.activeToken = token;
    return { token };
  });

  const get = Effect.fn("clientRuntime.connection.remote.getDpopToken")(function* (
    request: TokenRequest,
    mode: "http" | "dial" | "socket" = "http",
    checkedAt?: number,
  ) {
    let expected =
      request.expectedGrant ?? (request.authorization && bindings.get(request.authorization));
    let fallbackFrom: Revision | undefined;
    let usableOnOutage: Revision | undefined;
    // At most one renewal followed by one route-specific bootstrap.
    for (let step = 0; step < 2; step++) {
      const result = yield* Effect.acquireUseRelease(
        input.lock.withPermit(select(request, mode, expected, checkedAt, fallbackFrom)),
        (selection) =>
          Effect.gen(function* () {
            expected = selection.grant;
            const fromCache = selection.cached !== undefined;
            yield* Effect.annotateCurrentSpan({
              "connection.remote_token_cache": fromCache ? "hit" : "miss",
            });
            const grant = selection.grant;
            const issued: ConnectRenewalResult = selection.cached
              ? { token: selection.cached }
              : yield* Effect.raceFirst(
                  Fiber.join(selection.flight.fiber),
                  Deferred.await(grant.stopped),
                ).pipe(
                  Effect.catchTags({
                    ConnectionTransientError: (error) =>
                      useRemainingLifetime(error, grant, usableOnOutage),
                  }),
                );
            yield* check(grant);
            if (typeof issued !== "string") {
              if (issued.token.expiresAtEpochMs <= (yield* Clock.currentTimeMillis)) {
                return yield* connectAuthorizationUnavailable();
              }
              return {
                ...issued,
                fromCache: fromCache || issued.token === fallbackFrom?.token,
                grant,
              };
            }
            if (issued === "unreachable" && mode !== "socket" && request.directHttpBaseUrl) {
              usableOnOutage = selection.revision;
            }
            fallbackFrom = issued === "rejected" ? grant.revision : selection.revision;
          }),
        ({ flight, key, revision }) => {
          if (!flight || !revision || --flight.waiters !== 0) return Effect.void;
          if (revision.pending.get(key) === flight) revision.pending.delete(key);
          return Fiber.interrupt(flight.fiber);
        },
      );
      if (result) return result;
    }
    return yield* connectAuthorizationUnavailable();
  });

  return { get, check, refuse, discard, markTunnelFailed, bindings };
}
