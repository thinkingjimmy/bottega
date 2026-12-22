/**
 * [INPUT]: The desktop bridge, or the browser's own tabs.
 * [OUTPUT]: reservePlanPage: a place in the system browser that is taken inside the click and gets its address when the relay has answered. Null when the browser refused the tab.
 * [POS]: Bottega Connect billing: how the checkout and the orders page open. A browser lets a page open a tab only inside a click, and the address arrives after it.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { PlanPage } from "@t3tools/client-runtime/bottega/connect-purchase-flow";

import { isWebUrl } from "@t3tools/shared/url";
import { ensureLocalApi } from "~/localApi";

/**
 * Call inside the click handler, before the first `await`. Null when the browser blocked the
 * tab: the caller stops there, because no later moment may open one.
 */
export function reservePlanPage(): PlanPage | null {
  // The desktop app hands the address to the system browser whenever it has it.
  if (window.desktopBridge) {
    return { open: (url) => ensureLocalApi().shell.openExternal(url), cancel: () => {} };
  }
  const tab = window.open("", "_blank");
  if (!tab) return null;
  tab.opener = null;
  return {
    open: async (url) => {
      if (!isWebUrl(url)) throw new Error("Not a web address");
      // As the app's external links do (localApi.ts): a `noreferrer` link inside the tab, so
      // the billing service does not learn this client's address.
      const link = tab.document.createElement("a");
      link.href = url;
      link.rel = "noreferrer";
      tab.document.body.append(link);
      link.click();
    },
    cancel: () => tab.close(),
  };
}
