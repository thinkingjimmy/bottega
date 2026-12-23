/**
 * [INPUT]: A desktop update check and the current update state.
 * [OUTPUT]: Automatic and explicit checks that can share an active request, and the install's quiet look that publishes nothing.
 * [POS]: Keeps a poll quiet until its retry fails or a user asks for the result.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";

export interface UpdateCheckFeedback {
  readonly showFailure: boolean;
  readonly onStart: (
    state: DesktopUpdateState,
    publish: Effect.Effect<void>,
  ) => Effect.Effect<void>;
}

const immediate: UpdateCheckFeedback = { showFailure: true, onStart: (_, publish) => publish };

export function makeUpdateChecks(
  run: (
    reason: string,
    reservation: "acquire" | "held",
    allowDowngrade: boolean,
    feedback: UpdateCheckFeedback,
  ) => Effect.Effect<boolean>,
  currentState: Effect.Effect<DesktopUpdateState>,
) {
  let join: Effect.Effect<boolean> | undefined;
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

  // The install's look for a newer release is nobody's answer: it publishes neither the
  // checking state nor a failure, so a retained download stays installable while it runs.
  const look = (allowDowngrade: boolean) =>
    run("install", "held", allowDowngrade, {
      showFailure: false,
      onStart: () => Effect.void,
    });

  return { poll, checkForUpdates, look };
}
