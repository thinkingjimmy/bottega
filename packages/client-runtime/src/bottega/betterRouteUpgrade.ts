/**
 * [INPUT]: Current environment catalog entry, active lease route, driver, establishment tracing, and timeout durations.
 * [OUTPUT]: Single-route make-before-break upgrade helper for BetterRouteAvailable transitions.
 * [POS]: Concentrates Bottega's make-before-break better-route dialing outside inherited EnvironmentSupervisor code.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";

import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import type * as ConnectionDriver from "../connection/driver.ts";
import { ConnectionTransientError, type ConnectionAttemptError } from "../connection/model.ts";
import { connectionRouteId, routeEntry, usableRoutes } from "../connection/routes.ts";

export interface BetterRouteUpgradeHandle<A, E> {
  readonly routeId: string;
  readonly fiber: Fiber.Fiber<A, E>;
}

/**
 * Starts dialing a single preferred route in an isolated scope beside the live session so the
 * supervisor can hand over make-before-break once the new session is synchronized and ready.
 */
export function startBetterRouteUpgrade<A, E>(input: {
  readonly entry: ConnectionCatalogEntry;
  readonly activeRouteId: string;
  readonly targetRouteId: string;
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
}): Effect.Effect<
  Option.Option<BetterRouteUpgradeHandle<A & { readonly scope: Scope.Closeable }, E>>
> {
  if (input.targetRouteId === input.activeRouteId) {
    return Effect.succeedNone;
  }
  const route = usableRoutes(input.entry).find(
    (candidate) => connectionRouteId(candidate.target) === input.targetRouteId,
  );
  if (route === undefined) {
    return Effect.succeedNone;
  }

  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const synchronized = yield* Ref.make(false);
    const dial = Effect.gen(function* () {
      // Single-route entry so the upgrade never re-dials the route we are already connected on.
      const dialFiber = yield* input.driver
        .connect(routeEntry(input.entry, route), (progress) =>
          progress.stage === "synchronizing" ? Ref.set(synchronized, true) : Effect.void,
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
    return Option.some({
      routeId: input.targetRouteId,
      fiber,
    });
  });
}

export function betterRouteUpgradeTimeoutError(
  label: string,
  detail: {
    readonly detail: string;
    readonly i18nMessage?: ConnectionTransientError["i18nMessage"];
  },
): ConnectionTransientError {
  return new ConnectionTransientError({
    reason: "timeout",
    detail: detail.detail || `${label} did not respond during route upgrade.`,
    ...(detail.i18nMessage !== undefined ? { i18nMessage: detail.i18nMessage } : {}),
  });
}
