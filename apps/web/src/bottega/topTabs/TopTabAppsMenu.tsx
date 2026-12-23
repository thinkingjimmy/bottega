/**
 * [INPUT]: Connected environments, published Apps, pinned Base tables, and developer App pins.
 * [OUTPUT]: TopTabAppsMenu fixed launcher button for the top tab bar.
 * [POS]: Replaces the vertical sidebar's Apps section in the left fixed cluster of TopTabBar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
} from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useLocation, useNavigate } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T, useGT } from "gt-react";
import { AppWindow, CheckIcon } from "lucide-react";

import { IssueGlyph } from "~/components/issue/issuePresentation";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { listedApps } from "../apps/AppsPage";
import {
  baseTableSideThreadAttention,
  isBaseTableSideThread,
  type BaseTableAttentionState,
} from "../base/baseChatStore.logic";
import {
  DEVELOPER_APP_ENTRIES,
  developerAppLinks,
  useDirectorySidebarEntry,
  type DevEntry,
} from "../directory/directorySettings";
import { SidebarGridIcon } from "../sidebar/SidebarRowIcons";

function appKey(projectId: string, appId: string) {
  return JSON.stringify([projectId, appId]);
}

function DeveloperAppMenuItem({ entry, activePath }: { entry: DevEntry; activePath: string }) {
  const [added] = useDirectorySidebarEntry(entry);
  const navigate = useNavigate();
  const gt = useGT();
  if (!added || isHidden(entry)) return null;

  const pullRequests = entry === "pull-requests";
  const label = pullRequests
    ? gt`Pull requests`
    : gt({ context: "sidebar link to the list of issues" })`Issues`;
  const Icon = pullRequests ? PullRequestGlyph.pullRequest : IssueGlyph.issue;
  const link = developerAppLinks[entry];

  return (
    <MenuItem onClick={() => void navigate(link)}>
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {activePath === link.to ? (
        <CheckIcon aria-hidden className="ms-auto size-3.5 shrink-0 text-primary" />
      ) : null}
    </MenuItem>
  );
}

export function TopTabAppsMenu() {
  const gt = useGT();
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const connectedEnvironments = useConnectedEnvironmentIds();
  const tasks = useQuietThreadShells();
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
  const environments = [...tasksByEnvironment].map(([envId, threads]) => ({
    environmentId: envId,
    threads,
  }));
  const readable = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);
  const visible = environments.filter(({ environmentId: envId }) => readable.has(envId));
  const result = useAtomValue(
    listedApps(environmentIdsKey(visible.map(({ environmentId: envId }) => envId))),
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

  const activeTable = typeof route === "string" ? baseTableFromRoute(route) : undefined;
  const isAppsRoute =
    path === "/apps" ||
    path.startsWith("/apps/") ||
    path === "/pull-requests" ||
    path === "/issues";

  const pinnedEntries: Array<{
    key: string;
    label: string;
    isTable: boolean;
    isActive: boolean;
    attention?: BaseTableAttentionState;
    onSelect: () => void;
    appTasks?: ReadonlyArray<EnvironmentThreadShell>;
    envId: EnvironmentId;
  }> = [];

  for (const { environmentId: envId, threads, apps } of groups) {
    const isPrimary = envId === primaryEnvironmentId;
    const activePath = (environmentId ?? primaryEnvironmentId) === envId ? path : undefined;
    const taskGroups = new Map<string, EnvironmentThreadShell[]>();
    for (const thread of threads) {
      if (!thread.origin || thread.projectId === null) continue;
      if (thread.origin.appId === BOTTEGA_BASE_APP_ID) continue;
      const key = appKey(thread.projectId, thread.origin.appId);
      const list = taskGroups.get(key) ?? [];
      list.push(thread);
      taskGroups.set(key, list);
    }

    for (const app of apps) {
      if (app.appId === BOTTEGA_BASE_APP_ID) {
        for (const table of app.baseTablePins ?? []) {
          const tableRoute = baseTableRoute(table);
          const label = (tableNames.get(table) ?? 0) > 1 ? `${table} · ${app.projectName}` : table;
          const tableIdentity = { tableName: table, tableId: app.baseTablePinIds?.[table] };
          const attention = baseTableSideThreadAttention(
            threads.filter((thread) =>
              isBaseTableSideThread(thread, envId, app.projectId, tableIdentity),
            ),
          );
          pinnedEntries.push({
            key: `table:${envId}:${app.projectId}:${table}`,
            label,
            isTable: true,
            isActive:
              activePath === `/apps/${encodeURIComponent(app.projectId)}/${app.appId}` &&
              activeTable === table,
            ...(attention ? { attention } : {}),
            envId,
            onSelect: () =>
              void navigate({
                to: "/apps/$projectId/$appId",
                params: { projectId: app.projectId, appId: app.appId },
                search: {
                  ...(isPrimary ? {} : { environmentId: envId }),
                  route: tableRoute,
                },
              }),
          });
        }
        continue;
      }

      const key = appKey(app.projectId, app.appId);
      const appTasks = taskGroups.get(key);
      if (!app.pinned && !appTasks) continue;
      pinnedEntries.push({
        key: `app:${envId}:${key}`,
        label: app.name,
        isTable: false,
        isActive: activePath === `/apps/${encodeURIComponent(app.projectId)}/${app.appId}`,
        envId,
        ...(appTasks ? { appTasks } : {}),
        onSelect: () =>
          void navigate({
            to: "/apps/$projectId/$appId",
            params: { projectId: app.projectId, appId: app.appId },
            ...(isPrimary ? {} : { search: { environmentId: envId } }),
          }),
      });
    }
  }

  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <button
                type="button"
                aria-label={gt`Apps`}
                data-top-tab-apps=""
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors [-webkit-app-region:no-drag] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isAppsRoute
                    ? "border-border/80 bg-background text-foreground shadow-2xs"
                    : "border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                )}
              />
            }
          >
            <SidebarGridIcon />
            <span className="hidden xl:inline">
              <T>Apps</T>
            </span>
          </MenuTrigger>
        }
        label={gt`Apps`}
        side="bottom"
      />
      <MenuPopup align="start" side="bottom" sideOffset={6} className="w-60">
        <MenuItem onClick={() => void navigate({ to: "/apps" })}>
          <SidebarGridIcon />
          <span className="min-w-0 flex-1 truncate">
            <T>All apps</T>
          </span>
          {path === "/apps" || path.startsWith("/apps/catalog/") ? (
            <CheckIcon aria-hidden className="ms-auto size-3.5 shrink-0 text-primary" />
          ) : null}
        </MenuItem>
        {pinnedEntries.length > 0 ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>
                <T>Pinned</T>
              </MenuGroupLabel>
              {pinnedEntries.map((entry) => (
                <div key={entry.key}>
                  <MenuItem onClick={entry.onSelect}>
                    {entry.isTable ? (
                      <SidebarGridIcon table />
                    ) : (
                      <AppWindow className="size-4 shrink-0" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                    {entry.attention ? (
                      <span
                        data-base-table-status={entry.attention}
                        aria-label={
                          entry.attention === "attention" ? gt`Needs attention` : gt`Working`
                        }
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          entry.attention === "attention" ? "bg-warning" : "animate-pulse bg-info",
                        )}
                      />
                    ) : null}
                    {entry.isActive ? (
                      <CheckIcon aria-hidden className="ms-auto size-3.5 shrink-0 text-primary" />
                    ) : null}
                  </MenuItem>
                  {entry.appTasks?.map((thread) => (
                    <MenuItem
                      key={thread.id}
                      onClick={() =>
                        void navigate({
                          to: "/$environmentId/$threadId",
                          params: { environmentId: entry.envId, threadId: thread.id },
                        })
                      }
                    >
                      <span className="ms-4 min-w-0 truncate text-muted-foreground">
                        {thread.title}
                      </span>
                    </MenuItem>
                  ))}
                </div>
              ))}
            </MenuGroup>
          </>
        ) : null}
        {DEVELOPER_APP_ENTRIES.map((entry) => (
          <DeveloperAppMenuItem key={entry} entry={entry} activePath={path} />
        ))}
      </MenuPopup>
    </Menu>
  );
}
