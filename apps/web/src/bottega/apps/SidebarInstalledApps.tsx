/**
 * [INPUT]: Connected primary environment installed Apps list, active route path, and mobile sidebar dismiss callback.
 * [OUTPUT]: Sidebar rows for pinned installed Apps with one entry per installation and unpin action.
 * [POS]: Mounted inside SidebarApps in AppsPage.tsx alongside Space, project Apps, and developer shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { InstalledAppSummary } from "@t3tools/contracts/bottega";
import { Link } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { AppWindowIcon, GlobeIcon } from "lucide-react";
import { useContext } from "react";
import { SidebarMenuItem } from "~/components/ui/sidebar";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { AppActionsMenu, AppSidebarMenuItem, SidebarAppRow } from "./appNavigation";
import { installedAppsList, installedAppsPin, runAppCommand } from "./appRpc";

const IDLE_INSTALLED_LIST = Atom.make<
  AsyncResult.AsyncResult<{ readonly apps: readonly InstalledAppSummary[] }, unknown>
>(AsyncResult.initial());

export function SidebarInstalledApps({
  path,
  dismiss,
}: {
  readonly path: string;
  readonly dismiss: () => void;
}) {
  const registry = useContext(RegistryContext);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const queryAtom = primaryEnvironmentId
    ? installedAppsList({ environmentId: primaryEnvironmentId, input: {} })
    : IDLE_INSTALLED_LIST;
  const result = useAtomValue(queryAtom);
  const pinnedApps = AsyncResult.isSuccess(result)
    ? result.value.apps.filter((app) => app.pinned)
    : [];

  if (!primaryEnvironmentId || pinnedApps.length === 0) return null;

  return (
    <>
      {pinnedApps.map((app) => {
        const hrefPath = `/apps/installed/${app.installationId}`;
        const Icon = app.icon === "globe" ? GlobeIcon : AppWindowIcon;
        return (
          <SidebarMenuItem key={app.installationId}>
            <SidebarAppRow
              actions={
                <AppActionsMenu name={app.name} align="start">
                  <AppSidebarMenuItem
                    added={app.pinned}
                    toggle={() =>
                      void runAppCommand(registry, installedAppsPin, {
                        environmentId: primaryEnvironmentId,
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
                  activeOptions={{ exact: true }}
                />
              }
            >
              <Icon />
              <span>{app.name}</span>
            </SidebarAppRow>
          </SidebarMenuItem>
        );
      })}
    </>
  );
}
