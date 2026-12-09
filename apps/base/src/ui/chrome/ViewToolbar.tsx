/**
 * [INPUT]: The table's views, the active view and its save state, write permissions, column actions, and optional compact table controls.
 * [OUTPUT]: View tabs, view actions, list sorting, Kanban grouping, filters, fields, row creation, and the merged single-row desktop toolbar.
 * [POS]: The toolbar above each Base view; on desktop surfaces it merges table switching and view controls into one row.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, type ReactNode } from "react";
import {
  ChartPie,
  Ellipsis,
  Images,
  Kanban,
  List,
  ListTree,
  Map as MapIcon,
  Search,
  Pencil,
  Plus,
  Table2,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "../../components/controls/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/overlays/tooltip";
import { viewKinds, type Filter, type View, type ViewKind } from "../../core/model/views";
import type { BaseTable } from "../../data/catalog";
import { useBaseText } from "../i18n/translate";
import { FieldsMenu, type ColumnActions } from "./ColumnMenu";
import { Filters } from "./Filters";
import { BoardFieldsMenu } from "../views/kanban/FieldsMenu";

const viewIcons: Record<ViewKind, LucideIcon> = {
  table: Table2,
  list: List,
  kanban: Kanban,
  map: MapIcon,
  chart: ChartPie,
  gallery: Images,
};

export function ViewToolbar({
  table,
  views,
  view,
  savingView,
  canWrite,
  writable,
  columnActions,
  selectView,
  createView,
  editView,
  deleteView,
  addRow,
  onFilter,
  findRecords,
  changeSort,
  changeGroup,
  compact = false,
  mobile = false,
  leading,
  heading,
}: {
  table: BaseTable;
  views: View[];
  view: View;
  savingView: boolean;
  canWrite: boolean;
  writable: boolean;
  columnActions: ColumnActions;
  selectView: (id: string) => void;
  createView: (kind: ViewKind) => void;
  editView: () => void;
  deleteView: () => void;
  addRow: () => void;
  onFilter: (filter: Filter[]) => void;
  findRecords: () => void;
  changeSort: (column: string) => void;
  changeGroup: (column: string) => void;
  compact?: boolean | undefined;
  mobile?: boolean | undefined;
  leading?: ReactNode | undefined;
  heading?: string | undefined;
}) {
  const t = useBaseText();
  const activeTabRef = useRef<HTMLDivElement>(null);
  const list = view.kind === "list" ? view.config : undefined;
  const reason = !canWrite ? t("readOnly") : !writable ? t("noPrimaryKey") : undefined;
  const Container = leading ? "header" : "div";

  useEffect(() => {
    if (!mobile) return;
    const active = activeTabRef.current;
    if (active?.dataset.viewId === view.id) {
      active.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }, [mobile, view.id]);

  const tabs = (
    <nav className="view-tabs" aria-label={t("views")}>
      {views.map((entry) => {
        const Icon = viewIcons[entry.kind];
        const active = view.id === entry.id;
        const showIcon = !compact || entry.kind !== "table";
        return (
          <div
            key={entry.id}
            ref={active ? activeTabRef : undefined}
            className="view-tab"
            data-view-id={entry.id}
            data-active={active || undefined}
          >
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              disabled={savingView}
              onClick={() => selectView(entry.id)}
            >
              {showIcon ? <Icon size={compact ? 12 : 13} aria-hidden /> : null}
              <span>{entry.name || t(entry.kind)}</span>
            </button>
            {active && canWrite ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("viewActions")}
                    disabled={savingView}
                  >
                    <Ellipsis size={13} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-auto min-w-40">
                  <DropdownMenuItem onSelect={editView}>
                    <Pencil size={14} />
                    {t("editView")}
                  </DropdownMenuItem>
                  {view.id ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={deleteView}>
                        <Trash2 size={14} />
                        {t("deleteView")}
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        );
      })}
      {canWrite ? (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("newView")}
                  disabled={savingView}
                >
                  <Plus size={compact ? 14 : 15} aria-hidden />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{t("newView")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" className="w-auto min-w-40">
            <DropdownMenuLabel>{t("newView")}</DropdownMenuLabel>
            {viewKinds.map((kind) => {
              const Icon = viewIcons[kind];
              return (
                <DropdownMenuItem key={kind} onSelect={() => createView(kind)}>
                  <Icon size={14} />
                  {t(kind)}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </nav>
  );
  return (
    <>
      <Container
        className={
          leading
            ? "view-toolbar panel-toolbar"
            : mobile
              ? "view-toolbar mobile-view-tabs-bar"
              : "view-toolbar"
        }
      >
        {heading ? <h1 className="sr-only">{heading}</h1> : null}
        {leading ? (
          <div className="panel-toolbar-main">
            {leading}
            <span className="panel-toolbar-sep" aria-hidden />
            {tabs}
          </div>
        ) : (
          tabs
        )}
        {mobile ? null : (
          <div className="view-actions">
            {list ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" size="sm" variant="ghost" disabled={savingView}>
                    {t("sort")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {table.columns.map(({ id, name }) => (
                    <DropdownMenuItem key={id} onSelect={() => changeSort(id)}>
                      {name}{" "}
                      {list.sort?.[0]?.column === id
                        ? list.sort[0].dir === "asc"
                          ? "↑"
                          : "↓"
                        : ""}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {view.kind === "kanban" || view.kind === "table" ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={savingView}
                    aria-label={
                      view.config.groupBy
                        ? t("groupedBy", { column: view.config.groupBy })
                        : t("groupColumn")
                    }
                    title={t("groupColumn")}
                  >
                    <ListTree size={15} aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-40">
                  <DropdownMenuLabel>{t("groupColumn")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={view.config.groupBy ?? ""}
                    onValueChange={changeGroup}
                  >
                    {view.kind === "table" ? (
                      <DropdownMenuRadioItem value="">{t("noGrouping")}</DropdownMenuRadioItem>
                    ) : null}
                    {table.columns
                      .filter((col) => !col.hidden || col.id === view.config.groupBy)
                      .map((col) => (
                        <DropdownMenuRadioItem key={col.id} value={col.id}>
                          {col.name}
                        </DropdownMenuRadioItem>
                      ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("findRecords")}
                  onClick={findRecords}
                >
                  <Search size={15} aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("findRecords")}</TooltipContent>
            </Tooltip>
            <Filters
              columns={table.columns}
              filters={view.config.filter ?? []}
              disabled={savingView}
              onApply={onFilter}
            />
            {view.kind === "kanban" ? (
              <BoardFieldsMenu
                columns={table.columns}
                actions={columnActions}
                saving={savingView}
                title={view.config.cardTitle}
              />
            ) : (
              <FieldsMenu columns={table.columns} actions={columnActions} />
            )}
            <Button
              type="button"
              size={compact ? "sm" : "default"}
              disabled={!writable}
              onClick={addRow}
            >
              <Plus size={compact ? 12 : 14} />
              <span className="add-row-label">{t("addRow")}</span>
            </Button>
          </div>
        )}
      </Container>
      {reason ? (
        <p role="status" className="read-only">
          {reason}
        </p>
      ) : null}
    </>
  );
}
