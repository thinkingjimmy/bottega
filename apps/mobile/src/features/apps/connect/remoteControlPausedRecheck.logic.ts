/**
 * [INPUT]: Three ports: ask the relay for the account's computers again, a repeating timer, and the app's return to the foreground.
 * [OUTPUT]: createPausedRecheckWatch: one watch shared by every place that shows the paused explanation. It asks when the first one appears, every 60 seconds while one is shown, and each time the app returns to the foreground; it stops when the last one goes.
 * [POS]: Pure rule behind remoteControlPausedRecheck.ts. The phone cannot end a pause, so it looks for the end by itself.
 * [PROTOCOL]: Update this header when making changes.
 */

export const PAUSED_RECHECK_INTERVAL_MS = 60_000;

export interface PausedRecheckPorts {
  /** Asks the relay for the account's computers again. */
  readonly ask: () => void;
  /** Calls `tick` every `intervalMs`. Returns the stop. */
  readonly every: (intervalMs: number, tick: () => void) => () => void;
  /** Calls `listener` each time the app returns to the foreground. Returns the stop. */
  readonly onForeground: (listener: () => void) => () => void;
}

/**
 * Returns `show`: call it when a paused explanation appears, and call what it returns when
 * that explanation goes. Two explanations on screen at once ask once, not twice.
 */
export function createPausedRecheckWatch(ports: PausedRecheckPorts): () => () => void {
  let shown = 0;
  let stop: (() => void) | null = null;
  return () => {
    shown += 1;
    if (shown === 1) {
      ports.ask();
      const stopTimer = ports.every(PAUSED_RECHECK_INTERVAL_MS, ports.ask);
      const stopForeground = ports.onForeground(ports.ask);
      stop = () => {
        stopTimer();
        stopForeground();
      };
    }
    let gone = false;
    return () => {
      if (gone) return;
      gone = true;
      shown -= 1;
      if (shown === 0) {
        stop?.();
        stop = null;
      }
    };
  };
}
