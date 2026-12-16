/**
 * [INPUT]: Pure remote preconnect origin filtering and thread HTML render prioritization helpers.
 * [OUTPUT]: Unit tests for remote preconnect rules and recent-first render selection.
 * [POS]: Guards WAN preconnect safety (no loopback/same-origin noise) and prefetch ordering.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { HtmlRenderReference } from "@t3tools/shared/htmlRender";
import { describe, expect, it } from "vite-plus/test";

import { selectRecentHtmlRenders } from "./htmlRenderPrefetch";
import { resolveRemotePreconnectOrigin } from "./remotePreconnect";

describe("resolveRemotePreconnectOrigin", () => {
  it("skips loopback, same-origin, invalid, and non-HTTP URLs", () => {
    expect(resolveRemotePreconnectOrigin(null, "https://app.example.com")).toBeNull();
    expect(resolveRemotePreconnectOrigin("not-a-url", "https://app.example.com")).toBeNull();
    expect(
      resolveRemotePreconnectOrigin("http://127.0.0.1:3773", "https://app.example.com"),
    ).toBeNull();
    expect(
      resolveRemotePreconnectOrigin("http://localhost:3773", "https://app.example.com"),
    ).toBeNull();
    expect(
      resolveRemotePreconnectOrigin("http://[::1]:3773", "https://app.example.com"),
    ).toBeNull();
    expect(
      resolveRemotePreconnectOrigin("https://dev.localhost:3773", "https://app.example.com"),
    ).toBeNull();
    expect(
      resolveRemotePreconnectOrigin("https://app.example.com/api", "https://app.example.com"),
    ).toBeNull();
    expect(
      resolveRemotePreconnectOrigin("wss://relay.example.com/ws", "https://app.example.com"),
    ).toBeNull();
  });

  it("extracts the normalized origin for remote HTTPS/HTTP environments", () => {
    expect(
      resolveRemotePreconnectOrigin(
        "https://mini.bottegarelay.com/path?x=1",
        "http://localhost:5733",
      ),
    ).toBe("https://mini.bottegarelay.com");
    expect(
      resolveRemotePreconnectOrigin("https://192.168.1.25:3773", "http://localhost:5733"),
    ).toBe("https://192.168.1.25:3773");
  });
});

describe("selectRecentHtmlRenders", () => {
  const ref = (id: string): HtmlRenderReference => ({
    attachmentId: `${id}.html`,
    title: id,
    height: 300,
  });

  it("selects unique renders newest-first up to the prefetch cap", () => {
    const renders = [ref("1"), ref("2"), ref("3"), ref("2"), ref("4")];
    expect(selectRecentHtmlRenders(renders, 3).map((item) => item.attachmentId)).toEqual([
      "4.html",
      "2.html",
      "3.html",
    ]);
  });
});
