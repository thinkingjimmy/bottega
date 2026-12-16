/**
 * [INPUT]: Enabled tabs, persisted slot preferences, and multi-host pinned Apps/Base summaries.
 * [OUTPUT]: Checks dock slot resolution, saved and live pins, menu choices, and preference sanitization.
 * [POS]: Covers shared mobile bottom dock logic across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ConnectionBlockedError } from "@t3tools/client-runtime/connection";
import { BOTTEGA_BASE_APP_ID, EnvironmentId, ProjectId, type AppSummary } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import { dockAccessDenied } from "./homeDockPinCache";
import {
  HOME_DOCK_APPS_TARGET,
  HOME_DOCK_SPACE_TARGET,
  collectPinnedDockApps,
  collectPinnedDockArtifacts,
  homeDockTargetKey,
  reconcileHostDockCatalog,
  replaceDirectSlot,
  resolveHomeDockSlots,
  resolveOverflowSwitcherOptions,
  resolveSlotReplaceOptions,
  sanitizeHomeDockDirectSlots,
  sanitizeHomeDockSlotTarget,
  type HomeDockAppTarget,
  type HomeDockArtifactTarget,
  type HomeDockLabels,
} from "./homeDockSlots.logic";
import { iosTabIdForSlot, toIosNativeTabDescriptors } from "./iosHomeDockDescriptors";
import type { SpaceArtifactItem } from "../space/spaceTypes";

const ENV = EnvironmentId.make("env-1");
const PROJECT = ProjectId.make("proj-1");

const LABELS: HomeDockLabels = {
  chats: "Chats",
  pullRequests: "Pull requests",
  issues: "Issues",
  settings: "Settings",
  base: "Base",
  space: "Space",
  apps: "Apps",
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
    const pinnedWithoutBaseLabel = collectPinnedDockApps([
      { environmentId: ENV, apps: [BASE_SUMMARY, EXPENSE_SUMMARY, UNPINNED_SUMMARY] },
    ]);
    expect(
      pinnedWithoutBaseLabel.map((item) => ({
        name: item.name,
        subtitle: item.subtitle,
        kind: item.appKind,
        icon: item.icon,
      })),
    ).toEqual([
      { name: "Base", subtitle: "bottega", kind: "base", icon: "square.grid.2x2" },
      { name: "Tasks", subtitle: "bottega", kind: "table", icon: "tablecells" },
      { name: "Expense Log", subtitle: "personal", kind: "app", icon: "macwindow" },
    ]);

    const pinnedWithBaseLabel = collectPinnedDockApps(
      [{ environmentId: ENV, apps: [BASE_SUMMARY] }],
      LABELS.base,
    );
    expect(pinnedWithBaseLabel.find((item) => item.appKind === "table")?.subtitle).toBe(
      "Base · bottega",
    );
  });

  it("retains loaded host catalogs across transient session/list failures and clears on denial or removal", () => {
    const offline = {
      environmentId: ENV,
      denied: false,
      apps: null,
      cachedApps: [{ ...BASE_SUMMARY, pinned: false }],
    };
    const restored = reconcileHostDockCatalog(new Map(), [offline]);
    expect(collectPinnedDockApps(restored.entries).map((item) => item.name)).toEqual(["Tasks"]);

    // Disabling a computer preserves its cache. Removing it invalidates saved selections.
    const disabled = reconcileHostDockCatalog(
      restored.byEnvironment,
      [],
      undefined,
      new Set([ENV]),
    );
    expect(disabled.entries).toEqual([]);
    const enabled = reconcileHostDockCatalog(
      disabled.byEnvironment,
      [offline],
      disabled.unavailableEnvironmentIds,
    );
    expect(enabled.entries).toEqual(restored.entries);

    const initial = reconcileHostDockCatalog(restored.byEnvironment, [
      { ...offline, apps: [BASE_SUMMARY] },
    ]);
    expect(collectPinnedDockApps(initial.entries, LABELS.base).map((item) => item.name)).toEqual([
      "Base",
      "Tasks",
    ]);
    expect(initial.readyEnvironmentIds.has(ENV)).toBe(true);

    // Transient session refresh failure keeps the last displayed catalog and authoritative readiness.
    const afterSessionFailure = reconcileHostDockCatalog(initial.byEnvironment, [
      { environmentId: ENV, denied: false, apps: null },
    ]);
    expect(
      collectPinnedDockApps(afterSessionFailure.entries, LABELS.base).map((item) => item.name),
    ).toEqual(["Base", "Tasks"]);
    expect(afterSessionFailure.readyEnvironmentIds.has(ENV)).toBe(true);

    // Unpinning empties the catalog; a subsequent failed refresh must keep it authoritative so the saved slot stays evicted.
    const afterUnpin = reconcileHostDockCatalog(afterSessionFailure.byEnvironment, [
      { environmentId: ENV, denied: false, apps: [] },
    ]);
    const afterFailedRefresh = reconcileHostDockCatalog(afterUnpin.byEnvironment, [offline]);
    expect(collectPinnedDockApps(afterFailedRefresh.entries)).toEqual([]);
    expect(afterFailedRefresh.readyEnvironmentIds.has(ENV)).toBe(true);
    const baseTarget = collectPinnedDockApps(initial.entries, LABELS.base)[0]!.target;
    const resolvedAfterFailure = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "issues" }],
      pinnedApps: collectPinnedDockApps(afterFailedRefresh.entries, LABELS.base),
      readyEnvironmentIds: afterFailedRefresh.readyEnvironmentIds,
      labels: LABELS,
    });
    expect(resolvedAfterFailure.direct).toEqual([
      { kind: "tab", tab: "pullRequests" },
      { kind: "tab", tab: "issues" },
    ]);

    // A credential can be refused before the first session lookup.
    const failure = new ConnectionBlockedError({
      reason: "authentication",
      detail: "Credential revoked",
      hop: "server",
    });
    const afterDenial = reconcileHostDockCatalog(afterSessionFailure.byEnvironment, [
      { ...offline, denied: dockAccessDenied(AsyncResult.initial(), failure) },
    ]);
    expect(afterDenial.entries).toEqual([]);
    expect(afterDenial.unavailableEnvironmentIds.has(ENV)).toBe(true);
    const pending = reconcileHostDockCatalog(
      afterDenial.byEnvironment,
      [offline],
      afterDenial.unavailableEnvironmentIds,
    );
    expect(pending.entries).toEqual([]);
    expect(pending.unavailableEnvironmentIds.has(ENV)).toBe(true);
    const resolvedAfterDenial = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "issues" }],
      overflowSelection: baseTarget,
      pinnedApps: collectPinnedDockApps(afterDenial.entries, LABELS.base),
      readyEnvironmentIds: afterDenial.readyEnvironmentIds,
      unavailableEnvironmentIds: afterDenial.unavailableEnvironmentIds,
      labels: LABELS,
    });
    expect(resolvedAfterDenial.direct).toEqual([
      { kind: "tab", tab: "pullRequests" },
      { kind: "tab", tab: "issues" },
    ]);
    expect(resolvedAfterDenial.remembered).toEqual({ kind: "tab", tab: "settings" });

    const afterRemoval = reconcileHostDockCatalog(
      afterSessionFailure.byEnvironment,
      [],
      afterSessionFailure.unavailableEnvironmentIds,
    );
    expect(afterRemoval.entries).toEqual([]);
    expect(afterRemoval.byEnvironment.size).toBe(0);
    expect(afterRemoval.unavailableEnvironmentIds.has(ENV)).toBe(true);
    // A later refresh must not revive a removed computer's saved slots.
    const afterNextRefresh = reconcileHostDockCatalog(
      afterRemoval.byEnvironment,
      [],
      afterRemoval.unavailableEnvironmentIds,
    );
    expect(afterNextRefresh.unavailableEnvironmentIds.has(ENV)).toBe(true);
    const resolvedAfterRemoval = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [baseTarget, { kind: "tab", tab: "issues" }],
      overflowSelection: baseTarget,
      pinnedApps: collectPinnedDockApps(afterNextRefresh.entries, LABELS.base),
      readyEnvironmentIds: afterNextRefresh.readyEnvironmentIds,
      unavailableEnvironmentIds: afterNextRefresh.unavailableEnvironmentIds,
      knownEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(resolvedAfterRemoval.direct).toEqual([
      { kind: "tab", tab: "pullRequests" },
      { kind: "tab", tab: "issues" },
    ]);
    expect(resolvedAfterRemoval.remembered).toEqual({ kind: "tab", tab: "settings" });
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

    const choices = {
      direct: state.direct,
      remembered: state.remembered,
      enabledTabs: ["threads", "pullRequests", "issues"],
      pinnedApps: pinned,
      labels: LABELS,
    } as const;
    const switcher = resolveOverflowSwitcherOptions(choices);
    expect(switcher.items.map((item) => [item.label, item.isSelected])).toEqual([
      ["Space", false],
      ["Apps", false],
      ["Tasks", false],
      ["Expense Log", true],
      ["Issues", false],
    ]);
    expect(switcher.settingsItem.label).toBe("Settings");
    expect(switcher.settingsItem.isSelected).toBe(false);
    // A saved selection alone cannot establish that the app is still pinned.
    const empty = resolveOverflowSwitcherOptions({ ...choices, pinnedApps: [] });
    expect(empty.items.map((item) => item.label)).toEqual(["Space", "Apps", "Issues"]);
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
      ["Space", false],
      ["Apps", false],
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

    // Space migrates from legacy screen target to built-in tab; Apps stays a screen target.
    expect(sanitizeHomeDockSlotTarget(HOME_DOCK_SPACE_TARGET)).toEqual(HOME_DOCK_SPACE_TARGET);
    expect(sanitizeHomeDockSlotTarget({ kind: "screen", screen: "space" })).toEqual(
      HOME_DOCK_SPACE_TARGET,
    );
    expect(sanitizeHomeDockSlotTarget(HOME_DOCK_APPS_TARGET)).toEqual(HOME_DOCK_APPS_TARGET);
    expect(sanitizeHomeDockSlotTarget({ kind: "screen", screen: "unknown" })).toBeNull();

    const artifactTarget: HomeDockArtifactTarget = {
      kind: "artifact",
      environmentId: ENV,
      projectId: PROJECT,
      artifactId: "art_abcdefghij",
      artifactType: "design",
      label: "Space UX",
    };
    expect(sanitizeHomeDockSlotTarget(artifactTarget)).toEqual(artifactTarget);
    expect(
      sanitizeHomeDockSlotTarget({ ...artifactTarget, artifactType: "invalid-type" }),
    ).toBeNull();
  });

  it("supports Space, Apps, and pinned Open Artifacts in dock menus while keeping strictly 4 left-pill buttons", () => {
    const pinnedArtifacts: SpaceArtifactItem[] = [
      {
        key: `artifact:${ENV}:art_design12345`,
        kind: "artifact",
        creationKind: "design",
        environmentId: ENV,
        projectId: PROJECT,
        projectKey: `${ENV}:${PROJECT}`,
        projectName: "bottega",
        artifactId: "art_design12345",
        artifactType: "design",
        title: "Space UX",
        pinned: true,
        openedAt: 100,
        updatedAt: 100,
        createdAt: 100,
      },
      {
        key: `artifact:${ENV}:art_unpinned999`,
        kind: "artifact",
        creationKind: "docs",
        environmentId: ENV,
        projectId: PROJECT,
        projectKey: `${ENV}:${PROJECT}`,
        projectName: "bottega",
        artifactId: "art_unpinned999",
        artifactType: "docs",
        title: "Draft",
        pinned: false,
        openedAt: 90,
        updatedAt: 90,
        createdAt: 90,
      },
    ];
    const collectedArtifacts = collectPinnedDockArtifacts(pinnedArtifacts);
    expect(collectedArtifacts.map((item) => [item.name, item.icon])).toEqual([
      ["Space UX", "paintpalette"],
    ]);

    const state = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [HOME_DOCK_SPACE_TARGET, { kind: "tab", tab: "issues" }],
      overflowSelection: HOME_DOCK_APPS_TARGET,
      pinnedApps: collectedArtifacts,
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });

    // Strictly 4 buttons on left pill.
    expect(state.slots).toHaveLength(4);
    expect(state.slots.map((slot) => [slot.slotRole, slot.key, slot.label])).toEqual([
      ["chats", "tab:threads", "Chats"],
      ["direct-0", "tab:space", "Space"],
      ["direct-1", "tab:issues", "Issues"],
      ["overflow", "screen:apps", "Apps"],
    ]);

    // Space stays selected as a workspace tab while Apps remains a transient screen push.
    const descriptors = toIosNativeTabDescriptors(state.slots);
    expect(descriptors[1]?.id).toBe("space");
    expect(descriptors[1]?.transientSelection).toBe(false);
    expect(descriptors[3]?.transientSelection).toBe(true);

    // Selecting Space highlights its dock slot directly (whether in Slot 2/3 or Slot 4).
    const spaceActive = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "space",
      settingsOpen: false,
      directSlots: [HOME_DOCK_SPACE_TARGET, { kind: "tab", tab: "issues" }],
      overflowSelection: HOME_DOCK_APPS_TARGET,
      pinnedApps: collectedArtifacts,
      readyEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(spaceActive.activeIndex).toBe(1);
    expect(spaceActive.slots[1]?.active).toBe(true);

    const spaceOverflowActive = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "space",
      settingsOpen: false,
      directSlots: [
        { kind: "tab", tab: "pullRequests" },
        { kind: "tab", tab: "issues" },
      ],
      overflowSelection: HOME_DOCK_SPACE_TARGET,
      pinnedApps: [],
      labels: LABELS,
    });
    expect(spaceOverflowActive.activeIndex).toBe(3);
    expect(spaceOverflowActive.slots[3]?.active).toBe(true);

    // Opening Space when it is not in Slot 2/3 (e.g. from Apps directory or after replacing
    // its direct slot) surfaces Space in Slot 4 instead of highlighting a stale overflow target,
    // while displaced non-Space tabs (e.g. Pull requests) keep Settings in Slot 4.
    const spaceFromAppsDirectory = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "space",
      settingsOpen: false,
      directSlots: [
        { kind: "tab", tab: "pullRequests" },
        { kind: "tab", tab: "issues" },
      ],
      overflowSelection: HOME_DOCK_APPS_TARGET,
      pinnedApps: [],
      labels: LABELS,
    });
    expect(spaceFromAppsDirectory.activeIndex).toBe(3);
    expect(spaceFromAppsDirectory.slots[3]?.key).toBe("tab:space");
    expect(spaceFromAppsDirectory.slots[3]?.label).toBe("Space");
    expect(spaceFromAppsDirectory.slots[3]?.active).toBe(true);
    expect(spaceFromAppsDirectory.remembered).toEqual(HOME_DOCK_SPACE_TARGET);

    const spaceWithSettingsOpen = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "space",
      settingsOpen: true,
      directSlots: [
        { kind: "tab", tab: "pullRequests" },
        { kind: "tab", tab: "issues" },
      ],
      pinnedApps: [],
      labels: LABELS,
    });
    expect(spaceWithSettingsOpen.slots[3]?.key).toBe("tab:settings");
    expect(spaceWithSettingsOpen.slots[3]?.active).toBe(true);

    const displacedPullRequests = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "pullRequests",
      settingsOpen: false,
      directSlots: [HOME_DOCK_SPACE_TARGET, { kind: "tab", tab: "issues" }],
      pinnedApps: [],
      labels: LABELS,
    });
    expect(displacedPullRequests.slots[3]?.key).toBe("tab:settings");
    expect(displacedPullRequests.slots[3]?.active).toBe(true);

    // Overflow switcher excludes Space (already in Slot 2) and highlights Apps.
    const overflow = resolveOverflowSwitcherOptions({
      direct: state.direct,
      remembered: state.remembered,
      enabledTabs: ["threads", "pullRequests", "issues"],
      pinnedApps: collectedArtifacts,
      labels: LABELS,
    });
    expect(overflow.items.map((item) => [item.label, item.isSelected])).toEqual([
      ["Apps", true],
      ["Space UX", false],
      ["Pull requests", false],
    ]);

    // Artifact slot readiness is tracked independently from App catalog readiness:
    // when the App list loads before the artifact list, a saved artifact slot stays preserved.
    const savedArtifactTarget = collectedArtifacts[0]!.target;
    const appReadyArtifactsLoading = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [savedArtifactTarget, { kind: "tab", tab: "issues" }],
      pinnedApps: [],
      readyEnvironmentIds: new Set([ENV]),
      artifactReadyEnvironmentIds: new Set(),
      knownEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(appReadyArtifactsLoading.slots[1]?.key).toBe(homeDockTargetKey(savedArtifactTarget));

    // Once the artifact catalog IS ready and no longer lists that artifact as pinned, it falls back.
    const artifactsReadyUnpinned = resolveHomeDockSlots({
      enabledTabs: ["threads", "pullRequests", "issues"],
      selectedTab: "threads",
      settingsOpen: false,
      directSlots: [savedArtifactTarget, { kind: "tab", tab: "issues" }],
      pinnedApps: [],
      readyEnvironmentIds: new Set([ENV]),
      artifactReadyEnvironmentIds: new Set([ENV]),
      knownEnvironmentIds: new Set([ENV]),
      labels: LABELS,
    });
    expect(artifactsReadyUnpinned.slots[1]?.key).toBe("tab:pullRequests");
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
        longPressEnabled: false,
        transientSelection: false,
      },
      {
        id: homeDockTargetKey(baseTarget),
        label: "Base",
        symbol: "square.grid.2x2",
        showSwitcherChevron: false,
        longPressEnabled: true,
        transientSelection: true,
      },
      {
        id: "pullRequests",
        label: "Pull requests",
        symbol: PullRequestGlyph.pullRequest,
        customIcon: "pullRequest",
        showSwitcherChevron: false,
        longPressEnabled: true,
        transientSelection: false,
      },
      {
        id: "settings",
        label: "Settings",
        symbol: "gearshape",
        selectedSymbol: "gearshape.fill",
        showSwitcherChevron: true,
        longPressEnabled: true,
        transientSelection: false,
      },
    ]);
  });
});
