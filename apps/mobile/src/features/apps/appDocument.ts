/**
 * [INPUT]: The signed App entry, its WebView origin, download permission, and document-specific nonces.
 * [OUTPUT]: The sandboxed WebView wrapper and checks for its navigation and messages.
 * [POS]: Keeps the React Native interface and its nonce outside the App iframe.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppAccess } from "@t3tools/client-runtime/bottega/app-bridge";
import type { AppDetail } from "@t3tools/contracts/bottega";

export const mobileShellPath = "/api/app-runtime/mobile-shell";

export function mobileAppAccess(app: AppDetail, origin: string, session: string): AppAccess {
  const entry = new URL(app.entryUrl, origin);
  const files = new URL(app.fileUrlPrefix, origin);
  if (entry.origin !== origin || files.origin !== origin)
    throw new Error("Unexpected App resource origin.");
  entry.searchParams.set("bottega", session);
  entry.searchParams.set("transport", "webview");
  return { entryUrl: entry.href, fileUrlPrefix: files.href, expiresAt: app.accessExpiresAt };
}

export function isAppNavigation(url: string, entry: string, shell: string) {
  if (url === "about:blank" || url === shell) return true;
  return url.split("#", 1)[0] === entry;
}

export function inlineJson(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function mobileAppDocument(
  entry: string,
  session: string,
  nonce: string,
  allowDownloads: boolean,
) {
  // Android exposes its JavaScript interface to nested frames. Only the outer document can attest messages.
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<style>html,body{margin:0;height:100%}iframe{display:block;width:100%;height:100%;border:0}</style>
</head><body><iframe id="app" title="App" allow="fullscreen" allowfullscreen sandbox="allow-scripts allow-forms${allowDownloads ? " allow-downloads" : ""}"></iframe>
<script>(function(){
  const frame = document.getElementById("app");
  const send = (message) => window.ReactNativeWebView.postMessage(JSON.stringify({nonce:${inlineJson(nonce)},message}));
  let port;
  let loaded = false;
  let closed = false;
  frame.addEventListener("load", () => {
    if (loaded) {
      closed = true;
      port?.close();
      send({type:"navigation"});
    }
    loaded = true;
  });
  window.addEventListener("message", (event) => {
    const message = event.data;
    if (closed || port || event.source !== frame.contentWindow || event.origin !== "null" ||
        message?.bottega !== 1 || message.method !== "init" || message.session !== ${inlineJson(session)} ||
        !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = ({data}) => { if (!closed) send(data); };
    send(message);
  });
  window.__bottegaReceive = (message) => { if (!closed) port?.postMessage(message); };
  frame.src = ${inlineJson(entry)};
})();</script></body></html>`;
}
