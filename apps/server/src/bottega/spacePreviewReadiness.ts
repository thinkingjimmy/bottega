/**
 * [INPUT]: Space toolbar readiness notifications, viewer pause transitions, and still/frame capture outcomes.
 * [OUTPUT]: Per-viewer capture readiness state machine and tab notifier for Space merged-toolbar stream handoff.
 * [POS]: Isolates Space merged-toolbar preview stream gating and bounded recovery logic from inherited ServerBrowser.
 * [PROTOCOL]: Update this header when making changes.
 */

const MAX_POST_TOOLBAR_STILL_RETRIES = 2;

interface SpacePreviewViewerReadiness {
  readonly shouldDropLiveFrame: () => boolean;
  readonly beginStillCapture: () => boolean;
  readonly onFrameQueued: () => void;
  readonly releaseGate: (ownsGate: boolean) => void;
  readonly onStillFailed: (ownsGate: boolean) => boolean;
  readonly shouldRetryDroppedStill: (crispRecovery: boolean) => boolean;
  readonly notifyToolbarReady: (input: {
    readonly paused: boolean;
    readonly invalidatePreviousCaptures: () => void;
    readonly emitReadyMarker: () => void;
    readonly requestStill: () => void;
  }) => void;
  readonly onPaused: () => void;
}

export function createSpacePreviewViewerReadiness(): SpacePreviewViewerReadiness {
  let awaitingPostToolbarStill = false;
  let needsPostToolbarFrame = false;
  let postToolbarStillRetries = 0;

  const consumeRetry = () => {
    if (!needsPostToolbarFrame || postToolbarStillRetries >= MAX_POST_TOOLBAR_STILL_RETRIES) {
      return false;
    }
    postToolbarStillRetries += 1;
    return true;
  };

  return {
    shouldDropLiveFrame: () => awaitingPostToolbarStill,
    beginStillCapture: () => awaitingPostToolbarStill,
    onFrameQueued: () => {
      needsPostToolbarFrame = false;
    },
    releaseGate: (ownsGate) => {
      if (ownsGate) awaitingPostToolbarStill = false;
    },
    onStillFailed: (ownsGate) => {
      if (ownsGate) awaitingPostToolbarStill = false;
      return consumeRetry();
    },
    shouldRetryDroppedStill: (crispRecovery) => !crispRecovery || consumeRetry(),
    notifyToolbarReady: ({ paused, invalidatePreviousCaptures, emitReadyMarker, requestStill }) => {
      invalidatePreviousCaptures();
      awaitingPostToolbarStill = !paused;
      needsPostToolbarFrame = !paused;
      postToolbarStillRetries = 0;
      emitReadyMarker();
      if (!paused) {
        requestStill();
      }
    },
    onPaused: () => {
      awaitingPostToolbarStill = false;
      needsPostToolbarFrame = false;
      postToolbarStillRetries = 0;
    },
  };
}

export function notifyTabSpaceToolbarReady(tab: {
  spaceToolbarReady: boolean;
  readonly viewers: Iterable<{ readonly notifySpaceToolbarReady?: () => void }>;
}): void {
  tab.spaceToolbarReady = true;
  for (const viewer of tab.viewers) {
    viewer.notifySpaceToolbarReady?.();
  }
}
