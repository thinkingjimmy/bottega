/**
 * [INPUT]: A Base select or multiselect column and its SQLite cell value.
 * [OUTPUT]: Shared colored option pills reusing Kanban's nine-tone optionTone mapping.
 * [POS]: Used across Table, SelectCellMenu, Gallery, List, Kanban, RowDetails, and FieldEditor.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { multiselectValue, type BaseColumn, type SqlValue } from "../../../core/model/base-values";
import { optionTone } from "../../views/kanban/board";
import "../../../styles/tones.css";

function optionValues(column: BaseColumn, value: SqlValue | undefined): string[] {
  if (value === undefined || value === null || value === "") return [];
  if (column.type === "multiselect") {
    const parsed = multiselectValue(value);
    if (parsed.length > 0) return parsed;
    const raw = String(value).trim();
    return raw && raw !== "[]" ? [raw] : [];
  }
  return [String(value)];
}

export function OptionPills({
  column,
  value,
  emptyFallback = null,
  className,
}: {
  column: BaseColumn;
  value: SqlValue | undefined;
  emptyFallback?: ReactNode;
  className?: string | undefined;
}) {
  const rawKeys = optionValues(column, value);
  if (!rawKeys.length) {
    return <>{emptyFallback}</>;
  }
  const seen = new Map<string, number>();
  const items = rawKeys.map((key) => {
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    const label = column.options.find((option) => option.value === key)?.label ?? key;
    const tone = optionTone(column, key);
    return { key: count === 1 ? key : `${key}#${count}`, label, tone };
  });

  return (
    <span className={className ? `option-pills ${className}` : "option-pills"}>
      {items.map((item) => (
        <span key={item.key} className="tone-chip" data-tone={item.tone}>
          <span className="tone-dot" aria-hidden />
          <span className="tone-chip-label">{item.label}</span>
        </span>
      ))}
    </span>
  );
}
