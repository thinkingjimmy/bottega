/**
 * [INPUT]: Published AppDetail declaring `manifest.browser`, desktop `appBrowser` bridge, shared browser profile settings, and the mounted AppFrame.
 * [OUTPUT]: Desktop Browser View with host consent, a non-observable detail view and an always accessible host panel close button.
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
  DesktopAppBrowserExternalLinkEvent,
  DesktopAppBrowserNavState,
  DesktopAppBrowserWebviewConfig,
} from "@t3tools/contracts/ipc";
import { T, useGT, Var } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HistoryIcon,
  LogInIcon,
  PauseIcon,
  PlayIcon,
  RotateCwIcon,
  ShieldOffIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useBrowserDefaults } from "../../../browser/browserDefaults";
import { Button } from "../../../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../../../components/ui/menu";
import { observeResize } from "../../../lib/observeResize";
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
const SPLIT_PANEL_MIN_WIDTH = 900;

interface ElectronWebviewElement extends HTMLElement {
  getWebContentsId?: () => number;
}

export interface AppBrowserShellProps {
  readonly app: AppDetail;
  readonly manifest: AppBrowserManifest;
  readonly environmentId: EnvironmentId;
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
  renderAppFrame,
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
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const bridgeHandleRef = useRef<AppBrowserBridgePushHandle | null>(null);
  const [detailGate] = useState(() => createDetailInteractionGate());

  const [shellWidth, setShellWidth] = useState(1200);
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
  const [panelOpen, setPanelOpen] = useState(false);
  const [detailUrl, setDetailUrl] = useState<string | null>(null);
  const [pendingDetailPath, setPendingDetailPath] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [primaryNav, setPrimaryNav] = useState<DesktopAppBrowserNavState | null>(null);
  const [detailNav, setDetailNav] = useState<DesktopAppBrowserNavState | null>(null);
  const [externalLink, setExternalLink] = useState<DesktopAppBrowserExternalLinkEvent | null>(null);

  const manifestSignature = JSON.stringify(manifest);
  const desiredSessionKey = `${environmentId}:${profileId}:${sessionId}:${manifestSignature}`;
  const config = sessionState?.key === desiredSessionKey ? sessionState.config : null;
  const sessionEpoch = sessionState?.key === desiredSessionKey ? sessionState.epoch : 0;
  const sessionReady = config !== null;
  const incognito = config?.incognito ?? profileIncognito;
  const hasDesktopAppBrowser = Boolean(window.desktopBridge?.appBrowser);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Track shell container width for split vs full-pane panel layout.
  useEffect(() => {
    const element = shellRef.current;
    if (!element) return;
    const update = () => setShellWidth(element.clientWidth || 1200);
    update();
    return observeResize(element, update);
  }, []);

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
  const observationPaused = paused || detailUrl !== null;
  const status = deriveAppBrowserStatus({
    supported: hasDesktopAppBrowser,
    viewOpen,
    observeDeclared: Boolean(manifest.observe),
    observeGranted: capabilities.observe === "granted",
    incognito,
    paused: observationPaused,
    panelOpen,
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Create and dispose the isolated desktop App Browser session and event listeners.
  useEffect(() => {
    const desktop = window.desktopBridge?.appBrowser;
    if (!desktop) return;
    let disposed = false;

    const stopObserve = desktop.onObserveEvent((payload) => {
      if (payload.sessionId !== sessionId) return;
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
      else setDetailNav(updateIfChanged);
    });
    const stopExternal = desktop.onExternalLink((event) => {
      if (event.sessionId !== sessionId) return;
      setExternalLink(event);
    });
    const stopSignIn = desktop.onSignInClosed((event) => {
      if (event.sessionId !== sessionId) return;
      void desktop.reload({ sessionId, role: "primary" }).catch(() => {});
    });

    const sessionManifest = JSON.parse(manifestSignature) as AppBrowserManifest;
    void desktop
      .getConfig({ environmentId, profileId })
      .then(async (resolved) => {
        if (disposed) return;
        await desktop.createSession({
          sessionId,
          environmentId,
          profileId,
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
      stopObserve();
      stopNav();
      stopExternal();
      stopSignIn();
      void desktop.closeSession(sessionId).catch(() => {});
    };
  }, [desiredSessionKey, environmentId, manifestSignature, profileId, sessionId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sync observe gate state to Electron main process whenever consent, pause, panel, subscription, or session epoch changes.
  useEffect(() => {
    const desktop = window.desktopBridge?.appBrowser;
    if (!desktop || !sessionReady || sessionEpoch === 0) return;
    void desktop
      .setObserveState({
        sessionId,
        granted: capabilities.observe === "granted",
        paused: observationPaused,
        panelOpen,
        hostOnline: effectiveHostOnline,
        subscribed,
      })
      .catch(() => {});
  }, [
    capabilities.observe,
    effectiveHostOnline,
    observationPaused,
    panelOpen,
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

  const openPanel = () => {
    priorFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPanelOpen(true);
  };

  const closePanel = () => {
    setPanelOpen(false);
    const prior = priorFocusRef.current;
    priorFocusRef.current = null;
    if (prior && prior.isConnected) prior.focus();
  };

  const handleCloseDetail = async () => {
    setDetailUrl(null);
    setDetailNav(null);
    setPendingDetailPath(null);
    const desktop = window.desktopBridge?.appBrowser;
    if (desktop) {
      await desktop.closeDetail(sessionId).catch(() => {});
    }
    shellRef.current?.focus();
  };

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
    setDetailUrl(targetUrl);
    shellRef.current?.focus();
  };

  const browserBridge: AppBrowserBridgeController = {
    capabilities: () => capabilities,
    getState: () => browserState,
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronize temporary non-observable detail <webview> dom-ready attachment with AppBrowserManager.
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
    node.addEventListener("dom-ready", register);
    register();
    return () => {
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listen to global Escape keydown while the detail overlay or panel is open for layered dismissal.
  useEffect(() => {
    if (!panelOpen && detailUrl === null) return;
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (detailUrl !== null) {
        event.stopPropagation();
        event.preventDefault();
        setDetailUrl(null);
        setDetailNav(null);
        setPendingDetailPath(null);
        void window.desktopBridge?.appBrowser?.closeDetail(sessionId).catch(() => {});
        shellRef.current?.focus();
        return;
      }
      if (panelOpen) {
        event.stopPropagation();
        event.preventDefault();
        setPanelOpen(false);
        const prior = priorFocusRef.current;
        priorFocusRef.current = null;
        if (prior && prior.isConnected) prior.focus();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [detailUrl, panelOpen, sessionId]);

  const handlePanelKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    if (detailUrl !== null) {
      event.stopPropagation();
      event.preventDefault();
      void handleCloseDetail();
      return;
    }
    if (panelOpen) {
      event.stopPropagation();
      event.preventDefault();
      closePanel();
    }
  };

  const recordPanelInteraction = () => {
    detailGate.recordUserInteraction(Date.now());
  };

  const primaryStartUrl = `${manifest.origin}${manifest.startPath}`;
  const verifiedHostname =
    primaryNav?.hostname || URL.parse(manifest.origin)?.hostname || manifest.origin;
  const detailHostname =
    detailNav?.hostname || (detailUrl ? URL.parse(detailUrl)?.hostname : "") || verifiedHostname;
  const splitPanel = shellWidth >= SPLIT_PANEL_MIN_WIDTH;
  const appHeader = manifest.panelHeader === "app";
  const panelTitle = manifest.panelTitle ?? gt`Recently viewed`;

  const statusBadgeText = (() => {
    if (!manifest.observe) return gt`Browse only`;
    if (incognito) return gt`Incognito · Not recording`;
    if (capabilities.observe !== "granted") return gt`Not recording`;
    if (!effectiveHostOnline) return gt`Paused (host offline)`;
    if (observationPaused || panelOpen || !windowFocused || !subscribed) return gt`Paused`;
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
      onKeyDown={handlePanelKeyDown}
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
                disabled={!primaryNav?.canGoBack}
                onClick={() =>
                  void window.desktopBridge?.appBrowser?.goBack({ sessionId, role: "primary" })
                }
              >
                <ArrowLeftIcon className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Forward`}
                disabled={!primaryNav?.canGoForward}
                onClick={() =>
                  void window.desktopBridge?.appBrowser?.goForward({ sessionId, role: "primary" })
                }
              >
                <ArrowRightIcon className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Reload`}
                onClick={() =>
                  void window.desktopBridge?.appBrowser?.reload({ sessionId, role: "primary" })
                }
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
                    className={cn("inline-flex items-center gap-1.5 font-medium", statusTextClass)}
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

              <Button
                type="button"
                size="xs"
                variant={panelOpen ? "secondary" : "outline"}
                data-app-browser-panel-toggle=""
                aria-pressed={panelOpen}
                onClick={() => (panelOpen ? closePanel() : openPanel())}
              >
                <HistoryIcon className="size-3.5" />
                <span>{panelTitle}</span>
              </Button>
            </div>

            {externalLink ? (
              <div
                role="status"
                data-app-browser-external-link=""
                className="flex items-center gap-2 border-b border-border/70 bg-muted/50 px-3 py-1.5 text-xs"
              >
                <ExternalLinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  <T>
                    External link: <Var>{externalLink.hostname}</Var>
                  </T>
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const url = externalLink.url;
                    setExternalLink(null);
                    void window.desktopBridge?.openExternal(url);
                  }}
                >
                  <T>Open in browser</T>
                </Button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Dismiss`}
                  onClick={() => setExternalLink(null)}
                >
                  <XIcon className="size-3.5" />
                </Button>
              </div>
            ) : null}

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
                      <T>Not recorded on this page</T>
                    </span>
                  </div>
                  <webview
                    key={detailUrl}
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
        )}
      </div>

      {/* Collapsible App panel — stays mounted when collapsed so observation & storage keep running */}
      <div
        ref={panelRef}
        data-app-browser-panel={panelOpen ? "open" : "collapsed"}
        aria-hidden={!panelOpen}
        onPointerDownCapture={recordPanelInteraction}
        onKeyDownCapture={recordPanelInteraction}
        className={cn(
          "flex min-h-0 flex-col bg-background",
          !panelOpen &&
            "pointer-events-none invisible fixed -left-[9999px] top-0 h-px w-px overflow-hidden",
          panelOpen && splitPanel && "relative shrink-0 border-l border-border/70",
          panelOpen && splitPanel && (appHeader ? "w-[440px]" : "w-[380px]"),
          panelOpen && !splitPanel && "absolute inset-0 z-30",
        )}
      >
        <div
          className={
            appHeader
              ? "absolute top-0 right-4 z-10 flex h-[53px] items-center"
              : "flex h-10 shrink-0 items-center justify-between border-b border-border/70 px-3"
          }
        >
          {!appHeader && <span className="truncate text-xs font-medium">{panelTitle}</span>}
          <Button
            type="button"
            size={appHeader ? "icon-lg" : "icon-xs"}
            variant="ghost"
            aria-label={gt`Close panel`}
            onClick={closePanel}
          >
            <XIcon className={appHeader ? "size-5" : "size-3.5"} />
          </Button>
        </div>
        <div className="isolate flex min-h-0 min-w-0 flex-1 flex-col">
          {renderAppFrame({ browserBridge, browserBridgeHandleRef: bridgeHandleRef })}
        </div>
      </div>
    </div>
  );
}
