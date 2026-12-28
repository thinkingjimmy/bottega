/**
 * [INPUT]: One dial's public probes, authorization attempts and socket results.
 * [OUTPUT]: The last result for each checked route and a guard for refused credentials.
 * [POS]: ConnectionDriver owns each round. No state or address survives into another dial.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type { ConnectionRoute } from "../connection/catalog.ts";
import type { ConnectionConnectOptions, RouteCheck } from "../connection/driver.ts";
import type { ConnectionAttemptError } from "../connection/model.ts";
import { connectionRouteKind, signsInThroughConnect } from "../connection/routes.ts";
import type { ConnectionRouteResult } from "./connectionRecovery.ts";
import { stampPauseRefusal } from "./remoteControlPause.ts";

type Stage = ConnectionRouteResult["stage"];

function failedRoute(
  error: ConnectionAttemptError,
  stage: Stage,
  matched: boolean,
  managed: boolean,
): Pick<ConnectionRouteResult, "stage" | "outcome" | "reason" | "cause"> {
  const blocked = error._tag === "ConnectionBlockedError";
  const noResponse =
    !matched &&
    !blocked &&
    error.hop !== "relay" &&
    error.failureCause !== "tunnel_pending" &&
    error.failureCause !== "invalid_response" &&
    (error.reason === "network" ||
      error.reason === "timeout" ||
      error.reason === "endpoint-unavailable" ||
      error.reason === "transport");
  const authorizing =
    error.reason === "authentication" ||
    error.reason === "approval-pending" ||
    error.reason === "permission" ||
    error.hop === "relay" ||
    (stage === "authorization" && !noResponse && (managed || matched));
  return {
    stage: authorizing ? "authorization" : noResponse && stage !== "opening" ? "probe" : stage,
    outcome: blocked ? "blocked" : noResponse ? "silent" : "failed",
    reason: error.reason,
    ...(error.failureCause === undefined ? {} : { cause: error.failureCause }),
  };
}

export function makeRouteRound(report: ConnectionConnectOptions["onRouteResults"]) {
  const results = new Map<ConnectionRoute, ConnectionRouteResult>();
  let refused: ConnectionAttemptError | undefined;
  const record = (
    route: ConnectionRoute,
    result: Omit<ConnectionRouteResult, "kind" | "managed" | "checkedAt">,
  ) =>
    Clock.currentTimeMillis.pipe(
      Effect.map((checkedAt) => {
        results.set(route, {
          kind: connectionRouteKind(route),
          managed: signsInThroughConnect(route),
          checkedAt,
          ...result,
        });
      }),
    );
  return {
    check: (route: ConnectionRoute, answer: RouteCheck) => {
      if (answer === "unchecked") return Effect.void;
      return record(route, {
        stage: "probe",
        outcome: answer === "silent" ? "silent" : answer === "mismatch" ? "blocked" : "ready",
        target: answer === "answered" ? "matched" : answer === "mismatch" ? "mismatch" : "unknown",
      });
    },
    skip: (route: ConnectionRoute) =>
      results.get(route)?.target === "mismatch" ||
      (refused !== undefined && signsInThroughConnect(route)),
    refused: () => refused,
    complete: Effect.fnUntraced(function* (
      route: ConnectionRoute,
      stage: Stage,
      error?: ConnectionAttemptError,
    ) {
      if (!error)
        return yield* record(route, {
          stage: "synchronizing",
          outcome: "ready",
          target: "matched",
        });
      if (error.failureCause === "target_mismatch")
        return yield* record(route, {
          target: "mismatch",
          stage: "probe",
          outcome: "blocked",
          cause: error.failureCause,
        });
      const managed = signsInThroughConnect(route);
      if (
        managed &&
        error._tag === "ConnectionBlockedError" &&
        (error.failureCause === "device_signed_out" ||
          error.failureCause === "device_disconnected" ||
          error.failureCause === "session_revoked" ||
          error.failureCause === "remote_control_paused" ||
          error.failureCause === "tunnel_not_enabled")
      )
        refused =
          error.failureCause === "remote_control_paused" ? yield* stampPauseRefusal(error) : error;
      const matched =
        results.get(route)?.target === "matched" ||
        stage === "synchronizing" ||
        (stage === "opening" && route.target._tag !== "PrimaryConnectionTarget") ||
        error.reason === "approval-pending" ||
        (error.hop === "server" &&
          (error.reason === "authentication" || error.reason === "permission"));
      return yield* record(route, {
        target: matched ? "matched" : "unknown",
        ...failedRoute(error, stage, matched, managed),
      });
    }),
    publish: () => report?.([...results.values()]),
  };
}
