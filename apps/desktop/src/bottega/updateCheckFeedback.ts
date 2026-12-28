/**
 * [INPUT]: A desktop update check runner, current update state, active update action ref, pending-switch predicate, and updater service scope.
 * [OUTPUT]: Automatic and explicit checks that can share an active request, deduplicated quiet looks (`look` / `quietCheck`) that never reserve the updater against installs, channel-change coordination (`tryStartChannelChange`), `lookPending`, and a reference-counted `allowDowngrade` guard.
 * [POS]: Keeps polls quiet until retry and keeps open-time or install looks from blocking installs, racing channel switches, leaking `allowDowngrade`, or publishing spurious errors.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";

export interface UpdateCheckFeedback {
  readonly showFailure: boolean;
  readonly onStart: (
    state: DesktopUpdateState,
    publish: Effect.Effect<void>,
  ) => Effect.Effect<void>;
}

type UpdateAction = "check" | "download" | "install" | "install-recovery" | "channel";

type LookEntry = { readonly allowDowngrade: boolean; readonly done: Deferred.Deferred<boolean> };

type LookStep =
  | { readonly _tag: "skip" }
  | { readonly _tag: "join"; readonly done: Deferred.Deferred<boolean> }
  | { readonly _tag: "wait"; readonly done: Deferred.Deferred<boolean> }
  | { readonly _tag: "start"; readonly entry: LookEntry };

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
  activeUpdateActionRef: Ref.Ref<Option.Option<UpdateAction>>,
  switchPending: Effect.Effect<boolean>,
  scope: Scope.Scope,
) {
  let join: Effect.Effect<boolean> | undefined;
  let activeLook: LookEntry | undefined;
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
  // Claiming `activeLook` inside `Ref.modify(activeUpdateActionRef, ...)` keeps looks and channel
  // changes mutually exclusive without putting a reservation on `activeUpdateActionRef`.
  const look = Effect.fn("desktop.updates.look")(function* (
    allowDowngrade: boolean,
    reason = "install",
    allowAction: (active: Option.Option<UpdateAction>) => boolean = (active) =>
      Option.isNone(active) || active.value === "check",
  ) {
    while (true) {
      const effectiveAllowDowngrade = allowDowngrade || (yield* switchPending);
      const step = yield* Effect.uninterruptibleMask((restore) =>
        Ref.modify(
          activeUpdateActionRef,
          (activeAction): readonly [LookStep, Option.Option<UpdateAction>] => {
            if (!allowAction(activeAction)) {
              return [{ _tag: "skip" }, activeAction];
            }
            if (activeLook !== undefined) {
              if (activeLook.allowDowngrade === effectiveAllowDowngrade) {
                return [{ _tag: "join", done: activeLook.done }, activeAction];
              }
              if (!effectiveAllowDowngrade) {
                return [{ _tag: "skip" }, activeAction];
              }
              return [{ _tag: "wait", done: activeLook.done }, activeAction];
            }
            const done = Deferred.makeUnsafe<boolean>();
            const entry = { allowDowngrade: effectiveAllowDowngrade, done };
            activeLook = entry;
            return [{ _tag: "start", entry }, activeAction];
          },
        ).pipe(
          Effect.tap((outcome) =>
            outcome._tag === "start"
              ? restore(
                  run(reason, "held", effectiveAllowDowngrade, {
                    showFailure: false,
                    onStart: () => Effect.void,
                  }),
                ).pipe(
                  Effect.onExit((exit) =>
                    Effect.sync(() => {
                      if (activeLook === outcome.entry) activeLook = undefined;
                      Deferred.doneUnsafe(
                        outcome.entry.done,
                        Effect.succeed(Exit.isSuccess(exit) ? exit.value : false),
                      );
                    }),
                  ),
                  Effect.forkIn(scope),
                )
              : Effect.void,
          ),
        ),
      );
      if (step._tag === "skip") return false;
      if (step._tag === "join") return yield* Deferred.await(step.done);
      if (step._tag === "wait") {
        yield* Deferred.await(step.done);
        continue;
      }
      return yield* Deferred.await(step.entry.done);
    }
  });

  const quietCheck = (reason: string, allowDowngrade: boolean): Effect.Effect<boolean> =>
    look(allowDowngrade, reason, Option.isNone);

  // Channel switches wait out an in-flight quiet look just like a reserved check so old-channel
  // events cannot arrive after `setChannel` switches the shared updater track.
  const tryStartChannelChange = Ref.modify(activeUpdateActionRef, (activeAction) =>
    Option.isSome(activeAction)
      ? ([activeAction, activeAction] as const)
      : activeLook !== undefined
        ? ([Option.some<UpdateAction>("check"), activeAction] as const)
        : ([Option.none<UpdateAction>(), Option.some<UpdateAction>("channel")] as const),
  );

  return {
    poll,
    checkForUpdates,
    look,
    quietCheck,
    tryStartChannelChange,
    lookPending: () => activeLook !== undefined,
  };
}
