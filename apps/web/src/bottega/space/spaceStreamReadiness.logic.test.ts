/**
 * [INPUT]: Synthetic ordered stream events (pre-toolbar frames, in-band toolbar readiness, post-toolbar frames, stalls, disconnects, pause/resume).
 * [OUTPUT]: Unit tests verifying Space stream readiness never lifts on pre-toolbar frames and transitions to stalled when no post-toolbar frame arrives in time.
 * [POS]: Covers the in-band Space loading-cover stream handoff tracker without mounting a browser.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import {
  createSpaceStreamReadyTracker,
  type SpaceStreamLifecycleState,
} from "./spaceStreamReadiness.logic";

describe("createSpaceStreamReadyTracker", () => {
  it("keeps the cover up for early pre-toolbar frames and lifts only when a post-toolbar frame finishes painting", () => {
    const events: SpaceStreamLifecycleState[] = [];
    const tracker = createSpaceStreamReadyTracker((state) => events.push(state));

    const blankFrame = new ArrayBuffer(8);
    const toolbarFrame = new ArrayBuffer(16);

    // Early frame queued before toolbar readiness must not satisfy handoff, even if toolbar readiness arrives mid-decode.
    tracker.onConnectedChange(true);
    tracker.onFrameQueued(blankFrame);
    tracker.onSpaceToolbarReady();
    tracker.onFrameQueued(toolbarFrame);
    tracker.onFramePainted(blankFrame);
    expect(events).toEqual([]);

    // Painting the post-toolbar frame transitions to ready exactly once.
    tracker.onFramePainted(toolbarFrame);
    tracker.onFramePainted(toolbarFrame);
    expect(events).toEqual(["ready"]);
  });

  it("reports stalled states and discards pre-disconnect readiness markers", () => {
    const events: SpaceStreamLifecycleState[] = [];
    const tracker = createSpaceStreamReadyTracker((state) => events.push(state));

    const staleFrame = new ArrayBuffer(8);
    const recoveredFrame = new ArrayBuffer(12);

    tracker.onConnectedChange(true);
    tracker.onSpaceToolbarReady();
    tracker.onConnectedChange(false);
    tracker.onFrameQueued(staleFrame);
    tracker.onFramePainted(staleFrame);
    expect(events).toEqual([]);

    tracker.onStalled();
    expect(events).toEqual(["stalled"]);

    tracker.onConnectedChange(true);
    tracker.onSpaceToolbarReady();
    tracker.onFrameQueued(recoveredFrame);
    tracker.onFramePainted(recoveredFrame);
    expect(events).toEqual(["stalled", "ready"]);
  });

  it("transitions to stalled when a pre-toolbar frame painted but no post-toolbar frame arrives before the deadline", () => {
    vi.useFakeTimers();
    try {
      const events: SpaceStreamLifecycleState[] = [];
      let timeouts = 0;
      const tracker = createSpaceStreamReadyTracker((state) => events.push(state), {
        postToolbarFrameTimeoutMs: 10_000,
        onPostToolbarTimeout: () => {
          timeouts += 1;
        },
      });

      const preToolbarFrame = new ArrayBuffer(8);
      const latePostToolbarFrame = new ArrayBuffer(16);

      tracker.onConnectedChange(true);
      tracker.onFrameQueued(preToolbarFrame);
      tracker.onFramePainted(preToolbarFrame);
      tracker.onSpaceToolbarReady();

      // Pausing while hidden suspends the deadline; resuming re-arms it.
      vi.advanceTimersByTime(5_000);
      tracker.onPausedChange(true);
      vi.advanceTimersByTime(20_000);
      expect(events).toEqual([]);
      expect(timeouts).toBe(0);

      tracker.onPausedChange(false);
      vi.advanceTimersByTime(9_999);
      expect(events).toEqual([]);
      expect(timeouts).toBe(0);

      vi.advanceTimersByTime(1);
      expect(events).toEqual(["stalled"]);
      expect(timeouts).toBe(1);

      // A post-toolbar frame that eventually paints still transitions out of stalled into ready.
      tracker.onFrameQueued(latePostToolbarFrame);
      tracker.onFramePainted(latePostToolbarFrame);
      expect(events).toEqual(["stalled", "ready"]);
      tracker.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
