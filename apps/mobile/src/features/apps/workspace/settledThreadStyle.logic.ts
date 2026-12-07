/**
 * [INPUT]: Thread subagent flag and settlement override state.
 * [OUTPUT]: Shared decision for whether a settled thread shows the settled composer dock.
 * [POS]: Keeps settled thread composer behavior consistent across mobile layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

export function shouldShowSettledComposerDock(options: {
  readonly isProviderSubagent: boolean;
  readonly settledOverride: string | null | undefined;
}): boolean {
  return !options.isProviderSubagent && options.settledOverride === "settled";
}
