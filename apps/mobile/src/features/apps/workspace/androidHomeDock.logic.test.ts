/**
 * [INPUT]: Enabled navigation tabs and active Android home tab selection.
 * [OUTPUT]: Unit tests for AndroidHomeDock tab state, compose button visibility, and icon mapping.
 * [POS]: Guards Android home bottom tab parity with the iOS WorkspaceTabDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  ANDROID_HOME_DOCK_BOTTOM_GAP,
  ANDROID_HOME_DOCK_CLEARANCE,
  ANDROID_HOME_DOCK_HEIGHT,
  ANDROID_HOME_TAB_ICONS,
  resolveAndroidHomeDockState,
  supportsAndroidHomeDockLiveBlur,
} from "./androidHomeDock.logic";

describe("resolveAndroidHomeDockState", () => {
  it("keeps Chats and Settings tabs plus compose on Chats Home even when developer tabs are enabled", () => {
    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["threads", "pullRequests", "issues", "workflows"],
        selectedTab: "threads",
      }),
    ).toEqual({
      tabs: ["threads", "settings"],
      selected: "threads",
      showCompose: true,
      tabPillMaxWidth: 192,
    });
  });

  it("selects Settings while keeping the compose button visible on Settings Home", () => {
    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["threads", "pullRequests"],
        selectedTab: "settings",
      }),
    ).toEqual({
      tabs: ["threads", "settings"],
      selected: "settings",
      showCompose: true,
      tabPillMaxWidth: 192,
    });
  });

  it("falls back to a compact Settings-only pill without compose when Chats is hidden", () => {
    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["pullRequests", "issues"],
        selectedTab: "threads",
      }),
    ).toEqual({
      tabs: ["settings"],
      selected: "settings",
      showCompose: false,
      tabPillMaxWidth: 68,
    });
  });

  it("matches iOS outline/filled symbol pairs and reserves clearance above the dock", () => {
    expect(ANDROID_HOME_TAB_ICONS).toEqual({
      threads: { default: "text.bubble", selected: "text.bubble.fill" },
      settings: { default: "gearshape", selected: "gearshape.fill" },
    });
    expect(ANDROID_HOME_DOCK_CLEARANCE).toBeGreaterThan(
      ANDROID_HOME_DOCK_HEIGHT + ANDROID_HOME_DOCK_BOTTOM_GAP,
    );
  });

  it("enables hardware live blur only on Android 12+ (API 31+)", () => {
    expect(supportsAndroidHomeDockLiveBlur(30)).toBe(false);
    expect(supportsAndroidHomeDockLiveBlur(31)).toBe(true);
    expect(supportsAndroidHomeDockLiveBlur(37)).toBe(true);
    expect(supportsAndroidHomeDockLiveBlur(Number.NaN)).toBe(false);
  });
});
