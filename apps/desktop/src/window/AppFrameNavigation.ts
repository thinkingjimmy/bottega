/**
 * [INPUT]: Desktop renderer navigation events and the published App route.
 * [OUTPUT]: A frame guard that confines App navigations to their own host.
 * [POS]: Used by the workspace and independent App windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { APP_ASSET_ROUTE_PREFIX } from "@t3tools/contracts/bottega";
import type { WebContents } from "electron";

export function guardAppFrameNavigation(contents: WebContents) {
  contents.on("will-frame-navigate", (event) => {
    if (event.isMainFrame || !event.frame) return;
    const current = URL.parse(event.frame.url);
    if (!current || !current.pathname.startsWith(APP_ASSET_ROUTE_PREFIX + "/")) return;
    const destination = URL.parse(event.url);
    if (!destination || destination.origin === "null" || destination.origin !== current.origin) {
      event.preventDefault();
    }
  });
}
