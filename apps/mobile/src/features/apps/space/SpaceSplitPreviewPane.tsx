/**
 * [INPUT]: Active split Space selection, Space catalogs, connection/tunnel state, and workspace sidebar toggle controls.
 * [OUTPUT]: Right-column Option-C Space workbench panel with item header actions (pin, Ask agent, full screen) and live embedded Base / Open Artifact previews.
 * [POS]: Mounted in the split detail column on iPad and unfolded foldables when the Space workspace tab is selected.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { StackActions, useIsFocused, useNavigation } from "@react-navigation/native";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthFilesystemReadScope, AuthOrchestrationOperateScope } from "@t3tools/contracts";
import {
  BASE_TABLE_LIST_ROUTE,
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  baseTargetRoute,
} from "@t3tools/contracts/baseRoutes";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { use, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { EmptyState } from "../../../components/ui/EmptyState";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { useEnvironmentPreviewTunnelOff, useProject } from "../../../state/entities";
import { useEnvironmentQuery } from "../../../state/query";
import { useEnvironmentScope, usePreparedConnection } from "../../../state/session";
import { fileRoutePathSegments } from "../../files/filePath";
import { localPreviewUrlForDevice } from "../../browser/browserTabs";
import { TunnelWebView } from "../../browser/TunnelWebView";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { useSidebarToggle } from "../../layout/useSidebarToggle";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { AppWebView } from "../AppWebView";
import {
  buildArtifactWebViewBridgeScript,
  buildResolveHeldArtifactRequestScript,
  getOrCreateArtifactBridgeToken,
  parseArtifactWebViewBridgeMessage,
  resolveArtifactBridgeAllowedTarget,
  resolveArtifactWebViewBridgeConfig,
} from "../artifacts/artifactWebViewBridge.logic";
import { disposePreviewTunnelSession } from "../artifacts/previewTunnelBridge";
import { useArtifactCollaboration } from "../artifacts/useArtifactCollaboration";
import { mobileApps } from "../mobileApps";
import { MobileProjectMoveFallbackNotice } from "../projectMove/MobileProjectMoveFallbackNotice";
import { MobileProjectMoveReadOnlyBanner } from "../projectMove/MobileProjectMoveReadOnlyBanner";
import { MobileProjectMoveStatusView } from "../projectMove/MobileProjectMoveStatusView";
import {
  useIsMobileProjectWriteLockedByMove,
  useMobileProjectMoveStatus,
} from "../projectMove/mobileProjectMoveStore";
import { removeRelocatedPersistedPinnedAppEntry } from "../projectMove/persistedPinnedShortcuts";
import {
  selectScopedConfirmedFallback,
  type MobileMovedTargetTableFallback,
} from "../projectMove/resolveMovedTarget";
import { useMobileMovedTargetResolution } from "../projectMove/useMobileMovedTargetResolution";
import { SpaceBrandIcon, SpaceCreationIcon } from "./SpaceArtwork";
import { SpaceCardThumbnail } from "./SpaceCardThumbnail";
import { useSpaceLabels } from "./SpaceLabels";
import { SpaceMoveToFolderSheet } from "./SpaceMoveToFolderSheet";
import {
  closeSpaceArtifactPreviewTab,
  openSpaceArtifact,
  openSpaceArtifactStreamed,
  recordSpaceItemOpened,
  spaceArtifactsCatalogAtom,
  spaceBaseCatalogAtom,
  spaceOpenedAtAtom,
  spaceOptimisticTrashedKeysAtom,
  toggleSpaceItemPin,
} from "./spaceAdapter";
import { triggerSpaceCreate } from "./spaceCreateTrigger";
import { moveTargetFromSpaceItem } from "./spaceFolders.logic";
import {
  DEFAULT_SPACE_FILTER_STATE,
  buildBaseSpaceItems,
  createSpaceOpenGuard,
  filterAndSortSpaceItems,
  mergeSpaceItems,
  spaceArtifactItemKey,
  spaceTilePalette,
  type SpaceOpenGuard,
} from "./spaceScreen.logic";
import {
  cacheSpaceSplitArtifactUrl,
  evictSpaceSplitArtifactUrl,
  selectSpaceSplitItem,
  spaceSplitArtifactUrlCacheAtom,
  spaceSplitSelectedKeyAtom,
  spaceSplitSelectionRevisionAtom,
  spaceSplitVisibleItemsAtom,
} from "./spaceSplitState";
import {
  isSpaceSplitPreviewLive,
  resolveSelectedSpaceSplitItem,
  resolveSpaceBaseRouteSync,
  resolveSpaceSplitHeaderItem,
  settleSpaceSplitPreviewOpen,
} from "./spaceSplitWorkbench.logic";
import type { SpaceArtifactItem, SpaceBaseItem, SpaceItem, SpaceMoveTarget } from "./spaceTypes";

function SpaceSplitFallbackBasePreview(props: {
  readonly fallback: MobileMovedTargetTableFallback;
  readonly live: boolean;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const connection = usePreparedConnection(props.fallback.targetEnvironmentId);
  const canReadFiles = useEnvironmentScope(
    props.fallback.targetEnvironmentId,
    AuthFilesystemReadScope,
  );
  const project = useProject(
    scopeProjectRef(props.fallback.targetEnvironmentId, props.fallback.targetProjectId),
  );
  const origin =
    connection._tag === "Some" ? new URL(connection.value.httpBaseUrl).origin : undefined;
  const detail = useEnvironmentQuery(
    props.live && origin
      ? mobileApps.appDetail({
          environmentId: props.fallback.targetEnvironmentId,
          input: {
            projectId: props.fallback.targetProjectId,
            appId: BOTTEGA_BASE_APP_ID,
            embedOrigin: origin,
          },
        })
      : null,
  );
  const [fallbackRoute, setFallbackRoute] = useState<string>(props.fallback.route);
  const [dismissed, setDismissed] = useState(false);
  const activeTable = baseTableFromRoute(fallbackRoute);
  const app = detail.data;

  if (!props.live) {
    return <View className="flex-1 bg-screen" />;
  }

  return (
    <View className="flex-1 bg-screen">
      {!dismissed && !activeTable ? (
        <View className="pt-2">
          <MobileProjectMoveFallbackNotice
            info={{
              reason: props.fallback.reason,
              targetEnvironmentLabel: props.fallback.targetEnvironmentLabel,
              ...(props.fallback.originalTableName
                ? { originalTableName: props.fallback.originalTableName }
                : {}),
              ...(props.fallback.originalAppName
                ? { originalAppName: props.fallback.originalAppName }
                : {}),
            }}
            onDismiss={() => setDismissed(true)}
          />
        </View>
      ) : null}
      {app && origin ? (
        <AppWebView
          key={JSON.stringify([
            props.fallback.targetEnvironmentId,
            props.fallback.targetProjectId,
            BOTTEGA_BASE_APP_ID,
            app.snapshotId,
            origin,
            props.fallback.reason,
          ])}
          app={app}
          environmentId={props.fallback.targetEnvironmentId}
          origin={origin}
          route={props.fallback.route}
          onRoute={setFallbackRoute}
          onOpenProjectFile={
            canReadFiles && project?.workspaceRoot
              ? ({ relativePath }) => {
                  navigation.dispatch(
                    StackActions.push("NewTaskFile", {
                      environmentId: String(props.fallback.targetEnvironmentId),
                      cwd: project.workspaceRoot,
                      projectName: project.title,
                      path: fileRoutePathSegments(relativePath),
                    }),
                  );
                  return "opened" as const;
                }
              : undefined
          }
          onTask={(threadId) =>
            navigation.dispatch(
              StackActions.push("Thread", {
                environmentId: props.fallback.targetEnvironmentId,
                threadId,
              }),
            )
          }
        />
      ) : detail.error || !origin ? (
        <View className="flex-1 items-center justify-center px-6">
          <View className="w-full max-w-sm">
            <EmptyState
              variant="plain"
              title={gt`Could not load table preview`}
              detail={detail.error ?? gt`Connect to the host computer and try again.`}
              actionLabel={origin ? gt`Try again` : undefined}
              onAction={origin ? detail.refresh : undefined}
            />
          </View>
        </View>
      ) : (
        <View className="flex-1 items-center justify-center bg-screen">
          <AppActivityIndicator />
        </View>
      )}
    </View>
  );
}

function SpaceSplitBasePreview(props: {
  readonly item: SpaceBaseItem;
  readonly route: string;
  readonly tableId?: string | undefined;
  readonly tableName: string;
  readonly selectionRevision: number;
  readonly live: boolean;
  readonly onRouteChange: (nextRoute: string) => void;
  readonly onOpenFullScreen: () => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const connection = usePreparedConnection(props.item.environmentId);
  const canReadFiles = useEnvironmentScope(props.item.environmentId, AuthFilesystemReadScope);
  const project = useProject(scopeProjectRef(props.item.environmentId, props.item.projectId));
  const activeMove = useMobileProjectMoveStatus(props.item.environmentId, props.item.projectId);
  const origin =
    connection._tag === "Some" ? new URL(connection.value.httpBaseUrl).origin : undefined;
  const detail = useEnvironmentQuery(
    props.live && origin
      ? mobileApps.appDetail({
          environmentId: props.item.environmentId,
          input: {
            projectId: props.item.projectId,
            appId: BOTTEGA_BASE_APP_ID,
            embedOrigin: origin,
          },
        })
      : null,
  );
  const app = detail.data;
  const {
    checking: movedChecking,
    resolution: movedResolution,
    probeKey: movedProbeKey,
    recheck: recheckMovedTarget,
    confirmMatchedTarget,
  } = useMobileMovedTargetResolution({
    environmentId: props.item.environmentId,
    projectId: props.item.projectId,
    appId: BOTTEGA_BASE_APP_ID,
    route: props.route || undefined,
    tableId: props.tableId,
    tableName: props.tableName,
    projectName: project?.title?.trim() || props.item.projectName,
    hasLoadedApp: Boolean(app && origin),
    enabled: props.live,
  });

  const [confirmedFallbackState, setConfirmedFallbackState] = useState<{
    readonly probeKey: string;
    readonly fallback: MobileMovedTargetTableFallback;
  } | null>(null);
  const [pendingOpen, setPendingOpen] = useState<{
    readonly requestSeq: number;
    readonly probeKey: string;
    readonly matchKey: string;
  } | null>(null);
  const matchKey =
    movedResolution?.kind === "matched"
      ? `${movedResolution.targetEnvironmentId}:${movedResolution.targetProjectId}:${movedResolution.appId}:${movedResolution.tableId ?? ""}:${movedResolution.route}`
      : null;
  const openingTarget =
    pendingOpen !== null &&
    movedProbeKey !== null &&
    matchKey !== null &&
    pendingOpen.probeKey === movedProbeKey &&
    pendingOpen.matchKey === matchKey;
  const mountedRef = useRef(true);
  const openRequestSeqRef = useRef(0);
  const latestMatchKeyRef = useRef<string | null>(null);
  const latestProbeKeyRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks mount lifetime so pre-open target revalidation never navigates after unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openRequestSeqRef.current += 1;
    };
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidates in-flight pre-open confirmation if the resolved match or probe changes
  useEffect(() => {
    latestMatchKeyRef.current = matchKey;
    latestProbeKeyRef.current = movedProbeKey;
    openRequestSeqRef.current += 1;
  }, [matchKey, movedProbeKey]);

  const wasBlurredRef = useRef(false);
  const recheckOnFocus = useEffectEvent(() => {
    recheckMovedTarget();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-probes moved target when returning from pushed Connect settings
  useEffect(() => {
    const unsubscribeBlur = navigation.addListener("blur", () => {
      wasBlurredRef.current = true;
    });
    const unsubscribeFocus = navigation.addListener("focus", () => {
      if (!wasBlurredRef.current) return;
      wasBlurredRef.current = false;
      recheckOnFocus();
    });
    return () => {
      unsubscribeBlur();
      unsubscribeFocus();
    };
  }, [navigation]);

  const activeFallback = selectScopedConfirmedFallback({
    probeKey: movedProbeKey,
    checking: movedChecking,
    resolution: movedResolution,
    confirmed: confirmedFallbackState,
  });
  const prunedFallbackKeyRef = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the relocated source shortcut once the split preview lands on the target project's TableList fallback
  useEffect(() => {
    if (!activeFallback) return;
    const key = `${activeFallback.targetEnvironmentId}:${activeFallback.targetProjectId}:${activeFallback.reason}`;
    if (prunedFallbackKeyRef.current === key) return;
    prunedFallbackKeyRef.current = key;
    removeRelocatedPersistedPinnedAppEntry({
      environmentId: props.item.environmentId,
      projectId: props.item.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      tableId: props.tableId,
      tableName: props.tableName,
      route: props.route || undefined,
    });
  }, [
    activeFallback,
    props.item.environmentId,
    props.item.projectId,
    props.route,
    props.tableId,
    props.tableName,
  ]);

  const handleOpenMatchedTarget = async () => {
    if (
      movedChecking ||
      openingTarget ||
      movedResolution?.kind !== "matched" ||
      matchKey === null ||
      movedProbeKey === null
    ) {
      return;
    }
    const match = movedResolution;
    const currentMatchKey = matchKey;
    const currentProbeKey = movedProbeKey;
    const requestSeq = openRequestSeqRef.current + 1;
    openRequestSeqRef.current = requestSeq;
    setPendingOpen({ requestSeq, probeKey: currentProbeKey, matchKey: currentMatchKey });
    const confirmed = await confirmMatchedTarget(match).finally(() => {
      if (mountedRef.current) {
        setPendingOpen((current) => (current?.requestSeq === requestSeq ? null : current));
      }
    });
    if (
      !mountedRef.current ||
      openRequestSeqRef.current !== requestSeq ||
      latestMatchKeyRef.current !== currentMatchKey ||
      latestProbeKeyRef.current !== currentProbeKey
    ) {
      return;
    }

    if (confirmed.kind === "unconfirmed") {
      recheckMovedTarget();
      return;
    }

    removeRelocatedPersistedPinnedAppEntry({
      environmentId: props.item.environmentId,
      projectId: props.item.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      tableId: props.tableId,
      tableName: props.tableName,
      route: props.route || undefined,
    });

    if (confirmed.kind === "table_fallback") {
      setConfirmedFallbackState({ probeKey: currentProbeKey, fallback: confirmed });
      return;
    }

    navigation.navigate("BottegaApp", {
      environmentId: confirmed.targetEnvironmentId,
      projectId: confirmed.targetProjectId,
      appId: confirmed.appId,
      ...(confirmed.route ? { route: confirmed.route } : {}),
      ...(confirmed.tableId ? { tableId: confirmed.tableId } : {}),
      ...(confirmed.tableName ? { tableName: confirmed.tableName } : {}),
      projectName: confirmed.targetProjectTitle,
      environmentName: confirmed.targetEnvironmentLabel,
      ...(confirmed.appName ? { appName: confirmed.appName } : {}),
      relocatedFromMove: true,
    });
  };

  const handleChooseAnotherTargetTable = () => {
    if (movedChecking || openingTarget || movedResolution?.kind !== "matched") return;
    removeRelocatedPersistedPinnedAppEntry({
      environmentId: props.item.environmentId,
      projectId: props.item.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      tableId: props.tableId,
      tableName: props.tableName,
      route: props.route || undefined,
    });
    navigation.navigate("BottegaApp", {
      environmentId: movedResolution.targetEnvironmentId,
      projectId: movedResolution.targetProjectId,
      appId: BOTTEGA_BASE_APP_ID,
      route: BASE_TABLE_LIST_ROUTE,
      projectName: movedResolution.targetProjectTitle,
      environmentName: movedResolution.targetEnvironmentLabel,
    });
  };

  if (!props.live) {
    return <View className="flex-1 bg-screen" />;
  }

  if (activeFallback) {
    return (
      <SpaceSplitFallbackBasePreview
        key={`${activeFallback.targetEnvironmentId}:${activeFallback.targetProjectId}:${activeFallback.reason}`}
        fallback={activeFallback}
        live={props.live}
      />
    );
  }

  if (
    movedResolution !== null &&
    (movedResolution.kind === "matched" || movedResolution.kind === "unconfirmed")
  ) {
    return (
      <MobileProjectMoveStatusView
        resolution={movedResolution}
        checking={movedChecking}
        opening={openingTarget}
        onOpenTarget={() => {
          void handleOpenMatchedTarget();
        }}
        onChooseAnotherTable={
          movedResolution.kind === "matched" && movedResolution.entryKind === "base_table"
            ? handleChooseAnotherTargetTable
            : undefined
        }
        onOpenConnect={() => navigation.dispatch(StackActions.push("SettingsEnvironments"))}
        onCheckAgain={recheckMovedTarget}
      />
    );
  }

  if (app && origin) {
    const documentKey = JSON.stringify([
      props.item.environmentId,
      props.item.projectId,
      BOTTEGA_BASE_APP_ID,
      app.snapshotId,
      origin,
      props.item.key,
      props.selectionRevision,
    ]);
    const initialItemRoute = baseTableRoute(props.item.tableName);
    const initialWebViewRoute =
      props.route === initialItemRoute && props.item.tableId?.trim()
        ? baseTargetRoute({ tableId: props.item.tableId.trim() })
        : props.route;
    return (
      <View className="flex-1 bg-screen">
        {activeMove ? (
          <View className="pt-2">
            <MobileProjectMoveReadOnlyBanner activeMove={activeMove} />
          </View>
        ) : null}
        <AppWebView
          key={documentKey}
          app={app}
          environmentId={props.item.environmentId}
          origin={origin}
          route={initialWebViewRoute}
          onRoute={props.onRouteChange}
          onOpenProjectFile={
            canReadFiles && project?.workspaceRoot
              ? ({ relativePath }) => {
                  navigation.dispatch(
                    StackActions.push("NewTaskFile", {
                      environmentId: String(props.item.environmentId),
                      cwd: project.workspaceRoot,
                      projectName: project.title,
                      path: fileRoutePathSegments(relativePath),
                    }),
                  );
                  return "opened" as const;
                }
              : undefined
          }
          onTask={(threadId) =>
            navigation.dispatch(
              StackActions.push("Thread", {
                environmentId: props.item.environmentId,
                threadId,
              }),
            )
          }
        />
      </View>
    );
  }

  if (movedChecking) {
    return (
      <View className="flex-1 items-center justify-center bg-screen">
        <AppActivityIndicator />
      </View>
    );
  }

  if (detail.error || !origin) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <View className="w-full max-w-sm">
          <EmptyState
            variant="plain"
            title={gt`Could not load table preview`}
            detail={detail.error ?? gt`Connect to the host computer and try again.`}
            actionLabel={origin ? gt`Try again` : gt`Open full screen`}
            onAction={origin ? detail.refresh : props.onOpenFullScreen}
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 items-center justify-center bg-screen">
      <AppActivityIndicator />
    </View>
  );
}

function SpaceSplitArtifactPreview(props: {
  readonly item: SpaceArtifactItem;
  readonly live: boolean;
  readonly isDark: boolean;
  readonly mutedIconColor: string;
  readonly openGuard: SpaceOpenGuard;
  readonly onRetry: () => void;
  readonly collaboration: ReturnType<typeof useArtifactCollaboration>;
  readonly onBindEvaluator: (evaluate: ((script: string) => void) | null) => void;
}) {
  const { item, live, isDark, mutedIconColor, openGuard, onRetry, collaboration, onBindEvaluator } =
    props;
  const { key: itemKey, environmentId, artifactId } = item;
  const gt = useGT();
  const navigation = useNavigation();
  const urlCache = useAtomValue(spaceSplitArtifactUrlCacheAtom);
  const tunnelOff = useEnvironmentPreviewTunnelOff(environmentId);
  const cachedUrl = urlCache.get(itemKey) ?? item.url ?? null;
  const [bootError, setBootError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [unsupported, setUnsupported] = useState<string | null>(null);
  const [openingStreamed, setOpeningStreamed] = useState(false);

  const sessionKey = spaceArtifactItemKey(environmentId, artifactId);
  const bridgeToken = getOrCreateArtifactBridgeToken(sessionKey);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- boots the selected Open Artifact on the host daemon whenever the active split selection has no cached loopback URL
  useEffect(() => {
    if (!live || cachedUrl !== null || tunnelOff) return;
    let cancelled = false;
    void openSpaceArtifact({
      environmentId,
      artifactId,
    }).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        cacheSpaceSplitArtifactUrl(itemKey, result.value.url);
      } else {
        setBootError(result.message ?? gt`Please check the host connection and try again.`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [live, itemKey, environmentId, artifactId, cachedUrl, tunnelOff, gt]);

  const deviceUrl = cachedUrl ? localPreviewUrlForDevice(cachedUrl) : null;
  const allowedTarget = deviceUrl ? resolveArtifactBridgeAllowedTarget(deviceUrl) : undefined;
  const injectedJavaScript =
    allowedTarget !== undefined
      ? (buildArtifactWebViewBridgeScript(
          resolveArtifactWebViewBridgeConfig({
            origin: collaboration.origin,
            threadState: collaboration.threadState,
            shellOrigin: allowedTarget.origin,
            shellPath: allowedTarget.shellPath,
            bridgeToken,
          }),
        ) ?? undefined)
      : undefined;
  const bridgeAllowedOrigin =
    injectedJavaScript !== undefined ? allowedTarget?.allowedUrl : undefined;

  const openInStreamedBrowser = async () => {
    if (openingStreamed) return;
    const token = openGuard.begin(`streamed:${itemKey}`);
    if (token === null) return;
    setOpeningStreamed(true);
    const result = await openSpaceArtifactStreamed({
      environmentId,
      artifactId,
    });
    setOpeningStreamed(false);
    settleSpaceSplitPreviewOpen({
      guard: openGuard,
      token,
      value: result,
      onStaleCleanup: (stale) => {
        if (stale.ok) {
          closeSpaceArtifactPreviewTab({
            environmentId,
            threadId: stale.value.threadId,
            tabId: stale.value.tabId,
          });
        }
      },
      onCommit: (current) => {
        if (current.ok) {
          navigation.navigate("ThreadBrowserPreview", {
            environmentId,
            threadId: current.value.threadId,
            tabId: current.value.tabId,
            spaceArtifact: { artifact: item, openedFrom: "space" },
            closeTabOnExit: true,
          });
          return;
        }
        Dialog.alert(
          gt`Could not open preview`,
          current.message ?? gt`Please check the host connection and try again.`,
        );
      },
    });
  };

  if (!live) {
    return <View className="flex-1 bg-screen" />;
  }

  const showFallback = tunnelOff || unsupported !== null || loadFailed || bootError !== null;
  if (showFallback) {
    return (
      <View className="flex-1 items-center justify-center bg-screen px-6 py-8">
        <View className="w-full max-w-md items-center gap-4">
          <View className="w-full overflow-hidden rounded-xl border border-border bg-surface">
            <SpaceCardThumbnail item={item} isDark={isDark} mutedIconColor={mutedIconColor} />
          </View>
          <EmptyState
            variant="plain"
            title={
              tunnelOff
                ? gt`Live preview tunnel is off`
                : unsupported !== null
                  ? gt`Inline preview unavailable on this device`
                  : gt`Could not load live preview`
            }
            detail={
              bootError ??
              unsupported ??
              gt`You can still open this artifact in the streamed browser or full screen.`
            }
            actionLabel={openingStreamed ? gt`Opening…` : gt`Open in streamed browser`}
            onAction={() => {
              void openInStreamedBrowser();
            }}
          />
          {!tunnelOff && unsupported === null ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                openGuard.invalidate();
                disposePreviewTunnelSession(sessionKey);
                evictSpaceSplitArtifactUrl(itemKey);
                onRetry();
              }}
              className="min-h-[36px] justify-center rounded-lg px-3 active:opacity-70"
            >
              <AppText className="text-[13px] font-t3-medium text-primary-text">
                {gt`Try again`}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  if (!deviceUrl) {
    return (
      <View className="flex-1 items-center justify-center bg-screen">
        <AppActivityIndicator />
      </View>
    );
  }

  return (
    <TunnelWebView
      key={sessionKey}
      ref={(instance) => {
        onBindEvaluator(
          instance
            ? (script) => {
                void instance.evaluateJavaScript?.(script);
              }
            : null,
        );
      }}
      className="flex-1"
      environmentId={environmentId}
      url={deviceUrl}
      sessionKey={sessionKey}
      injectedJavaScript={injectedJavaScript}
      bridgeAllowedOrigin={bridgeAllowedOrigin}
      onNavigationChange={(next) => {
        if (next.loading) setLoadFailed(false);
      }}
      onPageMessage={(raw) => {
        const message = parseArtifactWebViewBridgeMessage(raw);
        if (!message) return;
        if (message.type === "send-to-agent") {
          collaboration.onSendToAgent(message.replayId);
          return;
        }
        if (message.type === "ask-agent") {
          collaboration.onAskAgent();
        }
      }}
      onLoadError={(failure) => {
        if (failure.unsupported) {
          setUnsupported(failure.description);
          return;
        }
        setLoadFailed(true);
      }}
    />
  );
}

function SpaceSplitSelectedWorkbench(props: {
  readonly item: SpaceItem;
  readonly live: boolean;
  readonly selectionRevision: number;
  readonly allItemsByKey: ReadonlyMap<string, SpaceItem>;
  readonly visibleKeys: ReadonlySet<string>;
  readonly baseRouteOverride: {
    readonly itemKey: string;
    readonly route: string;
    readonly revision: number;
  } | null;
  readonly onBaseRouteOverride: (
    next: { readonly itemKey: string; readonly route: string; readonly revision: number } | null,
  ) => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const sidebarToggle = useSidebarToggle();
  const { colorScheme, colors } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";
  const urlCache = useAtomValue(spaceSplitArtifactUrlCacheAtom);
  const [artifactRetryCount, setArtifactRetryCount] = useState(0);
  const [pinning, setPinning] = useState(false);
  const [moveTarget, setMoveTarget] = useState<SpaceMoveTarget | null>(null);
  const evaluateWebViewRef = useRef<((script: string) => void) | null>(null);
  const [openGuard] = useState(() => createSpaceOpenGuard(false));

  const item = props.item;
  const live = props.live;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidates in-flight streamed/full-screen preview opens when selection changes (keyed remount), the workbench loses focus/tab activity, or it unmounts
  useLayoutEffect(() => {
    openGuard.setActive(live);
    return () => {
      openGuard.setActive(false);
    };
  }, [openGuard, live]);

  const activeBaseRoute =
    item.kind === "base"
      ? props.baseRouteOverride?.itemKey === item.key &&
        props.baseRouteOverride.revision === props.selectionRevision
        ? props.baseRouteOverride.route
        : baseTableRoute(item.tableName)
      : undefined;
  const routedBaseTable =
    item.kind === "base" && activeBaseRoute !== undefined
      ? baseTableFromRoute(activeBaseRoute)
      : undefined;
  const headerItem = resolveSpaceSplitHeaderItem({
    item,
    routedBaseTable,
    allItemsByKey: props.allItemsByKey,
  });
  const isBaseOverview = item.kind === "base" && routedBaseTable === undefined;

  const artifactItem = item.kind === "artifact" ? item : null;
  const sessionKey = artifactItem
    ? spaceArtifactItemKey(artifactItem.environmentId, artifactItem.artifactId)
    : undefined;
  const bridgeToken = sessionKey ? getOrCreateArtifactBridgeToken(sessionKey) : undefined;

  const collaboration = useArtifactCollaboration({
    environmentId: item.environmentId,
    spaceArtifact: artifactItem ? { artifact: artifactItem, openedFrom: "space" } : undefined,
    onResolveHeldRequest: (replayId, action) => {
      if (!bridgeToken) return;
      const script = buildResolveHeldArtifactRequestScript(replayId, action, bridgeToken);
      evaluateWebViewRef.current?.(script);
    },
  });

  const palette = spaceTilePalette(headerItem.creationKind, isDark);
  const canOperateSpace = useEnvironmentScope(
    headerItem.environmentId,
    AuthOrchestrationOperateScope,
  );
  const writeLockedByMove = useIsMobileProjectWriteLockedByMove(
    headerItem.environmentId,
    headerItem.projectId ?? null,
  );
  const moveTargetLocked = useIsMobileProjectWriteLockedByMove(
    moveTarget
      ? moveTarget.kind === "folder"
        ? moveTarget.folder.environmentId
        : moveTarget.environmentId
      : null,
    moveTarget
      ? moveTarget.kind === "folder"
        ? moveTarget.folder.projectId
        : moveTarget.projectId
      : null,
  );
  const effectiveBaseTableName =
    item.kind === "base"
      ? headerItem.kind === "base"
        ? headerItem.tableName
        : item.tableName
      : "";
  const effectiveBaseTableId =
    item.kind === "base"
      ? routedBaseTable === undefined
        ? undefined
        : routedBaseTable.toLowerCase() === item.tableName.toLowerCase()
          ? (item.tableId ??
            (headerItem.kind === "base" &&
            headerItem.tableName.toLowerCase() === routedBaseTable.toLowerCase()
              ? headerItem.tableId
              : undefined))
          : headerItem.kind === "base" &&
              headerItem.tableName.toLowerCase() === routedBaseTable.toLowerCase()
            ? headerItem.tableId
            : undefined
      : undefined;
  const typeText = kindLabel(headerItem.creationKind);
  const projectLabel = headerItem.projectName || gt`Personal drafts`;
  const activeArtifactUrl =
    artifactItem !== null
      ? (urlCache.get(artifactItem.key) ?? artifactItem.url ?? undefined)
      : undefined;

  const handleBaseRouteChange = (nextRoute: string) => {
    if (item.kind !== "base") return;
    const sync = resolveSpaceBaseRouteSync({
      currentItem: item,
      nextRoute,
      visibleKeys: props.visibleKeys,
    });
    props.onBaseRouteOverride({
      itemKey: sync.routeOwnerKey,
      route: nextRoute,
      revision: props.selectionRevision,
    });
    if (sync.selectSidebarKey) {
      recordSpaceItemOpened(sync.selectSidebarKey);
      selectSpaceSplitItem(sync.selectSidebarKey, { preserveBaseRoute: true });
    }
  };

  const handleTogglePin = async () => {
    if (pinning || isBaseOverview || writeLockedByMove) return;
    void Haptics.selectionAsync().catch(() => undefined);
    setPinning(true);
    const result = await toggleSpaceItemPin(headerItem);
    setPinning(false);
    if (!result.ok) {
      Dialog.alert(
        gt`Could not update pin`,
        result.message ?? gt`Please check the host connection and try again.`,
      );
    }
  };

  const handleOpenFullScreen = async (explicitUrl?: string) => {
    recordSpaceItemOpened(headerItem.key);
    if (item.kind === "base") {
      openGuard.invalidate();
      navigation.navigate("BottegaApp", {
        environmentId: item.environmentId,
        projectId: item.projectId,
        appId: BOTTEGA_BASE_APP_ID,
        route: activeBaseRoute ?? baseTableRoute(item.tableName),
        ...(effectiveBaseTableId ? { tableId: effectiveBaseTableId } : {}),
        tableName: effectiveBaseTableName,
        ...(item.projectName ? { projectName: item.projectName } : {}),
      });
      return;
    }
    const targetUrl = explicitUrl ?? activeArtifactUrl;
    if (targetUrl) {
      openGuard.invalidate();
      navigation.navigate("ThreadLocalPreview", {
        environmentId: item.environmentId,
        url: targetUrl,
        sessionKey: spaceArtifactItemKey(item.environmentId, item.artifactId),
        spaceArtifact: { artifact: item, openedFrom: "space" },
      });
      return;
    }
    const token = openGuard.begin(`fullscreen:${item.key}`);
    if (token === null) return;
    const opened = await openSpaceArtifact({
      environmentId: item.environmentId,
      artifactId: item.artifactId,
    });
    settleSpaceSplitPreviewOpen({
      guard: openGuard,
      token,
      value: opened,
      onCommit: (current) => {
        if (current.ok) {
          cacheSpaceSplitArtifactUrl(item.key, current.value.url);
          navigation.navigate("ThreadLocalPreview", {
            environmentId: item.environmentId,
            url: current.value.url,
            sessionKey: spaceArtifactItemKey(item.environmentId, item.artifactId),
            spaceArtifact: { artifact: current.value.artifact, openedFrom: "space" },
          });
          return;
        }
        Dialog.alert(
          gt`Could not open artifact`,
          current.message ?? gt`Please check the host connection and try again.`,
        );
      },
    });
  };

  const topSafePadding = Platform.OS === "ios" ? Math.max(insets.top, 6) : 0;

  return (
    <View className="flex-1 bg-screen">
      {/* Option-C Workbench Header */}
      <View
        className="border-b border-border bg-screen px-4 pb-2.5"
        style={{ paddingTop: topSafePadding + 10 }}
      >
        <View className="min-h-[38px] flex-row items-center justify-between gap-2.5">
          <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
            {sidebarToggle ? (
              <Pressable
                testID="space-split-sidebar-toggle"
                accessibilityRole="button"
                accessibilityLabel={sidebarToggle.accessibilityLabel}
                onPress={sidebarToggle.onPress}
                className="size-9 items-center justify-center rounded-lg active:opacity-65"
              >
                <SymbolView
                  name={sidebarToggle.icon}
                  size={18}
                  tintColorClassName="accent-foreground-muted"
                  type="monochrome"
                />
              </Pressable>
            ) : null}

            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                backgroundColor: palette.wash,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <SpaceCreationIcon kind={headerItem.creationKind} size={15} color={palette.ink} />
            </View>

            <View className="min-w-0 flex-1 gap-0.5">
              <AppText numberOfLines={1} className="text-[15px] font-t3-semibold text-foreground">
                {isBaseOverview ? gt`Base` : headerItem.title}
              </AppText>
              <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                {projectLabel} · {typeText}
              </AppText>
            </View>
          </View>

          <View className="flex-row items-center gap-2">
            {!isBaseOverview && canOperateSpace && !writeLockedByMove ? (
              <Pressable
                testID="space-split-move-to-folder"
                accessibilityRole="button"
                accessibilityLabel={gt`Move to folder…`}
                onPress={() => setMoveTarget(moveTargetFromSpaceItem(headerItem))}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: colors["--color-border"],
                  backgroundColor: colors["--color-screen"],
                  alignItems: "center",
                  justifyContent: "center",
                }}
                className="active:opacity-70"
              >
                <SymbolView
                  name="folder"
                  size={15}
                  tintColor={colors["--color-foreground-muted"]}
                  type="monochrome"
                />
              </Pressable>
            ) : null}

            {!isBaseOverview && !writeLockedByMove ? (
              <Pressable
                testID="space-split-pin-toggle"
                accessibilityRole="button"
                accessibilityLabel={headerItem.pinned ? gt`Unpin` : gt`Pin`}
                accessibilityState={{ selected: headerItem.pinned }}
                disabled={pinning}
                onPress={() => {
                  void handleTogglePin();
                }}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: headerItem.pinned ? "#345fbc" : colors["--color-border"],
                  backgroundColor: headerItem.pinned
                    ? isDark
                      ? "#1f2e4f"
                      : "#edf3ff"
                    : colors["--color-screen"],
                  alignItems: "center",
                  justifyContent: "center",
                }}
                className="active:opacity-70"
              >
                <SymbolView
                  name="pin"
                  size={15}
                  tintColor={
                    headerItem.pinned
                      ? isDark
                        ? "#a9c7ff"
                        : "#1d4298"
                      : colors["--color-foreground-muted"]
                  }
                  type="monochrome"
                />
              </Pressable>
            ) : null}

            {artifactItem && collaboration.showAskAgent && !writeLockedByMove ? (
              <Pressable
                testID="space-split-ask-agent"
                accessibilityRole="button"
                accessibilityLabel={gt`Ask agent`}
                onPress={collaboration.onAskAgent}
                style={{
                  minHeight: 36,
                  paddingHorizontal: 11,
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: colors["--color-border"],
                  backgroundColor: colors["--color-screen"],
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
                className="active:opacity-70"
              >
                <SymbolView
                  name="bubble.left.and.bubble.right"
                  size={14}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
                <AppText numberOfLines={1} className="text-xs font-t3-medium text-foreground">
                  {gt`Ask agent`}
                </AppText>
              </Pressable>
            ) : null}

            <Pressable
              testID="space-split-fullscreen"
              accessibilityRole="button"
              accessibilityLabel={gt`Full screen`}
              onPress={() => {
                void handleOpenFullScreen();
              }}
              style={{
                minHeight: 36,
                paddingHorizontal: 12,
                borderRadius: 9,
                backgroundColor: isDark ? "#fafafa" : "#171717",
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
              }}
              className="active:opacity-80"
            >
              <AppText
                numberOfLines={1}
                style={{ color: isDark ? "#111113" : "#fafafa" }}
                className="text-xs font-t3-semibold"
              >
                {gt`Full screen`}
              </AppText>
              <SymbolView
                name="arrow.up.left.and.arrow.down.right"
                size={12}
                tintColor={isDark ? "#111113" : "#fafafa"}
                type="monochrome"
              />
            </Pressable>
          </View>
        </View>
      </View>

      {/* Live Preview Stage */}
      <View className="flex-1 bg-screen">
        {item.kind === "base" ? (
          <SpaceSplitBasePreview
            key={item.key}
            item={item}
            route={activeBaseRoute ?? baseTableRoute(item.tableName)}
            tableId={effectiveBaseTableId}
            tableName={effectiveBaseTableName}
            selectionRevision={props.selectionRevision}
            live={props.live}
            onRouteChange={handleBaseRouteChange}
            onOpenFullScreen={() => {
              void handleOpenFullScreen();
            }}
          />
        ) : (
          <SpaceSplitArtifactPreview
            key={`${item.key}:${artifactRetryCount}`}
            item={item}
            live={props.live}
            isDark={isDark}
            mutedIconColor={colors["--color-foreground-muted"]}
            openGuard={openGuard}
            onRetry={() => {
              setArtifactRetryCount((count) => count + 1);
            }}
            collaboration={collaboration}
            onBindEvaluator={(evaluate) => {
              evaluateWebViewRef.current = evaluate;
            }}
          />
        )}
      </View>

      {collaboration.overlay}
      <SpaceMoveToFolderSheet
        key={
          moveTarget
            ? moveTarget.kind === "folder"
              ? moveTarget.folder.key
              : moveTarget.itemKey
            : "split-move-closed"
        }
        target={moveTarget && !moveTargetLocked ? moveTarget : null}
        onClose={() => setMoveTarget(null)}
      />
    </View>
  );
}

export function SpaceSplitPreviewPane() {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const { layout } = useAdaptiveWorkspaceLayout();
  const workspace = useWorkspaceTabControls();
  const selectedTab = useWorkspaceTabsSelector((state) => state.selectedTab) ?? "threads";
  const settingsOpen = workspace?.settingsOpen ?? false;
  const sidebarToggle = useSidebarToggle();
  const { colorScheme } = useControlTheme();
  const isDark = colorScheme === "dark";

  const [baseRouteOverride, setBaseRouteOverride] = useState<{
    readonly itemKey: string;
    readonly route: string;
    readonly revision: number;
  } | null>(null);

  const selectedKey = useAtomValue(spaceSplitSelectedKeyAtom);
  const selectionRevision = useAtomValue(spaceSplitSelectionRevisionAtom);
  const publishedVisibleItems = useAtomValue(spaceSplitVisibleItemsAtom);
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const artifactCatalogState = useAtomValue(spaceArtifactsCatalogAtom);
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const trashedKeys = useAtomValue(spaceOptimisticTrashedKeysAtom);

  const allItems = mergeSpaceItems(
    buildBaseSpaceItems(baseCatalogState.catalogs, openedAtByKey),
    artifactCatalogState.items,
    trashedKeys,
  );
  const allItemsByKey = new Map<string, SpaceItem>(allItems.map((entry) => [entry.key, entry]));
  const visibleItems =
    publishedVisibleItems !== null
      ? publishedVisibleItems
      : filterAndSortSpaceItems(allItems, DEFAULT_SPACE_FILTER_STATE);
  const visibleKeys = new Set<string>(visibleItems.map((entry) => entry.key));
  const selectedItem = resolveSelectedSpaceSplitItem(visibleItems, selectedKey);
  const live = isSpaceSplitPreviewLive({
    usesSplitView: layout.usesSplitView,
    selectedTab,
    settingsOpen,
    tabActive,
    screenFocused: focused,
  });

  if (selectedItem) {
    return (
      <SpaceSplitSelectedWorkbench
        key={selectedItem.key}
        item={selectedItem}
        live={live}
        selectionRevision={selectionRevision}
        allItemsByKey={allItemsByKey}
        visibleKeys={visibleKeys}
        baseRouteOverride={baseRouteOverride}
        onBaseRouteOverride={setBaseRouteOverride}
      />
    );
  }

  const loading = baseCatalogState.isPending || artifactCatalogState.isPending;
  const topSafePadding = Platform.OS === "ios" ? Math.max(insets.top, 6) : 0;

  return (
    <View className="flex-1 bg-screen" style={{ paddingTop: topSafePadding }}>
      {sidebarToggle ? (
        <View className="flex-row items-center px-4 pt-2.5">
          <Pressable
            testID="space-split-sidebar-toggle"
            accessibilityRole="button"
            accessibilityLabel={sidebarToggle.accessibilityLabel}
            onPress={sidebarToggle.onPress}
            className="size-9 items-center justify-center rounded-lg active:opacity-65"
          >
            <SymbolView
              name={sidebarToggle.icon}
              size={18}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        </View>
      ) : null}

      <View className="flex-1 items-center justify-center px-10">
        {loading ? (
          <AppActivityIndicator />
        ) : (
          <View className="max-w-[360px] items-center gap-3.5">
            <SpaceBrandIcon size="lg" />
            <AppText className="text-center text-xl font-t3-bold text-foreground">
              {gt`No creations yet`}
            </AppText>
            <AppText className="text-center text-sm text-foreground-muted">
              {gt`Create a Base table or artifact to preview and work on it right here.`}
            </AppText>
            <Pressable
              testID="space-split-empty-create"
              accessibilityRole="button"
              onPress={triggerSpaceCreate}
              style={{
                marginTop: 6,
                minHeight: 40,
                paddingHorizontal: 18,
                borderRadius: 999,
                backgroundColor: isDark ? "#fafafa" : "#171717",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
              className="active:opacity-80"
            >
              <SymbolView
                name="plus"
                size={15}
                tintColor={isDark ? "#111113" : "#fafafa"}
                type="monochrome"
              />
              <AppText
                style={{ color: isDark ? "#111113" : "#fafafa" }}
                className="text-sm font-t3-semibold"
              >
                {gt`Create`}
              </AppText>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}
