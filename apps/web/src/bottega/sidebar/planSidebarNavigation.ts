/**
 * [INPUT]: The current row, sidebar order, threads being parked and navigation callbacks.
 * [OUTPUT]: A navigation to run after a successful write, or null to stay in the group.
 * [POS]: Keeps sidebar order separate from the full membership of each group.
 * [PROTOCOL]: Update this header when making changes.
 */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  readVisibleThreadShells,
  readEnvironmentThreadGroupsEnabled,
  readThreadShell,
  readDelegatedUnderParent,
} from "~/state/entities";
import { groupHasAvailableMember, groupIdFromRowKey } from "./multiColumnSidebarGroups.logic";

function readGroupMembers() {
  return filterVisibleThreadListThreads(readVisibleThreadShells(), {
    delegatedUnderParent: readDelegatedUnderParent(),
  }).filter((thread) => thread.group && readEnvironmentThreadGroupsEnabled(thread.environmentId));
}

export function planSidebarNavigation(input: {
  threadKey: string;
  rowKey: string;
  orderedKeys: readonly string[];
  settledKeys: ReadonlySet<string>;
  snoozedKeys: ReadonlySet<string>;
  coParkingKeys: ReadonlySet<string> | undefined;
  wrap: boolean;
  navigateToGroup: (id: string) => unknown;
  navigateToThread: (ref: ScopedThreadRef) => unknown;
  onEmpty: () => void;
}): (() => void) | null {
  const { orderedKeys, rowKey, coParkingKeys, wrap } = input;
  const group = groupIdFromRowKey(rowKey);
  if (
    wrap &&
    group &&
    groupHasAvailableMember(
      group,
      readGroupMembers(),
      new Date().toISOString(),
      new Set([input.threadKey, ...(coParkingKeys ?? [])]),
    )
  )
    return null;

  const index = orderedKeys.indexOf(rowKey);
  const candidates =
    index === -1
      ? []
      : [...orderedKeys.slice(index + 1), ...(wrap ? orderedKeys.slice(0, index) : [])].filter(
          (key) =>
            !input.settledKeys.has(key) && !input.snoozedKeys.has(key) && !coParkingKeys?.has(key),
        );
  // A candidate can be parked or deleted by another client during the write.
  return () => {
    const now = new Date().toISOString();
    let current: ReturnType<typeof readGroupMembers> | undefined;
    for (const key of candidates) {
      const groupId = groupIdFromRowKey(key);
      if (groupId !== null) {
        if (!groupHasAvailableMember(groupId, (current ??= readGroupMembers()), now, coParkingKeys))
          continue;
        void input.navigateToGroup(groupId);
        return;
      }
      const ref = parseScopedThreadKey(key);
      if (!ref) continue;
      const thread = readThreadShell(ref);
      if (
        thread &&
        thread.archivedAt === null &&
        thread.settledOverride !== "settled" &&
        !effectiveSnoozed(thread, { now })
      ) {
        void input.navigateToThread(ref);
        return;
      }
    }
    input.onEmpty();
  };
}
