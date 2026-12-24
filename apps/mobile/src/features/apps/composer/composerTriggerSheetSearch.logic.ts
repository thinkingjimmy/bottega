/**
 * [INPUT]: Active composer trigger, raw sheet search override text, and host path search entries/pending flag.
 * [OUTPUT]: Normalized effective trigger for sheet search (trimming spaces and optional leading `/`, `@`, or `$`) and stale-safe path entries while host search is pending.
 * [POS]: Keeps sheet search query normalization and stale-entry suppression pure and testable outside `use-composer-command-menu`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComposerTriggerMenuMode } from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import type { ProjectEntry } from "@t3tools/contracts/project";
import type { ComposerTrigger, ComposerTriggerKind } from "@t3tools/shared/composerTrigger";

import type { ComposerCommandItem } from "../../threads/composerCommandItem";

export function normalizeComposerSheetSearchQuery(
  kind: ComposerTriggerKind | null,
  rawQuery: string,
): string {
  const trimmed = rawQuery.trim();
  if (kind === "slash-command") return trimmed.replace(/^\/+/, "").trimStart();
  if (kind === "path") return trimmed.replace(/^@+/, "").trimStart();
  if (kind === "skill") return trimmed.replace(/^\$+/, "").trimStart();
  return trimmed;
}

export function applyComposerSheetSearchOverride(
  trigger: ComposerTrigger | null,
  searchQueryOverride: string | null | undefined,
): ComposerTrigger | null {
  if (!trigger || searchQueryOverride === null || searchQueryOverride === undefined) {
    return trigger;
  }
  return {
    ...trigger,
    query: normalizeComposerSheetSearchQuery(trigger.kind, searchQueryOverride),
  };
}

/** Withhold previous-query path entries while an edited sheet search is still debouncing or awaiting host results. */
export function resolveComposerSheetPathEntries(
  entries: ReadonlyArray<ProjectEntry>,
  options: { readonly hasSheetSearchOverride: boolean; readonly isPending: boolean },
): ReadonlyArray<ProjectEntry> {
  return options.hasSheetSearchOverride && options.isPending ? [] : entries;
}

/** Suppress stale file rows inside an open `@` sheet whenever host path search is pending (including draft-query reopens). */
export function resolveComposerSheetVisibleItems(
  items: ReadonlyArray<ComposerCommandItem>,
  options: { readonly mode: ComposerTriggerMenuMode; readonly isLoading: boolean },
): ReadonlyArray<ComposerCommandItem> {
  if (options.mode !== "mention" || !options.isLoading) {
    return items;
  }
  return items.filter((item) => item.type !== "path");
}
