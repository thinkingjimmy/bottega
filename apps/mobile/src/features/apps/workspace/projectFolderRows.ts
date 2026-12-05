/**
 * [INPUT]: Scoped projects, thread list items, collapsed folders, and the selected thread or draft.
 * [OUTPUT]: Project headers with their icon sources, visible conversations in sidebar order, and pending-row selection.
 * [POS]: Shared list projection for the mobile Chats page and sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";

import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import type { HomeProjectScope } from "../../home/homeThreadList";
import type {
  ThreadListV2ListItem,
  ThreadListV2PendingListItem,
  ThreadListV2ThreadListItem,
} from "../../threads/threadListV2";

export interface ProjectFolderListItem {
  readonly type: "project-folder";
  readonly key: string;
  readonly scope: HomeProjectScope;
  readonly count: number;
  readonly expanded: boolean;
}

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
    result.push({
      type: "project-folder",
      key: `project-folder:${scope.key}`,
      scope,
      count: children.length,
      expanded,
    });
    for (const row of children) {
      if (row.type === "v2-pending") {
        if (
          expanded ||
          isSelectedPendingTask(row.pendingTask, input.selectedPendingKey, input.selectedThreadKey)
        ) {
          result.push({ ...row, inProjectFolder: true, showPendingDivider: false });
        }
      } else {
        const thread = row.item.thread;
        if (
          expanded ||
          scopedThreadKey(thread.environmentId, thread.id) === input.selectedThreadKey
        ) {
          result.push({ ...row, inProjectFolder: true });
        }
      }
    }
  }
  return result.concat(shelves);
}
