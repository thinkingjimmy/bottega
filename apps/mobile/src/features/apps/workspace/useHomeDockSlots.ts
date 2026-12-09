/**
 * [INPUT]: Mobile preferences, enabled navigation tabs, connected environments, and live host App catalogs.
 * [OUTPUT]: Shared reactive hook providing resolved 1+2+1 home dock state, menu options, and slot mutation/navigation actions.
 * [POS]: Backs both AndroidHomeDock and iOS WorkspaceTabDock with one synchronized pin catalog and preference model.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  AuthOrchestrationReadScope,
  type AppSummary,
  type EnvironmentId,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { environmentProjects } from "../../../state/projects";
import { environmentSession, sessionHasScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import { mobileApps } from "../mobileApps";
import {
  collectPinnedDockApps,
  replaceDirectSlot,
  resolveHomeDockSlots,
  resolveOverflowSwitcherOptions,
  resolveSlotReplaceOptions,
  type HomeDockAppTarget,
  type HomeDockDirectSlots,
  type HomeDockPinnedApp,
  type HomeDockSlotTarget,
} from "./homeDockSlots.logic";

interface PinnedDockAppsSnapshot {
  readonly apps: readonly HomeDockPinnedApp[];
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
}

const EMPTY_ENV_SET: ReadonlySet<EnvironmentId> = new Set();

const pinnedDockAppsAtom = Atom.make((get): PinnedDockAppsSnapshot => {
  const projects = get(environmentProjects.projectsAtom);
  const envIds: EnvironmentId[] = [];
  const seen = new Set<EnvironmentId>();
  for (const project of projects) {
    if (!seen.has(project.environmentId)) {
      seen.add(project.environmentId);
      envIds.push(project.environmentId);
    }
  }
  if (envIds.length === 0) {
    return { apps: [], readyEnvironmentIds: EMPTY_ENV_SET };
  }

  const entries: Array<{
    readonly environmentId: EnvironmentId;
    readonly apps: ReadonlyArray<AppSummary>;
  }> = [];
  const readyEnvironmentIds = new Set<EnvironmentId>();

  for (const environmentId of envIds) {
    const session = get(environmentSession.sessionStateAtom(environmentId));
    if (!sessionHasScope(session, AuthOrchestrationReadScope)) {
      continue;
    }
    const listResult = get(mobileApps.appList({ environmentId, input: {} }));
    if (AsyncResult.isSuccess(listResult)) {
      entries.push({ environmentId, apps: listResult.value });
      readyEnvironmentIds.add(environmentId);
    }
  }

  return {
    apps: collectPinnedDockApps(entries),
    readyEnvironmentIds,
  };
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:home-dock:pinned-apps"));

export function useHomeDockSlots(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: NavigationTab | "settings";
  readonly settingsOpen: boolean;
  readonly onSelectTab: (tab: "threads" | "pullRequests" | "issues" | "settings") => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const pinnedSnapshot = useAtomValue(pinnedDockAppsAtom);

  const preferences = AsyncResult.isSuccess(preferencesResult) ? preferencesResult.value : {};
  const labels = {
    chats: gt({ context: "navigation tab, list of chat threads" })`Chats`,
    pullRequests: gt`Pull requests`,
    issues: gt({ context: "navigation tab, issues from an issue tracker" })`Issues`,
    settings: gt`Settings`,
    base: gt`Base`,
  };

  const dock = resolveHomeDockSlots({
    enabledTabs: options.enabledTabs,
    selectedTab: options.selectedTab,
    settingsOpen: options.settingsOpen,
    directSlots: preferences.homeDockDirectSlots,
    overflowSelection: preferences.homeDockOverflowSelection,
    pinnedApps: pinnedSnapshot.apps,
    readyEnvironmentIds: pinnedSnapshot.readyEnvironmentIds,
    labels,
  });

  const openAppTarget = (target: HomeDockAppTarget) => {
    navigation.navigate("BottegaApp", {
      environmentId: target.environmentId,
      projectId: target.projectId,
      appId: target.appId,
      ...(target.route ? { route: target.route } : {}),
    });
  };

  const openTarget = (
    target: HomeDockSlotTarget | { readonly kind: "tab"; readonly tab: "threads" },
  ) => {
    if (target.kind === "tab") {
      options.onSelectTab(target.tab);
      return;
    }
    openAppTarget(target);
  };

  const replaceSlot = (slotIndex: 0 | 1, nextTarget: HomeDockSlotTarget) => {
    const nextDirect: HomeDockDirectSlots = replaceDirectSlot(dock.direct, slotIndex, nextTarget);
    void savePreferences({ homeDockDirectSlots: nextDirect });
  };

  const selectOverflowOption = (target: HomeDockSlotTarget) => {
    void savePreferences({ homeDockOverflowSelection: target });
    openTarget(target);
  };

  const getReplaceOptions = (slotIndex: 0 | 1) =>
    resolveSlotReplaceOptions({
      slotIndex,
      direct: dock.direct,
      enabledTabs: options.enabledTabs,
      pinnedApps: pinnedSnapshot.apps,
      labels,
    });

  const overflowOptions = resolveOverflowSwitcherOptions({
    direct: dock.direct,
    remembered: dock.remembered,
    enabledTabs: options.enabledTabs,
    pinnedApps: pinnedSnapshot.apps,
    labels: labels,
  });

  return {
    dock,
    overflowOptions,
    getReplaceOptions,
    openTarget,
    replaceSlot,
    selectOverflowOption,
  } as const;
}
