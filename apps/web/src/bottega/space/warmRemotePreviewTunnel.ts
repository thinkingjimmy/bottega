/**
 * [INPUT]: A target environmentId, `canOpenDesignOverTunnel` runtime check, and the Desktop preview bridge (`window.desktopBridge?.preview.warmTunnel`).
 * [OUTPUT]: `warmRemotePreviewTunnel` — runtime-aware fire-and-forget pre-warm of Desktop's ticket cache and persistent `/api/preview/tunnel/mux` socket for tunnelled remote environments.
 * [POS]: Shared across Space catalog, Space artifact workbench, artifact cards, and multi-column group menus without warming server-rendered or disallowed environments.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { canOpenDesignOverTunnel } from "~/browser/previewRuntime";

export function warmRemotePreviewTunnel(environmentId: EnvironmentId | null | undefined): void {
  if (!environmentId || typeof window === "undefined") {
    return;
  }
  const warmTunnel = window.desktopBridge?.preview.warmTunnel;
  if (!warmTunnel) return;
  if (!canOpenDesignOverTunnel(environmentId)) return;
  void warmTunnel(environmentId).catch(() => undefined);
}
