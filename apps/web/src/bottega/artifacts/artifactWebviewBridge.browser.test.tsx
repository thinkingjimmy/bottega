/**
 * [INPUT]: useArtifactWebviewBridge mounted with an asynchronously attached webview element and Desktop IPC mocks.
 * [OUTPUT]: Regression test verifying initial Space toolbar bridge sync before and after webview attachment.
 * [POS]: Prevents the Desktop Electron race where config loads after the first render and skips initial Space toolbar injection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  EnvironmentId,
  OpenArtifactId,
  ThreadId,
  TurnItemId,
  type DesktopPreviewArtifactBridgeConfig,
} from "@t3tools/contracts";
import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { applyPreviewServerSnapshot, resetPreviewStateForTests } from "~/previewStateStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render, stubGlobal } from "../../../test/render";
import { setSpaceArtifactBridgeState, useArtifactWebviewBridge } from "./artifactWebviewBridge";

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
