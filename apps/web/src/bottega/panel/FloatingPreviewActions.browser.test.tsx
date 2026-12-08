/**
 * [INPUT]: FloatingPreviewActions, ThreadPreviewMiniPlayer, and mocked preview/device runtime surfaces.
 * [OUTPUT]: Browser tests verifying unified single-row alignment, drag/click isolation, and browser/artifact/device action sets.
 * [POS]: Component and integration browser tests for the Bottega floating preview action pill.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  EnvironmentId,
  FILL_PREVIEW_VIEWPORT,
  ThreadId,
  TurnItemId,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts";
import { Hand, PictureInPicture2 } from "lucide-react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { ChatCanvasContext } from "~/components/chat/ChatCanvasContext";
import { ThreadPreviewMiniPlayer } from "~/components/preview/ThreadPreviewMiniPlayer";
import {
  browserMiniPlayerSource,
  previewMiniPlayerSourceKey,
  usePreviewMiniPlayerStore,
  type PreviewMiniPlayerState,
} from "~/previewMiniPlayerStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { render } from "../../../test/render";
import { FloatingPreviewActionButton, FloatingPreviewActions } from "./FloatingPreviewActions";

const mocks = vi.hoisted(() => ({
  previewState: {
    serverEpoch: "epoch-1",
    sessions: {} as Record<string, PreviewSessionSnapshot>,
    desktopByTabId: {} as Record<string, { hasWebContents: boolean; pictureInPicture: boolean }>,
  },
  supportsServerPiP: true,
}));

vi.mock("~/previewStateStore", () => ({
  useThreadPreviewState: () => mocks.previewState,
}));

vi.mock("~/browser/BrowserSurfaceSlot", () => ({
  BrowserSurfaceSlot: () => <div data-testid="mock-browser-surface-slot" />,
}));

vi.mock("~/browser/ServerBrowserSurface", () => ({
  ServerBrowserSurface: () => <div data-testid="mock-server-browser-surface" />,
}));

vi.mock("~/browser/serverPictureInPicture", () => ({
  closeServerPictureInPicture: vi.fn(),
  openServerPictureInPicture: vi.fn(),
  serverPictureInPictureKey: (threadId: string, tabId: string) => `${threadId}:${tabId}`,
  supportsServerPictureInPicture: () => mocks.supportsServerPiP,
  useServerPictureInPictureKey: () => null,
}));

vi.mock("~/components/device/DeviceStreamView", () => ({
  DeviceStreamView: () => <div data-testid="mock-device-stream-view" />,
}));

vi.mock("~/state/device", () => ({
  useDeviceState: () => ({
    state: { devices: [], hosts: [], sessions: [] },
  }),
}));

vi.mock("~/state/environments", () => ({
  useEnvironmentHttpBaseUrl: () => "http://127.0.0.1:3773",
}));

const threadRef = {
  environmentId: EnvironmentId.make("env-1"),
  threadId: ThreadId.make("thread-1"),
};

function makeSnapshot(overrides: Partial<PreviewSessionSnapshot> = {}): PreviewSessionSnapshot {
  return {
    tabId: "tab-1",
    runtime: "desktop",
    viewport: FILL_PREVIEW_VIEWPORT,
    navStatus: { _tag: "Success", url: "https://example.com" },
    title: "Example",
    canGoBack: false,
    canGoForward: false,
    loading: false,
    reveal: true,
    updatedAt: "2026-12-08T00:00:00.000Z",
    ...overrides,
  } as PreviewSessionSnapshot;
}

function makeCanvasValue(miniPlayer: PreviewMiniPlayerState) {
  const frame =
    miniPlayer.source.kind === "browser"
      ? { x: 640, y: 420, width: 320, height: 200 }
      : { x: 800, y: 300, width: 148, height: 320 };
  return {
    container: { width: 1_000, height: 700 },
    lane: { padding: 48, minChatWidth: 640 },
    layout: {
      chat: { left: 48, width: 640, insetStart: 0, insetEnd: 0 },
      htmlPreview: { left: 48, width: 640 },
      frame,
      overlapsChat: false,
      overlapsDetailsCard: false,
    },
    previewKey: previewMiniPlayerSourceKey(miniPlayer.source),
    measureDetailsCard: () => {},
    detailsCardTopInset: 12,
    preferredDetailsCard: null,
    detailsCardPlacement: null,
  };
}

function setup() {
  mocks.previewState = {
    serverEpoch: "epoch-1",
    sessions: {},
    desktopByTabId: {},
  };
  mocks.supportsServerPiP = true;
  usePreviewMiniPlayerStore.setState({ byThreadKey: {} });
  useRightPanelStore.setState(useRightPanelStore.getInitialState(), true);
}

describe("FloatingPreviewActions", () => {
  it("aligns all actions inside one pill and isolates button clicks from drag gestures", async () => {
    const onRelease = vi.fn();
    const onPopOut = vi.fn();
    const onOpenInPanel = vi.fn();
    const onClose = vi.fn();
    const onDragPointerDown = vi.fn();

    await using screen = await render(
      <div className="relative h-[220px] w-[340px]">
        <FloatingPreviewActions
          inset={8}
          recording
          actions={
            <>
              <FloatingPreviewActionButton
                label="Release control"
                tooltip="Release control"
                onClick={onRelease}
              >
                <Hand aria-hidden />
              </FloatingPreviewActionButton>
              <FloatingPreviewActionButton
                label="Pop preview into separate window"
                tooltip="Pop into separate window"
                onClick={onPopOut}
              >
                <PictureInPicture2 aria-hidden />
              </FloatingPreviewActionButton>
            </>
          }
          onOpenInPanel={onOpenInPanel}
          onClose={onClose}
          onDragPointerDown={onDragPointerDown}
          onDragPointerMove={() => {}}
          onDragPointerUp={() => {}}
          onDragPointerCancel={() => {}}
          onDragLostPointerCapture={() => {}}
        />
      </div>,
      // Standalone toolbar geometry and pointer isolation need no router.
      { router: false },
    );

    const pill = screen.container.querySelector("[data-floating-preview-actions]");
    expect(pill).not.toBeNull();
    const pillRect = pill!.getBoundingClientRect();

    const buttons = [
      screen.getByRole("button", { name: "Release control" }).element(),
      screen.getByRole("button", { name: "Pop preview into separate window" }).element(),
      screen.getByRole("button", { name: "Open preview in right panel" }).element(),
      screen.getByRole("button", { name: "Close floating preview" }).element(),
    ];

    const firstRect = buttons[0]!.getBoundingClientRect();
    for (const button of buttons) {
      const rect = button.getBoundingClientRect();
      expect(pill!.contains(button)).toBe(true);
      expect(Math.abs(rect.top - firstRect.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(rect.height - firstRect.height)).toBeLessThanOrEqual(1);
      expect(rect.top).toBeGreaterThanOrEqual(pillRect.top);
      expect(rect.bottom).toBeLessThanOrEqual(pillRect.bottom);
    }

    await expect.element(screen.getByRole("status", { name: "Recording preview" })).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Open preview in right panel" }));
    await userEvent.click(screen.getByRole("button", { name: "Close floating preview" }));
    expect(onOpenInPanel).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDragPointerDown).not.toHaveBeenCalled();

    const dragHandle = screen.container.querySelector("[data-floating-preview-drag-handle]");
    expect(dragHandle).not.toBeNull();
    dragHandle!.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }),
    );
    expect(onDragPointerDown).toHaveBeenCalledTimes(1);
  });

  it("uses the same unified pill for browser, artifact, and device previews without a separate dot trigger", async () => {
    setup();
    mocks.previewState = {
      serverEpoch: "epoch-1",
      sessions: {
        "tab-1": makeSnapshot({ tabId: "tab-1" }),
        "tab-artifact": makeSnapshot({
          tabId: "tab-artifact",
          artifactItemId: TurnItemId.make("item-1"),
        }),
      },
      desktopByTabId: {
        "tab-1": { hasWebContents: true, pictureInPicture: false },
        "tab-artifact": { hasWebContents: true, pictureInPicture: false },
      },
    };

    const browserMiniPlayer: PreviewMiniPlayerState = {
      source: browserMiniPlayerSource("tab-1"),
      position: null,
      width: null,
    };
    usePreviewMiniPlayerStore.getState().open(threadRef, browserMiniPlayer.source);

    await using screen = await render(
      <div className="relative h-[700px] w-[1000px]">
        <ChatCanvasContext value={makeCanvasValue(browserMiniPlayer)}>
          <ThreadPreviewMiniPlayer threadRef={threadRef} miniPlayer={browserMiniPlayer} />
        </ChatCanvasContext>
      </div>,
      // Mini-player integration exercises store actions and layout without navigation.
      { router: false },
    );

    const browserPill = screen.container.querySelector("[data-floating-preview-actions]");
    expect(browserPill).not.toBeNull();
    await expect
      .element(screen.getByRole("button", { name: "Pop preview into separate window" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Open preview in right panel" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Close floating preview" }))
      .toBeVisible();
    expect(
      browserPill!.contains(
        screen.getByRole("button", { name: "Open preview in right panel" }).element(),
      ),
    ).toBe(true);

    // Open Artifact tabs omit the read-only separate-window action.
    const artifactMiniPlayer: PreviewMiniPlayerState = {
      source: browserMiniPlayerSource("tab-artifact"),
      position: null,
      width: null,
    };
    await screen.rerender(
      <div className="relative h-[700px] w-[1000px]">
        <ChatCanvasContext value={makeCanvasValue(artifactMiniPlayer)}>
          <ThreadPreviewMiniPlayer threadRef={threadRef} miniPlayer={artifactMiniPlayer} />
        </ChatCanvasContext>
      </div>,
    );
    expect(
      screen.container.querySelector('[aria-label="Pop preview into separate window"]'),
    ).toBeNull();
    await expect
      .element(screen.getByRole("button", { name: "Open preview in right panel" }))
      .toBeVisible();

    // Device previews use the same visible unified pill and fit comfortably in a portrait frame.
    const deviceMiniPlayer: PreviewMiniPlayerState = {
      source: {
        kind: "device",
        hostId: "local",
        deviceId: "iphone-18-pro",
        platform: "ios",
        name: "iPhone 18 Pro",
      },
      position: null,
      width: null,
    };
    usePreviewMiniPlayerStore.getState().open(threadRef, deviceMiniPlayer.source);
    await screen.rerender(
      <div className="relative h-[700px] w-[1000px]">
        <ChatCanvasContext value={makeCanvasValue(deviceMiniPlayer)}>
          <ThreadPreviewMiniPlayer threadRef={threadRef} miniPlayer={deviceMiniPlayer} />
        </ChatCanvasContext>
      </div>,
    );

    const devicePill = screen.container.querySelector("[data-floating-preview-actions]");
    expect(devicePill).not.toBeNull();
    expect(devicePill!.getBoundingClientRect().width).toBeLessThan(148);
    await expect
      .element(screen.getByRole("button", { name: "Open preview in right panel" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Close floating preview" }))
      .toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Open preview in right panel" }));
    expect(usePreviewMiniPlayerStore.getState().byThreadKey).toEqual({});
    const panelState = Object.values(useRightPanelStore.getState().byThreadKey)[0];
    expect(panelState?.isOpen).toBe(true);
    expect(panelState?.surfaces.some((surface) => surface.kind === "device")).toBe(true);
  });
});
