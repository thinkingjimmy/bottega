/**
 * [INPUT]: Threads, their saved layout and the visible tracks at pickup.
 * [OUTPUT]: Valid group changes, shared preview and drop order, and offsets for crossed columns.
 * [POS]: Shared rules for the multi-column workspace and sidebar drag sensor.
 * [PROTOCOL]: Update this header when making changes.
 */
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadGroupChange } from "@t3tools/client-runtime/state/thread-groups";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isListedThreadLineage, type ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import {
  groupThreadColumnKey,
  groupToolColumnKey,
  planOpenGroupThreadInLayout,
  type MultiColumnGroupLayoutRecord,
} from "./multiColumnGroupWorkspace.logic";
import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";

// Each divider has exactly one neighbor that can slide across it toward the picked column.
export function planThreadColumnDrag(
  tracks: readonly { left: number; right: number }[],
  from: number,
) {
  const origin = tracks[from]!;
  const width = origin.right - origin.left;
  const dividers = tracks.slice(1).map((right, index) => {
    const left = tracks[index]!;
    const gap = right.left - left.right;
    return {
      x: left.right + gap / 2,
      neighbor: index < from ? index : index + 1,
      distance: (index < from ? 1 : -1) * (width + gap),
    };
  });
  return {
    dividers,
    target(x: number, current: number) {
      if (x < tracks[0]!.left || x > tracks.at(-1)!.right) return from;
      // A small dead band prevents flicker. A fast move can cross several dividers at once.
      let next = current;
      while (next < dividers.length && x > dividers[next]!.x + 8) next++;
      while (next > 0 && x < dividers[next - 1]!.x - 8) next--;
      return next;
    },
  };
}

function canJoinGroup(thread: EnvironmentThreadShell) {
  return (
    thread.archivedAt === null &&
    thread.deletedAt === null &&
    thread.origin?.kind !== "app" &&
    thread.delegatedFrom == null &&
    thread.workflowRun == null &&
    isListedThreadLineage(thread.lineage)
  );
}

export function canGroupThreads(source: EnvironmentThreadShell, target: EnvironmentThreadShell) {
  return (
    !source.group &&
    (source.id !== target.id || source.environmentId !== target.environmentId) &&
    canJoinGroup(source) &&
    canJoinGroup(target)
  );
}

export async function applyThreadGroupDrop(
  source: EnvironmentThreadShell,
  target: EnvironmentThreadShell,
  group: ThreadGroup,
  setGroups: (changes: readonly ThreadGroupChange[]) => Promise<boolean>,
) {
  // Join the sidebar thread first. Changing the open thread switches the view to the group.
  if (!(await setGroups([{ thread: source, group }]))) return false;
  if (target.group || (await setGroups([{ thread: target, group }]))) return true;
  // The server checks expectedGroup, so a later move by the user wins over this rollback.
  await setGroups([{ thread: { ...source, group }, group: null }]);
  return false;
}

export type ThreadDropSide = "left" | "right";
export type ThreadDropWorkspace = {
  ids: readonly string[];
  weights: Readonly<Record<string, number>>;
};

export function placeThreadColumn(
  columns: readonly string[],
  source: string,
  target: string,
  side: ThreadDropSide,
) {
  // The group can already include the new column by the time membership syncs.
  const others = columns.filter((id) => id !== source);
  const index = others.indexOf(target);
  const insertion = index < 0 ? others.length : index + (side === "right" ? 1 : 0);
  others.splice(insertion, 0, source);
  return others;
}

export function layoutAfterGroupDrop(
  current: MultiColumnGroupLayoutRecord | null,
  target: ScopedThreadRef,
  source: ScopedThreadRef,
  side: ThreadDropSide,
  initial?: ThreadDropWorkspace,
) {
  const targetId = groupThreadColumnKey(target);
  const groupKey = (id: string) =>
    id === MULTI_COLUMN_CHAT_COLUMN_ID ? targetId : groupToolColumnKey(target, id);
  const layout = current ?? {
    visibleColumnKeys: initial?.ids.map(groupKey) ?? [targetId],
    knownMemberKeys: [scopedThreadKey(target)],
    activeMemberKeys: [],
    weightsByColumnKey: Object.fromEntries(
      Object.entries(initial?.weights ?? {}).map(([id, weight]) => [groupKey(id), weight]),
    ),
    updatedAt: 0,
  };
  return {
    ...planOpenGroupThreadInLayout(layout, source).layout,
    visibleColumnKeys: placeThreadColumn(
      layout.visibleColumnKeys,
      groupThreadColumnKey(source),
      targetId,
      side,
    ),
  };
}
