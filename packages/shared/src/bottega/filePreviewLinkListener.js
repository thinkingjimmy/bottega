/**
 * [INPUT]: Parent host window and trusted DOM click events inside a sandboxed HTML file preview.
 * [OUTPUT]: listenForFilePreviewLinks installer that negotiates host link support and forwards unhandled external http(s) clicks.
 * [POS]: Bundled into FILE_PREVIEW_SCROLL_SCRIPT so direct FileDocument children route external links to Bottega while nested iframes keep native navigation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { OPEN_LINK_METHOD } from "../htmlRender/protocol.ts";
import {
  FILE_PREVIEW_ENABLE_LINKS_METHOD,
  FILE_PREVIEW_LINKS_READY_METHOD,
  resolveFilePreviewExternalLink,
} from "./filePreviewLinks.ts";

export function listenForFilePreviewLinks(host) {
  let enabled = false;
  let nextId = 0;

  window.addEventListener("message", ({ source, data }) => {
    if (
      source === host &&
      data?.jsonrpc === "2.0" &&
      data.method === FILE_PREVIEW_ENABLE_LINKS_METHOD
    ) {
      enabled = true;
    }
  });
  host.postMessage({ jsonrpc: "2.0", method: FILE_PREVIEW_LINKS_READY_METHOD }, "*");

  window.addEventListener(
    "click",
    (event) => {
      if (
        !enabled ||
        !event.isTrusted ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.altKey
      )
        return;
      const link = event.composedPath().find((node) => node.matches?.("a[href]"));
      if (!link) return;
      const initialUrl = resolveFilePreviewExternalLink({
        href: link.getAttribute("href"),
        download: link.hasAttribute("download"),
        baseURI: document.baseURI,
        locationHref: location.href,
      });
      if (initialUrl === null) return;

      // Register during capture so this runs after the page's own bubble listeners and honors preventDefault().
      const open = (bubbled) => {
        if (bubbled !== event) return;
        window.removeEventListener("click", open);
        if (event.defaultPrevented || link.hasAttribute("download")) return;
        const url = resolveFilePreviewExternalLink({
          href: link.getAttribute("href"),
          download: false,
          baseURI: document.baseURI,
          locationHref: location.href,
        });
        if (url === null) return;
        event.preventDefault();
        host.postMessage(
          {
            jsonrpc: "2.0",
            id: "t3-file-preview-link-" + ++nextId,
            method: OPEN_LINK_METHOD,
            params: {
              url,
              metaKey: event.metaKey,
              ctrlKey: event.ctrlKey,
              shiftKey: event.shiftKey,
            },
          },
          "*",
        );
      };
      window.addEventListener("click", open);
      setTimeout(() => window.removeEventListener("click", open));
    },
    true,
  );
}
