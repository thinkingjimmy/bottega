/**
 * [INPUT]: React context for workspace columns and inset panels.
 * [OUTPUT]: The pane role and Android detail frame contexts.
 * [POS]: Lets headers and content use the geometry of their surrounding pane.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use } from "react";

/** Which workspace column a screen renders in. Sheets and full-screen overlays are in none. */
export type PaneRole = "sidebar" | "content" | "inspector";

export const PaneContext = createContext<PaneRole | null>(null);

/** The surrounding Android panel owns the top inset and header background. */
export const AndroidWorkspaceDetailPanelContext = createContext(false);

export function usePaneRole() {
  return use(PaneContext);
}
