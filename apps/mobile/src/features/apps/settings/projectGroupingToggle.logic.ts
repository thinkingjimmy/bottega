/**
 * [INPUT]: Current mobile project grouping mode and toggle actions.
 * [OUTPUT]: Pure helpers matching PC's project grouping toggle semantics.
 * [POS]: Shared logic for ProjectGroupingSection in mobile Appearance settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SidebarProjectGroupingMode } from "@t3tools/contracts";

export function isMobileProjectGroupingEnabled(mode: SidebarProjectGroupingMode): boolean {
  return mode !== "separate";
}

export function mobileProjectGroupingModeFromToggle(
  enabled: boolean,
  lastEnabledMode: SidebarProjectGroupingMode = "repository",
): SidebarProjectGroupingMode {
  if (!enabled) return "separate";
  return lastEnabledMode === "repository_path" ? "repository_path" : "repository";
}
