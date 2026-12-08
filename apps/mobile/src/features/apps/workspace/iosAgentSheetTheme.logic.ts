/**
 * [INPUT]: Mobile theme color tokens and light/dark appearance mode.
 * [OUTPUT]: Pure opaque grouped-sheet surface color derivation for the mobile Agent sheet.
 * [POS]: Keeps surface flattening testable outside React Native while sharing colors across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  flattenThemeColor,
  themeColorWithAlpha,
  type MobileThemeAppearance,
  type MobileThemeVariables,
} from "../../../lib/mobileTheme";

export interface IosAgentSheetSurface {
  readonly sheetBg: string;
  readonly cardBg: string;
  readonly selectedBg: string;
  readonly iconTileBg: string;
  readonly borderColor: string;
  readonly separatorColor: string;
  readonly progressTrackColor: string;
}

export function resolveIosAgentSheetSurface(
  colors: Pick<
    MobileThemeVariables,
    | "--color-screen"
    | "--color-drawer"
    | "--color-subtle"
    | "--color-card"
    | "--color-thread-selected"
    | "--color-foreground"
  >,
  colorScheme: MobileThemeAppearance,
): IosAgentSheetSurface {
  const dark = colorScheme === "dark";
  const screenBg = colors["--color-screen"];
  const sheetBg = flattenThemeColor(
    dark ? colors["--color-drawer"] : colors["--color-subtle"],
    screenBg,
  );
  const cardBg = flattenThemeColor(
    dark ? colors["--color-subtle"] : colors["--color-card"],
    sheetBg,
  );
  return {
    sheetBg,
    cardBg,
    selectedBg: flattenThemeColor(colors["--color-thread-selected"], cardBg),
    iconTileBg: flattenThemeColor(
      dark ? colors["--color-thread-selected"] : colors["--color-subtle"],
      cardBg,
    ),
    borderColor: themeColorWithAlpha(colors["--color-foreground"], dark ? 0.08 : 0.06),
    separatorColor: themeColorWithAlpha(colors["--color-foreground"], dark ? 0.1 : 0.08),
    progressTrackColor: themeColorWithAlpha(colors["--color-foreground"], dark ? 0.14 : 0.08),
  };
}
