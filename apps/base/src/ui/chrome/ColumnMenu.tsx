/**
 * [INPUT]: A Base column, per-view sorting and field visibility, and the field and structure actions.
 * [OUTPUT]: columnIcon, ColumnMenuItems for one column, and FieldsMenu, which lists every column and Add column.
 * [POS]: The one set of column actions. TableView opens it from a column header; ViewToolbar opens FieldsMenu in every view.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CircleChevronDown,
  Columns3,
  Eye,
  EyeOff,
  FileCode2,
  Hash,
  Link,
  ListChecks,
  MapPin,
  Paperclip,
  Pencil,
  Plus,
  SquareCheck,
  Trash2,
  Type,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "../../components/controls/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/overlays/tooltip";
import type { BaseColumn, ColumnKind } from "../../core/model/base-values";
import type { StructureAction } from "../../data/schema/structure";
import { useBaseText } from "../i18n/translate";

const icons: Record<ColumnKind, LucideIcon> = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  date: Calendar,
  select: CircleChevronDown,
  multiselect: ListChecks,
  url: Link,
  file: FileCode2,
  attachment: Paperclip,
  location: MapPin,
};
export const columnIcon = (type: ColumnKind) => icons[type];

export type ColumnActions = {
  writable: boolean;
  canWrite: boolean;
  editField: (column: BaseColumn) => void;
  changeStructure: (action: StructureAction, column?: string) => void;
  addColumn: () => void;
  /** Present for views that sort, so the menu can set or clear a column's order. */
  sort?: {
    direction: (column: string) => "asc" | "desc" | undefined;
    set: (column: string, dir?: "asc" | "desc") => void;
  };
  hidden?: {
    has: (column: string) => boolean;
    toggle: (column: string) => void;
    canToggle?: (column: BaseColumn) => boolean;
  };
};

export function ColumnMenuItems({
  column,
  actions,
}: {
  column: BaseColumn;
  actions: ColumnActions;
}) {
  const t = useBaseText();
  const { sort, hidden, writable, canWrite } = actions;
  const direction = sort?.direction(column.id);
  const isHidden = hidden?.has(column.id) ?? false;
  return (
    <>
      {sort ? (
        <>
          <DropdownMenuItem onSelect={() => sort.set(column.id, "asc")}>
            <ArrowUp size={14} />
            {t("sortAscending")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => sort.set(column.id, "desc")}>
            <ArrowDown size={14} />
            {t("sortDescending")}
          </DropdownMenuItem>
          {direction ? (
            <DropdownMenuItem onSelect={() => sort.set(column.id)}>
              <X size={14} />
              {t("removeSort")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuItem disabled={!writable} onSelect={() => actions.editField(column)}>
        <Pencil size={14} />
        {t("editField")}
      </DropdownMenuItem>
      {canWrite ? (
        <DropdownMenuItem
          disabled={!writable}
          onSelect={() => actions.changeStructure("renameColumn", column.id)}
        >
          <Type size={14} />
          {t("renameColumn")}
        </DropdownMenuItem>
      ) : null}
      {hidden && (hidden.canToggle?.(column) ?? true) ? (
        <DropdownMenuItem onSelect={() => hidden.toggle(column.id)}>
          {isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
          {t(isHidden ? "showInView" : "hideInView")}
        </DropdownMenuItem>
      ) : null}
      {canWrite && !column.primaryKey ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={!writable}
            onSelect={() => actions.changeStructure("deleteColumn", column.id)}
          >
            <Trash2 size={14} />
            {t("deleteColumn")}
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  );
}

export function FieldsMenu({
  columns,
  actions,
}: {
  columns: BaseColumn[];
  actions: ColumnActions;
}) {
  const t = useBaseText();
  const hiddenCount = actions.hidden
    ? columns.filter(({ id }) => actions.hidden!.has(id)).length
    : 0;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("fieldsMenu")}
              className="relative"
            >
              <Columns3 size={15} aria-hidden />
              {hiddenCount ? <span className="control-dot" aria-hidden /> : null}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("fieldsMenu")}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-auto min-w-52">
        <DropdownMenuLabel>{t("fieldsMenu")}</DropdownMenuLabel>
        {columns.map((column) => {
          const Icon = columnIcon(column.type);
          return (
            <DropdownMenuSub key={column.id}>
              <DropdownMenuSubTrigger>
                <Icon size={14} />
                <span className="truncate">{column.name}</span>
                {actions.hidden?.has(column.id) ? (
                  <EyeOff
                    size={13}
                    className="ml-auto text-muted-foreground"
                    aria-label={t("hiddenInView")}
                  />
                ) : null}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <ColumnMenuItems column={column} actions={actions} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        })}
        {actions.canWrite ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!actions.writable} onSelect={actions.addColumn}>
              <Plus size={14} />
              {t("addColumn")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
