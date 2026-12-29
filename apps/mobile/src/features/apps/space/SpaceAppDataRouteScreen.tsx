/**
 * [INPUT]: Route params (environmentId, dataId, optional title/installedAppName/dataUnavailable) and protected management operations.
 * [OUTPUT]: Native React Native built-in Space dataset viewer displaying visible tables, row search, pagination, safe external links, and row/dataset deletion without running external package code.
 * [POS]: Registered as `BottegaAppData` in Stack.tsx; serves both Space appData entries and Mobile non-Desktop fallback for installed Apps.
 * [PROTOCOL]: Update this header when making changes.
 */

import { xTableLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useAtomValue } from "@effect/atom-react";
import { managementStatus } from "@t3tools/client-runtime/bottega/base-management";
import { type StaticScreenProps, useNavigation } from "@react-navigation/native";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataId,
  BaseViewScope,
  ProjectDbQueryResult,
  ProjectDbTablesResult,
} from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { part, plural, useMessages, useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, type TextInputInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { SearchField } from "../../../components/ui/SearchField";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { useHardwareBack } from "../../../lib/backHandler";
import { useEnvironmentSessionId } from "../../../state/session";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { MobileRetention } from "./MobileRetention";
import { BaseAction, NativeBasePage } from "../baseAccess/NativeBasePage";
import { mobileApps } from "../mobileApps";
import { SettingsAppBar } from "../settings/SettingsAppBar";
import {
  buildMobileAppDataSelectSql,
  buildMobileRowDeleteStatement,
  filterMobileAppDataRows,
  formatMobileAppDataBytes,
  formatMobileAppDataTimestamp,
  isMobileIsoUtcTimestamp,
  MOBILE_SYNTHETIC_ROWID_COLUMN,
  parseSafeMobileExternalUrl,
  selectVisibleAppDataTables,
  totalVisibleRows,
  quoteMobileSqlIdent,
} from "./mobileAppData.logic";
import {
  deleteSpaceAppData,
  execSpaceAppDataSql,
  loadSpaceAppDataTables,
  management,
  querySpaceAppDataRows,
} from "./spaceAdapter";

const MOBILE_PAGE_SIZE = 50;

export type SpaceAppDataRouteParams = (
  | { dataId: AppDataId; projectId?: never }
  | { projectId: ProjectId; dataId?: never }
) & {
  readonly environmentId: EnvironmentId;
  readonly initialPermissions?: boolean;
  readonly tableId?: string | undefined;
  readonly result?: BaseViewScope;
  readonly title?: string | undefined;
  readonly installedAppName?: string | undefined;
  readonly dataUnavailable?: boolean | undefined;
};

interface TablesState {
  readonly key: string;
  readonly datasetKey: string;
  readonly tables: ProjectDbTablesResult;
  readonly ok: boolean;
}

interface RowsState {
  readonly key: string;
  readonly datasetKey: string;
  readonly tableName: string;
  readonly result: ProjectDbQueryResult | null;
  readonly error: string | null;
}

export function SpaceAppDataRouteScreen(props: StaticScreenProps<SpaceAppDataRouteParams>) {
  const { environmentId, projectId, dataId, tableId, result, initialPermissions } =
    props.route.params;
  const session = useEnvironmentSessionId(environmentId);
  return (
    <AppDataPage
      key={JSON.stringify([
        session,
        environmentId,
        projectId,
        dataId,
        tableId,
        result,
        initialPermissions,
      ])}
      {...props}
    />
  );
}

function AppDataPage(props: StaticScreenProps<SpaceAppDataRouteParams>) {
  const [view, setView] = useState({ managing: false, tableId: props.route.params.tableId });
  if (props.route.params.dataId && (view.managing || props.route.params.dataUnavailable))
    return (
      <ManageAppData
        {...props}
        dataId={props.route.params.dataId}
        tableId={view.tableId}
        onDone={view.managing ? () => setView({ ...view, managing: false }) : undefined}
      />
    );
  return (
    <NativeBasePage
      {...props.route.params}
      initialChoice={view.tableId}
      manage={(tableId) => setView({ managing: true, tableId })}
    />
  );
}
function ManageAppData({
  route,
  onDone,
  tableId,
  dataId,
}: StaticScreenProps<SpaceAppDataRouteParams> & {
  dataId: AppDataId;
  tableId: string | undefined;
  onDone?: (() => void) | undefined;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const selectWorkspaceTab = useSelectWorkspaceTab();
  useHardwareBack(!!onDone, () => {
    onDone?.();
    return true;
  });
  const insets = useSafeAreaInsets();
  const top = useBarOverlap();

  const { environmentId, title, installedAppName, dataUnavailable } = route.params;
  const datasetKey = `${environmentId}:${dataId}`;

  const summaryResult = useAtomValue(management.summaryAtom(environmentId, dataId));
  const canWrite = useAtomValue(mobileApps.appDataExec.permissionAtom(environmentId));
  const canDeleteDataset = useAtomValue(mobileApps.appDataDelete.permissionAtom(environmentId));

  const status = managementStatus(summaryResult);
  const isUnavailable = dataUnavailable === true || status === "missing";
  const summary =
    !isUnavailable && AsyncResult.isSuccess(summaryResult) ? summaryResult.value : null;
  const tableMessage = useMessages();
  const tableLabel = (name: string) =>
    summary?.appId === "x-reader" ? xTableLabel(name, tableMessage) : name;

  const [tablesState, setTablesState] = useState<TablesState | null>(null);
  const [selectedTableName, setSelectedTableName] = useState<string | null>(null);
  const [pageOffset, setPageOffset] = useState(0);
  const [queryText, setQueryText] = useState("");
  const [rowsState, setRowsState] = useState<RowsState | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [mutating, setMutating] = useState(false);
  const searchInputRef = useRef<TextInputInstance>(null);

  const changeKey = summary?.dataVersion;
  const tablesLoadKey = summary
    ? JSON.stringify([environmentId, dataId, changeKey, refreshTick])
    : null;
  const tablesForDataset = tablesState?.datasetKey === datasetKey ? tablesState : null;
  const tablesSynced =
    tablesLoadKey !== null && tablesForDataset?.key === tablesLoadKey && tablesForDataset.ok;
  const tables = tablesLoadKey !== null ? (tablesForDataset?.tables ?? []) : [];
  const tableReadFailed = tablesForDataset?.ok === false && tablesForDataset.key === tablesLoadKey;
  const tablesLoading = tablesLoadKey !== null && !tablesForDataset?.ok && !tableReadFailed;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loads visible table schemas from the host when opening or receiving change events.
  useEffect(() => {
    if (!tablesLoadKey) return;
    const controller = new AbortController();
    void loadSpaceAppDataTables(environmentId, dataId, controller.signal).then((response) => {
      if (controller.signal.aborted) return;
      if (response.ok) {
        setTablesState({ key: tablesLoadKey, datasetKey, tables: response.value, ok: true });
      } else {
        setTablesState((prev) => ({
          key: tablesLoadKey,
          datasetKey,
          tables: prev?.datasetKey === datasetKey ? prev.tables : [],
          ok: false,
        }));
      }
    });
    return () => {
      controller.abort();
    };
  }, [dataId, datasetKey, environmentId, tablesLoadKey]);

  const visibleTables = selectVisibleAppDataTables(tables, tableId);
  const activeTable =
    visibleTables.find((table) => table.name === selectedTableName) ?? visibleTables[0] ?? null;
  const activeTableName = activeTable?.name ?? null;

  const preferredOrderColumn =
    summary?.retentionPolicy && activeTableName === summary.retentionPolicy.table
      ? summary.retentionPolicy.timeColumn
      : null;
  const selectSql = activeTable
    ? buildMobileAppDataSelectSql(activeTable, preferredOrderColumn)
    : null;
  const rowsLoadKey =
    selectSql && activeTableName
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

  // Never keep rows from a previous table while a newly selected table query is still in flight.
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
  const canMutateActiveRows = canWrite && tablesSynced && rowsSynced && !mutating;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Queries the active visible table when selection, pagination, or live data changes.
  useEffect(() => {
    if (!rowsLoadKey || !selectSql || !activeTableName) return;
    const controller = new AbortController();
    void querySpaceAppDataRows(
      environmentId,
      {
        dataId,
        sql: selectSql,
        params: [],
        limit: MOBILE_PAGE_SIZE,
        offset: pageOffset,
      },
      controller.signal,
    ).then((response) => {
      if (controller.signal.aborted) return;
      if (response.ok) {
        setRowsState({
          key: rowsLoadKey,
          datasetKey,
          tableName: activeTableName,
          result: response.value,
          error: null,
        });
      } else {
        setRowsState({
          key: rowsLoadKey,
          datasetKey,
          tableName: activeTableName,
          result: null,
          error: response.message ?? gt`Could not load rows for this table.`,
        });
      }
    });
    return () => {
      controller.abort();
    };
  }, [activeTableName, dataId, datasetKey, environmentId, gt, pageOffset, rowsLoadKey, selectSql]);

  const displayColumns = activeTable
    ? activeTable.columns.map((column) => column.name)
    : Object.keys(rowsResult?.rows[0] ?? {}).filter(
        (column) => column !== MOBILE_SYNTHETIC_ROWID_COLUMN,
      );
  const allRows = rowsResult?.rows ?? [];
  const filteredRows = filterMobileAppDataRows(allRows, displayColumns, queryText);
  const headerTitle = summary?.name ?? title ?? gt`App dataset`;

  const confirmDeleteRow = (row: Readonly<Record<string, unknown>>) => {
    if (!activeTable || !canMutateActiveRows) return;
    const statement = buildMobileRowDeleteStatement(activeTable, row);
    if (!statement) return;
    void Dialog.confirm({
      title: gt`Delete row?`,
      message: gt`This record will be permanently removed from "${{ table: tableLabel(activeTable.name) }}".`,
      confirmText: gt`Delete`,
      destructive: true,
      onConfirm: () => {
        setMutating(true);
        void execSpaceAppDataSql(environmentId, {
          dataId,
          sql: statement.sql,
          params: statement.params,
          expectedChanges: 1,
        }).then((response) => {
          setMutating(false);
          if (!response.ok) {
            Dialog.alert(
              gt`Could not delete row`,
              response.message ?? gt`Please check the host connection and try again.`,
            );
            return;
          }
          if (allRows.length <= 1 && pageOffset > 0) {
            setPageOffset((prev) => Math.max(0, prev - MOBILE_PAGE_SIZE));
          }
          setRefreshTick((tick) => tick + 1);
        });
      },
    });
  };

  const confirmClearTable = () => {
    if (!activeTable || !canMutateActiveRows || !activeTable.rowCount) return;
    void Dialog.confirm({
      title: gt`Clear table?`,
      message: gt`Permanently remove all ${{ count: activeTable.rowCount }} rows from "${{ table: tableLabel(activeTable.name) }}"? The table will remain.`,
      confirmText: gt`Clear table`,
      destructive: true,
      onConfirm: () => {
        setMutating(true);
        void execSpaceAppDataSql(environmentId, {
          dataId,
          sql: "DELETE FROM " + quoteMobileSqlIdent(activeTable.name),
          params: [],
          expectedChanges: activeTable.rowCount,
        }).then((result) => {
          setMutating(false);
          if (!result.ok)
            Dialog.alert(
              gt`Could not clear table`,
              gt`Please check the host connection and try again.`,
            );
          else setPageOffset(0);
          setRefreshTick((t) => t + 1);
        });
      },
    });
  };

  const confirmDeleteDataset = () => {
    if (!summary || !canDeleteDataset || mutating) return;
    void Dialog.confirm({
      title: gt`Delete "${{ name: summary.name }}"?`,
      message: gt`This permanently deletes every table, including ${{ rows: totalVisibleRows(tablesSynced ? tables : summary.tables) }} visible rows (${{ size: formatMobileAppDataBytes(summary.sizeBytes) }}). All project access will be revoked.`,
      confirmText: gt`Delete dataset`,
      destructive: true,
      onConfirm: () => {
        setMutating(true);
        void deleteSpaceAppData(environmentId, dataId).then((response) => {
          setMutating(false);
          if (!response.ok) {
            Dialog.alert(
              gt`Could not delete dataset`,
              response.message ?? gt`Please check the host connection and try again.`,
            );
            return;
          }
          selectWorkspaceTab("space");
        });
      },
    });
  };

  return (
    <View className="flex-1 bg-screen" style={{ paddingTop: top }}>
      <SettingsAppBar
        title={headerTitle}
        guardBack={!!onDone}
        onBack={onDone ?? (() => navigation.goBack())}
      />

      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-4 px-4 pt-2"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 28, 40) }}
      >
        {installedAppName ? (
          <View className="rounded-2xl border border-border bg-subtle px-3.5 py-3">
            <AppText className="text-xs leading-[18px] text-foreground-muted">
              {gt`Viewing saved data for ${{ app: installedAppName }}. Interactive browser viewing and recording run on Bottega Desktop.`}
            </AppText>
          </View>
        ) : null}

        {isUnavailable ? (
          <View className="items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-10">
            <SymbolView
              name="internaldrive"
              size={28}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
            <AppText className="text-base font-t3-semibold text-foreground">
              {gt`Dataset unavailable`}
            </AppText>
            <AppText className="text-center text-xs leading-[18px] text-foreground-muted">
              {gt`This App dataset has been deleted or is no longer available on the host.`}
            </AppText>
          </View>
        ) : status === "failed" ? (
          <AppText
            accessibilityRole="alert"
            className="py-12 text-center text-xs text-foreground-muted"
          >
            {gt`Could not verify access. Try again when connected.`}
          </AppText>
        ) : !summary ? (
          <View className="items-center gap-2 py-12">
            <AppActivityIndicator />
            <AppText className="text-xs text-foreground-muted">
              {status === "retrying" ? gt`Reconnecting…` : gt`Loading dataset…`}
            </AppText>
          </View>
        ) : (
          <>
            {/* Summary metadata bar */}
            <View className="flex-row items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-3.5 py-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <AppText numberOfLines={1} className="text-sm font-t3-semibold text-foreground">
                  {summary.name}
                </AppText>
                <AppText className="text-xs text-foreground-muted">
                  {`${formatMobileAppDataBytes(summary.sizeBytes)} / ${formatMobileAppDataBytes(summary.quotaBytes)} · ${summary.timeZone}`}
                </AppText>
              </View>
              {canDeleteDataset ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Delete dataset`}
                  disabled={mutating}
                  onPress={confirmDeleteDataset}
                  className="rounded-lg border border-border px-2.5 py-1.5 active:opacity-70"
                >
                  <AppText className="text-xs font-t3-medium text-danger-foreground">{gt`Delete`}</AppText>
                </Pressable>
              ) : null}
            </View>

            {canWrite && summary.retentionPolicy ? (
              <MobileRetention
                key={datasetKey}
                environmentId={environmentId}
                dataId={dataId}
                policy={summary.retentionPolicy}
                busy={mutating}
                setBusy={setMutating}
                onApplied={() => {
                  setPageOffset(0);
                  setRefreshTick((n) => n + 1);
                }}
              />
            ) : null}

            {canWrite && activeTable && activeTable.rowCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                disabled={!canMutateActiveRows}
                onPress={confirmClearTable}
                className="self-start rounded-lg border border-border px-3 py-2 active:opacity-70"
              >
                <AppText className="text-xs font-t3-medium text-danger-foreground">{gt`Clear table`}</AppText>
              </Pressable>
            ) : null}
            {/* Visible tables selector */}
            {visibleTables.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
              >
                {visibleTables.map((table) => {
                  const selected = activeTableName === table.name;
                  return (
                    <Pressable
                      key={table.name}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setSelectedTableName(table.name);
                        setPageOffset(0);
                      }}
                      className={
                        selected
                          ? "flex-row items-center gap-1.5 rounded-full bg-foreground px-3 py-1.5"
                          : "flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5"
                      }
                    >
                      <AppText
                        className={
                          selected
                            ? "text-xs font-t3-semibold text-screen"
                            : "text-xs font-t3-medium text-foreground"
                        }
                      >
                        {tableLabel(table.name)}
                      </AppText>
                      <AppText
                        className={
                          selected
                            ? "text-[11px] text-screen opacity-80"
                            : "text-[11px] text-foreground-muted"
                        }
                      >
                        {table.rowCount}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {activeTable ? (
              <SearchField
                inputRef={searchInputRef}
                autoFocus={false}
                accessibilityLabel={gt`Filter rows`}
                clearAccessibilityLabel={gt`Clear search`}
                value={queryText}
                onChangeText={setQueryText}
                placeholder={gt`Filter rows`}
              />
            ) : null}

            {tablesLoading ? (
              <View className="items-center gap-2 py-10">
                <AppActivityIndicator />
                <AppText className="text-xs text-foreground-muted">{gt`Loading tables…`}</AppText>
              </View>
            ) : tableReadFailed || rowsError ? (
              <View className="gap-3 rounded-2xl border border-border bg-surface px-4 py-6">
                <AppText className="text-center text-xs text-danger-foreground">
                  {tableReadFailed
                    ? gt`Could not verify access. Try again when connected.`
                    : rowsError}
                </AppText>
                <BaseAction
                  label={gt`Try again`}
                  onPress={() => setRefreshTick((tick) => tick + 1)}
                />
              </View>
            ) : !activeTable ? (
              <View className="items-center gap-1.5 rounded-2xl border border-border bg-surface px-4 py-10">
                <AppText className="text-sm font-t3-semibold text-foreground">
                  {gt`No visible tables yet`}
                </AppText>
                <AppText className="text-center text-xs text-foreground-muted">
                  {gt`Records saved by the App will appear here.`}
                </AppText>
              </View>
            ) : rowsLoading && !rowsResult ? (
              <View className="items-center gap-2 py-10">
                <AppActivityIndicator />
                <AppText className="text-xs text-foreground-muted">{gt`Loading rows…`}</AppText>
              </View>
            ) : (
              <View className="gap-2.5">
                {filteredRows.length === 0 ? (
                  <View className="items-center rounded-2xl border border-border bg-surface px-4 py-10">
                    <AppText className="text-xs text-foreground-muted">
                      {queryText.trim()
                        ? gt`No rows match your filter.`
                        : gt`No rows in this table yet.`}
                    </AppText>
                  </View>
                ) : (
                  filteredRows.map((row, rowIndex) => {
                    const canDeleteRow =
                      canMutateActiveRows &&
                      buildMobileRowDeleteStatement(activeTable, row) !== null;
                    return (
                      <View
                        key={`${activeTable.name}:${pageOffset + rowIndex}`}
                        className="gap-2 rounded-2xl border border-border bg-surface p-3.5"
                      >
                        {displayColumns.map((column) => {
                          const value = row[column];
                          const safeUrl = parseSafeMobileExternalUrl(value);
                          return (
                            <View key={column} className="gap-0.5">
                              <AppText className="text-[11px] font-t3-medium text-foreground-muted">
                                {column}
                              </AppText>
                              {value === null || value === undefined ? (
                                <AppText className="text-xs text-foreground-muted">-</AppText>
                              ) : safeUrl ? (
                                <Pressable
                                  accessibilityRole="link"
                                  onPress={() => void Linking.openURL(safeUrl)}
                                  className="active:opacity-70"
                                >
                                  <AppText
                                    numberOfLines={2}
                                    className="text-xs text-accent underline"
                                  >
                                    {safeUrl}
                                  </AppText>
                                </Pressable>
                              ) : isMobileIsoUtcTimestamp(value) ? (
                                <AppText className="text-xs text-foreground">
                                  {formatMobileAppDataTimestamp(value, summary.timeZone)}
                                </AppText>
                              ) : (
                                <AppText numberOfLines={4} className="text-xs text-foreground">
                                  {String(value)}
                                </AppText>
                              )}
                            </View>
                          );
                        })}
                        {canDeleteRow ? (
                          <View className="flex-row justify-end border-t border-border pt-2">
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={gt`Delete row`}
                              onPress={() => confirmDeleteRow(row)}
                              className="active:opacity-70"
                            >
                              <AppText className="text-xs font-t3-medium text-danger-foreground">
                                {gt`Delete row`}
                              </AppText>
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                )}

                {pageOffset > 0 || rowsResult?.hasMore ? (
                  <View className="flex-row items-center justify-between pt-1">
                    <AppText className="text-xs text-foreground-muted">
                      {gt`${plural(
                        { count: allRows.length },
                        {
                          one: part`Showing ${{ count: allRows.length }} row`,
                          other: part`Showing ${{ count: allRows.length }} rows`,
                        },
                      )}`}
                    </AppText>
                    <View className="flex-row gap-2">
                      <Pressable
                        accessibilityRole="button"
                        disabled={pageOffset === 0 || rowsLoading}
                        onPress={() =>
                          setPageOffset((prev) => Math.max(0, prev - MOBILE_PAGE_SIZE))
                        }
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 active:opacity-70"
                      >
                        <AppText className="text-xs font-t3-medium text-foreground">
                          {gt`Previous`}
                        </AppText>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={!rowsResult?.hasMore || rowsLoading}
                        onPress={() => setPageOffset((prev) => prev + MOBILE_PAGE_SIZE)}
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 active:opacity-70"
                      >
                        <AppText className="text-xs font-t3-medium text-foreground">
                          {gt`Next`}
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </View>
            )}
          </>
        )}
      </ScreenScrollView>
    </View>
  );
}
