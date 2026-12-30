/**
 * [INPUT]: Published AppDetail declaring `manifest.browser`, desktop `appBrowser` bridge, shared browser profile settings, and the mounted AppFrame.
 * [OUTPUT]: Desktop Browser View with host consent, a detail view without card snapshots and an always accessible host panel close button.
 * [POS]: Desktop full-page layout adapter rendered by AppPage when `manifest.browser` is declared.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  AppRuntimeError,
  type AppBrowserCapabilities,
  type AppBrowserManifest,
  type AppBrowserState,
  type AppDetail,
} from "@t3tools/contracts/bottega";
import type {
  DesktopAppBrowserNavState,
  DesktopAppBrowserWebviewConfig,
} from "@t3tools/contracts/ipc";
import { T, useGT, Var } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  GlobeIcon,
  LogInIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  ShieldOffIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type ComponentProps,
} from "react";
import { useBrowserDefaults } from "../../../browser/browserDefaults";
import { Button } from "../../../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../../../components/ui/menu";
import { resolveBrowserLinkTargetPreference, resolveLinkTarget } from "~/browser/browserLinkTarget";
import { AppPaneLayout, AppPaneToggle, useAppPane } from "../AppPane";
import { safePanelUrl } from "./AppPanelBrowser";
import { useAppVisibility } from "./useAppVisibility";
import type { DesktopAppBrowserExternalLinkEvent } from "@t3tools/contracts/ipc";
import { cn } from "../../../lib/utils";
import { useEnvironmentConnected } from "../../../state/environments";
import type { AppBrowserBridgeController, AppBrowserBridgePushHandle } from "../appBridge";
import { AppBrowserConsent } from "./AppBrowserConsent";
import {
  appBrowserGrantStorageKey,
  createDetailInteractionGate,
  deriveAppBrowserStatus,
  INITIAL_APP_BROWSER_GRANT,
  readStoredBrowserGrant,
  readStoredBrowserPaused,
  resolveAppBrowserCapabilities,
  resolveDetailTargetUrl,
  writeStoredBrowserGrant,
  writeStoredBrowserPaused,
  type AppBrowserStoredGrant,
} from "./appBrowserPermissions.logic";

const APP_BROWSER_WEBVIEW_NAME_PREFIX = "bottega-app-browser:";

interface ElectronWebviewElement extends HTMLElement {
  getWebContentsId?: () => number;
}

export interface AppBrowserShellProps {
  readonly app: AppDetail;
  readonly manifest: AppBrowserManifest;
  readonly environmentId: EnvironmentId;
  readonly active?: boolean;
  readonly projectBound?: boolean;
  readonly frame?: ComponentProps<typeof AppPaneLayout>["frame"];

  readonly hostOnline?: boolean | undefined;
  readonly renderAppFrame: (props: {
    readonly browserBridge: AppBrowserBridgeController;
    readonly browserBridgeHandleRef: RefObject<AppBrowserBridgePushHandle | null>;
  }) => ReactNode;
}

export function AppBrowserShell({
  app,
  manifest,
  environmentId,
  hostOnline,
  active = true,
  projectBound = false,
  renderAppFrame,
  frame,
}: AppBrowserShellProps) {
  const gt = useGT();
  const environmentConnected = useEnvironmentConnected(environmentId);
  const effectiveHostOnline = hostOnline ?? environmentConnected;
  const browserDefaults = useBrowserDefaults();
  const activeProfile = browserDefaults.profiles.find(
    (profile) => profile.id === browserDefaults.profileId,
  );
  const profileId = activeProfile?.id ?? browserDefaults.profileId;
  const profileLabel = activeProfile?.name ?? gt`Default`;
  const profileIncognito = activeProfile?.kind === "incognito";

  const [sessionId] = useState(
    () =>
      `app-browser-${Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) =>
        n.toString(16).padStart(8, "0"),
      ).join("")}`,
  );
  const shellRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const primaryWebviewRef = useRef<ElectronWebviewElement | null>(null);
  const detailWebviewRef = useRef<ElectronWebviewElement | null>(null);

  const bridgeHandleRef = useRef<AppBrowserBridgePushHandle | null>(null);
  const queuedDetail = useRef<string | null>(null);
  const pendingOpen = useRef<{ url: string; expiresAt: number } | null>(null);
  const [detailGate] = useState(() => createDetailInteractionGate());

  const pane = useAppPane(app, environmentId);
  const visible = useAppVisibility(shellRef);
  const appVisible = active && visible;
  const contentVisible = appVisible && !pane.covered;
  const panelOpen = pane.open && pane.selected === "pin-0";
  const [sessionState, setSessionState] = useState<{
    readonly key: string;
    readonly config: DesktopAppBrowserWebviewConfig;
    readonly epoch: number;
  } | null>(null);

  const storage = typeof window !== "undefined" ? window.localStorage : null;
  const permissionScope = {
    environmentId,
    projectId: app.projectId,
    appId: app.appId,
    snapshotId: app.snapshotId,
    profileId,
    manifest,
  };
  const grantKey = appBrowserGrantStorageKey(permissionScope);
  const pauseScope = { environmentId, projectId: app.projectId, appId: app.appId };

  const [grantOverride, setGrantOverride] = useState<{
    readonly key: string;
    readonly value: AppBrowserStoredGrant;
  } | null>(null);
  const grant =
    grantOverride?.key === grantKey
      ? grantOverride.value
      : readStoredBrowserGrant(storage, permissionScope);

  const [paused, setPaused] = useState<boolean>(() => readStoredBrowserPaused(storage, pauseScope));

  const [detailUrl, setDetailUrl] = useState<string | null>(null);
  const [pendingDetailPath, setPendingDetailPath] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [primaryNav, setPrimaryNav] = useState<DesktopAppBrowserNavState | null>(null);
  const [detailNav, setDetailNav] = useState<DesktopAppBrowserNavState | null>(null);
  const appScope = JSON.stringify([app.projectId, app.appId]);
  const manifestSignature = JSON.stringify(manifest);
  const desiredSessionKey = `${environmentId}:${profileId}:${sessionId}:${manifestSignature}`;
  const config = sessionState?.key === desiredSessionKey ? sessionState.config : null;
  const sessionEpoch = sessionState?.key === desiredSessionKey ? sessionState.epoch : 0;
  const sessionReady = config !== null;
  const incognito = config?.incognito ?? profileIncognito;
  const hasDesktopAppBrowser = Boolean(window.desktopBridge?.appBrowser);

  const updateGrant = (next: AppBrowserStoredGrant) => {
    setGrantOverride({ key: grantKey, value: next });
    writeStoredBrowserGrant(storage, permissionScope, next);
  };

  const updatePaused = (next: boolean) => {
    setPaused(next);
    writeStoredBrowserPaused(storage, pauseScope, next);
  };

  const capabilities: AppBrowserCapabilities = resolveAppBrowserCapabilities({
    isDesktop: true,
    hasDesktopAppBrowser,
    surface: "page",
    manifest,
    incognito,
    grant,
  });

  const viewOpen = grant.view === "granted" && sessionReady;
  const inObserveScope = primaryNav?.inObserveScope ?? false;
  const windowFocused = primaryNav?.windowFocused ?? true;
  const status = deriveAppBrowserStatus({
    supported: hasDesktopAppBrowser,
    viewOpen,
    observeDeclared: Boolean(manifest.observe),
    observeGranted: capabilities.observe === "granted",
    incognito,
    paused,
    contentVisible: contentVisible && !detailUrl,
    hostOnline: effectiveHostOnline,
    inObserveScope,
    subscribed,
    windowFocused,
  });

  const browserState: AppBrowserState = {
    viewOpen,
    detailOpen: detailUrl !== null,
    panelOpen,
    canGoBack: primaryNav?.canGoBack ?? false,
    canGoForward: primaryNav?.canGoForward ?? false,
    status,
    capabilities,
  };

  const handleCloseDetail = async () => {
    queuedDetail.current = null;
    pendingOpen.current = null;
    setDetailUrl(null);
    setDetailNav(null);
    setPendingDetailPath(null);
    const desktop = window.desktopBridge?.appBrowser;
    if (desktop) {
      await desktop.closeDetail(sessionId).catch(() => {});
    }
    shellRef.current?.focus();
  };

  // A history click can dismiss a covering panel before the detail becomes visible.
  const canStartVisit =
    viewOpen &&
    appVisible &&
    capabilities.observe === "granted" &&
    !paused &&
    !incognito &&
    effectiveHostOnline &&
    subscribed &&
    windowFocused;
  const canConfirmVisit = useEffectEvent(
    () => canStartVisit && contentVisible && detailUrl !== null,
  );
  const openPost = async (url: string) => {
    if (url === (queuedDetail.current ?? detailNav?.url ?? detailUrl)) return;
    const ticket = canStartVisit ? { url, expiresAt: Date.now() + 15000 } : null;
    pendingOpen.current = ticket;
    if (!detailUrl) {
      setDetailUrl(url);
      return;
    }
    // The manager sends the first navigation state when it registers the detail guest.
    if (!detailNav) {
      queuedDetail.current = url;
      return;
    }
    // Keep a single guest so Back visits the previous post before returning to the feed.
    try {
      await window.desktopBridge?.appBrowser?.navigate({ sessionId, role: "detail", url });
    } catch (error) {
      if (pendingOpen.current === ticket) pendingOpen.current = null;
      throw error;
    }
  };

  const onLink = useEffectEvent(async (event: DesktopAppBrowserExternalLinkEvent) => {
    if (!viewOpen || !contentVisible) return;
    if (event.closeDetail) {
      void handleCloseDetail();
      return;
    }
    const url = safePanelUrl(event.url);
    if (!url) return;
    if (event.detail && resolveDetailTargetUrl(manifest, new URL(url).pathname) === url) {
      await openPost(url);
      return;
    }
    const target = resolveLinkTarget({
      url,
      event: { metaKey: !!event.system, ctrlKey: false },
      preference: event.system ? "system" : await resolveBrowserLinkTargetPreference(),
      canOpenInApp: true,
    });
    if (target === "app") pane.addBrowser(url);
    else await window.desktopBridge?.openExternal(url);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Create and dispose the isolated desktop App Browser session and event listeners.
  useEffect(() => {
    const desktop = window.desktopBridge?.appBrowser;
    if (!desktop) return;
    let disposed = false;

    const sessionManifest = JSON.parse(manifestSignature) as AppBrowserManifest;
    const stopObserve = desktop.onObserveEvent((payload) => {
      if (payload.sessionId !== sessionId) return;
      if (payload.event.kind === "opened") {
        if (!canConfirmVisit()) return;
        const ticket = pendingOpen.current;
        const target = ticket && ticket.expiresAt >= Date.now() ? ticket.url : null;
        const incoming = payload.event.path;
        if (
          !target ||
          (target !== sessionManifest.origin + payload.event.path &&
            !sessionManifest.observe?.allowedLinks.some((pattern) => {
              const parts = pattern.split("/");
              const index = parts.indexOf("{digits}");
              return (
                index >= 0 &&
                new URL(target).pathname.split("/")[index] === incoming.split("/")[index]
              );
            }))
        )
          return;
        pendingOpen.current = null;
      }
      bridgeHandleRef.current?.pushBrowserObserveEvent(payload.event);
    });
    const stopNav = desktop.onNavStateChange((nav) => {
      if (nav.sessionId !== sessionId) return;
      const updateIfChanged = (prev: DesktopAppBrowserNavState | null): DesktopAppBrowserNavState =>
        prev &&
        prev.url === nav.url &&
        prev.hostname === nav.hostname &&
        prev.canGoBack === nav.canGoBack &&
        prev.canGoForward === nav.canGoForward &&
        prev.isLoading === nav.isLoading &&
        prev.inObserveScope === nav.inObserveScope &&
        prev.windowFocused === nav.windowFocused
          ? prev
          : nav;
      if (nav.role === "primary") setPrimaryNav(updateIfChanged);
      else {
        setDetailNav(updateIfChanged);
        const url = queuedDetail.current;
        queuedDetail.current = null;
        if (url && url !== nav.url) {
          void desktop.navigate({ sessionId, role: "detail", url }).catch(() => {
            if (pendingOpen.current?.url === url) pendingOpen.current = null;
          });
        }
      }
    });
    const stopExternal = desktop.onExternalLink((event) => {
      if (event.sessionId !== sessionId) return;
      void onLink(event).catch(() => {});
    });
    const stopSignIn = desktop.onSignInClosed((event) => {
      if (event.sessionId !== sessionId) return;
      void desktop.reload({ sessionId, role: "primary" }).catch(() => {});
    });

    void desktop
      .getConfig({ environmentId, profileId })
      .then(async (resolved) => {
        if (disposed) return;
        await desktop.createSession({
          sessionId,
          environmentId,
          profileId,
          appScope,
          manifest: sessionManifest,
        });
        if (disposed) return;
        setSessionState((prev) => ({
          key: desiredSessionKey,
          config: resolved,
          epoch: (prev?.epoch ?? 0) + 1,
        }));
      })
      .catch(() => {});

    return () => {
      disposed = true;
      queuedDetail.current = null;
      stopObserve();
      stopNav();
      stopExternal();
      stopSignIn();
      void desktop.closeSession(sessionId).catch(() => {});
    };
  }, [appScope, desiredSessionKey, environmentId, manifestSignature, profileId, sessionId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sync observe gate state to Electron main process whenever consent, pause, panel, subscription, or session epoch changes.
  useEffect(() => {
    const desktop = window.desktopBridge?.appBrowser;
    if (!desktop || !sessionReady || sessionEpoch === 0) return;
    if (!canStartVisit || !contentVisible) pendingOpen.current = null;
    void desktop
      .setObserveState({
        sessionId,
        granted: capabilities.observe === "granted",
        paused,
        contentVisible: contentVisible && viewOpen,
        hostOnline: effectiveHostOnline,
        subscribed,
      })
      .catch(() => {});
  }, [
    capabilities.observe,
    effectiveHostOnline,
    contentVisible,
    canStartVisit,
    viewOpen,
    paused,
    sessionEpoch,
    sessionId,
    sessionReady,
    subscribed,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Push updated browser capabilities and state to the App iframe via its private MessagePort.
  useEffect(() => {
    bridgeHandleRef.current?.pushBrowserCapabilities(capabilities);
    bridgeHandleRef.current?.pushBrowserState(browserState);
  }, [browserState, capabilities]);

  const closePanel = () => pane.setOpen(false);
  const handleOpenDetailInternal = async (path: string, skipInteractionCheck = false) => {
    const targetUrl = resolveDetailTargetUrl(manifest, path);
    if (!targetUrl) {
      throw new AppRuntimeError({
        code: "OUT_OF_SCOPE",
        message: "This path is outside the App's declared detail paths.",
      });
    }
    if (grant.view !== "granted") {
      throw new AppRuntimeError({
        code: "NOT_GRANTED",
        message: "Site viewing has not been granted.",
      });
    }
    if (!skipInteractionCheck && (!panelOpen || !detailGate.consume(Date.now()))) {
      setPendingDetailPath(path);
      throw new AppRuntimeError({
        code: "NOT_GRANTED",
        message: "Opening a detail page requires user interaction.",
      });
    }
    setPendingDetailPath(null);
    if (pane.covered) closePanel();
    await openPost(targetUrl);
    shellRef.current?.focus();
  };

  const browserBridge: AppBrowserBridgeController = {
    capabilities: () => capabilities,
    getState: () => browserState,
    readThumbnail: async (ref) =>
      (await window.desktopBridge?.appBrowser?.readThumbnail({ sessionId, ref })) ?? null,
    open: async () => {
      if (!hasDesktopAppBrowser) {
        throw new AppRuntimeError({
          code: "UNSUPPORTED",
          message: "Browser view is not available on this surface.",
        });
      }
      if (grant.view === "granted") {
        return browserState;
      }
      if (grant.cancelled) {
        throw new AppRuntimeError({
          code: "NOT_GRANTED",
          message: "Browser access was cancelled by the user.",
        });
      }
      return browserState;
    },
    setObserveSubscribed: async (next: boolean) => {
      if (!hasDesktopAppBrowser || !manifest.observe || incognito) {
        if (next) {
          throw new AppRuntimeError({
            code: "UNSUPPORTED",
            message: "Browser observation is not available on this surface.",
          });
        }
        setSubscribed(false);
        return browserState;
      }
      setSubscribed(next);
      return browserState;
    },
    openDetail: (path: string) => handleOpenDetailInternal(path, false),
    closeDetail: () => handleCloseDetail(),
    close: async () => {
      setSubscribed(false);
      await handleCloseDetail();
      updateGrant({ view: "prompt", observe: "prompt", cancelled: true });
    },
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronize native Electron primary <webview> dom-ready attachment with main-process AppBrowserManager.
  useEffect(() => {
    if (!viewOpen || !config) return;
    const node = primaryWebviewRef.current;
    if (!node) return;
    let lastRegisteredId: number | null = null;
    const register = () => {
      const desktop = window.desktopBridge?.appBrowser;
      if (!desktop || typeof node.getWebContentsId !== "function") return;
      try {
        const webContentsId = node.getWebContentsId();
        if (
          typeof webContentsId === "number" &&
          Number.isInteger(webContentsId) &&
          webContentsId !== lastRegisteredId
        ) {
          lastRegisteredId = webContentsId;
          void desktop.registerWebview({ sessionId, role: "primary", webContentsId }).catch(() => {
            lastRegisteredId = null;
          });
        }
      } catch {
        // Wait for dom-ready if webContents is not attached yet.
      }
    };
    node.addEventListener("dom-ready", register);
    register();
    return () => {
      node.removeEventListener("dom-ready", register);
    };
  }, [config, sessionId, viewOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronize the temporary detail <webview> attachment with AppBrowserManager.
  useEffect(() => {
    if (!detailUrl || !viewOpen || !config) return;
    const node = detailWebviewRef.current;
    if (!node) return;
    let lastRegisteredId: number | null = null;
    const register = () => {
      const desktop = window.desktopBridge?.appBrowser;
      if (!desktop || typeof node.getWebContentsId !== "function") return;
      try {
        const webContentsId = node.getWebContentsId();
        if (
          typeof webContentsId === "number" &&
          Number.isInteger(webContentsId) &&
          webContentsId !== lastRegisteredId
        ) {
          lastRegisteredId = webContentsId;
          void desktop.registerWebview({ sessionId, role: "detail", webContentsId }).catch(() => {
            lastRegisteredId = null;
          });
        }
      } catch {
        // Wait for dom-ready if webContents is not attached yet.
      }
    };
    const failed = (event: Event) => {
      if ((event as Event & { isMainFrame?: boolean }).isMainFrame !== false)
        pendingOpen.current = null;
    };
    node.addEventListener("did-fail-load", failed);
    node.addEventListener("dom-ready", register);
    register();
    return () => {
      node.removeEventListener("did-fail-load", failed);
      node.removeEventListener("dom-ready", register);
    };
  }, [config, detailUrl, sessionId, viewOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listen to window blur to record a host-verified one-time interaction token when focus enters the panel iframe.
  useEffect(() => {
    if (!panelOpen) return;
    const onWindowBlur = () => {
      if (panelRef.current && panelRef.current.contains(document.activeElement)) {
        detailGate.recordUserInteraction(Date.now());
      }
    };
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [detailGate, panelOpen]);

  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || !active || !visible) return;
    if ((event.target as Element)?.closest?.("input,textarea,[role=menu],[role=dialog]")) return;
    if (detailUrl && !pane.covered) void handleCloseDetail();
    else if (pane.open) closePanel();
    else return;
    event.preventDefault();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape dismisses the frontmost layer.
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => escape(event);
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, []);

  const recordPanelInteraction = () => {
    detailGate.recordUserInteraction(Date.now());
  };

  const primaryStartUrl = `${manifest.origin}${manifest.startPath}`;
  const verifiedHostname =
    primaryNav?.hostname || URL.parse(manifest.origin)?.hostname || manifest.origin;
  const detailHostname =
    detailNav?.hostname || (detailUrl ? URL.parse(detailUrl)?.hostname : "") || verifiedHostname;
  const statusBadgeText = (() => {
    if (!manifest.observe) return gt`Browse only`;
    if (incognito) return gt`Incognito · Not recording`;
    if (capabilities.observe !== "granted") return gt`Not recording`;
    if (!effectiveHostOnline) return gt`Paused (host offline)`;
    if (paused || !contentVisible || detailUrl || !windowFocused || !subscribed) return gt`Paused`;
    if (!inObserveScope) return gt`Not recorded on this page`;
    return gt`Recording`;
  })();

  const statusTextClass =
    status === "active"
      ? "text-success-foreground"
      : status === "offline"
        ? "text-warning-foreground"
        : "text-muted-foreground";

  const statusDotClass =
    status === "active"
      ? "bg-success"
      : status === "offline"
        ? "bg-warning"
        : "bg-muted-foreground/60";

  return (
    <div
      ref={shellRef}
      tabIndex={-1}
      data-app-browser-shell=""
      className="relative flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden bg-background outline-none"
      onMouseUp={(event) => {
        if (event.defaultPrevented || (event.button !== 3 && event.button !== 4)) return;
        event.preventDefault();
        const desktop = window.desktopBridge?.appBrowser;
        const role = detailUrl ? "detail" : "primary";
        if (event.button === 3) {
          if (detailUrl && !detailNav?.canGoBack) void handleCloseDetail();
          else void desktop?.goBack({ sessionId, role });
        } else void desktop?.goForward({ sessionId, role });
      }}
    >
      <AppPaneLayout
        pane={pane}
        frame={frame}
        projectBound={projectBound}
        primary={
          <div
            ref={panelRef}
            data-app-browser-panel={panelOpen ? "open" : "collapsed"}
            aria-hidden={!panelOpen}
            onPointerDownCapture={recordPanelInteraction}
            onKeyDownCapture={recordPanelInteraction}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            {renderAppFrame({ browserBridge, browserBridgeHandleRef: bridgeHandleRef })}
          </div>
        }
      >
        {/* Left primary browser workspace */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {grant.view === "granted" ? (
            <>
              {/* Trusted host toolbar */}
              <div
                data-app-browser-toolbar=""
                className="flex h-10 shrink-0 items-center gap-1.5 border-b border-border/70 bg-background px-2.5 text-xs"
              >
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Back`}
                  disabled={!detailUrl && !primaryNav?.canGoBack}
                  onClick={() =>
                    detailUrl && !detailNav?.canGoBack
                      ? void handleCloseDetail()
                      : void window.desktopBridge?.appBrowser?.goBack({
                          sessionId,
                          role: detailUrl ? "detail" : "primary",
                        })
                  }
                >
                  <ArrowLeftIcon className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Forward`}
                  disabled={!(detailUrl ? detailNav : primaryNav)?.canGoForward}
                  onClick={() =>
                    void window.desktopBridge?.appBrowser?.goForward({
                      sessionId,
                      role: detailUrl ? "detail" : "primary",
                    })
                  }
                >
                  <ArrowRightIcon className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Reload`}
                  onClick={() => {
                    pendingOpen.current = null;
                    void window.desktopBridge?.appBrowser?.reload({
                      sessionId,
                      role: detailUrl ? "detail" : "primary",
                    });
                  }}
                >
                  <RotateCwIcon className="size-3.5" />
                </Button>

                <div className="flex min-w-0 items-center gap-1.5 rounded-md bg-muted/60 px-2 py-1 text-foreground">
                  <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span data-app-browser-hostname="" className="truncate font-medium">
                    {verifiedHostname}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="truncate text-muted-foreground">{profileLabel}</span>
                </div>

                <div className="flex-1" />

                {/* Host-rendered status & control menu */}
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        data-app-browser-status={status}
                      />
                    }
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 font-medium",
                        statusTextClass,
                      )}
                    >
                      <span className={cn("size-1.5 rounded-full", statusDotClass)} />
                      <span>{statusBadgeText}</span>
                      <ChevronDownIcon className="size-3 opacity-70" />
                    </span>
                  </MenuTrigger>
                  <MenuPopup align="end">
                    {manifest.observe && !incognito ? (
                      capabilities.observe === "granted" ? (
                        <>
                          <MenuItem onClick={() => updatePaused(!paused)}>
                            {paused ? (
                              <>
                                <PlayIcon className="size-3.5" />
                                <T>Resume recording</T>
                              </>
                            ) : (
                              <>
                                <PauseIcon className="size-3.5" />
                                <T>Pause recording</T>
                              </>
                            )}
                          </MenuItem>
                          <MenuItem
                            onClick={() =>
                              updateGrant({ view: "granted", observe: "denied", cancelled: false })
                            }
                          >
                            <ShieldOffIcon className="size-3.5" />
                            <T>Revoke recording permission</T>
                          </MenuItem>
                        </>
                      ) : (
                        <MenuItem
                          onClick={() => {
                            updateGrant({ view: "granted", observe: "granted", cancelled: false });
                            updatePaused(false);
                          }}
                        >
                          <PlayIcon className="size-3.5" />
                          <T>Enable recording</T>
                        </MenuItem>
                      )
                    ) : null}
                    <MenuItem
                      onClick={() =>
                        void window.desktopBridge?.appBrowser?.openSignInWindow({
                          sessionId,
                          environmentId,
                          profileId,
                          url: manifest.origin,
                        })
                      }
                    >
                      <LogInIcon className="size-3.5" />
                      <T>Sign in in built-in browser</T>
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      onClick={() => {
                        void handleCloseDetail();
                        updateGrant({ ...INITIAL_APP_BROWSER_GRANT, cancelled: true });
                      }}
                    >
                      <XIcon className="size-3.5" />
                      <T>Revoke site access</T>
                    </MenuItem>
                  </MenuPopup>
                </Menu>

                <AppPaneToggle />
              </div>

              {pendingDetailPath ? (
                <div
                  role="alert"
                  data-app-browser-detail-confirm=""
                  className="flex items-center gap-2 border-b border-border/70 bg-muted/50 px-3 py-1.5 text-xs"
                >
                  <span className="min-w-0 flex-1 truncate">
                    <T>
                      <Var>{app.name}</Var> wants to open <Var>{pendingDetailPath}</Var>
                    </T>
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => void handleOpenDetailInternal(pendingDetailPath, true)}
                  >
                    <T>Open page</T>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setPendingDetailPath(null)}
                  >
                    <T>Dismiss</T>
                  </Button>
                </div>
              ) : null}

              {/* Native primary webview + optional temporary non-observable detail overlay */}
              <div className="relative flex min-h-0 min-w-0 flex-1">
                {config && sessionReady ? (
                  <webview
                    ref={primaryWebviewRef}
                    {...({
                      name: `${APP_BROWSER_WEBVIEW_NAME_PREFIX}primary:${sessionId}`,
                    } as Record<string, string>)}
                    src={primaryStartUrl}
                    partition={config.partition}
                    webpreferences={config.webPreferences}
                    {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
                    data-app-browser-webview="primary"
                    className="h-full w-full flex-1 border-0 bg-background"
                  />
                ) : (
                  <div className="grid flex-1 place-items-center text-sm text-muted-foreground">
                    <T>Loading browser…</T>
                  </div>
                )}

                {detailUrl && config && sessionReady ? (
                  <div
                    data-app-browser-detail-overlay=""
                    className="absolute inset-0 z-20 flex flex-col bg-background"
                  >
                    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/70 bg-muted/40 px-2.5 text-xs">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void handleCloseDetail()}
                      >
                        <ArrowLeftIcon className="size-3.5" />
                        <T>Back to list</T>
                      </Button>
                      <span className="truncate text-muted-foreground">{detailHostname}</span>
                      <div className="flex-1" />
                      <span className="text-muted-foreground">
                        {manifest.observe?.interactions &&
                        capabilities.observe === "granted" &&
                        !paused ? (
                          <T>Reading history paused</T>
                        ) : (
                          <T>Not recorded on this page</T>
                        )}
                      </span>
                    </div>
                    <webview
                      ref={detailWebviewRef}
                      {...({
                        name: `${APP_BROWSER_WEBVIEW_NAME_PREFIX}detail:${sessionId}`,
                      } as Record<string, string>)}
                      src={detailUrl}
                      partition={config.partition}
                      webpreferences={config.webPreferences}
                      {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
                      data-app-browser-webview="detail"
                      className="h-full w-full flex-1 border-0 bg-background"
                    />
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              {" "}
              <div className="absolute top-2 right-2">
                <AppPaneToggle />
              </div>
              <AppBrowserConsent
                appName={app.name}
                manifest={manifest}
                profileLabel={profileLabel}
                incognito={incognito}
                cancelled={grant.cancelled}
                onAllowAndRecord={() => {
                  updateGrant({ view: "granted", observe: "granted", cancelled: false });
                  updatePaused(false);
                }}
                onBrowseOnly={() => {
                  updateGrant({ view: "granted", observe: "denied", cancelled: false });
                }}
                onCancel={() => {
                  updateGrant({ view: "prompt", observe: "prompt", cancelled: true });
                }}
                onReopenPrompt={() => {
                  updateGrant({ view: "prompt", observe: "prompt", cancelled: false });
                }}
              />
            </>
          )}
        </div>
      </AppPaneLayout>
    </div>
  );
}
