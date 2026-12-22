/**
 * [INPUT]: The active App, selected Base table or unresolved target, host catalog, thread shells, write permission, durable tableId inputs, and mobile Base header state.
 * [OUTPUT]: Pin decisions, unified single-bar Base navigation chrome state, durable Base tableId resolution, and mobile Base side-thread resolution.
 * [POS]: Pure route-bar logic shared by AppRouteScreen and its unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_APP_ID,
  baseTableRoute,
  type AppSummary,
  type BaseHeader,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

export function resolveAppShortcutPin(
  app: AppSummary | null,
  table: string | undefined,
  allowed: boolean,
  apps: ReadonlyArray<AppSummary> | null,
) {
  if (!allowed || !app || (app.builtIn && !apps)) return null;
  const catalogEntry = apps?.find(
    ({ appId, projectId }) => appId === app.appId && projectId === app.projectId,
  );
  const pinned = table
    ? catalogEntry?.baseTablePins?.includes(table) === true
    : (catalogEntry?.pinned ?? app.pinned);
  return {
    pinned,
    input: {
      projectId: app.projectId,
      appId: app.appId,
      pinned: !pinned,
      ...(table ? { route: baseTableRoute(table) } : {}),
    },
  };
}

export function resolveBaseAppBarState(input: {
  readonly appName: string | undefined;
  readonly fallbackTitle: string;
  readonly activeTable: string | undefined;
  readonly unresolvedTarget?: boolean | undefined;
  readonly header: BaseHeader;
  readonly visitedTableList: boolean;
}) {
  const { appName, fallbackTitle, activeTable, unresolvedTarget, header, visitedTableList } = input;
  const hasTableHeader = Boolean(
    header.narrow === true && (header.title !== undefined || header.hasOverlay !== undefined),
  );
  const useMergedBar = Boolean(activeTable && hasTableHeader);
  const pendingOrNarrowTable = Boolean(activeTable && header.narrow !== false);
  const canReturnToTableList = Boolean(useMergedBar && visitedTableList);
  return {
    useMergedBar,
    title: pendingOrNarrowTable ? header.title || activeTable! : (appName ?? fallbackTitle),
    subtitle: useMergedBar ? header.subtitle : undefined,
    canReturnToTableList,
    interceptsBack: Boolean(canReturnToTableList || (useMergedBar && header.hasOverlay)),
    showsSearchButton: useMergedBar,
    usesNativeSearch: Boolean(useMergedBar && header.supportsNativeSearch),
    showsMoreButton: useMergedBar,
    usesNativeMore: Boolean(useMergedBar && header.supportsNativeMenu),
    showsPinButton: !pendingOrNarrowTable && !unresolvedTarget,
  };
}

function baseTableNameKey(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/**
 * Resolves the durable `tableId` for the currently active Base table while remaining backward-
 * compatible with legacy routes that omitted `tableId`, and clears stale IDs when navigating
 * to a different table or back to the table list.
 */
export function resolveActiveBaseTableId(input: {
  readonly isBase: boolean;
  readonly activeTable: string | undefined;
  readonly initialTable: string | undefined;
  readonly hasNavigatedRoute: boolean;
  readonly routeTableId?: string | undefined;
  readonly rememberedTable?:
    | { readonly tableName: string | undefined; readonly tableId: string }
    | null
    | undefined;
  readonly baseTables?:
    | ReadonlyArray<{ readonly name: string; readonly tableId?: string | undefined }>
    | undefined;
}): string | undefined {
  if (!input.isBase) return undefined;

  if (input.activeTable) {
    const activeKey = baseTableNameKey(input.activeTable);
    const catalogMatch = input.baseTables?.find(
      (entry) => baseTableNameKey(entry.name) === activeKey,
    );
    const catalogId = catalogMatch?.tableId?.trim();
    if (catalogId) return catalogId;

    if (
      input.rememberedTable?.tableName &&
      baseTableNameKey(input.rememberedTable.tableName) === activeKey
    ) {
      return input.rememberedTable.tableId;
    }

    if (input.initialTable && baseTableNameKey(input.initialTable) === activeKey) {
      const routeId = input.routeTableId?.trim();
      if (routeId) return routeId;
      if (input.rememberedTable && input.rememberedTable.tableName === undefined) {
        return input.rememberedTable.tableId;
      }
    }
    return undefined;
  }

  // Navigated back to the Base table list after opening: no specific table is active.
  if (input.hasNavigatedRoute) return undefined;

  return input.routeTableId?.trim() || input.rememberedTable?.tableId || undefined;
}

function isSettledShell(thread: Pick<EnvironmentThreadShell, "settledAt" | "settledOverride">) {
  return thread.settledAt !== null || thread.settledOverride === "settled";
}

function needsAttention(
  thread: Pick<
    EnvironmentThreadShell,
    "hasPendingApprovals" | "hasPendingUserInput" | "pendingSubagentRequest"
  >,
) {
  return (
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest !== null
  );
}

export function resolveMobileBaseSideThread(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tableName: string | undefined;
  readonly tableId?: string | undefined;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}): EnvironmentThreadShell | null {
  const { environmentId, projectId, tableName, tableId, threads } = input;
  if (!tableName) return null;
  const targetNameKey = baseTableNameKey(tableName);
  const matching = threads.filter((thread) => {
    if (thread.archivedAt !== null || thread.deletedAt !== null) return false;
    if (thread.environmentId !== environmentId || thread.projectId !== projectId) return false;
    if (thread.origin?.kind !== "app" || thread.origin.appId !== BOTTEGA_BASE_APP_ID) return false;
    const originTableId = thread.origin.baseTableId;
    if (originTableId) {
      return tableId !== undefined && tableId.length > 0 && originTableId === tableId;
    }
    return (
      thread.origin.baseTable !== undefined &&
      baseTableNameKey(thread.origin.baseTable) === targetNameKey
    );
  });
  if (matching.length === 0) return null;
  matching.sort((left, right) => {
    const leftSettled = isSettledShell(left) ? 1 : 0;
    const rightSettled = isSettledShell(right) ? 1 : 0;
    if (leftSettled !== rightSettled) return leftSettled - rightSettled;
    const leftAttention = needsAttention(left) ? 0 : 1;
    const rightAttention = needsAttention(right) ? 0 : 1;
    if (leftAttention !== rightAttention) return leftAttention - rightAttention;
    return right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id);
  });
  return matching[0] ?? null;
}
