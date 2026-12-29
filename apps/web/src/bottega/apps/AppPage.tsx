/**
 * [INPUT]: Published App references, the panel tab list, and the authenticated environment.
 * [OUTPUT]: Full-page, persistent panel, and independent-window presentations of AppFrame, with back links to Base or the App's listing.
 * [POS]: Route and right-panel boundary for the shared runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  type AppDetail,
  type AppRef,
  type BaseHeader,
  type BaseHeaderInsets,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isAppDetailGrantExpired } from "@t3tools/client-runtime/bottega/app-rpc";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ChevronLeft, Ellipsis, MessageSquareIcon, PanelRightIcon } from "lucide-react";
import { useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button } from "../../components/ui/button";
import { SidebarInset } from "../../components/ui/sidebar";
import { Toggle } from "../../components/ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { WorkspacePageHeader } from "../../components/WorkspacePageHeader";
import { isElectron } from "../../env";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { useRightPanelStore, type RightPanelSurface } from "../../rightPanelStore";
import { useProject, useQuietThreadShells, useThreadWorkspace } from "../../state/entities";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { useEnvironmentQuery } from "../../state/query";
import { BaseChatPane } from "../base/BaseChatPane";
import { BaseFilePane } from "../base/BaseFilePane";
import { useBaseChatStore } from "../base/baseChatStore";
import {
  baseTableNameKey,
  baseTableScopeKey,
  baseTableSideThreadAttention,
  isBaseTableSideThread,
  type BaseTableAttentionState,
} from "../base/baseChatStore.logic";
import { INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS } from "../panel/insetPanelFrame";
import type { SpaceRouteSearch } from "../space/spaceReturnLocation";
import { ViewOnly, WorkspaceGate, type WorkspaceFrame } from "./WorkspaceAccess";
import { InstalledProjectSurface } from "./InstalledProjectPage";
import { parseInstalledProjectKey } from "./routes/installedProject";
import { AppFrame } from "./AppFrame";
import { AppIcon } from "./AppIcon";
import { StandaloneApp, AppPaneToggle } from "./AppPane";
import { AppBrowserShell } from "./browser/AppBrowserShell";
import { AppProblemIndicator, appReloadKey } from "./AppProblem";
import type { AppOpenProjectFileStatus, AppProjectFileOpenRequest, AppSurface } from "./appBridge";
import { AppMenu, useAppDetail, useAppSidebarToggle } from "./appNavigation";
import type { WarmPanelAppEntry } from "./appPanelKeepAlive.logic";
import {
  MultiColumnBaseCardCloseContext,
  MultiColumnBaseCardContext,
  MultiColumnBaseCardHeaderHoverContext,
} from "./baseCardContext";
import { appPanelRouteKey, useAppPanelRoutes } from "./routes/appPanelRoutes";
import { appWindowPath } from "./routes/appWindowPath";
import { appErrors, getAppAccess, runAppCommand } from "./appRpc";
import {
  ProjectMoveHeaderStatusPill,
  ProjectMoveTargetNotices,
  ProjectMovedOutStaleView,
} from "../projectMove/ProjectMoveBanners";
import {
  useIsProjectWriteLockedByMove,
  useProjectMovedOutNotice,
} from "../projectMove/projectMoveStore";

// Keep the page header hidden for pinned Base tables while the desktop sidebar is visible
// (where the sidebar row already provides the App menu), but show it when the sidebar is
// collapsed, on mobile, in top-tab mode, or under Windows/Linux window-controls overlay so
// floating window/sidebar controls never overlap Base's toolbar.
const PINNED_BASE_PAGE_HEADER_CLASS =
  "md:[[data-workspace-frame=card]:not([data-workspace-top-tabs=true])[data-sidebar-state=expanded]:not([data-sidebar-drag-state=collapsed])_&]:hidden md:[[data-workspace-frame=card]:not([data-workspace-top-tabs=true])[data-sidebar-drag-state=expanded]_&]:hidden wco:flex!";

// Unsplit host width needed to place Base's third column beside the table without pushing touch screens into narrow mode (> 640px left for Base at xl's 420px pane width).
const BASE_CHAT_DESKTOP_MIN_WIDTH = 768;
const BASE_CHAT_COARSE_MIN_WIDTH = 1064;
const ZERO_BASE_HEADER_INSETS: BaseHeaderInsets = { left: 0, right: 0 };

function useCanHostBaseChat(hostRef: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [eligible, setEligible] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tracks the unsplit host width and pointer precision via ResizeObserver and matchMedia so pane and toggle share one eligibility rule.
  useEffect(() => {
    if (!enabled) return;
    const element = hostRef.current;
    if (!element) return;
    const coarseQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)")
        : null;
    const update = () => {
      const minWidth = coarseQuery?.matches
        ? BASE_CHAT_COARSE_MIN_WIDTH
        : BASE_CHAT_DESKTOP_MIN_WIDTH;
      setEligible(element.clientWidth >= minWidth);
    };
    const stopObserving = observeResize(element, update);
    const frame = window.requestAnimationFrame(update);
    coarseQuery?.addEventListener("change", update);
    return () => {
      stopObserving();
      window.cancelAnimationFrame(frame);
      coarseQuery?.removeEventListener("change", update);
    };
  }, [enabled, hostRef]);

  return enabled && eligible;
}

interface NarrowBaseChatControl {
  readonly open: boolean;
  readonly attention: BaseTableAttentionState;
  readonly onToggle: () => void;
}

function NarrowBaseChatButton({
  control,
  className,
}: {
  readonly control: NarrowBaseChatControl;
  readonly className?: string;
}) {
  const gt = useGT();
  return (
    <Button
      type="button"
      size="icon-xs"
      variant={control.open ? "secondary" : "ghost-muted"}
      className={cn("relative [-webkit-app-region:no-drag] shrink-0", className)}
      aria-label={control.open ? gt`Hide conversation` : gt`Open conversation`}
      aria-pressed={control.open}
      data-base-chat-narrow-toggle=""
      onClick={control.onToggle}
    >
      <MessageSquareIcon className="size-4" />
      {control.attention ? (
        <span
          data-base-table-status={control.attention}
          aria-hidden="true"
          className={cn(
            "absolute top-0.5 right-0.5 size-1.5 rounded-full",
            control.attention === "attention" ? "bg-warning" : "animate-pulse bg-info",
          )}
        />
      ) : null}
    </Button>
  );
}

function AppPageHeader({
  app,
  environmentId,
  route,
  reloadKey,
  sidebar,
  baseHeader,
  narrowBaseChat,
  visitedTableList = false,
  onBaseBack,
  onBaseMore,
  forceShow = false,
  viewOnly,
  fromSpace = false,
  spaceReturnSearch,
}: {
  app: AppDetail;
  environmentId: EnvironmentId;
  route: string | undefined;
  reloadKey: string;
  sidebar: ReturnType<typeof useAppSidebarToggle>;
  baseHeader?: BaseHeader | undefined;
  narrowBaseChat?: NarrowBaseChatControl | undefined;
  visitedTableList?: boolean;
  onBaseBack?: (() => void) | undefined;
  onBaseMore?: (() => void) | undefined;
  forceShow?: boolean;
  viewOnly?: boolean;
  fromSpace?: boolean | undefined;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
}) {
  const gt = useGT();
  const isBase = app.appId === BOTTEGA_BASE_APP_ID;
  const isPinnedBaseTable = Boolean(isBase && route && baseTableFromRoute(route) && sidebar.added);
  const errorHistory = useEnvironmentQuery(
    isPinnedBaseTable
      ? appErrors({ environmentId, input: { projectId: app.projectId, appId: app.appId } })
      : null,
  );
  const writeLockedByMove = useIsProjectWriteLockedByMove(environmentId, app.projectId);
  const narrowMergedBase = Boolean(isBase && !forceShow && baseHeader?.narrow && baseHeader.title);
  const hideForPinnedBase =
    !narrowMergedBase &&
    !fromSpace &&
    isPinnedBaseTable &&
    !forceShow &&
    !writeLockedByMove &&
    (errorHistory.data?.errors.length ?? 0) === 0;
  const spaceBackSearch = fromSpace ? (spaceReturnSearch ?? {}) : {};
  const backLink = isBase
    ? ({ to: "/apps/space", search: spaceBackSearch } as const)
    : ({
        to: "/apps/catalog/$entry",
        params: { entry: app.appId },
        search: { projectId: app.projectId, environmentId },
      } as const);
  if (narrowMergedBase && baseHeader?.title) {
    return (
      <WorkspacePageHeader
        electron={isElectron}
        data-base-mobile-header="merged"
        className="border-b border-border/60"
      >
        {visitedTableList && onBaseBack ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            className="[-webkit-app-region:no-drag] shrink-0"
            aria-label={gt`Back`}
            onClick={onBaseBack}
          >
            <ChevronLeft className="size-4" />
          </Button>
        ) : (
          <Link
            to="/apps/space"
            search={spaceBackSearch}
            aria-label={gt`Space`}
            className="[-webkit-app-region:no-drag] flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
          </Link>
        )}
        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate text-sm font-semibold leading-tight">{baseHeader.title}</h1>
          {baseHeader.subtitle ? (
            <p className="truncate text-2xs leading-tight text-muted-foreground">
              {baseHeader.subtitle}
            </p>
          ) : null}
        </div>
        <AppProblemIndicator
          app={app}
          environmentId={environmentId}
          reloadKey={reloadKey}
          placement="header"
        />
        <AppPaneToggle />
        <ProjectMoveHeaderStatusPill environmentId={environmentId} projectId={app.projectId} />
        {narrowBaseChat ? <NarrowBaseChatButton control={narrowBaseChat} /> : null}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          className="[-webkit-app-region:no-drag] shrink-0"
          aria-label={gt`More actions`}
          onClick={onBaseMore}
        >
          <Ellipsis className="size-4" />
        </Button>
      </WorkspacePageHeader>
    );
  }
  return (
    <WorkspacePageHeader
      electron={isElectron}
      data-pinned-base-header={hideForPinnedBase ? "hidden" : undefined}
      className={cn(
        isBase && "border-b border-border/60",
        hideForPinnedBase && PINNED_BASE_PAGE_HEADER_CLASS,
      )}
    >
      <Link
        {...backLink}
        className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        {isBase ? <T>Space</T> : <T>App details</T>}
      </Link>
      {!isBase && <AppIcon icon={app.icon} />}
      <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{app.name}</h1>
      {viewOnly ? <ViewOnly /> : null}
      <ProjectMoveHeaderStatusPill environmentId={environmentId} projectId={app.projectId} />
      <AppProblemIndicator
        app={app}
        environmentId={environmentId}
        reloadKey={reloadKey}
        placement="header"
      />
      {narrowBaseChat ? (
        <NarrowBaseChatButton control={narrowBaseChat} className="md:hidden" />
      ) : null}
      <div className="[-webkit-app-region:no-drag]">
        <AppMenu app={app} environmentId={environmentId} route={route} />
      </div>
      <AppPaneToggle />
    </WorkspacePageHeader>
  );
}

type LoadedAppViewProps = {
  workspace?: WorkspaceFrame | undefined;
  current: AppDetail;
  target: ReturnType<typeof useAppDetail>["target"];
  refreshDetail: () => void;
  environmentId: EnvironmentId;
  surface: AppSurface;
  threadRef?: ScopedThreadRef | undefined;
  active?: boolean | undefined;
  route?: string | undefined;
  routeRevision?: number | undefined;
  routeKey?: string | undefined;
  onRoute?: ((route: string) => void) | undefined;
  fromSpace?: boolean | undefined;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
};

function LoadedAppView({
  current,
  workspace,
  target,
  refreshDetail,
  environmentId,
  surface,
  threadRef,
  active = true,
  route,
  routeRevision,
  routeKey,
  onRoute,
  fromSpace,
  spaceReturnSearch,
  sidebar,
  headerInsets,
  onOpenInNewWindow,
  onCloseCard,
  onHeaderHoverChange,
  activeRoute: controlledActiveRoute,
  onActiveRoute,
}: LoadedAppViewProps & {
  sidebar?: ReturnType<typeof useAppSidebarToggle> | undefined;
  headerInsets?: BaseHeaderInsets | undefined;
  onOpenInNewWindow?: (() => void) | undefined;
  onCloseCard?: (() => void) | undefined;
  onHeaderHoverChange?: ((hovered: boolean) => void) | undefined;
  activeRoute?: string | undefined;
  onActiveRoute?: ((route: string) => void) | undefined;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const shells = useQuietThreadShells();
  const [localActiveRoute, setLocalActiveRoute] = useState<string>();
  const activeRoute = onActiveRoute ? controlledActiveRoute : localActiveRoute;
  const setActiveRoute = onActiveRoute ?? setLocalActiveRoute;
  const [frameFailed, setFrameFailed] = useState(false);
  const [confirmedRoute, setConfirmedRoute] = useState<string | undefined>(undefined);
  const [baseHeader, setBaseHeader] = useState<BaseHeader>({});
  const seenRouteKeysRef = useRef<Set<string>>(new Set());
  const reportedPanelRoute = useAppPanelRoutes((state) =>
    routeKey ? state.routes[routeKey] : undefined,
  );
  const reportedPanelRevision = useAppPanelRoutes((state) =>
    routeKey ? state.revisions?.[routeKey] : undefined,
  );
  // Distinguish `undefined` (no explicit/remembered route yet) from `""` (deliberate table list).
  const explicitOrRememberedRoute =
    surface === "panel" &&
    routeKey &&
    reportedPanelRoute !== undefined &&
    reportedPanelRevision === (routeRevision ?? 0)
      ? reportedPanelRoute
      : route;
  // Resolve confirmedRoute synchronously on reuse so switching to a thread without an explicit route
  // never emits an intermediate `navigate("")` that resets Base's active table or local view state.
  const desiredRoute =
    surface === "panel" &&
    active &&
    explicitOrRememberedRoute === undefined &&
    confirmedRoute !== undefined
      ? confirmedRoute
      : explicitOrRememberedRoute;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Track every thread routeKey served by this live panel frame so all confirmed Base routes clear on actual unmount while surviving same-project thread reuse.
  useEffect(() => {
    if (routeKey) seenRouteKeysRef.current.add(routeKey);
  }, [routeKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Propagate a live reused Base frame's already-confirmed route to a newly active thread when Base won't re-emit routeChanged for the same table.
  useEffect(() => {
    if (!active || !routeKey || confirmedRoute === undefined) return;
    if (explicitOrRememberedRoute === undefined || explicitOrRememberedRoute === confirmedRoute) {
      seenRouteKeysRef.current.add(routeKey);
      useAppPanelRoutes.getState().report(routeKey, confirmedRoute, routeRevision ?? 0);
    }
  }, [active, confirmedRoute, explicitOrRememberedRoute, routeKey, routeRevision]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clear all confirmed Base routes owned by this mounted frame when it actually unmounts (tab close or project switch).
  useEffect(() => {
    const keys = seenRouteKeysRef.current;
    return () => {
      const store = useAppPanelRoutes.getState();
      for (const key of keys) store.clear(key);
      keys.clear();
    };
  }, []);
  const [openMenuSignal, setOpenMenuSignal] = useState(0);
  const [backSignal, setBackSignal] = useState(0);
  const [chatFocusSignal, setChatFocusSignal] = useState(0);
  const [narrowChatTableKey, setNarrowChatTableKey] = useState<string | null>(null);
  const [openedFilePath, setOpenedFilePath] = useState<string | null | undefined>(undefined);
  const [visitedTableList, setVisitedTableList] = useState(() => !baseTableFromRoute(route ?? ""));
  const hostRef = useRef<HTMLDivElement | null>(null);
  const project = useProject(scopeProjectRef(environmentId, current.projectId));
  const hostThreadWorkspace = useThreadWorkspace(threadRef ?? null);
  const isBase = current.appId === BOTTEGA_BASE_APP_ID;
  const isBasePage = surface === "page" && isBase;
  const filePaneOpen = openedFilePath !== undefined && Boolean(project?.workspaceRoot);
  const hostCanSplitFilePane = useCanHostBaseChat(hostRef, Boolean(project?.workspaceRoot));
  const threadUsesProjectRoot =
    threadRef !== undefined &&
    hostThreadWorkspace !== null &&
    hostThreadWorkspace.projectId === current.projectId &&
    (!hostThreadWorkspace.worktreePath ||
      hostThreadWorkspace.worktreePath === project?.workspaceRoot);
  const handleOpenProjectFile =
    threadUsesProjectRoot || project?.workspaceRoot
      ? (request: AppProjectFileOpenRequest): AppOpenProjectFileStatus => {
          if (threadUsesProjectRoot && threadRef) {
            useRightPanelStore.getState().openFile(threadRef, request.relativePath);
            return "opened";
          }
          if (project?.workspaceRoot) {
            setNarrowChatTableKey(null);
            setOpenedFilePath(request.relativePath);
            return "opened";
          }
          return "unavailable";
        }
      : undefined;
  const currentRoute = onRoute ? route || activeRoute : (activeRoute ?? route);
  const currentTable = isBasePage && currentRoute ? baseTableFromRoute(currentRoute) : undefined;
  const currentTableEntry = currentTable
    ? current.baseTables?.find(
        (entry) => baseTableNameKey(entry.name) === baseTableNameKey(currentTable),
      )
    : undefined;
  const currentTableId = currentTableEntry?.tableId?.trim() || undefined;
  const tableIdentity =
    currentTable && currentTableId ? { tableName: currentTable, tableId: currentTableId } : null;
  const tableKey = tableIdentity
    ? baseTableScopeKey(environmentId, current.projectId, tableIdentity)
    : null;
  const chatOpen = useBaseChatStore((store) =>
    tableKey ? (store.byTable[tableKey]?.open ?? false) : false,
  );
  const toggleChatOpen = useBaseChatStore((store) => store.toggleOpen);
  const baseSideThreads =
    tableIdentity !== null
      ? shells.filter((shell) =>
          isBaseTableSideThread(shell, environmentId, current.projectId, tableIdentity),
        )
      : [];
  const hasBaseSideThreads = baseSideThreads.length > 0;
  const baseChatAttention = baseTableSideThreadAttention(baseSideThreads);
  const canAccessBaseChat = Boolean(
    isBasePage &&
    currentTable &&
    currentTableId &&
    !frameFailed &&
    (sidebar?.added || hasBaseSideThreads),
  );
  const hostCanSplitBaseChat = useCanHostBaseChat(hostRef, canAccessBaseChat);
  const narrowChatOpen =
    canAccessBaseChat &&
    !hostCanSplitBaseChat &&
    tableKey !== null &&
    narrowChatTableKey === tableKey;
  const narrowMergedBase = Boolean(
    isBasePage && !frameFailed && baseHeader.narrow && baseHeader.title,
  );
  const showSplitBaseChatPane =
    !filePaneOpen && canAccessBaseChat && hostCanSplitBaseChat && chatOpen;
  const showOverlayBaseChatPane = !filePaneOpen && narrowChatOpen;
  const showBaseChatPane = showSplitBaseChatPane || showOverlayBaseChatPane;
  // Wide desktop split mode and wide coarse-pointer tablets (>= md, non-merged header) use the Row 1 toggle;
  // phone merged headers and narrow viewports (< md) surface the toggle inside AppPageHeader.
  const showAnchoredBaseChatToggle =
    canAccessBaseChat && (hostCanSplitBaseChat || !narrowMergedBase);
  const showHeaderBaseChatToggle = canAccessBaseChat && !hostCanSplitBaseChat;
  const reloadKey = routeKey ?? appReloadKey(surface, environmentId, current);
  const handleToggleSplitChat = () => {
    if (!tableKey) return;
    if (filePaneOpen) {
      setOpenedFilePath(undefined);
      if (!chatOpen) {
        setChatFocusSignal((count) => count + 1);
        toggleChatOpen(tableKey);
      }
      return;
    }
    if (!chatOpen) setChatFocusSignal((count) => count + 1);
    toggleChatOpen(tableKey);
  };
  const handleToggleNarrowChat = () => {
    if (!tableKey) return;
    if (filePaneOpen) {
      setOpenedFilePath(undefined);
      setNarrowChatTableKey(tableKey);
      setChatFocusSignal((count) => count + 1);
      return;
    }
    setNarrowChatTableKey((currentKey) => {
      const nextKey = currentKey === tableKey ? null : tableKey;
      if (nextKey !== null) setChatFocusSignal((count) => count + 1);
      return nextKey;
    });
  };
  const handleAnchoredToggle = hostCanSplitBaseChat
    ? handleToggleSplitChat
    : handleToggleNarrowChat;
  const handleOpenBaseRoute = (nextRoute: string) => {
    setNarrowChatTableKey(null);
    setActiveRoute(nextRoute);
    onRoute?.(nextRoute);
  };
  const renderAppFrame = (
    browserProps?: Pick<Parameters<typeof AppFrame>[0], "browserBridge" | "browserBridgeHandleRef">,
  ) => (
    <AppFrame
      workspace={workspace}
      app={current}
      environmentId={environmentId}
      surface={surface}
      active={active}
      reloadKey={reloadKey}
      route={desiredRoute}
      routeRevision={routeRevision}
      pin={isBase && sidebar ? { canToggle: sidebar.available, pinned: sidebar.added } : undefined}
      headerInsets={headerInsets}
      openMenuSignal={isBasePage ? openMenuSignal : 0}
      backSignal={isBasePage ? backSignal : 0}
      onHeader={isBasePage ? setBaseHeader : undefined}
      onTogglePin={isBase && sidebar ? sidebar.toggle : undefined}
      onOpenInNewWindow={onOpenInNewWindow}
      onCloseCard={onCloseCard}
      onHeaderHoverChange={onHeaderHoverChange}
      onOpenProjectFile={handleOpenProjectFile}
      browserBridge={browserProps?.browserBridge}
      browserBridgeHandleRef={browserProps?.browserBridgeHandleRef}
      onStatusChange={(status) => {
        if (status === "ready") {
          setFrameFailed(false);
          if (isBasePage && currentTable && !currentTableId) {
            refreshDetail();
          }
        } else {
          setConfirmedRoute(undefined);
          if (routeKey) useAppPanelRoutes.getState().clear(routeKey);
          setBaseHeader({});
          if (status === "failed" || status === "navigated") {
            setFrameFailed(true);
          }
        }
      }}
      reportRoute={(next) => {
        setConfirmedRoute(next);
        if (isBasePage && !baseTableFromRoute(next)) {
          setVisitedTableList(true);
          setBaseHeader({});
        }
        if (routeKey) {
          seenRouteKeysRef.current.add(routeKey);
          useAppPanelRoutes.getState().report(routeKey, next, routeRevision ?? 0);
        } else {
          setActiveRoute(next);
          onRoute?.(next);
        }
      }}
      renewAccess={async (assetMount) => {
        if (!target) return;
        const access = await runAppCommand(registry, getAppAccess, {
          ...target,
          input: {
            ...target.input,
            ...(assetMount ? { renewAssetMount: assetMount } : {}),
          },
        });
        if (access.snapshotId === current.snapshotId) return access;
        refreshDetail();
      }}
    />
  );
  const useDesktopBrowserShell = Boolean(
    surface !== "panel" &&
    current.manifest.browser &&
    isElectron &&
    typeof window !== "undefined" &&
    window.desktopBridge?.appBrowser,
  );
  const appFrame = useDesktopBrowserShell ? null : renderAppFrame();
  const filePane =
    filePaneOpen && project?.workspaceRoot ? (
      <BaseFilePane
        environmentId={environmentId}
        projectId={current.projectId}
        workspaceRoot={project.workspaceRoot}
        projectName={project.title}
        relativePath={openedFilePath ?? null}
        presentation={hostCanSplitFilePane ? "split" : "overlay"}
        reserveRightSpace={
          isBasePage && showAnchoredBaseChatToggle
            ? hostCanSplitBaseChat
              ? "always"
              : "md"
            : "none"
        }
        onSelectPath={(nextPath) => setOpenedFilePath(nextPath)}
        onClose={() => setOpenedFilePath(undefined)}
      />
    ) : null;
  return (
    <div
      ref={hostRef}
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1",
        surface === "panel" ? "flex-row" : "flex-col",
      )}
      data-app-view={surface}
    >
      <StandaloneApp
        embedded={surface === "panel" || useDesktopBrowserShell}
        app={current}
        environmentId={environmentId}
        frame={appFrame}
        projectBound
      >
        {surface === "window" ? <title>{current.name}</title> : null}
        {surface === "page" && sidebar ? (
          <AppPageHeader
            app={current}
            environmentId={environmentId}
            route={currentRoute}
            reloadKey={reloadKey}
            sidebar={sidebar}
            baseHeader={isBasePage ? baseHeader : undefined}
            narrowBaseChat={
              showHeaderBaseChatToggle
                ? {
                    open: narrowChatOpen,
                    attention: baseChatAttention,
                    onToggle: handleToggleNarrowChat,
                  }
                : undefined
            }
            visitedTableList={visitedTableList}
            onBaseBack={() => setBackSignal((count) => count + 1)}
            onBaseMore={() => setOpenMenuSignal((count) => count + 1)}
            viewOnly={workspace?.access.write.length === 0}
            forceShow={frameFailed}
            fromSpace={fromSpace}
            spaceReturnSearch={spaceReturnSearch}
          />
        ) : null}
        {surface === "window" ? (
          <div className="flex min-w-0 items-center gap-2 border-b border-border px-3 py-1.5">
            <AppIcon icon={current.icon} />
            <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{current.name}</h2>
            {workspace?.access.write.length === 0 ? <ViewOnly /> : null}
            <AppProblemIndicator
              app={current}
              environmentId={environmentId}
              reloadKey={reloadKey}
              placement="header"
            />
            <AppMenu
              app={current}
              environmentId={environmentId}
              route={currentRoute}
              beside={false}
              windowed
            />
            <AppPaneToggle />
          </div>
        ) : null}
        {surface === "page" ? (
          <ProjectMoveTargetNotices environmentId={environmentId} projectId={current.projectId} />
        ) : null}
        {isBasePage ? (
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-row">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">{appFrame}</div>
            {filePane}
            {showBaseChatPane && currentTable && currentTableId ? (
              <BaseChatPane
                key={tableKey ?? currentTableId}
                environmentId={environmentId}
                projectId={current.projectId}
                tableName={currentTable}
                tableId={currentTableId}
                createdByThreadId={currentTableEntry?.createdByThread}
                focusSignal={chatFocusSignal}
                presentation={showOverlayBaseChatPane ? "overlay" : "split"}
                onClose={showOverlayBaseChatPane ? () => setNarrowChatTableKey(null) : undefined}
                onOpenBaseRoute={handleOpenBaseRoute}
              />
            ) : null}
            {showAnchoredBaseChatToggle ? (
              <div
                data-base-chat-toggle-anchor=""
                className={cn(
                  "pointer-events-none absolute top-0 right-3 z-40 h-[var(--workspace-topbar-height)] items-center [-webkit-app-region:no-drag]",
                  hostCanSplitBaseChat ? "flex" : "hidden md:flex",
                )}
              >
                {sidebar?.added &&
                  !fromSpace &&
                  !frameFailed &&
                  !narrowMergedBase &&
                  !showBaseChatPane &&
                  !filePaneOpen && (
                    <div className="pointer-events-auto">
                      <AppPaneToggle />
                    </div>
                  )}
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toggle
                        variant="ghost"
                        size="sm"
                        pressed={showBaseChatPane}
                        onPressedChange={handleAnchoredToggle}
                        aria-label={
                          showBaseChatPane ? gt`Hide conversation` : gt`Open conversation`
                        }
                        className="pointer-events-auto"
                      />
                    }
                  >
                    <PanelRightIcon className="size-4" />
                  </TooltipTrigger>
                  <TooltipPopup side="bottom">
                    {showBaseChatPane ? gt`Hide conversation` : gt`Open conversation`}
                  </TooltipPopup>
                </Tooltip>
              </div>
            ) : null}
          </div>
        ) : surface === "panel" ? (
          <>
            {appFrame}
            {filePane}
          </>
        ) : useDesktopBrowserShell && current.manifest.browser ? (
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-row">
            <AppBrowserShell
              app={current}
              manifest={current.manifest.browser}
              environmentId={environmentId}
              key={JSON.stringify([environmentId, current.projectId, current.appId])}
              active={active && !filePaneOpen}
              projectBound
              frame={renderAppFrame()}
              renderAppFrame={renderAppFrame}
            />
            {filePane}
          </div>
        ) : (
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-row">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">{appFrame}</div>
            {filePane}
          </div>
        )}
      </StandaloneApp>
    </div>
  );
}

function LoadedPageView(props: LoadedAppViewProps) {
  const [activeRoute, setActiveRoute] = useState<string>();
  const currentRoute = props.onRoute ? props.route || activeRoute : (activeRoute ?? props.route);
  const sidebar = useAppSidebarToggle(
    props.current,
    props.environmentId,
    props.current.appId === BOTTEGA_BASE_APP_ID ? currentRoute : undefined,
  );
  return (
    <LoadedAppView
      {...props}
      sidebar={sidebar}
      activeRoute={activeRoute}
      onActiveRoute={setActiveRoute}
    />
  );
}

function LoadedBasePanelView(props: LoadedAppViewProps) {
  const headerInsets = useContext(MultiColumnBaseCardContext) ?? ZERO_BASE_HEADER_INSETS;
  const onCloseCard = useContext(MultiColumnBaseCardCloseContext) ?? undefined;
  const onHeaderHoverChange = useContext(MultiColumnBaseCardHeaderHoverContext) ?? undefined;
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const reportedRoute = useAppPanelRoutes((state) =>
    props.routeKey ? state.routes[props.routeKey] : undefined,
  );
  const currentRoute = reportedRoute ?? props.route;
  const sidebar = useAppSidebarToggle(props.current, props.environmentId, currentRoute);
  const openInNewWindow = () => {
    window.open(
      appWindowPath(
        props.current,
        props.environmentId === primaryEnvironmentId ? undefined : props.environmentId,
        currentRoute,
      ),
      "_blank",
      "popup,noopener,width=900,height=720",
    );
  };
  return (
    <LoadedAppView
      {...props}
      sidebar={sidebar}
      headerInsets={headerInsets}
      onOpenInNewWindow={openInNewWindow}
      onCloseCard={onCloseCard}
      onHeaderHoverChange={onHeaderHoverChange}
    />
  );
}

type FreshGrantGateState =
  | { readonly status: "refreshing" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly refreshedApp: AppDetail | null };

function AppDetailFreshGate({
  detail,
  target,
  cardEmbedded,
  viewProps,
  pendingHeader,
  pendingView,
}: {
  detail: AppDetail;
  target: LoadedAppViewProps["target"];
  cardEmbedded: boolean;
  viewProps: Omit<LoadedAppViewProps, "current">;
  pendingHeader: ReactNode;
  pendingView: ReactNode;
}) {
  const registry = useContext(RegistryContext);
  const [initialDetail] = useState(detail);
  const [gate, setGate] = useState<FreshGrantGateState>(() =>
    isAppDetailGrantExpired(detail, Date.now())
      ? { status: "refreshing" }
      : { status: "ready", refreshedApp: null },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch a fresh grant once before mounting a new AppFrame when the cached detail is expired; live frames renew their own grants inside AppFrame.
  useEffect(() => {
    if (gate.status !== "refreshing") return;
    if (!target) {
      let cancelled = false;
      void Promise.resolve().then(() => {
        if (!cancelled) setGate({ status: "failed" });
      });
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    const checkedAt = Date.now();
    void runAppCommand(registry, getAppAccess, target).then(
      (fresh) => {
        if (cancelled) return;
        if (isAppDetailGrantExpired(fresh, checkedAt)) {
          setGate({ status: "failed" });
          return;
        }
        setGate({ status: "ready", refreshedApp: fresh });
      },
      () => {
        if (!cancelled) setGate({ status: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gate.status, registry, target]);

  if (gate.status === "refreshing") return pendingView;
  if (gate.status === "failed") {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {pendingHeader}
        <div className="grid min-h-0 min-w-0 flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <div className="flex flex-col items-center gap-3">
            <p role="alert">
              <T>This app is unavailable.</T>
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setGate({ status: "refreshing" });
              }}
            >
              <T>Try again</T>
            </Button>
          </div>
        </div>
      </div>
    );
  }
  const current =
    gate.refreshedApp !== null && detail === initialDetail ? gate.refreshedApp : detail;
  const loadedProps: LoadedAppViewProps = { ...viewProps, current };
  if (loadedProps.surface === "page") return <LoadedPageView {...loadedProps} />;
  if (loadedProps.surface === "panel" && cardEmbedded && current.appId === BOTTEGA_BASE_APP_ID) {
    return <LoadedBasePanelView {...loadedProps} />;
  }
  return <LoadedAppView {...loadedProps} />;
}

export function AppView(props: Parameters<typeof ProjectAppView>[0]) {
  const installed = parseInstalledProjectKey(props.app.appId);
  if (installed)
    return (
      <InstalledProjectSurface
        {...installed}
        projectId={props.app.projectId}
        environmentId={props.environmentId ?? undefined}
        surface={props.surface}
        active={props.active ?? true}
      />
    );
  return <ProjectAppView {...props} />;
}
function ProjectAppView({
  app,
  environmentId,
  surface,
  threadRef,
  active = true,
  route,
  routeRevision,
  routeKey,
  onRoute,
  fromSpace,
  spaceReturnSearch,
  cardEmbedded = false,
}: {
  app: AppRef;
  environmentId: EnvironmentId | null;
  surface: AppSurface;
  threadRef?: ScopedThreadRef | undefined;
  active?: boolean | undefined;
  route?: string | undefined;
  routeRevision?: number | undefined;
  routeKey?: string | undefined;
  onRoute?: ((route: string) => void) | undefined;
  fromSpace?: boolean | undefined;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
  cardEmbedded?: boolean;
}) {
  const registry = useContext(RegistryContext);
  const { target, detail, summary } = useAppDetail(app, environmentId);
  const movedOutNotice = useProjectMovedOutNotice(environmentId, app.projectId);
  if (movedOutNotice && environmentId) {
    const staleTableName =
      app.appId === BOTTEGA_BASE_APP_ID && route ? baseTableFromRoute(route) : undefined;
    const staleTableId = staleTableName
      ? detail.data?.baseTables
          ?.find((entry) => baseTableNameKey(entry.name) === baseTableNameKey(staleTableName))
          ?.tableId?.trim() || undefined
      : undefined;
    return (
      <ProjectMovedOutStaleView
        sourceEnvironmentId={environmentId}
        notice={movedOutNotice}
        projectTitle={detail.data?.projectName}
        appId={app.appId}
        route={route}
        sourceTableId={staleTableId}
      />
    );
  }
  const showSpacePendingHeader =
    surface === "page" && app.appId === BOTTEGA_BASE_APP_ID && fromSpace;
  const pendingHeader = showSpacePendingHeader ? (
    <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
      <Link
        to="/apps/space"
        search={spaceReturnSearch ?? {}}
        className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        <T>Space</T>
      </Link>
      <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
        <T>Base</T>
      </h1>
    </WorkspacePageHeader>
  ) : null;
  const pendingView = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {pendingHeader}
      <div className="grid min-h-0 min-w-0 flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
        {detail.error ? (
          <p role="alert">
            <T>This app is unavailable.</T>
          </p>
        ) : (
          <p role="status">
            <T>Loading app…</T>
          </p>
        )}
      </div>
    </div>
  );
  const fileApp = summary?.hasProjectFiles
    ? summary
    : detail.data?.manifest.projectFiles
      ? detail.data
      : undefined;
  if (fileApp && environmentId && target) {
    return (
      <WorkspaceGate
        key={JSON.stringify([environmentId, app.projectId, app.appId])}
        environmentId={environmentId}
        owner={{ kind: "project", projectId: app.projectId, appId: app.appId }}
        projectName={fileApp.projectName}
        name={fileApp.name}
        load={async () => ({ detail: await runAppCommand(registry, getAppAccess, target) })}
      >
        {({ detail: current }, workspace) => {
          const props = {
            target,
            current,
            workspace,
            refreshDetail: detail.refresh,
            environmentId,
            surface,
            threadRef,
            active,
            route,
            routeRevision,
            routeKey,
            onRoute,
            fromSpace,
            spaceReturnSearch,
          };
          return surface === "page" ? <LoadedPageView {...props} /> : <LoadedAppView {...props} />;
        }}
      </WorkspaceGate>
    );
  }
  if (detail.error || !detail.data || !environmentId) {
    return pendingView;
  }
  const snapshotKey = `${environmentId}:${detail.data.projectId}:${detail.data.appId}:${detail.data.snapshotId}`;
  return (
    <AppDetailFreshGate
      key={snapshotKey}
      detail={detail.data}
      target={target}
      cardEmbedded={cardEmbedded}
      viewProps={{
        target,
        refreshDetail: detail.refresh,
        environmentId,
        surface,
        threadRef,
        active,
        route,
        routeRevision,
        routeKey,
        onRoute,
        fromSpace,
        spaceReturnSearch,
      }}
      pendingHeader={pendingHeader}
      pendingView={pendingView}
    />
  );
}

export function AppPanelSurfaces({
  surfaces,
  warmEntries,
  activeSurfaceId,
  appSurfaceActive = true,
  hostScopeKey,
  threadRef,
  cardEmbedded = false,
}: {
  surfaces: ReadonlyArray<RightPanelSurface>;
  warmEntries?: ReadonlyArray<WarmPanelAppEntry> | undefined;
  activeSurfaceId: string | null;
  appSurfaceActive?: boolean;
  hostScopeKey?: string | undefined;
  threadRef: ScopedThreadRef;
  cardEmbedded?: boolean;
}) {
  const entries =
    warmEntries ??
    surfaces
      .filter(
        (surface): surface is Extract<RightPanelSurface, { kind: "app" }> => surface.kind === "app",
      )
      .toSorted((left, right) => left.id.localeCompare(right.id))
      .map((surface) => ({
        surface,
        threadRef,
        hostScopeKey: hostScopeKey ?? `${threadRef.environmentId}:${surface.projectId}`,
        active: appSurfaceActive,
      }));
  return entries.map((entry) => {
    const selected = entry.active && activeSurfaceId === entry.surface.id;
    return (
      <div
        key={`${entry.hostScopeKey}:${entry.surface.id}`}
        hidden={!selected}
        className={
          selected
            ? cn(
                "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background",
                !cardEmbedded && INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS,
              )
            : undefined
        }
      >
        <AppView
          app={entry.surface}
          environmentId={entry.threadRef.environmentId}
          surface="panel"
          threadRef={entry.threadRef}
          active={entry.active}
          routeKey={appPanelRouteKey(scopedThreadKey(entry.threadRef), entry.surface.id)}
          route={entry.surface.route}
          routeRevision={entry.surface.routeRevision}
          cardEmbedded={cardEmbedded}
        />
      </div>
    );
  });
}

export function AppPage({
  app,
  environmentId,
  route,
  fromSpace = false,
  spaceReturnSearch,
}: {
  app: AppRef;
  environmentId?: EnvironmentId | undefined;
  route?: string | undefined;
  fromSpace?: boolean;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
}) {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const navigate = useNavigate({ from: "/apps/$projectId/$appId" });
  return (
    <SidebarInset>
      <AppView
        key={JSON.stringify([environmentId ?? primary, app.projectId, app.appId])}
        app={app}
        environmentId={environmentId ?? primary}
        surface="page"
        route={route}
        fromSpace={fromSpace}
        spaceReturnSearch={spaceReturnSearch}
        onRoute={(next) => {
          if (next === (route ?? "")) return;
          void navigate({
            search: ({ route: _previousRoute, ...previous }) => ({
              ...previous,
              ...(next ? { route: next } : {}),
            }),
            replace: true,
            resetScroll: false,
          });
        }}
      />
    </SidebarInset>
  );
}

export function AppWindowPage({
  app,
  environmentId,
  route,
}: {
  app: AppRef;
  environmentId: EnvironmentId | null | undefined;
  route?: string | undefined;
}) {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  return (
    <main className="flex h-dvh min-w-0 flex-col">
      <AppView
        app={app}
        environmentId={environmentId === undefined ? primary : environmentId}
        surface="window"
        route={route}
      />
    </main>
  );
}
