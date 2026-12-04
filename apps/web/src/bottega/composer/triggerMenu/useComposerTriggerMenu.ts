/**
 * [INPUT]: The active composer trigger, raw suggestion items, project scope key, and local MRU store.
 * [OUTPUT]: The drill-down menu view, flat navigable entries, drill/back/MRU handlers, and portrait-phone sheet state.
 * [POS]: Coordinates dual-trigger (@ and /) browsing and keyboard navigation for ChatComposer.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  buildComposerTriggerMenuView,
  composerTriggerCategoryRowId,
  defaultMentionFallbackRecentIds,
  defaultSlashFallbackRecentIds,
  groupComposerTriggerItems,
  type ComposerTriggerCategoryId,
  type ComposerTriggerMenuEntry,
  type ComposerTriggerMenuItemLike,
  type ComposerTriggerMenuMode,
  type ComposerTriggerMenuView,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { useState } from "react";
import type { ComposerTrigger } from "~/composer-logic";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useStableCallback } from "~/hooks/useStableCallback";
import { recordWebComposerTriggerMru, useWebComposerTriggerMru } from "./composerTriggerMruStore";

/** A touch phone held upright, where the keyboard leaves an inline menu too little room. */
const PHONE_PORTRAIT_QUERY = "(max-width: 599px) and (orientation: portrait) and (pointer: coarse)";

function modeForTrigger(trigger: ComposerTrigger | null): ComposerTriggerMenuMode | null {
  if (!trigger) return null;
  if (trigger.kind === "slash-command") return "slash";
  if (trigger.kind === "path" || trigger.kind === "skill") return "mention";
  return null;
}

export function useComposerTriggerMenu<Item extends ComposerTriggerMenuItemLike>(input: {
  readonly trigger: ComposerTrigger | null;
  readonly items: ReadonlyArray<Item>;
  readonly scopeKey: string;
}) {
  const { trigger, items, scopeKey } = input;
  const mode = modeForTrigger(trigger);
  const menuKey = trigger && mode ? `${trigger.kind}:${trigger.rangeStart}` : null;
  const [drilled, setDrilled] = useState<{
    readonly menuKey: string;
    readonly category: ComposerTriggerCategoryId;
  }>();
  const [sheetClosedFor, setSheetClosedFor] = useState<string | null>(null);
  // Each new trigger opens at root and may open its portrait sheet again.
  if (menuKey === null && (drilled !== undefined || sheetClosedFor !== null)) {
    setDrilled(undefined);
    setSheetClosedFor(null);
  }

  const mru = useWebComposerTriggerMru();
  const phonePortrait = useMediaQuery(PHONE_PORTRAIT_QUERY);
  const lockedFromDollar = trigger?.kind === "skill";
  const drilledCategory =
    menuKey !== null && drilled?.menuKey === menuKey ? drilled.category : null;

  const view: ComposerTriggerMenuView<Item> | null = (() => {
    if (!trigger || !mode) return null;
    // Empty query with no items still returns null so loading/empty state renders directly.
    if (items.length === 0 && drilledCategory === null) return null;
    const groups = groupComposerTriggerItems(mode, items);
    const mruIds = mode === "mention" ? (mru.atByScope[scopeKey] ?? []) : mru.slash;
    const fallbackRecentIds =
      mode === "mention"
        ? defaultMentionFallbackRecentIds(groups)
        : defaultSlashFallbackRecentIds(trigger.rangeStart === 0);
    return buildComposerTriggerMenuView({
      mode,
      query: trigger.query,
      items,
      drilledCategory,
      lockedFromDollar,
      mruIds,
      fallbackRecentIds,
    });
  })();

  const entries: ReadonlyArray<ComposerTriggerMenuEntry<Item>> = view
    ? view.entries
    : items.map((item) => ({ kind: "item" as const, id: item.id, item }));

  const drillIn = useStableCallback((category: ComposerTriggerCategoryId) => {
    if (menuKey === null) return false;
    setDrilled({ menuKey, category });
    return true;
  });

  const stepBack = useStableCallback(
    (): {
      readonly exited: boolean;
      readonly focusEntryId: string | null;
    } => {
      if (menuKey === null || lockedFromDollar || drilledCategory === null) {
        return { exited: false, focusEntryId: null };
      }
      const previousCategory = drilledCategory;
      setDrilled(undefined);
      return { exited: true, focusEntryId: composerTriggerCategoryRowId(previousCategory) };
    },
  );

  const recordSelection = useStableCallback((item: Item) => {
    if (!mode) return;
    recordWebComposerTriggerMru(mode, scopeKey, item.id);
  });

  // Bare `/` or bare `@` opens the sheet on portrait phones; typing after it filters inline.
  const sheet =
    view !== null &&
    phonePortrait &&
    !lockedFromDollar &&
    trigger?.query === "" &&
    sheetClosedFor !== menuKey;
  const closeSheet = useStableCallback(() => setSheetClosedFor(menuKey));

  return {
    view,
    entries,
    drillIn,
    stepBack,
    recordSelection,
    sheet,
    closeSheet,
  };
}
