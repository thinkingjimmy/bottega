/**
 * [INPUT]: Ports: ask the relay for the account's computers again, a clock, a repeating timer, and whether the app is in the foreground.
 * [OUTPUT]: createPausedRecheckWatch: one watch for every explanation of a pause that is visible. While one is visible and the app is in the foreground it asks at once and then every 60 seconds. It stops when none is visible or the app goes to the background, and starts again when one is visible in the foreground.
 * [POS]: Pure rule behind remoteControlPausedRecheck.ts. The phone cannot end a pause, so it looks for the end by itself, and only while someone can see the result.
 * [PROTOCOL]: Update this header when making changes.
 */

export const PAUSED_RECHECK_INTERVAL_MS = 60_000;

/**
 * An ask this recent also answers a watch that starts now. Without it, a relay whose listing
 * and whose refusal disagree for a moment would make the explanation appear, ask, disappear
 * and appear again as fast as the network answers.
 */
export const PAUSED_RECHECK_MIN_GAP_MS = 5_000;

export interface PausedRecheckPorts {
  /** Asks the relay for the account's computers again. */
  readonly ask: () => void;
  readonly now: () => number;
  /** Calls `tick` every `intervalMs`. Returns the stop. */
  readonly every: (intervalMs: number, tick: () => void) => () => void;
  readonly appInForeground: () => boolean;
  /** Calls `listener` each time the app enters or leaves the foreground. Returns the stop. */
  readonly onAppForegroundChange: (listener: (inForeground: boolean) => void) => () => void;
}

/**
 * Returns `show`: call it when an explanation becomes visible on the focused screen, and
 * call what it returns when that explanation is hidden. Two visible explanations share one
 * watch.
 */
export function createPausedRecheckWatch(ports: PausedRecheckPorts): () => () => void {
  let visible = 0;
  let lastAskAt: number | null = null;
  let stopTimer: (() => void) | null = null;
  let stopForegroundChanges: (() => void) | null = null;

  const ask = () => {
    lastAskAt = ports.now();
    ports.ask();
  };
  const follow = (inForeground: boolean) => {
    const watching = visible > 0 && inForeground;
    if (watching && stopTimer === null) {
      if (lastAskAt === null || ports.now() - lastAskAt >= PAUSED_RECHECK_MIN_GAP_MS) ask();
      stopTimer = ports.every(PAUSED_RECHECK_INTERVAL_MS, ask);
    } else if (!watching && stopTimer !== null) {
      stopTimer();
      stopTimer = null;
    }
  };

  return () => {
    visible += 1;
    if (visible === 1) stopForegroundChanges = ports.onAppForegroundChange(follow);
    follow(ports.appInForeground());
    let hidden = false;
    return () => {
      if (hidden) return;
      hidden = true;
      visible -= 1;
      if (visible === 0) {
        stopForegroundChanges?.();
        stopForegroundChanges = null;
      }
      follow(ports.appInForeground());
    };
  };
}
