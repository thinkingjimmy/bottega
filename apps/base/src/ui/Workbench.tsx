/**
 * [INPUT]: A Base table, permission context, and its live catalog version.
 * [OUTPUT]: View-specific table layout, grouped calculations, record search, guarded editing, and board actions.
 * [POS]: Composes TableHeader, ViewToolbar, the view, its row count, and dialogs for one table.
 * [PROTOCOL]: Update this header when making changes.
 */

import { baseRecordToken, maxBaseHeaderTextLength } from "@t3tools/contracts/baseRoutes";
import { RecordBrowser } from "./records/RecordBrowser";
import { RecordTarget } from "./records/RecordTarget";
import { Component, useEffect, useState, type ReactNode } from "react";
import { RowWriteError, type BaseRow, type SqlCell, type SqlRow } from "../core/model/base-values";
import {
  defaultView,
  type Filter,
  type Sort,
  type TableCalculation,
  type View,
} from "../core/model/views";
import { tableHasPrimaryKey, type BaseTable } from "../data/catalog";
import { useResource } from "../data/live";
import { exportCsv } from "../data/schema/csv";
import { sdk, type BasePinState } from "../data/sdk";
import { ColumnStats } from "./editors/table/ColumnStats";
import type { StructureAction } from "../data/schema/structure";
import { deleteRow, deleteRows, saveView, updateRow, updateSelectOption } from "../data/mutations";
import { rowCount } from "../data/queries";
import type { ColumnActions } from "./chrome/ColumnMenu";
import { MobileActionDock } from "./chrome/MobileActionDock";
import { MobileMoreSheet } from "./chrome/MobileMoreSheet";
import {
  MobileTableBar,
  TableActionsMenu,
  TableDescriptionInfo,
  TableHeader,
  type TableActionMenuProps,
} from "./chrome/TableHeader";
import { ViewToolbar } from "./chrome/ViewToolbar";
import { DeferredView, loadChartView, loadMapView } from "./DeferredView";
import { FormDialog } from "./editors/FormDialog";
import { WorkspaceDialog, type Editing } from "./editors/WorkspaceDialog";
import { ReadError, type ViewProps } from "./views/common";
import { KanbanView } from "./views/KanbanView";
import { cardVisibility } from "./views/kanban/board";
import { RecordViews } from "./views/RecordViews";
import { TableView } from "./views/TableView";
import { useBaseText } from "./i18n/translate";

class ViewErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Patch = { id: string; values: SqlRow | null; until: number };
const OPEN_OVERLAY_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"], .table-cell-input';
const withFilter = (view: View, filter: Filter[]): View =>
  ({ ...view, config: { ...view.config, filter } }) as View;
const withSort = <T extends Extract<View, { kind: "table" | "list" | "kanban" }>>(
  view: T,
  sort: Sort[],
): T => ({ ...view, config: { ...view.config, sort } });

export function Workbench({
  table,
  compactLayout = false,
  mobileLayout = false,
  nativeHeader = false,
  nativeDock = false,
  pin,
  onTogglePin,
  onBackToTables,
  revision,
  refresh,
  targetView,
  targetRecord,
  selectRecord,
  choose,
  canWrite,
  theme,
  changeStructure,
  importCsv,
  switcher,
}: {
  table: BaseTable;
  compactLayout?: boolean;
  mobileLayout?: boolean;
  nativeHeader?: boolean;
  nativeDock?: boolean;
  pin?: BasePinState | undefined;
  onTogglePin?: (() => void) | undefined;
  onBackToTables?: (() => void) | undefined;
  switcher: ReactNode;
  changeStructure: (action: StructureAction, column?: string) => void;
  importCsv: () => void;
  revision: number;
  refresh: (metadata?: boolean) => Promise<number>;
  targetView: string | undefined;
  targetRecord: string | undefined;
  selectRecord: (record?: string) => boolean;
  choose: (id: string) => void;
  canWrite: boolean;
  theme: "light" | "dark";
}) {
  const t = useBaseText();
  const [editing, setEditing] = useState<Editing>();
  const [overrides, setOverrides] = useState<Record<string, View>>({});
  const [patches, setPatches] = useState<Patch[]>([]);
  const [writeError, setWriteError] = useState<unknown>();
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [stats, setStats] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [hasOpenOverlay, setHasOpenOverlay] = useState(false);
  const [confirmMobileDelete, setConfirmMobileDelete] = useState(false);
  const writable = canWrite && tableHasPrimaryKey(table);
  const views = table.views.some(({ kind }) => kind === "table")
    ? table.views
    : [defaultView, ...table.views];
  const selected =
    views.find(({ id }) => id === targetView) ??
    views.find(({ kind }) => kind === "table") ??
    defaultView;
  const view = Object.hasOwn(overrides, selected.id) ? overrides[selected.id]! : selected;
  const selectionScope = JSON.stringify([view.id, view.config.filter ?? []]);
  const [mobileSelection, setMobileSelection] = useState<{
    scope: string;
    active: boolean;
    selected: Record<string, BaseRow>;
  }>({ scope: selectionScope, active: false, selected: {} });
  if (mobileSelection.scope !== selectionScope) {
    setMobileSelection({ scope: selectionScope, active: false, selected: {} });
  }
  const count = useResource(JSON.stringify([table.name, view.config.filter]), revision, () =>
    rowCount(table, view.config.filter),
  );

  function editView(next: View, resized?: { column: string; width: number }) {
    if (saving) return;
    function setOverride(view: View | undefined) {
      setOverrides((current) =>
        Object.fromEntries([
          ...Object.entries(current).filter(([id]) => id !== next.id),
          ...(view ? [[next.id, view]] : []),
        ]),
      );
    }
    setOverride(next);
    if (!canWrite) return;
    setSaving(true);
    setWriteError(undefined);
    void (async () => {
      const id = await saveView(table, { ...next, name: next.name || t(next.kind) }, resized);
      await refresh(true);
      if (!next.id) choose(id);
    })()
      .catch(setWriteError)
      .finally(() => {
        setOverride(undefined);
        setSaving(false);
      });
  }

  function changeSort(column: string, append = false) {
    if (view.kind !== "table" && view.kind !== "list") return;
    const sort = view.config.sort ?? [];
    const index = sort.findIndex((item) => item.column === column);
    const direction = append || index === 0 ? sort[index]?.dir : undefined;
    const update = { column, dir: direction === "asc" ? "desc" : "asc" } as const;
    const next = append
      ? index < 0
        ? [...sort, update]
        : sort.flatMap((item, position) =>
            position !== index ? [item] : direction === "desc" ? [] : [update],
          )
      : direction === "desc"
        ? []
        : [update];
    editView(withSort(view, next));
  }

  // A column menu sets one sort order; Shift-clicking a header still adds a secondary order.
  function setSort(column: string, dir?: "asc" | "desc") {
    if (view.kind !== "table" && view.kind !== "list" && view.kind !== "kanban") return;
    const rest = (view.config.sort ?? []).filter((item) => item.column !== column);
    const sort = dir ? [{ column, dir }] : rest;
    editView(withSort(view, sort));
  }

  function toggleHidden(column: string) {
    if (view.kind !== "table") return;
    const hidden = view.config.hiddenColumns ?? [];
    const hiddenColumns = hidden.includes(column)
      ? hidden.filter((id) => id !== column)
      : [...hidden, column];
    editView({ ...view, config: { ...view.config, hiddenColumns } });
  }

  function changeCalculation(column: string, aggregate: TableCalculation | null) {
    if (view.kind !== "table") return;
    const choices = view.config.columnAggregations ?? [];
    const columnAggregations = [
      ...choices.filter((choice) => choice.column !== column),
      { column, aggregate },
    ];
    editView({ ...view, config: { ...view.config, columnAggregations } });
  }

  const sorted =
    view.kind === "table" || view.kind === "list" || view.kind === "kanban"
      ? (view.config.sort ?? [])
      : undefined;
  const visibility =
    view.kind === "table"
      ? {
          has: (id: string) => Boolean(view.config.hiddenColumns?.includes(id)),
          toggle: toggleHidden,
        }
      : view.kind === "kanban"
        ? cardVisibility(table.columns, view.config, (cardFields) =>
            editView({ ...view, config: { ...view.config, cardFields } }),
          )
        : undefined;
  const columnActions: ColumnActions = {
    writable,
    canWrite,
    editField: (field) => setEditing({ kind: "field", field }),
    changeStructure,
    addColumn: () => setEditing({ kind: "field" }),
    ...(sorted
      ? {
          sort: {
            direction: (column) => sorted.find((item) => item.column === column)?.dir,
            set: setSort,
          },
        }
      : {}),
    ...(visibility ? { hidden: visibility } : {}),
  };

  async function downloadCsv() {
    setExporting(true);
    setWriteError(undefined);
    try {
      await exportCsv(table);
    } catch (cause) {
      setWriteError(cause);
    } finally {
      setExporting(false);
    }
  }

  async function apply(row: BaseRow, values: SqlRow | null, action: () => Promise<unknown>) {
    const patch = { id: row.id, values, until: Infinity };
    setPatches((current) => [
      ...current.filter((entry) => entry.id !== row.id && entry.until > revision),
      patch,
    ]);
    try {
      await action();
      const updated = await refresh();
      setPatches((current) =>
        current.map((entry) => (entry === patch ? { ...patch, until: updated } : entry)),
      );
    } catch (error) {
      setPatches((current) => current.filter((entry) => entry !== patch));
      if (error instanceof RowWriteError && error.messageKey === "tableChanged") await refresh();
      throw error;
    }
  }

  function overlay(rows: BaseRow[], revision: number) {
    if (!patches.length) return rows;
    const applied = new Map(
      patches.filter(({ until }) => revision < until).map((entry) => [entry.id, entry.values]),
    );
    if (applied.size === 0) return rows;
    return rows.flatMap((row) => {
      const next = applied.get(row.id);
      return next === null ? [] : next ? [{ ...row, values: { ...row.values, ...next } }] : [row];
    });
  }

  function update(row: BaseRow, patch: SqlRow) {
    return apply(row, patch, () => updateRow(table, row, patch));
  }

  function move(row: BaseRow, column: string, { storage, value }: SqlCell) {
    const patch = { [column]: value };
    return apply(row, patch, () => updateRow(table, row, patch, { [column]: storage }));
  }

  function openRecord(row: BaseRow) {
    if (row.key && selectRecord(baseRecordToken(row.key))) return;
    setEditing({ kind: "row", row });
  }

  const shared: Omit<ViewProps<View["kind"]>, "view"> = {
    table,
    revision,
    writable,
    overlay,
    changeSort,
    edit: (row, column) => setEditing({ kind: "row", row, column }),
    remove: (row) => setEditing({ kind: "delete-row", row }),
  };
  const viewKey = JSON.stringify([
    view.id,
    view.kind,
    view.kind === "table" && view.config.groupBy,
  ]);
  const visibleColumnCount =
    view.kind === "table"
      ? table.columns.filter(
          (column) => !column.hidden && !view.config.hiddenColumns?.includes(column.id),
        ).length
      : 0;
  const rowTotal = count?.data ?? table.rowCount;
  const rowCountLabel = t("rows", { count: rowTotal });
  const mergedTableFooter = compactLayout && view.kind === "table" && visibleColumnCount > 0;
  const mobileSelectMode =
    mobileLayout &&
    view.kind === "table" &&
    mobileSelection.scope === selectionScope &&
    mobileSelection.active;
  const mobileSelected = mobileSelectMode ? mobileSelection.selected : {};
  const mobileSelectedRows = Object.values(mobileSelected);
  const tableActions: TableActionMenuProps = {
    canWrite,
    writable,
    exporting,
    exportCsv: () => void downloadCsv(),
    importCsv,
    showStats: () => setStats(true),
    changeStructure,
  };

  useEffect(() => {
    if (!mobileLayout || (!nativeHeader && !nativeDock)) return;
    const syncOverlay = () =>
      setHasOpenOverlay(document.querySelector(OPEN_OVERLAY_SELECTOR) !== null);
    syncOverlay();
    const observer = new MutationObserver(syncOverlay);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    return () => observer.disconnect();
  }, [mobileLayout, nativeHeader, nativeDock]);

  const hasOverlay = hasOpenOverlay || mobileSelectMode;
  useEffect(() => {
    if (!mobileLayout || !nativeHeader) return;
    void sdk.ui
      .setHeader?.({
        title: table.name.slice(0, maxBaseHeaderTextLength),
        subtitle: rowCountLabel.slice(0, maxBaseHeaderTextLength),
        narrow: true,
        hasOverlay,
      })
      .catch(() => undefined);
  }, [mobileLayout, nativeHeader, table.name, rowCountLabel, hasOverlay]);

  useEffect(() => {
    if (!mobileLayout || !nativeHeader) return;
    return sdk.on("openmenu", () => setMoreOpen(true));
  }, [mobileLayout, nativeHeader]);

  useEffect(() => {
    if (!mobileLayout || !nativeHeader) return;
    return sdk.on("back", () => {
      if (document.querySelector(OPEN_OVERLAY_SELECTOR)) {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
        return;
      }
      if (mobileSelectMode) {
        setMobileSelection({ scope: selectionScope, active: false, selected: {} });
        return;
      }
      onBackToTables?.();
    });
  }, [mobileLayout, nativeHeader, mobileSelectMode, selectionScope, onBackToTables]);

  return (
    <section
      className="workbench"
      data-table={table.name}
      data-view={view.kind}
      data-compact={compactLayout ? "" : undefined}
      data-mobile={mobileLayout ? "" : undefined}
    >
      {mobileLayout ? (
        nativeHeader ? null : (
          <MobileTableBar
            title={table.name}
            subtitle={rowCountLabel}
            onBack={() => onBackToTables?.()}
            onMore={() => setMoreOpen(true)}
          />
        )
      ) : compactLayout ? null : (
        <TableHeader switcher={switcher} table={table} {...tableActions} />
      )}
      <ViewToolbar
        table={table}
        views={views}
        view={view}
        savingView={saving}
        canWrite={canWrite}
        writable={writable}
        columnActions={columnActions}
        selectView={choose}
        findRecords={() => setBrowsing(true)}
        createView={(viewKind) => setEditing({ kind: "view", viewKind })}
        editView={() => setEditing({ kind: "view", view })}
        deleteView={() => setEditing({ kind: "delete-view", view })}
        addRow={() => setEditing({ kind: "row" })}
        onFilter={(filter) => editView(withFilter(view, filter))}
        changeSort={changeSort}
        changeGroup={(groupBy) => {
          if (view.kind === "table")
            editView({ ...view, config: { ...view.config, groupBy: groupBy || undefined } });
          if (view.kind === "kanban") editView({ ...view, config: { ...view.config, groupBy } });
        }}
        compact={compactLayout}
        mobile={mobileLayout}
        heading={compactLayout ? table.name : undefined}
        leading={
          compactLayout ? (
            <div className="panel-table-controls">
              {switcher}
              {table.description ? <TableDescriptionInfo description={table.description} /> : null}
              <TableActionsMenu {...tableActions} compact />
            </div>
          ) : undefined
        }
      />
      {writeError || count?.error ? <ReadError error={writeError || count?.error} /> : null}
      {view.config.missingColumns?.length ? (
        <p role="status" className="feedback">
          {t("missingViewColumns", { columns: view.config.missingColumns.join(", ") })}
        </p>
      ) : null}
      <div className="view-slot">
        <ViewErrorBoundary
          key={viewKey}
          fallback={
            <p role="alert" className="feedback error">
              {t("viewLoadFailed")}
            </p>
          }
        >
          {view.kind === "table" ? (
            <TableView
              key={viewKey}
              view={view}
              savingView={saving}
              refresh={refresh}
              columnActions={columnActions}
              mobile={mobileLayout}
              mobileSelection={
                mobileLayout
                  ? {
                      active: mobileSelectMode,
                      selected: mobileSelected,
                      toggle: (row, checked) =>
                        setMobileSelection((current) => {
                          const base =
                            current.scope === selectionScope && current.active
                              ? current.selected
                              : {};
                          if (checked) {
                            return {
                              scope: selectionScope,
                              active: true,
                              selected: { ...base, [row.id]: row },
                            };
                          }
                          const next = { ...base };
                          delete next[row.id];
                          return { scope: selectionScope, active: true, selected: next };
                        }),
                    }
                  : undefined
              }
              changeWidth={(column, width) => {
                const columnWidths = { ...view.config.columnWidths, [column]: width };
                editView({ ...view, config: { ...view.config, columnWidths } }, { column, width });
              }}
              changeCalculation={changeCalculation}
              footerRowCount={
                mergedTableFooter ? { value: rowTotal, label: rowCountLabel } : undefined
              }
              {...shared}
            />
          ) : null}
          {view.kind === "list" || view.kind === "gallery" ? (
            <RecordViews key={viewKey} view={view} mobile={mobileLayout} {...shared} />
          ) : null}
          {view.kind === "kanban" ? (
            <KanbanView
              key={viewKey}
              view={view}
              mobile={mobileLayout}
              move={move}
              {...shared}
              addCard={(seed) => setEditing({ kind: "row", seed })}
              addGroupColumn={() => setEditing({ kind: "field", groupView: view })}
              configure={canWrite ? () => setEditing({ kind: "view", view }) : undefined}
              updateOption={async (column, option, patch) => {
                await updateSelectOption(table, column, option, patch);
                await refresh(true);
              }}
            />
          ) : null}
          {view.kind === "chart" ? (
            <DeferredView
              key={viewKey}
              kind="chart"
              load={loadChartView}
              props={{
                ...shared,
                view,
                theme,
                mobile: mobileLayout,
                editView: canWrite ? () => setEditing({ kind: "view", view }) : undefined,
              }}
            />
          ) : null}
          {view.kind === "map" ? (
            <DeferredView
              key={viewKey}
              kind="map"
              load={loadMapView}
              props={{ ...shared, view, mobile: mobileLayout }}
            />
          ) : null}
        </ViewErrorBoundary>
      </div>
      {mobileLayout ? (
        <MobileActionDock
          table={table}
          view={view}
          savingView={saving}
          writable={writable}
          nativeDock={nativeDock}
          hasOpenOverlay={
            hasOpenOverlay ||
            moreOpen ||
            stats ||
            browsing ||
            Boolean(editing) ||
            Boolean(targetRecord) ||
            confirmMobileDelete
          }
          columnActions={columnActions}
          findRecords={() => setBrowsing(true)}
          addRow={() => setEditing({ kind: "row" })}
          onFilter={(filter) => editView(withFilter(view, filter))}
          changeSort={changeSort}
          changeGroup={(groupBy) => {
            if (view.kind === "table")
              editView({ ...view, config: { ...view.config, groupBy: groupBy || undefined } });
            if (view.kind === "kanban") editView({ ...view, config: { ...view.config, groupBy } });
          }}
          selection={
            view.kind === "table" && writable
              ? {
                  active: mobileSelectMode,
                  count: mobileSelectedRows.length,
                  enter: () =>
                    setMobileSelection({ scope: selectionScope, active: true, selected: {} }),
                  clear: () =>
                    setMobileSelection({ scope: selectionScope, active: false, selected: {} }),
                  remove: () => setConfirmMobileDelete(true),
                }
              : undefined
          }
        />
      ) : null}
      {mergedTableFooter || mobileLayout ? null : (
        <p className="view-footer">
          <span className="row-count" data-row-count={rowTotal}>
            {rowCountLabel}
          </span>
        </p>
      )}
      {mobileLayout ? (
        <MobileMoreSheet
          open={moreOpen}
          onOpenChange={setMoreOpen}
          table={table}
          pin={pin}
          onTogglePin={onTogglePin}
          onSwitchTable={onBackToTables}
          {...tableActions}
        />
      ) : null}
      {mobileLayout &&
      writable &&
      mobileSelectMode &&
      mobileSelectedRows.length > 0 &&
      confirmMobileDelete ? (
        <FormDialog
          title={t("deleteSelected", { count: mobileSelectedRows.length })}
          description={t("deleteRowsDescription")}
          submitLabel={t("deleteAction")}
          onClose={() => setConfirmMobileDelete(false)}
          onSave={async () => {
            await deleteRows(table, mobileSelectedRows);
            setMobileSelection({ scope: selectionScope, active: false, selected: {} });
            await refresh();
          }}
        >
          <></>
        </FormDialog>
      ) : null}
      {stats ? (
        <ColumnStats
          table={table}
          filter={view.config.filter}
          revision={revision}
          close={() => setStats(false)}
        />
      ) : null}
      {browsing ? (
        <RecordBrowser
          table={table}
          view={view}
          revision={revision}
          open={!editing && !targetRecord}
          select={openRecord}
          close={() => setBrowsing(false)}
          create={writable ? () => setEditing({ kind: "row" }) : undefined}
        />
      ) : null}
      {targetRecord ? (
        <RecordTarget
          key={targetRecord}
          token={targetRecord}
          table={table}
          writable={writable}
          update={update}
          close={() => selectRecord()}
        />
      ) : null}
      {editing && !targetRecord ? (
        <WorkspaceDialog
          editing={editing}
          table={table}
          refresh={refresh}
          close={() => setEditing(undefined)}
          update={update}
          remove={(row) => apply(row, null, () => deleteRow(table, row))}
          choose={choose}
          writable={writable}
          canWrite={canWrite}
        />
      ) : null}
    </section>
  );
}
