/**
 * [INPUT]: The active App, selected Base table, host catalog, write permission, and mobile Base header state.
 * [OUTPUT]: Pin decisions and unified single-bar Base navigation chrome state.
 * [POS]: Pure route-bar logic shared by AppRouteScreen and its unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import { baseTableRoute, type AppSummary, type BaseHeader } from "@t3tools/contracts";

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
  readonly header: BaseHeader;
  readonly visitedTableList: boolean;
}) {
  const { appName, fallbackTitle, activeTable, header, visitedTableList } = input;
  const useMergedBar = Boolean(activeTable && header.narrow);
  const canReturnToTableList = Boolean(useMergedBar && visitedTableList);
  return {
    useMergedBar,
    title: useMergedBar ? header.title || activeTable! : (appName ?? fallbackTitle),
    subtitle: useMergedBar ? header.subtitle : undefined,
    canReturnToTableList,
    interceptsBack: Boolean(canReturnToTableList || (useMergedBar && header.hasOverlay)),
    showsMoreButton: useMergedBar,
  };
}
