/**
 * [INPUT]: Synthetic Electron webContents with loopback Shell, direct child editor iframe, grandchild iframe, and external iframe.
 * [OUTPUT]: Verifies authenticated Desktop Open Artifact bridge injection, direct-child frame scoping, token/senderFrame verification, and request replay.
 * [POS]: Regression tests for Desktop Electron Open Artifact bridge security and replay.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { IpcMainEvent, WebContents } from "electron";
import { expect, it, vi } from "vite-plus/test";
import { PREVIEW_ARTIFACT_BRIDGE_EVENT_CHANNEL } from "../ipc/channels.ts";
import {
  applyDesktopArtifactBridgeToWebContents,
  createDesktopArtifactBridgeController,
  isDirectEditorFrameUrl,
  isLoopbackArtifactFrameUrl,
  isShellArtifactFrameUrl,
} from "./ArtifactFrameBridge.ts";
import { ARTIFACT_BRIDGE_EVENT_CHANNEL } from "./GuestProtocol.ts";

it("accepts loopback Shell and direct editor mount URLs and rejects external or invalid frames", () => {
  expect(isShellArtifactFrameUrl("http://127.0.0.1:9180/a/art_0123456789ab")).toBe(true);
  expect(
    isShellArtifactFrameUrl(
      "http://127.0.0.1:9180/a/art_0123456789ab",
      "art_0123456789ab",
      "http://127.0.0.1:9180",
    ),
  ).toBe(true);
  expect(
    isShellArtifactFrameUrl(
      "http://127.0.0.1:9999/a/art_0123456789ab",
      "art_0123456789ab",
      "http://127.0.0.1:9180",
    ),
  ).toBe(false);
  expect(
    isDirectEditorFrameUrl("http://localhost:9201/docs/0123456789abcdef0123456789abcdef/"),
  ).toBe(true);
  expect(isLoopbackArtifactFrameUrl("http://127.0.0.1:9180/a/art_0123456789ab")).toBe(true);
  expect(isLoopbackArtifactFrameUrl("https://127.0.0.1:9180/a/art_0123456789ab")).toBe(false);
  expect(isLoopbackArtifactFrameUrl("https://example.com/a/art_0123456789ab")).toBe(false);
  expect(
    isLoopbackArtifactFrameUrl("http://127.0.0.1:9201/unknown/0123456789abcdef0123456789abcdef/"),
  ).toBe(false);
  expect(isLoopbackArtifactFrameUrl("about:blank")).toBe(false);
});

it("injects only into the Shell mainFrame and direct child editor frames, skipping grandchild and external frames", () => {
  const shellExec = vi.fn(async () => undefined);
  const editorExec = vi.fn(async () => undefined);
  const grandchildExec = vi.fn(async () => undefined);
  const externalExec = vi.fn(async () => undefined);

  const grandchildFrame = {
    url: "http://127.0.0.1:9205/docs/0123456789abcdef0123456789abcdef/preview",
    isDestroyed: () => false,
    executeJavaScript: grandchildExec,
  };
  const editorFrame = {
    url: "http://127.0.0.1:9205/docs/0123456789abcdef0123456789abcdef/",
    isDestroyed: () => false,
    executeJavaScript: editorExec,
    frames: [grandchildFrame],
  };
  const externalFrame = {
    url: "https://example.com/embed",
    isDestroyed: () => false,
    executeJavaScript: externalExec,
  };
  const mainFrame = {
    url: "http://127.0.0.1:9180/a/art_0123456789ab",
    isDestroyed: () => false,
    executeJavaScript: shellExec,
    frames: [editorFrame, externalFrame],
    framesInSubtree: [editorFrame, grandchildFrame, externalFrame],
  };

  const wc = {
    isDestroyed: () => false,
    mainFrame,
  } as unknown as WebContents;

  // Missing or mismatched shellOrigin must refuse injection.
  applyDesktopArtifactBridgeToWebContents(
    wc,
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "settled",
    },
    "0123456789abcdef0123456789abcdef",
  );
  applyDesktopArtifactBridgeToWebContents(
    wc,
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "settled",
      shellOrigin: "http://127.0.0.1:9999",
    },
    "0123456789abcdef0123456789abcdef",
  );
  expect(shellExec).not.toHaveBeenCalled();
  expect(editorExec).not.toHaveBeenCalled();

  applyDesktopArtifactBridgeToWebContents(
    wc,
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "settled",
      shellOrigin: "http://127.0.0.1:9180",
    },
    "0123456789abcdef0123456789abcdef",
  );

  expect(shellExec).toHaveBeenCalledTimes(1);
  expect(editorExec).toHaveBeenCalledTimes(1);
  expect(grandchildExec).not.toHaveBeenCalled();
  expect(externalExec).not.toHaveBeenCalled();
});

it("authenticates guest IPC events by senderFrame, Shell URL, and per-tab token before notifying the host", () => {
  const injectedScripts: string[] = [];
  const hostSent: Array<{ channel: string; payload: unknown }> = [];
  let ipcHandler: ((event: IpcMainEvent, payload: unknown) => void) | undefined;

  const editorFrame = {
    url: "http://127.0.0.1:9205/docs/0123456789abcdef0123456789abcdef/",
    isDestroyed: () => false,
    executeJavaScript: vi.fn(async () => undefined),
  };
  const mainFrame = {
    url: "http://127.0.0.1:9180/a/art_0123456789ab",
    isDestroyed: () => false,
    executeJavaScript: vi.fn(async (code: string) => {
      injectedScripts.push(code);
    }),
    frames: [editorFrame],
  };
  const wc = {
    isDestroyed: () => false,
    mainFrame,
    hostWebContents: {
      isDestroyed: () => false,
      send: (channel: string, payload: unknown) => {
        hostSent.push({ channel, payload });
      },
    },
    on: vi.fn(),
    off: vi.fn(),
    ipc: {
      on: vi.fn((channel: string, handler: (event: IpcMainEvent, payload: unknown) => void) => {
        if (channel === ARTIFACT_BRIDGE_EVENT_CHANNEL) ipcHandler = handler;
      }),
      off: vi.fn(),
    },
  } as unknown as WebContents;

  const controller = createDesktopArtifactBridgeController();
  const detach = controller.attachGuest("tab-1", wc);
  controller.setConfig(
    "tab-1",
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "settled",
      shellOrigin: "http://127.0.0.1:9180",
    },
    wc,
  );

  expect(ipcHandler).toBeDefined();
  const tokenMatch = /const bridgeToken = "([a-f0-9]{64})";/.exec(injectedScripts[0] ?? "");
  expect(tokenMatch?.[1]).toBeDefined();
  const validToken = tokenMatch![1]!;

  // Reject spoofed token, non-main-frame IPC sender, and mismatched artifact ID.
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: "0".repeat(64),
    kind: "ask_agent",
    artifactId: "art_0123456789ab",
  });
  ipcHandler!({ senderFrame: editorFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "ask_agent",
    artifactId: "art_0123456789ab",
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "ask_agent",
    artifactId: "art_9999999999zz",
  });
  expect(hostSent).toHaveLength(0);

  // Accept verified mainFrame IPC with matching token and replayId.
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "comment_needs_chat",
    artifactId: "art_0123456789ab",
    replayId: "replay-42",
  });
  expect(hostSent).toEqual([
    {
      channel: PREVIEW_ARTIFACT_BRIDGE_EVENT_CHANNEL,
      payload: {
        tabId: "tab-1",
        kind: "comment_needs_chat",
        artifactId: "art_0123456789ab",
        replayId: "replay-42",
      },
    },
  ]);

  // Updating threadState preserves the per-tab token and keeps the same per-frame state symbol for pending replay.
  controller.setConfig(
    "tab-1",
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "active",
      shellOrigin: "http://127.0.0.1:9180",
    },
    wc,
  );
  const updatedTokenMatch = /const bridgeToken = "([a-f0-9]{64})";/.exec(injectedScripts[1] ?? "");
  expect(updatedTokenMatch?.[1]).toBe(validToken);
  expect(injectedScripts[1]).toContain('Symbol.for("__bottegaArtifactBridgeState")');
  // Omitted spaceToolbar (e.g., server-owned tab) must stay undefined so Desktop skips toolbar sync.
  expect(injectedScripts[1]).toContain("const spaceToolbar = undefined;");

  // Replaying executes a token-checked resolveRequest call on Shell and direct child editor frame.
  controller.resolveRequest("tab-1", "replay-42", "replay", wc);
  expect(mainFrame.executeJavaScript).toHaveBeenCalledTimes(3);
  expect(editorFrame.executeJavaScript).toHaveBeenCalledTimes(3);
  expect(injectedScripts[2]).toContain(`resolveRequest("replay-42", "replay", "${validToken}")`);

  // Toolbar actions are rejected while no Desktop Space toolbar is active on the tab (e.g., server-owned or multi-tab),
  // whereas Space drag-region updates still forward for server-owned local Electron webviews (spaceToolbar === undefined).
  hostSent.length = 0;
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_back",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent).toHaveLength(0);

  // Invalid drag-region bounds and child-frame senders are rejected.
  ipcHandler!({ senderFrame: editorFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_drag_region",
    artifactId: "art_0123456789ab",
    dragRegion: { leftRatio: 0.25, widthRatio: 0.5 },
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_drag_region",
    artifactId: "art_0123456789ab",
    dragRegion: { leftRatio: 0.7, widthRatio: 0.5 },
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_drag_region",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent).toHaveLength(0);

  // Valid drag-region updates (and null clear) plus space_toolbar_ready forward on server-owned local Electron Space tabs.
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_drag_region",
    artifactId: "art_0123456789ab",
    dragRegion: { leftRatio: 0.25, widthRatio: 0.5 },
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_drag_region",
    artifactId: "art_0123456789ab",
    dragRegion: null,
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_ready",
    artifactId: "art_0123456789ab",
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_error",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent.map((entry) => entry.payload)).toEqual([
    {
      tabId: "tab-1",
      kind: "space_toolbar_drag_region",
      artifactId: "art_0123456789ab",
      dragRegion: { leftRatio: 0.25, widthRatio: 0.5 },
    },
    {
      tabId: "tab-1",
      kind: "space_toolbar_drag_region",
      artifactId: "art_0123456789ab",
      dragRegion: null,
    },
    {
      tabId: "tab-1",
      kind: "space_toolbar_ready",
      artifactId: "art_0123456789ab",
    },
    {
      tabId: "tab-1",
      kind: "space_toolbar_error",
      artifactId: "art_0123456789ab",
    },
  ]);
  hostSent.length = 0;

  // Enable a Desktop-owned Space toolbar with Back and More active.
  controller.setConfig(
    "tab-1",
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "active",
      shellOrigin: "http://127.0.0.1:9180",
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
          moveToFolder: "Move to folder…",
          rename: "Rename",
          delete: "Delete",
        },
      },
    },
    wc,
  );

  // Verified Space toolbar actions from the main Shell frame forward to host, while editor frame actions are rejected.
  ipcHandler!({ senderFrame: editorFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_back",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent).toHaveLength(0);

  for (const kind of [
    "space_back",
    "space_toggle_pin",
    "space_move_to_folder",
    "space_rename",
    "space_delete",
  ] as const) {
    ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
      __bottegaArtifactBridgeEvent: true,
      token: validToken,
      kind,
      artifactId: "art_0123456789ab",
    });
  }
  expect(hostSent.map((entry) => entry.payload)).toEqual([
    { tabId: "tab-1", kind: "space_back", artifactId: "art_0123456789ab" },
    { tabId: "tab-1", kind: "space_toggle_pin", artifactId: "art_0123456789ab" },
    { tabId: "tab-1", kind: "space_move_to_folder", artifactId: "art_0123456789ab" },
    { tabId: "tab-1", kind: "space_rename", artifactId: "art_0123456789ab" },
    { tabId: "tab-1", kind: "space_delete", artifactId: "art_0123456789ab" },
  ]);

  // Thread-mode tabs accept inset-only toolbar config for Multi-column cards while still rejecting all Space actions and Space toolbar events.
  hostSent.length = 0;
  const beforeThreadInjections = injectedScripts.length;
  controller.setConfig(
    "tab-1",
    {
      mode: "thread",
      artifactId: "art_0123456789ab",
      threadState: "active",
      shellOrigin: "http://127.0.0.1:9180",
      spaceToolbar: {
        showBack: true,
        showMore: true,
        pinned: false,
        insetLeft: 30,
        insetRight: 60,
        toolbarHeight: 40,
        labels: {
          back: "",
          backAriaLabel: "",
          more: "",
          addToSidebar: "",
          removeFromSidebar: "",
          rename: "",
          delete: "",
        },
      },
    },
    wc,
  );
  expect(injectedScripts.length).toBeGreaterThan(beforeThreadInjections);
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_back",
    artifactId: "art_0123456789ab",
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "card_close",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent).toHaveLength(0);

  // Thread-mode tabs with closeCard label allow card_close while still rejecting Space actions.
  controller.setConfig(
    "tab-1",
    {
      mode: "thread",
      artifactId: "art_0123456789ab",
      threadState: "active",
      shellOrigin: "http://127.0.0.1:9180",
      spaceToolbar: {
        showBack: false,
        showMore: false,
        pinned: false,
        insetLeft: 30,
        insetRight: 60,
        toolbarHeight: 40,
        labels: {
          back: "",
          backAriaLabel: "",
          more: "",
          addToSidebar: "",
          removeFromSidebar: "",
          rename: "",
          delete: "",
          closeCard: "Close preview",
        },
      },
    },
    wc,
  );
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "card_close",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent.map((entry) => entry.payload)).toEqual([
    { tabId: "tab-1", kind: "card_close", artifactId: "art_0123456789ab" },
  ]);
  hostSent.length = 0;
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toggle_pin",
    artifactId: "art_0123456789ab",
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_drag_region",
    artifactId: "art_0123456789ab",
    dragRegion: { leftRatio: 0.25, widthRatio: 0.5 },
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_ready",
    artifactId: "art_0123456789ab",
  });
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "space_toolbar_error",
    artifactId: "art_0123456789ab",
  });
  expect(hostSent).toHaveLength(0);

  // Thread-mode tabs accept boolean thread_header_hover and reject malformed payloads.
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "thread_header_hover",
    artifactId: "art_0123456789ab",
    hovered: "yes",
  });
  expect(hostSent).toHaveLength(0);
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "thread_header_hover",
    artifactId: "art_0123456789ab",
    hovered: true,
  });
  expect(hostSent.map((entry) => entry.payload)).toEqual([
    {
      tabId: "tab-1",
      kind: "thread_header_hover",
      artifactId: "art_0123456789ab",
      hovered: true,
    },
  ]);
  hostSent.length = 0;

  // Space-mode tabs reject thread_header_hover.
  controller.setConfig(
    "tab-1",
    {
      mode: "space",
      artifactId: "art_0123456789ab",
      threadState: "none",
      shellOrigin: "http://127.0.0.1:9180",
      spaceToolbar: null,
    },
    wc,
  );
  ipcHandler!({ senderFrame: mainFrame } as unknown as IpcMainEvent, {
    __bottegaArtifactBridgeEvent: true,
    token: validToken,
    kind: "thread_header_hover",
    artifactId: "art_0123456789ab",
    hovered: true,
  });
  expect(hostSent).toHaveLength(0);
  detach();
});

it("emits settled_send_blocked when an active thread-mode editor fetch receives 409 thread_settled from the daemon", async () => {
  const editorScripts: string[] = [];
  const editorFrame = {
    url: "http://127.0.0.1:9205/docs/0123456789abcdef0123456789abcdef/",
    isDestroyed: () => false,
    executeJavaScript: vi.fn(async (code: string) => {
      editorScripts.push(code);
    }),
  };
  const mainFrame = {
    url: "http://127.0.0.1:9180/a/art_0123456789ab",
    isDestroyed: () => false,
    executeJavaScript: vi.fn(async () => undefined),
    frames: [editorFrame],
  };
  const wc = {
    isDestroyed: () => false,
    mainFrame,
  } as unknown as WebContents;

  const token = "a".repeat(64);
  applyDesktopArtifactBridgeToWebContents(
    wc,
    {
      mode: "thread",
      artifactId: null,
      threadState: "active",
      shellOrigin: "http://127.0.0.1:9180",
    },
    token,
  );
  expect(editorScripts).toHaveLength(1);

  const postedMessages: Array<{ readonly payload: unknown; readonly targetOrigin: string }> = [];
  const stateKey = Symbol.for("__bottegaArtifactBridgeState");
  const fakeWindow = {
    top: {
      postMessage(payload: unknown, targetOrigin: string) {
        postedMessages.push({ payload, targetOrigin });
      },
    },
    fetch: vi.fn(
      async (_input: unknown, _init?: unknown) =>
        new Response(JSON.stringify({ code: "thread_settled" }), {
          status: 409,
          headers: { "content-type": "application/json" },
        }),
    ),
  };
  const fakeDocument = {
    head: null,
    documentElement: null,
    body: null,
    addEventListener: vi.fn(),
  };
  const fakeLocation = {
    pathname: "/docs/0123456789abcdef0123456789abcdef/",
  };
  const fakeGlobal: Record<PropertyKey, unknown> = {};
  function fakeDomCtor() {}
  const runScript = new Function(
    "window",
    "document",
    "location",
    "globalThis",
    "Element",
    "Document",
    "HTMLElement",
    "MutationObserver",
    editorScripts[0]!,
  );
  runScript(
    fakeWindow,
    fakeDocument,
    fakeLocation,
    fakeGlobal,
    fakeDomCtor,
    fakeDomCtor,
    fakeDomCtor,
    class {
      observe() {}
    },
  );
  expect(fakeGlobal[stateKey]).toBeDefined();

  const response = await fakeWindow.fetch(
    "http://127.0.0.1:9205/docs/0123456789abcdef0123456789abcdef/_api/comments/send",
    { method: "POST" },
  );
  expect(response.status).toBe(409);
  await vi.waitFor(() => {
    expect(postedMessages).toEqual([
      {
        payload: {
          __bottegaArtifactBridgeEvent: true,
          token,
          kind: "settled_send_blocked",
          artifactId: null,
        },
        targetOrigin: "http://127.0.0.1:9180",
      },
    ]);
  });
});
