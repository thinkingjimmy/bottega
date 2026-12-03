/**
 * [INPUT]: The active App, selected Base table, host catalog, and write permission.
 * [OUTPUT]: The pin action for the active project, when available.
 * [POS]: Pin decisions used by the App route bar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { baseTableRoute, type AppSummary } from "@t3tools/contracts";

export function resolveAppShortcutPin(
  app: AppSummary | null,
  table: string | undefined,
  allowed: boolean,
  apps: ReadonlyArray<AppSummary> | null,
) {
  if (!allowed || !app || (app.builtIn && (!table || !apps))) return null;
  const pinned = table
    ? apps
        ?.find(({ appId, projectId }) => appId === app.appId && projectId === app.projectId)
        ?.baseTablePins?.includes(table) === true
    : app.pinned;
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
