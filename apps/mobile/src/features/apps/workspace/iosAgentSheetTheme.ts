/**
 * [INPUT]: The active mobile theme variables and appearance mode.
 * [OUTPUT]: Opaque grouped-sheet surface colors aligned with Bottega's neutral light and dark themes.
 * [POS]: Shares sheet canvas, elevated card, selection, and hairline roles across the mobile Agent sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { resolveIosAgentSheetSurface, type IosAgentSheetSurface } from "./iosAgentSheetTheme.logic";

export type { IosAgentSheetSurface };

export function useIosAgentSheetSurface(): IosAgentSheetSurface {
  const { colors, colorScheme } = useControlTheme();
  return resolveIosAgentSheetSurface(colors, colorScheme);
}
