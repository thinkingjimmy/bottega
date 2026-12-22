/**
 * [INPUT]: A WebView message, the active wrapper nonce, and document lifecycle events.
 * [OUTPUT]: An authorized message or navigation signal, WebView media policy props, and document loading/ready/failed transitions.
 * [POS]: Pure native WebView boundary logic shared by AppWebView and its unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

export type MobileAppDocumentStatus = "loading" | "ready" | "failed";
export type MobileAppDocumentEvent = "bridgeReady" | "baseRendered" | "timeout" | "error";

export function readMobileAppMessage(raw: string, nonce: string) {
  let envelope: { nonce?: string; message?: unknown } | null;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return;
  }
  if (envelope?.nonce !== nonce) return;
  const { message } = envelope;
  if (message && typeof message === "object" && "type" in message && message.type === "navigation")
    return { type: "navigation" } as const;
  return { type: "message", message } as const;
}

export function nextMobileAppDocumentStatus(
  status: MobileAppDocumentStatus,
  event: MobileAppDocumentEvent,
  isBase: boolean,
): MobileAppDocumentStatus {
  if (event === "error") return "failed";
  if (event === "timeout") return status === "loading" ? "failed" : status;
  if (event === "bridgeReady") return isBase ? status : "ready";
  if (event === "baseRendered") return isBase && status === "loading" ? "ready" : status;
  return status;
}

export function mobileAppWebViewMediaProps(isBase: boolean) {
  return {
    allowsInlineMediaPlayback: true,
    allowsFullscreenVideo: true,
    // Built-in Base decodes muted offscreen video thumbnails before any user tap;
    // keep custom project Apps gated so they cannot autoplay unmuted audio on open.
    mediaPlaybackRequiresUserAction: !isBase,
  } as const;
}
