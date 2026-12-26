/**
 * [INPUT]: Live catalog accessor, active route id, driver, tracing/timeout config, and replacement hooks.
 * [OUTPUT]: Scoped make-before-break upgrade session for BetterRouteAvailable transitions.
 * [POS]: Concentrates Bottega's entire make-before-break better-route orchestration outside inherited EnvironmentSupervisor code.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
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

type UpgradeFiber<A, E> = Fiber.Fiber<A & { readonly scope: Scope.Closeable }, E>;

interface ActiveUpgrade<A, E> {
  readonly routeId: string;
  readonly fiber: UpgradeFiber<A, E>;
}

export interface BetterRouteUpgradeSession {
  readonly awaitAdopted: Effect.Effect<true>;
  readonly start: (targetRouteId: string) => Effect.Effect<void>;
  readonly requestResumeReplacement: (startReplacement: Effect.Effect<void>) => Effect.Effect<void>;
  readonly clearResumeReplacement: () => void;
}

/** Owns make-before-break BetterRouteAvailable dialing, adoption, and resume-fallback coordination for one lease. */
export const makeBetterRouteUpgradeSession = Effect.fn("bottega.betterRouteUpgrade.makeSession")(
  function* <A, E>(input: {
    readonly activeRouteId: string;
    readonly checkReplacement: () => NonNullable<
      ConnectionDriver.ConnectionConnectOptions["checkReplacement"]
    >;
    readonly getEntry: () => Effect.Effect<ConnectionCatalogEntry>;
    readonly getReplacement: () => UpgradeFiber<A, E> | undefined;
    readonly adoptUpgrade: (routeId: string, fiber: UpgradeFiber<A, E>) => Effect.Effect<void>;
    readonly markReplacementReady: (fiber: UpgradeFiber<A, E>) => boolean;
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
    readonly closeFiber: (fiber: UpgradeFiber<A, E>) => Effect.Effect<void>;
    readonly onClose?: () => void;
  }): Effect.fn.Return<BetterRouteUpgradeSession, never, Scope.Scope> {
    const attemptScope = yield* Scope.Scope;
    const adopted = yield* Deferred.make<true>();
    let active: ActiveUpgrade<A, E> | undefined;
    let pendingResumeFallback: Effect.Effect<void> | undefined;

    const isTargetUsable = (entry: ConnectionCatalogEntry, routeId: string) =>
      routeId !== input.activeRouteId &&
      usableRoutes(entry).some((candidate) => connectionRouteId(candidate.target) === routeId);

    const close = Effect.suspend(() => {
      const pending = active;
      active = undefined;
      pendingResumeFallback = undefined;
      input.onClose?.();
      return pending === undefined ? Effect.void : input.closeFiber(pending.fiber);
    }).pipe(Effect.uninterruptible);

    yield* Effect.addFinalizer(() => close);

    const runDeferredResumeFallback = Effect.fnUntraced(function* (
      startReplacement: Effect.Effect<void>,
    ) {
      if (input.getReplacement() !== undefined || Deferred.isDoneUnsafe(adopted)) return;
      yield* startReplacement;
      const fallbackFiber = input.getReplacement();
      if (fallbackFiber === undefined) return;
      const exit = yield* Fiber.await(fallbackFiber);
      if (Exit.isSuccess(exit)) {
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (Deferred.isDoneUnsafe(adopted)) return;
            if (input.markReplacementReady(fallbackFiber)) {
              yield* Deferred.succeed(adopted, true);
            }
          }),
        );
      }
    });

    const onUpgradeExit = Effect.fnUntraced(function* (
      routeId: string,
      fiber: UpgradeFiber<A, E>,
      exit: Exit.Exit<A & { readonly scope: Scope.Closeable }, E>,
    ) {
      if (active?.fiber !== fiber) return;
      active = undefined;
      const fallback = pendingResumeFallback;
      pendingResumeFallback = undefined;

      const latest = yield* input.getEntry();
      if (Exit.isSuccess(exit)) {
        if (!isTargetUsable(latest, routeId)) {
          yield* input.closeFiber(fiber);
          if (fallback !== undefined) {
            yield* runDeferredResumeFallback(fallback);
          }
          return;
        }
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (Deferred.isDoneUnsafe(adopted)) {
              yield* input.closeFiber(fiber);
              return;
            }
            yield* input.adoptUpgrade(routeId, fiber);
            yield* Deferred.succeed(adopted, true);
          }),
        );
        return;
      }

      yield* input.coolDownRoute(routeId);
      const failed = exit.cause.reasons.find(Cause.isFailReason)?.error;
      if (failed !== undefined && isHostCredentialRefusal(input.extractError(failed))) {
        const route = usableRoutes(latest).find(
          (candidate) => connectionRouteId(candidate.target) === routeId,
        );
        if (route !== undefined) {
          yield* input.onRefusedRoute(route);
        }
      }
      if (fallback !== undefined) {
        yield* runDeferredResumeFallback(fallback);
      }
    });

    const start = Effect.fnUntraced(function* (targetRouteId: string) {
      if (
        active !== undefined ||
        input.getReplacement() !== undefined ||
        Deferred.isDoneUnsafe(adopted)
      ) {
        return;
      }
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
            { onlyRouteId: targetRouteId, checkReplacement: input.checkReplacement() },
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
      yield* Fiber.await(fiber).pipe(
        Effect.flatMap((exit) => onUpgradeExit(targetRouteId, fiber, exit)),
        Effect.forkIn(attemptScope),
      );
    });

    const requestResumeReplacement = Effect.fnUntraced(function* (
      startReplacement: Effect.Effect<void>,
    ) {
      if (active === undefined) {
        yield* startReplacement;
        return;
      }
      const latest = yield* input.getEntry();
      if (!isTargetUsable(latest, active.routeId)) {
        const pending = active;
        active = undefined;
        pendingResumeFallback = undefined;
        yield* input
          .closeFiber(pending.fiber)
          .pipe(
            Effect.forkDetach({ startImmediately: true, uninterruptible: true }),
            Effect.asVoid,
          );
        yield* startReplacement;
        return;
      }
      pendingResumeFallback = startReplacement;
    });

    return {
      awaitAdopted: Deferred.await(adopted),
      start,
      requestResumeReplacement,
      clearResumeReplacement: () => {
        pendingResumeFallback = undefined;
      },
    };
  },
);
