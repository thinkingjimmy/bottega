/**
 * [INPUT]: A typed cell, pointer mode, and the table's current edit session.
 * [OUTPUT]: Editable scalar cells, one-step choices, and anchored forms for compound values.
 * [POS]: Renders the table editor that fits each SQLite value.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "../../../components/controls/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/overlays/popover";
import { baseCellText, isBinaryCell, isCheckboxChecked } from "../../../core/model/base-values";
import { useBaseText } from "../../i18n/translate";
import { CellField, DatePicker, SelectOptions } from "../CellFields";
import { editorKind, sameCell, type Cell, type CellEditing } from "./useCellEditing";
import "./table-cell.css";

function focusInput(input: HTMLInputElement | null) {
  if (input) {
    input.focus();
    input.select();
  }
}

export function TableCell({
  cell,
  editing,
  coarse,
  openSheet,
  errorId,
}: {
  cell: Cell;
  editing: CellEditing;
  coarse: boolean;
  openSheet: () => void;
  errorId: string;
}) {
  const t = useBaseText();
  const active = sameCell(editing.active, cell) ? editing.active : undefined;
  const { row, column } = active ?? cell;
  const kind = editorKind(active ?? cell);
  const original = row.values[column.id] ?? null;
  const value = active
    ? (active.draft ?? { value: active.row.values[column.id] ?? null }).value
    : original;
  const text = String(value ?? "");
  const display = baseCellText(column, original);
  const label = display ? `${column.name}: ${display}` : t("editCell", { column: column.name });
  const control = {
    "data-cell-control": "",
    "aria-label": column.name,
    "aria-invalid": active?.error ? true : undefined,
    "aria-describedby": active?.error ? errorId : undefined,
    "aria-busy": active?.saving || undefined,
  };
  const calendar = useRef<HTMLDivElement>(null);
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (column.type === "date" && event.altKey && event.key === "ArrowDown") {
      event.preventDefault();
      event.currentTarget.parentElement?.querySelector("button")?.click();
    } else if (event.key === "Escape" && active) {
      event.preventDefault();
      editing.cancel();
    } else if (event.key === "Enter" && kind === "input") {
      event.preventDefault();
      editing.save(true);
    } else if (event.key === "Tab" && !coarse && editing.advance(cell, event.shiftKey ? -1 : 1)) {
      event.preventDefault();
    }
  }

  if (kind === "select" || kind === "checkbox") {
    const shared = {
      ...control,
      onPointerDown: () => editing.capturePicker(cell),
      onFocus: () => editing.capturePicker(cell),
      onBlur: () => editing.capturePicker(),
      onKeyDown: navigate,
    };
    if (kind === "checkbox")
      return (
        <label className="table-cell-check">
          <input
            {...shared}
            type="checkbox"
            checked={isCheckboxChecked(value)}
            onChange={(event) => {
              editing.choose(cell, event.target.checked);
            }}
          />
        </label>
      );
    return (
      <div className="table-cell-choice">
        <select
          {...shared}
          value={text}
          onChange={(event) => {
            editing.choose(cell, event.target.value || null);
          }}
        >
          <SelectOptions column={column} value={text} />
        </select>
        <ChevronDown size={13} aria-hidden />
      </div>
    );
  }

  const content = display || (
    <span aria-hidden className="empty-cell">
      ·
    </span>
  );
  const trigger = (
    <button
      type="button"
      data-cell-control=""
      className="cell-button"
      aria-label={label}
      onClick={coarse ? openSheet : () => editing.open(cell)}
    >
      {content}
    </button>
  );
  if (coarse) return trigger;
  if (kind === "input") {
    if (!active) return trigger;
    const input = (
      <input
        {...control}
        className="table-cell-input"
        ref={focusInput}
        inputMode={column.type === "number" ? "decimal" : column.type === "url" ? "url" : "text"}
        value={text}
        readOnly={active.saving}
        onChange={(event) => editing.change({ value: event.target.value })}
        onKeyDown={navigate}
        aria-keyshortcuts={column.type === "date" ? "Alt+ArrowDown" : undefined}
        onBlur={column.type === "date" ? undefined : () => editing.save(false)}
      />
    );
    if (column.type !== "date") return input;
    return (
      <div
        className="table-cell-date"
        onBlur={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget) &&
            !calendar.current?.contains(event.relatedTarget)
          )
            editing.save(false);
        }}
      >
        {input}
        <DatePicker
          inline
          contentRef={calendar}
          value={value}
          onSelect={(date) => {
            editing.change({ value: date });
            editing.save(true);
          }}
        />
      </div>
    );
  }

  const binary = isBinaryCell(
    column,
    row.snapshot.find((part) => part.column === column.id)?.storage,
  );
  return (
    <Popover
      open={!!active}
      onOpenChange={(open) => {
        if (open) editing.open(cell);
        else if (active) editing.cancel();
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" data-cell-control="" className="cell-button" aria-label={label}>
          {content}
        </button>
      </PopoverTrigger>
      {active ? (
        <PopoverContent
          align="start"
          sideOffset={2}
          aria-label={t("editCell", { column: column.name })}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (active.draft || active.saving) event.preventDefault();
          }}
        >
          <form
            className="table-cell-form"
            onSubmit={(event) => {
              event.preventDefault();
              editing.save(true);
            }}
          >
            <fieldset disabled={active.saving}>
              <CellField
                column={column}
                binary={binary}
                value={active.draft ?? { value }}
                onChange={editing.change}
              />
            </fieldset>
            {active.error ? (
              <p role="alert" id={errorId} className="error">
                {active.error}
              </p>
            ) : null}
            <div className="table-cell-actions">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={active.saving}
                onClick={editing.cancel}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={active.saving}>
                {t("save")}
              </Button>
            </div>
          </form>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
