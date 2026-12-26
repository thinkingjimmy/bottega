/**
 * [INPUT]: Current shell cursor, candidate socket and network generation.
 * [OUTPUT]: Read-only replay barrier before replacing a working route.
 * [POS]: The supervisor owns one barrier. Only the live shell owns its cursor.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  AuthEnvironmentScope,
  sessionGrantsScope,
  type SessionGrantInput,
} from "@t3tools/contracts/auth";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2ShellSnapshot,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { ConnectionTransientError, type PreparedConnection } from "../connection/model.ts";
import { orchestrationProtocolCompatibilityError } from "../connection/compatibility.ts";
import { loadEnvironmentSessionState } from "../state/environmentSessions.ts";
import type { RpcSession } from "../rpc/session.ts";

export function sameHandoffPermissions(current: SessionGrantInput, next: SessionGrantInput) {
  return (
    sessionGrantsScope(current, "orchestration:read") &&
    AuthEnvironmentScope.literals.every(
      (scope) => sessionGrantsScope(current, scope) === sessionGrantsScope(next, scope),
    )
  );
}

export function usesManagedGrant(connection: PreparedConnection) {
  return (
    connection.target._tag === "RelayConnectionTarget" ||
    (connection.httpAuthorization?._tag === "Dpop" &&
      !connection.httpAuthorization.directConnection)
  );
}

function usesSameGrant(current: PreparedConnection, next: PreparedConnection) {
  if (usesManagedGrant(current)) return usesManagedGrant(next);
  const a = current.httpAuthorization;
  const b = next.httpAuthorization;
  if (a?._tag === "Dpop" && b?._tag === "Dpop") {
    return a.directConnection?.connectionId === b.directConnection?.connectionId;
  }
  if (a?._tag === "Bearer" && b?._tag === "Bearer") return a.token === b.token;
  return (
    current.target._tag === "PrimaryConnectionTarget" &&
    next.target._tag === "PrimaryConnectionTarget"
  );
}

const incomplete = () =>
  new ConnectionTransientError({
    reason: "remote-unavailable",
    detail: "The replacement connection did not finish synchronizing.",
  });

export const checkHandoff = Effect.fnUntraced(function* <E>(
  stream: Stream.Stream<{ readonly kind: string; readonly throughSequence?: number }, E>,
  cursor: number,
  stillCurrent: Effect.Effect<boolean>,
) {
  const marker = yield* stream.pipe(
    Stream.filter((item) => item.kind === "synchronized" || item.kind === "snapshot-required"),
    Stream.runHead,
    Effect.mapError(incomplete),
  );
  if (
    Option.isNone(marker) ||
    marker.value.kind !== "synchronized" ||
    (marker.value.throughSequence !== undefined && marker.value.throughSequence < cursor) ||
    !(yield* stillCurrent)
  )
    return yield* incomplete();
});

type Cursor = Effect.Effect<Option.Option<OrchestrationV2ShellSnapshot>>;

export function makeRouteHandoff() {
  let read: Cursor | undefined;
  let generation = 0;
  return {
    invalidate: () => {
      generation += 1;
    },
    observe: (cursor: Cursor) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          read = cursor;
        }),
        () =>
          Effect.sync(() => {
            if (read === cursor) read = undefined;
          }),
      ),
    prepare: (current: PreparedConnection) => {
      const expected = generation;
      return Effect.fnUntraced(function* (session: RpcSession, next: PreparedConnection) {
        if (generation !== expected || current.environmentId !== next.environmentId)
          return yield* incomplete();
        const config = yield* session.initialConfig;
        if (
          config.environment.environmentId !== current.environmentId ||
          orchestrationProtocolCompatibilityError(config.environment)
        )
          return yield* incomplete();
        // A new address for the same credential has the same grant. An independent
        // pairing must prove equivalent access before replacing a working session.
        if (!usesSameGrant(current, next)) {
          const [before, after] = yield* Effect.all(
            [loadEnvironmentSessionState(current), loadEnvironmentSessionState(next)],
            { concurrency: 2 },
          ).pipe(Effect.mapError(incomplete));
          if (!sameHandoffPermissions(before, after)) return yield* incomplete();
        }
        if (generation !== expected) return yield* incomplete();
        // A connection without a shell consumer only needs the verified initial server config.
        if (!read) return;
        const snapshot = Option.getOrUndefined(yield* read);
        const cursor = snapshot?.snapshotSequence;
        // Never apply data from the candidate. The real subscriber resumes from its latest cursor.
        yield* checkHandoff(
          session.client[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({
            ...(cursor === undefined ? {} : { afterSequence: cursor }),
            ...(snapshot?.eventLogId === undefined ? {} : { eventLogId: snapshot.eventLogId }),
            requestCompletionMarker: true,
          }),
          cursor ?? 0,
          Effect.sync(() => generation === expected),
        );
      });
    },
  };
}
