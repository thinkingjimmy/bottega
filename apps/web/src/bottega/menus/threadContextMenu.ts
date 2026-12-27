/**
 * [INPUT]: Canonical thread action menu items from buildThreadActionMenuItems and a message resolver.
 * [OUTPUT]: Grouped thread actions with compact labels and action icons for the quick-action bar.
 * [POS]: Presentation layer for thread right-click and header overflow menus (Sidebar, TopTabBar, ChatHeader).
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";

import type { ThreadActionMenuId } from "~/components/threadActionMenu.logic";
import type { MessageResolver } from "~/i18n/messages";

type ThreadMenuItem = ContextMenuItem<ThreadActionMenuId>;

const QUICK_ACTION_ORDER: ReadonlyArray<ThreadActionMenuId> = [
  "pin",
  "unpin",
  "settle",
  "unsettle",
  "mark-unread",
  "popout",
];

function stripSeparator(item: ThreadMenuItem): ThreadMenuItem {
  const { separatorBefore: _separatorBefore, ...rest } = item;
  return rest;
}

function quickActionPresentation(
  item: ThreadMenuItem,
  resolve: MessageResolver,
): Pick<ThreadMenuItem, "shortLabel" | "icon"> {
  switch (item.id) {
    case "pin":
      return {
        shortLabel: resolve(msg({ context: "quick action tile: pin thread" })`Pin`),
      };
    case "unpin":
      return {
        shortLabel: resolve(msg({ context: "quick action tile: unpin thread" })`Unpin`),
      };
    case "settle":
      return { shortLabel: resolve(msg({ context: "quick action tile: settle thread" })`Settle`) };
    case "unsettle":
      return {
        icon: "undo-2",
        shortLabel: resolve(msg({ context: "quick action tile: unsettle thread" })`Unsettle`),
      };
    case "mark-unread":
      return {
        icon: "mail",
        shortLabel: resolve(msg({ context: "quick action tile: mark thread unread" })`Unread`),
      };
    case "popout":
      return item.icon === "square-arrow-down-left"
        ? {
            shortLabel: resolve(
              msg({ context: "quick action tile: return thread to main window" })`Return`,
            ),
          }
        : {
            shortLabel: resolve(
              msg({ context: "quick action tile: open thread in window" })`Pop out`,
            ),
          };
    default:
      return {};
  }
}

function withFirstSeparator(
  items: ReadonlyArray<ThreadMenuItem>,
  needsSeparator: boolean,
): ThreadMenuItem[] {
  if (!needsSeparator || items.length === 0) return [...items];
  const [first, ...rest] = items;
  return [{ ...first!, separatorBefore: true }, ...rest];
}

export interface BottegaThreadContextMenuOptions {
  readonly settleAtBottom?: boolean | undefined;
  readonly hideSnooze?: boolean | undefined;
}

/** Reorganizes flat thread actions into an adaptive quick-action bar, Organize/More submenus, and Project settings above Archive. */
export function formatBottegaThreadContextMenu(
  items: ReadonlyArray<ThreadMenuItem>,
  resolve: MessageResolver,
  options?: BottegaThreadContextMenuOptions,
): ReadonlyArray<ThreadMenuItem> {
  const byId = new Map<ThreadActionMenuId, ThreadMenuItem>();
  const extraItems: ThreadMenuItem[] = [];
  const handled = new Set<ThreadActionMenuId>([
    "pin",
    "unpin",
    "settle",
    "unsettle",
    "mark-unread",
    "popout",
    "find",
    "snooze",
    "unsnooze",
    "rename",
    "group",
    "groups",
    "ungroup",
    "move-workspace",
    "continue-elsewhere",
    "turn-into-project",
    "new-thread-on-branch",
    "copy-thread",
    "copy",
    "regenerate-title",
    "share-guest",
    "auto-settle",
    "filter-by-project",
    "project-settings",
    "archive",
    "discard-draft",
    "delete",
  ]);

  for (const item of items) {
    if (handled.has(item.id)) {
      byId.set(item.id, stripSeparator(item));
    } else {
      extraItems.push(stripSeparator(item));
    }
  }

  const take = (...ids: ReadonlyArray<ThreadActionMenuId>): ThreadMenuItem | null => {
    for (const id of ids) {
      const found = byId.get(id);
      if (found) return found;
    }
    return null;
  };

  // 1. Adaptive top quick-action bar (2–4 items depending on Settings & thread state).
  const quickCandidates: ThreadMenuItem[] = [];
  for (const id of QUICK_ACTION_ORDER) {
    if (options?.settleAtBottom && (id === "settle" || id === "unsettle")) continue;
    const item = byId.get(id);
    if (item && (!item.children || item.children.length === 0)) {
      quickCandidates.push(item);
    }
  }
  const useQuickBar = quickCandidates.length >= 2;
  const quickSection: ThreadMenuItem[] = useQuickBar
    ? quickCandidates.map((item) => ({
        ...item,
        quickAction: true,
        ...quickActionPresentation(item, resolve),
      }))
    : quickCandidates;

  // 2. Core thread actions + Organize submenu.
  const coreSection: ThreadMenuItem[] = [];
  const findItem = take("find");
  if (findItem) coreSection.push(findItem);
  const snoozeItem = options?.hideSnooze ? null : take("snooze", "unsnooze");
  if (snoozeItem) coreSection.push(snoozeItem);
  const renameItem = take("rename");
  if (renameItem) {
    coreSection.push({
      ...renameItem,
      label: resolve(msg({ context: "verb, rename the thread" })`Rename`),
    });
  }

  const organizeChildren: ThreadMenuItem[] = [];
  for (const id of [
    "groups",
    "group",
    "ungroup",
    "move-workspace",
    "continue-elsewhere",
    "turn-into-project",
  ] as const) {
    const item = byId.get(id);
    if (item) organizeChildren.push(item);
  }
  const newOnBranch = take("new-thread-on-branch");
  if (newOnBranch) {
    organizeChildren.push(
      organizeChildren.length > 0 ? { ...newOnBranch, separatorBefore: true } : newOnBranch,
    );
  }
  if (organizeChildren.length === 1) {
    coreSection.push(organizeChildren[0]!);
  } else if (organizeChildren.length > 1) {
    coreSection.push({
      id: "organize",
      label: resolve(msg({ context: "submenu for grouping and moving a thread" })`Organize`),
      icon: "list-tree",
      disabled: organizeChildren.every((child) => child.disabled === true),
      children: organizeChildren,
    });
  }

  // 3. Utilities & Project (More sits last in the utility group; Project settings stays outside More).
  const utilitySection: ThreadMenuItem[] = [];
  const copyThreadItem = take("copy-thread");
  if (copyThreadItem) utilitySection.push(copyThreadItem);
  const copyItem = take("copy");
  if (copyItem) utilitySection.push(copyItem);

  const projectSettingsItem = take("project-settings");
  if (projectSettingsItem) {
    utilitySection.push(projectSettingsItem);
  }

  const moreChildren: ThreadMenuItem[] = [];
  const regenItem = take("regenerate-title");
  if (regenItem) moreChildren.push(regenItem);
  const shareItem = take("share-guest");
  if (shareItem) moreChildren.push(shareItem);
  const autoSettleItem = take("auto-settle");
  if (autoSettleItem) {
    moreChildren.push(autoSettleItem);
  }
  for (const extra of extraItems) {
    moreChildren.push(extra);
  }
  const filterItem = take("filter-by-project");
  if (filterItem) {
    moreChildren.push(
      moreChildren.length > 0 ? { ...filterItem, separatorBefore: true } : filterItem,
    );
  }
  if (moreChildren.length === 1) {
    utilitySection.push(moreChildren[0]!);
  } else if (moreChildren.length > 1) {
    utilitySection.push({
      id: "more",
      label: resolve(msg({ context: "submenu for secondary thread actions" })`More`),
      icon: "ellipsis",
      disabled: moreChildren.every((child) => child.disabled === true),
      children: moreChildren,
    });
  }

  // 4. Optional bottom-anchored settle section (multi-column card headers) & destructive footer.
  const settleSection: ThreadMenuItem[] = [];
  if (options?.settleAtBottom) {
    const settleItem = take("settle", "unsettle");
    if (settleItem) settleSection.push(settleItem);
  }

  const destructiveSection: ThreadMenuItem[] = [];
  const archiveItem = take("archive");
  if (archiveItem) {
    destructiveSection.push({
      ...archiveItem,
      label: resolve(msg({ context: "verb, archive the thread" })`Archive`),
    });
  }
  const discardDraftItem = take("discard-draft");
  if (discardDraftItem) destructiveSection.push(discardDraftItem);
  const deleteItem = take("delete");
  if (deleteItem) destructiveSection.push(deleteItem);

  const result: ThreadMenuItem[] = [...quickSection];
  const hasQuick = quickSection.length > 0;
  // The bar has its own spacing. Only a standalone action row needs a divider.
  result.push(...withFirstSeparator(coreSection, hasQuick && !useQuickBar));
  result.push(...withFirstSeparator(utilitySection, result.length > 0));
  result.push(...withFirstSeparator(settleSection, result.length > 0));
  result.push(...withFirstSeparator(destructiveSection, result.length > 0));
  return result;
}
