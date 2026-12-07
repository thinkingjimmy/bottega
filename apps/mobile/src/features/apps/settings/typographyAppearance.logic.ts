/**
 * [INPUT]: Resolved mobile appearance preferences and separate-sizes switch state.
 * [OUTPUT]: Atomic preference patch helper for toggling independent code and terminal font sizes.
 * [POS]: Backs TypographyAppearanceSection with unit-tested toggle patch derivation.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ResolvedAppearance } from "../../../lib/appearancePreferences";

export function resolveSeparateSizesTogglePatch(
  enabled: boolean,
  appearance: Pick<ResolvedAppearance, "codeFontSize" | "terminalFontSize">,
): {
  readonly codeFontSize: number | null;
  readonly terminalFontSize: number | null;
} {
  if (!enabled) {
    return { codeFontSize: null, terminalFontSize: null };
  }
  return {
    codeFontSize: appearance.codeFontSize,
    terminalFontSize: appearance.terminalFontSize,
  };
}
