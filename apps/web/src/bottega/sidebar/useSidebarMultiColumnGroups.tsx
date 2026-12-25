/**
 * [INPUT]: Sidebar thread shelves, folder state, settings, and whole-group action handlers.
 * [OUTPUT]: useSidebarMultiColumnGroups hook encapsulating Multi-column single-row group projection, effective shelf selection, list motion key, and section/folder rendering boundaries for Sidebar.tsx.
 * [POS]: Keeps inherited Sidebar.tsx minimal by isolating Multi-column × Thread groups sidebar state and wiring in Bottega's sidebar directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import type { ReactNode } from "react";

import { sidebarFolderExpansionKeys } from "~/components/Sidebar.logic";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { useClientSettings } from "~/hooks/useSettings";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { environmentServerConfigsAtom } from "~/state/server";
import { resolveProjectExpanded, useUiStateStore } from "~/uiStateStore";

import {
  mergeMultiColumnThreadByKey,
  projectMultiColumnSidebar,
  type MultiColumnSidebarGroup,
  type MultiColumnSidebarProjection,
} from "./multiColumnSidebarGroups.logic";
import {
  SidebarMultiColumnGroupItem,
  SidebarMultiColumnProjectFolders,
  type SidebarMultiColumnGroupRowBindings,
} from "./SidebarMultiColumnGroupRow";

const EMPTY_LAST_VISITED_BY_ID: Readonly<Record<string, string>> = {};

const threadGroupsEnabledEnvironmentIdsAtom = Atom.make((get): ReadonlySet<EnvironmentId> => {
  const next = new Set<EnvironmentId>();
  for (const [environmentId, config] of get(environmentServerConfigsAtom)) {
    if (config.settings?.threadGroupsEnabled === true) {
      next.add(environmentId);
    }
  }
  const previous = Option.getOrNull(get.self<ReadonlySet<EnvironmentId>>());
  if (previous !== null && previous.size === next.size) {
    let equal = true;
    for (const id of next) {
      if (!previous.has(id)) {
        equal = false;
        break;
      }
    }
    if (equal) return previous;
  }
  return next;
}).pipe(Atom.withLabel("bottega-thread-groups-enabled-environment-ids"));

interface SidebarProjectFolderSummary {
  readonly group: SidebarProjectSnapshot;
  readonly canShowLess: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
}

export interface UseSidebarMultiColumnGroupsInput {
  readonly isMobile: boolean;
  readonly serverConfigs: ReadonlySet<EnvironmentId>;
  readonly listedThreads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly visibleThreads: readonly EnvironmentThreadShell[];
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly workingThreads: readonly EnvironmentThreadShell[];
  readonly visibleWorkingThreads: readonly EnvironmentThreadShell[];
  readonly snoozedThreads: readonly EnvironmentThreadShell[];
  readonly visibleSnoozedThreads: readonly EnvironmentThreadShell[];
  readonly settledThreads: readonly EnvironmentThreadShell[];
  readonly renderedSettledThreads: readonly EnvironmentThreadShell[];
  readonly settledCount: number;
  readonly hiddenSettledCount: number;
  readonly baseThreadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly snoozeNow: string;
  readonly routeRowThreadKey: string | null;
  readonly departingThreadKey: string | null;
  readonly snoozedShelfExpanded: boolean;
  readonly settledShelfExpanded: boolean;
  readonly settledVisibleCount: number;
  readonly isListedSettled: (thread: EnvironmentThreadShell) => boolean;
  readonly unloadedSettledCount: number;
  readonly boringFolderGroups: readonly SidebarProjectSnapshot[] | null;
  readonly keepEmptyFolder: (group: SidebarProjectSnapshot) => boolean;
  readonly projectExpandedById: Readonly<Record<string, boolean>>;
  readonly showAllFolderKeys: ReadonlySet<string>;
  readonly projectFolders: readonly SidebarProjectFolderSummary[] | null;
}

export interface SidebarMultiColumnGroupsView {
  readonly projection: MultiColumnSidebarProjection<SidebarProjectSnapshot, EnvironmentThreadShell>;
  readonly active: boolean;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly workingThreads: readonly EnvironmentThreadShell[];
  readonly visibleWorkingThreads: readonly EnvironmentThreadShell[];
  readonly snoozedCount: number;
  readonly visibleSnoozedThreads: readonly EnvironmentThreadShell[];
  readonly settledCount: number;
  readonly hiddenSettledCount: number;
  readonly renderedSettledThreads: readonly EnvironmentThreadShell[];
  readonly renderedSettledRowCount: number;
  readonly hasProjectFolders: boolean;
  readonly folderMotionKey: string;
  readonly orderedRowThreadKeys: readonly string[];
}

export function SidebarMultiColumnSectionGroups(props: {
  readonly projection: MultiColumnSidebarProjection<SidebarProjectSnapshot, EnvironmentThreadShell>;
  readonly section: "pinned" | "active" | "snoozed" | "settled";
  readonly bindings: SidebarMultiColumnGroupRowBindings;
}): ReactNode {
  if (!props.projection.active) return null;
  let groups: readonly MultiColumnSidebarGroup[];
  let navigationParent: string | undefined;
  switch (props.section) {
    case "pinned":
      groups = props.projection.pinnedGroups;
      break;
    case "active":
      groups = props.projection.activeGroups;
      break;
    case "snoozed":
      groups = props.projection.visibleSnoozedGroups;
      navigationParent = "shelf:snoozed";
      break;
    case "settled":
      groups = props.projection.visibleSettledGroups;
      navigationParent = "shelf:settled";
      break;
  }
  return (
    <>
      {groups.map((group) => (
        <SidebarMultiColumnGroupItem
          key={group.id}
          group={group}
          bindings={props.bindings}
          navigationParent={navigationParent}
        />
      ))}
    </>
  );
}

function threadKeyOf(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });
}

export function useSidebarMultiColumnGroups(
  input: UseSidebarMultiColumnGroupsInput,
): SidebarMultiColumnGroupsView {
  const desktopWorkspaceLayout = useClientSettings((settings) => settings.desktopWorkspaceLayout);
  const topTabBarEnabled = useClientSettings((settings) => settings.topTabBarEnabled);
  const crossProjectGroupPlacement = useClientSettings(
    (settings) => settings.multiColumnCrossProjectGroupPlacement,
  );
  const compactSheet = useRightPanelSheetLayout();
  const threadGroupsEnabledIds = useAtomValue(threadGroupsEnabledEnvironmentIdsAtom);
  const localLastVisitedAtById = useUiStateStore((store) =>
    desktopWorkspaceLayout === "multi-column"
      ? store.threadLastVisitedAtById
      : EMPTY_LAST_VISITED_BY_ID,
  );

  const projection = projectMultiColumnSidebar({
    desktopWorkspaceLayout,
    topTabBarEnabled,
    isMobile: input.isMobile,
    compactSheet,
    threadGroupsHidden: isHidden("thread-groups"),
    isThreadGroupsEnabled: (environmentId) =>
      input.serverConfigs.has(environmentId) && threadGroupsEnabledIds.has(environmentId),
    allVisibleThreads:
      desktopWorkspaceLayout === "multi-column" && input.scopedProjectKeys !== null
        ? filterVisibleThreadListThreads(input.listedThreads, {
            delegatedUnderParent: input.delegatedUnderParent,
          })
        : input.visibleThreads,
    scopedVisibleThreads: input.visibleThreads,
    pinnedThreads: input.pinnedThreads,
    activeThreads: input.activeThreads,
    workingThreads: input.workingThreads,
    visibleWorkingThreads: input.visibleWorkingThreads,
    snoozedThreads: input.snoozedThreads,
    settledThreads: input.settledThreads,
    now: input.snoozeNow,
    localLastVisitedAtById,
    routeRowThreadKey: input.routeRowThreadKey,
    parkedRouteThreadKey:
      input.routeRowThreadKey === input.departingThreadKey ? null : input.routeRowThreadKey,
    snoozedShelfExpanded: input.snoozedShelfExpanded,
    settledShelfExpanded: input.settledShelfExpanded,
    settledLimit: input.settledVisibleCount,
    isListedSettled: input.isListedSettled,
    unloadedSettledCount: input.unloadedSettledCount,
    folderGroups: input.boringFolderGroups,
    keepEmptyFolders: input.keepEmptyFolder,
    isFolderCollapsed: (group) =>
      !resolveProjectExpanded(input.projectExpandedById, sidebarFolderExpansionKeys(group)),
    isFolderShowAll: (group) => input.showAllFolderKeys.has(group.projectKey),
    crossProjectGroupPlacement,
  });

  const active = projection.active;
  const folderMotionKey = active
    ? [
        projection.orderedRowThreadKeys.join(","),
        projection.topSectionGroups.map((group) => group.id).join(","),
        projection.projectFolders
          ?.map(
            (folder) =>
              `${folder.group.projectKey}:${folder.canShowLess}:${folder.entries
                .map((entry) =>
                  entry.kind === "group" ? entry.group.id : threadKeyOf(entry.thread),
                )
                .join(",")}`,
          )
          .join("\n") ?? "",
      ].join("|")
    : (input.projectFolders
        ?.map(
          (folder) =>
            `${folder.group.projectKey}:${folder.canShowLess}:${folder.threads
              .map(threadKeyOf)
              .join(",")}`,
        )
        .join("\n") ?? "");

  return {
    projection,
    active,
    threadByKey: mergeMultiColumnThreadByKey(input.baseThreadByKey, projection),
    pinnedThreads: active ? projection.ungroupedPinnedThreads : input.pinnedThreads,
    activeThreads: active ? projection.ungroupedActiveThreads : input.activeThreads,
    workingThreads: active ? projection.ungroupedWorkingThreads : input.workingThreads,
    visibleWorkingThreads: active
      ? projection.visibleUngroupedWorkingThreads
      : input.visibleWorkingThreads,
    snoozedCount: active ? projection.snoozedCount : input.snoozedThreads.length,
    visibleSnoozedThreads: active
      ? projection.visibleUngroupedSnoozedThreads
      : input.visibleSnoozedThreads,
    settledCount: active ? projection.settledCount : input.settledCount,
    hiddenSettledCount: active ? projection.hiddenSettledCount : input.hiddenSettledCount,
    renderedSettledThreads: active
      ? projection.visibleUngroupedSettledThreads
      : input.renderedSettledThreads,
    renderedSettledRowCount: active
      ? projection.visibleSettledGroups.length + projection.visibleUngroupedSettledThreads.length
      : input.renderedSettledThreads.length,
    hasProjectFolders: active
      ? (projection.projectFolders?.length ?? 0) > 0 || projection.topSectionGroups.length > 0
      : input.projectFolders !== null && input.projectFolders.length > 0,
    folderMotionKey,
    orderedRowThreadKeys: projection.orderedRowThreadKeys,
  };
}

export { SidebarMultiColumnProjectFolders };
