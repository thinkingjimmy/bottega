/**
 * [INPUT]: Synthetic iframe/window/MessageEvent doubles and Blob fixtures for file-preview link handlers.
 * [OUTPUT]: Unit tests for handleFilePreviewLinkMessage, handleFilePreviewLinksReady, and prepareLocalHtmlPreviewBlob.
 * [POS]: Validates focus, user-activation, source, URL, handshake, and local HTML blob injection guards in Node.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  FILE_PREVIEW_ENABLE_LINKS_METHOD,
  FILE_PREVIEW_LINKS_READY_METHOD,
} from "@t3tools/shared/bottega/filePreviewLinks";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  handleFilePreviewLinkMessage,
  handleFilePreviewLinksReady,
  prepareLocalHtmlPreviewBlob,
} from "./filePreviewLinkHandler";

function makeMessageFixture(overrides?: {
  readonly active?: boolean;
  readonly userActivation?: { readonly isActive: boolean } | undefined;
  readonly sameSource?: boolean;
  readonly data?: unknown;
  readonly ownerView?: Window | null;
}) {
  const contentWindow = {} as Window;
  const fallbackView = {
    navigator: { userActivation: { isActive: true } },
  } as unknown as Window;
  const ownerView =
    overrides && "ownerView" in overrides
      ? overrides.ownerView
      : ({
          navigator:
            overrides && "userActivation" in overrides
              ? { userActivation: overrides.userActivation }
              : { userActivation: { isActive: true } },
        } as unknown as Window);
  const ownerDocument = {
    activeElement: null as Element | null,
    defaultView: ownerView,
  };
  const frame = {
    contentWindow,
    ownerDocument,
  } as unknown as HTMLIFrameElement;
  ownerDocument.activeElement = overrides?.active === false ? null : frame;
  const event = {
    source: overrides?.sameSource === false ? ({} as Window) : contentWindow,
    data: overrides?.data ?? {
      jsonrpc: "2.0",
      id: "t3-file-preview-link-1",
      method: "ui/open-link",
      params: { url: "https://example.com/article", metaKey: false, ctrlKey: false },
    },
  } as unknown as MessageEvent;
  const open = vi.fn();
  const reply = vi.fn();
  return { frame, view: fallbackView, ownerView, contentWindow, event, open, reply };
}

describe("handleFilePreviewLinkMessage", () => {
  it("opens a valid http(s) request from the active focused frame and replies with JSON-RPC result", () => {
    const fixture = makeMessageFixture({
      data: {
        jsonrpc: "2.0",
        id: "t3-file-preview-link-7",
        method: "ui/open-link",
        params: {
          url: "https://example.com/docs",
          metaKey: true,
          ctrlKey: false,
          shiftKey: true,
        },
      },
    });

    handleFilePreviewLinkMessage({
      frame: fixture.frame,
      view: fixture.view,
      event: fixture.event,
      open: fixture.open,
      reply: fixture.reply,
    });

    expect(fixture.open).toHaveBeenCalledExactlyOnceWith(
      "https://example.com/docs",
      expect.objectContaining({
        id: "t3-file-preview-link-7",
        url: "https://example.com/docs",
        metaKey: true,
        ctrlKey: false,
        shiftKey: true,
      }),
    );
    expect(fixture.reply).toHaveBeenCalledExactlyOnceWith(
      fixture.ownerView,
      fixture.contentWindow,
      { jsonrpc: "2.0", id: "t3-file-preview-link-7", result: {} },
    );
  });

  it("rejects requests when the frame is missing, unfocused, inactive, or from another source", () => {
    for (const fixture of [
      { ...makeMessageFixture(), frame: null },
      makeMessageFixture({ sameSource: false }),
      makeMessageFixture({ active: false }),
      makeMessageFixture({ userActivation: { isActive: false } }),
    ]) {
      handleFilePreviewLinkMessage({
        frame: fixture.frame,
        view: fixture.view,
        event: fixture.event,
        open: fixture.open,
        reply: fixture.reply,
      });
      expect(fixture.open).not.toHaveBeenCalled();
      expect(fixture.reply).not.toHaveBeenCalled();
    }
  });

  it("rejects illegal protocols, malformed URLs, and non-link payloads", () => {
    for (const data of [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "ui/open-link",
        params: { url: "javascript:alert(1)" },
      },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "ui/open-link",
        params: { url: "file:///etc/passwd" },
      },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "ui/open-link",
        params: { url: "mailto:user@example.com" },
      },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "ui/open-link",
        params: { url: "https://[invalid" },
      },
      {
        jsonrpc: "2.0",
        method: "ui/open-link",
        params: { url: "https://example.com" },
      },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "other/method",
        params: { url: "https://example.com" },
      },
    ]) {
      const fixture = makeMessageFixture({ data });
      handleFilePreviewLinkMessage({
        frame: fixture.frame,
        view: fixture.view,
        event: fixture.event,
        open: fixture.open,
        reply: fixture.reply,
      });
      expect(fixture.open).not.toHaveBeenCalled();
      expect(fixture.reply).not.toHaveBeenCalled();
    }
  });
});

describe("handleFilePreviewLinksReady", () => {
  it("enables link bridging only for direct shownFrame or nextFrame children", () => {
    const shown = makeMessageFixture();
    const next = makeMessageFixture();
    const reply = vi.fn();

    expect(
      handleFilePreviewLinksReady({
        shownFrame: shown.frame,
        nextFrame: next.frame,
        view: shown.view,
        event: {
          source: shown.contentWindow,
          data: { jsonrpc: "2.0", method: FILE_PREVIEW_LINKS_READY_METHOD },
        } as unknown as MessageEvent,
        reply,
      }),
    ).toBe(true);
    expect(reply).toHaveBeenCalledWith(shown.ownerView, shown.contentWindow, {
      jsonrpc: "2.0",
      method: FILE_PREVIEW_ENABLE_LINKS_METHOD,
    });

    reply.mockClear();
    expect(
      handleFilePreviewLinksReady({
        shownFrame: shown.frame,
        nextFrame: next.frame,
        view: shown.view,
        event: {
          source: next.contentWindow,
          data: { jsonrpc: "2.0", method: FILE_PREVIEW_LINKS_READY_METHOD },
        } as unknown as MessageEvent,
        reply,
      }),
    ).toBe(true);
    expect(reply).toHaveBeenCalledWith(next.ownerView, next.contentWindow, {
      jsonrpc: "2.0",
      method: FILE_PREVIEW_ENABLE_LINKS_METHOD,
    });

    reply.mockClear();
    expect(
      handleFilePreviewLinksReady({
        shownFrame: shown.frame,
        nextFrame: next.frame,
        view: shown.view,
        event: {
          source: {} as Window,
          data: { jsonrpc: "2.0", method: FILE_PREVIEW_LINKS_READY_METHOD },
        } as unknown as MessageEvent,
        reply,
      }),
    ).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });
});

describe("prepareLocalHtmlPreviewBlob", () => {
  it("appends the preview bridge to local HTML blobs without altering the original blob or non-HTML files", async () => {
    const html = "<!doctype html><html><body><a href='https://example.com'>Go</a></body></html>";
    const original = new Blob([html], { type: "text/html" });
    const prepared = prepareLocalHtmlPreviewBlob(original, true);
    expect(prepared).not.toBe(original);
    expect(await original.text()).toBe(html);
    expect(await prepared.text()).toContain(html);
    expect((await prepared.text()).length).toBeGreaterThan(html.length);

    const pdf = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    expect(prepareLocalHtmlPreviewBlob(pdf, false)).toBe(pdf);
  });
});
