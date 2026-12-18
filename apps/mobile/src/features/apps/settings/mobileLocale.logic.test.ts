/**
 * [INPUT]: `resolveMobileLocaleSelection` from `mobileLocale.logic.ts`.
 * [OUTPUT]: Focused regression test ensuring an unset language preference follows a supported non-English device locale.
 * [POS]: Unit test guarding the mobile default locale selection path.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { resolveMobileLocaleSelection } from "./mobileLocale.logic";

describe("resolveMobileLocaleSelection", () => {
  it("follows a supported non-English device locale when no language preference is saved", () => {
    expect(resolveMobileLocaleSelection(undefined, ["zh-Hans-CN", "en-US"])).toEqual({
      catalogLocale: "zh",
      formattingLocale: "zh-Hans-CN",
    });
  });
});
