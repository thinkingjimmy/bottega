/**
 * [INPUT]: The active mobile theme variables and appearance mode.
 * [OUTPUT]: Grouped-sheet surface colors aligned with Bottega's neutral light and dark themes.
 * [POS]: Shares sheet canvas, elevated card, selection, and hairline roles across the iOS Agent sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { themeColorWithAlpha } from "../../../lib/mobileTheme";

export interface IosAgentSheetSurface {
  readonly sheetBg: string;
  readonly cardBg: string;
  readonly selectedBg: string;
  readonly iconTileBg: string;
  readonly borderColor: string;
  readonly separatorColor: string;
  readonly progressTrackColor: string;
}

export function useIosAgentSheetSurface(): IosAgentSheetSurface {
  const { colors, colorScheme } = useControlTheme();
  const dark = colorScheme === "dark";
  return {
    sheetBg: dark ? colors["--color-drawer"] : colors["--color-subtle"],
    cardBg: dark ? colors["--color-subtle"] : colors["--color-card"],
    selectedBg: colors["--color-thread-selected"],
    iconTileBg: dark ? colors["--color-thread-selected"] : colors["--color-subtle"],
    borderColor: themeColorWithAlpha(colors["--color-foreground"], dark ? 0.08 : 0.06),
    separatorColor: themeColorWithAlpha(colors["--color-foreground"], dark ? 0.1 : 0.08),
    progressTrackColor: themeColorWithAlpha(colors["--color-foreground"], dark ? 0.14 : 0.08),
  };
}
