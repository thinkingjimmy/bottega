/**
 * [INPUT]: createPausedRecheckWatch, the app's state, a clock, and a timer.
 * [OUTPUT]: showPausedExplanation, which a screen calls while an explanation of a pause is visible on it, and accountRechecks, the wakeups those calls send into the connection runtime.
 * [POS]: Joins the paused explanation to relay discovery. connection/platform.ts merges accountRechecks into the app's wakeups.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Wakeups } from "@t3tools/client-runtime/connection";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { AppState } from "react-native";

import { createPausedRecheckWatch } from "./remoteControlPausedRecheck.logic";

// Relay discovery answers this wakeup at once by listing the account again. It keeps the
// list it shows when nothing changed, runs asks that arrive together as one, and leaves the
// connections alone. A full refresh would empty the list on screen every minute.
type AccountRecheck = Extract<Wakeups.ConnectionWakeup, "account-recheck">;

const listeners = new Set<() => void>();

/** One wakeup for each time a paused explanation asks. */
export const accountRechecks: Stream.Stream<AccountRecheck> = Stream.callback<AccountRecheck>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = () => {
          Queue.offerUnsafe(queue, "account-recheck");
        };
        listeners.add(listener);
        return listener;
      }),
      (listener) => Effect.sync(() => void listeners.delete(listener)),
    ).pipe(Effect.asVoid),
);

// "inactive" is Control Center, an alert or the app switcher: the screen is still shown.
const inForeground = (state: string | null | undefined) => state !== "background";

/** Call when a paused explanation becomes visible; call the result when it is hidden. */
export const showPausedExplanation = createPausedRecheckWatch({
  ask: () => {
    for (const listener of listeners) listener();
  },
  now: () => Date.now(),
  every: (intervalMs, tick) => {
    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  },
  appInForeground: () => inForeground(AppState.currentState),
  onAppForegroundChange: (listener) => {
    const subscription = AppState.addEventListener("change", (state) =>
      listener(inForeground(state)),
    );
    return () => subscription.remove();
  },
});
