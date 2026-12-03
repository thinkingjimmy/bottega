/**
 * [INPUT]: Globally ordered SQLite members, their full group counts, and declared select options.
 * [OUTPUT]: Stable group headers, record indices, and completed group footers for the virtual grid.
 * [POS]: Maps database rows to the table's visible order without changing editor indices.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { BaseColumn, BaseRow, RecordGroup } from "../../../core/model/base-values";
import { laneKey } from "../kanban/board";

type Item =
  | { kind: "row"; id: string; index: number }
  | { kind: "group" | "subtotal"; id: string; group: RecordGroup };

export function groupRows(rows: BaseRow[], field: BaseColumn, more: boolean): Item[] {
  const groups = new Map<string, { group: RecordGroup; indices: number[] }>();
  const declared = field.type === "select" && field.options.length > 0;
  if (declared) {
    if (!field.notNull && !field.primaryKey) {
      const group = { value: null, storage: "null", count: 0 } as const;
      groups.set(laneKey(group), { group, indices: [] });
    }
    for (const option of field.options) {
      const group = { option, value: option.value, storage: "text", count: 0 } as const;
      groups.set(laneKey(group), { group, indices: [] });
    }
  }
  let last: string | undefined;
  rows.forEach((row, index) => {
    const group = row.group;
    if (!group) return;
    last = laneKey(group);
    const entry = groups.get(last) ?? { group, indices: [] };
    entry.group = group;
    entry.indices.push(index);
    groups.set(last, entry);
  });
  const items: Item[] = [];
  const entries = [...groups.entries()];
  // Unknown select values can form an unassigned group even in a NOT NULL column.
  if (declared && entries.at(-1)?.[1].group.storage === "null") entries.unshift(entries.pop()!);
  for (const [key, { group, indices }] of entries) {
    items.push({ kind: "group", id: "group:" + key, group });
    for (const index of indices) items.push({ kind: "row", index, id: rows[index]!.id });
    if (!more || indices.length >= group.count)
      items.push({ kind: "subtotal", id: "subtotal:" + key, group });
    if (more && key === last) break;
  }
  return items;
}
