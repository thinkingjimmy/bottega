/**
 * [INPUT]: Workspace environments, sorted project scopes, thread shells, pending tasks, and active filter selections.
 * [OUTPUT]: Environment rows, scoped project rows with thread counts, badge value, shared initial sheet detent, and reconciliation helpers.
 * [POS]: Pure projection behind the mobile ThreadFilterSheet dual grouped sections and header filter button.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import type { SidebarProjectGroupingMode } from "@t3tools/contracts/settings";

import { mSource } from "gt-react-native";

import type { MessageResolver } from "../../../i18n/messages";
import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import {
  buildHomeProjectScopes,
  resolveHomeProjectFilterScope,
  type HomeProjectScope,
} from "../../home/homeThreadList";

export interface ThreadFilterEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connectionState: EnvironmentConnectionPhase;
  readonly kind?: EnvironmentMachineKind | undefined;
  /** Host availability issue; the row label names remote control off or paused instead of offline. */
  readonly availability?: EnvironmentListIssue | undefined;
}

export interface ThreadFilterEnvironmentRow extends ThreadFilterEnvironment {
  readonly online: boolean;
  readonly selected: boolean;
}

export interface ThreadFilterProjectRow {
  readonly key: string;
  readonly title: string;
  readonly scope: HomeProjectScope;
  readonly count: number;
  readonly selected: boolean;
}

export interface ThreadFilterState {
  readonly environments: ReadonlyArray<ThreadFilterEnvironmentRow>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly projects: ReadonlyArray<ThreadFilterProjectRow>;
  readonly allProjectsCount: number;
  readonly selectedProjectKey: string | null;
  readonly onProjectChange: (projectKey: string | null) => void;
  readonly activeCount: number;
  readonly hasChoices: boolean;
}

export function isEnvironmentOnline(connectionState: EnvironmentConnectionPhase): boolean {
  return connectionState === "connected";
}

export function threadFilterBadgeValue(activeCount: number): string | undefined {
  return activeCount > 0 ? String(activeCount) : undefined;
}

/** Shared initial detent for Environment + Project filter sheets, leaving room to expand on scroll. */
export const FILTER_SHEET_INITIAL_DETENT = 0.72;

/** Keeps the chosen project when it exists in the newly selected environment; otherwise resets to all projects. */
export function nextProjectKeyForEnvironmentChange(
  input: {
    readonly projects: ReadonlyArray<EnvironmentProject>;
    readonly nextEnvironmentId: EnvironmentId | null;
    readonly selectedProjectKey: string | null;
    readonly projectGroupingMode: SidebarProjectGroupingMode;
  },
  resolve: MessageResolver = mSource,
): string | null {
  if (input.selectedProjectKey === null) return null;
  const nextScopes = buildHomeProjectScopes(
    {
      projects: input.projects,
      environmentId: input.nextEnvironmentId,
      projectGroupingMode: input.projectGroupingMode,
    },
    resolve,
  );
  return (
    resolveHomeProjectFilterScope(nextScopes, input.projects, {
      selectedProjectKey: input.selectedProjectKey,
      projectGroupingMode: input.projectGroupingMode,
    })?.key ?? null
  );
}

export function buildThreadFilterState(input: {
  readonly environments: ReadonlyArray<ThreadFilterEnvironment>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly projectScopes: ReadonlyArray<HomeProjectScope>;
  readonly selectedProjectKey: string | null;
  readonly onProjectChange: (projectKey: string | null) => void;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
}): ThreadFilterState {
  const pickableScopes = pickableProjectGroups(input.projectScopes);
  const scopeKeyByProjectKey = new Map<string, string>();
  for (const scope of pickableScopes) {
    for (const ref of scope.projectRefs) {
      scopeKeyByProjectKey.set(scopedProjectKey(ref.environmentId, ref.projectId), scope.key);
    }
  }

  const countByScopeKey = new Map<string, number>();
  const countedThreadKeys = new Set<string>();
  let allProjectsCount = 0;

  for (const thread of input.threads) {
    if (thread.archivedAt !== null || !isListedThreadLineage(thread.lineage)) continue;
    if (
      input.selectedEnvironmentId !== null &&
      thread.environmentId !== input.selectedEnvironmentId
    ) {
      continue;
    }
    allProjectsCount += 1;
    countedThreadKeys.add(scopedThreadKey(thread.environmentId, thread.id));
    const scopeKey = scopeKeyByProjectKey.get(
      scopedProjectKey(thread.environmentId, thread.projectId),
    );
    if (scopeKey !== undefined) {
      countByScopeKey.set(scopeKey, (countByScopeKey.get(scopeKey) ?? 0) + 1);
    }
  }

  for (const task of input.pendingTasks) {
    if (
      input.selectedEnvironmentId !== null &&
      task.environmentId !== input.selectedEnvironmentId
    ) {
      continue;
    }
    if (
      task.kind === "pending" &&
      countedThreadKeys.has(scopedThreadKey(task.environmentId, task.message.threadId))
    ) {
      continue;
    }
    allProjectsCount += 1;
    const scopeKey = scopeKeyByProjectKey.get(scopedProjectKey(task.environmentId, task.projectId));
    if (scopeKey !== undefined) {
      countByScopeKey.set(scopeKey, (countByScopeKey.get(scopeKey) ?? 0) + 1);
    }
  }

  const environments: ThreadFilterEnvironmentRow[] = input.environments.map((environment) => ({
    ...environment,
    online: isEnvironmentOnline(environment.connectionState),
    selected: input.selectedEnvironmentId === environment.environmentId,
  }));

  const projects: ThreadFilterProjectRow[] = pickableScopes.map((scope) => ({
    key: scope.key,
    title: scope.title,
    scope,
    count: countByScopeKey.get(scope.key) ?? 0,
    selected: input.selectedProjectKey === scope.key,
  }));

  const activeCount =
    (input.selectedEnvironmentId !== null ? 1 : 0) + (input.selectedProjectKey !== null ? 1 : 0);

  return {
    environments,
    selectedEnvironmentId: input.selectedEnvironmentId,
    onEnvironmentChange: input.onEnvironmentChange,
    projects,
    allProjectsCount,
    selectedProjectKey: input.selectedProjectKey,
    onProjectChange: input.onProjectChange,
    activeCount,
    hasChoices: environments.length > 1 || projects.length > 0 || activeCount > 0,
  };
}
