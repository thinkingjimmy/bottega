/**
 * [INPUT]: useArtifactWebviewBridge mounted with an asynchronously attached webview element and Desktop IPC mocks.
 * [OUTPUT]: Regression test verifying initial Space toolbar bridge sync before and after webview attachment.
 * [POS]: Prevents the Desktop Electron race where config loads after the first render and skips initial Space toolbar injection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId } from "@t3tools/contracts/bottega";
import type {
  DesktopPreviewArtifactBridgeConfig,
  DesktopPreviewArtifactBridgeEvent,
} from "@t3tools/contracts/ipc";
import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { applyPreviewServerSnapshot, resetPreviewStateForTests } from "~/previewStateStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render, stubGlobal } from "../../../test/render";
import { ToastProvider } from "../../components/ui/toast";
import {
  clearThreadArtifactToolbarConfig,
  setSpaceArtifactBridgeState,
  useArtifactWebviewBridge,
  useMultiColumnArtifactToolbarSync,
  type SpaceDesktopToolbarDragRegionDetail,
  type SpaceDesktopToolbarErrorDetail,
  type SpaceDesktopToolbarReadyDetail,
} from "./artifactWebviewBridge";
import {
  MultiColumnArtifactCardContext,
  type MultiColumnArtifactHeaderInsets,
} from "./artifactCardContext";

const envId = EnvironmentId.make("env-bridge-1");
const artifactId = OpenArtifactId.make("art_bridge1234567");
const threadRef = scopeThreadRef(envId, ThreadId.make(`space-artifact-${artifactId}`));
const tabId = "tab-space-bridge-1";
const runtimeTabId = "runtime-space-bridge-1";

function BridgeHarness() {
  const [webviewReady, setWebviewReady] = useState(false);
  const webviewRef = useRef<HTMLDivElement | null>(null);
  useArtifactWebviewBridge({
    webviewRef,
    webviewReady,
    threadRef,
    tabId,
    runtimeTabId,
    webviewGeneration: 0,
  });
  return (
    <div>
      <button type="button" onClick={() => setWebviewReady(true)}>
        Attach webview
      </button>
      {webviewReady ? <div ref={webviewRef} data-testid="fake-webview" /> : null}
    </div>
  );
}

it("syncs Space toolbar config before webview mount and re-syncs on dom-ready after async attachment", async () => {
  const setArtifactBridge = vi.fn(
    async (_tabId: string, _config: DesktopPreviewArtifactBridgeConfig | null) => {},
  );
  using _desktopBridge = stubGlobal("desktopBridge", {
    preview: {
      setArtifactBridge,
      onArtifactBridgeEvent: () => () => {},
    },
  });
  using _cleanup = {
    [Symbol.dispose]() {
      setSpaceArtifactBridgeState(artifactId, null);
      resetPreviewStateForTests();
    },
  };

  applyPreviewServerSnapshot(threadRef, {
    threadId: threadRef.threadId,
    tabId,
    navStatus: {
      _tag: "Success",
      url: `http://127.0.0.1:41234/a/${artifactId}`,
      title: "Deck",
    },
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" },
    runtime: "desktop",
    headless: false,
    reveal: false,
    artifactItemId: TurnItemId.make(`space-artifact-${artifactId}`),
    updatedAt: "2026-12-15T00:00:00.000Z",
  });

  setSpaceArtifactBridgeState(artifactId, {
    threadState: "none",
    spaceToolbar: {
      showBack: true,
      showMore: true,
      pinned: false,
      insetLeft: 0,
      insetRight: 0,
      toolbarHeight: 42,
      labels: {
        back: "Space",
        backAriaLabel: "Back to Space",
        more: "More options",
        addToSidebar: "Add to sidebar",
        removeFromSidebar: "Remove from sidebar",
        rename: "Rename",
        delete: "Delete",
      },
    },
  });

  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <BridgeHarness />
    </RegistryContext.Provider>,
  );

  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenCalledWith(
      runtimeTabId,
      expect.objectContaining({
        mode: "space",
        artifactId,
        shellOrigin: "http://127.0.0.1:41234",
        spaceToolbar: expect.objectContaining({ showBack: true, showMore: true }),
      }),
    );
  });

  setArtifactBridge.mockClear();

  await screen.getByRole("button", { name: "Attach webview" }).click();
  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenCalledTimes(1);
  });

  const fakeWebview = document.querySelector('[data-testid="fake-webview"]');
  expect(fakeWebview).not.toBeNull();
  fakeWebview!.dispatchEvent(new Event("dom-ready"));

  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenCalledTimes(2);
  });
});

it("omits spaceToolbar from Desktop bridge config for server-owned preview tabs", async () => {
  const setArtifactBridge = vi.fn(
    async (_tabId: string, _config: DesktopPreviewArtifactBridgeConfig | null) => {},
  );
  using _desktopBridge = stubGlobal("desktopBridge", {
    preview: {
      setArtifactBridge,
      onArtifactBridgeEvent: () => () => {},
    },
  });
  using _cleanup = {
    [Symbol.dispose]() {
      setSpaceArtifactBridgeState(artifactId, null);
      resetPreviewStateForTests();
    },
  };

  applyPreviewServerSnapshot(threadRef, {
    threadId: threadRef.threadId,
    tabId,
    navStatus: {
      _tag: "Success",
      url: `http://127.0.0.1:41234/a/${artifactId}`,
      title: "Deck",
    },
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" },
    runtime: "server",
    headless: false,
    reveal: false,
    artifactItemId: TurnItemId.make(`space-artifact-${artifactId}`),
    updatedAt: "2026-12-15T00:00:00.000Z",
  });

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <BridgeHarness />
    </RegistryContext.Provider>,
  );

  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenCalledTimes(1);
  });
  const config = setArtifactBridge.mock.calls[0]?.[1];
  expect(config).toBeDefined();
  expect("spaceToolbar" in (config ?? {})).toBe(false);
});

it("forwards space_toolbar_drag_region bridge events for both desktop- and server-owned Electron webviews", async () => {
  let bridgeListener: ((event: DesktopPreviewArtifactBridgeEvent) => void) | null = null;
  using _desktopBridge = stubGlobal("desktopBridge", {
    preview: {
      setArtifactBridge: vi.fn(async () => {}),
      onArtifactBridgeEvent: (listener: (event: DesktopPreviewArtifactBridgeEvent) => void) => {
        bridgeListener = listener;
        return () => {
          bridgeListener = null;
        };
      },
    },
  });
  using _cleanup = {
    [Symbol.dispose]() {
      setSpaceArtifactBridgeState(artifactId, null);
      resetPreviewStateForTests();
    },
  };

  applyPreviewServerSnapshot(threadRef, {
    threadId: threadRef.threadId,
    tabId,
    navStatus: {
      _tag: "Success",
      url: `http://127.0.0.1:41234/a/${artifactId}`,
      title: "Deck",
    },
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" },
    runtime: "server",
    headless: false,
    reveal: false,
    artifactItemId: TurnItemId.make(`space-artifact-${artifactId}`),
    updatedAt: "2026-12-15T00:00:00.000Z",
  });

  const received: SpaceDesktopToolbarDragRegionDetail[] = [];
  const receivedReady: SpaceDesktopToolbarReadyDetail[] = [];
  const receivedError: SpaceDesktopToolbarErrorDetail[] = [];
  const onDragRegion = (event: Event) => {
    received.push((event as CustomEvent<SpaceDesktopToolbarDragRegionDetail>).detail);
  };
  const onToolbarReady = (event: Event) => {
    receivedReady.push((event as CustomEvent<SpaceDesktopToolbarReadyDetail>).detail);
  };
  const onToolbarError = (event: Event) => {
    receivedError.push((event as CustomEvent<SpaceDesktopToolbarErrorDetail>).detail);
  };
  window.addEventListener("bottega:space-toolbar-drag-region", onDragRegion);
  window.addEventListener("bottega:space-toolbar-ready", onToolbarReady);
  window.addEventListener("bottega:space-toolbar-error", onToolbarError);
  using _removeListener = {
    [Symbol.dispose]() {
      window.removeEventListener("bottega:space-toolbar-drag-region", onDragRegion);
      window.removeEventListener("bottega:space-toolbar-ready", onToolbarReady);
      window.removeEventListener("bottega:space-toolbar-error", onToolbarError);
    },
  };

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <BridgeHarness />
    </RegistryContext.Provider>,
  );

  await vi.waitFor(() => {
    expect(bridgeListener).not.toBeNull();
  });

  bridgeListener!({
    tabId: runtimeTabId,
    kind: "space_toolbar_drag_region",
    artifactId,
    dragRegion: { leftRatio: 0.3, widthRatio: 0.48 },
  });
  bridgeListener!({
    tabId: runtimeTabId,
    kind: "space_toolbar_drag_region",
    artifactId,
    dragRegion: null,
  });
  bridgeListener!({
    tabId: runtimeTabId,
    kind: "space_toolbar_ready",
    artifactId,
  });
  bridgeListener!({
    tabId: runtimeTabId,
    kind: "space_toolbar_error",
    artifactId,
  });

  expect(received).toEqual([
    {
      artifactId,
      tabId,
      dragRegion: { leftRatio: 0.3, widthRatio: 0.48 },
    },
    {
      artifactId,
      tabId,
      dragRegion: null,
    },
  ]);
  expect(receivedReady).toEqual([{ artifactId, tabId }]);
  expect(receivedError).toEqual([{ artifactId, tabId }]);
});

it("syncs merged Multi-column thread artifact insets to Desktop bridge and clears them when leaving merged mode", async () => {
  const threadOnlyRef = scopeThreadRef(envId, ThreadId.make("thread-merged-artifact"));
  const threadTabId = "tab-thread-artifact-1";
  const threadRuntimeTabId = "runtime-thread-artifact-1";
  const setArtifactBridge = vi.fn(
    async (_tabId: string, _config: DesktopPreviewArtifactBridgeConfig | null) => {},
  );
  using _desktopBridge = stubGlobal("desktopBridge", {
    preview: {
      setArtifactBridge,
      onArtifactBridgeEvent: () => () => {},
    },
  });
  using _cleanup = {
    [Symbol.dispose]() {
      clearThreadArtifactToolbarConfig(threadRuntimeTabId);
      resetPreviewStateForTests();
    },
  };

  const snapshot = {
    threadId: threadOnlyRef.threadId,
    tabId: threadTabId,
    navStatus: {
      _tag: "Success" as const,
      url: `http://127.0.0.1:41234/a/${artifactId}`,
      title: "Design Deck",
    },
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" as const },
    runtime: "desktop" as const,
    headless: false,
    reveal: false,
    artifactItemId: TurnItemId.make("item-artifact-1"),
    updatedAt: "2026-12-15T00:00:00.000Z",
  };
  applyPreviewServerSnapshot(threadOnlyRef, snapshot);

  function ThreadArtifactHarness({
    insets,
  }: {
    readonly insets: MultiColumnArtifactHeaderInsets | null;
  }) {
    const webviewRef = useRef<HTMLDivElement | null>(null);
    useArtifactWebviewBridge({
      webviewRef,
      webviewReady: true,
      threadRef: threadOnlyRef,
      tabId: threadTabId,
      runtimeTabId: threadRuntimeTabId,
      webviewGeneration: 0,
    });
    useMultiColumnArtifactToolbarSync({
      threadRef: threadOnlyRef,
      runtimeTabId: threadRuntimeTabId,
      tabId: threadTabId,
      snapshot,
      viewport: snapshot.viewport,
      canControlServerToolbar: false,
      streamSettled: true,
    });
    return <div ref={webviewRef} data-has-insets={insets ? "true" : "false"} />;
  }

  const renderHarness = (insets: MultiColumnArtifactHeaderInsets | null) => (
    <RegistryContext.Provider value={appAtomRegistry}>
      <MultiColumnArtifactCardContext.Provider value={insets ? { insets } : null}>
        <ThreadArtifactHarness insets={insets} />
      </MultiColumnArtifactCardContext.Provider>
    </RegistryContext.Provider>
  );

  await using screen = await render(
    renderHarness({ insetLeft: 30, insetRight: 60, toolbarHeight: 40 }),
  );

  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenLastCalledWith(
      threadRuntimeTabId,
      expect.objectContaining({
        mode: "thread",
        shellOrigin: "http://127.0.0.1:41234",
        spaceToolbar: expect.objectContaining({
          showBack: false,
          showMore: false,
          insetLeft: 30,
          insetRight: 60,
          toolbarHeight: 40,
          headerStage: "full",
          cardFocused: true,
          cardHeaderHovered: false,
        }),
      }),
    );
  });
  const initialCall = setArtifactBridge.mock.calls.at(-1)?.[1];
  expect(initialCall?.spaceToolbar?.labels.closeCard).toBeUndefined();

  await screen.rerender(renderHarness({ insetLeft: 30, insetRight: 36, toolbarHeight: 40 }));

  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenLastCalledWith(
      threadRuntimeTabId,
      expect.objectContaining({
        mode: "thread",
        spaceToolbar: expect.objectContaining({
          showBack: false,
          showMore: false,
          insetLeft: 30,
          insetRight: 36,
          toolbarHeight: 40,
        }),
      }),
    );
  });

  await screen.rerender(renderHarness(null));

  await vi.waitFor(() => {
    expect(setArtifactBridge).toHaveBeenLastCalledWith(
      threadRuntimeTabId,
      expect.objectContaining({
        mode: "thread",
        spaceToolbar: null,
      }),
    );
  });
});

it("shows the linked-conversation settled toast when a Desktop active thread tab receives settled_send_blocked", async () => {
  const activeThreadRef = scopeThreadRef(envId, ThreadId.make("thread-active-viewer"));
  const viewerTabId = "tab-active-viewer-1";
  const viewerRuntimeTabId = "runtime-active-viewer-1";
  let bridgeListener: ((event: DesktopPreviewArtifactBridgeEvent) => void) | null = null;
  using _desktopBridge = stubGlobal("desktopBridge", {
    preview: {
      setArtifactBridge: vi.fn(async () => {}),
      onArtifactBridgeEvent: (listener: (event: DesktopPreviewArtifactBridgeEvent) => void) => {
        bridgeListener = listener;
        return () => {
          bridgeListener = null;
        };
      },
    },
  });
  using _cleanup = {
    [Symbol.dispose]() {
      resetPreviewStateForTests();
    },
  };

  applyPreviewServerSnapshot(activeThreadRef, {
    threadId: activeThreadRef.threadId,
    tabId: viewerTabId,
    navStatus: {
      _tag: "Success",
      url: `http://127.0.0.1:41234/a/${artifactId}`,
      title: "Cross-thread Deck",
    },
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" },
    runtime: "desktop",
    headless: false,
    reveal: false,
    artifactItemId: TurnItemId.make("item-cross-thread-artifact"),
    updatedAt: "2026-12-15T00:00:00.000Z",
  });

  function ViewerBridgeHarness() {
    const webviewRef = useRef<HTMLDivElement | null>(null);
    useArtifactWebviewBridge({
      webviewRef,
      webviewReady: true,
      threadRef: activeThreadRef,
      tabId: viewerTabId,
      runtimeTabId: viewerRuntimeTabId,
      webviewGeneration: 0,
    });
    return <div ref={webviewRef} />;
  }

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <ToastProvider>
        <ViewerBridgeHarness />
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await vi.waitFor(() => {
    expect(bridgeListener).not.toBeNull();
  });

  bridgeListener!({
    tabId: viewerRuntimeTabId,
    kind: "settled_send_blocked",
    artifactId: null,
  });

  await expect
    .element(
      page.getByText(
        "The linked conversation for this artifact is settled. Unsettle it to send to agent.",
      ),
    )
    .toBeVisible();
});

it("scopes Desktop thread_header_hover events by runtimeTabId across desktop and server runtimes when two environments share a local tab ID", async () => {
  const envA = EnvironmentId.make("env-header-hover-a");
  const envB = EnvironmentId.make("env-header-hover-b");
  const refA = scopeThreadRef(envA, ThreadId.make("thread-header-hover-a"));
  const refB = scopeThreadRef(envB, ThreadId.make("thread-header-hover-b"));
  const sharedLocalTabId = "tab_1";
  const runtimeTabIdA = "env-header-hover-a:tab_1";
  const runtimeTabIdB = "env-header-hover-b:tab_1";
  const listeners = new Set<(event: DesktopPreviewArtifactBridgeEvent) => void>();

  using _desktopBridge = stubGlobal("desktopBridge", {
    preview: {
      setArtifactBridge: vi.fn(async () => {}),
      onArtifactBridgeEvent: (listener: (event: DesktopPreviewArtifactBridgeEvent) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  });
  using _cleanup = {
    [Symbol.dispose]() {
      clearThreadArtifactToolbarConfig(runtimeTabIdA);
      clearThreadArtifactToolbarConfig(runtimeTabIdB);
      resetPreviewStateForTests();
    },
  };

  const makeSnap = (ref: typeof refA, runtime: "desktop" | "server") => ({
    threadId: ref.threadId,
    tabId: sharedLocalTabId,
    navStatus: {
      _tag: "Success" as const,
      url: `http://127.0.0.1:41234/a/${artifactId}`,
      title: "Deck",
    },
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" as const },
    runtime,
    headless: false,
    reveal: false,
    artifactItemId: TurnItemId.make("item-header-hover"),
    updatedAt: "2026-12-15T00:00:00.000Z",
  });
  const snapA = makeSnap(refA, "desktop");
  const snapB = makeSnap(refB, "server");
  applyPreviewServerSnapshot(refA, snapA);
  applyPreviewServerSnapshot(refB, snapB);

  const onHoverA = vi.fn();
  const onHoverB = vi.fn();
  const insets: MultiColumnArtifactHeaderInsets = {
    insetLeft: 30,
    insetRight: 60,
    toolbarHeight: 40,
  };

  function CardBridgePair(props: {
    readonly threadRef: typeof refA;
    readonly runtimeTabId: string;
    readonly snapshot: typeof snapA | typeof snapB;
  }) {
    const webviewRef = useRef<HTMLDivElement | null>(null);
    useArtifactWebviewBridge({
      webviewRef,
      webviewReady: true,
      threadRef: props.threadRef,
      tabId: sharedLocalTabId,
      runtimeTabId: props.runtimeTabId,
      webviewGeneration: 0,
    });
    useMultiColumnArtifactToolbarSync({
      threadRef: props.threadRef,
      runtimeTabId: props.runtimeTabId,
      tabId: sharedLocalTabId,
      snapshot: props.snapshot,
      viewport: { _tag: "fill" },
      canControlServerToolbar: false,
      streamSettled: true,
    });
    return <div ref={webviewRef} />;
  }

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <MultiColumnArtifactCardContext.Provider
        value={{ insets, focused: false, onGuestHeaderHoverChange: onHoverA }}
      >
        <CardBridgePair threadRef={refA} runtimeTabId={runtimeTabIdA} snapshot={snapA} />
      </MultiColumnArtifactCardContext.Provider>
      <MultiColumnArtifactCardContext.Provider
        value={{ insets, focused: false, onGuestHeaderHoverChange: onHoverB }}
      >
        <CardBridgePair threadRef={refB} runtimeTabId={runtimeTabIdB} snapshot={snapB} />
      </MultiColumnArtifactCardContext.Provider>
    </RegistryContext.Provider>,
  );

  await vi.waitFor(() => {
    expect(listeners.size).toBe(2);
  });

  for (const listener of listeners) {
    listener({
      tabId: runtimeTabIdA,
      kind: "thread_header_hover",
      artifactId,
      hovered: true,
    });
  }

  await vi.waitFor(() => {
    expect(onHoverA).toHaveBeenCalledWith(true);
  });
  expect(onHoverB).not.toHaveBeenCalled();

  // Also works for local nativeServerTab cards (snapshot.runtime === "server").
  for (const listener of listeners) {
    listener({
      tabId: runtimeTabIdB,
      kind: "thread_header_hover",
      artifactId,
      hovered: true,
    });
  }
  await vi.waitFor(() => {
    expect(onHoverB).toHaveBeenCalledWith(true);
  });
});
