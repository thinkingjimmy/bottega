/**
 * [INPUT]: Scoped projects, thread and single-row group list items, collapsed folders, open thread/draft context, and pending tasks.
 * [OUTPUT]: Project headers with hidden counts and status dots, preferred checkout and new-thread target resolution, visible conversations and grouped workspaces in sidebar order, and pending-row selection.
 * [POS]: Shared list projection for the mobile Chats page and sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import type { ActiveNewTask } from "../../../state/active-new-task";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import type { HomeProjectScope } from "../../home/homeThreadList";
import {
  resolveProjectFolderDot,
  type ThreadListGroupListItem,
  type ThreadListListItem,
  type ThreadListPendingListItem,
  type ThreadListThreadListItem,
} from "../../threads/threadList";

export { resolveProjectFolderDot };

export function isSelectedPendingTask(
  task: PendingNewTask,
  selectedPendingKey: string | null | undefined,
  selectedThreadKey: string | null,
): boolean {
  return (
    task.key === selectedPendingKey ||
    (task.kind === "pending" &&
      scopedThreadKey(task.environmentId, task.message.threadId) === selectedThreadKey)
  );
}

/** Preferred checkout key for a folder's `+` button: the active draft's or open thread's own checkout. */
export function resolvePreferredProjectFolderKey(input: {
  readonly activeNewTask: ActiveNewTask | null;
  readonly openThreadKey: string | null;
  readonly openThreadProjectKey: string | null;
  readonly pendingTasks?: ReadonlyArray<PendingNewTask>;
}): string | null {
  if (input.activeNewTask !== null) {
    if (input.activeNewTask.projectKey) return input.activeNewTask.projectKey;
    if (input.activeNewTask.pendingKey && input.pendingTasks) {
      const selectedDraft = input.pendingTasks.find(
        (task) => task.key === input.activeNewTask!.pendingKey,
      );
      if (selectedDraft) {
        return scopedProjectKey(selectedDraft.environmentId, selectedDraft.projectId);
      }
    }
    return null;
  }
  if (input.openThreadProjectKey !== null) return input.openThreadProjectKey;
  if (input.openThreadKey !== null && input.pendingTasks) {
    const selectedPending = input.pendingTasks.find((task) =>
      isSelectedPendingTask(task, null, input.openThreadKey),
    );
    if (selectedPending) {
      return scopedProjectKey(selectedPending.environmentId, selectedPending.projectId);
    }
  }
  return null;
}

/** Target project for a folder's `+` button, preferring the active draft or open thread's checkout when eligible. */
export function resolveProjectFolderNewThreadProject(input: {
  readonly scope: HomeProjectScope;
  readonly preferredProjectKey?: string | null | undefined;
  readonly canOperate: (environmentId: EnvironmentId) => boolean;
}): EnvironmentProject | undefined {
  if (input.scope.archived) return undefined;
  const eligible = (project: EnvironmentProject) =>
    !project.isScratch && project.archivedAt == null && input.canOperate(project.environmentId);
  const preferredKey = input.preferredProjectKey;
  return (
    (preferredKey
      ? input.scope.projects.find(
          (project) =>
            scopedProjectKey(project.environmentId, project.id) === preferredKey &&
            eligible(project),
        )
      : undefined) ?? [input.scope.representative, ...input.scope.projects].find(eligible)
  );
}

export function buildProjectFolderRows(input: {
  readonly items: readonly ThreadListListItem[];
  readonly scopes: readonly HomeProjectScope[];
  readonly collapsedProjectGroups: readonly string[] | undefined;
  readonly selectedThreadKey: string | null;
  readonly selectedPendingKey: string | null | undefined;
}): ThreadListListItem[] {
  type FolderChild = ThreadListThreadListItem | ThreadListPendingListItem | ThreadListGroupListItem;
  const scopes = [
    ...pickableProjectGroups(input.scopes),
    ...input.scopes.filter((scope) => scope.archived),
  ];
  const folders = scopes.map((scope) => ({ scope, children: [] as FolderChild[] }));
  const folderByProject = new Map<string, (typeof folders)[number]>();
  for (const folder of folders) {
    for (const ref of folder.scope.projectRefs) {
      folderByProject.set(scopedProjectKey(ref.environmentId, ref.projectId), folder);
    }
  }

  const pinnedGroupIds = new Set(
    input.items.flatMap((row) =>
      row.type === "group" && row.heading.section === "pinned" ? [row.heading.group.id] : [],
    ),
  );
  const result: ThreadListListItem[] = [];
  const shelves: ThreadListListItem[] = [];
  for (const row of input.items) {
    if (
      (row.type === "group" && row.heading.section === "pinned") ||
      (row.type === "thread" &&
        row.item.variant === "card" &&
        (row.item.pinned ||
          (row.item.thread.group != null && pinnedGroupIds.has(row.item.thread.group.id))))
    ) {
      result.push(row);
    } else if (row.type === "group" && row.mobileGroup && row.mobileGroup.section === "active") {
      // Single-project groups map to their project folder; cross-project groups map to their primary member's folder.
      const { primaryProjectRef } = row.mobileGroup;
      const folder = folderByProject.get(
        scopedProjectKey(primaryProjectRef.environmentId, primaryProjectRef.projectId),
      );
      if (folder) folder.children.push(row);
      else result.push(row);
    } else if (row.type === "pending" || (row.type === "thread" && row.item.variant === "card")) {
      const child = row.type === "thread" ? row.item.thread : row.pendingTask;
      const folder = folderByProject.get(scopedProjectKey(child.environmentId, child.projectId));
      // Shells can arrive before their project. Keep the conversation reachable during hydration.
      if (folder) folder.children.push(row);
      else result.push(row);
    } else {
      shelves.push(row);
    }
  }

  const collapsed = new Set(input.collapsedProjectGroups);
  for (const { scope, children } of folders) {
    if (children.length === 0) continue;
    const expanded = !collapsed.has(scope.key);
    const visibleChildren: FolderChild[] = [];
    const hiddenThreads: EnvironmentThreadShell[] = [];
    let hiddenCount = 0;
    for (const row of children) {
      if (row.type === "pending") {
        if (
          expanded ||
          isSelectedPendingTask(row.pendingTask, input.selectedPendingKey, input.selectedThreadKey)
        ) {
          visibleChildren.push({ ...row, inProjectFolder: true, showPendingDivider: false });
        } else {
          hiddenCount += 1;
        }
      } else if (row.type === "group" && row.mobileGroup) {
        const groupSelected =
          row.mobileGroup.isSelected ||
          (input.selectedThreadKey !== null &&
            row.mobileGroup.members.some(
              (member) =>
                scopedThreadKey(member.environmentId, member.id) === input.selectedThreadKey,
            ));
        if (expanded || groupSelected) {
          visibleChildren.push({ ...row, inProjectFolder: true });
        } else {
          hiddenCount += 1;
          hiddenThreads.push(...row.mobileGroup.activeMembers);
        }
      } else if (row.type === "thread") {
        const thread = row.item.thread;
        if (
          expanded ||
          scopedThreadKey(thread.environmentId, thread.id) === input.selectedThreadKey
        ) {
          visibleChildren.push({ ...row, inProjectFolder: true });
        } else {
          hiddenCount += 1;
          hiddenThreads.push(thread);
        }
      }
    }
    result.push({
      type: "project-folder",
      key: `project-folder:${scope.key}`,
      scope,
      hiddenCount,
      dot: resolveProjectFolderDot(hiddenThreads),
      expanded,
    });
    result.push(...visibleChildren);
  }
  return result.concat(shelves);
}
