/**
 * [INPUT]: Enabled navigation tabs, saved dock slots, live and cached App and Base pins, and localized labels.
 * [OUTPUT]: Resolved 1+2+1 bottom dock slots, E2 remembered overflow switcher options, Slot 2/3 replacement choices, and preference sanitizers.
 * [POS]: Pure cross-platform state model shared by AndroidHomeDock and iOS WorkspaceTabDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, OpenArtifactTypeId, ProjectId, ThreadId } from "@t3tools/contracts";
import { BOTTEGA_BASE_APP_ID, baseTableRoute } from "@t3tools/contracts/baseRoutes";
import { isOpenArtifactTypeId } from "@t3tools/contracts/openArtifactTypes";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import type { DockAppSummary } from "./homeDockPinCache";
import type { SpaceArtifactItem, SpaceArtifactThreadState } from "../space/spaceTypes";

export type HomeDockDirectTab = "pullRequests" | "issues";
export type HomeDockBuiltInTab = HomeDockDirectTab | "settings";
export type HomeDockScreen = "space" | "apps";
export type HomeDockAppKind = "base" | "table" | "app" | "artifact";

export interface HomeDockScreenTarget {
  readonly kind: "screen";
  readonly screen: HomeDockScreen;
}

export interface HomeDockArtifactTarget {
  readonly kind: "artifact";
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly projectName?: string;
  readonly artifactId: string;
  readonly artifactType: OpenArtifactTypeId;
  readonly label?: string;
  readonly url?: string;
  readonly threadId?: ThreadId;
  readonly threadState?: SpaceArtifactThreadState;
  readonly threadTitle?: string | null;
}

export interface HomeDockAppTarget {
  readonly kind: "app";
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId: string;
  readonly route?: string;
  readonly label?: string;
  readonly appKind?: Exclude<HomeDockAppKind, "artifact">;
}

export interface HomeDockTabTarget {
  readonly kind: "tab";
  readonly tab: HomeDockBuiltInTab;
}

export type HomeDockSlotTarget =
  | HomeDockTabTarget
  | HomeDockScreenTarget
  | HomeDockAppTarget
  | HomeDockArtifactTarget;
export type HomeDockDirectSlots = readonly [HomeDockSlotTarget | null, HomeDockSlotTarget | null];

export interface HomeDockPinnedApp {
  readonly key: string;
  readonly target: HomeDockAppTarget | HomeDockArtifactTarget;
  readonly name: string;
  readonly subtitle: string;
  readonly appKind: HomeDockAppKind;
  readonly icon: AppSymbolName;
}

export interface HomeDockMenuOption {
  readonly key: string;
  readonly target: HomeDockSlotTarget;
  readonly label: string;
  readonly subtitle?: string;
  readonly icon: AppSymbolName;
  readonly customIcon?: "pullRequest" | "issue";
  readonly isSelected: boolean;
  readonly isSettings?: boolean;
}

export type HomeDockSlotRole = "chats" | "direct-0" | "direct-1" | "overflow";

export interface ResolvedHomeDockSlot {
  readonly slotRole: HomeDockSlotRole;
  readonly key: string;
  readonly target: HomeDockSlotTarget | { readonly kind: "tab"; readonly tab: "threads" };
  readonly icon: AppSymbolName;
  readonly selectedIcon: AppSymbolName;
  readonly customIcon?: "pullRequest" | "issue";
  readonly showSwitcherChevron: boolean;
  readonly label: string;
  readonly active: boolean;
}

export interface HomeDockLabels {
  readonly chats: string;
  readonly pullRequests: string;
  readonly issues: string;
  readonly settings: string;
  readonly base: string;
  readonly space?: string;
  readonly apps?: string;
}

export interface ResolvedHomeDockState {
  readonly slots: readonly ResolvedHomeDockSlot[];
  readonly direct: HomeDockDirectSlots;
  readonly remembered: HomeDockSlotTarget;
  readonly activeIndex: number;
  readonly showCompose: boolean;
  readonly tabPillMaxWidth: number;
}

export const DEFAULT_OVERFLOW_TARGET: HomeDockTabTarget = { kind: "tab", tab: "settings" };
export const HOME_DOCK_SPACE_TARGET: HomeDockScreenTarget = { kind: "screen", screen: "space" };
export const HOME_DOCK_APPS_TARGET: HomeDockScreenTarget = { kind: "screen", screen: "apps" };

function isHomeDockScreen(value: unknown): value is HomeDockScreen {
  return value === "space" || value === "apps";
}

function isSpaceArtifactThreadState(value: unknown): value is SpaceArtifactThreadState {
  return value === "active" || value === "settled" || value === "archived" || value === "none";
}

function isHomeDockAppKind(value: unknown): value is Exclude<HomeDockAppKind, "artifact"> {
  return value === "base" || value === "table" || value === "app";
}

function isHomeDockBuiltInTab(value: unknown): value is HomeDockBuiltInTab {
  return value === "pullRequests" || value === "issues" || value === "settings";
}

export function isHomeDockDirectTab(value: unknown): value is HomeDockDirectTab {
  return value === "pullRequests" || value === "issues";
}

export function iconForOpenArtifactType(artifactType: OpenArtifactTypeId): AppSymbolName {
  switch (artifactType) {
    case "docs":
      return "doc.text";
    case "slides":
      return "display";
    case "sheets":
      return "tablecells";
    case "design":
      return "paintpalette";
    case "data":
      return "chart.bar.xaxis";
    case "whiteboard":
      return "paintbrush.pointed";
    case "motion":
      return "film";
    case "design-system":
      return "cube";
  }
}

export function homeDockTargetKey(
  target: HomeDockSlotTarget | { readonly kind: "tab"; readonly tab: "threads" },
): string {
  if (target.kind === "tab") return `tab:${target.tab}`;
  if (target.kind === "screen") return `screen:${target.screen}`;
  if (target.kind === "artifact") return `artifact:${target.environmentId}:${target.artifactId}`;
  return `app:${target.environmentId}:${target.projectId}:${target.appId}:${target.route ?? ""}`;
}

export function isHomeDockTargetEqual(
  left: HomeDockSlotTarget | null | undefined,
  right: HomeDockSlotTarget | null | undefined,
): boolean {
  if (!left || !right) return false;
  return homeDockTargetKey(left) === homeDockTargetKey(right);
}

export function sanitizeHomeDockSlotTarget(
  value: unknown,
  options?: { readonly allowSettings?: boolean },
): HomeDockSlotTarget | null {
  if (typeof value !== "object" || value === null || !("kind" in value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind === "tab") {
    if (!isHomeDockBuiltInTab(record.tab)) return null;
    if (record.tab === "settings" && options?.allowSettings === false) return null;
    return { kind: "tab", tab: record.tab };
  }
  if (record.kind === "screen") {
    if (!isHomeDockScreen(record.screen)) return null;
    return { kind: "screen", screen: record.screen };
  }
  if (record.kind === "artifact") {
    if (
      typeof record.environmentId !== "string" ||
      record.environmentId.trim().length === 0 ||
      typeof record.artifactId !== "string" ||
      record.artifactId.trim().length === 0 ||
      !isOpenArtifactTypeId(record.artifactType)
    ) {
      return null;
    }
    const projectId =
      typeof record.projectId === "string" && record.projectId.trim().length > 0
        ? (record.projectId as ProjectId)
        : undefined;
    const projectName =
      typeof record.projectName === "string" && record.projectName.trim().length > 0
        ? record.projectName
        : undefined;
    const label =
      typeof record.label === "string" && record.label.trim().length > 0 ? record.label : undefined;
    const url =
      typeof record.url === "string" && record.url.trim().length > 0 ? record.url : undefined;
    const threadId =
      typeof record.threadId === "string" && record.threadId.trim().length > 0
        ? (record.threadId as ThreadId)
        : undefined;
    const threadState = isSpaceArtifactThreadState(record.threadState)
      ? record.threadState
      : undefined;
    const threadTitle =
      typeof record.threadTitle === "string"
        ? record.threadTitle
        : record.threadTitle === null
          ? null
          : undefined;
    return {
      kind: "artifact",
      environmentId: record.environmentId as EnvironmentId,
      artifactId: record.artifactId,
      artifactType: record.artifactType,
      ...(projectId !== undefined ? { projectId } : {}),
      ...(projectName !== undefined ? { projectName } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(url !== undefined ? { url } : {}),
      ...(threadId !== undefined ? { threadId } : {}),
      ...(threadState !== undefined ? { threadState } : {}),
      ...(threadTitle !== undefined ? { threadTitle } : {}),
    };
  }
  if (record.kind === "app") {
    if (
      typeof record.environmentId !== "string" ||
      record.environmentId.trim().length === 0 ||
      typeof record.projectId !== "string" ||
      record.projectId.trim().length === 0 ||
      typeof record.appId !== "string" ||
      record.appId.trim().length === 0
    ) {
      return null;
    }
    const route =
      typeof record.route === "string" && record.route.trim().length > 0 ? record.route : undefined;
    const label =
      typeof record.label === "string" && record.label.trim().length > 0 ? record.label : undefined;
    const appKind = isHomeDockAppKind(record.appKind) ? record.appKind : undefined;
    return {
      kind: "app",
      environmentId: record.environmentId as EnvironmentId,
      projectId: record.projectId as ProjectId,
      appId: record.appId,
      ...(route !== undefined ? { route } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(appKind !== undefined ? { appKind } : {}),
    };
  }
  return null;
}

export function sanitizeHomeDockDirectSlots(value: unknown): HomeDockDirectSlots | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const first =
    value[0] === null ? null : sanitizeHomeDockSlotTarget(value[0], { allowSettings: false });
  const second =
    value[1] === null ? null : sanitizeHomeDockSlotTarget(value[1], { allowSettings: false });
  if (first && second && isHomeDockTargetEqual(first, second)) {
    return [first, null];
  }
  return [first, second];
}

export function iconForHomeDockAppKind(appKind: HomeDockAppKind): AppSymbolName {
  if (appKind === "base") return "square.grid.2x2";
  if (appKind === "table") return "tablecells";
  if (appKind === "artifact") return "doc.text";
  return "macwindow";
}

export function collectPinnedDockArtifacts(
  artifacts: ReadonlyArray<SpaceArtifactItem>,
): readonly HomeDockPinnedApp[] {
  const results: HomeDockPinnedApp[] = [];
  const seen = new Set<string>();
  for (const artifact of artifacts) {
    if (!artifact.pinned) continue;
    const target: HomeDockArtifactTarget = {
      kind: "artifact",
      environmentId: artifact.environmentId,
      ...(artifact.projectId ? { projectId: artifact.projectId } : {}),
      ...(artifact.projectName ? { projectName: artifact.projectName } : {}),
      artifactId: artifact.artifactId,
      artifactType: artifact.artifactType,
      label: artifact.title,
      ...(artifact.url ? { url: artifact.url } : {}),
      ...(artifact.threadId ? { threadId: artifact.threadId } : {}),
      ...(artifact.threadState ? { threadState: artifact.threadState } : {}),
      ...(artifact.threadTitle !== undefined ? { threadTitle: artifact.threadTitle } : {}),
    };
    const key = homeDockTargetKey(target);
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      key,
      target,
      name: artifact.title,
      subtitle: artifact.projectName,
      appKind: "artifact",
      icon: iconForOpenArtifactType(artifact.artifactType),
    });
  }
  return results;
}

function resolveAppKind(target: HomeDockAppTarget): HomeDockAppKind {
  if (target.appKind) return target.appKind;
  if (target.appId === BOTTEGA_BASE_APP_ID) {
    return target.route ? "table" : "base";
  }
  return "app";
}

export interface HostDockCatalogEntry {
  readonly environmentId: EnvironmentId;
  readonly apps: readonly DockAppSummary[];
}

export interface HostDockCatalogInput {
  readonly environmentId: EnvironmentId;
  readonly denied: boolean;
  readonly apps: readonly DockAppSummary[] | null;
  readonly cachedApps?: readonly DockAppSummary[] | null;
}

export interface ReconciledHostDockCatalog {
  readonly entries: readonly HostDockCatalogEntry[];
  readonly byEnvironment: ReadonlyMap<EnvironmentId, readonly DockAppSummary[]>;
  readonly knownEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly unavailableEnvironmentIds: ReadonlySet<EnvironmentId>;
}

export function reconcileHostDockCatalog(
  previous: ReadonlyMap<EnvironmentId, readonly DockAppSummary[]>,
  hosts: readonly HostDockCatalogInput[],
  previousUnavailable?: ReadonlySet<EnvironmentId>,
  registeredEnvironmentIds?: ReadonlySet<EnvironmentId>,
): ReconciledHostDockCatalog {
  const entries: HostDockCatalogEntry[] = [];
  const byEnvironment = new Map<EnvironmentId, readonly DockAppSummary[]>();
  const readyEnvironmentIds = new Set<EnvironmentId>();
  const unavailableEnvironmentIds = new Set<EnvironmentId>();
  const presentEnvironmentIds = new Set<EnvironmentId>();

  for (const host of hosts) {
    presentEnvironmentIds.add(host.environmentId);
    // A removed or denied computer must answer again before any of its shortcuts can return.
    if (host.denied || (host.apps === null && previousUnavailable?.has(host.environmentId))) {
      unavailableEnvironmentIds.add(host.environmentId);
      continue;
    }
    const apps = host.apps ?? previous.get(host.environmentId) ?? host.cachedApps ?? null;
    if (apps === null) continue;
    entries.push({ environmentId: host.environmentId, apps });
    byEnvironment.set(host.environmentId, apps);
    readyEnvironmentIds.add(host.environmentId);
  }

  // Disabled computers are still registered and keep their pins for a later offline restart.
  for (const environmentId of previous.keys()) {
    if (
      !presentEnvironmentIds.has(environmentId) &&
      !registeredEnvironmentIds?.has(environmentId)
    ) {
      unavailableEnvironmentIds.add(environmentId);
    }
  }
  if (previousUnavailable) {
    for (const environmentId of previousUnavailable) {
      if (!presentEnvironmentIds.has(environmentId)) {
        unavailableEnvironmentIds.add(environmentId);
      }
    }
  }

  return {
    entries,
    byEnvironment,
    knownEnvironmentIds: presentEnvironmentIds,
    readyEnvironmentIds,
    unavailableEnvironmentIds,
  };
}

export function collectPinnedDockApps(
  entries: ReadonlyArray<HostDockCatalogEntry>,
  fallbackBaseLabel = "",
): readonly HomeDockPinnedApp[] {
  const results: HomeDockPinnedApp[] = [];
  const seen = new Set<string>();

  const push = (entry: HomeDockPinnedApp) => {
    if (seen.has(entry.key)) return;
    seen.add(entry.key);
    results.push(entry);
  };

  for (const { environmentId, apps } of entries) {
    for (const app of apps) {
      if (app.appId === BOTTEGA_BASE_APP_ID) {
        if (app.pinned) {
          const name = app.name.trim() || fallbackBaseLabel;
          const target: HomeDockAppTarget = {
            kind: "app",
            environmentId,
            projectId: app.projectId,
            appId: BOTTEGA_BASE_APP_ID,
            label: name,
            appKind: "base",
          };
          push({
            key: homeDockTargetKey(target),
            target,
            name,
            subtitle: app.projectName,
            appKind: "base",
            icon: "square.grid.2x2",
          });
        }
        for (const table of app.baseTablePins ?? []) {
          const route = baseTableRoute(table);
          const target: HomeDockAppTarget = {
            kind: "app",
            environmentId,
            projectId: app.projectId,
            appId: BOTTEGA_BASE_APP_ID,
            route,
            label: table,
            appKind: "table",
          };
          const subtitle = [fallbackBaseLabel.trim(), app.projectName.trim()]
            .filter((part) => part.length > 0)
            .join(" · ");
          push({
            key: homeDockTargetKey(target),
            target,
            name: table,
            subtitle,
            appKind: "table",
            icon: "tablecells",
          });
        }
        continue;
      }

      if (!app.builtIn && app.pinned) {
        const target: HomeDockAppTarget = {
          kind: "app",
          environmentId,
          projectId: app.projectId,
          appId: app.appId,
          label: app.name,
          appKind: "app",
        };
        push({
          key: homeDockTargetKey(target),
          target,
          name: app.name,
          subtitle: app.projectName,
          appKind: "app",
          icon: "macwindow",
        });
      }
    }
  }

  return results;
}

export function resolveHomeDockPillMaxWidth(slotCount: number): number {
  if (slotCount <= 1) return 68;
  if (slotCount === 2) return 192;
  if (slotCount === 3) return 248;
  return 304;
}

function defaultDirectSlots(enabledTabs: readonly NavigationTab[]): HomeDockDirectSlots {
  const directTabs = enabledTabs.filter(isHomeDockDirectTab).slice(0, 2);
  return [
    directTabs[0] ? { kind: "tab", tab: directTabs[0] } : null,
    directTabs[1] ? { kind: "tab", tab: directTabs[1] } : null,
  ];
}

function resolveTargetPresentation(
  target: HomeDockSlotTarget,
  pinnedByKey: ReadonlyMap<string, HomeDockPinnedApp>,
  labels: HomeDockLabels,
): {
  readonly icon: AppSymbolName;
  readonly selectedIcon: AppSymbolName;
  readonly customIcon?: "pullRequest" | "issue";
  readonly label: string;
} {
  if (target.kind === "tab") {
    if (target.tab === "pullRequests") {
      return {
        icon: PullRequestGlyph.pullRequest,
        selectedIcon: PullRequestGlyph.pullRequest,
        customIcon: "pullRequest",
        label: labels.pullRequests,
      };
    }
    if (target.tab === "issues") {
      return {
        icon: "git.issue",
        selectedIcon: "git.issue",
        customIcon: "issue",
        label: labels.issues,
      };
    }
    return {
      icon: "gearshape",
      selectedIcon: "gearshape.fill",
      label: labels.settings,
    };
  }

  if (target.kind === "screen") {
    if (target.screen === "space") {
      return {
        icon: "rectangle.3.group",
        selectedIcon: "rectangle.3.group",
        label: labels.space ?? "",
      };
    }
    return {
      icon: "square.grid.2x2",
      selectedIcon: "square.grid.2x2",
      label: labels.apps ?? "",
    };
  }

  if (target.kind === "artifact") {
    const live = pinnedByKey.get(homeDockTargetKey(target));
    const icon = live?.icon ?? iconForOpenArtifactType(target.artifactType);
    return {
      icon,
      selectedIcon: icon,
      label: live?.name ?? target.label ?? target.artifactId,
    };
  }

  const live = pinnedByKey.get(homeDockTargetKey(target));
  const appKind = live?.appKind ?? resolveAppKind(target);
  const icon = live?.icon ?? iconForHomeDockAppKind(appKind);
  const label = live?.name ?? target.label ?? (appKind === "base" ? labels.base : target.appId);
  return {
    icon,
    selectedIcon: icon,
    label,
  };
}

function isTargetAvailable(
  target: HomeDockSlotTarget,
  enabledTabs: readonly NavigationTab[],
  pinnedByKey: ReadonlyMap<string, HomeDockPinnedApp>,
  readyEnvironmentIds?: ReadonlySet<EnvironmentId>,
  unavailableEnvironmentIds?: ReadonlySet<EnvironmentId>,
  knownEnvironmentIds?: ReadonlySet<EnvironmentId>,
): boolean {
  if (target.kind === "tab") {
    return target.tab === "settings" || enabledTabs.includes(target.tab);
  }
  if (target.kind === "screen") {
    return true;
  }
  const key = homeDockTargetKey(target);
  if (pinnedByKey.has(key)) return true;
  if (unavailableEnvironmentIds?.has(target.environmentId)) return false;
  if (knownEnvironmentIds !== undefined && !knownEnvironmentIds.has(target.environmentId)) {
    return false;
  }
  // Preserve saved App/Artifact slots only while that specific host's catalog is still loading or offline.
  return readyEnvironmentIds !== undefined && !readyEnvironmentIds.has(target.environmentId);
}

export function resolveHomeDockSlots(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: NavigationTab | "settings";
  readonly settingsOpen: boolean;
  readonly directSlots?: HomeDockDirectSlots | undefined;
  readonly overflowSelection?: HomeDockSlotTarget | undefined;
  readonly pinnedApps: readonly HomeDockPinnedApp[];
  readonly readyEnvironmentIds?: ReadonlySet<EnvironmentId> | undefined;
  readonly unavailableEnvironmentIds?: ReadonlySet<EnvironmentId> | undefined;
  readonly knownEnvironmentIds?: ReadonlySet<EnvironmentId> | undefined;
  readonly labels: HomeDockLabels;
}): ResolvedHomeDockState {
  const {
    enabledTabs,
    pinnedApps,
    labels,
    settingsOpen,
    readyEnvironmentIds,
    unavailableEnvironmentIds,
    knownEnvironmentIds,
  } = options;
  const pinnedByKey = new Map(pinnedApps.map((entry) => [entry.key, entry] as const));

  const rawDirect = options.directSlots ?? defaultDirectSlots(enabledTabs);
  const resolveDirectCandidate = (target: HomeDockSlotTarget | null): HomeDockSlotTarget | null => {
    if (!target) return null;
    if (target.kind === "tab") {
      return target.tab !== "settings" && enabledTabs.includes(target.tab) ? target : null;
    }
    return isTargetAvailable(
      target,
      enabledTabs,
      pinnedByKey,
      readyEnvironmentIds,
      unavailableEnvironmentIds,
      knownEnvironmentIds,
    )
      ? target
      : null;
  };
  const candidate0 = resolveDirectCandidate(rawDirect[0]);
  const candidate1Raw = resolveDirectCandidate(rawDirect[1]);
  const candidate1 =
    candidate1Raw && !isHomeDockTargetEqual(candidate0, candidate1Raw) ? candidate1Raw : null;

  // Backfill any cleared direct slot (for example after unpinning an assigned App) with an
  // eligible default direct tab or remaining pinned App so the user keeps both long-press slots.
  const eligibleBackfills: HomeDockSlotTarget[] = [
    ...enabledTabs.filter(isHomeDockDirectTab).map((tab) => ({ kind: "tab" as const, tab })),
    ...pinnedApps.map((entry) => entry.target),
  ];
  const pickBackfill = (other: HomeDockSlotTarget | null): HomeDockSlotTarget | null =>
    eligibleBackfills.find((candidate) => !isHomeDockTargetEqual(candidate, other)) ?? null;

  const resolved0 = candidate0 ?? pickBackfill(candidate1);
  const resolved1 = candidate1 ?? pickBackfill(resolved0);
  const direct: HomeDockDirectSlots = [resolved0, resolved1];

  const candidateOverflow = options.overflowSelection ?? DEFAULT_OVERFLOW_TARGET;
  const overflowUsable =
    isTargetAvailable(
      candidateOverflow,
      enabledTabs,
      pinnedByKey,
      readyEnvironmentIds,
      unavailableEnvironmentIds,
      knownEnvironmentIds,
    ) &&
    !isHomeDockTargetEqual(candidateOverflow, direct[0]) &&
    !isHomeDockTargetEqual(candidateOverflow, direct[1]);
  const remembered: HomeDockSlotTarget = overflowUsable
    ? candidateOverflow
    : DEFAULT_OVERFLOW_TARGET;

  const activeTargetKey = settingsOpen
    ? "tab:settings"
    : options.selectedTab === "threads"
      ? "tab:threads"
      : options.selectedTab === "pullRequests" || options.selectedTab === "issues"
        ? `tab:${options.selectedTab}`
        : "tab:settings";

  const rawSlots: Array<Omit<ResolvedHomeDockSlot, "active">> = [];
  if (enabledTabs.includes("threads")) {
    rawSlots.push({
      slotRole: "chats",
      key: "tab:threads",
      target: { kind: "tab", tab: "threads" },
      icon: "text.bubble",
      selectedIcon: "text.bubble.fill",
      showSwitcherChevron: false,
      label: labels.chats,
    });
  }

  for (const [index, target] of direct.entries()) {
    if (!target) continue;
    const presentation = resolveTargetPresentation(target, pinnedByKey, labels);
    rawSlots.push({
      slotRole: index === 0 ? "direct-0" : "direct-1",
      key: homeDockTargetKey(target),
      target,
      icon: presentation.icon,
      selectedIcon: presentation.selectedIcon,
      ...(presentation.customIcon ? { customIcon: presentation.customIcon } : {}),
      showSwitcherChevron: false,
      label: presentation.label,
    });
  }

  const overflowPresentation = resolveTargetPresentation(remembered, pinnedByKey, labels);
  rawSlots.push({
    slotRole: "overflow",
    key: homeDockTargetKey(remembered),
    target: remembered,
    icon: overflowPresentation.icon,
    selectedIcon: overflowPresentation.selectedIcon,
    ...(overflowPresentation.customIcon ? { customIcon: overflowPresentation.customIcon } : {}),
    showSwitcherChevron: true,
    label: overflowPresentation.label,
  });

  const matchedIndex = rawSlots.findIndex((slot) => slot.key === activeTargetKey);
  const activeIndex = matchedIndex >= 0 ? matchedIndex : rawSlots.length - 1;
  const slots: readonly ResolvedHomeDockSlot[] = rawSlots.map((slot, index) => ({
    ...slot,
    active: index === activeIndex,
  }));

  return {
    slots,
    direct,
    remembered,
    activeIndex,
    showCompose: enabledTabs.includes("threads"),
    tabPillMaxWidth: resolveHomeDockPillMaxWidth(slots.length),
  };
}

export function resolveSlotReplaceOptions(options: {
  readonly slotIndex: 0 | 1;
  readonly direct: HomeDockDirectSlots;
  readonly enabledTabs: readonly NavigationTab[];
  readonly pinnedApps: readonly HomeDockPinnedApp[];
  readonly labels: HomeDockLabels;
}): readonly HomeDockMenuOption[] {
  const { slotIndex, direct, enabledTabs, pinnedApps, labels } = options;
  const current = direct[slotIndex];
  const other = direct[slotIndex === 0 ? 1 : 0];
  const pinnedByKey = new Map(pinnedApps.map((entry) => [entry.key, entry] as const));
  const items: HomeDockMenuOption[] = [];
  const seen = new Set<string>();

  const pushTarget = (target: HomeDockSlotTarget, subtitle?: string) => {
    if (isHomeDockTargetEqual(target, other)) return;
    const key = homeDockTargetKey(target);
    if (seen.has(key)) return;
    seen.add(key);
    const presentation = resolveTargetPresentation(target, pinnedByKey, labels);
    items.push({
      key,
      target,
      label: presentation.label,
      ...(subtitle ? { subtitle } : {}),
      icon: presentation.icon,
      ...(presentation.customIcon ? { customIcon: presentation.customIcon } : {}),
      isSelected: isHomeDockTargetEqual(target, current),
    });
  };

  // Current slot item stays listed even if its host is momentarily offline.
  if (current) {
    const live = pinnedByKey.get(homeDockTargetKey(current));
    pushTarget(current, live?.subtitle);
  }

  pushTarget(HOME_DOCK_SPACE_TARGET);
  pushTarget(HOME_DOCK_APPS_TARGET);

  for (const app of pinnedApps) {
    pushTarget(app.target, app.subtitle);
  }

  for (const tab of enabledTabs.filter(isHomeDockDirectTab)) {
    pushTarget({ kind: "tab", tab });
  }

  return items;
}

export function resolveOverflowSwitcherOptions(options: {
  readonly direct: HomeDockDirectSlots;
  readonly remembered: HomeDockSlotTarget;
  readonly enabledTabs: readonly NavigationTab[];
  readonly pinnedApps: readonly HomeDockPinnedApp[];
  readonly labels: HomeDockLabels;
}): {
  readonly items: readonly HomeDockMenuOption[];
  readonly settingsItem: HomeDockMenuOption;
} {
  const { direct, remembered, enabledTabs, pinnedApps, labels } = options;
  const pinnedByKey = new Map(pinnedApps.map((entry) => [entry.key, entry] as const));
  const items: HomeDockMenuOption[] = [];
  const seen = new Set<string>();

  const pushTarget = (target: HomeDockSlotTarget, subtitle?: string) => {
    if (isHomeDockTargetEqual(target, direct[0]) || isHomeDockTargetEqual(target, direct[1])) {
      return;
    }
    const key = homeDockTargetKey(target);
    if (seen.has(key)) return;
    seen.add(key);
    const presentation = resolveTargetPresentation(target, pinnedByKey, labels);
    items.push({
      key,
      target,
      label: presentation.label,
      ...(subtitle ? { subtitle } : {}),
      icon: presentation.icon,
      ...(presentation.customIcon ? { customIcon: presentation.customIcon } : {}),
      isSelected: isHomeDockTargetEqual(target, remembered),
    });
  };

  pushTarget(HOME_DOCK_SPACE_TARGET);
  pushTarget(HOME_DOCK_APPS_TARGET);

  for (const app of pinnedApps) {
    pushTarget(app.target, app.subtitle);
  }

  for (const tab of enabledTabs.filter(isHomeDockDirectTab)) {
    pushTarget({ kind: "tab", tab });
  }

  const settingsItem: HomeDockMenuOption = {
    key: "tab:settings",
    target: DEFAULT_OVERFLOW_TARGET,
    label: labels.settings,
    icon: "gearshape",
    isSelected: isHomeDockTargetEqual(remembered, DEFAULT_OVERFLOW_TARGET),
    isSettings: true,
  };

  return { items, settingsItem };
}

export function replaceDirectSlot(
  current: HomeDockDirectSlots,
  slotIndex: 0 | 1,
  nextTarget: HomeDockSlotTarget | null,
): HomeDockDirectSlots {
  const other = current[slotIndex === 0 ? 1 : 0];
  if (nextTarget && isHomeDockTargetEqual(nextTarget, other)) {
    return current;
  }
  return slotIndex === 0 ? [nextTarget, current[1]] : [current[0], nextTarget];
}
