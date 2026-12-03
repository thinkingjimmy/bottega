/**
 * [INPUT]: Published App references, the panel tab list, and the authenticated environment.
 * [OUTPUT]: Full-page, persistent panel, and independent-window presentations of AppFrame, with back links to Base or the App's listing.
 * [POS]: Route and right-panel boundary for the shared runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  BOTTEGA_BASE_APP_ID,
  type AppRef,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import { T } from "gt-react";
import { AppWindow, ChevronLeft } from "lucide-react";
import { useContext, useState } from "react";
import { SidebarInset } from "../../components/ui/sidebar";
import { WorkspacePageHeader } from "../../components/WorkspacePageHeader";
import { isElectron } from "../../env";
import type { RightPanelSurface } from "../../rightPanelStore";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { AppFrame } from "./AppFrame";
import { AppProblemIndicator, appReloadKey } from "./AppProblem";
import type { AppSurface } from "./appBridge";
import { AppMenu, useAppDetail } from "./appNavigation";
import { appPanelRouteKey, useAppPanelRoutes } from "./routes/appPanelRoutes";
import { getAppAccess, runAppCommand } from "./appRpc";

function AppView({
  app,
  environmentId,
  surface,
  route,
  routeRevision,
  routeKey,
  onRoute,
}: {
  app: AppRef;
  environmentId: EnvironmentId | null;
  surface: AppSurface;
  route?: string | undefined;
  routeRevision?: number | undefined;
  routeKey?: string | undefined;
  onRoute?: ((route: string) => void) | undefined;
}) {
  const registry = useContext(RegistryContext);
  const [activeRoute, setActiveRoute] = useState<string>();
  const { target, detail } = useAppDetail(app, environmentId);
  if (detail.error || !detail.data || !environmentId) {
    return (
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
    );
  }
  const current = detail.data;
  const isBase = current.appId === BOTTEGA_BASE_APP_ID;
  const backLink = isBase
    ? ({ to: "/apps/base", search: {} } as const)
    : ({
        to: "/apps/catalog/$entry",
        params: { entry: current.appId },
        search: { projectId: current.projectId, environmentId },
      } as const);
  const reloadKey = routeKey ?? appReloadKey(surface, environmentId, app);
  const problem = (
    <AppProblemIndicator
      app={current}
      environmentId={environmentId}
      reloadKey={reloadKey}
      placement="header"
    />
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-app-view={surface}>
      {surface === "window" ? <title>{current.name}</title> : null}
      {surface === "page" ? (
        <WorkspacePageHeader electron={isElectron}>
          <Link
            {...backLink}
            className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
            {isBase ? <T>All Base</T> : <T>App details</T>}
          </Link>
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{current.name}</h1>
          {problem}
          <div className="[-webkit-app-region:no-drag]">
            <AppMenu app={current} environmentId={environmentId} route={activeRoute ?? route} />
          </div>
        </WorkspacePageHeader>
      ) : null}
      {surface === "window" ? (
        <div className="flex min-w-0 items-center gap-2 border-b border-border px-3 py-1.5">
          <AppWindow className="size-4 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{current.name}</h2>
          {problem}
          <AppMenu
            app={current}
            environmentId={environmentId}
            route={activeRoute ?? route}
            beside={false}
            windowed
          />
        </div>
      ) : null}
      <AppFrame
        app={current}
        environmentId={environmentId}
        surface={surface}
        reloadKey={reloadKey}
        route={route}
        routeRevision={routeRevision}
        reportRoute={(next) => {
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
          detail.refresh();
        }}
      />
    </div>
  );
}

export function AppPanelSurfaces({
  surfaces,
  activeSurfaceId,
  threadRef,
}: {
  surfaces: ReadonlyArray<RightPanelSurface>;
  activeSurfaceId: string | null;
  threadRef: ScopedThreadRef;
}) {
  return surfaces.map((surface) => {
    if (surface.kind !== "app") return null;
    const selected = activeSurfaceId === surface.id;
    return (
      <div
        key={`${scopedThreadKey(threadRef)}:${surface.id}`}
        hidden={!selected}
        className={selected ? "flex min-h-0 min-w-0 flex-1 flex-col" : undefined}
      >
        <AppView
          app={surface}
          environmentId={threadRef.environmentId}
          surface="panel"
          routeKey={appPanelRouteKey(scopedThreadKey(threadRef), surface.id)}
          route={surface.route}
          routeRevision={surface.routeRevision}
        />
      </div>
    );
  });
}

export function AppPage({
  app,
  environmentId,
  route,
}: {
  app: AppRef;
  environmentId?: EnvironmentId | undefined;
  route?: string | undefined;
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
