/**
 * [INPUT]: A typed cell, pointer mode, active row-height tier, and the table's current edit session.
 * [OUTPUT]: Editable scalar cells, multiline textarea and compact expanding-overlay editors, searchable colored select menus, and anchored forms.
 * [POS]: Renders the table editor that fits each SQLite value while protecting embedded line breaks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Pencil } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Button } from "../../../components/controls/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/overlays/popover";
import {
  baseCellText,
  isBinaryCell,
  isCheckboxChecked,
  projectFilePathValue,
} from "../../../core/model/base-values";
import type { TableRowHeight } from "../../../core/model/views";
import { ProjectFileChip } from "../../fields/ProjectFileChip";
import { useBaseText } from "../../i18n/translate";
import { CellField, DatePicker } from "../CellFields";
import { SelectCellMenu } from "./SelectCellMenu";
import { TableCellContent } from "./TableCellDisplay";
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
  rowHeight = "compact",
  openSheet,
  errorId,
}: {
  cell: Cell;
  editing: CellEditing;
  coarse: boolean;
  rowHeight?: TableRowHeight | undefined;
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const expandingToTextarea = useRef(false);
  const caretAfterExpand = useRef<number | null>(null);
  // Keep an expanded compact editor mounted until save/cancel so deleting the last newline never collapses and selects all text.
  const [expanded, setExpanded] = useState(false);
  if (!active && expanded) setExpanded(false);
  const multiline =
    kind === "input" &&
    column.type === "text" &&
    (rowHeight !== "compact" ||
      expanded ||
      /[\r\n]/.test(String(original ?? "")) ||
      /[\r\n]/.test(text));
  const expandedOverlay = rowHeight === "compact" && multiline;
  const textareaActive = Boolean(!coarse && active && multiline);

  useEffect(() => {
    if (!textareaActive) return;
    expandingToTextarea.current = false;
    const node = textareaRef.current;
    if (!node) return;
    node.focus();
    const caret = caretAfterExpand.current ?? node.value.length;
    caretAfterExpand.current = null;
    node.setSelectionRange(caret, caret);
  }, [textareaActive]);

  function expandInputWithText(input: HTMLInputElement, inserted: string) {
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? text.length;
    const nextText = text.slice(0, start) + inserted + text.slice(end);
    expandingToTextarea.current = true;
    caretAfterExpand.current = start + inserted.length;
    setExpanded(true);
    editing.change({ value: nextText });
  }

  function handleInputPaste(event: ClipboardEvent<HTMLInputElement>) {
    if (column.type !== "text") return;
    const pasted = event.clipboardData.getData("text/plain");
    if (!/[\r\n]/.test(pasted)) return;
    event.preventDefault();
    expandInputWithText(event.currentTarget, pasted.replace(/\r\n?/g, "\n"));
  }

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (column.type === "date" && event.altKey && event.key === "ArrowDown") {
      event.preventDefault();
      event.currentTarget.parentElement?.querySelector("button")?.click();
    } else if (event.key === "Escape" && active) {
      event.preventDefault();
      editing.cancel();
    } else if (event.key === "Enter" && kind === "input") {
      if (multiline) {
        if (event.metaKey || event.ctrlKey) {
          event.preventDefault();
          editing.save(true);
        }
      } else if (
        column.type === "text" &&
        event.shiftKey &&
        event.currentTarget instanceof HTMLInputElement
      ) {
        event.preventDefault();
        expandInputWithText(event.currentTarget, "\n");
      } else {
        event.preventDefault();
        editing.save(true);
      }
    } else if (event.key === "Tab" && !coarse && editing.advance(cell, event.shiftKey ? -1 : 1)) {
      event.preventDefault();
    }
  }

  if (kind === "select") {
    return (
      <SelectCellMenu
        cell={cell}
        value={value}
        editing={editing}
        coarse={coarse}
        activeError={active?.error}
        activeSaving={active?.saving}
        errorId={errorId}
      />
    );
  }

  if (kind === "checkbox") {
    const shared = {
      ...control,
      onPointerDown: () => editing.capturePicker(cell),
      onFocus: () => editing.capturePicker(cell),
      onBlur: () => editing.capturePicker(),
      onKeyDown: navigate,
    };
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
  }

  const binary = isBinaryCell(
    column,
    row.snapshot.find((part) => part.column === column.id)?.storage,
  );
  const projectFilePath = column.type === "file" && !binary ? projectFilePathValue(original) : "";
  const populatedProjectFile = column.type === "file" && !binary && Boolean(projectFilePath);

  if (populatedProjectFile && coarse) {
    return (
      <div className="project-file-cell" onClick={() => openSheet()}>
        <ProjectFileChip value={original} />
        <button
          type="button"
          data-cell-control=""
          className="project-file-cell-edit"
          aria-label={t("editCell", { column: column.name })}
          onClick={(event) => {
            event.stopPropagation();
            openSheet();
          }}
        >
          <Pencil size={12} aria-hidden />
        </button>
      </div>
    );
  }

  const content = <TableCellContent row={row} column={column} showEmptyDot />;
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
    if (multiline) {
      return (
        <div
          className="table-cell-textarea-wrap"
          data-expanded={expandedOverlay ? "true" : undefined}
        >
          <textarea
            {...control}
            ref={textareaRef}
            className="table-cell-input table-cell-textarea"
            value={text}
            readOnly={active.saving}
            onChange={(event) => editing.change({ value: event.target.value })}
            onKeyDown={navigate}
            onBlur={() => editing.save(false)}
          />
        </div>
      );
    }
    const input = (
      <input
        {...control}
        className="table-cell-input"
        ref={focusInput}
        inputMode={column.type === "number" ? "decimal" : column.type === "url" ? "url" : "text"}
        value={text}
        readOnly={active.saving}
        onChange={(event) => editing.change({ value: event.target.value })}
        onPaste={handleInputPaste}
        onKeyDown={navigate}
        aria-keyshortcuts={column.type === "date" ? "Alt+ArrowDown" : undefined}
        onBlur={
          column.type === "date"
            ? undefined
            : () => {
                if (!expandingToTextarea.current) editing.save(false);
              }
        }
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

  return (
    <Popover
      open={!!active}
      onOpenChange={(open) => {
        if (open) editing.open(cell);
        else if (active) editing.cancel();
      }}
    >
      {populatedProjectFile ? (
        <div
          className="project-file-cell"
          onClick={(event) => {
            if (event.target === event.currentTarget) editing.open(cell);
          }}
        >
          <ProjectFileChip value={original} />
          <PopoverTrigger asChild>
            <button
              type="button"
              data-cell-control=""
              className="project-file-cell-edit"
              aria-label={t("editCell", { column: column.name })}
              onKeyDown={navigate}
            >
              <Pencil size={12} aria-hidden />
            </button>
          </PopoverTrigger>
        </div>
      ) : (
        <PopoverTrigger asChild>
          <button type="button" data-cell-control="" className="cell-button" aria-label={label}>
            {content}
          </button>
        </PopoverTrigger>
      )}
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
            className={
              column.type === "file" ? "table-cell-form table-cell-form-file" : "table-cell-form"
            }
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
