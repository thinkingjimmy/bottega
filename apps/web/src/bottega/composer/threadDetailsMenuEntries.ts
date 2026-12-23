/**
 * [INPUT]: Stored THREAD_DETAILS_ITEMS definitions and resolved ThreadDetailsVisibility map.
 * [OUTPUT]: User-facing Thread details menu entries unifying branch, changes, Git actions, and PRs under Code and pull requests.
 * [POS]: Presentation layer shared by ThreadDetailsItemsMenu and Appearance ThreadDetailsItemsRow without renaming stored ClientSettings IDs.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ClientSettings } from "@t3tools/contracts/settings";
import { msg, type Msg } from "gt-react";

import {
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
  type ThreadDetailsItemId,
  type ThreadDetailsVisibility,
} from "~/components/chat/threadDetailsItems";

type ThreadDetailsItem = (typeof THREAD_DETAILS_ITEMS)[number];
type ThreadDetailsItemSettings = Pick<
  ClientSettings,
  "threadDetailsItems" | "threadDetailsUsageEnabled"
>;

const CODE_ITEM_IDS: ReadonlyArray<ThreadDetailsItemId> = [
  "branch",
  "gitActions",
  "changes",
  "repositories",
];
const CODE_ITEM_ID_SET: ReadonlySet<ThreadDetailsItemId> = new Set(CODE_ITEM_IDS);

export interface ThreadDetailsMenuEntry {
  readonly key: string;
  readonly label: string | Msg;
  readonly itemIds: ReadonlyArray<ThreadDetailsItemId>;
}

const ITEM_BY_ID = new Map<ThreadDetailsItemId, ThreadDetailsItem>(
  THREAD_DETAILS_ITEMS.map((item) => [item.id, item]),
);

function buildThreadDetailsMenuEntries(): ReadonlyArray<ThreadDetailsMenuEntry> {
  const entries: ThreadDetailsMenuEntry[] = [];
  let addedCodeGroup = false;
  for (const item of THREAD_DETAILS_ITEMS) {
    if (CODE_ITEM_ID_SET.has(item.id)) {
      if (!addedCodeGroup) {
        entries.push({
          key: "code",
          label: msg("Code and pull requests"),
          itemIds: CODE_ITEM_IDS,
        });
        addedCodeGroup = true;
      }
      continue;
    }
    entries.push({
      key: item.id,
      label: item.label,
      itemIds: [item.id],
    });
  }
  return entries;
}

export const THREAD_DETAILS_MENU_ENTRIES: ReadonlyArray<ThreadDetailsMenuEntry> =
  buildThreadDetailsMenuEntries();

export function isThreadDetailsMenuEntryEnabled(
  entry: ThreadDetailsMenuEntry,
  visibility: ThreadDetailsVisibility,
): boolean {
  return entry.itemIds.some((id) => visibility[id]);
}

export function setThreadDetailsMenuEntry(
  settings: ThreadDetailsItemSettings,
  entry: ThreadDetailsMenuEntry,
  visible: boolean,
): ClientSettings["threadDetailsItems"] {
  let next = settings.threadDetailsItems;
  for (const id of entry.itemIds) {
    const item = ITEM_BY_ID.get(id);
    if (!item) continue;
    next = setThreadDetailsItem({ ...settings, threadDetailsItems: next }, item, visible);
  }
  return next;
}

export function countEnabledThreadDetailsMenuEntries(visibility: ThreadDetailsVisibility): {
  readonly enabled: number;
  readonly total: number;
} {
  let enabled = 0;
  for (const entry of THREAD_DETAILS_MENU_ENTRIES) {
    if (isThreadDetailsMenuEntryEnabled(entry, visibility)) {
      enabled += 1;
    }
  }
  return {
    enabled,
    total: THREAD_DETAILS_MENU_ENTRIES.length,
  };
}
