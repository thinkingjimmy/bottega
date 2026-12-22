/**
 * [INPUT]: The active Base view, its real toolbar actions, bulk selection state, and column metadata.
 * [OUTPUT]: A floating mobile bottom action dock and touch-sized bottom sheets for sort, group, filter, and fields.
 * [POS]: Replaces the crowded top toolbar actions on narrow touch screens across all six Base views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns3,
  Ellipsis,
  Eye,
  EyeOff,
  Funnel,
  ListTree,
  Plus,
  Search,
  SquareCheck,
} from "lucide-react";
import { Button } from "../../components/controls/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/overlays/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import type { BaseDock, BaseDockAction, BaseDockItem } from "@t3tools/contracts/baseRoutes";
import { columnDisplayName } from "../../core/model/column-labels";
import {
  tableRowHeights,
  type Filter,
  type TableRowHeight,
  type View,
} from "../../core/model/views";
import type { BaseTable } from "../../data/catalog";
import { sdk } from "../../data/sdk";
import { useBaseText } from "../i18n/translate";
import { mobileTableRowHeights } from "../views/table/mobileTableLayout.logic";
import { ColumnMenuItems, columnIcon, type ColumnActions } from "./ColumnMenu";
import { FilterForm } from "./Filters";

type SheetKind = "group" | "sort" | "filter" | "fields" | null;

const rowHeightLabels = {
  compact: "rowHeightCompact",
  medium: "rowHeightMedium",
  tall: "rowHeightTall",
  extraTall: "rowHeightExtraTall",
} as const satisfies Record<TableRowHeight, string>;

export function MobileActionDock({
  table,
  view,
  savingView,
  writable,
  nativeDock = false,
  showFind = false,
  hasOpenOverlay = false,
  columnActions,
  findRecords,
  addRow,
  onFilter,
  changeSort,
  changeGroup,
  changeRowHeight,
  selection,
}: {
  table: BaseTable;
  view: View;
  savingView: boolean;
  writable: boolean;
  nativeDock?: boolean;
  showFind?: boolean;
  hasOpenOverlay?: boolean;
  columnActions: ColumnActions;
  findRecords: () => void;
  addRow: () => void;
  onFilter: (filter: Filter[]) => void;
  changeSort: (column: string) => void;
  changeGroup: (column: string) => void;
  changeRowHeight?: ((rowHeight: TableRowHeight) => void) | undefined;
  selection?:
    | {
        active: boolean;
        count: number;
        enter: () => void;
        clear: () => void;
        remove: () => void;
      }
    | undefined;
}) {
  const t = useBaseText();
  const [sheet, setSheet] = useState<SheetKind>(null);
  const pendingDockActionRef = useRef(false);
  const filters = view.config.filter ?? [];
  const hasGroup = view.kind === "table" || view.kind === "kanban";
  const isGrouped =
    (view.kind === "table" && Boolean(view.config.groupBy)) ||
    (view.kind === "kanban" && Boolean(view.config.groupBy));
  const viewSort =
    view.kind === "list" || view.kind === "gallery" ? (view.config.sort ?? []) : undefined;
  const currentRowHeight: TableRowHeight =
    view.kind === "table" ? (view.config.rowHeight ?? "compact") : "compact";
  const hiddenCount =
    view.kind === "table" && columnActions.hidden
      ? table.columns.filter(({ id }) => columnActions.hidden!.has(id)).length
      : 0;
  const fieldsActive = hiddenCount > 0 || (view.kind === "table" && currentRowHeight !== "compact");
  const boardTitle = view.kind === "kanban" ? view.config.cardTitle : undefined;
  const showSelectionDock = Boolean(view.kind === "table" && selection?.active);
  const canSelectRows = Boolean(view.kind === "table" && writable && selection);

  const nativeDockPayload: BaseDock =
    hasOpenOverlay || sheet !== null
      ? { mode: "hidden" }
      : showSelectionDock && selection
        ? { mode: "selection", count: selection.count }
        : {
            mode: "actions",
            items: [
              ...(hasGroup
                ? [
                    {
                      id: "group",
                      ...(isGrouped ? { active: true } : {}),
                      ...(savingView ? { disabled: true } : {}),
                    } satisfies BaseDockItem,
                  ]
                : []),
              ...(viewSort
                ? [
                    {
                      id: "sort",
                      ...(viewSort.length ? { active: true } : {}),
                      ...(savingView ? { disabled: true } : {}),
                    } satisfies BaseDockItem,
                  ]
                : []),
              ...(showFind ? [{ id: "find" } satisfies BaseDockItem] : []),
              {
                id: "filter",
                ...(filters.length ? { active: true, count: filters.length } : {}),
                ...(savingView || !table.columns.length ? { disabled: true } : {}),
              } satisfies BaseDockItem,
              {
                id: "fields",
                ...(fieldsActive ? { active: true } : {}),
              } satisfies BaseDockItem,
              ...(canSelectRows ? [{ id: "select" } satisfies BaseDockItem] : []),
            ],
            canAdd: writable,
          };
  const serializedNativeDock = nativeDock ? JSON.stringify(nativeDockPayload) : "";

  useEffect(() => {
    if (!nativeDock || !serializedNativeDock) return;
    void sdk.ui.setDock?.(JSON.parse(serializedNativeDock) as BaseDock).catch(() => undefined);
  }, [nativeDock, serializedNativeDock]);

  useEffect(() => {
    if (!nativeDock) return;
    return () => {
      void sdk.ui.setDock?.({ mode: "hidden" }).catch(() => undefined);
    };
  }, [nativeDock]);

  useEffect(() => {
    pendingDockActionRef.current = false;
  });

  const handleDockAction = useEffectEvent((action: BaseDockAction) => {
    if (pendingDockActionRef.current || nativeDockPayload.mode === "hidden") return;
    if (nativeDockPayload.mode === "selection") {
      if (action === "selection-clear" && selection) {
        pendingDockActionRef.current = true;
        selection.clear();
      } else if (action === "selection-delete" && selection && selection.count > 0) {
        pendingDockActionRef.current = true;
        selection.remove();
      }
      return;
    }
    switch (action) {
      case "group":
        if (hasGroup && !savingView) {
          pendingDockActionRef.current = true;
          setSheet("group");
        }
        break;
      case "sort":
        if (viewSort && !savingView) {
          pendingDockActionRef.current = true;
          setSheet("sort");
        }
        break;
      case "find":
        pendingDockActionRef.current = true;
        findRecords();
        break;
      case "filter":
        if (!savingView && table.columns.length > 0) {
          pendingDockActionRef.current = true;
          setSheet("filter");
        }
        break;
      case "fields":
        pendingDockActionRef.current = true;
        setSheet("fields");
        break;
      case "select":
        if (canSelectRows && selection) {
          pendingDockActionRef.current = true;
          selection.enter();
        }
        break;
      case "add":
        if (writable) {
          pendingDockActionRef.current = true;
          addRow();
        }
        break;
    }
  });

  useEffect(() => {
    if (!nativeDock) return;
    return sdk.on("dockaction", handleDockAction);
  }, [nativeDock]);

  return (
    <>
      {nativeDock ? null : (
        <>
          <div className="mobile-dock-fade" aria-hidden />
          <div className="mobile-dock-wrap">
            {showSelectionDock && selection ? (
              <div className="mobile-dock-selection" role="toolbar" aria-label={t("selectRows")}>
                <span className="mobile-dock-selection-count">
                  {selection.count > 0
                    ? t("selectedRowsCount", { count: selection.count })
                    : t("selectRowsHint")}
                </span>
                <div className="mobile-dock-selection-actions">
                  <button
                    type="button"
                    className="mobile-dock-selection-btn"
                    onClick={selection.clear}
                  >
                    {t("clear")}
                  </button>
                  <button
                    type="button"
                    className="mobile-dock-selection-btn"
                    data-destructive=""
                    disabled={selection.count === 0}
                    onClick={selection.remove}
                  >
                    {t("deleteAction")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mobile-dock-bar" role="toolbar" aria-label={t("viewActions")}>
                <div className="mobile-dock-pill">
                  {hasGroup ? (
                    <button
                      type="button"
                      className="mobile-dock-btn"
                      data-active={sheet === "group" || undefined}
                      disabled={savingView}
                      aria-label={
                        view.config.groupBy
                          ? t("groupedBy", {
                              column: columnDisplayName(table, view.config.groupBy),
                            })
                          : t("groupColumn")
                      }
                      onClick={() => setSheet("group")}
                    >
                      <ListTree size={16} aria-hidden />
                      {isGrouped ? <span className="control-dot" aria-hidden /> : null}
                    </button>
                  ) : null}

                  {viewSort ? (
                    <button
                      type="button"
                      className="mobile-dock-btn"
                      data-active={sheet === "sort" || undefined}
                      disabled={savingView}
                      aria-label={t("sort")}
                      onClick={() => setSheet("sort")}
                    >
                      <ArrowUpDown size={16} aria-hidden />
                      {viewSort.length ? <span className="control-dot" aria-hidden /> : null}
                    </button>
                  ) : null}

                  {showFind ? (
                    <button
                      type="button"
                      className="mobile-dock-btn"
                      aria-label={t("findRecords")}
                      onClick={findRecords}
                    >
                      <Search size={16} aria-hidden />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className="mobile-dock-btn"
                    data-active={sheet === "filter" || undefined}
                    disabled={savingView || !table.columns.length}
                    aria-label={
                      filters.length
                        ? t("filtersApplied", { count: filters.length })
                        : t("filterRows")
                    }
                    onClick={() => setSheet("filter")}
                  >
                    <Funnel size={16} aria-hidden />
                    {filters.length ? <span className="control-dot" aria-hidden /> : null}
                  </button>

                  <button
                    type="button"
                    className="mobile-dock-btn"
                    data-active={sheet === "fields" || undefined}
                    aria-label={t("fieldsMenu")}
                    onClick={() => setSheet("fields")}
                  >
                    <Columns3 size={16} aria-hidden />
                    {fieldsActive ? <span className="control-dot" aria-hidden /> : null}
                  </button>

                  {canSelectRows && selection ? (
                    <button
                      type="button"
                      className="mobile-dock-btn"
                      aria-label={t("selectRows")}
                      onClick={selection.enter}
                    >
                      <SquareCheck size={16} aria-hidden />
                    </button>
                  ) : null}
                </div>

                <button
                  type="button"
                  className="mobile-dock-add"
                  aria-label={t("addRow")}
                  disabled={!writable}
                  onClick={addRow}
                >
                  <Plus size={20} aria-hidden />
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Group Sheet (Table & Kanban) */}
      <Dialog open={sheet === "group"} onOpenChange={(open) => !open && setSheet(null)}>
        <DialogContent
          className="base-dialog mobile-sheet"
          sheetOnNarrow
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>{t("groupColumn")}</DialogTitle>
          </DialogHeader>
          <div className="mobile-sheet-list">
            {view.kind === "table" ? (
              <button
                type="button"
                className="mobile-sheet-row"
                data-selected={!view.config.groupBy || undefined}
                disabled={savingView}
                onClick={() => {
                  setSheet(null);
                  changeGroup("");
                }}
              >
                <span className="mobile-sheet-row-label">{t("noGrouping")}</span>
                {!view.config.groupBy ? <Check size={16} aria-hidden /> : null}
              </button>
            ) : null}
            {hasGroup
              ? table.columns
                  .filter((col) => !col.hidden || col.id === view.config.groupBy)
                  .map((col) => {
                    const Icon = columnIcon(col.type);
                    const active = view.config.groupBy === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        className="mobile-sheet-row"
                        data-selected={active || undefined}
                        disabled={savingView}
                        onClick={() => {
                          setSheet(null);
                          changeGroup(col.id);
                        }}
                      >
                        <Icon size={15} aria-hidden />
                        <span className="mobile-sheet-row-label">{col.name}</span>
                        {active ? <Check size={16} aria-hidden /> : null}
                      </button>
                    );
                  })
              : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Sort Sheet (List & Gallery) */}
      <Dialog open={sheet === "sort"} onOpenChange={(open) => !open && setSheet(null)}>
        <DialogContent
          className="base-dialog mobile-sheet"
          sheetOnNarrow
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>{t("sort")}</DialogTitle>
          </DialogHeader>
          <div className="mobile-sheet-list">
            {table.columns.map((col) => {
              const Icon = columnIcon(col.type);
              const active = viewSort?.[0]?.column === col.id ? viewSort[0].dir : undefined;
              return (
                <button
                  key={col.id}
                  type="button"
                  className="mobile-sheet-row"
                  data-selected={Boolean(active) || undefined}
                  disabled={savingView}
                  onClick={() => {
                    setSheet(null);
                    changeSort(col.id);
                  }}
                >
                  <Icon size={15} aria-hidden />
                  <span className="mobile-sheet-row-label">{col.name}</span>
                  {active === "asc" ? <ArrowUp size={15} aria-hidden /> : null}
                  {active === "desc" ? <ArrowDown size={15} aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Filter Sheet (All Views) */}
      <Dialog open={sheet === "filter"} onOpenChange={(open) => !open && setSheet(null)}>
        <DialogContent
          className="base-dialog mobile-sheet"
          sheetOnNarrow
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>{t("filterRows")}</DialogTitle>
          </DialogHeader>
          {sheet === "filter" ? (
            <FilterForm
              columns={table.columns}
              filters={filters}
              onApply={(next) => {
                onFilter(next);
                setSheet(null);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Fields Sheet (Replaces Nested Hover Submenus on Touch) */}
      <Dialog open={sheet === "fields"} onOpenChange={(open) => !open && setSheet(null)}>
        <DialogContent
          className="base-dialog mobile-sheet"
          sheetOnNarrow
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>{view.kind === "kanban" ? t("fields") : t("fieldsMenu")}</DialogTitle>
          </DialogHeader>
          {view.kind === "table" && changeRowHeight ? (
            <>
              <div className="mobile-row-height-section">
                <span className="mobile-sheet-section-label">{t("rowHeight")}</span>
                <div
                  className="mobile-row-height-seg"
                  role="radiogroup"
                  aria-label={t("rowHeight")}
                >
                  {tableRowHeights.map((tier) => {
                    const active = currentRowHeight === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-active={active || undefined}
                        disabled={savingView}
                        onClick={() => changeRowHeight(tier)}
                      >
                        <span>{t(rowHeightLabels[tier])}</span>
                        <small>{mobileTableRowHeights[tier]}px</small>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="mobile-sheet-sep" />
            </>
          ) : null}
          <div className="mobile-sheet-list">
            {table.columns.map((column) => {
              const Icon = columnIcon(column.type);
              const isKanban = view.kind === "kanban";
              const hidden = columnActions.hidden;
              const canToggle = hidden ? (hidden.canToggle?.(column) ?? true) : false;
              const isHidden = hidden?.has(column.id) ?? false;
              const isChecked = isKanban
                ? column.id === boardTitle || Boolean(canToggle && !isHidden)
                : !isHidden;
              return (
                <div key={column.id} className="mobile-field-item">
                  {isKanban ? (
                    <label className="mobile-field-main">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={savingView || !canToggle}
                        onChange={() => hidden?.toggle(column.id)}
                      />
                      <Icon size={15} aria-hidden />
                      <span className="truncate">{column.name}</span>
                    </label>
                  ) : (
                    <div className="mobile-field-main">
                      <Icon size={15} aria-hidden />
                      <span className="truncate">{column.name}</span>
                      <span className="mobile-field-type">{t(column.type)}</span>
                    </div>
                  )}

                  {!isKanban && hidden && canToggle ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t(isHidden ? "showInView" : "hideInView")}
                      onClick={() => hidden.toggle(column.id)}
                    >
                      {isHidden ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                    </Button>
                  ) : null}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={savingView}
                        aria-label={t("optionsFor", { name: column.name })}
                      >
                        <Ellipsis size={15} aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-auto min-w-44">
                      <ColumnMenuItems
                        column={column}
                        actions={{
                          ...columnActions,
                          editField: (field) => {
                            setSheet(null);
                            columnActions.editField(field);
                          },
                          changeStructure: (action, col) => {
                            setSheet(null);
                            columnActions.changeStructure(action, col);
                          },
                        }}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            })}

            {columnActions.canWrite ? (
              <Button
                type="button"
                variant="outline"
                className="mobile-sheet-add-col"
                disabled={!columnActions.writable}
                onClick={() => {
                  setSheet(null);
                  columnActions.addColumn();
                }}
              >
                <Plus size={15} aria-hidden />
                {t("addColumn")}
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
