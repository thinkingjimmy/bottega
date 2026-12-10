import { describe, expect, it } from "vite-plus/test";
import {
  NAVIGATION_TAB_ORDER,
  enabledNavigationTabs,
  resolveNavigationTabOrder,
} from "./navigation-tab-order";

describe("navigation tab order", () => {
  it("fills missing sections and drops removed placeholders, duplicates, and Settings", () => {
    expect(
      resolveNavigationTabOrder(["usage", "issues", "home", "inbox", "settings", "issues", null]),
    ).toEqual(["issues", "threads", "pullRequests"]);
    expect(resolveNavigationTabOrder()).toEqual(NAVIGATION_TAB_ORDER);
  });

  it("enables Chats, Pull requests, and Issues by default", () => {
    expect(enabledNavigationTabs()).toEqual(NAVIGATION_TAB_ORDER);
  });
});
