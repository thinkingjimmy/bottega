/**
 * [INPUT]: The desktop bridge, or the browser's own tabs.
 * [OUTPUT]: reservePlanPage: a place in the system browser that is taken inside the click and gets its address when the relay has answered.
 * [POS]: Bottega Connect billing: how the checkout and the orders page open. A browser lets a page open a tab only inside a click, and the address arrives after it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isWebUrl } from "~/browser/webUrl";
import { ensureLocalApi } from "~/localApi";

export interface PlanPage {
  /** Rejects when the address is not a web address or the browser refused to open it. */
  readonly open: (url: string) => Promise<void>;
  /** The address did not arrive: nothing stays open. */
  readonly cancel: () => void;
}

/** Call inside the click handler, before the first `await`. */
export function reservePlanPage(): PlanPage {
  // The desktop app hands the address to the system browser whenever it has it.
  if (window.desktopBridge) {
    return { open: (url) => ensureLocalApi().shell.openExternal(url), cancel: () => {} };
  }
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  return {
    open: async (url) => {
      if (!isWebUrl(url)) throw new Error("Not a web address");
      if (tab) tab.location.href = url;
      // The blank tab was blocked. One more try reports the failure the usual way.
      else await ensureLocalApi().shell.openExternal(url);
    },
    cancel: () => tab?.close(),
  };
}
