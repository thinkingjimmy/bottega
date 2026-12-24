// [INPUT]: Native viewer messages and the recovery callback for a stalled preview.
// [OUTPUT]: A cancellable deadline for viewer startup and the first streamed frame.
// [POS]: Keeps the mobile preview recoverable while the host starts its browser.
// [PROTOCOL]: Update this header when making changes.

import type { PreviewStreamMessage } from "../../browser/preview-stream-document";

export function watchPreviewStreamStartup(onTimeout: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(onTimeout, 15_000);
  let waitingForFrame = false;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    stop,
    onMessage(message: PreviewStreamMessage) {
      if (timer === null || message.type !== "status") return;
      if (message.status !== "connecting") return stop();
      if (waitingForFrame) return;
      // The host can spend 45 seconds installing Chromium. Only the first paint ends the wait.
      waitingForFrame = true;
      clearTimeout(timer);
      timer = setTimeout(onTimeout, 60_000);
    },
  };
}
