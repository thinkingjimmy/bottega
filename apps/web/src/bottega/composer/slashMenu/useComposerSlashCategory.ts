/**
 * [INPUT]: The composer trigger and the slash menu items it found.
 * [OUTPUT]: The items the chosen category shows, the menu view, whether a phone shows it as a sheet, and its handlers.
 * [POS]: Lets ChatComposer narrow keyboard navigation to the category the slash menu shows.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  composerSlashMenuView,
  stepComposerSlashCategory,
  type ComposerSlashCategory,
} from "@t3tools/client-runtime/bottega/composer-slash-menu";
import { useState } from "react";
import type { ComposerTrigger } from "~/composer-logic";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useStableCallback } from "~/hooks/useStableCallback";

/** A touch phone held upright, where the keyboard leaves an inline menu too little room. */
const PHONE_PORTRAIT_QUERY = "(max-width: 599px) and (orientation: portrait) and (pointer: coarse)";

export function useComposerSlashCategory<
  Item extends { readonly id: string; readonly type: string },
>(trigger: ComposerTrigger | null, items: Item[]) {
  const menuKey = trigger?.kind === "slash-command" ? trigger.rangeStart : null;
  const [chosen, setChosen] = useState<{ menuKey: number; category: ComposerSlashCategory }>();
  const [sheetClosedFor, setSheetClosedFor] = useState<number | null>(null);
  // Each new slash menu starts at All and may open its sheet again.
  if (menuKey === null && (chosen !== undefined || sheetClosedFor !== null)) {
    setChosen(undefined);
    setSheetClosedFor(null);
  }
  const phonePortrait = useMediaQuery(PHONE_PORTRAIT_QUERY);
  const view =
    menuKey === null || items.length === 0
      ? null
      : composerSlashMenuView(items, chosen?.menuKey === menuKey ? chosen.category : "all");

  const select = useStableCallback((category: ComposerSlashCategory) => {
    if (menuKey !== null) setChosen({ menuKey, category });
  });
  const step = useStableCallback((direction: 1 | -1) => {
    if (!view) return false;
    select(stepComposerSlashCategory(view.groups, view.category, direction));
    return true;
  });

  // A bare slash opens the sheet; once closed, typing after the slash filters inline.
  const sheet =
    view !== null && phonePortrait && trigger?.query === "" && sheetClosedFor !== menuKey;
  const closeSheet = useStableCallback(() => setSheetClosedFor(menuKey));

  return { items: view ? view.items : items, view, select, step, sheet, closeSheet };
}
