/**
 * [INPUT]: Eligible route checks, typed connection errors and supervisor time.
 * [OUTPUT]: Address-free route results and the current interruption for one computer.
 * [POS]: Recovery state shared by the connection supervisor and all clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type {
  ConnectionAttemptError,
  ConnectionFailureCause,
  SupervisorConnectionState,
} from "../connection/model.ts";
import type { ConnectionRouteKind } from "../connection/routes.ts";

export interface ConnectionRouteResult {
  readonly kind: ConnectionRouteKind;
  readonly managed: boolean;
  readonly target: "unknown" | "matched" | "mismatch";
  readonly stage: "probe" | "authorization" | "opening" | "synchronizing";
  readonly outcome: "silent" | "failed" | "blocked" | "ready";
  readonly reason?: ConnectionAttemptError["reason"];
  readonly cause?: ConnectionFailureCause;
  readonly checkedAt: number;
}

export interface ConnectionRecovery {
  readonly startedAt: number | null;
  readonly silentRounds: number;
  readonly retryAt: number | null;
  readonly issue: "unreachable" | "authorization" | "restricted" | "syncing" | null;
  readonly results: ReadonlyArray<ConnectionRouteResult>;
}

const UNREACHABLE_AFTER_MS = 30_000;

function failureIssue(results: ReadonlyArray<ConnectionRouteResult>): ConnectionRecovery["issue"] {
  if (results.every((result) => result.target === "mismatch")) return "restricted";
  if (
    results.some(
      (result) =>
        result.stage === "authorization" &&
        result.outcome === "failed" &&
        result.reason !== "approval-pending" &&
        result.reason !== "session-pending",
    )
  ) {
    return "authorization";
  }
  return null;
}

/** A display deadline only. It never dials or changes the supervisor's retry schedule. */
export const makeConnectionRecovery = Effect.fnUntraced(function* (
  state: SubscriptionRef.SubscriptionRef<SupervisorConnectionState>,
) {
  let epoch = 0;
  let pending: ReadonlyArray<ConnectionRouteResult> | undefined;
  let recovery: ConnectionRecovery | undefined;

  yield* SubscriptionRef.changes(state).pipe(
    Stream.map((value) => {
      const current = value.recovery;
      return current && current.silentRounds >= 2 && current.issue === null
        ? current.startedAt
        : null;
    }),
    Stream.changes,
    Stream.switchMap((start) =>
      start === null
        ? Stream.empty
        : Stream.fromEffect(
            Effect.gen(function* () {
              const remaining = start + UNREACHABLE_AFTER_MS - (yield* Clock.currentTimeMillis);
              if (remaining > 0) yield* Effect.sleep(remaining);
              yield* SubscriptionRef.updateSome(state, (current) => {
                const previous = current.recovery;
                if (
                  !previous ||
                  previous !== recovery ||
                  previous.startedAt !== start ||
                  previous.silentRounds < 2 ||
                  previous.issue !== null
                )
                  return Option.none();
                recovery = { ...previous, issue: "unreachable" };
                return Option.some({ ...current, recovery });
              });
            }),
          ),
    ),
    Stream.runDrain,
    Effect.forkScoped,
  );

  const reset = () => {
    epoch += 1;
    pending = undefined;
    recovery = undefined;
  };
  const reporter = () => {
    const version = ++epoch;
    pending = undefined;
    return (results: ReadonlyArray<ConnectionRouteResult>) => {
      if (version === epoch) pending = results;
    };
  };
  const decorate = Effect.fnUntraced(function* (next: SupervisorConnectionState) {
    if (next.phase === "available" || next.phase === "offline") {
      reset();
      return next;
    }
    const now = yield* Clock.currentTimeMillis;
    const round = pending;
    pending = undefined;
    const online = next.phase === "connected";
    const starting = recovery?.startedAt == null;
    const startedAt = online ? null : (recovery?.startedAt ?? now);
    const results = round ?? (starting ? [] : (recovery?.results ?? []));
    const responded = next.stage === "synchronizing";
    const silent = round?.filter(
      (result) =>
        !(
          result.managed &&
          result.outcome === "blocked" &&
          (result.cause === "remote_control_paused" || result.cause === "tunnel_not_enabled")
        ),
    );
    const silentRounds =
      online || responded
        ? 0
        : !silent
          ? (recovery?.silentRounds ?? 0)
          : silent.length > 0 && silent.every((result) => result.outcome === "silent")
            ? (recovery?.silentRounds ?? 0) + 1
            : 0;
    const issue = online
      ? null
      : responded
        ? "syncing"
        : silentRounds >= 2 && startedAt !== null && now - startedAt >= UNREACHABLE_AFTER_MS
          ? "unreachable"
          : round
            ? failureIssue(round)
            : recovery?.issue === "syncing"
              ? null
              : (recovery?.issue ?? null);
    recovery = { startedAt, silentRounds, issue, results, retryAt: next.retryAt };
    return { ...next, recovery };
  });
  return { reset, reporter, decorate };
});
