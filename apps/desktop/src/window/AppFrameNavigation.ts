/**
 * [INPUT]: Desktop renderer navigation events and the published/installed App routes.
 * [OUTPUT]: A frame guard that confines App iframe navigations to their own origin and App/snapshot path prefix.
 * [POS]: Used by the workspace and independent App windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  APP_ASSET_ROUTE_PREFIX,
  APP_INSTALLED_ASSET_ROUTE_PREFIX,
} from "@t3tools/contracts/bottega";
import type { WebContents } from "electron";

function extractTwoSegmentPrefix(pathname: string, routePrefix: string): string | null {
  if (!pathname.startsWith(routePrefix + "/")) return null;
  const rest = pathname.slice(routePrefix.length + 1);
  const parts = rest.split("/");
  const first = parts[0];
  const second = parts[1];
  if (!first || !second || first === "." || first === ".." || second === "." || second === "..") {
    return null;
  }
  return `${routePrefix}/${first}/${second}/`;
}

/**
 * Resolve the immutable path prefix that bounds a published or installed App frame:
 * - Project Apps: `/api/apps/<projectId>/<appId>/` (allows grant mount renewal, blocks cross-App jumps).
 * - Installed Apps: `/api/installed-apps/<installationId>/<snapshotId>/` (blocks cross-App and cross-snapshot jumps).
 */
export function resolveAppFrameScopePrefix(rawUrl: string): string | null {
  const parsed = URL.parse(rawUrl);
  if (!parsed || parsed.origin === "null") return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return (
    extractTwoSegmentPrefix(parsed.pathname, APP_ASSET_ROUTE_PREFIX) ??
    extractTwoSegmentPrefix(parsed.pathname, APP_INSTALLED_ASSET_ROUTE_PREFIX)
  );
}

/**
 * Decide whether a sub-frame navigation originating from `currentFrameUrl` to `destinationUrl` is allowed.
 * Non-App frames are untouched; App frames are strictly confined to their own origin and App/snapshot prefix.
 */
export function shouldAllowAppFrameNavigation(
  currentFrameUrl: string,
  destinationUrl: string,
): boolean {
  const currentPrefix = resolveAppFrameScopePrefix(currentFrameUrl);
  if (currentPrefix === null) return true;
  const current = URL.parse(currentFrameUrl);
  const destination = URL.parse(destinationUrl);
  if (!current || !destination) return false;
  if (destination.origin === "null" || destination.origin !== current.origin) return false;
  if (destination.protocol !== current.protocol) return false;
  return destination.pathname.startsWith(currentPrefix);
}

export function guardAppFrameNavigation(contents: WebContents) {
  contents.on("will-frame-navigate", (event) => {
    if (event.isMainFrame || !event.frame) return;
    if (!shouldAllowAppFrameNavigation(event.frame.url, event.url)) {
      event.preventDefault();
    }
  });
}
