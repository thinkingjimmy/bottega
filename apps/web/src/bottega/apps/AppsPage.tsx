/**
 * [INPUT]: Connected environments, their App summaries and task threads, and developer App pins.
 * [OUTPUT]: Sidebar entries for added Apps, Base tables, and App task conversations.
 * [POS]: Bottega's App discovery surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  AuthOrchestrationReadScope,
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  type AppSummary,
  type EnvironmentId,
} from "@t3tools/contracts";
import { Link, useLocation } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { AppWindow } from "lucide-react";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../../components/ui/sidebar";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { useEnvironmentsWithScope } from "../../state/session";
import { useQuietThreadShells } from "../../state/entities";
import { SidebarDeveloperApps } from "../directory/SidebarDeveloperApps";
import { AppMenu, SidebarAppRow } from "./appNavigation";
import { SidebarGridIcon } from "../sidebar/SidebarRowIcons";
import { appList } from "./appRpc";

export const listedApps = environmentAtomList("bottega:sidebar:apps", (environmentId) =>
  appList({ environmentId, input: {} }),
);

const appLink = (app: AppSummary, environmentId?: EnvironmentId) =>
  ({
    to: "/apps/$projectId/$appId",
    params: { projectId: app.projectId, appId: app.appId },
    ...(environmentId === undefined ? {} : { search: { environmentId } }),
  }) as const;

function appKey(projectId: string, appId: string) {
  return JSON.stringify([projectId, appId]);
}

export function SidebarApps() {
  const gt = useGT();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const connectedEnvironments = useConnectedEnvironmentIds();
  const tasks = useQuietThreadShells();
  const { isMobile, setOpenMobile } = useSidebar();
  const { path, environmentId, route } = useLocation({
    select: ({ pathname, search }) => ({
      path: pathname,
      environmentId: search.environmentId,
      route: search.route,
    }),
  });
  const tasksByEnvironment = new Map<EnvironmentId, EnvironmentThreadShell[]>();
  if (primaryEnvironmentId) tasksByEnvironment.set(primaryEnvironmentId, []);
  for (const id of connectedEnvironments) tasksByEnvironment.set(id, []);
  for (const thread of tasks) {
    if (thread.origin?.kind !== "app" || thread.archivedAt || thread.deletedAt) continue;
    const environmentTasks = tasksByEnvironment.get(thread.environmentId) ?? [];
    environmentTasks.push(thread);
    tasksByEnvironment.set(thread.environmentId, environmentTasks);
  }
  const environments = [...tasksByEnvironment].map(([environmentId, threads]) => ({
    environmentId,
    threads,
  }));
  const readable = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);
  const visible = environments.filter(({ environmentId }) => readable.has(environmentId));
  const result = useAtomValue(
    listedApps(environmentIdsKey(visible.map(({ environmentId }) => environmentId))),
  );
  const groups = visible.map((environment, index) => ({
    ...environment,
    apps: AsyncResult.getOrElse(result[index]!, () => []),
  }));
  const tableNames = new Map<string, number>();
  for (const { apps } of groups) {
    for (const app of apps) {
      for (const table of app.baseTablePins ?? []) {
        tableNames.set(table, (tableNames.get(table) ?? 0) + 1);
      }
    }
  }

  const dismiss = () => {
    if (isMobile) setOpenMobile(false);
  };
  // The thread sidebar's header places this menu under New thread.
  return (
    <SidebarMenu aria-label={gt`Apps`}>
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={path === "/apps" || path.startsWith("/apps/catalog/")}
          onClick={dismiss}
          render={<Link to="/apps" />}
        >
          <SidebarGridIcon />
          <span>
            <T>Apps</T>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      {groups.map(({ environmentId: id, threads, apps }) => (
        <SidebarEnvironmentApps
          key={id}
          environmentId={id}
          isPrimary={id === primaryEnvironmentId}
          activePath={(environmentId ?? primaryEnvironmentId) === id ? path : undefined}
          activeTable={typeof route === "string" ? baseTableFromRoute(route) : undefined}
          threads={threads}
          apps={apps}
          tableNames={tableNames}
          dismiss={dismiss}
        />
      ))}
      <SidebarDeveloperApps path={path} dismiss={dismiss} />
    </SidebarMenu>
  );
}

function SidebarEnvironmentApps({
  environmentId,
  isPrimary,
  activePath,
  activeTable,
  threads,
  apps,
  tableNames,
  dismiss,
}: {
  environmentId: EnvironmentId;
  isPrimary: boolean;
  activePath: string | undefined;
  activeTable: string | undefined;
  threads: ReadonlyArray<EnvironmentThreadShell>;
  apps: ReadonlyArray<AppSummary>;
  tableNames: ReadonlyMap<string, number>;
  dismiss: () => void;
}) {
  const taskGroups = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of threads) {
    if (!thread.origin || thread.projectId === null) continue;
    const key = appKey(thread.projectId, thread.origin.appId);
    const group = taskGroups.get(key) ?? [];
    group.push(thread);
    taskGroups.set(key, group);
  }

  return apps.map((app) => {
    if (app.appId === BOTTEGA_BASE_APP_ID) {
      return app.baseTablePins?.map((table) => {
        const route = baseTableRoute(table);
        const label = (tableNames.get(table) ?? 0) > 1 ? `${table} · ${app.projectName}` : table;
        const link = appLink(app, isPrimary ? undefined : environmentId);
        return (
          <SidebarMenuItem key={JSON.stringify([app.projectId, table])}>
            <SidebarAppRow
              actions={
                <AppMenu app={app} environmentId={environmentId} route={route} align="start" />
              }
              isActive={
                activePath === `/apps/${encodeURIComponent(app.projectId)}/${app.appId}` &&
                activeTable === table
              }
              onClick={dismiss}
              render={<Link {...link} search={{ ...link.search, route }} />}
            >
              <SidebarGridIcon table />
              <span>{label}</span>
            </SidebarAppRow>
          </SidebarMenuItem>
        );
      });
    }
    const key = appKey(app.projectId, app.appId);
    const tasks = taskGroups.get(key);
    if (!app.pinned && !tasks) return null;
    return (
      <SidebarMenuItem key={key}>
        <SidebarAppRow
          actions={<AppMenu app={app} environmentId={environmentId} align="start" />}
          isActive={activePath === `/apps/${encodeURIComponent(app.projectId)}/${app.appId}`}
          onClick={dismiss}
          render={
            <Link
              {...appLink(app, isPrimary ? undefined : environmentId)}
              activeOptions={{ exact: true }}
            />
          }
        >
          <AppWindow />
          <span>{app.name}</span>
        </SidebarAppRow>
        {tasks ? (
          <details
            data-app-thread-group={app.appId}
            className="ms-6 pb-1 text-xs text-muted-foreground"
          >
            <summary className="cursor-pointer px-1 py-1">
              <T>App conversations</T>
            </summary>
            <ul className="ps-1">
              {tasks.map((thread) => (
                <li key={thread.id}>
                  <Link
                    to="/$environmentId/$threadId"
                    params={{ environmentId, threadId: thread.id }}
                    onClick={dismiss}
                    className="block truncate rounded-sm px-2 py-1 hover:bg-accent"
                  >
                    {thread.title}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </SidebarMenuItem>
    );
  });
}
