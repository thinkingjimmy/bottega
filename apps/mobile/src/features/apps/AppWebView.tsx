/**
 * [INPUT]: A paired environment, a published App grant, and the native theme and locale.
 * [OUTPUT]: A full-screen App document with grant renewal, an authenticated bridge, unified attachment downloads, inline/fullscreen media playback, and native Base exports.
 * [POS]: Hosts Base and project Apps in the same WebView.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  createAppBridge,
  isAppBridgeRequest,
  type AppAccess,
  type AppOpenProjectFileStatus,
  type AppProjectFileOpenRequest,
} from "@t3tools/client-runtime/bottega/app-bridge";
import { isAppDetailGrantExpired, runAppCommand } from "@t3tools/client-runtime/bottega/app-rpc";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  type AppDetail,
  type BaseDock,
  type BaseDockAction,
  type BaseHeader,
  type BaseMenu,
  type BaseMenuAction,
  type BasePinState,
  type BaseSearchCommand,
  type BaseSearchState,
} from "@t3tools/contracts/bottega";
import * as Atom from "effect/reactivity/Atom";
import { msg, useLocale, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, Modal, View } from "react-native";
import { aiSharing } from "./privacy/aiSharing";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  saveProjectSelection,
  type SavedBaseSelection,
} from "@t3tools/client-runtime/bottega/base-access";
import { mobileBaseClient } from "./baseAccess/BaseKeyHost";
import { BaseConversations } from "./baseAccess/NativeBasePage";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { shareGeneratedAttachment } from "../../lib/attachmentDownload";
import { downloadAndShareAppAttachment } from "./appAttachmentDownload";
import { uuidv4 } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentThreadDetails } from "../../state/threads";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import {
  inlineJson,
  isAppNavigation,
  mobileAppAccess,
  mobileAppDocument,
  mobileShellPath,
} from "./appDocument";
import {
  mobileAppWebViewMediaProps,
  nextMobileAppDocumentStatus,
  readMobileAppMessage,
  type MobileAppDocumentEvent,
  type MobileAppDocumentStatus,
} from "./AppWebView.logic";
import { usePublishedAppAi } from "./usePublishedAppAi";
import { APP_ACCESS_REFRESH_LEAD_MS, mobileApps } from "./mobileApps";
import { isMobileAppWriteAllowed } from "./projectMove/mobileProjectMove.logic";
import { useIsMobileProjectWriteLockedByMove } from "./projectMove/mobileProjectMoveStore";

export function AppWebView(props: {
  readonly visibleForAi?: boolean;
  readonly surface?: "page" | "panel";
  readonly app: AppDetail;
  readonly environmentId: EnvironmentId;
  readonly origin: string;
  readonly route?: string | undefined;
  readonly pin?: BasePinState | undefined;
  readonly bottomInset?: number | undefined;
  readonly openMenuSignal?: number | undefined;
  readonly backSignal?: number | undefined;
  readonly dockActionRequest?:
    | { readonly seq: number; readonly action: BaseDockAction }
    | null
    | undefined;
  readonly menuActionRequest?:
    | { readonly seq: number; readonly action: BaseMenuAction }
    | null
    | undefined;
  readonly searchCommandRequest?:
    | { readonly seq: number; readonly command: BaseSearchCommand }
    | null
    | undefined;
  readonly onRoute: (route: string) => void;
  readonly onTask: (threadId: ThreadId) => void;
  readonly onHeader?: ((header: BaseHeader) => void) | undefined;
  readonly onDock?: ((dock: BaseDock | null) => void) | undefined;
  readonly onMenu?: ((menu: BaseMenu | null) => void) | undefined;
  readonly onSearch?: ((state: BaseSearchState | null) => void) | undefined;
  readonly onTogglePin?: (() => Promise<void> | void) | undefined;
  readonly onOpenProjectFile?:
    | ((
        request: AppProjectFileOpenRequest,
      ) => Promise<AppOpenProjectFileStatus> | AppOpenProjectFileStatus)
    | undefined;
}) {
  const m = useMessages();
  const { projectId, appId } = props.app;
  const { environmentId, origin } = props;
  const [gate, setGate] = useState<
    | { readonly status: "refreshing" }
    | { readonly status: "failed" }
    | { readonly status: "ready"; readonly app: AppDetail; readonly attempt: number }
  >(() =>
    isAppDetailGrantExpired(props.app, Date.now())
      ? { status: "refreshing" }
      : { status: "ready", app: props.app, attempt: 0 },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch a fresh grant once before mounting a new AppDocument when the cached detail is expired; live WebViews renew their own grants.
  useEffect(() => {
    if (gate.status !== "refreshing") return;
    let cancelled = false;
    const checkedAt = Date.now();
    void runAppCommand(appAtomRegistry, mobileApps.getAppAccess, {
      environmentId,
      input: { projectId, appId, embedOrigin: origin },
    }).then(
      (fresh) => {
        if (cancelled) return;
        if (isAppDetailGrantExpired(fresh, checkedAt)) {
          setGate({ status: "failed" });
          return;
        }
        setGate({ status: "ready", app: fresh, attempt: 0 });
      },
      () => {
        if (!cancelled) setGate({ status: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [appId, environmentId, gate.status, origin, projectId]);

  const retry = async () => {
    props.onHeader?.({});
    props.onDock?.(null);
    props.onMenu?.(null);
    props.onSearch?.(null);
    const app = await runAppCommand(appAtomRegistry, mobileApps.getAppAccess, {
      environmentId,
      input: { projectId, appId, embedOrigin: origin },
    });
    setGate((current) => ({
      status: "ready",
      app,
      attempt: current.status === "ready" ? current.attempt + 1 : 0,
    }));
  };
  if (gate.status === "refreshing") {
    return (
      <View className="flex-1 items-center justify-center bg-screen">
        <AppActivityIndicator />
      </View>
    );
  }
  if (gate.status === "failed") {
    return (
      <View className="flex-1 items-center justify-center gap-3 px-6">
        <AppText className="text-center text-foreground">
          {m(msg("Could not open this App."))}
        </AppText>
        <Button
          label={m(msg("Try again"))}
          onPress={() => {
            setGate({ status: "refreshing" });
          }}
        />
      </View>
    );
  }
  return <AppDocument key={gate.attempt} {...props} app={gate.app} retry={retry} />;
}

function AppDocument({
  app,
  visibleForAi = false,
  surface = "page",
  environmentId,
  origin,
  route = "",
  pin,
  bottomInset,
  openMenuSignal = 0,
  backSignal = 0,
  dockActionRequest = null,
  menuActionRequest = null,
  searchCommandRequest = null,
  onRoute,
  onTask,
  onHeader,
  onDock,
  onMenu,
  onSearch,
  onTogglePin,
  onOpenProjectFile,
  retry,
}: Parameters<typeof AppWebView>[0] & { retry: () => Promise<void> }) {
  const m = useMessages();
  const locale = useLocale();
  const { themeAppearance: theme } = useAppearancePreferences();
  const { bridgeRpc } = mobileApps;
  const canExec = useAtomValue(bridgeRpc.exec.permissionAtom(environmentId));
  const canMigrate = useAtomValue(bridgeRpc.migrate.permissionAtom(environmentId));
  const canUpload = useAtomValue(bridgeRpc.put.permissionAtom(environmentId));
  const canReadProjectFiles = useAtomValue(
    bridgeRpc.resolveProjectFile.permissionAtom(environmentId),
  );
  const canSearchProjectFiles = useAtomValue(
    bridgeRpc.searchProjectFiles.permissionAtom(environmentId),
  );
  const writeLockedByMove = useIsMobileProjectWriteLockedByMove(environmentId, app.projectId);
  const canOpenProjectFile = Boolean(onOpenProjectFile && canReadProjectFiles);
  const ai = usePublishedAppAi(environmentId, app, visibleForAi && surface !== "panel");
  const context = {
    aiHost: ai.host,
    visibleForAi,
    surface,
    route,
    routeRevision: 0,
    locale,
    canWrite: isMobileAppWriteAllowed(canExec && canMigrate && canUpload, writeLockedByMove),
    ...(pin ? { pin } : {}),
    ...(typeof bottomInset === "number" ? { bottomInset } : {}),
  };
  const [question, setQuestion] = useState<SavedBaseSelection>();
  const closeQuestion = () => setQuestion(undefined);
  const isBase = app.appId === BOTTEGA_BASE_APP_ID;
  const bridge = useRef<ReturnType<typeof createAppBridge> | null>(null);
  const receive = useRef<((data: unknown) => void) | undefined>(undefined);
  const webView = useRef<Pick<WebView, "injectJavaScript"> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const statusRef = useRef<MobileAppDocumentStatus>("loading");
  const latest = useRef({ ...context, theme });
  const [status, setStatus] = useState<MobileAppDocumentStatus>("loading");
  const [retrying, setRetrying] = useState(false);
  const [document] = useState(() => {
    const session = uuidv4();
    const nonce = uuidv4();
    const access = mobileAppAccess(app, origin, session);
    const baseUrl = new URL(mobileShellPath, origin).href;
    const allowsDownloads = app.appId === BOTTEGA_BASE_APP_ID;
    return {
      access,
      session,
      nonce,
      source: {
        html: mobileAppDocument(access.entryUrl, session, nonce, allowsDownloads),
        baseUrl,
      },
    };
  });
  const access = useRef(document.access);
  const expires = useRef(app.accessExpiresAt);
  const renewal = useRef<Promise<AppAccess | undefined> | undefined>(undefined);

  const renew = useEffectEvent(() => {
    if (renewal.current) return renewal.current;
    const assetMount = bridge.current?.assetMount();
    const pending = runAppCommand(appAtomRegistry, mobileApps.getAppAccess, {
      environmentId,
      input: {
        projectId: app.projectId,
        appId: app.appId,
        embedOrigin: origin,
        ...(assetMount ? { renewAssetMount: assetMount } : {}),
      },
    })
      .then((next) => {
        if (next.snapshotId !== app.snapshotId) return undefined;
        const granted = mobileAppAccess(next, origin, document.session);
        access.current = granted;
        expires.current = next.accessExpiresAt;
        bridge.current?.setAccess(granted);
        return granted;
      })
      .catch(() => undefined)
      .finally(() => {
        renewal.current = undefined;
      });
    renewal.current = pending;
    return pending;
  });

  function fail() {
    statusRef.current = nextMobileAppDocumentStatus(statusRef.current, "error", isBase);
    clearTimeout(timer.current);
    bridge.current?.close();
    receive.current = undefined;
    onHeader?.({});
    onDock?.(null);
    onMenu?.(null);
    onSearch?.(null);
    setStatus(statusRef.current);
  }

  const clearBaseChrome = useEffectEvent(() => {
    onHeader?.({});
    onDock?.(null);
    onMenu?.(null);
    onSearch?.(null);
  });

  const applyBridgeEvent = useEffectEvent((event: MobileAppDocumentEvent) => {
    const next = nextMobileAppDocumentStatus(statusRef.current, event, isBase);
    if (next === statusRef.current) return;
    if (next === "failed") {
      if (isBase) {
        fail();
      } else {
        statusRef.current = "failed";
        setStatus("failed");
      }
      return;
    }
    statusRef.current = next;
    clearTimeout(timer.current);
    setStatus(next);
  });
  const handleHeader = useEffectEvent((header: BaseHeader) => {
    applyBridgeEvent("baseRendered");
    onHeader?.(header);
  });
  const handleDock = useEffectEvent((dock: BaseDock | null) => {
    onDock?.(dock);
  });
  const handleMenu = useEffectEvent((menu: BaseMenu | null) => {
    onMenu?.(menu);
  });
  const handleSearch = useEffectEvent((state: BaseSearchState) => {
    onSearch?.(state);
  });
  const handleRoute = useEffectEvent((nextRoute: string) => {
    applyBridgeEvent("baseRendered");
    onRoute(nextRoute);
  });
  const handleTogglePin = useEffectEvent(async () => {
    await onTogglePin?.();
  });
  const handleOpenProjectFile = useEffectEvent(
    async (request: AppProjectFileOpenRequest): Promise<AppOpenProjectFileStatus> =>
      (await onOpenProjectFile?.(request)) ?? "unavailable",
  );

  const makeBridge = useEffectEvent((signal: AbortSignal) =>
    createAppBridge({
      ...(aiSharing.deferUploads
        ? {
            authorizeTask: async (modelSelection) => {
              const visible = () =>
                latest.current.visibleForAi &&
                AppState.currentState === "active" &&
                !signal.aborted;
              if (!visible()) return undefined;
              // bottega: Only an explicit decline may suppress the app's error message.
              let declined = false;
              const permission = await aiSharing.authorize({
                environmentId,
                projectId: app.projectId,
                app: { projectId: app.projectId, appId: app.appId },
                modelSelection,
                onDecline: () => {
                  declined = true;
                },
                purpose: "appTask",
              });
              return visible() ? (declined ? null : permission?.approvedAi) : undefined;
            },
          }
        : {}),
      app,
      environmentId,
      registry: appAtomRegistry,
      rpc: bridgeRpc,
      messages: {
        invalidRequest: m(msg("Check the App request parameters.")),
        forbidden: m(msg("This session does not allow that operation.")),
        unavailable: m(msg("The App could not reach the host.")),
      },
      context: () => latest.current,
      access: () => access.current,
      renewAccess: renew,
      onShareCsv: (name, bytes) =>
        shareGeneratedAttachment({ bytes, attachment: { name, mimeType: "text/csv" }, signal }),
      onDownloadAttachment: ({ id, name, mimeType, url }) =>
        downloadAndShareAppAttachment({
          url,
          attachment: {
            name: name.trim() ? name : id,
            mimeType: mimeType ?? "application/octet-stream",
          },
          signal,
        }),
      onReady: () => {
        applyBridgeEvent("bridgeReady");
      },
      onTask,
      onRoute: handleRoute,
      onAskBase: async (selection) => {
        const saved = await saveProjectSelection(
          await mobileBaseClient(environmentId),
          app.projectId,
          selection,
        );
        if (!signal.aborted) setQuestion(saved);
      },
      ...(onHeader ? { onHeader: handleHeader } : {}),
      ...(onDock ? { onDock: handleDock } : {}),
      ...(onMenu ? { onMenu: handleMenu } : {}),
      ...(onSearch ? { onSearch: handleSearch } : {}),
      ...(onTogglePin ? { onTogglePin: handleTogglePin } : {}),
      onOpenProjectFile: handleOpenProjectFile,
      canOpenProjectFile,
      canSearchProjectFiles,
      prefetchBaseCatalog: isBase,
      taskStatus: (threadId) =>
        Atom.map(
          environmentThreadDetails.threadAtom(scopeThreadRef(environmentId, threadId)),
          (thread) => thread?.projection.runs[0]?.status,
        ),
    }),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A WebView document owns its bridge and the signed resource grant.
  useEffect(() => {
    const lifetime = new AbortController();
    const connection = makeBridge(lifetime.signal);
    bridge.current = connection;
    timer.current = setTimeout(() => applyBridgeEvent("timeout"), 12_000);
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout>;
    function schedule(delay: number) {
      refreshTimer = setTimeout(
        async () => {
          const grant = await renew();
          if (active)
            schedule(grant ? expires.current - APP_ACCESS_REFRESH_LEAD_MS - Date.now() : 30_000);
        },
        Math.max(delay, 1_000),
      );
    }
    schedule(expires.current - APP_ACCESS_REFRESH_LEAD_MS - Date.now());
    return () => {
      active = false;
      lifetime.abort();
      clearTimeout(timer.current);
      clearTimeout(refreshTimer);
      connection.close();
      bridge.current = null;
      receive.current = undefined;
      clearBaseChrome();
    };
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Send native appearance, permissions and language changes to the active document.
  useEffect(() => {
    const previous = latest.current;
    latest.current = { ...context, theme };
    bridge.current?.updateContext(context);
    if (previous.theme !== theme) bridge.current?.setTheme(theme);
  }, [context, theme]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Propagate delayed project-file grants or project availability after mount.
  useEffect(() => {
    bridge.current?.updateCapabilities({
      openProjectFile: canOpenProjectFile,
      searchProjectFiles: canSearchProjectFiles,
    });
  }, [canOpenProjectFile, canSearchProjectFiles]);
  const lastMenuSignal = useRef(openMenuSignal);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward native header More taps into the Base WebView.
  useEffect(() => {
    if (openMenuSignal === lastMenuSignal.current) return;
    lastMenuSignal.current = openMenuSignal;
    bridge.current?.openMenu();
  }, [openMenuSignal]);
  const lastBackSignal = useRef(backSignal);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward native Back requests into the Base WebView so open sheets dismiss first.
  useEffect(() => {
    if (backSignal === lastBackSignal.current) return;
    lastBackSignal.current = backSignal;
    bridge.current?.goBack();
  }, [backSignal]);
  const lastDockActionSeq = useRef(dockActionRequest?.seq ?? 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward native bottom dock taps into the Base WebView.
  useEffect(() => {
    if (!dockActionRequest || dockActionRequest.seq === lastDockActionSeq.current) return;
    lastDockActionSeq.current = dockActionRequest.seq;
    bridge.current?.dockAction(dockActionRequest.action);
  }, [dockActionRequest]);
  const lastMenuActionSeq = useRef(menuActionRequest?.seq ?? 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward native table menu actions into the Base WebView.
  useEffect(() => {
    if (!menuActionRequest || menuActionRequest.seq === lastMenuActionSeq.current) return;
    lastMenuActionSeq.current = menuActionRequest.seq;
    bridge.current?.menuAction(menuActionRequest.action);
  }, [menuActionRequest]);
  const lastSearchCommandSeq = useRef(searchCommandRequest?.seq ?? 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward native record search queries and selections into the Base WebView.
  useEffect(() => {
    if (!searchCommandRequest || searchCommandRequest.seq === lastSearchCommandSeq.current) return;
    lastSearchCommandSeq.current = searchCommandRequest.seq;
    bridge.current?.searchCommand(searchCommandRequest.command);
  }, [searchCommandRequest]);

  function onMessage(event: WebViewMessageEvent) {
    const incoming = readMobileAppMessage(event.nativeEvent.data, document.nonce);
    if (!incoming) return;
    if (incoming.type === "navigation") {
      fail();
      return;
    }
    const { message } = incoming;
    if (receive.current) receive.current(message);
    else if (
      isAppBridgeRequest(message) &&
      message.session === document.session &&
      status === "loading"
    ) {
      receive.current = bridge.current?.connect(message, {
        send: (data) =>
          webView.current?.injectJavaScript(`window.__bottegaReceive(${inlineJson(data)});true;`),
        close: () => {},
      });
    }
  }

  if (status === "failed") {
    return (
      <View className="flex-1 items-center justify-center gap-3 px-6">
        <AppText className="text-center text-foreground">
          {m(msg("Could not open this App."))}
        </AppText>
        <Button
          label={m(msg("Try again"))}
          loading={retrying}
          onPress={() => {
            setRetrying(true);
            void retry().catch(() => setRetrying(false));
          }}
        />
      </View>
    );
  }
  return (
    <View className="flex-1 bg-screen">
      {ai.notice}
      {question ? (
        <Modal visible presentationStyle="pageSheet" onRequestClose={closeQuestion}>
          <View className="flex-1 bg-screen">
            <SafeAreaView style={{ flex: 1 }}>
              <View className="flex-row items-center justify-between gap-2 ps-4 pt-1">
                <AppText
                  accessibilityRole="header"
                  className="flex-1 font-t3-semibold text-lg text-foreground"
                >
                  {m(msg("Choose a conversation"))}
                </AppText>
                <Button tone="text" label={m(msg("Cancel"))} onPress={closeQuestion} />
              </View>
              <BaseConversations {...question} close={closeQuestion} />
            </SafeAreaView>
          </View>
        </Modal>
      ) : null}
      <WebView
        ref={(view) => {
          webView.current = view;
        }}
        source={document.source}
        style={{ flex: 1, backgroundColor: "transparent" }}
        automaticallyAdjustContentInsets={false}
        contentInsetAdjustmentBehavior="never"
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(request) => {
          const permitted = isAppNavigation(
            request.url,
            document.access.entryUrl,
            document.source.baseUrl,
          );
          if (
            permitted ||
            isAppNavigation(request.url, access.current.entryUrl, document.source.baseUrl)
          )
            return true;
          fail();
          return false;
        }}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccess={false}
        {...mobileAppWebViewMediaProps(isBase)}
        sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false}
        onMessage={onMessage}
        onError={fail}
        onContentProcessDidTerminate={fail}
        onRenderProcessGone={fail}
        webviewDebuggingEnabled={__DEV__}
      />
      {status === "loading" ? (
        <View
          accessibilityRole="progressbar"
          className="absolute inset-0 items-center justify-center bg-screen"
        >
          <AppActivityIndicator />
        </View>
      ) : null}
    </View>
  );
}
