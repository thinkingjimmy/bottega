/**
 * [INPUT]: Enabled navigation tabs and active Android home tab selection.
 * [OUTPUT]: Unit tests for AndroidHomeDock tab state, compose button visibility, and icon mapping.
 * [POS]: Guards Android home bottom tab parity with the iOS WorkspaceTabDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import {
  ANDROID_HOME_DOCK_BOTTOM_GAP,
  ANDROID_HOME_DOCK_CLEARANCE,
  ANDROID_HOME_DOCK_HEIGHT,
  ANDROID_HOME_TAB_ICONS,
  resolveAndroidHomeDockState,
  supportsAndroidHomeDockLiveBlur,
} from "./androidHomeDock.logic";

describe("resolveAndroidHomeDockState", () => {
  it("groups Chats, Pull requests, Issues, and Settings plus compose on Home", () => {
    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["threads", "pullRequests", "issues", "workflows"],
        selectedTab: "threads",
      }),
    ).toEqual({
      tabs: ["threads", "pullRequests", "issues", "settings"],
      selected: "threads",
      showCompose: true,
      tabPillMaxWidth: 304,
    });
  });

  it("selects Pull requests or Issues while keeping the compose button visible", () => {
    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["threads", "pullRequests", "issues"],
        selectedTab: "pullRequests",
      }),
    ).toEqual({
      tabs: ["threads", "pullRequests", "issues", "settings"],
      selected: "pullRequests",
      showCompose: true,
      tabPillMaxWidth: 304,
    });

    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["threads", "pullRequests"],
        selectedTab: "settings",
      }),
    ).toEqual({
      tabs: ["threads", "pullRequests", "settings"],
      selected: "settings",
      showCompose: true,
      tabPillMaxWidth: 248,
    });
  });

  it("sizes two-tab and Settings-only pills compactly and hides compose when Chats is hidden", () => {
    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["threads"],
        selectedTab: "threads",
      }),
    ).toEqual({
      tabs: ["threads", "settings"],
      selected: "threads",
      showCompose: true,
      tabPillMaxWidth: 192,
    });

    expect(
      resolveAndroidHomeDockState({
        enabledTabs: ["pullRequests", "issues"],
        selectedTab: "threads",
      }),
    ).toEqual({
      tabs: ["pullRequests", "issues", "settings"],
      selected: "settings",
      showCompose: false,
      tabPillMaxWidth: 248,
    });

    expect(
      resolveAndroidHomeDockState({
        enabledTabs: [],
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
      pullRequests: {
        default: PullRequestGlyph.pullRequest,
        selected: PullRequestGlyph.pullRequest,
      },
      issues: { default: "git.issue", selected: "git.issue" },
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
