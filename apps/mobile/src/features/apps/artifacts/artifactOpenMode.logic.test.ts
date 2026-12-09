/**
 * [INPUT]: Simulated environment configs, permissions, inspector state, and preview RPC responses.
 * [OUTPUT]: Unit coverage for mobile Open Artifact on-device strategy, inspector routing, and tunnel fallback decisions.
 * [POS]: Guards direct on-device artifact opening, inspector preservation, and streamed-browser fallback rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  ThreadId,
  TurnItemId,
  type PreviewResolveArtifactResult,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  openArtifactOnMobile,
  resolveArtifactOpenStrategy,
  shouldAutoFallbackArtifactToStreamedBrowser,
} from "./artifactOpenMode.logic";

const ENV_ID = EnvironmentId.make("env-1");
const PARENT_THREAD_ID = ThreadId.make("thread-parent");
const SIDE_THREAD_ID = ThreadId.make("thread-side");
const ITEM_ID = TurnItemId.make("artifact-item-1");

function makeServerConfig(options: {
  readonly enablePreviewTunnel?: boolean;
  readonly policyPreviewTunnel?: boolean;
  readonly previewArtifactResolve?: boolean;
}) {
  return {
    settings: { enablePreviewTunnel: options.enablePreviewTunnel ?? true },
    managedPolicy:
      options.policyPreviewTunnel === undefined
        ? null
        : { limits: { previewTunnel: options.policyPreviewTunnel } },
    environment: {
      capabilities: options.previewArtifactResolve ? { previewArtifactResolve: true } : {},
    },
  } as Parameters<typeof resolveArtifactOpenStrategy>[0]["serverConfig"];
}

function makeSnapshot(url: string): PreviewSessionSnapshot {
  return {
    threadId: PARENT_THREAD_ID,
    tabId: "tab-1",
    navStatus: { _tag: "Loading", url, title: "" },
    canGoBack: false,
    canGoForward: false,
    runtime: "server",
    updatedAt: "2026-12-09T00:00:00.000Z",
  };
}

describe("resolveArtifactOpenStrategy", () => {
  it("uses direct resolve on servers with previewArtifactResolve when tunnel access is available", () => {
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: makeServerConfig({ previewArtifactResolve: true }),
        hasTerminalOperateScope: true,
        hasTicketedAuth: true,
      }),
    ).toBe("device-resolve");
  });

  it("opens on device via preview.open on older servers without previewArtifactResolve", () => {
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: makeServerConfig({ previewArtifactResolve: false }),
        hasTerminalOperateScope: true,
        hasTicketedAuth: true,
      }),
    ).toBe("device-via-open");
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: null,
        hasTerminalOperateScope: true,
        hasTicketedAuth: true,
      }),
    ).toBe("device-via-open");
  });

  it("falls back to streamed browser when preview tunnel is disabled, blocked by policy, or unpermitted", () => {
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: makeServerConfig({
          enablePreviewTunnel: false,
          previewArtifactResolve: true,
        }),
        hasTerminalOperateScope: true,
        hasTicketedAuth: true,
      }),
    ).toBe("streamed-browser");
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: makeServerConfig({
          policyPreviewTunnel: false,
          previewArtifactResolve: true,
        }),
        hasTerminalOperateScope: true,
        hasTicketedAuth: true,
      }),
    ).toBe("streamed-browser");
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: makeServerConfig({ previewArtifactResolve: true }),
        hasTerminalOperateScope: false,
        hasTicketedAuth: true,
      }),
    ).toBe("streamed-browser");
    expect(
      resolveArtifactOpenStrategy({
        serverConfig: makeServerConfig({ previewArtifactResolve: true }),
        hasTerminalOperateScope: true,
        hasTicketedAuth: false,
      }),
    ).toBe("streamed-browser");
  });
});

describe("shouldAutoFallbackArtifactToStreamedBrowser", () => {
  it("triggers automatic fallback when the device or server cannot tunnel or refuses the tunnel", () => {
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({
        tunnelOff: false,
        unsupported: false,
        outdated: false,
        disconnected: false,
      }),
    ).toBe(false);
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({
        tunnelOff: true,
        unsupported: false,
        outdated: false,
        disconnected: false,
      }),
    ).toBe(true);
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({
        tunnelOff: false,
        unsupported: true,
        outdated: false,
        disconnected: false,
      }),
    ).toBe(true);
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({
        tunnelOff: false,
        unsupported: false,
        outdated: true,
        disconnected: false,
      }),
    ).toBe(true);
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({
        tunnelOff: false,
        unsupported: false,
        outdated: false,
        disconnected: true,
      }),
    ).toBe(true);
  });
});

describe("openArtifactOnMobile", () => {
  it("resolves directly, carries the artifact ref, and opens full-screen from inspector-hosted threads", async () => {
    const resolveArtifact = vi.fn(async () =>
      AsyncResult.success({ url: "http://127.0.0.1:41234/a/art_0123456789" }),
    );
    const openPreview = vi.fn(async () =>
      AsyncResult.success(makeSnapshot("http://127.0.0.1:41234/a/art_0123456789")),
    );
    const openLocalPreview = vi.fn();
    const openLocalPreviewFullScreen = vi.fn();
    const openBrowserPreview = vi.fn();
    const onBeforeNavigate = vi.fn();
    const expectedArtifact = {
      panelThreadId: PARENT_THREAD_ID,
      artifactThreadId: SIDE_THREAD_ID,
      artifactItemId: ITEM_ID,
    };

    const ok = await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: SIDE_THREAD_ID, itemId: ITEM_ID },
      inInspector: false,
      strategy: "device-resolve",
      resolveArtifact,
      openPreview,
      openLocalPreview,
      openLocalPreviewFullScreen,
      openBrowserPreview,
      onBeforeNavigate,
    });

    expect(ok).toBe(true);
    expect(resolveArtifact).toHaveBeenCalledWith({
      environmentId: ENV_ID,
      input: {
        threadId: PARENT_THREAD_ID,
        artifactThreadId: SIDE_THREAD_ID,
        artifactItemId: ITEM_ID,
      },
    });
    expect(openPreview).not.toHaveBeenCalled();
    expect(onBeforeNavigate).toHaveBeenCalledTimes(1);
    expect(openLocalPreview).toHaveBeenCalledWith(
      { environmentId: ENV_ID, threadId: SIDE_THREAD_ID },
      "http://127.0.0.1:41234/a/art_0123456789",
      expectedArtifact,
    );
    expect(openLocalPreviewFullScreen).not.toHaveBeenCalled();
    expect(openBrowserPreview).not.toHaveBeenCalled();

    const fromInspector = await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: SIDE_THREAD_ID, itemId: ITEM_ID },
      inInspector: true,
      strategy: "device-resolve",
      resolveArtifact,
      openPreview,
      openLocalPreview,
      openLocalPreviewFullScreen,
      openBrowserPreview,
    });

    expect(fromInspector).toBe(true);
    expect(openLocalPreviewFullScreen).toHaveBeenCalledWith({
      environmentId: ENV_ID,
      url: "http://127.0.0.1:41234/a/art_0123456789",
      artifact: expectedArtifact,
    });
  });

  it("opens on device from preview.open on older servers and falls back to streamed browser if non-loopback", async () => {
    const openLocalPreview = vi.fn();
    const openLocalPreviewFullScreen = vi.fn();
    const openBrowserPreview = vi.fn();

    const openedLoopback = await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: PARENT_THREAD_ID, itemId: ITEM_ID },
      inInspector: false,
      strategy: "device-via-open",
      resolveArtifact: vi.fn(),
      openPreview: vi.fn(async () =>
        AsyncResult.success(makeSnapshot("http://127.0.0.1:41234/a/art_0123456789")),
      ),
      openLocalPreview,
      openLocalPreviewFullScreen,
      openBrowserPreview,
    });

    expect(openedLoopback).toBe(true);
    expect(openLocalPreview).toHaveBeenCalledWith(
      { environmentId: ENV_ID, threadId: PARENT_THREAD_ID },
      "http://127.0.0.1:41234/a/art_0123456789",
      {
        panelThreadId: PARENT_THREAD_ID,
        artifactThreadId: PARENT_THREAD_ID,
        artifactItemId: ITEM_ID,
      },
    );
    expect(openBrowserPreview).not.toHaveBeenCalled();

    const openedRemote = await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: PARENT_THREAD_ID, itemId: ITEM_ID },
      inInspector: false,
      strategy: "device-via-open",
      resolveArtifact: vi.fn(),
      openPreview: vi.fn(async () =>
        AsyncResult.success(makeSnapshot("https://example.com/a/art_0123456789")),
      ),
      openLocalPreview,
      openLocalPreviewFullScreen,
      openBrowserPreview,
    });

    expect(openedRemote).toBe(true);
    expect(openBrowserPreview).toHaveBeenCalledWith({
      environmentId: ENV_ID,
      threadId: PARENT_THREAD_ID,
      tabId: "tab-1",
    });
  });

  it("opens streamed browser when strategy is streamed-browser and reports failures cleanly", async () => {
    const openLocalPreview = vi.fn();
    const openLocalPreviewFullScreen = vi.fn();
    const openBrowserPreview = vi.fn();

    const streamed = await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: PARENT_THREAD_ID, itemId: ITEM_ID },
      inInspector: false,
      strategy: "streamed-browser",
      resolveArtifact: vi.fn(),
      openPreview: vi.fn(async () =>
        AsyncResult.success(makeSnapshot("http://127.0.0.1:41234/a/art_0123456789")),
      ),
      openLocalPreview,
      openLocalPreviewFullScreen,
      openBrowserPreview,
    });

    expect(streamed).toBe(true);
    expect(openLocalPreview).not.toHaveBeenCalled();
    expect(openBrowserPreview).toHaveBeenCalledWith({
      environmentId: ENV_ID,
      threadId: PARENT_THREAD_ID,
      tabId: "tab-1",
    });

    const failed = await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: PARENT_THREAD_ID, itemId: ITEM_ID },
      inInspector: false,
      strategy: "device-resolve",
      resolveArtifact: vi.fn(async () =>
        AsyncResult.failure<PreviewResolveArtifactResult, string>(Cause.fail("unavailable")),
      ),
      openPreview: vi.fn(),
      openLocalPreview,
      openLocalPreviewFullScreen,
      openBrowserPreview,
    });

    expect(failed).toBe(false);
  });
});
