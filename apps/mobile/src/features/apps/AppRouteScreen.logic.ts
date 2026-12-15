/**
 * [INPUT]: The active App, selected Base table or unresolved target, host catalog, write permission, and mobile Base header state.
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

export type AppRouteOrigin = "space" | "pinned";

export function resolveBaseAppBarState(input: {
  readonly appName: string | undefined;
  readonly fallbackTitle: string;
  readonly activeTable: string | undefined;
  readonly unresolvedTarget?: boolean | undefined;
  readonly header: BaseHeader;
  readonly visitedTableList: boolean;
  readonly openedFrom?: AppRouteOrigin | undefined;
}) {
  const {
    appName,
    fallbackTitle,
    activeTable,
    unresolvedTarget,
    header,
    visitedTableList,
    openedFrom,
  } = input;
  const hasTableHeader = Boolean(
    header.narrow === true && (header.title !== undefined || header.hasOverlay !== undefined),
  );
  const useMergedBar = Boolean(activeTable && hasTableHeader);
  const pendingOrNarrowTable = Boolean(activeTable && header.narrow !== false);
  const canReturnToTableList = Boolean(useMergedBar && visitedTableList);
  // Opening from Space returns to Space on Back; pinned shortcuts from Dock/Sidebar stay independent with no Back-to-Space chrome.
  const returnsToSpace = openedFrom === "space" && !canReturnToTableList;
  return {
    useMergedBar,
    title: pendingOrNarrowTable ? header.title || activeTable! : (appName ?? fallbackTitle),
    subtitle: useMergedBar ? header.subtitle : undefined,
    canReturnToTableList,
    returnsToSpace,
    interceptsBack: Boolean(canReturnToTableList || (useMergedBar && header.hasOverlay)),
    showsSearchButton: useMergedBar,
    usesNativeSearch: Boolean(useMergedBar && header.supportsNativeSearch),
    showsMoreButton: useMergedBar,
    showsPinButton: !pendingOrNarrowTable && !unresolvedTarget,
  };
}
