/**
 * [INPUT]: Visible columns, live page revisions, original row snapshots, and the Base write API.
 * [OUTPUT]: One cell draft with guarded saves, focus restoration, and sequential cell navigation.
 * [POS]: Coordinates table editors across live refreshes and virtual rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  isBinaryCell,
  type BaseColumn,
  type BaseRow,
  type SqlValue,
} from "../../../core/model/base-values";
import type { BaseTable } from "../../../data/catalog";
import { updateRow } from "../../../data/mutations";
import { useBaseText, useWriteErrorText } from "../../i18n/translate";
import { encodeDraft, type Draft } from "../CellFields";
import {
  columnReadOnly,
  editedRowIndex,
  matchesOwnWrite,
  nextEditableCell,
  type Cell,
} from "./cellEditing.logic";

export type { Cell } from "./cellEditing.logic";
type Session = Cell & {
  draft?: Draft;
  error?: string | undefined;
  saving?: boolean;
  until?: number;
  savedValue?: SqlValue;
};
type Next = { cell: Cell; action: "focus" | "edit"; draft?: Draft };

export function editorKind({ row, column }: Cell) {
  if (isBinaryCell(column, row.snapshot.find((part) => part.column === column.id)?.storage))
    return "fields";
  switch (column.type) {
    case "checkbox":
    case "select":
      return column.type;
    case "location":
    case "attachment":
    case "multiselect":
      return "fields";
    default:
      return "input";
  }
}

export function sameCell(a: Cell | undefined, b: Cell) {
  return a?.row.id === b.row.id && a.column.id === b.column.id;
}

export function useCellEditing({
  table,
  rows,
  columns,
  revision,
  refresh,
  writable,
  viewport,
}: {
  table: BaseTable;
  rows: BaseRow[];
  columns: BaseColumn[];
  revision: number;
  refresh: () => Promise<number>;
  writable: boolean;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const t = useBaseText();
  const errorText = useWriteErrorText();
  const [active, setActive] = useState<Session>();
  // Blur and the next cell's click share a write, even before React renders the new state.
  const current = useRef<Session | undefined>(undefined);
  const next = useRef<Next | undefined>(undefined);
  const focus = useRef<Cell | undefined>(undefined);
  const picker = useRef<Cell | undefined>(undefined);

  function show(value?: Session) {
    current.current = value;
    setActive(value);
  }

  function focusControl(cell: Cell) {
    const selector = `[data-row-id="${CSS.escape(cell.row.id)}"] [data-column-id="${CSS.escape(cell.column.id)}"]`;
    const control = viewport.current?.querySelector<HTMLElement>(`${selector} [data-cell-control]`);
    (control ?? viewport.current)?.focus();
  }

  function rowIndex(cell: Cell) {
    return editedRowIndex(rows, table.columns, cell, current.current);
  }

  function afterOwnWrite(cell: Cell) {
    const saved = current.current;
    if (saved?.until === undefined || saved.row.id !== cell.row.id) return cell;
    const index = rowIndex(cell);
    const row = rows[index];
    return row && matchesOwnWrite(table.columns, saved, cell.row, row)
      ? { ...cell, row, index }
      : cell;
  }

  function finish() {
    const target = next.current;
    next.current = undefined;
    if (picker.current) picker.current = afterOwnWrite(picker.current);
    if (target && writable) {
      if (target.draft) {
        begin(afterOwnWrite(target.cell), target.draft);
        return;
      }
      const index = rowIndex(target.cell);
      const row = rows[index];
      const column = columns.find(({ id }) => id === target.cell.column.id);
      if (row?.key && column && !column.generated) {
        const cell = { row, column, index };
        if (target.action === "edit") {
          begin(cell);
          return;
        }
        focus.current = cell;
      } else {
        focus.current = target.cell;
      }
    }
    show();
  }

  async function commit() {
    const session = current.current;
    if (!session || session.saving || !writable) return;
    const { column, row, draft } = session;
    if (!draft) {
      finish();
      return;
    }
    const pending = { ...session, saving: true, error: undefined };
    show(pending);
    try {
      const binary = isBinaryCell(
        column,
        row.snapshot.find((part) => part.column === column.id)?.storage,
      );
      const value = binary ? draft.value : await encodeDraft(column, draft, t("invalidValue"));
      if (value === row.values[column.id]) {
        finish();
        return;
      }
      await updateRow(table, row, { [column.id]: value });
      const until = await refresh();
      if (current.current === pending) show({ ...pending, until, savedValue: value });
    } catch (cause) {
      if (current.current !== pending) return;
      next.current = undefined;
      if (editorKind(session) !== "fields") focus.current = session;
      show({ ...session, saving: false, error: errorText(cause) });
    }
  }

  function begin(cell: Cell, draft?: Draft) {
    const kind = editorKind(cell);
    if (!draft && (kind === "select" || kind === "checkbox")) {
      if (current.current) focus.current = cell;
      else focusControl(cell);
      show();
      return;
    }
    show(draft ? { ...cell, draft } : cell);
    if (draft) void commit();
  }

  function open(cell: Cell, draft?: Draft) {
    if (!writable || columnReadOnly(cell)) return;
    const previous = current.current;
    if (!previous) {
      begin(cell, draft);
      return;
    }
    if (sameCell(previous, cell)) {
      if (draft) {
        if (previous.saving) next.current = { action: "edit", cell, draft };
        else {
          show({ ...previous, draft, error: undefined });
          save(false);
        }
      }
      return;
    }
    next.current = draft ? { action: "edit", cell, draft } : { action: "edit", cell };
    void commit();
  }

  function change(draft: Draft) {
    const session = current.current;
    if (session && !session.saving) show({ ...session, draft, error: undefined });
  }

  function save(restore: boolean) {
    const session = current.current;
    if (!session || session.saving || (!restore && session.error)) return;
    next.current = restore ? { action: "focus", cell: session } : undefined;
    void commit();
  }

  function cancel() {
    const session = current.current;
    if (!session || session.saving) return;
    next.current = undefined;
    focus.current = session;
    show();
  }

  function advance(cell: Cell, direction: number) {
    const candidate = nextEditableCell(rows, columns, cell, direction);
    if (!candidate) return false;
    open(candidate);
    return true;
  }

  const settle = useEffectEvent(() => {
    if (!writable) {
      next.current = undefined;
      focus.current = undefined;
      if (current.current) show();
    } else if (current.current?.until !== undefined && revision >= current.current.until) {
      finish();
    }
  });
  // The next edit needs SQLite's refreshed snapshot, including generated columns and storage types.
  useLayoutEffect(() => {
    settle();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Refreshes and permission changes trigger settlement.
  }, [active?.until, revision, writable]);

  const restoreFocus = useEffectEvent(() => {
    const cell = focus.current;
    if (!cell) return;
    focus.current = undefined;
    focusControl(cell);
  });
  useLayoutEffect(() => {
    restoreFocus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- The replacement cell control must be mounted before restoring focus.
  }, [active]);

  function capturePicker(cell?: Cell) {
    picker.current = cell;
  }

  function choose(cell: Cell, value: SqlValue) {
    const original = picker.current;
    picker.current = undefined;
    open(original && sameCell(original, cell) ? original : cell, { value });
  }

  return {
    active: writable ? active : undefined,
    open,
    change,
    save,
    cancel,
    advance,
    capturePicker,
    choose,
  };
}

export type CellEditing = ReturnType<typeof useCellEditing>;
