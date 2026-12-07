/**
 * [INPUT]: Platform, thread row variant, sidebar pane state, and thread settlement metadata.
 * [OUTPUT]: Shared decisions for slim settled thread rows and the settled thread composer dock.
 * [POS]: Aligns Android settled thread list and detail presentation with iOS.
 * [PROTOCOL]: Update this header when making changes.
 */

export function shouldUseSlimThreadRow(options: {
  readonly platform: string;
  readonly variant: "card" | "slim";
  readonly sidebarPane: boolean;
}): boolean {
  if (options.variant !== "slim") return false;
  // Android renders compact and split thread lists through the sidebar pane, so slim rows match iOS.
  return options.platform === "android" || !options.sidebarPane;
}

export function shouldShowSettledComposerDock(options: {
  readonly isProviderSubagent: boolean;
  readonly settledOverride: string | null | undefined;
}): boolean {
  return !options.isProviderSubagent && options.settledOverride === "settled";
}
