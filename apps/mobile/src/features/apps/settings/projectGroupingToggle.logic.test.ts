/**
 * [INPUT]: Project grouping modes and toggle transitions.
 * [OUTPUT]: Unit coverage matching PC's project grouping toggle semantics on mobile.
 * [POS]: Verifies on/off mapping and preservation of previously selected repository_path mode.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  isMobileProjectGroupingEnabled,
  mobileProjectGroupingModeFromToggle,
} from "./projectGroupingToggle.logic";

describe("mobile project grouping toggle", () => {
  it("reports grouping as enabled for repository and repository_path, and disabled for separate", () => {
    expect(isMobileProjectGroupingEnabled("repository")).toBe(true);
    expect(isMobileProjectGroupingEnabled("repository_path")).toBe(true);
    expect(isMobileProjectGroupingEnabled("separate")).toBe(false);
  });

  it("switches between separate and repository while preserving repository_path when remembered", () => {
    expect(mobileProjectGroupingModeFromToggle(false, "repository")).toBe("separate");
    expect(mobileProjectGroupingModeFromToggle(false, "repository_path")).toBe("separate");
    expect(mobileProjectGroupingModeFromToggle(true, "separate")).toBe("repository");
    expect(mobileProjectGroupingModeFromToggle(true, "repository")).toBe("repository");
    expect(mobileProjectGroupingModeFromToggle(true, "repository_path")).toBe("repository_path");
  });
});
