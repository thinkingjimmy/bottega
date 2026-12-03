/**
 * [INPUT]: Shared mobile icon names.
 * [OUTPUT]: The props for icon buttons, including the optional Android glyph size.
 * [POS]: Defines the contract for the platform button renderers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppSymbolName } from "./AppSymbol";

export interface IconButtonProps {
  readonly accessibilityLabel: string;
  readonly icon: AppSymbolName;
  readonly iconSize?: number | undefined;
  readonly onPress?: () => void;
  readonly disabled?: boolean;
  readonly selected?: boolean;
  readonly variant?: "standard" | "primary" | "tonal" | "danger";
  readonly tintColorClassName?: string;
  /** Android only. */
  readonly iconScale?: number;
}
