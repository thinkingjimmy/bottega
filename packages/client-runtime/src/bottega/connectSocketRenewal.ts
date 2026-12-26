/**
 * [INPUT]: The open RPC session, its DPoP authorization and the shared Connect token cache.
 * [OUTPUT]: One renewal task that wakes on a newer host check or hands expiry to the supervisor.
 * [POS]: Runs in the driver's route scope. No subscription or retry survives the socket.
 * [PROTOCOL]: Update this header when making changes.
 */
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";

import type { RemoteEnvironmentAuthorization } from "../authorization/service.ts";
import type { RemoteDpopAccessToken } from "../authorization/tokenStore.ts";
import {
  DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS,
  type ConnectionAttemptError,
  type PreparedConnection,
} from "../connection/model.ts";
import type { RpcSession } from "../rpc/session.ts";
import { connectAuthorizationUnavailable } from "./connectFastPath.ts";
import { ConnectRenewalRound, type ConnectGrant } from "./connectTokenCache.ts";

type Renewal = RemoteEnvironmentAuthorization["Service"]["renewDpopBeforeExpiry"];

export const renewSocketToken = Effect.fnUntraced(function* (
  input: Parameters<Renewal>[0],
  grant: ConnectGrant | undefined,
  renew: (
    checkedAt?: number,
  ) => Effect.Effect<Pick<RemoteDpopAccessToken, "expiresAtEpochMs">, ConnectionAttemptError>,
) {
  let latestCheck = -Infinity;
  let attemptedCheck = -Infinity;
  let notified = Deferred.makeUnsafe<void>();
  let subscribed = false;
  let deadline = input.expiresAtEpochMs;
  let nextTry = (yield* Clock.currentTimeMillis) + 5_000;
  const paired = input.directConnection !== undefined;
  for (;;) {
    // Snapshot each signal before reading the state it protects.
    const changed = grant?.changed;
    if (grant?.refused) return yield* grant.refused;
    const token = grant?.activeToken;
    if (token) deadline = token.expiresAtEpochMs;
    const now = yield* Clock.currentTimeMillis;
    if (!paired && now >= deadline) return yield* connectAuthorizationUnavailable();

    if (!subscribed && token?.connectCheckedAt && input.session) {
      subscribed = true;
      // The stream replays the latest check. Keep it even if the token response is still in flight.
      yield* input.session.client[WS_METHODS.subscribeConnectChecks]({}).pipe(
        Stream.runForEach(({ checkedAt }) =>
          Effect.sync(() => {
            const time = Date.parse(checkedAt);
            if (time > latestCheck) {
              latestCheck = time;
              const signal = notified;
              notified = Deferred.makeUnsafe();
              Deferred.doneUnsafe(signal, Effect.void);
            }
          }),
        ),
        // Missing a hint never extends access. The deadline still wakes the supervisor.
        Effect.ignore,
        Effect.forkChild,
      );
    }

    const check = notified;
    const capped = token?.connectRenewalCapped === true;
    const canResume =
      capped &&
      token.connectCheckedAt !== undefined &&
      latestCheck > Date.parse(token.connectCheckedAt) &&
      latestCheck > attemptedCheck &&
      latestCheck > (grant?.attemptedCheck ?? -Infinity);
    const at = capped
      ? canResume
        ? now
        : deadline
      : Math.max(nextTry, deadline - DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS);
    const wait = (paired ? at : Math.min(at, deadline)) - now;
    if (wait > 0) {
      if (changed) {
        yield* Effect.raceAllFirst([
          Deferred.await(changed),
          Deferred.await(check),
          Effect.sleep(wait),
        ]);
      } else {
        yield* Effect.sleep(wait);
      }
      continue;
    }

    if (canResume) attemptedCheck = latestCheck;
    // A hint can arrive before initial config verifies the environment. It cannot authorize it.
    const synchronized = input.session?.ready ?? Effect.void;
    const attempt = (
      grant ? Effect.raceFirst(synchronized, Deferred.await(grant.stopped)) : synchronized
    ).pipe(
      Effect.andThen(renew(canResume ? latestCheck : undefined)),
      Effect.withSpan("environment.authorization.renewSocket"),
    );
    // Pairing sessions have their own renewal window. Connect cannot wait past access expiry.
    const renewed = yield* (
      paired
        ? attempt
        : attempt.pipe(
            Effect.timeoutOrElse({
              duration: deadline - now,
              orElse: () => Effect.fail(connectAuthorizationUnavailable()),
            }),
          )
    ).pipe(Effect.catchTags({ ConnectionTransientError: () => Effect.undefined }));
    if (renewed) deadline = renewed.expiresAtEpochMs;
    const after = yield* Clock.currentTimeMillis;
    nextTry = after + (after < deadline ? 5_000 : DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS);
  }
});

/** Report a hard authorization stop on the existing lease, just like the host closing it. */
export const withSocketRenewal = Effect.fnUntraced(function* (
  prepared: PreparedConnection,
  session: RpcSession,
  remote: RemoteEnvironmentAuthorization["Service"],
) {
  const authorization = prepared.httpAuthorization;
  if (authorization?._tag !== "Dpop") return session;
  const stopped = yield* Deferred.make<never, ConnectionAttemptError>();
  const direct = authorization.directConnection;
  const refuse = (error: ConnectionAttemptError) =>
    !direct && remote.refuseConnectAccess
      ? remote.refuseConnectAccess(authorization, error).pipe(Effect.ignore)
      : Effect.void;
  const ready = yield* Effect.cached(session.ready.pipe(Effect.tapError(refuse)));
  const closed = session.closed.pipe(Effect.tapError(refuse));
  const task = remote
    .renewDpopBeforeExpiry({
      expectedEnvironmentId: prepared.environmentId,
      expiresAtEpochMs: authorization.expiresAtEpochMs,
      authorization,
      session: { ...session, ready },
      ...(direct
        ? { directConnection: direct }
        : prepared.target._tag === "RelayConnectionTarget"
          ? {}
          : { directHttpBaseUrl: prepared.httpBaseUrl }),
    })
    .pipe(
      Effect.provideService(ConnectRenewalRound, undefined),
      Effect.catch((error) =>
        direct
          ? Effect.logWarning("Could not renew the connection's credential.", { error })
          : Deferred.fail(stopped, error),
      ),
    );
  const worker = yield* task.pipe(Effect.raceFirst(closed.pipe(Effect.ignore)), Effect.forkScoped);
  const invalidated = Deferred.await(stopped);
  return {
    ...session,
    ready: Effect.raceFirst(ready, invalidated).pipe(Effect.onError(() => Fiber.interrupt(worker))),
    closed: Effect.raceFirst(closed, invalidated),
  };
});
