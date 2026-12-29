/**
 * [INPUT]: A Base table, permission context, and its live catalog version.
 * [OUTPUT]: View-specific table layout, grouped calculations, record search, guarded editing, and board actions.
 * [POS]: Composes TableHeader, ViewToolbar, the view, its row count, and dialogs for one table.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  baseRecordToken,
  maxBaseHeaderTextLength,
  maxBaseMenuDescriptionLength,
  maxBaseSearchItems,
  maxBaseSearchTextLength,
  maxBaseTableNameLength,
} from "@t3tools/contracts/baseRoutes";
import { RecordBrowser } from "./records/RecordBrowser";
import { RecordTarget } from "./records/RecordTarget";
import { formatBaseSearchItems } from "./records/nativeRecordSearch";
import { Component, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { RowWriteError, type BaseRow, type SqlCell, type SqlRow } from "../core/model/base-values";
import {
  defaultView,
  type Filter,
  type Sort,
  type TableCalculation,
  type TableRowHeight,
  type View,
} from "../core/model/views";
import type { UpdateFieldKinds } from "../data/attachments";
import { tableHasPrimaryKey, type BaseTable } from "../data/catalog";
import { useResource } from "../data/live";
import { exportCsv } from "../data/schema/csv";
import { projectSelection } from "../data/projectSelection";
import { sdk, type BaseMenuAction, type BasePinState, type BaseSearchCommand } from "../data/sdk";
import { ColumnStats } from "./editors/table/ColumnStats";
import type { StructureAction } from "../data/schema/structure";
import { deleteRow, deleteRows, saveView, updateRow, updateSelectOption } from "../data/mutations";
import { pageRows, rowCount } from "../data/queries";
import type { ColumnActions } from "./chrome/ColumnMenu";
import { MobileActionDock } from "./chrome/MobileActionDock";
import { MobileMoreSheet } from "./chrome/MobileMoreSheet";
import { MobileTableBar, TableHeader, type TableActionMenuProps } from "./chrome/TableHeader";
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
const NON_EDITABLE_OVERLAY_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]';
const OPEN_OVERLAY_SELECTOR = `${NON_EDITABLE_OVERLAY_SELECTOR}, .table-cell-input`;
const EDITABLE_OVERLAY_SELECTOR = '[data-base-form-dialog][data-state="open"], .table-cell-input';
const withFilter = (view: View, filter: Filter[]): View =>
  ({ ...view, config: { ...view.config, filter } }) as View;
const withSort = <T extends Extract<View, { kind: "table" | "list" | "kanban" | "gallery" }>>(
  view: T,
  sort: Sort[],
): T => ({ ...view, config: { ...view.config, sort } });

export function Workbench({
  table,
  compactLayout = false,
  mobileLayout = false,
  mergedCardHeader = false,
  nativeHeader = false,
  nativeDock = false,
  nativeMenu = false,
  nativeSearch = false,
  pin,
  onTogglePin,
  onOpenInNewWindow,
  onCloseCard,
  headerUnfocused = false,
  headerHoveredByHost = false,
  onHeaderHover,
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
  mergedCardHeader?: boolean;
  nativeHeader?: boolean;
  nativeDock?: boolean;
  nativeMenu?: boolean;
  nativeSearch?: boolean;
  pin?: BasePinState | undefined;
  onTogglePin?: (() => void) | undefined;
  onOpenInNewWindow?: (() => void) | undefined;
  onCloseCard?: (() => void) | undefined;
  headerUnfocused?: boolean | undefined;
  headerHoveredByHost?: boolean | undefined;
  onHeaderHover?: ((hovered: boolean) => void) | undefined;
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
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [stats, setStats] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [hasOpenOverlay, setHasOpenOverlay] = useState(false);
  const [nativeSearchOpen, setNativeSearchOpen] = useState(false);
  const [confirmMobileDelete, setConfirmMobileDelete] = useState(false);
  const nativeSearchLookupRef = useRef<{
    epoch: number;
    seq: number;
    tokenByRowKey: Map<string, string>;
    rowByToken: Map<string, BaseRow>;
  }>({
    epoch: 0,
    seq: 0,
    tokenByRowKey: new Map(),
    rowByToken: new Map(),
  });
  const nativeSearchRequestRef = useRef<{
    readonly requestId: number;
    readonly query: string;
    readonly limit: number;
  } | null>(null);
  const nativeSearchGenerationRef = useRef(0);
  const writable = canWrite && tableHasPrimaryKey(table);
  const views = table.views.some(({ kind }) => kind === "table")
    ? table.views
    : [defaultView, ...table.views];
  const selected =
    views.find(({ id }) => id === targetView) ??
    views.find(({ kind }) => kind === "table") ??
    defaultView;
  const view = Object.hasOwn(overrides, selected.id) ? overrides[selected.id]! : selected;
  const selectionScope = JSON.stringify([
    table.tableId,
    table.name,
    view.id,
    view.config.filter ?? [],
  ]);
  const [rowSelection, setRowSelection] = useState<{
    scope: string;
    active: boolean;
    selected: Record<string, BaseRow>;
  }>({ scope: selectionScope, active: false, selected: {} });
  if (rowSelection.scope !== selectionScope) {
    setRowSelection({ scope: selectionScope, active: false, selected: {} });
    setAskError(false);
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
    if (view.kind !== "table" && view.kind !== "list" && view.kind !== "gallery") return;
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
    if (
      view.kind !== "table" &&
      view.kind !== "list" &&
      view.kind !== "kanban" &&
      view.kind !== "gallery"
    )
      return;
    const rest = (view.config.sort ?? []).filter((item) => item.column !== column);
    const sort = dir ? [{ column, dir }] : rest;
    editView(withSort(view, sort));
  }

  function changeRowHeight(rowHeight: TableRowHeight) {
    if (view.kind !== "table") return;
    editView({ ...view, config: { ...view.config, rowHeight } });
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
    view.kind === "table" ||
    view.kind === "list" ||
    view.kind === "kanban" ||
    view.kind === "gallery"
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

  async function update(row: BaseRow, patch: SqlRow, fieldKinds?: UpdateFieldKinds) {
    await apply(row, patch, () => updateRow(table, row, patch, undefined, fieldKinds));
  }

  async function move(row: BaseRow, column: string, { storage, value }: SqlCell) {
    const patch = { [column]: value };
    await apply(row, patch, () =>
      updateRow(table, row, patch, { [column]: storage }, { [column]: "non_attachment" }),
    );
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
    refresh,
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
  const canAsk = Boolean(
    sdk.ui?.askBase && table.tableId && (view.kind === "table" || view.kind === "chart"),
  );
  const selectable = writable || (canAsk && tableHasPrimaryKey(table));
  const mobileSelectMode = mobileLayout && view.kind === "table" && rowSelection.active;
  const selectedRows = Object.values(rowSelection.selected);
  const clearSelection = () =>
    setRowSelection({ scope: selectionScope, active: false, selected: {} });
  const toggleSelection = (row: BaseRow, checked: boolean) => {
    setAskError(false);
    setRowSelection((current) => {
      const selected = { ...current.selected };
      if (checked) selected[row.id] = row;
      else delete selected[row.id];
      return { scope: selectionScope, active: true, selected };
    });
  };
  const ask = async () => {
    const selection = projectSelection(table, view, selectedRows);
    if (!selection || !sdk.ui.askBase) {
      setAskError(true);
      return;
    }
    setAsking(true);
    setAskError(false);
    try {
      await sdk.ui.askBase(selection);
    } catch {
      setAskError(true);
    } finally {
      setAsking(false);
    }
  };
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
        ...(nativeSearch ? { supportsNativeSearch: true } : {}),
        ...(nativeMenu ? { supportsNativeMenu: true } : {}),
      })
      .catch(() => undefined);
  }, [mobileLayout, nativeHeader, nativeMenu, nativeSearch, table.name, rowCountLabel, hasOverlay]);

  const canSwitchTable = Boolean(onBackToTables);
  useEffect(() => {
    if (!mobileLayout || !nativeMenu) return;
    const description = table.description.trim().slice(0, maxBaseMenuDescriptionLength);
    void sdk.ui
      .setMenu?.({
        mode: "table",
        tableName: table.name.slice(0, maxBaseTableNameLength),
        ...(description ? { description } : {}),
        ...(canSwitchTable ? { canSwitchTable: true } : {}),
        canWrite,
        writable,
        ...(exporting ? { exporting: true } : {}),
      })
      .catch(() => undefined);
  }, [
    mobileLayout,
    nativeMenu,
    table.name,
    table.description,
    canSwitchTable,
    canWrite,
    writable,
    exporting,
  ]);

  useEffect(() => {
    if (!mobileLayout || !nativeMenu) return;
    return () => {
      void sdk.ui.setMenu?.({ mode: "hidden" }).catch(() => undefined);
    };
  }, [mobileLayout, nativeMenu]);

  const hasEditableOverlay = useEffectEvent(
    () =>
      Boolean(editing) ||
      Boolean(targetRecord) ||
      confirmMobileDelete ||
      document.querySelector(EDITABLE_OVERLAY_SELECTOR) !== null,
  );

  const dismissNonEditableOverlays = useEffectEvent(() => {
    setMoreOpen(false);
    setBrowsing(false);
    setStats(false);
    if (document.querySelector(NON_EDITABLE_OVERLAY_SELECTOR)) {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  });

  const handleMenuAction = useEffectEvent((action: BaseMenuAction) => {
    if (action === "export-csv") {
      if (exporting) return;
      void downloadCsv();
      return;
    }
    if (hasEditableOverlay()) return;
    switch (action) {
      case "switch-table":
        if (!onBackToTables) return;
        dismissNonEditableOverlays();
        setRowSelection({ scope: selectionScope, active: false, selected: {} });
        onBackToTables();
        break;
      case "column-stats":
        dismissNonEditableOverlays();
        setStats(true);
        break;
      case "rename-table":
        if (!writable) return;
        dismissNonEditableOverlays();
        changeStructure("renameTable");
        break;
      case "import-csv":
        if (!canWrite) return;
        dismissNonEditableOverlays();
        importCsv();
        break;
      case "delete-table":
        if (!writable) return;
        dismissNonEditableOverlays();
        changeStructure("deleteTable");
        break;
    }
  });

  useEffect(() => {
    if (!mobileLayout || !nativeMenu) return;
    return sdk.on("menuaction", handleMenuAction);
  }, [mobileLayout, nativeMenu]);

  const runNativeSearchQuery = useEffectEvent(
    (requestId: number, rawQuery: string, offset: number, limit: number) => {
      const generation = ++nativeSearchGenerationRef.current;
      const trimmed = rawQuery.trim().slice(0, maxBaseSearchTextLength);
      const clampedOffset = Math.max(0, Math.floor(offset));
      const clampedLimit = Math.min(Math.max(1, Math.floor(limit)), maxBaseSearchItems);
      const queryOptions = {
        filter: view.config.filter,
        sort: "sort" in view.config ? view.config.sort : undefined,
        search: trimmed,
      };
      void pageRows(table, queryOptions, clampedLimit, clampedOffset)
        .then(({ rows, more }) => {
          if (generation !== nativeSearchGenerationRef.current) return;
          const lookup = nativeSearchLookupRef.current;
          if (clampedOffset === 0) {
            lookup.epoch += 1;
            lookup.tokenByRowKey.clear();
          }
          const itemIds = rows.map((row, index) => {
            if (row.key?.length) {
              const existing = lookup.tokenByRowKey.get(row.id);
              if (existing) {
                lookup.rowByToken.set(existing, row);
                return existing;
              }
              const token = `k:${lookup.epoch}:${lookup.seq++}`;
              lookup.tokenByRowKey.set(row.id, token);
              lookup.rowByToken.set(token, row);
              return token;
            }
            const token = `r:${lookup.epoch}:${clampedOffset + index}`;
            lookup.rowByToken.set(token, row);
            return token;
          });
          const items = formatBaseSearchItems(
            table,
            rows,
            itemIds,
            trimmed,
            clampedOffset,
            (number) => t("recordNumber", { number }),
          );
          void sdk.ui
            .setSearch?.({
              requestId,
              tableName: table.name.slice(0, maxBaseTableNameLength),
              query: trimmed,
              offset: clampedOffset,
              items,
              hasMore: more,
              filtered: Boolean(view.config.filter?.length),
              canAdd: writable,
            })
            .catch(() => undefined);
        })
        .catch((cause: unknown) => {
          if (generation !== nativeSearchGenerationRef.current) return;
          const message =
            cause instanceof Error && cause.message ? cause.message : t("viewLoadFailed");
          void sdk.ui
            .setSearch?.({
              requestId,
              tableName: table.name.slice(0, maxBaseTableNameLength),
              query: trimmed,
              offset: clampedOffset,
              items: [],
              hasMore: false,
              filtered: Boolean(view.config.filter?.length),
              canAdd: writable,
              error: message.slice(0, maxBaseSearchTextLength),
            })
            .catch(() => undefined);
        });
    },
  );

  const handleSearchCommand = useEffectEvent((command: BaseSearchCommand) => {
    switch (command.kind) {
      case "query":
        setMoreOpen(false);
        setBrowsing(false);
        setNativeSearchOpen(true);
        nativeSearchRequestRef.current = {
          requestId: command.requestId,
          query: command.query,
          limit: command.limit,
        };
        runNativeSearchQuery(command.requestId, command.query, command.offset, command.limit);
        break;
      case "select": {
        const row = nativeSearchLookupRef.current.rowByToken.get(command.rowId);
        nativeSearchGenerationRef.current += 1;
        nativeSearchRequestRef.current = null;
        setNativeSearchOpen(false);
        if (row) openRecord(row);
        break;
      }
      case "add":
        nativeSearchGenerationRef.current += 1;
        nativeSearchRequestRef.current = null;
        nativeSearchLookupRef.current.tokenByRowKey.clear();
        nativeSearchLookupRef.current.rowByToken.clear();
        setNativeSearchOpen(false);
        if (writable) setEditing({ kind: "row" });
        break;
      case "close":
        nativeSearchGenerationRef.current += 1;
        nativeSearchRequestRef.current = null;
        nativeSearchLookupRef.current.tokenByRowKey.clear();
        nativeSearchLookupRef.current.rowByToken.clear();
        setNativeSearchOpen(false);
        break;
    }
  });

  useEffect(() => {
    if (!mobileLayout || !nativeSearch) return;
    const unsubscribe = sdk.on("searchcommand", handleSearchCommand);
    const lookup = nativeSearchLookupRef.current;
    return () => {
      unsubscribe();
      nativeSearchGenerationRef.current += 1;
      nativeSearchRequestRef.current = null;
      lookup.tokenByRowKey.clear();
      lookup.rowByToken.clear();
    };
  }, [mobileLayout, nativeSearch]);

  const activeSearchViewKey = JSON.stringify([
    revision,
    view.id,
    view.config.filter ?? [],
    "sort" in view.config ? (view.config.sort ?? []) : [],
  ]);
  const lastSearchRefreshKeyRef = useRef(activeSearchViewKey);
  useEffect(() => {
    if (lastSearchRefreshKeyRef.current === activeSearchViewKey) return;
    lastSearchRefreshKeyRef.current = activeSearchViewKey;
    if (!mobileLayout || !nativeSearch || !nativeSearchOpen) return;
    const current = nativeSearchRequestRef.current;
    if (!current) return;
    runNativeSearchQuery(current.requestId, current.query, 0, current.limit);
  }, [activeSearchViewKey, mobileLayout, nativeSearch, nativeSearchOpen]);

  useEffect(() => {
    if (!mobileLayout || !nativeHeader || nativeMenu) return;
    return sdk.on("openmenu", () => setMoreOpen(true));
  }, [mobileLayout, nativeHeader, nativeMenu]);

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
        setRowSelection({ scope: selectionScope, active: false, selected: {} });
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
            onFind={() => setBrowsing(true)}
            onMore={() => setMoreOpen(true)}
          />
        )
      ) : (
        <TableHeader
          switcher={switcher}
          table={table}
          compact={compactLayout}
          {...tableActions}
          {...(mergedCardHeader
            ? {
                hostPin: pin,
                onTogglePin,
                onOpenInNewWindow,
                onCloseCard,
                headerUnfocused,
                headerHoveredByHost,
                onHeaderHover,
              }
            : {})}
        />
      )}
      <ViewToolbar
        ask={canAsk ? () => void ask() : undefined}
        asking={asking || (mobileSelectMode && !selectedRows.length)}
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
        changeRowHeight={changeRowHeight}
        changeGroup={(groupBy) => {
          if (view.kind === "table")
            editView({ ...view, config: { ...view.config, groupBy: groupBy || undefined } });
          if (view.kind === "kanban") editView({ ...view, config: { ...view.config, groupBy } });
        }}
        compact={compactLayout}
        mobile={mobileLayout}
      />
      {askError ? (
        <p role="alert" className="feedback error">
          {t("askBaseFailed")}
        </p>
      ) : null}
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
              {...shared}
              view={view}
              savingView={saving}
              refresh={refresh}
              columnActions={columnActions}
              mobile={mobileLayout}
              selection={
                selectable
                  ? {
                      active: !mobileLayout || !writable || mobileSelectMode,
                      selected: rowSelection.selected,
                      toggle: toggleSelection,
                      clear: clearSelection,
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
          showFind={nativeHeader && !nativeSearch}
          hasOpenOverlay={
            hasOpenOverlay ||
            nativeSearchOpen ||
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
          changeRowHeight={changeRowHeight}
          changeGroup={(groupBy) => {
            if (view.kind === "table")
              editView({ ...view, config: { ...view.config, groupBy: groupBy || undefined } });
            if (view.kind === "kanban") editView({ ...view, config: { ...view.config, groupBy } });
          }}
          selection={
            view.kind === "table" && writable
              ? {
                  active: mobileSelectMode,
                  count: selectedRows.length,
                  enter: () =>
                    setRowSelection({ scope: selectionScope, active: true, selected: {} }),
                  clear: clearSelection,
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
      {mobileLayout && !nativeMenu ? (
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
      selectedRows.length > 0 &&
      confirmMobileDelete ? (
        <FormDialog
          title={t("deleteSelected", { count: selectedRows.length })}
          description={t("deleteRowsDescription")}
          submitLabel={t("deleteAction")}
          onClose={() => setConfirmMobileDelete(false)}
          onSave={async () => {
            await deleteRows(table, selectedRows);
            setRowSelection({ scope: selectionScope, active: false, selected: {} });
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
