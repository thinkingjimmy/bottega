/**
 * [INPUT]: Scoped projects, thread list items, collapsed folders, and the selected thread or draft.
 * [OUTPUT]: Project headers with hidden counts and status dots, new-thread target resolution, visible conversations in sidebar order, and pending-row selection.
 * [POS]: Shared list projection for the mobile Chats page and sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListRowStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ScopedProjectRef } from "@t3tools/contracts";

import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import type { HomeProjectScope } from "../../home/homeThreadList";
import type {
  ProjectFolderDot,
  ThreadListV2ListItem,
  ThreadListV2PendingListItem,
  ThreadListV2ThreadListItem,
} from "../../threads/threadListV2";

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

/** Most urgent status among hidden conversations in a project folder; idle and waiting stay quiet. */
export function resolveProjectFolderDot(
  threads: ReadonlyArray<ThreadListRowStatusInput>,
): ProjectFolderDot | null {
  let hasFailed = false;
  let hasUnread = false;
  let hasWorking = false;
  for (const thread of threads) {
    const status = resolveThreadListRowStatus(thread);
    if (
      status === "input" ||
      status === "approval" ||
      status === "request" ||
      status === "limited"
    ) {
      return "attention";
    }
    if (status === "failed") hasFailed = true;
    else if (status === "ready" && hasUnseenCompletion(thread)) hasUnread = true;
    else if (status === "working" || status === "preparing") hasWorking = true;
  }
  return hasFailed ? "failed" : hasUnread ? "unread" : hasWorking ? "working" : null;
}

/** Preferred checkout for a folder's `+` button: the active draft or thread's checkout. */
export function resolvePreferredProjectFolderRef(input: {
  readonly threads: ReadonlyArray<
    Pick<EnvironmentThreadShell, "environmentId" | "id" | "projectId">
  >;
  readonly pendingTasks?: ReadonlyArray<PendingNewTask>;
  readonly selectedThreadKey: string | null;
  readonly selectedPendingKey?: string | null | undefined;
}): ScopedProjectRef | null {
  if (input.pendingTasks && (input.selectedPendingKey || input.selectedThreadKey !== null)) {
    const selectedPending = input.pendingTasks.find((task) =>
      isSelectedPendingTask(task, input.selectedPendingKey, input.selectedThreadKey),
    );
    if (selectedPending) {
      return {
        environmentId: selectedPending.environmentId,
        projectId: selectedPending.projectId,
      };
    }
  }
  if (input.selectedThreadKey !== null) {
    const selectedThread = input.threads.find(
      (thread) => scopedThreadKey(thread.environmentId, thread.id) === input.selectedThreadKey,
    );
    if (selectedThread) {
      return {
        environmentId: selectedThread.environmentId,
        projectId: selectedThread.projectId,
      };
    }
  }
  return null;
}

/** Target project for a folder's `+` button, preferring the active thread's checkout when eligible. */
export function resolveProjectFolderNewThreadProject(input: {
  readonly scope: HomeProjectScope;
  readonly preferredProjectRef?: ScopedProjectRef | null | undefined;
  readonly canOperate: (environmentId: EnvironmentId) => boolean;
}): EnvironmentProject | undefined {
  if (input.scope.archived) return undefined;
  const eligible = (project: EnvironmentProject) =>
    !project.isScratch && project.archivedAt == null && input.canOperate(project.environmentId);
  const preferred = input.preferredProjectRef;
  return (
    (preferred
      ? input.scope.projects.find(
          (project) =>
            project.environmentId === preferred.environmentId &&
            project.id === preferred.projectId &&
            eligible(project),
        )
      : undefined) ?? [input.scope.representative, ...input.scope.projects].find(eligible)
  );
}

export function buildProjectFolderRows(input: {
  readonly items: readonly ThreadListV2ListItem[];
  readonly scopes: readonly HomeProjectScope[];
  readonly collapsedProjectGroups: readonly string[] | undefined;
  readonly selectedThreadKey: string | null;
  readonly selectedPendingKey: string | null | undefined;
}): ThreadListV2ListItem[] {
  type FolderChild = ThreadListV2ThreadListItem | ThreadListV2PendingListItem;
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

  const result: ThreadListV2ListItem[] = [];
  const shelves: ThreadListV2ListItem[] = [];
  for (const row of input.items) {
    if (row.type === "v2-thread" && row.item.pinned) {
      result.push(row);
    } else if (
      row.type === "v2-pending" ||
      (row.type === "v2-thread" && row.item.variant === "card")
    ) {
      const child = row.type === "v2-thread" ? row.item.thread : row.pendingTask;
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
      if (row.type === "v2-pending") {
        if (
          expanded ||
          isSelectedPendingTask(row.pendingTask, input.selectedPendingKey, input.selectedThreadKey)
        ) {
          visibleChildren.push({ ...row, inProjectFolder: true, showPendingDivider: false });
        } else {
          hiddenCount += 1;
        }
      } else {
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
      count: children.length,
      hiddenCount,
      dot: resolveProjectFolderDot(hiddenThreads),
      expanded,
    });
    result.push(...visibleChildren);
  }
  return result.concat(shelves);
}
