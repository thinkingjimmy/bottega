/**
 * [INPUT]: Signed App URLs and a WebView wrapper script with an isolated document.
 * [OUTPUT]: Checks origin, nonce, and message channel boundaries for native Apps.
 * [POS]: Unit tests for the App WebView document.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeVM from "node:vm";
import { expect, it, vi } from "vite-plus/test";
import type { AppDetail } from "@t3tools/contracts/bottega";
import {
  isAppNavigation,
  mobileAppAccess,
  mobileAppDocument,
  mobileShellPath,
} from "./appDocument";

const origin = "https://host.example";
const detail = {
  entryUrl: "/api/apps/project/expenses/index.html",
  fileUrlPrefix: "/api/app-files/project/",
  accessExpiresAt: 4_102_444_800_000,
};

function access(input: typeof detail) {
  return mobileAppAccess(input as AppDetail, origin, "app-session");
}

it("keeps both signed resources on the selected environment and allows only the shell and entry document", () => {
  const urls = access(detail);
  const entry = new URL(urls.entryUrl);
  const shell = origin + mobileShellPath;
  expect(entry.searchParams.get("bottega")).toBe("app-session");
  expect(entry.searchParams.get("transport")).toBe("webview");
  expect(urls.fileUrlPrefix).toBe(origin + detail.fileUrlPrefix);
  expect(urls.expiresAt).toBe(detail.accessExpiresAt);
  for (const field of ["entryUrl", "fileUrlPrefix"] as const) {
    expect(() => access({ ...detail, [field]: "https://other.example/file" })).toThrow("origin");
  }
  expect(isAppNavigation(shell, entry.href, shell)).toBe(true);
  expect(isAppNavigation(entry.href + "#table", entry.href, shell)).toBe(true);
  expect(isAppNavigation(entry.href + "&next=another", entry.href, shell)).toBe(false);
  expect(isAppNavigation("https://other.example/file", entry.href, shell)).toBe(false);
});

it("requires the current sandboxed frame and session and closes its channel on navigation", () => {
  const { entryUrl } = access(detail);
  const nonce = "</script>-test-nonce";
  const document = mobileAppDocument(entryUrl, "app-session", nonce, false);
  const script = document.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  expect(script).toBeDefined();
  const callbacks = {
    load: () => {},
    message: (_event: unknown) => {},
  };
  const frame = {
    contentWindow: {},
    src: "",
    addEventListener: (_name: string, callback: () => void) => {
      callbacks.load = callback;
    },
  };
  const send = vi.fn<(data: string) => void>();
  const window = {
    ReactNativeWebView: { postMessage: send },
    addEventListener: (_name: string, callback: (event: unknown) => void) => {
      callbacks.message = callback;
    },
    __bottegaReceive: (_data: unknown) => {},
  };
  NodeVM.runInNewContext(script!, { document: { getElementById: () => frame }, window });
  expect(frame.src).toBe(entryUrl);
  const port = { close: vi.fn(), postMessage: vi.fn(), onmessage: (_event: unknown) => {} };
  const message = { bottega: 1, method: "init", session: "app-session" };
  const event = { origin: "null", data: message, source: frame.contentWindow, ports: [port] };
  callbacks.load();
  callbacks.message({ ...event, source: {} });
  callbacks.message({ ...event, origin });
  callbacks.message({ ...event, data: { ...message, session: "old" } });
  expect(send).not.toHaveBeenCalled();
  callbacks.message(event);
  expect(JSON.parse(send.mock.calls[0]![0])).toEqual({ nonce, message });
  window.__bottegaReceive({ ready: true });
  expect(port.postMessage).toHaveBeenCalledWith({ ready: true });
  callbacks.load();
  expect(port.close).toHaveBeenCalledOnce();
  expect(JSON.parse(send.mock.calls[1]![0])).toEqual({ nonce, message: { type: "navigation" } });
  callbacks.message(event);
  port.onmessage({ data: { method: "db.exec" } });
  expect(send).toHaveBeenCalledTimes(2);
});
