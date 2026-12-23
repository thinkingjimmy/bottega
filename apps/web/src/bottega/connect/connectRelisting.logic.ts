/**
 * [INPUT]: Ports: ask the relay for the account's computers again, a clock, a one-shot timer, and whether the window is visible.
 * [OUTPUT]: createTunnelReadinessRelisting — while a listing shows a computer whose tunnel is still being set up, asks every 3 seconds until it is online or 2 minutes have passed. createRecoveryRelisting — while a screen shows a computer that can come back by itself (the off/paused composer bar, a thread or the Connect page blocked by a host's refusal), asks every 10 seconds for 2 minutes, then every 60 seconds. Both ask only while the window is visible.
 * [POS]: Pure rules behind connectRelisting.ts, free of React and the DOM so the test clock drives them.
 * [PROTOCOL]: Update this header when making changes.
 */

/** A listing that shows the not-ready tunnel is asked again after 3 seconds. */
export const TUNNEL_READINESS_RECHECK_INTERVAL_MS = 3_000;
/** Two minutes after a computer first read as not-ready its relisting stops. */
export const TUNNEL_READINESS_RECHECK_BUDGET_MS = 120_000;
/** The recovery watch's fast cadence. */
export const COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS = 10_000;
/** The fast cadence ends 2 minutes after the watch starts. */
export const COMPOSER_BAR_RECHECK_FAST_BUDGET_MS = 120_000;
/** The recovery watch's slow cadence after the fast budget. */
export const COMPOSER_BAR_RECHECK_SLOW_INTERVAL_MS = 60_000;
/** A watcher back within this long continues the old start time instead of a fresh budget. */
export const RECOVERY_REWATCH_RESUME_MS = 15_000;

export interface ConnectRelistingPorts {
  /** Asks the relay for the account's computers again. */
  readonly ask: () => void;
  readonly now: () => number;
  /** Calls `run` once after `delayMs`. Returns the cancel. */
  readonly after: (delayMs: number, run: () => void) => () => void;
  readonly windowVisible: () => boolean;
  /** Calls `listener` each time the window enters or leaves visibility. Returns the stop. */
  readonly onWindowVisibleChange: (listener: (visible: boolean) => void) => () => void;
}

/**
 * The relisting of computers whose tunnel the relay is still setting up. `update` takes the
 * ids of the computers whose listing entry reads as not-ready on every discovery change. The
 * chain re-arms when it fires rather than when the listing changes, because a listing that
 * answers the same publishes no change.
 */
export function createTunnelReadinessRelisting(ports: ConnectRelistingPorts): {
  /**
   * The pending ids of the latest answer, or null for an intermediate state of a full
   * refresh — its empty list and checking entries are not answers, so the computer's
   * first-seen and with it the original deadline survive them.
   */
  readonly update: (pendingIds: ReadonlySet<string> | null) => void;
  readonly stop: () => void;
} {
  const firstPendingAt = new Map<string, number>();
  let cancelTimer: (() => void) | null = null;
  let stopVisibleChanges: (() => void) | null = null;

  // An expired first-seen stays in the map: a listing that never changes must not start the
  // computer's 2 minutes again when some other entry republishes the state.
  const withinBudget = () => {
    const now = ports.now();
    for (const at of firstPendingAt.values()) {
      if (now - at < TUNNEL_READINESS_RECHECK_BUDGET_MS) return true;
    }
    return false;
  };

  const disarm = () => {
    cancelTimer?.();
    cancelTimer = null;
  };

  const arm = () => {
    if (cancelTimer !== null) return;
    if (!ports.windowVisible() || !withinBudget()) return;
    cancelTimer = ports.after(TUNNEL_READINESS_RECHECK_INTERVAL_MS, () => {
      cancelTimer = null;
      if (!ports.windowVisible() || !withinBudget()) return;
      ports.ask();
      arm();
    });
  };

  stopVisibleChanges = ports.onWindowVisibleChange(() => arm());

  return {
    update: (pendingIds) => {
      if (pendingIds === null) return;
      for (const id of firstPendingAt.keys()) {
        if (!pendingIds.has(id)) firstPendingAt.delete(id);
      }
      const now = ports.now();
      for (const id of pendingIds) {
        if (!firstPendingAt.has(id)) firstPendingAt.set(id, now);
      }
      if (firstPendingAt.size === 0) {
        disarm();
        return;
      }
      arm();
    },
    stop: () => {
      firstPendingAt.clear();
      disarm();
      stopVisibleChanges?.();
      stopVisibleChanges = null;
    },
  };
}

/**
 * Returns `show`: call it while a screen shows a computer whose return only a fresh listing
 * can reveal — the off/paused composer bar of a displayed thread, a displayed thread or the
 * Connect page whose computer the host refused. Several screens share one watch.
 */
export function createRecoveryRelisting(ports: ConnectRelistingPorts): () => () => void {
  let visible = 0;
  let activatedAt: number | null = null;
  let hiddenAt: number | null = null;
  let cancelTimer: (() => void) | null = null;
  let stopVisibleChanges: (() => void) | null = null;

  const interval = () =>
    activatedAt !== null && ports.now() - activatedAt < COMPOSER_BAR_RECHECK_FAST_BUDGET_MS
      ? COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS
      : COMPOSER_BAR_RECHECK_SLOW_INTERVAL_MS;

  const disarm = () => {
    cancelTimer?.();
    cancelTimer = null;
  };

  const arm = () => {
    if (cancelTimer !== null || visible === 0 || !ports.windowVisible()) return;
    cancelTimer = ports.after(interval(), () => {
      cancelTimer = null;
      if (visible === 0 || !ports.windowVisible()) return;
      ports.ask();
      arm();
    });
  };

  const follow = () => {
    if (visible > 0 && ports.windowVisible()) {
      arm();
    } else {
      disarm();
    }
  };

  return () => {
    visible += 1;
    if (visible === 1) {
      // A retry lifts the refusal for a moment and the last watcher leaves; one that comes
      // back within fifteen seconds continues the old start time, so repeated refusals
      // cannot keep the fast cadence forever.
      if (hiddenAt === null || ports.now() - hiddenAt >= RECOVERY_REWATCH_RESUME_MS) {
        activatedAt = ports.now();
      }
      hiddenAt = null;
      stopVisibleChanges = ports.onWindowVisibleChange(follow);
    }
    follow();
    let hidden = false;
    return () => {
      if (hidden) return;
      hidden = true;
      visible -= 1;
      if (visible === 0) {
        hiddenAt = ports.now();
        stopVisibleChanges?.();
        stopVisibleChanges = null;
      }
      follow();
    };
  };
}
