/**
 * [INPUT]: Resolved code/terminal font sizes and separate-sizes toggle states.
 * [OUTPUT]: Unit test verifying atomic separate-sizes preference patches.
 * [POS]: Verifies TypographyAppearanceSection toggle semantics without rendering React Native views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveSeparateSizesTogglePatch } from "./typographyAppearance.logic";

describe("resolveSeparateSizesTogglePatch", () => {
  it("locks current derived sizes when turning separate sizes on and clears both when turning off", () => {
    expect(
      resolveSeparateSizesTogglePatch(true, {
        codeFontSize: 13,
        terminalFontSize: 12.5,
      }),
    ).toEqual({
      codeFontSize: 13,
      terminalFontSize: 12.5,
    });
    expect(
      resolveSeparateSizesTogglePatch(false, {
        codeFontSize: 13,
        terminalFontSize: 12.5,
      }),
    ).toEqual({
      codeFontSize: null,
      terminalFontSize: null,
    });
  });
});
