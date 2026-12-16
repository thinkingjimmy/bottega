/**
 * [INPUT]: Synthetic Space artifact preview surface states across Desktop native webviews and Server Browser streams.
 * [OUTPUT]: Unit tests for zero-white-screen handoff readiness across native and streamed previews.
 * [POS]: Verifies the SpaceArtifactPage loading cover never lifts on a blank frame and never traps confirmed failures.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import { isSpaceArtifactSurfaceReady } from "./spaceArtifactSurface.logic";

describe("spaceArtifactSurface", () => {
  it("holds native Desktop Electron previews behind the loading cover until toolbarReady or LoadFailed", () => {
    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: null,
        isServerStream: false,
        serverStreamState: "pending",
        toolbarReady: false,
        navStatusTag: "Idle",
      }),
    ).toBe(false);

    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: "tab-1",
        isServerStream: false,
        serverStreamState: "pending",
        toolbarReady: false,
        navStatusTag: "Success",
      }),
    ).toBe(false);

    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: "tab-1",
        isServerStream: false,
        serverStreamState: "pending",
        toolbarReady: true,
        navStatusTag: "Success",
      }),
    ).toBe(true);

    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: "tab-1",
        isServerStream: false,
        serverStreamState: "pending",
        toolbarReady: false,
        navStatusTag: "LoadFailed",
      }),
    ).toBe(true);
  });

  it("holds streamed previews until an in-band post-toolbar frame paints or the stream stalls/fails", () => {
    // Separate WS toolbarReady alone must not lift the cover before a post-toolbar JPEG frame paints.
    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: "tab-1",
        isServerStream: true,
        serverStreamState: "pending",
        toolbarReady: true,
        navStatusTag: "Success",
      }),
    ).toBe(false);

    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: "tab-1",
        isServerStream: true,
        serverStreamState: "ready",
        toolbarReady: false,
        navStatusTag: "Success",
      }),
    ).toBe(true);

    expect(
      isSpaceArtifactSurfaceReady({
        previewTabId: "tab-1",
        isServerStream: true,
        serverStreamState: "stalled",
        toolbarReady: false,
        navStatusTag: "Success",
      }),
    ).toBe(true);
  });
});
