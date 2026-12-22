/**
 * [INPUT]: An editable table select cell, its current display value, and the table's useCellEditing session.
 * [OUTPUT]: A searchable colored-pill popover menu supporting keyboard filtering, selection, clearing, and sequential Tab/queued edit handoff.
 * [POS]: Replaces the raw native <select> for writable select cells in TableCell.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../../components/controls/command";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/overlays/popover";
import type { SqlValue } from "../../../core/model/base-values";
import { useBaseText } from "../../i18n/translate";
import { optionTone } from "../../views/kanban/board";
import { OptionPills } from "./OptionPills";
import type { Cell, CellEditing } from "./useCellEditing";

export function SelectCellMenu({
  cell,
  value,
  editing,
  coarse,
  activeError,
  activeSaving,
  errorId,
}: {
  cell: Cell;
  value: SqlValue;
  editing: CellEditing;
  coarse: boolean;
  activeError?: string | undefined;
  activeSaving?: boolean | undefined;
  errorId: string;
}) {
  const t = useBaseText();
  const { column } = cell;
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const restoreFocusRef = useRef(false);
  const currentText = value == null ? "" : String(value);

  const hasUnlistedCurrent =
    Boolean(currentText) && !column.options.some((option) => option.value === currentText);
  const items = hasUnlistedCurrent
    ? [{ value: currentText, label: currentText }, ...column.options]
    : [...column.options];

  function openMenu() {
    editing.capturePicker(cell);
    openRef.current = true;
    restoreFocusRef.current = true;
    setOpen(true);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      openMenu();
      return;
    }
    openRef.current = false;
    setOpen(false);
    editing.capturePicker();
  }

  function chooseValue(nextValue: string | null) {
    openRef.current = false;
    restoreFocusRef.current = true;
    setOpen(false);
    editing.choose(cell, nextValue);
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape" && activeError) {
      event.preventDefault();
      editing.cancel();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu();
    } else if (event.key === "Tab" && !coarse && editing.advance(cell, event.shiftKey ? -1 : 1)) {
      event.preventDefault();
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-cell-control=""
          className="table-cell-select-trigger"
          aria-label={column.name}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={activeError ? true : undefined}
          aria-describedby={activeError ? errorId : undefined}
          aria-busy={activeSaving || undefined}
          onPointerDown={() => editing.capturePicker(cell)}
          onFocus={() => editing.capturePicker(cell)}
          onBlur={() => {
            if (!openRef.current) editing.capturePicker();
          }}
          onKeyDown={handleTriggerKeyDown}
        >
          <OptionPills
            column={column}
            value={value}
            emptyFallback={
              <span aria-hidden className="empty-cell">
                ·
              </span>
            }
          />
          <ChevronDown size={13} aria-hidden className="table-cell-select-chevron" />
        </button>
      </PopoverTrigger>
      {open ? (
        <PopoverContent
          align="start"
          sideOffset={2}
          className="table-select-popover"
          aria-label={column.name}
          onPointerDownOutside={() => {
            restoreFocusRef.current = false;
          }}
          onEscapeKeyDown={() => {
            restoreFocusRef.current = true;
          }}
          onCloseAutoFocus={(event) => {
            if (!restoreFocusRef.current) event.preventDefault();
            restoreFocusRef.current = false;
          }}
        >
          <Command>
            <CommandInput placeholder={t("searchOptions")} />
            <CommandList>
              <CommandEmpty>{t("noMatchingOptions")}</CommandEmpty>
              <CommandGroup>
                {items.map((option) => {
                  const tone = optionTone(column, option.value);
                  const isSelected = currentText === option.value;
                  return (
                    <CommandItem
                      key={option.value}
                      value={`${option.label} ${option.value}`}
                      data-checked={isSelected ? "true" : undefined}
                      onSelect={() => chooseValue(option.value)}
                    >
                      <span className="tone-chip" data-tone={tone}>
                        <span className="tone-dot" aria-hidden />
                        <span className="tone-chip-label">{option.label}</span>
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
          {currentText ? (
            <div className="table-select-footer">
              <button
                type="button"
                className="table-select-clear"
                onClick={() => chooseValue(null)}
              >
                <X size={13} aria-hidden />
                <span>{t("clearSelection")}</span>
              </button>
            </div>
          ) : null}
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
