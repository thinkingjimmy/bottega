/**
 * [INPUT]: createPausedRecheckWatch, the app's foreground events, and a timer.
 * [OUTPUT]: showPausedExplanation, which a screen calls while it shows why a computer is paused, and accountRechecks, the wakeups those calls send into the connection runtime.
 * [POS]: Joins the paused explanation to relay discovery. connection/platform.ts merges accountRechecks into the app's wakeups.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Wakeups } from "@t3tools/client-runtime/connection";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { subscribeAppActive } from "../../../lib/appState";
import { createPausedRecheckWatch } from "./remoteControlPausedRecheck.logic";

// Relay discovery answers this wakeup by listing the account again without clearing the
// list it shows, runs checks that arrive close together as one, and leaves the connections
// alone. A full refresh would empty the list on screen every minute.
type AccountRecheck = Extract<Wakeups.ConnectionWakeup, "application-focused">;

const listeners = new Set<() => void>();

/** One wakeup for each time a paused explanation asks. */
export const accountRechecks: Stream.Stream<AccountRecheck> = Stream.callback<AccountRecheck>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = () => {
          Queue.offerUnsafe(queue, "application-focused");
        };
        listeners.add(listener);
        return listener;
      }),
      (listener) => Effect.sync(() => void listeners.delete(listener)),
    ).pipe(Effect.asVoid),
);

/** Call when a paused explanation appears; call the result when it goes. */
export const showPausedExplanation = createPausedRecheckWatch({
  ask: () => {
    for (const listener of listeners) listener();
  },
  every: (intervalMs, tick) => {
    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  },
  onForeground: subscribeAppActive,
});
