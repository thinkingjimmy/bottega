/**
 * [INPUT]: The selected App, optional Base table, and current project catalog.
 * [OUTPUT]: The selected sidebar pin state and the command that toggles it.
 * [POS]: Pin decisions shared by the App and Base directory controls.
 * [PROTOCOL]: Update this header when making changes.
 */

import { baseTableRoute, type AppSummary } from "@t3tools/contracts/bottega";

export function resolveEmbedOrigin(
  location: Pick<Location, "protocol" | "origin"> | undefined = typeof window !== "undefined"
    ? window.location
    : undefined,
): string | undefined {
  if (!location) return undefined;
  return location.protocol === "http:" || location.protocol === "https:"
    ? location.origin
    : undefined;
}

export function appSidebarPin(
  app: AppSummary,
  table: string | undefined,
  projectApps: ReadonlyArray<AppSummary> | null,
) {
  const baseApp = projectApps?.find((item) => item.appId === app.appId) ?? app;
  const added = table ? (baseApp.baseTablePins?.includes(table) ?? false) : app.pinned;
  return {
    added,
    input: {
      projectId: app.projectId,
      appId: app.appId,
      pinned: !added,
      ...(table ? { route: baseTableRoute(table) } : {}),
    },
  };
}
