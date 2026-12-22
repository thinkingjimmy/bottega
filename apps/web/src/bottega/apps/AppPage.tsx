/**
 * [INPUT]: Published App references, the panel tab list, and the authenticated environment.
 * [OUTPUT]: Full-page, persistent panel, and independent-window presentations of AppFrame, with back links to Base or the App's listing.
 * [POS]: Route and right-panel boundary for the shared runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  type AppDetail,
  type AppRef,
  type BaseHeader,
  type BaseHeaderInsets,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { AppWindow, ChevronLeft, Ellipsis, MessageSquareIcon, PanelRightIcon } from "lucide-react";
import { useContext, useEffect, useRef, useState, type RefObject } from "react";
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
import { AppFrame } from "./AppFrame";
import { AppProblemIndicator, appReloadKey } from "./AppProblem";
import type { AppOpenProjectFileStatus, AppProjectFileOpenRequest, AppSurface } from "./appBridge";
import { AppMenu, useAppDetail, useAppSidebarToggle } from "./appNavigation";
import { MultiColumnBaseCardContext } from "./baseCardContext";
import { appPanelRouteKey, useAppPanelRoutes } from "./routes/appPanelRoutes";
import { appWindowPath } from "./routes/appWindowPath";
import { appErrors, getAppAccess, runAppCommand } from "./appRpc";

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
  const narrowMergedBase = Boolean(isBase && !forceShow && baseHeader?.narrow && baseHeader.title);
  const hideForPinnedBase =
    !narrowMergedBase &&
    !fromSpace &&
    isPinnedBaseTable &&
    !forceShow &&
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
      <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{app.name}</h1>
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
    </WorkspacePageHeader>
  );
}

type LoadedAppViewProps = {
  current: AppDetail;
  target: ReturnType<typeof useAppDetail>["target"];
  refreshDetail: () => void;
  environmentId: EnvironmentId;
  surface: AppSurface;
  threadRef?: ScopedThreadRef | undefined;
  route?: string | undefined;
  routeRevision?: number | undefined;
  routeKey?: string | undefined;
  onRoute?: ((route: string) => void) | undefined;
  fromSpace?: boolean | undefined;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
};

function LoadedAppView({
  current,
  target,
  refreshDetail,
  environmentId,
  surface,
  threadRef,
  route,
  routeRevision,
  routeKey,
  onRoute,
  fromSpace,
  spaceReturnSearch,
  sidebar,
  headerInsets,
  onOpenInNewWindow,
  activeRoute: controlledActiveRoute,
  onActiveRoute,
}: LoadedAppViewProps & {
  sidebar?: ReturnType<typeof useAppSidebarToggle> | undefined;
  headerInsets?: BaseHeaderInsets | undefined;
  onOpenInNewWindow?: (() => void) | undefined;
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
  const [baseHeader, setBaseHeader] = useState<BaseHeader>({});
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
  const appFrame = (
    <AppFrame
      app={current}
      environmentId={environmentId}
      surface={surface}
      reloadKey={reloadKey}
      route={route}
      routeRevision={routeRevision}
      pin={isBase && sidebar ? { canToggle: sidebar.available, pinned: sidebar.added } : undefined}
      headerInsets={headerInsets}
      openMenuSignal={isBasePage ? openMenuSignal : 0}
      backSignal={isBasePage ? backSignal : 0}
      onHeader={isBasePage ? setBaseHeader : undefined}
      onTogglePin={isBase && sidebar ? sidebar.toggle : undefined}
      onOpenInNewWindow={onOpenInNewWindow}
      onOpenProjectFile={handleOpenProjectFile}
      onStatusChange={(status) => {
        if (status === "ready") {
          setFrameFailed(false);
          if (isBasePage && currentTable && !currentTableId) {
            refreshDetail();
          }
        } else {
          setBaseHeader({});
          if (status === "failed" || status === "navigated") {
            setFrameFailed(true);
          }
        }
      }}
      reportRoute={(next) => {
        if (isBasePage && !baseTableFromRoute(next)) {
          setVisitedTableList(true);
          setBaseHeader({});
        }
        if (routeKey) {
          useAppPanelRoutes.getState().report(routeKey, next);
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
          forceShow={frameFailed}
          fromSpace={fromSpace}
          spaceReturnSearch={spaceReturnSearch}
        />
      ) : null}
      {surface === "window" ? (
        <div className="flex min-w-0 items-center gap-2 border-b border-border px-3 py-1.5">
          <AppWindow className="size-4 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{current.name}</h2>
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
        </div>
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
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Toggle
                      variant="ghost"
                      size="sm"
                      pressed={showBaseChatPane}
                      onPressedChange={handleAnchoredToggle}
                      aria-label={showBaseChatPane ? gt`Hide conversation` : gt`Open conversation`}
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
      ) : (
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">{appFrame}</div>
          {filePane}
        </div>
      )}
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
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const reportedRoute = useAppPanelRoutes((state) =>
    props.routeKey ? state.routes[props.routeKey] : undefined,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears confirmed Base table route on unmount so reopening Base shows host fallback menu until Base confirms a live table.
  useEffect(() => {
    const key = props.routeKey;
    if (!key) return;
    return () => {
      useAppPanelRoutes.getState().clear(key);
    };
  }, [props.routeKey]);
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
    />
  );
}

export function AppView({
  app,
  environmentId,
  surface,
  threadRef,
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
  route?: string | undefined;
  routeRevision?: number | undefined;
  routeKey?: string | undefined;
  onRoute?: ((route: string) => void) | undefined;
  fromSpace?: boolean | undefined;
  spaceReturnSearch?: SpaceRouteSearch | undefined;
  cardEmbedded?: boolean;
}) {
  const { target, detail } = useAppDetail(app, environmentId);
  if (detail.error || !detail.data || !environmentId) {
    const showSpacePendingHeader =
      surface === "page" && app.appId === BOTTEGA_BASE_APP_ID && fromSpace;
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {showSpacePendingHeader ? (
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
        ) : null}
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
  }
  const viewProps: LoadedAppViewProps = {
    current: detail.data,
    target,
    refreshDetail: detail.refresh,
    environmentId,
    surface,
    threadRef,
    route,
    routeRevision,
    routeKey,
    onRoute,
    fromSpace,
    spaceReturnSearch,
  };
  if (surface === "page") return <LoadedPageView {...viewProps} />;
  if (surface === "panel" && cardEmbedded && detail.data.appId === BOTTEGA_BASE_APP_ID) {
    return <LoadedBasePanelView {...viewProps} />;
  }
  return <LoadedAppView {...viewProps} />;
}

export function AppPanelSurfaces({
  surfaces,
  activeSurfaceId,
  threadRef,
  cardEmbedded = false,
}: {
  surfaces: ReadonlyArray<RightPanelSurface>;
  activeSurfaceId: string | null;
  threadRef: ScopedThreadRef;
  cardEmbedded?: boolean;
}) {
  return surfaces.map((surface) => {
    if (surface.kind !== "app") return null;
    const selected = activeSurfaceId === surface.id;
    return (
      <div
        key={`${scopedThreadKey(threadRef)}:${surface.id}`}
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
          app={surface}
          environmentId={threadRef.environmentId}
          surface="panel"
          threadRef={threadRef}
          routeKey={appPanelRouteKey(scopedThreadKey(threadRef), surface.id)}
          route={surface.route}
          routeRevision={surface.routeRevision}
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
