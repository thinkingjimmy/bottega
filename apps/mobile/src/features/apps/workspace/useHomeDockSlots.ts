/**
 * [INPUT]: Mobile preferences, enabled navigation tabs, enabled computers, and live and cached dock pins.
 * [OUTPUT]: Shared reactive hook providing resolved 1+2+1 home dock state, menu options, and slot mutation/navigation actions.
 * [POS]: Backs both AndroidHomeDock and iOS WorkspaceTabDock with one synchronized pin catalog and preference model.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import {
  AuthOrchestrationReadScope,
  type AppSummary,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useLayoutEffect, useRef } from "react";

import * as Dialog from "../../../components/ui/Dialog";
import { environmentCatalog } from "../../../connection/catalog";
import { connectionAtomRuntime } from "../../../connection/runtime";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { environmentSession, sessionHasScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import { mobileApps } from "../mobileApps";
import { dockAccessDenied, syncHomeDockPins } from "./homeDockPinCache";
import { openSpaceArtifact, spaceArtifactsCatalogAtom } from "../space/spaceAdapter";
import { createSpaceOpenGuard } from "../space/spaceScreen.logic";
import {
  collectPinnedDockApps,
  collectPinnedDockArtifacts,
  reconcileHostDockCatalog,
  replaceDirectSlot,
  resolveHomeDockSlots,
  resolveOverflowSwitcherOptions,
  resolveSlotReplaceOptions,
  type HomeDockAppTarget,
  type HomeDockArtifactTarget,
  type HomeDockDirectSlots,
  type HomeDockSlotTarget,
  type HostDockCatalogInput,
  type ReconciledHostDockCatalog,
} from "./homeDockSlots.logic";

type DockCatalog = readonly AppSummary[] | "denied" | null;

const dockAccessAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const session = get(environmentSession.sessionStateAtom(environmentId));
    const state = AsyncResult.getOrElse(
      get(environmentCatalog.stateAtom(environmentId)),
      () => null,
    );
    if (dockAccessDenied(session, state?.lastFailure ?? null)) return "denied";
    return sessionHasScope(session, AuthOrchestrationReadScope) ? "granted" : "pending";
  }),
);

const hostDockAppsAtom = Atom.family((environmentId: EnvironmentId) => {
  const source = Atom.make((get): DockCatalog => {
    const access = get(dockAccessAtom(environmentId));
    if (access === "denied") return "denied";
    const previous = Option.getOrNull(get.self<DockCatalog>());
    if (access !== "granted") return previous;
    const list = get(mobileApps.appList({ environmentId, input: {} }));
    return AsyncResult.isSuccess(list) && !list.waiting ? list.value : previous;
  });
  const cache = connectionAtomRuntime.atom((get) => syncHomeDockPins(environmentId, get(source)));

  return Atom.make((get): HostDockCatalogInput | null => {
    const apps = get(source);
    const saved = get(cache);
    // The saved slot may predate an unpin or access denial in the local cache.
    if (apps === null && AsyncResult.isInitial(saved)) return null;
    return {
      environmentId,
      denied: apps === "denied",
      apps: apps === "denied" ? null : apps,
      cachedApps: AsyncResult.getOrElse(saved, () => null),
    };
  });
});

const hostAppsSnapshotAtom = Atom.make((get): ReconciledHostDockCatalog => {
  const previous = Option.getOrUndefined(get.self<ReconciledHostDockCatalog>());
  const catalog = get(environmentCatalog.catalogValueAtom);
  const hosts = Array.from(enabledEnvironmentIds(catalog), (id) =>
    get(hostDockAppsAtom(id)),
  ).filter((host) => host !== null);
  return reconcileHostDockCatalog(
    previous?.byEnvironment ?? new Map(),
    hosts,
    previous?.unavailableEnvironmentIds,
    new Set(catalog.entries.keys()),
  );
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:home-dock:pinned-apps"));

// The dock stays mounted. Give each menu opening its own chance to revalidate a stale or failed list.
const menuPinsAtom = Atom.make((get) => {
  for (const environmentId of get(hostAppsSnapshotAtom).knownEnvironmentIds) {
    if (get(dockAccessAtom(environmentId)) === "granted") {
      get(mobileApps.appList({ environmentId, input: {} }, "home-dock-menu"));
    }
  }
});

export function useHomeDockMenuRefresh() {
  useAtomMount(menuPinsAtom);
}

export function useHomeDockSlots(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: NavigationTab | "settings";
  readonly settingsOpen: boolean;
  readonly onSelectTab: (tab: "threads" | "pullRequests" | "issues" | "settings") => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const openGuardRef = useRef(createSpaceOpenGuard(false));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronously tracks workspace focus/mount so stale pinned-artifact opens cannot navigate after leaving Home
  useLayoutEffect(() => {
    const guard = openGuardRef.current;
    guard.setActive(focused);
    return () => {
      guard.setActive(false);
    };
  }, [focused]);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const hostAppsSnapshot = useAtomValue(hostAppsSnapshotAtom);
  const spaceArtifactsCatalog = useAtomValue(spaceArtifactsCatalogAtom);
  const spaceArtifacts = spaceArtifactsCatalog.items;

  const preferences = AsyncResult.isSuccess(preferencesResult) ? preferencesResult.value : {};
  const labels = {
    chats: gt({ context: "navigation tab, list of chat threads" })`Chats`,
    pullRequests: gt`Pull requests`,
    issues: gt({ context: "navigation tab, issues from an issue tracker" })`Issues`,
    settings: gt`Settings`,
    base: gt`Base`,
    space: gt`Space`,
    apps: gt`Apps`,
  };
  const pinnedApps = [
    ...collectPinnedDockApps(hostAppsSnapshot.entries, labels.base),
    ...collectPinnedDockArtifacts(spaceArtifacts),
  ];

  const dock = resolveHomeDockSlots({
    enabledTabs: options.enabledTabs,
    selectedTab: options.selectedTab,
    settingsOpen: options.settingsOpen,
    directSlots: preferences.homeDockDirectSlots,
    overflowSelection: preferences.homeDockOverflowSelection,
    pinnedApps,
    readyEnvironmentIds: hostAppsSnapshot.readyEnvironmentIds,
    artifactReadyEnvironmentIds: spaceArtifactsCatalog.readyEnvironmentIds,
    unavailableEnvironmentIds: hostAppsSnapshot.unavailableEnvironmentIds,
    knownEnvironmentIds: hostAppsSnapshot.knownEnvironmentIds,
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

  const openArtifactTarget = (target: HomeDockArtifactTarget) => {
    const guard = openGuardRef.current;
    const requestToken = guard.begin(`dock-artifact:${target.environmentId}:${target.artifactId}`);
    if (requestToken === null) return;
    void openSpaceArtifact({
      environmentId: target.environmentId,
      artifactId: target.artifactId,
    }).then((result) => {
      if (!guard.finish(requestToken)) return;
      if (result.ok) {
        navigation.navigate("ThreadLocalPreview", {
          environmentId: target.environmentId,
          url: result.value.url,
          sessionKey: `artifact:${target.environmentId}:${target.artifactId}`,
          spaceArtifact: { artifact: result.value.artifact, openedFrom: "pinned" },
        });
        return;
      }
      Dialog.alert(
        gt`Could not open artifact`,
        result.message ?? gt`Please check the host connection and try again.`,
      );
    });
  };

  const openTarget = (
    target: HomeDockSlotTarget | { readonly kind: "tab"; readonly tab: "threads" },
  ) => {
    if (target.kind === "artifact") {
      openArtifactTarget(target);
      return;
    }
    openGuardRef.current.invalidate();
    if (target.kind === "tab") {
      options.onSelectTab(target.tab);
      return;
    }
    if (target.kind === "screen") {
      navigation.navigate(target.screen === "space" ? "BottegaSpace" : "BottegaApps");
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
      pinnedApps,
      labels,
    });

  const overflowOptions = resolveOverflowSwitcherOptions({
    direct: dock.direct,
    remembered: dock.remembered,
    enabledTabs: options.enabledTabs,
    pinnedApps,
    labels,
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
