import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, sidebarRowLayoutProblem } from "./sidebarRowLayout.ts";

describe("sidebarRowLayoutProblem", () => {
  it("accepts the default stored layout", () => {
    expect(sidebarRowLayoutProblem(DEFAULT_STORED_SIDEBAR_ROW_LAYOUT)).toBeNull();
  });

  it.each([
    [{ ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, side: [] }, '"side" is not a line'],
    [{ ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, keep: ["bottom,middle"] }, "`keep` must be"],
    [
      {
        ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
        top: ["projectIcon", "title:bold", "spacer", "time"],
      },
      'not "bold"',
    ],
    [{ ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, middle: ["time"] }, '"time" appears more'],
    [
      {
        ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
        top: ["projectIcon", "spacer", "time"],
        hidden: [...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.hidden, "title"],
      },
      "title cannot",
    ],
    [
      {
        ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
        hidden: DEFAULT_STORED_SIDEBAR_ROW_LAYOUT.hidden.filter((item) => item !== "branch:wide"),
      },
      "Missing: branch",
    ],
    [{ ...DEFAULT_STORED_SIDEBAR_ROW_LAYOUT, middle: Array(7).fill("spacer") }, "at most 6"],
  ])("refuses %j", (layout, problem) => {
    expect(sidebarRowLayoutProblem(layout)).toContain(problem);
  });
});
