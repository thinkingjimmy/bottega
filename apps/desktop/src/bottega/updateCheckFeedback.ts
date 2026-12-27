/**
 * [INPUT]: A desktop update check runner, current update state, quiet-look guard, pending-switch predicate, and updater service scope.
 * [OUTPUT]: Automatic and explicit checks that can share an active request, deduplicated quiet looks (`look` / `quietCheck`) that never reserve the updater, `lookPending`, and a reference-counted `allowDowngrade` guard.
 * [POS]: Keeps polls quiet until retry and keeps open-time or install looks from blocking installs, leaking `allowDowngrade`, or publishing spurious errors.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as Scope from "effect/Scope";

export interface UpdateCheckFeedback {
  readonly showFailure: boolean;
  readonly onStart: (
    state: DesktopUpdateState,
    publish: Effect.Effect<void>,
  ) => Effect.Effect<void>;
}

const immediate: UpdateCheckFeedback = { showFailure: true, onStart: (_, publish) => publish };

export function makeDowngradeGuard(setAllowDowngrade: (value: boolean) => Effect.Effect<void>) {
  let active = 0;
  return <A, E, R>(allowDowngrade: boolean, effect: Effect.Effect<A, E, R>) => {
    if (!allowDowngrade) return effect;
    return Effect.acquireUseRelease(
      setAllowDowngrade(true).pipe(
        Effect.andThen(
          Effect.sync(() => {
            active += 1;
          }),
        ),
      ),
      () => effect,
      () =>
        Effect.suspend(() => {
          active -= 1;
          return active === 0 ? setAllowDowngrade(false).pipe(Effect.ignore) : Effect.void;
        }),
    );
  };
}

export function makeUpdateChecks(
  run: (
    reason: string,
    reservation: "acquire" | "held",
    allowDowngrade: boolean,
    feedback: UpdateCheckFeedback,
  ) => Effect.Effect<boolean>,
  currentState: Effect.Effect<DesktopUpdateState>,
  canQuietLook: Effect.Effect<boolean>,
  switchPending: Effect.Effect<boolean>,
  scope: Scope.Scope,
) {
  let join: Effect.Effect<boolean> | undefined;
  let activeLook:
    | { readonly allowDowngrade: boolean; readonly done: Deferred.Deferred<boolean> }
    | undefined;
  const clear = Effect.sync(() => {
    join = undefined;
  });

  const poll = Effect.fn("desktop.updates.poll")(function* (reason: string, retry = false) {
    if (join) return false;
    let showChecking = Effect.void;
    const feedback = {
      showFailure: retry,
      onStart(state, publish) {
        // A feed event can publish the result before the check promise settles.
        showChecking = currentState.pipe(
          Effect.flatMap((current) => (current === state ? publish : Effect.void)),
        );
        return Effect.void;
      },
    } satisfies UpdateCheckFeedback;
    const result = yield* Effect.cached(run(reason, "acquire", false, feedback));
    join = Effect.suspend(() => {
      feedback.showFailure = true;
      return showChecking.pipe(Effect.andThen(result));
    });
    return yield* result.pipe(Effect.ensuring(clear));
  });

  const checkForUpdates = (
    reason: string,
    reservation: "acquire" | "held",
    allowDowngrade: boolean,
  ) =>
    // A track switch needs its own reservation and downgrade policy.
    join && reservation === "acquire" && !allowDowngrade
      ? join
      : run(reason, reservation, allowDowngrade, immediate);

  // Quiet looks (install rechecks and open-time refreshes) publish neither "checking" nor check
  // errors and never reserve the updater, so a hung look cannot block installing a retained download.
  // Concurrent looks share one forked request in `scope` when their effective downgrade policy
  // matches, because Electron's request cannot cancel.
  const look = Effect.fn("desktop.updates.look")(function* (
    allowDowngrade: boolean,
    reason = "install",
    canStart: Effect.Effect<boolean> = Effect.succeed(true),
  ) {
    while (true) {
      if (!(yield* canStart)) return false;
      const effectiveAllowDowngrade = allowDowngrade || (yield* switchPending);
      if (activeLook !== undefined) {
        if (activeLook.allowDowngrade === effectiveAllowDowngrade) {
          return yield* Deferred.await(activeLook.done);
        }
        if (!effectiveAllowDowngrade) return false;
        yield* Deferred.await(activeLook.done);
        continue;
      }
      const done = Deferred.makeUnsafe<boolean>();
      const entry = { allowDowngrade: effectiveAllowDowngrade, done };
      activeLook = entry;
      yield* run(reason, "held", effectiveAllowDowngrade, {
        showFailure: false,
        onStart: () => Effect.void,
      }).pipe(
        Effect.onExit((exit) =>
          Effect.sync(() => {
            if (activeLook === entry) activeLook = undefined;
            Deferred.doneUnsafe(done, Effect.succeed(Exit.isSuccess(exit) ? exit.value : false));
          }),
        ),
        Effect.forkIn(scope),
      );
      return yield* Deferred.await(done);
    }
  });

  const quietCheck = (reason: string, allowDowngrade: boolean): Effect.Effect<boolean> =>
    look(allowDowngrade, reason, canQuietLook);

  return {
    poll,
    checkForUpdates,
    look,
    quietCheck,
    lookPending: () => activeLook !== undefined,
  };
}
