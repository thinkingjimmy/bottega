/**
 * [INPUT]: Connected environments installed Apps list, active route path, and mobile sidebar dismiss callback.
 * [OUTPUT]: Sidebar rows for pinned installed Apps across all readable connected computers with environment-scoped navigation and unpin actions.
 * [POS]: Mounted inside SidebarApps in AppsPage.tsx alongside Space, project Apps, and developer shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { Link, useLocation } from "@tanstack/react-router";
import { useContext } from "react";
import { AppIcon } from "./AppIcon";
import { isElectron } from "~/env";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";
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
  const { entries, primaryEnvironmentId, projectEntries } = useInstalledAppsCatalog();
  const pinnedEntries = entries.filter((entry) => entry.app.pinned);

  const projects = projectEntries.flatMap(({ app, environmentId }) =>
    app.bindings.filter((b) => b.canRead).map((binding) => ({ binding, app, environmentId })),
  );
  if (pinnedEntries.length === 0 && !projects.length) return null;

  return (
    <>
      {isElectron
        ? projects.map(({ app, environmentId, binding }) => (
            <SidebarMenuItem key={JSON.stringify([environmentId, binding.bindingId])}>
              <ProjectAppLink
                icon={app.icon}
                installationId={app.installationId}
                environmentId={environmentId}
                bindingId={binding.bindingId}
                label={app.name + " · " + binding.projectName}
              />
            </SidebarMenuItem>
          ))
        : null}
      {pinnedEntries.map(({ environmentId, environmentLabel, app }) => {
        const hrefPath = `/apps/installed/${app.installationId}`;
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
              <AppIcon icon={app.icon} />
              <span>{environmentLabel ? `${app.name} (${environmentLabel})` : app.name}</span>
            </SidebarAppRow>
          </SidebarMenuItem>
        );
      })}
    </>
  );
}

type Entry = ReturnType<typeof useInstalledAppsCatalog>["projectEntries"][number];
function ProjectAppLink({
  icon,
  installationId,
  environmentId,
  bindingId,
  label,
}: {
  icon: string | undefined;
  installationId: string;
  environmentId: Entry["environmentId"];
  bindingId: string;
  label: string;
}) {
  const active = useLocation({
    select: ({ pathname, search }) =>
      pathname === "/apps/installed/" + installationId &&
      search.environmentId === environmentId &&
      search.bindingId === bindingId,
  });
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (
    <SidebarAppRow
      actions={null}
      isActive={active}
      onClick={() => {
        if (isMobile) setOpenMobile(false);
      }}
      render={
        <Link
          to="/apps/installed/$installationId"
          params={{ installationId }}
          search={{ environmentId, bindingId }}
          activeOptions={{ exact: true }}
        />
      }
    >
      <AppIcon icon={icon} />
      <span className="truncate" dir="auto">
        {label}
      </span>
    </SidebarAppRow>
  );
}

export function ProjectFolderApps({ group }: { readonly group: SidebarProjectSnapshot }) {
  const { projectEntries } = useInstalledAppsCatalog();
  return (
    <>
      {projectEntries.flatMap(({ app, environmentId }) =>
        app.bindings.flatMap((binding) => {
          if (
            !binding.canRead ||
            !group.memberProjectRefs.some(
              (r) => r.environmentId === environmentId && r.projectId === binding.projectId,
            )
          )
            return [];
          return [
            <SidebarMenuItem
              key={JSON.stringify([environmentId, binding.bindingId])}
              className="ms-4"
            >
              <ProjectAppLink
                environmentId={environmentId}
                icon={app.icon}
                installationId={app.installationId}
                bindingId={binding.bindingId}
                label={
                  group.memberProjectRefs.length > 1
                    ? app.name + " · " + binding.projectName
                    : app.name
                }
              />
            </SidebarMenuItem>,
          ];
        }),
      )}
    </>
  );
}
