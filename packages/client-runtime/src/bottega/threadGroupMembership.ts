/**
 * [INPUT]: Group edits, confirmed removals and live snapshots across machines.
 * [OUTPUT]: Guarded membership writes, including the last member of a shrinking group.
 * [POS]: Shared by web, desktop and mobile thread actions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isListedThreadLineage, type ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as Atom from "effect/reactivity/Atom";
import { enabledEnvironmentIds } from "../state/connections.ts";
import { threadKey } from "../state/entities.ts";
import type { createEnvironmentThreadShellAtoms } from "../state/threadShell.ts";
import { scopedThreadKey } from "../environment/scoped.ts";
import type { EnvironmentThreadShell as Thread } from "../state/models.ts";

export type ThreadGroupChange = { readonly thread: Thread; readonly group: ThreadGroup | null };
export type ThreadGroupUpdate =
  | readonly ThreadGroupChange[]
  | { readonly thread: Thread; readonly removedBy: "archive" | "delete" };

function key(thread: Thread) {
  return scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id });
}

export function createGroupMembershipShellsAtom(
  input: Parameters<typeof createEnvironmentThreadShellAtoms>[0],
  threadShellsAtom: Atom.Atom<readonly Thread[]>,
  movedThreadCopyKeys: (threads: readonly Thread[]) => ReadonlySet<string>,
  removedCopyKeysAtom: Atom.Atom<ReadonlySet<string>>,
): Atom.Atom<readonly Thread[] | null> {
  return Atom.make((get) => {
    const catalog = get(input.catalogValueAtom);
    if (!catalog.isReady) return null;
    const threads = get(threadShellsAtom);
    // A continuation can still be listed or its removal can be confirmed by the destination.
    const moved = new Set([...movedThreadCopyKeys(threads), ...get(removedCopyKeysAtom)]);
    const protectedGroups = new Set<string>();
    for (const environmentId of enabledEnvironmentIds(catalog)) {
      const snapshot = get(input.snapshotAtom(environmentId));
      if (!snapshot || get(input.shellStateAtom(environmentId)).status !== "live") return null;
      if (get(input.threadGroupsEnabledAtom(environmentId))) continue;
      // A disabled machine hides its memberships and refuses edits. Keep those groups intact.
      for (const thread of snapshot.threads) {
        if (
          thread.group &&
          !thread.archivedAt &&
          !thread.deletedAt &&
          isListedThreadLineage(thread.lineage) &&
          thread.origin?.kind !== "app" &&
          !moved.has(threadKey({ environmentId, threadId: thread.id }))
        )
          protectedGroups.add(thread.group.id);
      }
    }
    if (!moved.size && !protectedGroups.size) return threads;
    return threads.filter(
      (thread) =>
        !moved.has(threadKey({ environmentId: thread.environmentId, threadId: thread.id })) &&
        !(thread.group && protectedGroups.has(thread.group.id)),
    );
  });
}

export async function applyThreadGroupChanges<
  Result extends { readonly _tag: "Success" | "Failure" },
>(
  update: ThreadGroupUpdate,
  readThreads: () => readonly Thread[] | null,
  write: (change: ThreadGroupChange) => Promise<Result>,
  onDissolve?: (groupId: string, remainingKey: string) => void,
) {
  const changes = "removedBy" in update ? [] : update;
  const results = await Promise.all(changes.map(write));
  // A new group starts with one member. Only a confirmed departure can dissolve a group.
  const shrinking = new Set<string>();
  const departed = new Set<string>();
  if ("removedBy" in update && update.thread.group && update.thread.archivedAt === null) {
    shrinking.add(update.thread.group.id);
    departed.add(key(update.thread));
  }
  for (const [index, { thread, group }] of changes.entries()) {
    if (results[index]?._tag !== "Success" || !thread.group || thread.group.id === group?.id)
      continue;
    shrinking.add(thread.group.id);
    departed.add(key(thread));
  }
  // Never replace a rejected move with an ungroup, or undo a join in the same batch.
  for (const [index, { thread, group }] of changes.entries()) {
    if (group) shrinking.delete(group.id);
    if (thread.group && results[index]?._tag === "Failure") shrinking.delete(thread.group.id);
  }
  if (!shrinking.size) return results;

  // A command can finish before its shell update. Exclude confirmed moves in either order.
  const last = new Map<string, Thread | null>();
  for (const thread of readThreads() ?? []) {
    const id = thread.group?.id;
    if (
      !id ||
      !shrinking.has(id) ||
      !isListedThreadLineage(thread.lineage) ||
      thread.origin?.kind === "app" ||
      thread.archivedAt ||
      thread.deletedAt ||
      departed.has(key(thread))
    )
      continue;
    last.set(id, last.has(id) ? null : thread);
  }
  const cleanup = [];
  // An earlier archive can be undone after the entire group has dissolved.
  if ("removedBy" in update && update.removedBy === "archive")
    cleanup.push(write({ thread: update.thread, group: null }));
  for (const [id, thread] of last) {
    if (!thread) continue;
    onDissolve?.(id, key(thread));
    cleanup.push(write({ thread, group: null }));
  }
  return results.concat(await Promise.all(cleanup));
}
