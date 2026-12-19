/**
 * [INPUT]: Enabled navigation tabs, active destination, remembered Track sub-tab, and localized labels.
 * [OUTPUT]: Unit tests for fixed home dock slots (Chats | Space | Track | Settings), Track degradation, and iOS descriptors.
 * [POS]: Guards the shared cross-platform fixed home dock slot model.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  homeDockSlotKeyForTab,
  resolveHomeDockPillMaxWidth,
  resolveHomeDockSlots,
  resolveRememberedTrackTab,
  type HomeDockLabels,
} from "./homeDockSlots.logic";
import { iosTabIdForSlot, toIosNativeTabDescriptors } from "./iosHomeDockDescriptors";

const LABELS: HomeDockLabels = {
  chats: "Chats",
  space: "Space",
  track: "Track",
  pullRequests: "Pull requests",
  issues: "Issues",
  settings: "Settings",
};

describe("homeDockSlots.logic", () => {
  it("resolves the fixed 4-slot order Chats | Space | Track | Settings when PRs and Issues are both enabled", () => {
    const state = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      labels: LABELS,
    });

    expect(state.slots.map((slot) => [slot.slotRole, slot.key, slot.label, slot.active])).toEqual([
      ["chats", "tab:threads", "Chats", true],
      ["space", "tab:space", "Space", false],
      ["track", "tab:track", "Track", false],
      ["settings", "tab:settings", "Settings", false],
    ]);
    expect(state.slots[2]?.icon).toBe("git.track");
    expect(state.slots[2]?.selectedIcon).toBe("git.track.fill");
    expect(state.slots[2]?.customIcon).toBe("track");
    expect(state.slots[2]?.target).toEqual({ kind: "tab", tab: "pullRequests" });
    expect(state.activeIndex).toBe(0);
    expect(state.tabPillMaxWidth).toBe(resolveHomeDockPillMaxWidth(4));
  });

  it("remembers sharedSlotTab on Track and keeps Track active for both Pull requests and Issues", () => {
    const fromChats = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      rememberedTrackTab: "issues",
      labels: LABELS,
    });
    expect(fromChats.slots[2]?.target).toEqual({ kind: "tab", tab: "issues" });

    const onPullRequests = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "pullRequests",
      settingsOpen: false,
      rememberedTrackTab: "issues",
      labels: LABELS,
    });
    expect(onPullRequests.activeIndex).toBe(2);
    expect(onPullRequests.slots[2]?.active).toBe(true);
    expect(onPullRequests.slots[2]?.target).toEqual({ kind: "tab", tab: "pullRequests" });

    const onIssues = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "issues",
      settingsOpen: false,
      rememberedTrackTab: "pullRequests",
      labels: LABELS,
    });
    expect(onIssues.activeIndex).toBe(2);
    expect(onIssues.slots[2]?.active).toBe(true);
    expect(onIssues.slots[2]?.target).toEqual({ kind: "tab", tab: "issues" });
  });

  it("highlights fixed Space in Slot 2 and Settings in Slot 4", () => {
    const onSpace = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "space",
      settingsOpen: false,
      labels: LABELS,
    });
    expect(onSpace.activeIndex).toBe(1);
    expect(onSpace.slots[1]?.active).toBe(true);

    const onSettings = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "space",
      settingsOpen: true,
      labels: LABELS,
    });
    expect(onSettings.activeIndex).toBe(3);
    expect(onSettings.slots[3]?.active).toBe(true);
  });

  it("degrades Track naturally when only Pull requests, only Issues, or neither is enabled", () => {
    const prOnly = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests"],
      selectedTab: "pullRequests",
      settingsOpen: false,
      rememberedTrackTab: "issues",
      labels: LABELS,
    });
    expect(prOnly.slots.map((slot) => [slot.key, slot.customIcon, slot.label])).toEqual([
      ["tab:threads", undefined, "Chats"],
      ["tab:space", "space", "Space"],
      ["tab:pullRequests", "pullRequest", "Pull requests"],
      ["tab:settings", undefined, "Settings"],
    ]);
    expect(prOnly.slots[2]?.icon).toBe("git.track");
    expect(prOnly.slots[2]?.selectedIcon).toBe("git.track.fill");
    expect(prOnly.activeIndex).toBe(2);

    const issuesOnly = resolveHomeDockSlots({
      enabledTabs: ["threads", "issues"],
      selectedTab: "issues",
      settingsOpen: false,
      rememberedTrackTab: "pullRequests",
      labels: LABELS,
    });
    expect(issuesOnly.slots.map((slot) => [slot.key, slot.customIcon, slot.label])).toEqual([
      ["tab:threads", undefined, "Chats"],
      ["tab:space", "space", "Space"],
      ["tab:issues", "issue", "Issues"],
      ["tab:settings", undefined, "Settings"],
    ]);
    expect(issuesOnly.slots[2]?.icon).toBe("git.issue");
    expect(issuesOnly.slots[2]?.selectedIcon).toBe("git.issue.fill");
    expect(issuesOnly.activeIndex).toBe(2);

    const neither = resolveHomeDockSlots({
      enabledTabs: ["threads"],
      selectedTab: "threads",
      settingsOpen: false,
      labels: LABELS,
    });
    expect(neither.slots.map((slot) => slot.key)).toEqual([
      "tab:threads",
      "tab:space",
      "tab:settings",
    ]);
    expect(neither.tabPillMaxWidth).toBe(resolveHomeDockPillMaxWidth(3));
    expect(
      resolveRememberedTrackTab({
        enabledTabs: ["threads"],
        selectedTab: "threads",
        settingsOpen: false,
      }),
    ).toBeNull();
  });

  it("maps workspace tabs to slot keys and builds clean iOS native descriptors without long-press metadata", () => {
    expect(
      homeDockSlotKeyForTab("pullRequests", ["threads", "pullRequests", "issues"], false),
    ).toBe("tab:track");
    expect(homeDockSlotKeyForTab("issues", ["threads", "pullRequests", "issues"], false)).toBe(
      "tab:track",
    );
    expect(homeDockSlotKeyForTab("issues", ["threads", "issues"], false)).toBe("tab:issues");
    expect(homeDockSlotKeyForTab("space", ["threads"], false)).toBe("tab:space");

    const state = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      labels: LABELS,
    });
    expect(state.slots.map(iosTabIdForSlot)).toEqual(["threads", "space", "track", "settings"]);
    expect(toIosNativeTabDescriptors(state.slots)).toEqual([
      {
        id: "threads",
        label: "Chats",
        symbol: "text.bubble",
        selectedSymbol: "text.bubble.fill",
      },
      {
        id: "space",
        label: "Space",
        symbol: "bottega.space",
        selectedSymbol: "bottega.space.fill",
        customIcon: "space",
      },
      {
        id: "track",
        label: "Track",
        symbol: "git.track",
        selectedSymbol: "git.track.fill",
        customIcon: "track",
      },
      {
        id: "settings",
        label: "Settings",
        symbol: "gearshape",
        selectedSymbol: "gearshape.fill",
      },
    ]);
  });
});
