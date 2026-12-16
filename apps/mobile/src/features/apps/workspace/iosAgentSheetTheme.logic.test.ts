/**
 * [INPUT]: Translucent Android Material You theme variables.
 * [OUTPUT]: Assertions that Agent sheet surfaces and tap highlights flatten to opaque colors.
 * [POS]: Guards against translucent bleed-through while keeping card and tap-highlight contrast.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import { resolveIosAgentSheetSurface } from "./iosAgentSheetTheme.logic";

const OPAQUE_HEX = /^#[\da-f]{6}$/i;

describe("resolveIosAgentSheetSurface", () => {
  it("flattens translucent Android Material You subtle surfaces to opaque hex colors", () => {
    const light = resolveIosAgentSheetSurface(
      {
        "--color-screen": "#fdf8fd",
        "--color-drawer": "#f7f2fa",
        "--color-subtle": "#1d1b200d",
        "--color-card": "#f3edf7",
        "--color-thread-selected": "#f3edf7",
        "--color-foreground": "#1d1b20",
      },
      "light",
    );
    expect(light.sheetBg).toMatch(OPAQUE_HEX);
    expect(light.cardBg).toMatch(OPAQUE_HEX);
    expect(light.pressedBg).toMatch(OPAQUE_HEX);
    expect(light.iconTileBg).toMatch(OPAQUE_HEX);
    expect(light.pressedBg).not.toBe(light.cardBg);

    const dark = resolveIosAgentSheetSurface(
      {
        "--color-screen": "#141218",
        "--color-drawer": "#1d1b20",
        "--color-subtle": "#e6e0e90d",
        "--color-card": "#211f26",
        "--color-thread-selected": "#211f26",
        "--color-foreground": "#e6e0e9",
      },
      "dark",
    );
    expect(dark.sheetBg).toMatch(OPAQUE_HEX);
    expect(dark.cardBg).toMatch(OPAQUE_HEX);
    expect(dark.pressedBg).toMatch(OPAQUE_HEX);
    expect(dark.cardBg).not.toBe(dark.sheetBg);
    expect(dark.pressedBg).not.toBe(dark.cardBg);
  });
});
