/**
 * [INPUT]: Live catalog accessor, active route id, driver, tracing/timeout config, and replacement coordination hooks.
 * [OUTPUT]: Single-route make-before-break upgrade controller for BetterRouteAvailable transitions.
 * [POS]: Concentrates Bottega's make-before-break better-route lifecycle outside inherited EnvironmentSupervisor code.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";

import type { ConnectionCatalogEntry, ConnectionRoute } from "../connection/catalog.ts";
import type * as ConnectionDriver from "../connection/driver.ts";
import { isHostCredentialRefusal } from "../connection/errors.ts";
import type { ConnectionAttemptError } from "../connection/model.ts";
import { connectionRouteId, usableRoutes } from "../connection/routes.ts";

interface ActiveUpgrade<A, E> {
  readonly routeId: string;
  readonly fiber: Fiber.Fiber<A & { readonly scope: Scope.Closeable }, E>;
}

export type BetterRouteUpgradeExitAction<A, E> =
  | {
      readonly _tag: "adopt";
      readonly routeId: string;
      readonly fiber: Fiber.Fiber<A & { readonly scope: Scope.Closeable }, E>;
    }
  | { readonly _tag: "fallbackResume" }
  | { readonly _tag: "noop" };

export interface BetterRouteUpgradeController<A, E> {
  readonly awaitExit: Effect.Effect<Exit.Exit<A & { readonly scope: Scope.Closeable }, E>>;
  readonly start: (targetRouteId: string) => Effect.Effect<void>;
  readonly noteResumeReplacementDue: Effect.Effect<boolean>;
  readonly clearResumeReplacementDue: () => void;
  readonly handleExit: (
    exit: Exit.Exit<A & { readonly scope: Scope.Closeable }, E>,
  ) => Effect.Effect<BetterRouteUpgradeExitAction<A, E>>;
  readonly close: Effect.Effect<void>;
}

/**
 * Coordinates dialing a single preferred route beside the live session:
 * - Validates credentials against the full catalog while restricting dialing to `targetRouteId`.
 * - Revalidates against the latest catalog before adoption so withdrawn routes are discarded cleanly.
 * - Coordinates with resume replacement so both paths never race concurrent dials.
 */
export function makeBetterRouteUpgradeController<A, E>(input: {
  readonly activeRouteId: string;
  readonly getEntry: () => Effect.Effect<ConnectionCatalogEntry>;
  readonly hasReplacement: () => boolean;
  readonly driver: ConnectionDriver.ConnectionDriver["Service"];
  readonly supervisorScope: Scope.Scope;
  readonly establishmentTimeout: Duration.Duration;
  readonly synchronizationTimeout: Duration.Duration;
  readonly timeoutError: () => ConnectionAttemptError;
  readonly trace: (
    dial: Effect.Effect<
      ConnectionDriver.EnvironmentConnectionLease,
      ConnectionAttemptError,
      Scope.Scope
    >,
  ) => Effect.Effect<A, E, Scope.Scope>;
  readonly extractError: (error: E) => ConnectionAttemptError;
  readonly coolDownRoute: (routeId: string) => Effect.Effect<void>;
  readonly onRefusedRoute: (route: ConnectionRoute) => Effect.Effect<void>;
  readonly closeFiber: (
    fiber: Fiber.Fiber<A & { readonly scope: Scope.Closeable }, E>,
  ) => Effect.Effect<void>;
  readonly cancelFiber: (
    fiber: Fiber.Fiber<A & { readonly scope: Scope.Closeable }, E>,
  ) => Effect.Effect<void>;
}): BetterRouteUpgradeController<A, E> {
  let active: ActiveUpgrade<A, E> | undefined;
  let resumeFallbackRequested = false;

  const isTargetUsable = (entry: ConnectionCatalogEntry, routeId: string) =>
    routeId !== input.activeRouteId &&
    usableRoutes(entry).some((candidate) => connectionRouteId(candidate.target) === routeId);

  const start = Effect.fnUntraced(function* (targetRouteId: string) {
    if (active !== undefined || input.hasReplacement()) return;
    const entry = yield* input.getEntry();
    if (!isTargetUsable(entry, targetRouteId)) return;

    const scope = yield* Scope.make();
    const synchronized = yield* Ref.make(false);
    const dial = Effect.gen(function* () {
      // Pass the full catalog so learned HTTP routes keep their credential source while dialing only targetRouteId.
      const dialFiber = yield* input.driver
        .connect(
          entry,
          (progress) =>
            progress.stage === "synchronizing" ? Ref.set(synchronized, true) : Effect.void,
          { onlyRouteId: targetRouteId },
        )
        .pipe(Effect.forkChild);
      const firstPhase = yield* Fiber.join(dialFiber).pipe(
        Effect.timeoutOption(input.establishmentTimeout),
      );
      if (Option.isSome(firstPhase)) {
        return firstPhase.value;
      }
      if (!(yield* Ref.get(synchronized))) {
        return yield* input.timeoutError();
      }
      return yield* Fiber.join(dialFiber).pipe(
        Effect.timeoutOrElse({
          duration: input.synchronizationTimeout,
          orElse: () => Effect.fail(input.timeoutError()),
        }),
      );
    });
    const fiber = yield* input.trace(dial).pipe(
      Scope.provide(scope),
      Effect.map((established) => ({ ...established, scope })),
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
      Effect.forkIn(input.supervisorScope),
    );
    active = { routeId: targetRouteId, fiber };
  });

  const handleExit = Effect.fnUntraced(function* (
    exit: Exit.Exit<A & { readonly scope: Scope.Closeable }, E>,
  ): Effect.fn.Return<BetterRouteUpgradeExitAction<A, E>> {
    const finished = active;
    active = undefined;
    const fallbackResume = resumeFallbackRequested;
    resumeFallbackRequested = false;
    if (finished === undefined) return { _tag: "noop" };

    const latest = yield* input.getEntry();
    if (Exit.isSuccess(exit)) {
      if (!isTargetUsable(latest, finished.routeId)) {
        yield* input.closeFiber(finished.fiber);
        return fallbackResume ? { _tag: "fallbackResume" } : { _tag: "noop" };
      }
      return { _tag: "adopt", routeId: finished.routeId, fiber: finished.fiber };
    }

    yield* input.coolDownRoute(finished.routeId);
    const failed = exit.cause.reasons.find(Cause.isFailReason)?.error;
    if (failed !== undefined && isHostCredentialRefusal(input.extractError(failed))) {
      const route = usableRoutes(latest).find(
        (candidate) => connectionRouteId(candidate.target) === finished.routeId,
      );
      if (route !== undefined) {
        yield* input.onRefusedRoute(route);
      }
    }
    return fallbackResume ? { _tag: "fallbackResume" } : { _tag: "noop" };
  });

  const close = Effect.suspend(() => {
    const pending = active;
    active = undefined;
    resumeFallbackRequested = false;
    return pending === undefined ? Effect.void : input.closeFiber(pending.fiber);
  }).pipe(Effect.uninterruptible);

  const noteResumeReplacementDue = Effect.gen(function* () {
    if (active === undefined) return false;
    const latest = yield* input.getEntry();
    if (!isTargetUsable(latest, active.routeId)) {
      const pending = active;
      active = undefined;
      resumeFallbackRequested = false;
      yield* input.cancelFiber(pending.fiber);
      return false;
    }
    resumeFallbackRequested = true;
    return true;
  }).pipe(Effect.uninterruptible);

  return {
    awaitExit: Effect.suspend(() =>
      active === undefined ? Effect.never : Fiber.await(active.fiber),
    ),
    start,
    noteResumeReplacementDue,
    clearResumeReplacementDue: () => {
      resumeFallbackRequested = false;
    },
    handleExit,
    close,
  };
}
