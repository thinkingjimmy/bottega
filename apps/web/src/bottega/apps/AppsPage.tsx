/**
 * [INPUT]: Connected environments, their App summaries and task threads, and developer App pins.
 * [OUTPUT]: Fixed Apps directory entry and scrollable pinned sidebar entries for Apps, Base tables, Space, Open Artifacts, and Developer Apps.
 * [POS]: Bottega's App discovery surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  type AppSummary,
  type OpenArtifactSummary,
} from "@t3tools/contracts/bottega";
import { Link, useLocation } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T, useGT } from "gt-react";
import { AppIcon } from "./AppIcon";
import { PencilIcon, TrashIcon, PaletteIcon } from "~/bottega/icons";
import { useContext, useState } from "react";
import { MenuItem } from "../../components/ui/menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../../components/ui/sidebar";
import { toastManager } from "../../components/ui/toast";
import { cn } from "../../lib/utils";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { useEnvironmentsWithScope } from "../../state/session";
import { useQuietThreadShells } from "../../state/entities";
import { baseTableSideThreadAttention, isBaseTableSideThread } from "../base/baseChatStore.logic";
import { SidebarDeveloperApps } from "../directory/SidebarDeveloperApps";
import { SidebarInstalledApps } from "./SidebarInstalledApps";
import { useDirectorySidebarEntry } from "../directory/directorySettings";
import { RenameItemDialog } from "../space/RenameItemDialog";
import { SpaceTypeIcon } from "../space/spaceTypes";
import { usePinnedOpenArtifacts } from "../space/useSpaceCatalog";
import { rememberOpenArtifactSummary } from "../space/spaceArtifactSummaryCache.logic";
import { AppActionsMenu, AppMenu, AppSidebarMenuItem, SidebarAppRow } from "./appNavigation";
import { SidebarGridIcon } from "../sidebar/SidebarRowIcons";
import {
  appList,
  deleteOpenArtifact,
  restoreOpenArtifact,
  runAppCommand,
  updateOpenArtifact,
} from "./appRpc";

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

export function SidebarAppsEntry() {
  const { isMobile, setOpenMobile } = useSidebar();
  const isActive = useLocation({
    select: ({ pathname }) => pathname === "/apps" || pathname.startsWith("/apps/catalog/"),
  });

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
        }}
        render={<Link to="/apps" />}
      >
        <SidebarGridIcon />
        <span>
          <T>Apps</T>
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function SidebarPinnedApps() {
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
  // The thread sidebar places pinned items at the top of its scroll region so they scroll with threads.
  return (
    <SidebarMenu aria-label={gt`Apps`} className="peer/pinned-apps mb-2 empty:hidden">
      <SidebarSpaceEntry path={path} dismiss={dismiss} />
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
      <SidebarPinnedOpenArtifacts
        primaryEnvironmentId={primaryEnvironmentId}
        activePath={path}
        activeEnvironmentId={environmentId}
        dismiss={dismiss}
      />
      <SidebarInstalledApps path={path} dismiss={dismiss} />
      <SidebarDeveloperApps path={path} dismiss={dismiss} />
    </SidebarMenu>
  );
}

function SidebarSpaceEntry({ path, dismiss }: { path: string; dismiss: () => void }) {
  const [added, setAdded] = useDirectorySidebarEntry("space");
  const gt = useGT();
  if (!added) return null;
  const label = gt`Space`;
  return (
    <SidebarMenuItem>
      <SidebarAppRow
        actions={
          <AppActionsMenu name={label} align="start">
            <AppSidebarMenuItem added={added} toggle={() => setAdded(false)} />
          </AppActionsMenu>
        }
        isActive={path === "/apps/space" || path.startsWith("/apps/space/templates")}
        onClick={dismiss}
        render={<Link to="/apps/space" activeOptions={{ exact: true }} />}
      >
        <PaletteIcon />
        <span>{label}</span>
      </SidebarAppRow>
    </SidebarMenuItem>
  );
}

function SidebarPinnedOpenArtifactRow({
  environmentId,
  isPrimary,
  artifact,
  isActive,
  dismiss,
}: {
  environmentId: EnvironmentId;
  isPrimary: boolean;
  artifact: OpenArtifactSummary;
  isActive: boolean;
  dismiss: () => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const [renameOpen, setRenameOpen] = useState(false);

  async function handleUnpin() {
    try {
      await runAppCommand(registry, updateOpenArtifact, {
        environmentId,
        input: { id: artifact.id, pinned: false },
      });
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update the sidebar.` });
    }
  }

  async function handleRename(nextTitle: string) {
    await runAppCommand(registry, updateOpenArtifact, {
      environmentId,
      input: { id: artifact.id, title: nextTitle },
    });
  }

  async function handleDelete() {
    const deletedTitle = artifact.title;
    const deletedId = artifact.id;
    try {
      await runAppCommand(registry, deleteOpenArtifact, {
        environmentId,
        input: { id: deletedId },
      });
      toastManager.add({
        type: "info",
        title: gt`Moved "${{ name: deletedTitle }}" to trash`,
        actionProps: {
          children: gt`Undo`,
          onClick: () => {
            void runAppCommand(registry, restoreOpenArtifact, {
              environmentId,
              input: { id: deletedId },
            }).catch(() => {
              toastManager.add({
                type: "error",
                title: gt`Could not restore "${{ name: deletedTitle }}".`,
              });
            });
          },
        },
      });
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not delete "${{ name: deletedTitle }}".`,
      });
    }
  }

  return (
    <SidebarMenuItem>
      <SidebarAppRow
        actions={
          <AppActionsMenu name={artifact.title} align="start">
            <AppSidebarMenuItem added={true} toggle={handleUnpin} />
            <MenuItem onClick={() => setRenameOpen(true)}>
              <PencilIcon />
              <T>Rename</T>
            </MenuItem>
            <MenuItem variant="destructive" onClick={() => void handleDelete()}>
              <TrashIcon />
              <T>Delete</T>
            </MenuItem>
          </AppActionsMenu>
        }
        isActive={isActive}
        onClick={() => {
          rememberOpenArtifactSummary(environmentId, artifact);
          dismiss();
        }}
        render={
          <Link
            to="/apps/space/artifact/$artifactId"
            params={{ artifactId: artifact.id }}
            search={isPrimary ? {} : { environmentId }}
            activeOptions={{ exact: true }}
          />
        }
      >
        <SpaceTypeIcon type={artifact.type} tinted />
        <span>{artifact.title}</span>
      </SidebarAppRow>
      <RenameItemDialog
        key={artifact.id}
        open={renameOpen}
        initialTitle={artifact.title}
        onOpenChange={setRenameOpen}
        onConfirm={handleRename}
      />
    </SidebarMenuItem>
  );
}

function SidebarPinnedOpenArtifacts({
  primaryEnvironmentId,
  activePath,
  activeEnvironmentId,
  dismiss,
}: {
  primaryEnvironmentId: EnvironmentId | null;
  activePath: string;
  activeEnvironmentId: unknown;
  dismiss: () => void;
}) {
  const pinned = usePinnedOpenArtifacts();
  return pinned.map(({ environmentId, artifact }) => {
    const isPrimary = environmentId === primaryEnvironmentId;
    const matchesEnv = (activeEnvironmentId ?? primaryEnvironmentId) === environmentId;
    const isActive =
      matchesEnv && activePath === `/apps/space/artifact/${encodeURIComponent(artifact.id)}`;
    return (
      <SidebarPinnedOpenArtifactRow
        key={`${environmentId}:${artifact.id}`}
        environmentId={environmentId}
        isPrimary={isPrimary}
        artifact={artifact}
        isActive={isActive}
        dismiss={dismiss}
      />
    );
  });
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
  const gt = useGT();
  const taskGroups = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of threads) {
    if (!thread.origin || thread.projectId === null) continue;
    if (thread.origin.appId === BOTTEGA_BASE_APP_ID) continue;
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
        const tableIdentity = { tableName: table, tableId: app.baseTablePinIds?.[table] };
        const tableThreads = threads.filter((thread) =>
          isBaseTableSideThread(thread, environmentId, app.projectId, tableIdentity),
        );
        const attention = baseTableSideThreadAttention(tableThreads);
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
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {attention ? (
                <span
                  data-base-table-status={attention}
                  aria-label={attention === "attention" ? gt`Needs attention` : gt`Working`}
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    attention === "attention" ? "bg-warning" : "animate-pulse bg-info",
                  )}
                />
              ) : null}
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
          <AppIcon icon={app.icon} />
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
