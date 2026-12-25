/**
 * [INPUT]: Simulated environment configs, permissions, inspector state, and preview RPC responses.
 * [OUTPUT]: Unit coverage for mobile links, on-device strategy, card retargeting, inspector routing, and tunnel fallback decisions.
 * [POS]: Guards direct on-device artifact opening, inspector preservation, and streamed-browser fallback rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactLinkTarget } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  parseOpenArtifactLink,
  type PreviewResolveArtifactResult,
} from "@t3tools/contracts/bottega";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it, vi } from "vite-plus/test";
import { mergeInspectorLiveSelection } from "../workspace/inspector/threadInspectorOverview.logic";
import {
  createRecentCards,
  artifactRefForBrowserTab,
  openArtifactOnMobile,
  resolveArtifactOpenStrategy,
  resolveThreadBrowserTabOpenTarget,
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

function makeSnapshot(
  url: string,
  overrides: Partial<PreviewSessionSnapshot> = {},
): PreviewSessionSnapshot {
  return {
    threadId: PARENT_THREAD_ID,
    tabId: "tab-1",
    navStatus: { _tag: "Loading", url, title: "" },
    canGoBack: false,
    canGoForward: false,
    runtime: "server",
    updatedAt: "2026-12-09T00:00:00.000Z",
    ...overrides,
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
  const url = "http://127.0.0.1:41234/a/art_0123456789";
  const local = { url, tunnelOff: false, unsupported: false, failure: null };
  it("switches when the device or host cannot tunnel", () => {
    expect(shouldAutoFallbackArtifactToStreamedBrowser(local)).toBe(false);
    expect(shouldAutoFallbackArtifactToStreamedBrowser({ ...local, tunnelOff: true })).toBe(true);
    expect(shouldAutoFallbackArtifactToStreamedBrowser({ ...local, unsupported: true })).toBe(true);
  });

  it("only recovers a failure of the same artifact and respects a refused port", () => {
    const recover = (
      failure: { url: string; cause?: "port" | "environment" | "outdated" },
      entry = url,
    ) => shouldAutoFallbackArtifactToStreamedBrowser({ ...local, url: entry, failure });
    expect(recover({ url: "http://localhost:41234/a/art_0123456789" })).toBe(true);
    expect(recover({ url, cause: "outdated" })).toBe(true);
    expect(recover({ url, cause: "environment" })).toBe(true);
    expect(recover({ url, cause: "port" })).toBe(false);
    expect(recover({ url: "https://example.com/article" })).toBe(false);
    expect(recover({ url: "http://localhost:41234/a/art_other" })).toBe(false);
    expect(recover({ url: "http://localhost:8000/a/art_0123456789", cause: "environment" })).toBe(
      false,
    );
    expect(recover({ url: "https://localhost:41234/a/art_0123456789", cause: "outdated" })).toBe(
      false,
    );

    const report = `${url}?document=one`;
    expect(recover({ url: `${url}?document=two` }, report)).toBe(false);
    expect(recover({ url: report.replace("127.0.0.1", "localhost") }, report)).toBe(true);

    const moved = mergeInspectorLiveSelection(
      {
        type: "localPreview",
        environmentId: ENV_ID,
        threadId: PARENT_THREAD_ID,
        url,
        artifact: {
          panelThreadId: PARENT_THREAD_ID,
          artifactThreadId: SIDE_THREAD_ID,
          artifactItemId: ITEM_ID,
        },
      },
      "http://localhost:41234/other",
    );
    const next = mergeInspectorLiveSelection(moved, "http://localhost:8100/report");
    if (next?.type !== "localPreview" || !next.url) throw new Error("Missing handed-off page");
    expect(next.artifact?.entryUrl).toBe(url);
    const page = { ...local, url: next.url, artifact: next.artifact };
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({ ...page, failure: { url: page.url } }),
    ).toBe(false);
    expect(
      shouldAutoFallbackArtifactToStreamedBrowser({
        ...page,
        failure: { url: page.url, cause: "environment" },
      }),
    ).toBe(false);
  });
});

describe("openArtifactOnMobile", () => {
  it("uses the host's current port for an older chat link without a visible card", async () => {
    const id = parseOpenArtifactLink("http://127.0.0.1:41001/a/art_0123456789");
    if (!id) throw new Error("Expected a legacy artifact link");
    const { itemId } = artifactLinkTarget([], id);
    const url = "http://127.0.0.1:41002/a/art_0123456789";
    const resolveArtifact = vi.fn(async () => AsyncResult.success({ url }));
    const openLocalPreview = vi.fn();
    const openBrowserPreview = vi.fn();
    await openArtifactOnMobile({
      environmentId: ENV_ID,
      panelThreadId: PARENT_THREAD_ID,
      source: { threadId: SIDE_THREAD_ID, itemId },
      inInspector: false,
      strategy: "device-resolve",
      resolveArtifact,
      openPreview: vi.fn(),
      openLocalPreview,
      openLocalPreviewFullScreen: vi.fn(),
      openBrowserPreview,
    });
    expect(resolveArtifact).toHaveBeenCalledWith({
      environmentId: ENV_ID,
      input: {
        threadId: PARENT_THREAD_ID,
        artifactThreadId: SIDE_THREAD_ID,
        artifactItemId: itemId,
      },
    });
    expect(openLocalPreview).toHaveBeenCalledWith(
      { environmentId: ENV_ID, threadId: SIDE_THREAD_ID },
      url,
      expect.objectContaining({ artifactItemId: itemId }),
    );
    expect(openBrowserPreview).not.toHaveBeenCalled();
  });

  it("follows a changed card target only while its cached preview is still selected", async () => {
    const url = "http://127.0.0.1:41234/a/art_0123456789";
    const replacement = "http://127.0.0.1:41234/a/art_9876543210";
    const beforeNavigate = vi.fn();
    let visible: string | null = null;
    const cards = createRecentCards(
      (_, target) => target,
      (target) => {
        visible = "cached " + target;
        return () => {
          if (visible !== "cached " + target) return false;
          visible = null;
          return true;
        };
      },
    );
    const open = (
      resolveArtifact: () => Promise<AsyncResult.Success<PreviewResolveArtifactResult, never>>,
    ) =>
      openArtifactOnMobile({
        environmentId: ENV_ID,
        panelThreadId: PARENT_THREAD_ID,
        source: { threadId: SIDE_THREAD_ID, itemId: ITEM_ID },
        inInspector: false,
        strategy: "device-resolve",
        recentCards: cards,
        resolveArtifact,
        openPreview: vi.fn(),
        onBeforeNavigate: beforeNavigate,
        openLocalPreview: (_, target) => {
          visible = target;
        },
        openLocalPreviewFullScreen: vi.fn(),
        openBrowserPreview: vi.fn(),
      });
    await open(async () => AsyncResult.success({ url }));
    expect(visible).toBe(url);
    const first = Promise.withResolvers<AsyncResult.Success<PreviewResolveArtifactResult, never>>();
    const opening = open(() => first.promise);
    expect(visible).toBe("cached " + url);
    first.resolve(AsyncResult.success({ url: replacement }));
    await opening;
    expect(visible).toBe(replacement);
    expect(beforeNavigate).toHaveBeenCalledTimes(2);

    const second =
      Promise.withResolvers<AsyncResult.Success<PreviewResolveArtifactResult, never>>();
    const reopening = open(() => second.promise);
    expect(visible).toBe("cached " + replacement);
    visible = "next";
    second.resolve(AsyncResult.success({ url }));
    await reopening;
    expect(visible).toBe("next");

    await open(async () => AsyncResult.success({ url }));
    const denied =
      Promise.withResolvers<AsyncResult.Success<PreviewResolveArtifactResult, never>>();
    const pending = open(() => denied.promise);
    expect(visible).toBe("cached " + url);
    visible = "next";
    denied.reject(new Error("Access revoked"));
    await pending;
    expect(visible).toBe("next");
  });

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

describe("resolveThreadBrowserTabOpenTarget", () => {
  it("routes Open Artifact server tabs to local preview with artifact metadata when tunneling is enabled", () => {
    const olderRegular = makeSnapshot("https://example.com", {
      tabId: "tab-web",
      updatedAt: "2026-12-09T00:00:00.000Z",
    });
    const latestArtifact = makeSnapshot("http://127.0.0.1:41234/a/art_0123456789", {
      tabId: "tab-art",
      artifactItemId: ITEM_ID,
      artifactThreadId: SIDE_THREAD_ID,
      updatedAt: "2026-12-09T00:01:00.000Z",
    });

    expect(
      resolveThreadBrowserTabOpenTarget({
        panelThreadId: PARENT_THREAD_ID,
        tabs: [olderRegular, latestArtifact],
        strategy: "device-resolve",
      }),
    ).toEqual({
      kind: "localPreview",
      url: "http://127.0.0.1:41234/a/art_0123456789",
      artifact: {
        panelThreadId: PARENT_THREAD_ID,
        artifactThreadId: SIDE_THREAD_ID,
        artifactItemId: ITEM_ID,
      },
    });

    // Respects explicit tabId even when a newer artifact tab exists.
    expect(
      resolveThreadBrowserTabOpenTarget({
        panelThreadId: PARENT_THREAD_ID,
        tabs: [olderRegular, latestArtifact],
        tabId: "tab-web",
        strategy: "device-resolve",
      }),
    ).toEqual({
      kind: "streamedBrowser",
      tabId: "tab-web",
    });
  });

  it("falls back to streamed browser when tunneling is disabled, tab is not an artifact, or URL is not loopback", () => {
    const artifactTab = makeSnapshot("http://127.0.0.1:41234/a/art_0123456789", {
      tabId: "tab-art",
      artifactItemId: ITEM_ID,
    });
    const idleArtifactTab = makeSnapshot("http://127.0.0.1:41234/a/art_0123456789", {
      tabId: "tab-idle",
      artifactItemId: ITEM_ID,
      navStatus: { _tag: "Idle" },
    });
    const loopbackRegularTab = makeSnapshot("http://127.0.0.1:5173/", {
      tabId: "tab-dev",
    });

    expect(
      resolveThreadBrowserTabOpenTarget({
        panelThreadId: PARENT_THREAD_ID,
        tabs: [artifactTab],
        strategy: "streamed-browser",
      }),
    ).toEqual({ kind: "streamedBrowser", tabId: "tab-art" });

    expect(
      resolveThreadBrowserTabOpenTarget({
        panelThreadId: PARENT_THREAD_ID,
        tabs: [idleArtifactTab],
        strategy: "device-resolve",
      }),
    ).toEqual({ kind: "streamedBrowser", tabId: "tab-idle" });

    expect(
      resolveThreadBrowserTabOpenTarget({
        panelThreadId: PARENT_THREAD_ID,
        tabs: [loopbackRegularTab],
        strategy: "device-resolve",
      }),
    ).toEqual({ kind: "streamedBrowser", tabId: "tab-dev" });

    expect(artifactRefForBrowserTab(PARENT_THREAD_ID, loopbackRegularTab)).toBeUndefined();
    expect(artifactRefForBrowserTab(PARENT_THREAD_ID, artifactTab)).toEqual({
      panelThreadId: PARENT_THREAD_ID,
      artifactThreadId: PARENT_THREAD_ID,
      artifactItemId: ITEM_ID,
    });
  });
});
