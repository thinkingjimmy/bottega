import { useRef } from "react";
import type { ThreadListListItem } from "./threadList";

type ScrollAnchorItem =
  | ThreadListListItem
  | { readonly type: "shelf-spacer"; readonly key: string }
  | { readonly type: "show-more"; readonly key: string };

interface AnchorSnapshot<ItemT extends ScrollAnchorItem> {
  readonly items: ReadonlyArray<ItemT>;
  readonly enabled: boolean;
  readonly environmentId: string | null;
  readonly projectKey: string | null;
}

/** `next` only adds unpinned active rows to `prev`, above any shelf, and keeps the rest as is. */
export function isSimpleActiveInsertion<ItemT extends ScrollAnchorItem>(
  prev: ReadonlyArray<ItemT>,
  next: ReadonlyArray<ItemT>,
): boolean {
  if (prev.length === 0 || next.length <= prev.length) return false;
  let i = 0;
  let seenShelf = false;
  for (const item of next) {
    const old = prev[i];
    if (old && old.key === item.key) {
      if (old.type !== item.type) return false;
      if (
        old.type === "thread" &&
        item.type === "thread" &&
        (old.item.pinned !== item.item.pinned ||
          old.item.variant !== item.item.variant ||
          old.item.snoozed !== item.item.snoozed)
      ) {
        return false;
      }
      if (
        old.type === "group" &&
        item.type === "group" &&
        old.heading.collapsed !== item.heading.collapsed
      ) {
        return false;
      }
      if ("expanded" in old && "expanded" in item && old.expanded !== item.expanded) return false;
      // bottega: Top Pinned/Inbox/Project headers precede active rows; only bottom shelves end the active zone.
      if (
        item.type !== "thread" &&
        item.type !== "group" &&
        item.type !== "pending" &&
        item.type !== "pinned-shelf" &&
        item.type !== "inbox-shelf" &&
        item.type !== "project-folder"
      ) {
        seenShelf = true;
      }
      i++;
    } else if (
      seenShelf ||
      item.type !== "thread" ||
      item.item.variant !== "card" ||
      item.item.pinned ||
      item.item.snoozed
    ) {
      return false;
    }
  }
  return i === prev.length;
}

/**
 * Keeps a scrolled reader's rows in place when new active chats arrive above them. Put
 * `bindContainer` on the view that wraps the list.
 */
export function useThreadListScrollAnchor<ItemT extends ScrollAnchorItem>(
  items: ReadonlyArray<ItemT>,
  enabled: boolean,
  environmentId: string | null,
  projectKey: string | null,
  getListState: () => { readonly isAtStart: boolean; readonly scroll: number } | undefined,
) {
  const committedRef = useRef<AnchorSnapshot<ItemT> | null>(null);
  const cachedRef = useRef<{ next: AnchorSnapshot<ItemT>; allowed: boolean } | null>(null);
  const next: AnchorSnapshot<ItemT> = { items, enabled, environmentId, projectKey };
  // Runs on the list wrapper in commitLayoutEffects after LegendList reads committedRef.
  const bindContainer = (node: unknown) => {
    if (node !== null) committedRef.current = next;
  };
  const shouldRestorePosition = (item: ItemT, _index: number, data: ReadonlyArray<ItemT>) => {
    if (item.type === "shelf-spacer") return false;
    if (cachedRef.current?.next === next) return cachedRef.current.allowed;
    const prev = committedRef.current;
    const state = getListState();
    const allowed =
      data === items &&
      enabled &&
      prev !== null &&
      prev.enabled &&
      prev.environmentId === environmentId &&
      prev.projectKey === projectKey &&
      state !== undefined &&
      !state.isAtStart &&
      state.scroll > 0 &&
      isSimpleActiveInsertion(prev.items, items);
    cachedRef.current = { next, allowed };
    return allowed;
  };
  return {
    bindContainer,
    maintainVisibleContentPosition: {
      data: true as const,
      size: true as const,
      shouldRestorePosition,
    },
  };
}
