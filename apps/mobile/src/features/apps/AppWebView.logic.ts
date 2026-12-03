/**
 * [INPUT]: A WebView message and the active wrapper nonce.
 * [OUTPUT]: An authorized message or navigation signal, when present.
 * [POS]: The native side of the App document message boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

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
