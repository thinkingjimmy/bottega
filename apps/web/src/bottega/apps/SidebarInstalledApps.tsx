/**
 * [INPUT]: Connected environments installed Apps list, active route path, and mobile sidebar dismiss callback.
 * [OUTPUT]: Sidebar rows for pinned installed Apps across all readable connected computers with environment-scoped navigation and unpin actions.
 * [POS]: Mounted inside SidebarApps in AppsPage.tsx alongside Space, project Apps, and developer shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { AppWindowIcon, GlobeIcon } from "lucide-react";
import { useContext } from "react";
import { SidebarMenuItem } from "~/components/ui/sidebar";
import { AppActionsMenu, AppSidebarMenuItem, SidebarAppRow } from "./appNavigation";
import { installedAppsPin, runAppCommand } from "./appRpc";
import { useInstalledAppsCatalog } from "./useInstalledAppsCatalog";

export function SidebarInstalledApps({
  path,
  dismiss,
}: {
  readonly path: string;
  readonly dismiss: () => void;
}) {
  const registry = useContext(RegistryContext);
  const { entries, primaryEnvironmentId } = useInstalledAppsCatalog();
  const pinnedEntries = entries.filter((entry) => entry.app.pinned);

  if (pinnedEntries.length === 0) return null;

  return (
    <>
      {pinnedEntries.map(({ environmentId, environmentLabel, app }) => {
        const hrefPath = `/apps/installed/${app.installationId}`;
        const Icon = app.icon === "globe" ? GlobeIcon : AppWindowIcon;
        return (
          <SidebarMenuItem key={`${environmentId}:${app.installationId}`}>
            <SidebarAppRow
              actions={
                <AppActionsMenu name={app.name} align="start">
                  <AppSidebarMenuItem
                    added={app.pinned}
                    toggle={() =>
                      void runAppCommand(registry, installedAppsPin, {
                        environmentId,
                        input: { installationId: app.installationId, pinned: false },
                      }).catch(() => {})
                    }
                  />
                </AppActionsMenu>
              }
              isActive={path === hrefPath}
              onClick={dismiss}
              render={
                <Link
                  to="/apps/installed/$installationId"
                  params={{ installationId: app.installationId }}
                  search={
                    primaryEnvironmentId && environmentId !== primaryEnvironmentId
                      ? { environmentId }
                      : {}
                  }
                  activeOptions={{ exact: true }}
                />
              }
            >
              <Icon />
              <span>{environmentLabel ? `${app.name} (${environmentLabel})` : app.name}</span>
            </SidebarAppRow>
          </SidebarMenuItem>
        );
      })}
    </>
  );
}
