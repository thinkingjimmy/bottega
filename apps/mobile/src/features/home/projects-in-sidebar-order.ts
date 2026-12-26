import { useAtomValue } from "@effect/atom-react";
import { homeProjectGroupOrder } from "@t3tools/client-runtime/state/home-project-scopes";
import {
  sameProjectGroupOrder,
  sortProjectsByGroupOrder,
} from "@t3tools/client-runtime/state/project-grouping";
import type { SidebarProjectGroupingMode } from "@t3tools/contracts/settings";
import * as Atom from "effect/reactivity/Atom";

import { useMobileProjectGroupingSettings } from "../../state/project-grouping";
import { environmentProjects } from "../../state/projects";
import { environmentThreadShells } from "../../state/threads";
// bottega: Match the current sidebar order in the palette and project filters.
import { sidebarProjectSortOrderAtom } from "./home-list-options";

// Thread shells change on every agent tick, but the sidebar order they decide rarely does. The
// equality check keeps screens that list projects from re-rendering on each tick.
const sidebarProjectOrderFamily = Atom.family((mode: SidebarProjectGroupingMode) =>
  Atom.make((get) =>
    homeProjectGroupOrder({
      projects: get(environmentProjects.projectsAtom),
      threads: get(environmentThreadShells.threadShellsAtom),
      projectGroupingMode: mode,
      // bottega: Reorder pickers immediately when the preference changes.
      projectSortOrder: get(sidebarProjectSortOrderAtom),
    }),
  ).pipe(Atom.withEquality(sameProjectGroupOrder)),
);

export function useProjectsInSidebarOrder<Project extends { id: string; environmentId: string }>(
  projects: readonly Project[],
) {
  const { sidebarProjectGroupingMode } = useMobileProjectGroupingSettings();
  const scopes = useAtomValue(sidebarProjectOrderFamily(sidebarProjectGroupingMode));
  return sortProjectsByGroupOrder(projects, scopes);
}
