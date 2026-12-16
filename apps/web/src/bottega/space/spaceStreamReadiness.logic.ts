/**
 * [INPUT]: Ordered preview stream lifecycle signals (connection/pause state, in-band toolbar readiness, queued/painted JPEG buffers, and stalls).
 * [OUTPUT]: SpaceStreamReadyTracker emitting SpaceStreamLifecycleState ("pending" | "ready" | "stalled") once a post-toolbar frame paints or times out.
 * [POS]: Decouples Space loading-cover stream readiness and post-toolbar stall deadlines from inherited ServerBrowserSurface and PreviewView components.
 * [PROTOCOL]: Update this header when making changes.
 */

export type SpaceStreamLifecycleState = "pending" | "ready" | "stalled";

export interface SpaceStreamReadyTracker {
  readonly onConnectedChange: (connected: boolean) => void;
  readonly onPausedChange: (paused: boolean) => void;
  readonly onSpaceToolbarReady: () => void;
  readonly onFrameQueued: (jpeg: ArrayBuffer) => void;
  readonly onFramePainted: (jpeg: ArrayBuffer) => void;
  readonly onStalled: () => void;
  readonly dispose: () => void;
}

interface SpaceStreamReadyTrackerOptions {
  readonly postToolbarFrameTimeoutMs?: number;
  readonly paused?: boolean;
  readonly onPostToolbarTimeout?: () => void;
}

export function createSpaceStreamReadyTracker(
  onStateChange: (state: SpaceStreamLifecycleState) => void,
  options?: SpaceStreamReadyTrackerOptions,
): SpaceStreamReadyTracker {
  let state: SpaceStreamLifecycleState = "pending";
  let toolbarReady = false;
  let connected = false;
  let paused = options?.paused ?? false;
  let readyFrames = new WeakSet<ArrayBuffer>();
  let postToolbarTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (postToolbarTimer !== null) {
      clearTimeout(postToolbarTimer);
      postToolbarTimer = null;
    }
  };

  const emit = (next: SpaceStreamLifecycleState) => {
    if (state === next) return;
    state = next;
    onStateChange(next);
  };

  const syncTimer = () => {
    clearTimer();
    const timeoutMs = options?.postToolbarFrameTimeoutMs;
    if (timeoutMs === undefined || !toolbarReady || state !== "pending" || !connected || paused) {
      return;
    }
    postToolbarTimer = setTimeout(() => {
      postToolbarTimer = null;
      emit("stalled");
      options?.onPostToolbarTimeout?.();
    }, timeoutMs);
  };

  return {
    onConnectedChange(nextConnected) {
      connected = nextConnected;
      if (!nextConnected) {
        toolbarReady = false;
        readyFrames = new WeakSet<ArrayBuffer>();
        clearTimer();
        return;
      }
      syncTimer();
    },
    onPausedChange(nextPaused) {
      paused = nextPaused;
      syncTimer();
    },
    onSpaceToolbarReady() {
      toolbarReady = true;
      syncTimer();
    },
    onFrameQueued(jpeg) {
      if (toolbarReady) {
        readyFrames.add(jpeg);
      }
    },
    onFramePainted(jpeg) {
      if (readyFrames.has(jpeg)) {
        clearTimer();
        emit("ready");
      }
    },
    onStalled() {
      clearTimer();
      emit("stalled");
    },
    dispose() {
      clearTimer();
    },
  };
}
