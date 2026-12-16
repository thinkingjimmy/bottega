/**
 * [INPUT]: Synthetic Space toolbar readiness, pause, capture failure, and frame-queue transitions.
 * [OUTPUT]: Unit tests verifying pre-toolbar screencast gating, bounded post-toolbar retry limits, and tab notification.
 * [POS]: Covers Bottega's Space preview stream readiness state machine independently of ServerBrowser.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import {
  createSpacePreviewViewerReadiness,
  notifyTabSpaceToolbarReady,
} from "./spacePreviewReadiness.ts";

describe("createSpacePreviewViewerReadiness", () => {
  it("gates live frames during the initial post-toolbar capture and caps retries on failure or drop", () => {
    const readiness = createSpacePreviewViewerReadiness();
    const calls: Array<string> = [];

    expect(readiness.shouldDropLiveFrame()).toBe(false);
    expect(readiness.shouldRetryDroppedStill(false)).toBe(true);
    expect(readiness.shouldRetryDroppedStill(true)).toBe(false);

    readiness.notifyToolbarReady({
      paused: false,
      invalidatePreviousCaptures: () => calls.push("invalidate"),
      emitReadyMarker: () => calls.push("marker"),
      requestStill: () => calls.push("still"),
    });
    expect(calls).toEqual(["invalidate", "marker", "still"]);
    expect(readiness.shouldDropLiveFrame()).toBe(true);

    // First post-toolbar capture owns the gate; timeout releases the gate and consumes retry #1.
    const ownsGate = readiness.beginStillCapture();
    expect(ownsGate).toBe(true);
    expect(readiness.onStillFailed(ownsGate)).toBe(true);
    expect(readiness.shouldDropLiveFrame()).toBe(false);

    // Retry #2 dropped on a full output queue consumes retry #2.
    expect(readiness.beginStillCapture()).toBe(false);
    expect(readiness.shouldRetryDroppedStill(true)).toBe(true);

    // Retry #3 exhausted: further timeouts/drops stop scheduling retries.
    expect(readiness.onStillFailed(false)).toBe(false);
    expect(readiness.shouldRetryDroppedStill(true)).toBe(false);
  });

  it("clears pending retry state once a frame queues or the viewer pauses", () => {
    const readiness = createSpacePreviewViewerReadiness();

    readiness.notifyToolbarReady({
      paused: false,
      invalidatePreviousCaptures: () => {},
      emitReadyMarker: () => {},
      requestStill: () => {},
    });
    const ownsGate = readiness.beginStillCapture();
    readiness.releaseGate(ownsGate);
    expect(readiness.shouldDropLiveFrame()).toBe(false);
    readiness.onFrameQueued();
    expect(readiness.shouldRetryDroppedStill(true)).toBe(false);

    // Pausing clears both the gate and pending retries.
    readiness.notifyToolbarReady({
      paused: false,
      invalidatePreviousCaptures: () => {},
      emitReadyMarker: () => {},
      requestStill: () => {},
    });
    expect(readiness.shouldDropLiveFrame()).toBe(true);
    readiness.onPaused();
    expect(readiness.shouldDropLiveFrame()).toBe(false);
    expect(readiness.onStillFailed(false)).toBe(false);
  });

  it("emits the readiness marker without gating or requesting a still when paused", () => {
    const readiness = createSpacePreviewViewerReadiness();
    const requestStill = vi.fn();
    const emitReadyMarker = vi.fn();

    readiness.notifyToolbarReady({
      paused: true,
      invalidatePreviousCaptures: () => {},
      emitReadyMarker,
      requestStill,
    });

    expect(emitReadyMarker).toHaveBeenCalledOnce();
    expect(requestStill).not.toHaveBeenCalled();
    expect(readiness.shouldDropLiveFrame()).toBe(false);
  });

  it("marks the tab ready and notifies every attached viewer", () => {
    const first = vi.fn();
    const second = vi.fn();
    const tab = {
      spaceToolbarReady: false,
      viewers: [{ notifySpaceToolbarReady: first }, {}, { notifySpaceToolbarReady: second }],
    };

    notifyTabSpaceToolbarReady(tab);

    expect(tab.spaceToolbarReady).toBe(true);
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });
});
