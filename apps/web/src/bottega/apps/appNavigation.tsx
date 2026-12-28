/**
 * [INPUT]: App summaries, scoped Bottega projects and chats, sidebar menu controls, and the right panel store.
 * [OUTPUT]: App actions menus, sidebar rows and pin controls, the App detail hook, panel launcher pickers, and the App panel tab's popup event boundary.
 * [POS]: Shared navigation across the App list, sidebar, and App surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  type AppDetail,
  type AppRef,
  type AppSummary,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";
import {
  AppWindowIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  FolderInputIcon,
  HistoryIcon,
  PanelRightOpenIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SettingsIcon,
} from "~/bottega/icons";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  useContext,
  useState,
} from "react";
import { Button } from "../../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../../components/ui/menu";
import { SidebarMenuButton } from "../../components/ui/sidebar";
import { toastManager } from "../../components/ui/toast";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { cn } from "../../lib/utils";
import { useRightPanelStore } from "../../rightPanelStore";
import { baseTableNameKey } from "../base/baseChatStore.logic";
import { useOpenPanelApp } from "../base/useOpenPanelApp";
import { useDirectoryCatalog } from "../directory/AppDirectory";
import { PanelPicker, PanelPickerMenu } from "../panel/PanelPicker";
import { readThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { appPanelRouteKey, useAppPanelRoutes } from "./routes/appPanelRoutes";
import { appSidebarPin, resolveEmbedOrigin } from "./appNavigation.logic";
export { resolveEmbedOrigin };
import { FileTabBadge } from "./WorkspaceAccess";
import { isElectron } from "~/env";
import { useInstalledAppsCatalog } from "./useInstalledAppsCatalog";
import { installedProjectKey, parseInstalledProjectKey } from "./routes/installedProject";
import { appDetail, appList, pinApp, runAppCommand } from "./appRpc";
import { appWindowPath } from "./routes/appWindowPath";
import { AppOptions, type AppOption } from "./authoring/AppOptions";
import { useEditApp } from "./authoring/useEditApp";
import { SpaceMoveToFolderDialog } from "../space/SpaceMoveToFolderDialog";
import { useSpaceFolderCatalog } from "../space/spaceFolderRpc";

export type AppPanelTarget = { threadRef: ScopedThreadRef; projectId: ProjectId };

export function useAppSidebarToggle(app: AppSummary, environmentId: EnvironmentId, route?: string) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const canPin = useAtomValue(pinApp.permissionAtom(environmentId));
  const base = app.appId === BOTTEGA_BASE_APP_ID;
  const table = base && route ? baseTableFromRoute(route) : undefined;
  const apps = useEnvironmentQuery(
    table ? appList({ environmentId, input: { projectId: app.projectId } }) : null,
  );
  const { added, input } = appSidebarPin(app, table, apps.data);
  async function toggle() {
    try {
      await runAppCommand(registry, pinApp, {
        environmentId,
        input,
      });
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update the sidebar.` });
    }
  }
  return {
    visible: !base || table !== undefined,
    available: canPin && (!base || table !== undefined),
    added,
    toggle,
  };
}

export function useAppDetail(app: AppRef, environmentId: EnvironmentId | null) {
  if (parseInstalledProjectKey(app.appId)) environmentId = null;
  const embedOrigin = resolveEmbedOrigin();
  const target = environmentId
    ? {
        environmentId,
        input: {
          projectId: app.projectId,
          appId: app.appId,
          ...(embedOrigin === undefined ? {} : { embedOrigin }),
        },
      }
    : null;
  const catalog = useEnvironmentQuery(
    environmentId && app.appId !== BOTTEGA_BASE_APP_ID
      ? appList({ environmentId, input: { projectId: app.projectId } })
      : null,
  );
  const summary = catalog.data?.find((item) => item.appId === app.appId);
  return {
    target,
    summary,
    detail: useEnvironmentQuery(target && !summary?.hasProjectFiles ? appDetail(target) : null),
  };
}

export function SidebarAppRow({
  actions,
  isActive = false,
  ...link
}: Pick<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "isActive" | "onClick" | "render"
> & {
  actions: ReactNode;
}) {
  return (
    <div
      className={cn(
        "group/sidebar-app-row flex items-center rounded-md active:bg-sidebar-row-active",
        isActive ? "bg-sidebar-row-selected" : "any-hover:bg-sidebar-row-hover",
      )}
    >
      <div className="min-w-0 flex-1">
        <SidebarMenuButton {...link} isActive={isActive} variant="row" />
      </div>
      <div className="flex shrink-0 opacity-0 group-any-hover/sidebar-app-row:opacity-100 group-has-focus-visible/sidebar-app-row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100">
        {actions}
      </div>
    </div>
  );
}

export function AppActionsMenu({
  name,
  compact = false,
  align = "end",
  children,
}: {
  name: string;
  compact?: boolean;
  align?: ComponentProps<typeof MenuPopup>["align"];
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size={compact ? "icon-tiny" : "icon-xs"}
            variant="ghost-muted"
            aria-label={gt`App options for ${{ name }}`}
          />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align={align}>{children}</MenuPopup>
    </Menu>
  );
}

export function AppSidebarMenuItem({
  added,
  available = true,
  toggle,
}: {
  added: boolean;
  available?: boolean;
  toggle: () => void | Promise<void>;
}) {
  return (
    <MenuItem disabled={!available} onClick={() => void toggle()}>
      {added ? <PinOffIcon /> : <PinIcon />}
      {added ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
    </MenuItem>
  );
}

function BaseTableMoveDialogHost({
  app,
  environmentId,
  tableName,
  onClose,
}: {
  readonly app: AppSummary;
  readonly environmentId: EnvironmentId;
  readonly tableName: string;
  readonly onClose: () => void;
}) {
  const { index, environmentStatusById } = useSpaceFolderCatalog();
  const { groups: directoryGroups } = useDirectoryCatalog();
  const targetNameKey = baseTableNameKey(tableName);
  const detailTables =
    "baseTables" in app && Array.isArray((app as AppDetail).baseTables)
      ? (app as AppDetail).baseTables
      : undefined;
  const directoryGroup = directoryGroups.find((group) => group.environmentId === environmentId);
  const directoryTables = directoryGroup?.baseProjects.find(
    (entry) => entry.app.projectId === app.projectId,
  )?.tables;
  const matchedTable =
    detailTables?.find((entry) => baseTableNameKey(entry.name) === targetNameKey) ??
    directoryTables?.find((entry) => baseTableNameKey(entry.name) === targetNameKey);
  const tableId = matchedTable?.tableId?.trim() || undefined;
  const folderStatus = environmentStatusById.get(environmentId) ?? "pending";
  const catalogStatus = !tableId
    ? directoryGroup?.failed
      ? "failed"
      : directoryGroup?.pending || !directoryGroup
        ? "pending"
        : folderStatus
    : folderStatus;
  return (
    <SpaceMoveToFolderDialog
      target={{
        kind: "base",
        environmentId,
        projectId: app.projectId,
        projectName: app.projectName,
        ...(tableId ? { tableId } : {}),
        tableName,
        title: tableName,
      }}
      folderIndex={index}
      catalogStatus={catalogStatus}
      onClose={onClose}
    />
  );
}

export function useOpenAppBeside(
  app: Pick<AppSummary, "projectId" | "name" | "appId">,
  environmentId: EnvironmentId,
  route?: string,
) {
  const router = useRouter();
  const newThread = useNewThreadHandler();
  return async function openBeside() {
    const latest = readThreadShells()
      .filter(
        (thread) =>
          thread.environmentId === environmentId &&
          thread.projectId === app.projectId &&
          !thread.archivedAt &&
          !thread.deletedAt,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

    if (latest) {
      const ref = scopeThreadRef(environmentId, latest.id);
      useRightPanelStore.getState().openApp(ref, { ...app, ...(route ? { route } : {}) });
      await router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId, threadId: latest.id },
      });
      return;
    }
    const created = await newThread(scopeProjectRef(environmentId, app.projectId));
    if (created)
      useRightPanelStore.getState().openApp(scopeThreadRef(environmentId, created.threadId), {
        ...app,
        ...(route ? { route } : {}),
      });
  };
}

function useAppMenuParts({
  app,
  environmentId,
  route,
  beside = true,
  windowed = false,
  onClose,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
  route?: string | undefined;
  beside?: boolean;
  windowed?: boolean;
  onClose?: (() => void) | undefined;
}): {
  readonly items: ReactNode;
  readonly dialogs: ReactNode;
} {
  const gt = useGT();
  const openBeside = useOpenAppBeside(app, environmentId, route);
  const sidebar = useAppSidebarToggle(app, environmentId, route);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const edit = useEditApp(app, environmentId);
  const [option, setOption] = useState<AppOption | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const baseTable =
    app.appId === BOTTEGA_BASE_APP_ID && route ? baseTableFromRoute(route) : undefined;
  const canMoveBaseTable = Boolean(baseTable && sidebar.available);

  const items = (
    <>
      {!app.builtIn ? (
        <>
          <MenuItem disabled={!edit.available} onClick={edit.edit}>
            <PencilIcon />
            <T>Edit app</T>
          </MenuItem>
          <MenuItem onClick={() => setOption("versions")}>
            <HistoryIcon />
            <T>Versions</T>
          </MenuItem>
          <MenuItem onClick={() => setOption("settings")}>
            <SettingsIcon />
            <T>App settings</T>
          </MenuItem>
        </>
      ) : null}
      {sidebar.visible ? <AppSidebarMenuItem {...sidebar} /> : null}
      {canMoveBaseTable ? (
        <MenuItem onClick={() => setMoveOpen(true)}>
          <FolderInputIcon />
          <T>Move to folder…</T>
        </MenuItem>
      ) : null}
      {beside ? (
        <MenuItem
          onClick={() =>
            void openBeside().catch(() =>
              toastManager.add({
                type: "error",
                title: gt`Could not open the app beside a chat.`,
              }),
            )
          }
        >
          <PanelRightOpenIcon />
          <T>Open beside chat</T>
        </MenuItem>
      ) : null}
      {windowed ? null : (
        <MenuItem
          onClick={() => {
            window.open(
              appWindowPath(
                app,
                environmentId === primaryEnvironmentId ? undefined : environmentId,
                route,
              ),
              "_blank",
              "popup,noopener,width=900,height=720",
            );
          }}
        >
          <ExternalLinkIcon />
          <T>Open in new window</T>
        </MenuItem>
      )}
      {onClose ? (
        <>
          <MenuSeparator />
          <MenuItem onClick={onClose}>
            <XIcon />
            <T>Close</T>
          </MenuItem>
        </>
      ) : null}
    </>
  );

  const dialogs = (
    <>
      <AppOptions
        app={app}
        environmentId={environmentId}
        option={option}
        close={() => setOption(null)}
      />
      {moveOpen && baseTable ? (
        <BaseTableMoveDialogHost
          app={app}
          environmentId={environmentId}
          tableName={baseTable}
          onClose={() => setMoveOpen(false)}
        />
      ) : null}
    </>
  );

  return { items, dialogs };
}

interface AppMenuHostParts {
  readonly menuButton: ReactNode;
  readonly menuItems: ReactNode;
}

export function AppMenu({
  app,
  environmentId,
  route,
  beside = true,
  windowed = false,
  compact = false,
  align = "end",
  onClose,
  renderHost,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
  route?: string | undefined;
  beside?: boolean;
  windowed?: boolean;
  compact?: boolean;
  align?: ComponentProps<typeof MenuPopup>["align"];
  onClose?: (() => void) | undefined;
  renderHost?: ((parts: AppMenuHostParts) => ReactNode) | undefined;
}) {
  const { items, dialogs } = useAppMenuParts({
    app,
    environmentId,
    route,
    beside,
    windowed,
    onClose,
  });

  if (renderHost) {
    return (
      <>
        {renderHost({
          menuButton: (
            <span data-app-tab-menu className="ml-0.5 flex shrink-0">
              <AppActionsMenu name={app.name} compact={compact} align={align}>
                {items}
              </AppActionsMenu>
            </span>
          ),
          menuItems: items,
        })}
        {dialogs}
      </>
    );
  }

  return (
    <>
      <AppActionsMenu name={app.name} compact={compact} align={align}>
        {items}
      </AppActionsMenu>
      {dialogs}
    </>
  );
}

export function AppPanelTabMenu({
  app,
  surfaceId,
  threadRef,
  onClose,
  renderHost,
}: {
  app: AppRef & { route?: string | undefined };
  surfaceId: string;
  threadRef: ScopedThreadRef;
  onClose?: (() => void) | undefined;
  renderHost?: ((parts: AppMenuHostParts) => ReactNode) | undefined;
}) {
  const { detail, summary } = useAppDetail(app, threadRef.environmentId);
  const route = useAppPanelRoutes(
    (state) => state.routes[appPanelRouteKey(scopedThreadKey(threadRef), surfaceId)],
  );
  const entry = detail.data ?? summary;
  if (!entry) return renderHost ? <>{renderHost({ menuButton: null, menuItems: null })}</> : null;
  return (
    <>
      {entry.hasProjectFiles ? (
        <FileTabBadge
          owner={{ kind: "project", projectId: app.projectId, appId: app.appId }}
          environmentId={threadRef.environmentId}
        />
      ) : null}
      <AppMenu
        app={entry}
        environmentId={threadRef.environmentId}
        route={route ?? app.route}
        beside={false}
        compact
        onClose={onClose}
        renderHost={renderHost}
      />
    </>
  );
}

// React events bubble through portals, so a target outside this element belongs to a popup.
function stopPortalEvent(event: SyntheticEvent<HTMLElement>) {
  if (!event.currentTarget.contains(event.target as Node)) event.stopPropagation();
}

/** Keeps events from the tab's portaled popups (problem details, App menu, dialogs) from acting as tab gestures. */
export function AppPanelTabExtras({ children }: { children: ReactNode }) {
  return (
    <span
      className="contents"
      onPointerDown={stopPortalEvent}
      onMouseDown={stopPortalEvent}
      onMouseUp={stopPortalEvent}
      onAuxClick={stopPortalEvent}
      onContextMenu={stopPortalEvent}
    >
      {children}
    </span>
  );
}

export function usePanelApps(target: AppPanelTarget | undefined) {
  const query = useEnvironmentQuery(
    target
      ? appList({
          environmentId: target.threadRef.environmentId,
          input: { projectId: target.projectId },
        })
      : null,
  );
  const { projectEntries } = useInstalledAppsCatalog();
  const linked =
    !isElectron || !target
      ? []
      : projectEntries.flatMap(({ app, environmentId }) =>
          environmentId !== target.threadRef.environmentId
            ? []
            : app.bindings
                .filter(
                  (b) => b.projectId === target.projectId && b.canRead && !b.pendingRead.length,
                )
                .map((b) => ({
                  projectId: b.projectId,
                  appId: installedProjectKey(app.installationId, b.bindingId),
                  name: app.name,
                })),
        );
  // Base leads the list, so the picker is usable before the project has an App of its own.
  const published = (query.data ?? []).toSorted(
    (a, b) => Number(b.appId === BOTTEGA_BASE_APP_ID) - Number(a.appId === BOTTEGA_BASE_APP_ID),
  );
  return {
    published: [...published, ...linked],
    available: published.length > 0 || linked.length > 0,
    isPending: query.isPending,
  };
}

type AppPickerProps = {
  target: AppPanelTarget;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  shortcut?: string;
};

function useAppPicker({ target, shortcut, ...state }: AppPickerProps) {
  const { published, isPending } = usePanelApps(target);
  const openPanelApp = useOpenPanelApp(target);
  return {
    ...state,
    icon: AppWindowIcon,
    label: <T>App</T>,
    shortcut,
    emptyHint: isPending ? <T>Loading apps…</T> : <T>No apps in this project</T>,
    items: published.map((app) => ({
      key: app.appId,
      name: app.name,
      onSelect: () => openPanelApp(app),
    })),
  };
}

export function AppPanelMenu({
  onSelect,
  triggerRef,
  ...props
}: AppPickerProps & { onSelect: () => void; triggerRef?: Ref<HTMLDivElement> }) {
  return <PanelPickerMenu {...useAppPicker(props)} onSelect={onSelect} triggerRef={triggerRef} />;
}

export function AppPanelPicker({
  triggerRef,
  highlighted,
  onMouseEnter,
  onMouseLeave,
  ...props
}: AppPickerProps & {
  triggerRef?: Ref<HTMLButtonElement>;
  highlighted?: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  return (
    <PanelPicker
      {...useAppPicker(props)}
      triggerRef={triggerRef}
      highlighted={highlighted}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    />
  );
}
