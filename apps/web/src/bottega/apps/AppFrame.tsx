/**
 * [INPUT]: A published App, its route, appearance settings, and the authenticated environment.
 * [OUTPUT]: A sandboxed App iframe with per-document resource renewal, safe parent-window downloads, fullscreen playback, reconnect status, and reloads requested by AppProblem.
 * [POS]: Shared by page, panel, and window surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  APP_ASSET_GRANT_TTL_MS,
  APP_INSTALLED_ASSET_ROUTE_PREFIX,
  BOTTEGA_BASE_APP_ID,
  isStrictSandboxAppManifest,
  type AppDetail,
  type BaseHeader,
  type BaseHeaderInsets,
  type BasePinState,
} from "@t3tools/contracts/bottega";
import { T, useLocale } from "gt-react";
import {
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Button } from "../../components/ui/button";
import { isElectron } from "../../env";
import { useTheme } from "../../hooks/useTheme";
import { useEnvironmentHttpBaseUrl } from "../../state/environments";
import {
  saveProjectSelection,
  type SavedBaseSelection,
} from "@t3tools/client-runtime/bottega/base-access";
import { BaseConversationDialog } from "../baseAccess/BaseConversations";
import { baseClient } from "../baseAccess/client";
import { useAppAiHost, aiDocument } from "./AppAiAccess";
import { bridgeRpc } from "./appRpc";
import { downloadAppAttachmentInBrowser } from "./appAttachmentDownload.logic";
import {
  attachAppBridge,
  type AppAccess,
  type AppBrowserBridgeController,
  type AppBrowserBridgePushHandle,
  type AppDbTarget,
  type AppOpenProjectFileStatus,
  type AppProjectFileOpenRequest,
  type AppSurface,
} from "./appBridge";
import { createAppAccessRenewal } from "./appAccessRenewal.logic";
import { useAppReloadRequest } from "./AppProblem";
import { AppTaskPane } from "./authoring/AppTaskPane";
import { useIsProjectWriteLockedByMove } from "../projectMove/projectMoveStore";

const grantRefreshLeadTime = 5 * 60_000;
const grantRefreshInterval = APP_ASSET_GRANT_TTL_MS - grantRefreshLeadTime;
const grantRetryInterval = 30_000;
const readyTimeout = 12_000;

import type { WorkspaceFrame } from "./WorkspaceAccess";
export type AppFrameStatus = "loading" | "ready" | "failed" | "navigated";

type FrameProps = {
  app: AppDetail;
  environmentId: EnvironmentId;
  surface: AppSurface;
  /** False while parked hidden across same-project thread switches. */
  active?: boolean | undefined;
  route?: string | undefined;
  routeRevision?: number | undefined;
  pin?: BasePinState | undefined;
  headerInsets?: BaseHeaderInsets | undefined;
  openMenuSignal?: number | undefined;
  backSignal?: number | undefined;
  onHeader?: ((header: BaseHeader) => void) | undefined;
  onTogglePin?: (() => Promise<void> | void) | undefined;
  onOpenInNewWindow?: (() => Promise<void> | void) | undefined;
  onCloseCard?: (() => Promise<void> | void) | undefined;
  onHeaderHoverChange?: ((hovered: boolean) => void) | undefined;
  onOpenProjectFile?:
    | ((
        request: AppProjectFileOpenRequest,
      ) => Promise<AppOpenProjectFileStatus> | AppOpenProjectFileStatus)
    | undefined;
  reportRoute?: ((route: string) => void) | undefined;
  onStatusChange?: ((status: AppFrameStatus) => void) | undefined;
  browserBridge?: AppBrowserBridgeController | undefined;
  browserBridgeHandleRef?: RefObject<AppBrowserBridgePushHandle | null> | undefined;
  workspace?: WorkspaceFrame | undefined;
  dbTarget?: AppDbTarget | undefined;
  renewAccess: (assetMount?: string) => Promise<AppDetail | undefined>;
  reloadKey: string;
};

export function AppFrame(props: FrameProps) {
  const address = useEnvironmentHttpBaseUrl(props.environmentId);
  // A document is bound to its original mount. WorkspaceGate preserves the paused
  // editor across a route change until the user chooses to reopen it.
  const [lastAddress, setLastAddress] = useState(address);
  if (address && !lastAddress) setLastAddress(address);
  const httpBaseUrl = props.workspace ? (lastAddress ?? address) : address;
  const { app, environmentId, surface, dbTarget } = props;
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" data-app-surface={surface}>
      {httpBaseUrl ? (
        <AppDocument
          key={JSON.stringify([
            environmentId,
            app.projectId,
            app.appId,
            app.snapshotId,
            app.activationId,
            httpBaseUrl,
            dbTarget?.kind === "installedProject"
              ? [
                  "installedProject",
                  dbTarget.ref.bindingId,
                  dbTarget.ref.activationId,
                  dbTarget.ref.installationId,
                ]
              : dbTarget?.kind === "appData"
                ? ["appData", dbTarget.environmentId, dbTarget.dataId]
                : ["project", dbTarget?.projectId ?? app.projectId],
          ])}
          {...props}
          httpBaseUrl={httpBaseUrl}
        />
      ) : (
        <p role="status" className="p-6 text-center text-sm text-muted-foreground">
          <T>Loading app…</T>
        </p>
      )}
    </section>
  );
}

function accessUrls(app: AppDetail, httpBaseUrl: string, session: string): AppAccess | undefined {
  try {
    const host = new URL(httpBaseUrl);
    const entry = new URL(app.entryUrl, host);
    const files = new URL(app.fileUrlPrefix, host);
    if (entry.origin !== host.origin || files.origin !== host.origin) return;
    entry.searchParams.set("bottega", session);
    entry.searchParams.set("parent", window.origin);
    return { entryUrl: entry.href, fileUrlPrefix: files.href, expiresAt: app.accessExpiresAt };
  } catch {
    return undefined;
  }
}

function AppDocument({
  app,
  environmentId,
  surface,
  active = true,
  httpBaseUrl,
  route = "",
  routeRevision = 0,
  pin,
  headerInsets,
  openMenuSignal = 0,
  backSignal = 0,
  onHeader,
  onTogglePin,
  onOpenInNewWindow,
  onCloseCard,
  onHeaderHoverChange,
  onOpenProjectFile,
  reportRoute,
  onStatusChange,
  browserBridge,
  browserBridgeHandleRef,
  dbTarget,
  workspace,
  renewAccess,
  reloadKey,
}: FrameProps & { httpBaseUrl: string }) {
  const registry = useContext(RegistryContext);
  const locale = useLocale();
  const dbEnvironmentId = dbTarget?.kind === "appData" ? dbTarget.environmentId : environmentId;
  const canWriteProjectRows = useAtomValue(bridgeRpc.exec.permissionAtom(environmentId));
  const canMigrateProject = useAtomValue(bridgeRpc.migrate.permissionAtom(environmentId));
  const canWriteAppDataRows = useAtomValue(bridgeRpc.appDataExec.permissionAtom(dbEnvironmentId));
  const canMigrateAppData = useAtomValue(bridgeRpc.appDataMigrate.permissionAtom(dbEnvironmentId));
  const canWriteRows = dbTarget?.kind === "appData" ? canWriteAppDataRows : canWriteProjectRows;
  const canMigrate = dbTarget?.kind === "appData" ? canMigrateAppData : canMigrateProject;
  const canUpload = useAtomValue(bridgeRpc.put.permissionAtom(environmentId));
  const canReadProjectFiles = useAtomValue(
    bridgeRpc.resolveProjectFile.permissionAtom(environmentId),
  );
  const canSearchProjectFiles = useAtomValue(
    bridgeRpc.searchProjectFiles.permissionAtom(environmentId),
  );
  const canOpenProjectFile = Boolean(onOpenProjectFile && canReadProjectFiles);
  const writeLockedByMove = useIsProjectWriteLockedByMove(environmentId, app.projectId);
  const fileAccess =
    workspace?.access && writeLockedByMove
      ? { ...workspace.access, write: [], reason: "read_only" as const }
      : workspace?.access;
  const canWrite =
    !workspace?.paused &&
    (dbTarget?.kind === "installedProject"
      ? (workspace ? workspace.access.write.length > 0 : dbTarget.canWrite) && !writeLockedByMove
      : dbTarget?.kind === "appData"
        ? canWriteRows && canMigrate
        : canWriteRows && canMigrate && canUpload && !writeLockedByMove);
  const { resolvedTheme: theme } = useTheme();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const ai = useAppAiHost(
    environmentId,
    aiDocument(app, dbTarget, fileAccess),
    active && !workspace?.paused,
    frameRef,
  );
  const bridge = useRef<ReturnType<typeof attachAppBridge> | undefined>(undefined);
  const [session] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
      n.toString(16).padStart(8, "0"),
    ).join(""),
  );
  const [initialAccess] = useState(() => accessUrls(app, httpBaseUrl, session));
  const [document, setDocument] = useState({
    src: initialAccess?.entryUrl,
    revision: 0,
    channel: app.desktopChannel,
  });
  const latestChannel = useRef(app.desktopChannel);
  const { src, revision } = document;
  const needsDesktopNetworkGuard = Boolean(
    (app.desktopChannel ||
      isStrictSandboxAppManifest(app.manifest, {
        installed: app.entryUrl.includes(`${APP_INSTALLED_ASSET_ROUTE_PREFIX}/`),
      })) &&
    (isElectron || typeof window.desktopBridge !== "undefined"),
  );
  const missingDesktopNetworkGuard =
    needsDesktopNetworkGuard && !window.desktopBridge?.appBrowser?.registerRestrictedFrame;
  const guardKey = src ? `${session}:${revision}:${src}` : undefined;
  const [networkGuardReadyKey, setNetworkGuardReadyKey] = useState<string | undefined>(() =>
    needsDesktopNetworkGuard ? undefined : guardKey,
  );
  const [status, setStatus] = useState<AppFrameStatus>(
    src && !missingDesktopNetworkGuard ? "loading" : "failed",
  );
  const effectiveStatus: AppFrameStatus = missingDesktopNetworkGuard ? "failed" : status;
  const notifyStatus = useEffectEvent((next: AppFrameStatus) => {
    onStatusChange?.(next);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Report iframe load/bridge failure state to host chrome.
  useEffect(() => {
    notifyStatus(effectiveStatus);
  }, [effectiveStatus]);
  const [task, setTask] = useState<import("@t3tools/contracts/baseSchemas").ThreadId>();
  const access = useRef(initialAccess);
  const refreshAt = useRef(app.accessExpiresAt - grantRefreshLeadTime);
  const [renew] = useState(createAppAccessRenewal);

  function documentMount() {
    return (
      bridge.current?.assetMount() ??
      (src && new URL(src).pathname.split("/").find((part) => part.startsWith("~")))
    );
  }

  function refreshAccess() {
    return renew({
      readMount: documentMount,
      request: (assetMount) =>
        renewAccess(assetMount)
          .then((detail) => {
            if (
              !detail ||
              detail.projectId !== app.projectId ||
              detail.appId !== app.appId ||
              detail.snapshotId !== app.snapshotId ||
              detail.activationId !== app.activationId ||
              workspace?.paused
            )
              return;
            latestChannel.current = detail.desktopChannel;
            return accessUrls(detail, httpBaseUrl, session);
          })
          .finally(workspace?.recheck),
      apply: (next) => {
        access.current = next;
        const now = Date.now();
        refreshAt.current =
          next.expiresAt > now
            ? Math.min(next.expiresAt - grantRefreshLeadTime, now + grantRefreshInterval)
            : now + grantRefreshInterval;
        bridge.current?.setAccess(next);
      },
    });
  }

  async function retry() {
    const next = await refreshAccess();
    if (!next) return;
    setStatus("loading");
    setDocument((previous) => ({
      src: next.entryUrl,
      revision: previous.revision + 1,
      channel: latestChannel.current,
    }));
  }
  useAppReloadRequest(reloadKey, () => void retry());

  const readContext = useEffectEvent(() => ({
    locale,
    theme,
    surface,
    route,
    routeRevision,
    canWrite,
    aiHost: ai.host,
    workspace: fileAccess,
    paused: workspace?.paused,
    ...(pin ? { pin } : {}),
    ...(headerInsets ? { headerInsets } : {}),
  }));
  const refreshInEffect = useEffectEvent(refreshAccess);
  const reportRouteInEffect = useEffectEvent((next: string) => reportRoute?.(next));
  const handleHeader = useEffectEvent((header: BaseHeader) => onHeader?.(header));
  const handleTogglePin = useEffectEvent(async () => {
    await onTogglePin?.();
  });
  const handleOpenInNewWindow = useEffectEvent(async () => {
    await onOpenInNewWindow?.();
  });
  const handleCloseCard = useEffectEvent(async () => {
    await onCloseCard?.();
  });
  const handleHeaderHover = useEffectEvent((hovered: boolean) => {
    onHeaderHoverChange?.(hovered);
  });
  const handleOpenProjectFile = useEffectEvent(
    async (request: AppProjectFileOpenRequest): Promise<AppOpenProjectFileStatus> =>
      (await onOpenProjectFile?.(request)) ?? "unavailable",
  );
  const handleBrowserCapabilities = useEffectEvent(
    () =>
      browserBridge?.capabilities() ?? {
        view: "unsupported" as const,
        observe: "unsupported" as const,
        decorate: "unsupported" as const,
      },
  );
  const handleBrowserGetState = useEffectEvent(
    () =>
      browserBridge?.getState() ?? {
        viewOpen: false,
        detailOpen: false,
        panelOpen: false,
        canGoBack: false,
        canGoForward: false,
        status: "unavailable" as const,
        capabilities: handleBrowserCapabilities(),
      },
  );
  const handleBrowserOpen = useEffectEvent(async () => {
    if (!browserBridge) throw new Error("Browser view is not available.");
    return browserBridge.open();
  });
  const handleBrowserSetObserveSubscribed = useEffectEvent(async (subscribed: boolean) => {
    if (!browserBridge) return handleBrowserGetState();
    return browserBridge.setObserveSubscribed(subscribed);
  });
  const handleBrowserReadThumbnail = useEffectEvent(
    async (ref: string) => (await browserBridge?.readThumbnail?.(ref)) ?? null,
  );
  const handleBrowserOpenDetail = useEffectEvent(async (path: string) => {
    if (!browserBridge) throw new Error("Browser detail view is not available.");
    return browserBridge.openDetail(path);
  });
  const handleBrowserCloseDetail = useEffectEvent(async () => {
    await browserBridge?.closeDetail();
  });
  const handleBrowserClose = useEffectEvent(async () => {
    await browserBridge?.close();
  });
  const [question, setQuestion] = useState<SavedBaseSelection>();
  const mount = useEffectEvent(
    (frame: HTMLIFrameElement, onReady: () => void, signal: AbortSignal) =>
      attachAppBridge({
        frame,
        session,
        registry,
        environmentId,
        app,
        context: readContext,
        onAccessInvalidated: workspace?.recheck,
        access: () => access.current,
        renewAccess: refreshInEffect,
        onReady,
        onTask: setTask,
        onRoute: reportRouteInEffect,
        onDownloadAttachment: ({ id, url, name }) =>
          downloadAppAttachmentInBrowser({
            id,
            url,
            name,
            document: frame.ownerDocument,
            signal,
          }),
        onAskBase: async (selection) => {
          const saved = await saveProjectSelection(
            await baseClient(environmentId),
            app.projectId,
            selection,
          );
          if (!signal.aborted) setQuestion(saved);
        },
        ...(onHeader ? { onHeader: handleHeader } : {}),
        ...(onTogglePin ? { onTogglePin: handleTogglePin } : {}),
        ...(onOpenInNewWindow ? { onOpenInNewWindow: handleOpenInNewWindow } : {}),
        ...(onCloseCard ? { onCloseCard: handleCloseCard } : {}),
        ...(onHeaderHoverChange ? { onHeaderHover: handleHeaderHover } : {}),
        onOpenProjectFile: handleOpenProjectFile,
        canOpenProjectFile,
        canSearchProjectFiles,
        prefetchBaseCatalog: app.appId === BOTTEGA_BASE_APP_ID,
        ...(dbTarget ? { dbTarget } : {}),
        ...(browserBridge
          ? {
              browser: {
                capabilities: handleBrowserCapabilities,
                getState: handleBrowserGetState,
                open: handleBrowserOpen,
                setObserveSubscribed: handleBrowserSetObserveSubscribed,
                readThumbnail: handleBrowserReadThumbnail,
                openDetail: handleBrowserOpenDetail,
                closeDetail: handleBrowserCloseDetail,
                close: handleBrowserClose,
              },
            }
          : {}),
      }),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Register strict-sandbox App prefixes in Electron's centralized webRequest guard before loading the iframe document.
  useLayoutEffect(() => {
    if (!needsDesktopNetworkGuard || !src || !guardKey) return;
    const appBrowser = window.desktopBridge?.appBrowser;
    if (!appBrowser?.registerRestrictedFrame) return;
    const registrationId = `app-frame:${session}:${revision}`;
    let cancelled = false;
    void appBrowser
      .registerRestrictedFrame({
        registrationId,
        frameUrl: src,
        ...(document.channel ? { desktopChannel: document.channel } : {}),
      })
      .then(
        (registered) => {
          if (cancelled) return;
          if (registered === true) {
            setNetworkGuardReadyKey(guardKey);
          } else {
            setStatus("failed");
          }
        },
        () => {
          if (!cancelled) setStatus("failed");
        },
      );
    return () => {
      cancelled = true;
      void appBrowser.unregisterRestrictedFrame(registrationId).catch(() => {});
    };
  }, [guardKey, needsDesktopNetworkGuard, revision, session, src, document.channel]);

  const effectiveFrameSrc = needsDesktopNetworkGuard
    ? networkGuardReadyKey === guardKey
      ? src
      : undefined
    : src;

  const publishBrowserBridgeHandle = useEffectEvent((handle: AppBrowserBridgePushHandle | null) => {
    if (browserBridgeHandleRef) browserBridgeHandleRef.current = handle;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Attach the channel before the iframe document executes.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || !document.src) return;
    if (needsDesktopNetworkGuard && networkGuardReadyKey !== guardKey) return;
    const downloads = new AbortController();
    let deadline = window.setTimeout(() => setStatus("failed"), readyTimeout);
    let firstLoad = true;
    let loadedGeneration = 0;
    const connection = mount(
      frame,
      () => {
        window.clearTimeout(deadline);
        if (!firstLoad && loadedGeneration === 0) loadedGeneration = connection.generation();
        setStatus("ready");
      },
      downloads.signal,
    );
    const onLoad = () => {
      window.clearTimeout(deadline);
      const generation = connection.generation();
      if (!firstLoad && generation === loadedGeneration) {
        connection.close();
        setStatus("navigated");
        return;
      }
      firstLoad = false;
      loadedGeneration = generation;
      deadline = window.setTimeout(() => setStatus("failed"), readyTimeout);
      connection.probe();
    };
    frame.addEventListener("load", onLoad);
    bridge.current = connection;
    publishBrowserBridgeHandle(connection);
    return () => {
      downloads.abort();
      window.clearTimeout(deadline);
      frame.removeEventListener("load", onLoad);
      connection.close();
      bridge.current = undefined;
      publishBrowserBridgeHandle(null);
    };
  }, [document, guardKey, needsDesktopNetworkGuard, networkGuardReadyKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Renew the resource grant while the same App document stays mounted.
  useEffect(() => {
    if (!initialAccess) return;
    let active = true;
    let timer: number;
    const schedule = (delay: number) => {
      timer = window.setTimeout(async () => {
        const remaining = refreshAt.current - Date.now();
        if (remaining <= 0) {
          const next = await refreshInEffect();
          if (active) {
            schedule(
              next
                ? Math.max(grantRetryInterval, refreshAt.current - Date.now())
                : grantRetryInterval,
            );
          }
        } else {
          schedule(remaining);
        }
      }, delay);
    };
    const now = Date.now();
    refreshAt.current = Math.min(refreshAt.current, now + grantRefreshInterval);
    schedule(Math.max(0, refreshAt.current - now));
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [initialAccess]);

  const wasPaused = useRef(workspace?.paused);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Renew the original mount only after the host has revalidated the resumed session.
  useEffect(() => {
    const resumed = wasPaused.current && !workspace?.paused;
    wasPaused.current = workspace?.paused;
    if (resumed) void refreshInEffect();
  }, [workspace?.paused]);
  const wasActive = useRef(active);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Immediately renew a near-expiry grant when a parked App becomes active again (e.g. after system sleep or throttled hidden timers).
  useEffect(() => {
    const reactivated = active && !wasActive.current;
    wasActive.current = active;
    if (!reactivated) return;
    workspace?.recheck();
    const current = access.current;
    if (
      current &&
      current.expiresAt > 0 &&
      current.expiresAt <= Date.now() + grantRefreshLeadTime
    ) {
      void refreshInEffect();
    }
  }, [active, workspace]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Push the host theme into the isolated App document.
  useEffect(() => {
    bridge.current?.setTheme(theme);
  }, [theme]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Propagate delayed project-file grants or project availability after mount.
  useEffect(() => {
    bridge.current?.updateCapabilities({
      openProjectFile: canOpenProjectFile,
      searchProjectFiles: canSearchProjectFiles,
    });
  }, [canOpenProjectFile, canSearchProjectFiles]);

  const pinCanToggle = pin?.canToggle;
  const pinPinned = pin?.pinned;
  const headerInsetLeft = headerInsets?.left;
  const headerInsetRight = headerInsets?.right;
  const headerInsetHeight = headerInsets?.height;
  const headerInsetFocused = headerInsets?.focused;
  const headerInsetHovered = headerInsets?.headerHovered;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the sandbox's context current without reloading the document.
  useLayoutEffect(() => {
    bridge.current?.updateContext({
      route,
      routeRevision,
      locale,
      canWrite,
      aiHost: ai.host,
      workspace: fileAccess,
      paused: workspace?.paused,
      ...(pinCanToggle !== undefined && pinPinned !== undefined
        ? { pin: { canToggle: pinCanToggle, pinned: pinPinned } }
        : {}),
      ...(headerInsetLeft !== undefined && headerInsetRight !== undefined
        ? {
            headerInsets: {
              left: headerInsetLeft,
              right: headerInsetRight,
              ...(headerInsetHeight !== undefined ? { height: headerInsetHeight } : {}),
              ...(headerInsetFocused !== undefined ? { focused: headerInsetFocused } : {}),
              ...(headerInsetHovered !== undefined ? { headerHovered: headerInsetHovered } : {}),
            },
          }
        : {}),
    });
  }, [
    route,
    routeRevision,
    locale,
    canWrite,
    workspace,
    ai.host,
    fileAccess,
    pinCanToggle,
    pinPinned,
    headerInsetLeft,
    headerInsetRight,
    headerInsetHeight,
    headerInsetFocused,
    headerInsetHovered,
  ]);

  const lastMenuSignal = useRef(openMenuSignal);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward narrow host header More taps into the Base document.
  useEffect(() => {
    if (openMenuSignal === lastMenuSignal.current) return;
    lastMenuSignal.current = openMenuSignal;
    bridge.current?.openMenu();
  }, [openMenuSignal]);

  const lastBackSignal = useRef(backSignal);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward narrow host header Back taps into the Base document.
  useEffect(() => {
    if (backSignal === lastBackSignal.current) return;
    lastBackSignal.current = backSignal;
    bridge.current?.goBack();
  }, [backSignal]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {ai.notice}
        {question ? (
          <BaseConversationDialog {...question} close={() => setQuestion(undefined)} />
        ) : null}
        {effectiveStatus !== "ready" ? (
          <div className="absolute inset-0 z-10 grid place-content-center gap-3 bg-background p-6 text-center text-sm">
            {effectiveStatus === "loading" ? (
              <p role="status" className="text-muted-foreground">
                <T>Loading app…</T>
              </p>
            ) : (
              <>
                <p role="alert">
                  {effectiveStatus === "navigated" ? (
                    <T>The app tried to open a different page.</T>
                  ) : (
                    <T>Could not open this app.</T>
                  )}
                </p>
                <div>
                  <Button variant="outline" onClick={() => void retry()}>
                    <T>Try again</T>
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : null}
        {effectiveStatus === "navigated" ? null : (
          <iframe
            key={revision}
            ref={frameRef}
            src={effectiveFrameSrc}
            title={app.name}
            allow="fullscreen"
            allowFullScreen
            sandbox={
              app.appId === BOTTEGA_BASE_APP_ID
                ? "allow-scripts allow-forms allow-downloads"
                : "allow-scripts allow-forms"
            }
            referrerPolicy="no-referrer"
            className="min-h-0 w-full flex-1 border-0 bg-background"
          />
        )}
      </div>
      {task ? (
        <AppTaskPane
          environmentId={environmentId}
          threadId={task}
          close={() => setTask(undefined)}
        />
      ) : null}
    </div>
  );
}
