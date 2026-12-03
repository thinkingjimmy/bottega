/**
 * [INPUT]: Board columns, their preview visibility, and the shared column actions.
 * [OUTPUT]: A card-field picker with direct visibility controls and a menu for each column.
 * [POS]: Opens from the board toolbar on desktop and touch.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState } from "react";
import { Columns3, Ellipsis, Plus } from "lucide-react";
import { Button } from "../../../components/controls/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../../components/overlays/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/overlays/popover";
import type { BaseColumn } from "../../../core/model/base-values";
import { ColumnMenuItems, columnIcon, type ColumnActions } from "../../chrome/ColumnMenu";
import { useBaseText } from "../../i18n/translate";

export function BoardFieldsMenu({
  columns,
  actions,
  saving,
  title,
}: {
  columns: BaseColumn[];
  actions: ColumnActions;
  saving: boolean;
  title: string;
}) {
  const t = useBaseText();
  const [open, setOpen] = useState(false);
  const { hidden, ...fieldActions } = actions;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("fieldsMenu")}
          title={t("fieldsMenu")}
        >
          <Columns3 size={15} aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64" aria-label={t("fields")}>
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">{t("fields")}</h3>
        {columns.map((column) => {
          const Icon = columnIcon(column.type);
          return (
            <div key={column.id} className="board-field-row">
              <label>
                <input
                  type="checkbox"
                  checked={
                    column.id === title ||
                    Boolean(hidden?.canToggle?.(column) && !hidden.has(column.id))
                  }
                  disabled={saving || !hidden?.canToggle?.(column)}
                  onChange={() => hidden?.toggle(column.id)}
                />
                <Icon size={14} aria-hidden />
                <span className="truncate">{column.name}</span>
              </label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={saving}
                    aria-label={t("optionsFor", { name: column.name })}
                  >
                    <Ellipsis size={14} aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-40">
                  <ColumnMenuItems column={column} actions={fieldActions} />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}
        {actions.canWrite ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!actions.writable}
            onClick={() => {
              setOpen(false);
              actions.addColumn();
            }}
          >
            <Plus size={14} />
            {t("addColumn")}
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
