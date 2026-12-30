import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { assert, it } from "@effect/vitest";
import { vi } from "vite-plus/test";

vi.mock("electron", () => ({}));

import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopIpc from "./DesktopIpc.ts";
// bottega: Exercise the registered App window through the real sender guard.
import { registerAppWindow } from "../window/AppWindow.ts";
import { OPEN_EXTERNAL_CHANNEL } from "./channels.ts";

it.effect("answers only the main window's top frame", () =>
  Effect.gen(function* () {
    const mainFrame = {};
    const invoke = new Map<string, DesktopIpc.DesktopIpcHandleListener>();
    const sync = new Map<string, DesktopIpc.DesktopIpcSyncListener>();
    const ipc = yield* DesktopIpc.DesktopIpc.pipe(
      Effect.provide(
        DesktopIpc.layer({
          removeHandler: (channel) => void invoke.delete(channel),
          handle: (channel, listener) => void invoke.set(channel, listener),
          removeAllListeners: (channel) => void sync.delete(channel),
          on: (channel, listener) => void sync.set(channel, listener),
        }).pipe(
          Layer.provide(
            Layer.mock(ElectronWindow.ElectronWindow, {
              main: Effect.succeedSome({
                webContents: { id: 1, mainFrame },
              } as unknown as Electron.BrowserWindow),
            }),
          ),
        ),
      ),
    );
    yield* ipc.handle(
      DesktopIpc.makeIpcMethod({
        channel: "token",
        payload: Schema.Void,
        result: Schema.String,
        handler: () => Effect.succeed("secret"),
      }),
    );
    yield* ipc.handleSync({ channel: "token-sync", handler: () => Effect.succeed("secret") });

    // bottega: An independent App window can open only web links from its own main frame.
    const frame = { url: "https://host.example/app-window/project/app" };
    const popup = { id: 3, mainFrame: frame, isDestroyed: () => false };
    registerAppWindow(
      { webContents: popup } as unknown as Electron.BrowserWindow,
      frame.url,
      (url) => url === frame.url,
    );
    yield* ipc.handle({ channel: OPEN_EXTERNAL_CHANNEL, handler: () => Effect.succeed(true) });
    const open = (url: string, senderFrame: unknown = frame) =>
      Effect.promise(() =>
        Promise.resolve(
          invoke.get(OPEN_EXTERNAL_CHANNEL)!({ sender: popup, senderFrame }, url),
        ).catch(() => false),
      );
    assert.isTrue(yield* open("https://example.org"));
    assert.isFalse(yield* open("https://example.org", {}));
    assert.isFalse(yield* open("file:///private"));
    assert.isFalse(yield* open("vscode://file/test"));
    assert.isFalse(yield* open("https://user:password@example.org"));
    frame.url = "https://host.example/app-window/project/other";
    assert.isFalse(yield* open("https://example.org"));

    const senders = {
      app: { sender: { id: 1 }, senderFrame: mainFrame },
      appSubframe: { sender: { id: 1 }, senderFrame: {} },
      previewGuest: { sender: { id: 2 }, senderFrame: {} },
    };
    const results: Record<string, unknown> = {};
    for (const [name, sender] of Object.entries(senders)) {
      const event = { ...sender, returnValue: "unset" as unknown };
      sync.get("token-sync")!(event);
      results[name] = [
        yield* Effect.promise(() =>
          Promise.resolve(invoke.get("token")!(sender, undefined)).catch(() => "rejected"),
        ),
        event.returnValue,
      ];
    }
    assert.deepEqual(results, {
      app: ["secret", "secret"],
      appSubframe: ["rejected", undefined],
      previewGuest: ["rejected", undefined],
    });
  }),
);
