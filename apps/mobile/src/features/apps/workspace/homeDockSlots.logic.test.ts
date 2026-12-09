/**
 * [INPUT]: Enabled tabs, persisted slot preferences, and multi-host pinned Apps/Base summaries.
 * [OUTPUT]: Unit tests for 1+2+1 dock slot resolution, Slot 2/3 mutual exclusion, E2 Slot 4 memory, and preference sanitization.
 * [POS]: Covers shared mobile bottom dock logic across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_APP_ID, EnvironmentId, ProjectId, type AppSummary } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import {
  collectPinnedDockApps,
  homeDockTargetKey,
  replaceDirectSlot,
  resolveHomeDockSlots,
  resolveOverflowSwitcherOptions,
  resolveSlotReplaceOptions,
  sanitizeHomeDockDirectSlots,
  sanitizeHomeDockSlotTarget,
  type HomeDockAppTarget,
  type HomeDockLabels,
} from "./homeDockSlots.logic";
import { iosTabIdForSlot, toIosNativeTabDescriptors } from "./iosHomeDockDescriptors";

const ENV = EnvironmentId.make("env-1");
const PROJECT = ProjectId.make("proj-1");

const LABELS: HomeDockLabels = {
  chats: "Chats",
  pullRequests: "Pull requests",
  issues: "Issues",
  settings: "Settings",
  base: "Base",
};

const BASE_SUMMARY: AppSummary = {
  projectId: PROJECT,
  appId: BOTTEGA_BASE_APP_ID,
  projectName: "bottega",
  name: "Base",
  description: "",
  icon: "table-2",
  pinned: true,
  builtIn: true,
  baseTablePins: ["Tasks"],
};

const EXPENSE_SUMMARY: AppSummary = {
  projectId: PROJECT,
  appId: "expense-log",
  projectName: "personal",
  name: "Expense Log",
  description: "",
  icon: "app-window",
  pinned: true,
  builtIn: false,
};

const UNPINNED_SUMMARY: AppSummary = {
  ...EXPENSE_SUMMARY,
  appId: "hidden-app",
  name: "Hidden",
  pinned: false,
};

describe("collectPinnedDockApps", () => {
  it("collects pinned root Base, pinned Base tables, and pinned project Apps while skipping unpinned ones", () => {
    const pinned = collectPinnedDockApps([
      { environmentId: ENV, apps: [BASE_SUMMARY, EXPENSE_SUMMARY, UNPINNED_SUMMARY] },
    ]);
    expect(
      pinned.map((item) => ({ name: item.name, kind: item.appKind, icon: item.icon })),
    ).toEqual([
      { name: "Base", kind: "base", icon: "square.grid.2x2" },
      { name: "Tasks", kind: "table", icon: "tablecells" },
      { name: "Expense Log", kind: "app", icon: "macwindow" },
    ]);
  });
});

describe("resolveHomeDockSlots & menus", () => {
  it("defaults to Chats + Pull requests + Issues + Settings(↕) when no custom slots are saved", () => {
    const state = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      pinnedApps: [],
      labels: LABELS,
    });

    expect(state.slots.map((slot) => [slot.slotRole, slot.key, slot.showSwitcherChevron])).toEqual([
      ["chats", "tab:threads", false],
      ["direct-0", "tab:pullRequests", false],
      ["direct-1", "tab:issues", false],
      ["overflow", "tab:settings", true],
    ]);
    expect(state.activeIndex).toBe(0);
    expect(state.tabPillMaxWidth).toBe(304);
  });

  it("remembers a non-frontline app in Slot 4 and excludes frontline direct slots from Slot 4 switcher", () => {
    const pinned = collectPinnedDockApps([
      { environmentId: ENV, apps: [BASE_SUMMARY, EXPENSE_SUMMARY] },
    ]);
    const baseTarget = pinned[0]!.target;
    const expenseTarget = pinned[2]!.target;

    const state = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "pullRequests" }],
      overflowSelection: expenseTarget,
      pinnedApps: pinned,
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });

    expect(
      state.slots.map((slot) => [slot.slotRole, slot.label, slot.showSwitcherChevron]),
    ).toEqual([
      ["chats", "Chats", false],
      ["direct-0", "Base", false],
      ["direct-1", "Pull requests", false],
      ["overflow", "Expense Log", true],
    ]);

    const switcher = resolveOverflowSwitcherOptions({
      direct: state.direct,
      remembered: state.remembered,
      enabledTabs: ["threads", "pullRequests", "issues"],
      pinnedApps: pinned,
      labels: LABELS,
    });
    expect(switcher.items.map((item) => [item.label, item.isSelected])).toEqual([
      ["Tasks", false],
      ["Expense Log", true],
      ["Issues", false],
    ]);
    expect(switcher.settingsItem.label).toBe("Settings");
    expect(switcher.settingsItem.isSelected).toBe(false);
  });

  it("backfills unpinned direct slots, falls Slot 4 back to Settings, and validates catalog readiness per host", () => {
    const pinned = collectPinnedDockApps([{ environmentId: ENV, apps: [BASE_SUMMARY] }]);
    const baseTarget = pinned[0]!.target;
    const offlineEnv = "env-offline" as EnvironmentId;
    const offlineApp: HomeDockAppTarget = {
      kind: "app",
      environmentId: offlineEnv,
      projectId: PROJECT,
      appId: "notes",
      label: "Notes",
      appKind: "app",
    };

    const promoted = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "pullRequests" }],
      overflowSelection: baseTarget,
      pinnedApps: pinned,
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(promoted.remembered).toEqual({ kind: "tab", tab: "settings" });

    // Unpinning a direct-slot App on a connected host backfills the slot with an eligible default
    // tab without duplicating the other direct slot, while preserving an App on an offline host.
    const unpinnedDirect = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, offlineApp],
      overflowSelection: baseTarget,
      pinnedApps: [],
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(unpinnedDirect.direct).toEqual([{ kind: "tab", tab: "pullRequests" }, offlineApp]);
    expect(unpinnedDirect.slots.map((slot) => [slot.slotRole, slot.label])).toEqual([
      ["chats", "Chats"],
      ["direct-0", "Pull requests"],
      ["direct-1", "Notes"],
      ["overflow", "Settings"],
    ]);
    expect(unpinnedDirect.remembered).toEqual({ kind: "tab", tab: "settings" });

    // Backfill skips the tab already occupying the sibling direct slot.
    const unpinnedWithoutDuplicate = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "pullRequests" }],
      pinnedApps: [],
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(unpinnedWithoutDuplicate.direct).toEqual([
      { kind: "tab", tab: "issues" },
      { kind: "tab", tab: "pullRequests" },
    ]);

    // When the only enabled built-in direct tab is already in the sibling slot, backfill falls
    // back to another pinned App so the direct slot stays replaceable.
    const remainingPinned = collectPinnedDockApps([
      { environmentId: ENV, apps: [EXPENSE_SUMMARY] },
    ]);
    const backfilledWithPinned = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "pullRequests" }],
      pinnedApps: remainingPinned,
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(backfilledWithPinned.direct).toEqual([
      remainingPinned[0]!.target,
      { kind: "tab", tab: "pullRequests" },
    ]);
  });

  it("enforces mutual exclusion in Slot 2/3 replacement choices and replaceDirectSlot", () => {
    const pinned = collectPinnedDockApps([
      { environmentId: ENV, apps: [BASE_SUMMARY, EXPENSE_SUMMARY] },
    ]);
    const baseTarget = pinned[0]!.target;
    const direct = [baseTarget, { kind: "tab", tab: "pullRequests" as const }] as const;

    const slot0Choices = resolveSlotReplaceOptions({
      slotIndex: 0,
      direct,
      enabledTabs: ["threads", "pullRequests", "issues"],
      pinnedApps: pinned,
      labels: LABELS,
    });
    // Pull requests is in Slot 3 so it must NOT appear in Slot 2's replacement choices.
    expect(slot0Choices.map((item) => [item.label, item.isSelected])).toEqual([
      ["Base", true],
      ["Tasks", false],
      ["Expense Log", false],
      ["Issues", false],
    ]);

    // Attempting to place the other slot's target is rejected cleanly.
    expect(replaceDirectSlot(direct, 0, { kind: "tab", tab: "pullRequests" })).toEqual(direct);
    expect(replaceDirectSlot(direct, 0, { kind: "tab", tab: "issues" })).toEqual([
      { kind: "tab", tab: "issues" },
      { kind: "tab", tab: "pullRequests" },
    ]);
  });

  it("sanitizes persisted direct slots and overflow selections safely", () => {
    const appTarget: HomeDockAppTarget = {
      kind: "app",
      environmentId: ENV,
      projectId: PROJECT,
      appId: BOTTEGA_BASE_APP_ID,
      label: "Base",
      appKind: "base",
    };

    expect(
      sanitizeHomeDockSlotTarget({ kind: "tab", tab: "settings" }, { allowSettings: false }),
    ).toBeNull();
    expect(sanitizeHomeDockSlotTarget({ kind: "tab", tab: "settings" })).toEqual({
      kind: "tab",
      tab: "settings",
    });
    expect(sanitizeHomeDockSlotTarget(appTarget)).toEqual(appTarget);
    // Duplicate entries in saved direct slots are deduplicated.
    expect(sanitizeHomeDockDirectSlots([appTarget, { ...appTarget, label: "Duplicate" }])).toEqual([
      appTarget,
      null,
    ]);
    expect(homeDockTargetKey(appTarget)).toBe(homeDockTargetKey({ ...appTarget, label: "Other" }));
  });

  it("maps resolved slots to iOS native descriptors preserving built-in ids and Slot 4 chevron", () => {
    const pinned = collectPinnedDockApps([{ environmentId: ENV, apps: [BASE_SUMMARY] }]);
    const baseTarget = pinned[0]!.target;
    const state = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "pullRequests" }],
      pinnedApps: pinned,
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });

    expect(state.slots.map(iosTabIdForSlot)).toEqual([
      "threads",
      homeDockTargetKey(baseTarget),
      "pullRequests",
      "settings",
    ]);
    expect(toIosNativeTabDescriptors(state.slots)).toEqual([
      {
        id: "threads",
        label: "Chats",
        symbol: "text.bubble",
        selectedSymbol: "text.bubble.fill",
        showSwitcherChevron: false,
      },
      {
        id: homeDockTargetKey(baseTarget),
        label: "Base",
        symbol: "square.grid.2x2",
        showSwitcherChevron: false,
      },
      {
        id: "pullRequests",
        label: "Pull requests",
        symbol: PullRequestGlyph.pullRequest,
        customIcon: "pullRequest",
        showSwitcherChevron: false,
      },
      {
        id: "settings",
        label: "Settings",
        symbol: "gearshape",
        selectedSymbol: "gearshape.fill",
        showSwitcherChevron: true,
      },
    ]);
  });
});
