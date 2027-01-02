/**
 * [INPUT]: Isolated App dataset ID, environment ID, encrypted management requests, and Space return params.
 * [OUTPUT]: Manage visible App tables, clear rows, preview and apply retention, or delete the whole dataset and return to Space.
 * [POS]: Mounted at /apps/space/data/$dataId so projectless App datasets can be inspected and managed without fabricating a project.
 * [PROTOCOL]: Update this header when making changes.
 */

import { canManageAppRows, xTableLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataChanged,
  AppDataId,
  AppDataSummary,
  ProjectDbExecResult,
  ProjectDbQueryResult,
  ProjectDbTablesResult,
} from "@t3tools/contracts/bottega";
import { useNavigate } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { T, part, plural, useMessages, useGT, useLocale } from "gt-react";
import {
  ChevronLeftIcon,
  ClockIcon,
  DatabaseIcon,
  EraserIcon,
  ExternalLinkIcon,
  SearchIcon,
  ShieldCheckIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { BaseDialog } from "../baseAccess/BaseDialog";
import { IndependentBasePage } from "../baseAccess/IndependentBasePage";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Dialog, DialogHeader, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { appDataExec, appDataDelete } from "../apps/appRpc";
import { baseClient } from "../baseAccess/client";
import {
  appDataManagement,
  managementStatus,
} from "@t3tools/client-runtime/bottega/base-management";
import { AppDataDeleteDialog } from "./AppDataDeleteDialog";
import { AppDataRetentionDialog, type AppDataRetentionCommands } from "./AppDataRetentionDialog";
import {
  buildAppDataSelectSql,
  buildClearTableStatement,
  buildRowDeleteStatement,
  formatAppDataBytes,
  formatAppDataTimestamp,
  isIsoUtcTimestamp,
  parseSafeExternalUrl,
  SYNTHETIC_ROWID_COLUMN,
  type AppDataTableSchema,
} from "./appDataFormatting.logic";
import type { SpaceRouteSearch } from "./spaceReturnLocation";

const PAGE_SIZE = 100;
const management = appDataManagement(baseClient);
const IDLE_APP_DATA_GET = Atom.make<AsyncResult.AsyncResult<AppDataSummary, unknown>>(
  AsyncResult.initial(),
);
const IDLE_APP_DATA_CHANGE = Atom.make<AsyncResult.AsyncResult<AppDataChanged, unknown>>(
  AsyncResult.initial(),
);
const ALWAYS_FALSE_ATOM = Atom.make(false);
const ALWAYS_TRUE_ATOM = Atom.make(true);

export interface SpaceAppDataBackend extends AppDataRetentionCommands {
  readonly summaryAtom: Atom.Atom<AsyncResult.AsyncResult<AppDataSummary, unknown>>;
  readonly changeAtom: Atom.Atom<AsyncResult.AsyncResult<AppDataChanged, unknown>>;
  readonly canWrite: boolean;
  readonly canDeleteDataset: boolean;
  readonly loadTables: (
    environmentId: EnvironmentId,
    dataId: AppDataId,
    signal: AbortSignal,
  ) => Promise<ProjectDbTablesResult>;
  readonly queryRows: (
    environmentId: EnvironmentId,
    input: {
      readonly dataId: AppDataId;
      readonly sql: string;
      readonly params: ReadonlyArray<string | number | boolean | null>;
      readonly limit: number;
      readonly offset: number;
    },
    signal: AbortSignal,
  ) => Promise<ProjectDbQueryResult>;
  readonly execSql: (
    environmentId: EnvironmentId,
    input: {
      readonly dataId: AppDataId;
      readonly sql: string;
      readonly params: ReadonlyArray<string | number | boolean | null>;
      readonly expectedChanges?: number | undefined;
      readonly source: "user";
    },
  ) => Promise<ProjectDbExecResult>;
  readonly deleteDataset: (environmentId: EnvironmentId, dataId: AppDataId) => Promise<void>;
}

interface TablesLoadState {
  readonly key: string;
  readonly datasetKey: string;
  readonly tables: ProjectDbTablesResult;
  readonly ok: boolean;
}

interface RowsLoadState {
  readonly key: string;
  readonly datasetKey: string;
  readonly tableName: string;
  readonly result: ProjectDbQueryResult | null;
  readonly error: string | null;
}

function stableRowKey(
  table: AppDataTableSchema,
  row: Readonly<Record<string, unknown>>,
  offset: number,
  seenCounts: Map<string, number>,
): string {
  const pkColumns = table.columns.filter((col) => col.primaryKey);
  const baseKey =
    pkColumns.length > 0
      ? pkColumns.map((col) => `${col.name}=${String(row[col.name] ?? "")}`).join("\u001f")
      : row[SYNTHETIC_ROWID_COLUMN] !== undefined
        ? `rowid=${String(row[SYNTHETIC_ROWID_COLUMN])}`
        : `${offset}:${JSON.stringify(row)}`;
  const occurrence = (seenCounts.get(baseKey) ?? 0) + 1;
  seenCounts.set(baseKey, occurrence);
  return occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`;
}

export function SpaceAppDataPage({
  tableId,
  dataId,
  environmentId,
  fromSpace,
  spaceReturnSearch,
}: {
  readonly dataId: AppDataId;
  readonly environmentId?: EnvironmentId | undefined;
  readonly tableId?: string | undefined;
  readonly fromSpace: boolean;
  readonly spaceReturnSearch?: SpaceRouteSearch | undefined;
}) {
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const resolvedEnvironmentId = environmentId ?? primaryEnvironmentId;

  const back = () => {
    void navigate({
      to: "/apps/space",
      search: fromSpace && spaceReturnSearch ? spaceReturnSearch : {},
    });
  };
  if (!resolvedEnvironmentId) return null;
  return (
    <IndependentBasePage
      environmentId={resolvedEnvironmentId}
      dataId={dataId}
      tableId={tableId}
      onBack={back}
      renderManagementHeader={(selected, close) => (
        <SpaceAppDataPageView
          key={selected}
          inBase
          dataId={dataId}
          environmentId={resolvedEnvironmentId}
          initialTableId={selected}
          onBack={close}
          onBackToSpace={back}
        />
      )}
    />
  );
}

export function SpaceAppDataPageView({
  initialTableId,
  inBase = false,
  dataId,
  environmentId,
  backend,
  onBack,
  onBackToSpace = onBack,
}: {
  readonly dataId: AppDataId;
  readonly environmentId: EnvironmentId | null;
  readonly initialTableId?: string | undefined;
  readonly inBase?: boolean;
  readonly backend?: SpaceAppDataBackend | undefined;
  readonly onBack: () => void;
  readonly onBackToSpace?: (() => void) | undefined;
}) {
  const gt = useGT();
  const locale = useLocale();
  const remoteSummary = environmentId
    ? management.summaryAtom(environmentId, dataId)
    : IDLE_APP_DATA_GET;
  const summaryResult = useAtomValue<AsyncResult.AsyncResult<AppDataSummary | null, unknown>>(
    backend?.summaryAtom ?? remoteSummary,
  );
  const changeEvent = useAtomValue(backend?.changeAtom ?? IDLE_APP_DATA_CHANGE);
  const canWrite = useAtomValue(
    backend
      ? backend.canWrite
        ? ALWAYS_TRUE_ATOM
        : ALWAYS_FALSE_ATOM
      : environmentId
        ? appDataExec.permissionAtom(environmentId)
        : ALWAYS_FALSE_ATOM,
  );
  const canDeleteDataset = useAtomValue(
    backend
      ? backend.canDeleteDataset
        ? ALWAYS_TRUE_ATOM
        : ALWAYS_FALSE_ATOM
      : environmentId
        ? appDataDelete.permissionAtom(environmentId)
        : ALWAYS_FALSE_ATOM,
  );

  const status = managementStatus(summaryResult);
  const isNotFound =
    status === "missing" ||
    (AsyncResult.isSuccess(changeEvent) && changeEvent.value.deleted === true);
  const summary = !isNotFound && AsyncResult.isSuccess(summaryResult) ? summaryResult.value : null;
  const tableMessage = useMessages();
  const tableLabel = (name: string) =>
    summary?.appId === "x-reader" ? xTableLabel(name, tableMessage) : name;

  const [tablesState, setTablesState] = useState<TablesLoadState | null>(null);
  const [selectedTableName, setSelectedTableName] = useState<string | null>(null);
  const [pageOffset, setPageOffset] = useState(0);
  const [queryText, setQueryText] = useState("");
  const [rowsState, setRowsState] = useState<RowsLoadState | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [showRows, setShowRows] = useState(false);
  const [showRetentionDialog, setShowRetentionDialog] = useState(false);
  const [showGrantsDialog, setShowGrantsDialog] = useState(false);
  const [showClearDialog, setShowClearDialog] = useState(false);
  const [clearingRows, setClearingRows] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const changeKey = AsyncResult.isSuccess(changeEvent)
    ? `${changeEvent.value.revision ?? changeEvent.value.at}:${changeEvent.value.tables.join(",")}:${changeEvent.value.schemaChanged}:${changeEvent.value.deleted ?? false}`
    : (summary?.dataVersion ?? "");

  const datasetKey = environmentId ? `${environmentId}:${dataId}` : "";
  const tablesLoadKey =
    environmentId && summary && (!inBase || initialTableId)
      ? JSON.stringify([environmentId, dataId, changeKey, refreshTick])
      : null;
  const tablesForDataset = tablesState?.datasetKey === datasetKey ? tablesState : null;
  const tablesSynced =
    tablesLoadKey !== null && tablesForDataset?.key === tablesLoadKey && tablesForDataset.ok;
  const tables = tablesLoadKey !== null ? (tablesForDataset?.tables ?? []) : [];
  const tableReadFailed = tablesForDataset?.ok === false && tablesForDataset.key === tablesLoadKey;
  const tablesLoading = tablesLoadKey !== null && !tablesForDataset?.ok && !tableReadFailed;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reload table schemas whenever the dataset changes or a live subscription event arrives.
  useEffect(() => {
    if (!environmentId || !tablesLoadKey) return;
    const controller = new AbortController();
    const pending = (backend ?? management).loadTables(environmentId, dataId, controller.signal);
    void pending.then(
      (result) => {
        if (controller.signal.aborted) return;
        setTablesState({ key: tablesLoadKey, datasetKey, tables: result, ok: true });
      },
      () => {
        if (controller.signal.aborted) return;
        setTablesState((prev) => ({
          key: tablesLoadKey,
          datasetKey,
          tables: prev?.datasetKey === datasetKey ? prev.tables : [],
          ok: false,
        }));
      },
    );
    return () => {
      controller.abort();
    };
  }, [backend, dataId, datasetKey, environmentId, tablesLoadKey]);

  const visibleTables = tables.filter(
    (table) => !table.hidden && (!initialTableId || initialTableId === table.tableId),
  );
  const activeTable =
    visibleTables.find((table) => table.name === selectedTableName) ?? visibleTables[0] ?? null;

  const preferredOrderColumn =
    summary?.retentionPolicy && activeTable?.name === summary.retentionPolicy.table
      ? summary.retentionPolicy.timeColumn
      : null;
  const activeTableName = activeTable?.name ?? null;
  const canManageRows = canWrite && canManageAppRows(summary?.appId, activeTableName);
  const removingRows = showRows && canManageRows && !!initialTableId;
  // Base already owns the visible rows. Only the dedicated row removal view needs a second read.
  const selectSql =
    activeTable && (!inBase || removingRows)
      ? buildAppDataSelectSql(activeTable, preferredOrderColumn)
      : null;
  const rowsLoadKey =
    environmentId && selectSql && activeTableName
      ? JSON.stringify([
          environmentId,
          dataId,
          activeTableName,
          selectSql,
          pageOffset,
          changeKey,
          refreshTick,
        ])
      : null;
  // Never retain rows from a different dataset or table while a new table query is in flight.
  const rowsForActiveTable =
    rowsLoadKey !== null &&
    rowsState?.datasetKey === datasetKey &&
    rowsState.tableName === activeTableName
      ? rowsState
      : null;
  const rowsSettled = rowsLoadKey !== null && rowsForActiveTable?.key === rowsLoadKey;
  const rowsSynced =
    rowsSettled && rowsForActiveTable.error === null && rowsForActiveTable.result !== null;
  const rowsResult = rowsForActiveTable?.result ?? null;
  const rowsError = rowsSettled ? (rowsForActiveTable?.error ?? null) : null;
  const rowsLoading = rowsLoadKey !== null && !rowsSettled;
  const canMutateActiveRows = canManageRows && tablesSynced && rowsSynced;
  const canClear = canManageRows && tablesSynced && (inBase ? !!initialTableId : rowsSynced);
  const fallbackRowsError = gt`Could not load rows for this table.`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load rows for the active visible table whenever pagination, schema, or live changes update.
  useEffect(() => {
    if (!environmentId || !selectSql || !activeTableName || !rowsLoadKey) {
      return;
    }
    const controller = new AbortController();
    const payload = {
      dataId,
      sql: selectSql,
      params: [] as ReadonlyArray<string | number | boolean | null>,
      limit: PAGE_SIZE,
      offset: pageOffset,
    };
    const pending = (backend ?? management).queryRows(environmentId, payload, controller.signal);
    void pending.then(
      (result) => {
        if (controller.signal.aborted) return;
        setRowsState({
          key: rowsLoadKey,
          datasetKey,
          tableName: activeTableName,
          result,
          error: null,
        });
      },
      (cause) => {
        if (controller.signal.aborted) return;
        setRowsState({
          key: rowsLoadKey,
          datasetKey,
          tableName: activeTableName,
          result: null,
          error: cause instanceof Error && cause.message.trim() ? cause.message : fallbackRowsError,
        });
      },
    );
    return () => {
      controller.abort();
    };
  }, [
    activeTableName,
    backend,
    dataId,
    datasetKey,
    environmentId,
    fallbackRowsError,
    pageOffset,
    rowsLoadKey,
    selectSql,
  ]);

  async function handleDeleteRow(row: Readonly<Record<string, unknown>>) {
    if (!environmentId || !activeTable || !canMutateActiveRows) return;
    const statement = buildRowDeleteStatement(activeTable, row);
    if (!statement) {
      toastManager.add({ type: "error", title: gt`Could not identify this row to delete.` });
      return;
    }
    try {
      const payload = {
        dataId,
        sql: statement.sql,
        params: statement.params,
        expectedChanges: 1,
        source: "user" as const,
      };
      await (backend ?? management).execSql(environmentId, payload);
      if (allRows.length <= 1 && pageOffset > 0) {
        setPageOffset((prev) => Math.max(0, prev - PAGE_SIZE));
      }
      setRefreshTick((tick) => tick + 1);
    } catch (cause) {
      toastManager.add({
        type: "error",
        title:
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not delete row.`,
      });
    }
  }

  async function handleClearActiveTable() {
    if (!environmentId || !activeTable || !canClear || clearingRows) return;
    setClearingRows(true);
    try {
      const payload = {
        dataId,
        sql: buildClearTableStatement(activeTable.name),
        params: [] as ReadonlyArray<string | number | boolean | null>,
        source: "user" as const,
      };
      const result = await (backend ?? management).execSql(environmentId, payload);
      setClearingRows(false);
      setShowClearDialog(false);
      setPageOffset(0);
      setRefreshTick((tick) => tick + 1);
      toastManager.add({
        type: "info",
        title: gt`${plural(
          { count: result.changes },
          {
            one: part`Cleared ${{ count: result.changes }} row from "${{ table: tableLabel(activeTable.name) }}".`,
            other: part`Cleared ${{ count: result.changes }} rows from "${{ table: tableLabel(activeTable.name) }}".`,
          },
        )}`,
      });
    } catch (cause) {
      setClearingRows(false);
      toastManager.add({
        type: "error",
        title:
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not clear table rows.`,
      });
    }
  }

  const normalizedSearch = queryText.trim().toLowerCase();
  const displayColumns = activeTable
    ? activeTable.columns.map((col) => col.name)
    : Object.keys(rowsResult?.rows[0] ?? {}).filter((col) => col !== SYNTHETIC_ROWID_COLUMN);
  const allRows = rowsResult?.rows ?? [];
  const filteredRows = normalizedSearch
    ? allRows.filter((row) =>
        displayColumns.some((col) => {
          const val = row[col];
          return (
            val !== null &&
            val !== undefined &&
            String(val).toLowerCase().includes(normalizedSearch)
          );
        }),
      )
    : allRows;

  const seenRowKeys = new Map<string, number>();

  const header = (
    <WorkspacePageHeader electron={isElectron}>
      <div className="[-webkit-app-region:no-drag] flex min-w-0 flex-1 items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost-muted"
          onClick={isNotFound ? onBackToSpace : onBack}
        >
          <ChevronLeftIcon className="size-4" />
          <T>Back</T>
        </Button>
        <span aria-hidden className="text-muted-foreground/40">
          /
        </span>
        <h1 className="min-w-0 truncate text-sm font-semibold text-foreground">
          {inBase && activeTable
            ? tableLabel(activeTable.name)
            : (summary?.name ?? gt`App dataset`)}
        </h1>
        {summary ? (
          <span className="hidden shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums sm:inline-flex">
            {formatAppDataBytes(summary.sizeBytes)} / {formatAppDataBytes(summary.quotaBytes)}
          </span>
        ) : null}
      </div>

      {summary ? (
        <div className="[-webkit-app-region:no-drag] flex max-w-[calc(100%-6rem)] shrink-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {canWrite ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowGrantsDialog(true)}
            >
              <ShieldCheckIcon className="size-3.5" />
              <T>Project access</T>
              {summary.authorizedProjectCount > 0 ? (
                <span className="rounded bg-muted px-1 font-mono text-2xs tabular-nums">
                  {summary.authorizedProjectCount}
                </span>
              ) : null}
            </Button>
          ) : null}
          {canWrite && summary.retentionPolicy ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowRetentionDialog(true)}
            >
              <ClockIcon className="size-3.5" />
              <T>Retention</T>
            </Button>
          ) : null}
          {inBase && canManageRows && activeTable && activeTable.rowCount > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!tablesSynced}
              onClick={() => {
                setRowsState(null);
                setShowRows(true);
              }}
            >
              <Trash2Icon className="size-3.5" />
              {gt`Delete row`}
            </Button>
          ) : null}
          {canManageRows && activeTable && activeTable.rowCount > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canClear}
              onClick={() => setShowClearDialog(true)}
            >
              <EraserIcon className="size-3.5" />
              <T>Clear data</T>
            </Button>
          ) : null}
          {canDeleteDataset ? (
            <Button
              type="button"
              size="sm"
              variant="destructive-outline"
              onClick={() => setShowDeleteDialog(true)}
            >
              <Trash2Icon className="size-3.5" />
              <T>Delete dataset</T>
            </Button>
          ) : null}
        </div>
      ) : null}
    </WorkspacePageHeader>
  );
  const dialogs = (
    <>
      {environmentId && summary && showGrantsDialog ? (
        <BaseDialog
          environmentId={environmentId}
          target={{ kind: "appData", dataId }}
          tableId={initialTableId}
          close={() => setShowGrantsDialog(false)}
        />
      ) : null}

      {environmentId && summary && showRetentionDialog && summary.retentionPolicy ? (
        <AppDataRetentionDialog
          environmentId={environmentId}
          dataId={dataId}
          policy={summary.retentionPolicy}
          commands={backend ?? management}
          onClose={() => setShowRetentionDialog(false)}
          onApplied={() => {
            setPageOffset(0);
            setRefreshTick((tick) => tick + 1);
          }}
        />
      ) : null}

      {showClearDialog && activeTable ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open && !clearingRows) setShowClearDialog(false);
          }}
        >
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {gt`Clear all rows in "${{ table: tableLabel(activeTable.name) }}"?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                <T>
                  All saved rows in this table will be deleted, while keeping the dataset and its
                  App connection intact.
                </T>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose
                disabled={clearingRows}
                render={<Button variant="outline" disabled={clearingRows} />}
              >
                <T>Cancel</T>
              </AlertDialogClose>
              <Button
                variant="destructive"
                disabled={clearingRows || !canClear}
                onClick={() => void handleClearActiveTable()}
              >
                {clearingRows ? <Spinner size="sm" /> : null}
                <T>Clear rows</T>
              </Button>
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      ) : null}

      {environmentId && summary && showDeleteDialog ? (
        <AppDataDeleteDialog
          environmentId={environmentId}
          dataId={dataId}
          name={summary.name}
          visibleRowCount={(tablesSynced ? tables : summary.tables).reduce(
            (count, table) => (table.hidden ? count : count + table.rowCount),
            0,
          )}
          sizeBytes={summary.sizeBytes}
          authorizedProjectCount={summary.authorizedProjectCount}
          onDeleteDataset={(backend ?? management).deleteDataset}
          onClose={() => setShowDeleteDialog(false)}
          onDeleted={onBackToSpace}
        />
      ) : null}
    </>
  );

  function renderRows() {
    return (
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto px-5 py-5 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-5">
          {isNotFound ? (
            <section className="mx-auto flex max-w-sm flex-col items-center justify-center gap-3 py-20 text-center">
              <span className="grid size-9 place-items-center rounded-md bg-muted text-muted-foreground">
                <DatabaseIcon className="size-4" />
              </span>
              <h2 className="text-base font-semibold text-foreground">
                <T>Dataset unavailable</T>
              </h2>
              <p className="text-xs text-muted-foreground">
                <T>This App dataset has been deleted or is no longer available.</T>
              </p>
              <Button type="button" size="sm" variant="outline" onClick={onBackToSpace}>
                <T>Back to Space</T>
              </Button>
            </section>
          ) : status === "failed" ? (
            <p role="alert" className="py-20 text-center text-sm text-muted-foreground">
              {gt`Could not verify access. Try again when connected.`}
            </p>
          ) : !summary ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"
            >
              <Spinner size="sm" />
              {status === "retrying" ? gt`Reconnecting…` : <T>Loading dataset…</T>}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {visibleTables.length > 1 ? (
                    <div role="tablist" className="flex flex-wrap items-center gap-1">
                      {visibleTables.map((table) => {
                        const selected = activeTable?.name === table.name;
                        return (
                          <button
                            key={table.name}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            onClick={() => {
                              setSelectedTableName(table.name);
                              setPageOffset(0);
                            }}
                            className={cn(
                              "inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                              selected
                                ? "bg-muted text-foreground"
                                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                            )}
                          >
                            <span>{tableLabel(table.name)}</span>
                            <span className="font-mono text-2xs tabular-nums text-muted-foreground">
                              {table.rowCount}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : activeTable ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {tableLabel(activeTable.name)}
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {gt`${plural(
                          { count: activeTable.rowCount },
                          {
                            one: part`${{ count: activeTable.rowCount }} row`,
                            other: part`${{ count: activeTable.rowCount }} rows`,
                          },
                        )}`}
                      </span>
                    </div>
                  ) : null}
                </div>

                {activeTable ? (
                  <div className="relative flex items-center">
                    <SearchIcon
                      aria-hidden
                      className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                    />
                    <input
                      type="search"
                      value={queryText}
                      onChange={(event) => setQueryText(event.target.value)}
                      aria-label={gt`Filter rows`}
                      placeholder={gt`Filter rows`}
                      className="h-7.5 w-48 rounded-lg border border-input bg-background pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:ring-inset sm:w-64"
                    />
                    {queryText ? (
                      <button
                        type="button"
                        aria-label={gt`Clear search`}
                        onClick={() => setQueryText("")}
                        className="absolute right-1.5 inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground"
                      >
                        <XIcon className="size-3" />
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {tablesLoading ? (
                <div className="flex items-center justify-center gap-2 py-16 text-xs text-muted-foreground">
                  <Spinner size="sm" />
                  <T>Loading tables…</T>
                </div>
              ) : tableReadFailed || rowsError ? (
                <div className="flex flex-col items-center gap-3 py-12 text-center text-xs">
                  <p role="alert" className="text-destructive-foreground">
                    {tableReadFailed
                      ? gt`Could not verify access. Try again when connected.`
                      : rowsError}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRefreshTick((tick) => tick + 1)}
                  >
                    <T>Try again</T>
                  </Button>
                </div>
              ) : !activeTable ? (
                <section className="mx-auto flex max-w-sm flex-col items-center justify-center gap-2 py-16 text-center">
                  <span className="grid size-9 place-items-center rounded-md bg-muted text-muted-foreground">
                    <DatabaseIcon className="size-4" />
                  </span>
                  <h2 className="text-base font-semibold text-foreground">
                    <T>No visible tables yet</T>
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    <T>Records saved by the App will appear here.</T>
                  </p>
                </section>
              ) : rowsLoading && !rowsResult ? (
                <div className="flex items-center justify-center gap-2 py-16 text-xs text-muted-foreground">
                  <Spinner size="sm" />
                  <T>Loading rows…</T>
                </div>
              ) : filteredRows.length === 0 ? (
                <div className="flex flex-col gap-3">
                  <div className="py-16 text-center text-xs text-muted-foreground">
                    {normalizedSearch ? (
                      <T>No rows match your filter.</T>
                    ) : (
                      <T>No rows in this table yet.</T>
                    )}
                  </div>
                  {pageOffset > 0 || rowsResult?.hasMore ? (
                    <div className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={pageOffset === 0 || rowsLoading}
                        onClick={() => setPageOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                      >
                        <T>Previous</T>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!rowsResult?.hasMore || rowsLoading}
                        onClick={() => setPageOffset((prev) => prev + PAGE_SIZE)}
                      >
                        <T>Next</T>
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="bg-muted/50 text-muted-foreground">
                          {displayColumns.map((column) => (
                            <th
                              key={column}
                              className="max-w-64 truncate px-3 py-2 font-medium whitespace-nowrap"
                            >
                              {column}
                            </th>
                          ))}
                          {canManageRows ? (
                            <th className="sticky right-0 w-10 bg-muted/95 px-2 py-2 backdrop-blur-xs" />
                          ) : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {filteredRows.map((row) => {
                          const rowKey = stableRowKey(activeTable, row, pageOffset, seenRowKeys);
                          const canDeleteThisRow =
                            canManageRows && buildRowDeleteStatement(activeTable, row) !== null;
                          return (
                            <tr key={rowKey} className="transition-colors hover:bg-muted/35">
                              {displayColumns.map((column) => {
                                const value = row[column];
                                const safeUrl = parseSafeExternalUrl(value);
                                return (
                                  <td
                                    key={column}
                                    className={cn(
                                      "px-3 py-2 align-top text-foreground",
                                      safeUrl ? "max-w-52" : "max-w-xs",
                                    )}
                                  >
                                    {value === null || value === undefined ? (
                                      <span className="text-muted-foreground/60">-</span>
                                    ) : safeUrl ? (
                                      <a
                                        href={safeUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex max-w-full items-center gap-1 truncate text-info-foreground underline-offset-2 hover:underline"
                                      >
                                        <span className="truncate">{safeUrl}</span>
                                        <ExternalLinkIcon className="size-3 shrink-0" />
                                      </a>
                                    ) : isIsoUtcTimestamp(value) ? (
                                      <span className="font-mono text-2xs whitespace-nowrap tabular-nums">
                                        {formatAppDataTimestamp(value, summary.timeZone, locale)}
                                      </span>
                                    ) : typeof value === "number" ? (
                                      <span className="font-mono tabular-nums">{value}</span>
                                    ) : (
                                      <span className="line-clamp-2 break-words">
                                        {String(value)}
                                      </span>
                                    )}
                                  </td>
                                );
                              })}
                              {canManageRows ? (
                                <td className="sticky right-0 bg-background/95 px-2 py-1.5 text-right align-top backdrop-blur-xs">
                                  {canDeleteThisRow ? (
                                    <Button
                                      type="button"
                                      size="icon-xs"
                                      variant="ghost-muted"
                                      disabled={!canMutateActiveRows}
                                      aria-label={gt`Delete row`}
                                      onClick={() => void handleDeleteRow(row)}
                                    >
                                      <Trash2Icon className="size-3.5" />
                                    </Button>
                                  ) : null}
                                </td>
                              ) : null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {pageOffset > 0 || rowsResult?.hasMore ? (
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="tabular-nums">
                        {gt`Showing ${{ start: pageOffset + 1 }}–${{ end: pageOffset + allRows.length }}`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={pageOffset === 0 || rowsLoading}
                          onClick={() => setPageOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                        >
                          <T>Previous</T>
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={!rowsResult?.hasMore || rowsLoading}
                          onClick={() => setPageOffset((prev) => prev + PAGE_SIZE)}
                        >
                          <T>Next</T>
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  if (inBase)
    return (
      <>
        {header}
        {status === "failed" ? (
          <p
            role="alert"
            className="px-4 py-2 text-sm"
          >{gt`Could not verify access. Try again when connected.`}</p>
        ) : null}
        {tableReadFailed ? (
          <Button variant="ghost" onClick={() => setRefreshTick((t) => t + 1)}>
            <T>Try again</T>
          </Button>
        ) : null}
        {removingRows && activeTable && (
          <Dialog open onOpenChange={setShowRows}>
            <DialogPopup className="max-h-[85dvh] max-w-5xl">
              <DialogHeader>
                <DialogTitle>
                  {gt`Delete row`} · {tableLabel(activeTable.name)}
                </DialogTitle>
              </DialogHeader>
              {renderRows()}
            </DialogPopup>
          </Dialog>
        )}
        {dialogs}
      </>
    );
  return (
    <SidebarInset>
      {header}
      {renderRows()}
      {dialogs}
    </SidebarInset>
  );
}
