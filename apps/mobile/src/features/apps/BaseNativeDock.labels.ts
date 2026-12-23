/**
 * [INPUT]: Base dock items, selection count, and the active gt translator.
 * [OUTPUT]: Localized accessibility and toolbar labels shared by iOS and Android Base docks.
 * [POS]: Keeps Base native dock copy unified across platforms without duplicate translation entries.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseDockItem } from "@t3tools/contracts/bottega";
import { part, plural, type useGT } from "gt-react-native";

type GtTranslator = ReturnType<typeof useGT>;

export function resolveBaseDockItemLabel(item: BaseDockItem, gt: GtTranslator): string {
  switch (item.id) {
    case "group":
      return gt`Group`;
    case "sort":
      return gt`Sort`;
    case "find":
      return gt`Find records`;
    case "filter":
      return item.count
        ? gt`${plural({ count: item.count }, { one: part`${{ count: item.count }} filter`, other: part`${{ count: item.count }} filters` })}`
        : gt`Filter`;
    case "fields":
      return gt`Fields`;
    case "select":
      return gt`Select rows`;
  }
}

export function resolveBaseDockSelectionLabel(count: number, gt: GtTranslator): string {
  if (count <= 0) return gt`Select rows`;
  return gt`${plural({ count }, { one: part`${{ count }} row selected`, other: part`${{ count }} rows selected` })}`;
}
