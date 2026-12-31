/**
 * [INPUT]: A project App route (with optional durable Base `tableId` and fallback notice), paired host, live project-move state, provider inventory, and App permissions.
 * [OUTPUT]: Full-screen Apps, shortcuts, 3-state offline/moved-out relocation screens, read-only move lock notices, repair and dismissal actions, and per-App AI settings.
 * [POS]: Opens the same App and database for both direct and managed connections, and relocates stale/offline entries safely after project moves.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  StackActions,
  useIsFocused,
  useNavigation,
  type StaticScreenProps,
} from "@react-navigation/native";
import { usePublishedSelections } from "./usePublishedAppAi";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthFilesystemReadScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  AppRef,
  AppRuntimeError,
  BASE_TABLE_LIST_ROUTE,
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  type AppDetail,
  type BaseDock,
  type BaseDockAction,
  type BaseHeader,
  type BaseMenu,
  type BaseMenuAction,
  type BaseSearchCommand,
  type BaseSearchState,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { baseTargetFromRoute } from "@t3tools/contracts/baseRoutes";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import * as Schema from "effect/Schema";
import * as Cause from "effect/Cause";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SelectionRow } from "../../components/ui/SelectionRow";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { environmentCatalog } from "../../connection/catalog";
import { useHardwareBack } from "../../lib/backHandler";
import { uuidv4 } from "../../lib/uuid";
import { useNativeLayoutMetrics } from "../../native/native-layout-metrics";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig, useProject, useThreadShells } from "../../state/entities";
import { fileRoutePathSegments } from "../files/filePath";
import { ENVIRONMENT_REQUEST_INTERRUPTED, useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope, usePreparedConnection } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  resolveActiveBaseTableId,
  resolveAppShortcutPin,
  resolveBaseAppBarState,
  resolveBaseWebViewMountRoute,
  resolveCurrentBaseTableName,
  resolveMobileBaseSideThread,
} from "./AppRouteScreen.logic";
import { AppToolsPane, useAppTools } from "./AppToolsPane";
import { AppWebView } from "./AppWebView";
import { BaseNativeDockHost } from "./BaseNativeDock";
import {
  applyBaseSearchResult,
  BASE_SEARCH_PAGE_SIZE,
  beginBaseSearchLoadMore,
  beginBaseSearchQuery,
  createClosedBaseSearchSession,
  normalizeBaseSearchQuery,
  openBaseSearchSession,
  suspendBaseSearchForRecord,
  syncBaseSearchRecordOverlay,
  type BaseRecordSearchSession,
} from "./baseRecordSearch.logic";
import { BaseRecordSearchSheet } from "./BaseRecordSearchSheet";
import { resolveActiveBaseTableMenu } from "./baseTableMore.logic";
import { BaseTableMoreSheet } from "./BaseTableMoreSheet";
import { mobileApps } from "./mobileApps";
import {
  useIsMobileProjectWriteLockedByMove,
  useMobileProjectMoveStatus,
} from "./projectMove/mobileProjectMoveStore";
import {
  removeRelocatedPersistedPinnedAppEntry,
  upsertPersistedPinnedAppEntry,
} from "./projectMove/persistedPinnedShortcuts";
import { MobileProjectMoveFallbackNotice } from "./projectMove/MobileProjectMoveFallbackNotice";
import { MobileProjectMoveReadOnlyBanner } from "./projectMove/MobileProjectMoveReadOnlyBanner";
import { MobileProjectMoveStatusView } from "./projectMove/MobileProjectMoveStatusView";
import { useMobileMovedTargetResolution } from "./projectMove/useMobileMovedTargetResolution";
import { SettingsAppBar } from "./settings/SettingsAppBar";
import { refreshBaseCatalog } from "./space/spaceAdapter";
import { SpaceMoveToFolderSheet } from "./space/SpaceMoveToFolderSheet";
import { spaceBaseItemKey } from "./space/spaceScreen.logic";
import type { SpaceMoveTarget } from "./space/spaceTypes";

const FallbackNoticeParams = Schema.Struct({
  reason: Schema.Literals([
    "missing_table_id",
    "table_deleted",
    "table_lookup_failed",
    "app_deleted",
  ]),
  targetEnvironmentLabel: Schema.String,
  originalTableName: Schema.optionalKey(Schema.String),
  originalAppName: Schema.optionalKey(Schema.String),
});

const RouteParams = Schema.Struct({
  environmentId: EnvironmentId,
  ...AppRef.fields,
  route: Schema.optionalKey(Schema.String),
  tableId: Schema.optionalKey(Schema.String),
  tableName: Schema.optionalKey(Schema.String),
  projectName: Schema.optionalKey(Schema.String),
  environmentName: Schema.optionalKey(Schema.String),
  appName: Schema.optionalKey(Schema.String),
  relocatedFromMove: Schema.optionalKey(Schema.Boolean),
  fallbackNotice: Schema.optionalKey(FallbackNoticeParams),
});
const isAppRoute = Schema.is(RouteParams);
type Params = typeof RouteParams.Type;

export function AppRouteScreen({ route }: StaticScreenProps<Params>) {
  const gt = useGT();
  const navigation = useNavigation();
  const top = useBarOverlap();
  if (!isAppRoute(route.params)) {
    return (
      <View className="flex-1 bg-screen" style={{ paddingTop: top }}>
        <AppBar
          title={gt`App`}
          onClose={() => navigation.goBack()}
          closeAccessibilityLabel={gt`Back`}
        />
        <AppText className="p-4 text-foreground">{gt`Could not open this App.`}</AppText>
      </View>
    );
  }
  return <AppPage {...route.params} top={top} />;
}

function AppPage({
  environmentId,
  projectId,
  appId,
  route,
  tableId: routeTableId,
  tableName: routeTableName,
  projectName: routeProjectName,
  environmentName: routeEnvironmentName,
  appName: routeAppName,
  relocatedFromMove,
  fallbackNotice,
  top,
}: Params & { top: number }) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const windowMetrics = useNativeLayoutMetrics();
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const connection = usePreparedConnection(environmentId);
  const origin =
    connection._tag === "Some" ? new URL(connection.value.httpBaseUrl).origin : undefined;
  const detail = useEnvironmentQuery(
    origin
      ? mobileApps.appDetail({
          environmentId,
          input: { projectId, appId, embedOrigin: origin },
        })
      : null,
  );
  const isBase = appId === BOTTEGA_BASE_APP_ID;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currentRoute, setCurrentRoute] = useState<string>();
  const [hasChangedTable, setHasChangedTable] = useState(false);
  const [runtimeTableMissing, setRuntimeTableMissing] = useState(false);
  const [fallbackDismissed, setFallbackDismissed] = useState(false);
  const [webViewMountRouteState, setWebViewMountRouteState] = useState<{
    readonly mountKey: string | null;
    readonly route: string | undefined;
  }>({ mountKey: null, route: undefined });
  const [rememberedTable, setRememberedTable] = useState<{
    readonly tableName: string | undefined;
    readonly tableId: string;
  } | null>(() => {
    const trimmedId = routeTableId?.trim();
    if (!trimmedId) return null;
    const initialTable = routeTableName?.trim() || (route ? baseTableFromRoute(route) : undefined);
    return { tableName: initialTable, tableId: trimmedId };
  });
  const [rememberedProjectName, setRememberedProjectName] = useState<string | undefined>(
    () => routeProjectName?.trim() || undefined,
  );
  const [rememberedAppName, setRememberedAppName] = useState<string | undefined>(
    () => routeAppName?.trim() || undefined,
  );
  const [visitedTableList, setVisitedTableList] = useState(() => {
    const initial = baseTargetFromRoute(route ?? "");
    return !initial.table && !initial.view && !initial.record;
  });
  const [baseHeaderState, setBaseHeaderState] = useState<{
    readonly key: string | null;
    readonly value: BaseHeader;
  }>({ key: null, value: {} });
  const [baseDockState, setBaseDockState] = useState<{
    readonly key: string | null;
    readonly value: BaseDock | null;
  }>({ key: null, value: null });
  const [baseMenuState, setBaseMenuState] = useState<{
    readonly key: string | null;
    readonly value: BaseMenu | null;
  }>({ key: null, value: null });
  const [baseMoreOpen, setBaseMoreOpen] = useState(false);
  const [moveBaseTarget, setMoveBaseTarget] = useState<SpaceMoveTarget | null>(null);
  const [openMenuSignal, setOpenMenuSignal] = useState(0);
  const [backSignal, setBackSignal] = useState(0);
  const [dockActionRequest, setDockActionRequest] = useState<{
    readonly seq: number;
    readonly action: BaseDockAction;
  } | null>(null);
  const [menuActionRequest, setMenuActionRequest] = useState<{
    readonly seq: number;
    readonly action: BaseMenuAction;
  } | null>(null);
  const [searchCommandRequest, setSearchCommandRequest] = useState<{
    readonly seq: number;
    readonly command: BaseSearchCommand;
  } | null>(null);
  const [baseSearchState, setBaseSearchState] = useState<{
    readonly key: string | null;
    readonly session: BaseRecordSearchSession;
  }>(() => ({ key: null, session: createClosedBaseSearchSession() }));
  const allowEdit = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const activeMove = useMobileProjectMoveStatus(environmentId, projectId);
  const writeLockedByMove = useIsMobileProjectWriteLockedByMove(environmentId, projectId);
  const app = detail.data;
  const tools = useAppTools(app, environmentId);
  const editable = app && !app.builtIn && allowEdit && !writeLockedByMove;
  const documentKey =
    app && origin
      ? JSON.stringify([environmentId, projectId, appId, app.snapshotId, origin])
      : null;
  const baseHeader =
    documentKey !== null && baseHeaderState.key === documentKey ? baseHeaderState.value : {};
  const baseDock =
    documentKey !== null && baseDockState.key === documentKey ? baseDockState.value : null;
  const baseMenu =
    documentKey !== null && baseMenuState.key === documentKey ? baseMenuState.value : null;
  const effectiveRoute = currentRoute ?? route ?? "";
  const initialBaseTable = isBase
    ? routeTableName?.trim() || (route ? baseTableFromRoute(route) : undefined)
    : undefined;
  const baseTarget = isBase ? baseTargetFromRoute(effectiveRoute) : undefined;
  const activeTable = baseTarget?.table;
  const currentBaseTableName = resolveCurrentBaseTableName({
    isBase,
    activeTable,
    initialTable: initialBaseTable,
    currentRoute,
  });
  const resolvedTableId = resolveActiveBaseTableId({
    isBase,
    activeTable,
    initialTable: initialBaseTable,
    hasNavigatedRoute: hasChangedTable,
    routeTableId,
    rememberedTable,
    baseTables: detail.data?.baseTables,
  });
  const resolvedProjectName =
    project?.title?.trim() ||
    app?.projectName?.trim() ||
    rememberedProjectName ||
    routeProjectName?.trim() ||
    undefined;
  const resolvedAppName =
    app?.name?.trim() || rememberedAppName || routeAppName?.trim() || undefined;

  // Retain the latest online tableId and display labels across renders so resuming after host shutdown can relocate precisely.
  if (
    resolvedTableId &&
    (rememberedTable?.tableId !== resolvedTableId || rememberedTable.tableName !== activeTable)
  ) {
    setRememberedTable({ tableName: activeTable, tableId: resolvedTableId });
  } else if (hasChangedTable && !resolvedTableId && rememberedTable !== null) {
    setRememberedTable(null);
  }
  const liveProjectName = project?.title?.trim() || app?.projectName?.trim();
  if (liveProjectName && liveProjectName !== rememberedProjectName) {
    setRememberedProjectName(liveProjectName);
  }
  const liveAppName = app?.name?.trim();
  if (liveAppName && liveAppName !== rememberedAppName) {
    setRememberedAppName(liveAppName);
  }

  const {
    checking: movedChecking,
    resolution: movedResolution,
    opening: openingTarget,
    recheck: recheckMovedTarget,
    openMatchedTarget,
  } = useMobileMovedTargetResolution({
    environmentId,
    projectId,
    appId,
    route: effectiveRoute || undefined,
    tableId: resolvedTableId,
    tableName: currentBaseTableName,
    projectName: resolvedProjectName,
    appName: resolvedAppName,
    fallbackSourceLabel: routeEnvironmentName,
    hasLoadedApp: Boolean(app && origin),
  });

  const wasBlurredRef = useRef(false);
  const recheckOnFocus = useEffectEvent(() => {
    recheckMovedTarget();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-probes moved target when returning from pushed Connect settings without resetting the recovery screen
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

  const handledFallbackKeyRef = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- replaces a stale Base table route with the target project's live writable TableList plus dismissible fallback notice once focused
  useEffect(() => {
    if (!isFocused || movedResolution?.kind !== "table_fallback") return;
    const key = `${movedResolution.targetEnvironmentId}:${movedResolution.targetProjectId}:${movedResolution.reason}`;
    if (handledFallbackKeyRef.current === key) return;
    handledFallbackKeyRef.current = key;
    removeRelocatedPersistedPinnedAppEntry({
      environmentId,
      projectId,
      appId,
      tableId: resolvedTableId,
      tableName: currentBaseTableName,
      route: effectiveRoute || undefined,
    });
    navigation.dispatch(
      StackActions.replace("BottegaApp", {
        environmentId: movedResolution.targetEnvironmentId,
        projectId: movedResolution.targetProjectId,
        appId: BOTTEGA_BASE_APP_ID,
        route: movedResolution.route,
        projectName: movedResolution.targetProjectTitle,
        environmentName: movedResolution.targetEnvironmentLabel,
        fallbackNotice: {
          reason: movedResolution.reason,
          targetEnvironmentLabel: movedResolution.targetEnvironmentLabel,
          ...(movedResolution.originalTableName
            ? { originalTableName: movedResolution.originalTableName }
            : {}),
          ...(movedResolution.originalAppName
            ? { originalAppName: movedResolution.originalAppName }
            : {}),
        },
      }),
    );
  }, [
    appId,
    currentBaseTableName,
    effectiveRoute,
    environmentId,
    isFocused,
    movedResolution,
    navigation,
    projectId,
    resolvedTableId,
  ]);

  const unresolvedTarget = Boolean(!activeTable && (baseTarget?.view || baseTarget?.record));
  const shortcutState = useAppShortcut({
    app,
    environmentId,
    route: effectiveRoute,
    allowWrite: !writeLockedByMove,
    tableId: resolvedTableId,
    projectName: resolvedProjectName,
    environmentName: routeEnvironmentName,
  });
  const baseBar = resolveBaseAppBarState({
    appName: app?.name,
    fallbackTitle: gt`Base`,
    activeTable,
    unresolvedTarget,
    header: baseHeader,
    visitedTableList,
  });
  const updateBaseHeader = (key: string, header: BaseHeader) => {
    setBaseHeaderState((current) =>
      current.key === key || Object.keys(header).length > 0 ? { key, value: header } : current,
    );
    if (header.hasOverlay !== undefined) {
      setBaseSearchState((current) => {
        if (current.key !== key || current.session.resumeStage === "none") return current;
        const nextSession = syncBaseSearchRecordOverlay(
          current.session,
          header.hasOverlay === true,
        );
        return nextSession === current.session ? current : { key, session: nextSession };
      });
    }
  };
  const updateBaseDock = (key: string, dock: BaseDock | null) =>
    setBaseDockState((current) =>
      current.key === key || dock !== null ? { key, value: dock } : current,
    );
  const updateBaseMenu = (key: string, menu: BaseMenu | null) => {
    setBaseMenuState((current) =>
      current.key === key || menu !== null ? { key, value: menu } : current,
    );
    if (menu === null || menu.mode === "hidden") {
      setBaseMoreOpen(false);
    }
  };
  const triggerBaseBack = () => {
    setBackSignal((count) => count + 1);
  };
  const triggerBaseDockAction = (action: BaseDockAction) => {
    if (writeLockedByMove && (action === "add" || action === "selection-delete")) return;
    setDockActionRequest((current) => ({ seq: (current?.seq ?? 0) + 1, action }));
  };
  const triggerBaseMenuAction = (action: BaseMenuAction) => {
    if (
      writeLockedByMove &&
      (action === "rename-table" || action === "import-csv" || action === "delete-table")
    ) {
      return;
    }
    setMenuActionRequest((current) => ({ seq: (current?.seq ?? 0) + 1, action }));
  };
  const sendBaseSearchCommand = (command: BaseSearchCommand) => {
    setSearchCommandRequest((current) => ({ seq: (current?.seq ?? 0) + 1, command }));
  };

  const baseSearch =
    isBase &&
    !settingsOpen &&
    documentKey !== null &&
    baseSearchState.key === documentKey &&
    baseSearchState.session.open &&
    baseBar.usesNativeSearch &&
    (!activeTable || baseSearchState.session.tableName === activeTable)
      ? baseSearchState.session
      : null;

  const activeSearchQueryId =
    baseSearch && baseSearch.loading && !baseSearch.loadingMore ? baseSearch.activeRequestId : null;
  const activeSearchQueryText = baseSearch ? normalizeBaseSearchQuery(baseSearch.query) : "";
  const activeSearchQueryLimit = baseSearch?.refreshLimit ?? BASE_SEARCH_PAGE_SIZE;
  const isImmediateSearchRefresh = Boolean(
    baseSearch &&
    (activeSearchQueryText.length === 0 ||
      (baseSearch.items.length > 0 && activeSearchQueryText === baseSearch.matchedQuery)),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Debounces native Base record search queries before forwarding them across the WebView bridge.
  useEffect(() => {
    if (activeSearchQueryId === null) return;
    const delayMs = isImmediateSearchRefresh ? 0 : 150;
    const timer = setTimeout(() => {
      setSearchCommandRequest((current) => ({
        seq: (current?.seq ?? 0) + 1,
        command: {
          kind: "query",
          requestId: activeSearchQueryId,
          query: activeSearchQueryText,
          offset: 0,
          limit: activeSearchQueryLimit,
        },
      }));
    }, delayMs);
    return () => clearTimeout(timer);
  }, [
    activeSearchQueryId,
    activeSearchQueryText,
    activeSearchQueryLimit,
    isImmediateSearchRefresh,
  ]);

  const openBaseSearch = () => {
    setBaseMoreOpen(false);
    if (!baseBar.usesNativeSearch || documentKey === null) {
      triggerBaseDockAction("find");
      return;
    }
    const tableName = activeTable ?? baseBar.title;
    setBaseSearchState((current) => ({
      key: documentKey,
      session: openBaseSearchSession(
        current.key === documentKey ? current.session : createClosedBaseSearchSession(),
        tableName,
      ),
    }));
  };

  const openBaseMore = () => {
    if (baseSearch) closeBaseSearch();
    if (baseBar.usesNativeMore && baseMenu?.mode === "table") {
      setBaseMoreOpen(true);
      return;
    }
    if (!baseBar.usesNativeMore) {
      setOpenMenuSignal((count) => count + 1);
    }
  };

  const changeBaseSearchQuery = (nextQuery: string) => {
    if (documentKey === null) return;
    setBaseSearchState((current) =>
      current.key === documentKey
        ? { key: documentKey, session: beginBaseSearchQuery(current.session, nextQuery) }
        : current,
    );
  };

  const loadMoreBaseSearch = () => {
    if (documentKey === null || !baseSearch) return;
    const next = beginBaseSearchLoadMore(baseSearch);
    if (!next) return;
    setBaseSearchState({ key: documentKey, session: next });
    sendBaseSearchCommand({
      kind: "query",
      requestId: next.activeRequestId,
      query: normalizeBaseSearchQuery(baseSearch.query),
      offset: baseSearch.nextOffset,
      limit: BASE_SEARCH_PAGE_SIZE,
    });
  };

  const retryBaseSearch = () => {
    if (documentKey === null || !baseSearch) return;
    setBaseSearchState((current) =>
      current.key === documentKey
        ? {
            key: documentKey,
            session: beginBaseSearchQuery(current.session, current.session.query),
          }
        : current,
    );
  };

  const closeBaseSearch = () => {
    setBaseSearchState({ key: documentKey, session: createClosedBaseSearchSession() });
    sendBaseSearchCommand({ kind: "close" });
  };

  const selectBaseSearchRow = (rowId: string, scrollOffset: number) => {
    setBaseSearchState((current) =>
      current.key === documentKey
        ? { key: documentKey, session: suspendBaseSearchForRecord(current.session, scrollOffset) }
        : current,
    );
    sendBaseSearchCommand({ kind: "select", rowId });
  };

  const addBaseSearchRow = () => {
    if (writeLockedByMove) return;
    setBaseSearchState({ key: documentKey, session: createClosedBaseSearchSession() });
    sendBaseSearchCommand({ kind: "add" });
  };

  const handleBaseSearchResult = (key: string, result: BaseSearchState | null) => {
    if (result === null) {
      setBaseSearchState((current) =>
        current.key === key ? { key, session: createClosedBaseSearchSession() } : current,
      );
      return;
    }
    setBaseSearchState((current) =>
      current.key === key
        ? { key, session: applyBaseSearchResult(current.session, result) }
        : current,
    );
  };

  const showingMovedStatus =
    movedResolution !== null &&
    (movedResolution.kind === "matched" || movedResolution.kind === "unconfirmed");
  const redirectingToFallback = movedResolution?.kind === "table_fallback";
  const useNativeBaseDock =
    isBase &&
    baseBar.useMergedBar &&
    !settingsOpen &&
    !showingMovedStatus &&
    !redirectingToFallback;
  // On iOS, screen-level safe area includes the visible UIToolbar and shifts when it hides.
  const windowBottomInset =
    Platform.OS === "ios" ? (windowMetrics?.safeArea.bottom ?? insets.bottom) : insets.bottom;
  const baseBottomInset = useNativeBaseDock ? Math.max(0, Math.round(windowBottomInset)) : 0;
  useHardwareBack(
    isBase && baseBar.interceptsBack && !showingMovedStatus && !redirectingToFallback,
    () => {
      triggerBaseBack();
      return true;
    },
  );
  const threads = useThreadShells();
  const activeTableEntry =
    isBase && activeTable
      ? detail.data?.baseTables?.find(
          (entry) =>
            entry.name.replace(/[A-Z]/g, (letter) => letter.toLowerCase()) ===
            activeTable.replace(/[A-Z]/g, (letter) => letter.toLowerCase()),
        )
      : undefined;
  const baseSideThread = isBase
    ? resolveMobileBaseSideThread({
        environmentId,
        projectId,
        tableName: activeTable,
        tableId: activeTableEntry?.tableId,
        threads,
      })
    : null;
  const baseChatAction: AppBarAction | null = baseSideThread
    ? {
        icon: "bubble.left",
        accessibilityLabel: gt`Conversation`,
        separateBackground: false,
        onPress: () =>
          navigation.dispatch(
            StackActions.push("Thread", { environmentId, threadId: baseSideThread.id }),
          ),
      }
    : null;
  const baseSearchAction: AppBarAction | null =
    isBase && baseBar.showsSearchButton
      ? {
          icon: "magnifyingglass",
          accessibilityLabel: gt`Find records`,
          separateBackground: false,
          onPress: openBaseSearch,
        }
      : null;
  const activeBaseMenu = resolveActiveBaseTableMenu({
    isBase,
    settingsOpen,
    moreOpen: baseMoreOpen,
    useMergedBar: baseBar.useMergedBar,
    activeTable,
    menu: baseMenu,
  });
  const baseMoreAction: AppBarAction | null =
    isBase && baseBar.showsMoreButton
      ? {
          icon: "ellipsis",
          accessibilityLabel: gt`More actions`,
          separateBackground: false,
          onPress: openBaseMore,
        }
      : null;
  const openMoveActiveBaseTable =
    isBase && activeTable && allowEdit && !writeLockedByMove
      ? (afterSheetDismiss: boolean) => {
          const target: SpaceMoveTarget = {
            kind: "base",
            environmentId,
            projectId,
            projectName: app?.projectName ?? "",
            ...(activeTableEntry?.tableId ? { tableId: activeTableEntry.tableId } : {}),
            tableName: activeTable,
            title: activeTable,
            itemKey: spaceBaseItemKey(environmentId, projectId, activeTable),
          };
          if (afterSheetDismiss) {
            setTimeout(() => setMoveBaseTarget(target), 120);
          } else {
            setMoveBaseTarget(target);
          }
        }
      : null;
  const baseMoveAction: AppBarAction | null =
    openMoveActiveBaseTable && !baseMoreAction
      ? {
          icon: "folder",
          accessibilityLabel: gt`Move to folder…`,
          separateBackground: false,
          onPress: () => openMoveActiveBaseTable(false),
        }
      : null;
  const edit = (repair: boolean) => {
    navigation.dispatch(
      StackActions.push("Thread", {
        draft: {
          requestId: uuidv4(),
          environmentId,
          projectId,
          appEdit: { appId, repair },
        },
      }),
    );
  };

  const confirmedRouteTableId = isBase ? routeTableId?.trim() || undefined : undefined;
  const activeWebViewMountKey =
    !showingMovedStatus && !redirectingToFallback && app && origin && documentKey !== null
      ? documentKey
      : null;
  const nextWebViewMountRoute = resolveBaseWebViewMountRoute({
    isBase,
    initialRoute: route,
    currentRoute,
    activeTableId: resolvedTableId,
    initialRouteTableId: routeTableId,
  });
  const webViewMountRoute =
    activeWebViewMountKey !== null && webViewMountRouteState.mountKey === activeWebViewMountKey
      ? webViewMountRouteState.route
      : nextWebViewMountRoute;
  if (webViewMountRouteState.mountKey !== activeWebViewMountKey) {
    setWebViewMountRouteState({
      mountKey: activeWebViewMountKey,
      route: activeWebViewMountKey !== null ? nextWebViewMountRoute : undefined,
    });
  }

  const appWebView =
    app && origin && documentKey !== null ? (
      <AppWebView
        key={documentKey}
        visibleForAi={isFocused && !settingsOpen && !tools.covered}
        app={app}
        environmentId={environmentId}
        origin={origin}
        route={webViewMountRoute}
        pin={isBase ? shortcutState.pinState : undefined}
        bottomInset={isBase ? baseBottomInset : undefined}
        openMenuSignal={isBase ? openMenuSignal : 0}
        backSignal={isBase ? backSignal : 0}
        dockActionRequest={isBase ? dockActionRequest : null}
        menuActionRequest={isBase ? menuActionRequest : null}
        searchCommandRequest={isBase ? searchCommandRequest : null}
        onHeader={isBase ? (header) => updateBaseHeader(documentKey, header) : undefined}
        onDock={isBase ? (dock) => updateBaseDock(documentKey, dock) : undefined}
        onMenu={isBase ? (menu) => updateBaseMenu(documentKey, menu) : undefined}
        onSearch={isBase ? (state) => handleBaseSearchResult(documentKey, state) : undefined}
        onTogglePin={isBase ? () => shortcutState.toggle?.() : undefined}
        onOpenProjectFile={
          canReadFiles && project?.workspaceRoot
            ? ({ relativePath }) => {
                navigation.dispatch(
                  StackActions.push("NewTaskFile", {
                    environmentId: String(environmentId),
                    cwd: project.workspaceRoot,
                    projectName: project.title,
                    path: fileRoutePathSegments(relativePath),
                  }),
                );
                return "opened" as const;
              }
            : undefined
        }
        onRoute={(nextRoute) => {
          const isInitialBaseRoute = currentRoute === undefined;
          setCurrentRoute(nextRoute);
          const nextTarget = baseTargetFromRoute(nextRoute);
          if (isBase) {
            if (isInitialBaseRoute && confirmedRouteTableId !== undefined) {
              if (nextRoute === BASE_TABLE_LIST_ROUTE) {
                setHasChangedTable(true);
                setRememberedTable(null);
                if (relocatedFromMove) setRuntimeTableMissing(true);
              } else if (nextTarget.table) {
                setRememberedTable({ tableName: nextTarget.table, tableId: confirmedRouteTableId });
                if (
                  initialBaseTable &&
                  nextTarget.table.replace(/[A-Z]/g, (letter) => letter.toLowerCase()) !==
                    initialBaseTable.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
                ) {
                  setHasChangedTable(true);
                }
              }
            } else {
              const changedFromInitial = initialBaseTable
                ? nextTarget.table === undefined ||
                  nextTarget.table.replace(/[A-Z]/g, (letter) => letter.toLowerCase()) !==
                    initialBaseTable.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
                : nextTarget.table !== undefined;
              if (changedFromInitial && !hasChangedTable) {
                setHasChangedTable(true);
              }
            }
          }
          if (isBase && !nextTarget.table && !nextTarget.view && !nextTarget.record) {
            setVisitedTableList(true);
            setBaseMoreOpen(false);
            updateBaseHeader(documentKey, {});
            updateBaseDock(documentKey, null);
            updateBaseMenu(documentKey, null);
            handleBaseSearchResult(documentKey, null);
          } else if (isBase && nextTarget.table && nextTarget.table !== activeTable) {
            setBaseMoreOpen(false);
            handleBaseSearchResult(documentKey, null);
          }
        }}
        onTask={(threadId) =>
          navigation.dispatch(StackActions.push("Thread", { environmentId, threadId }))
        }
      />
    ) : null;

  const effectiveFallbackNotice =
    fallbackNotice ??
    (runtimeTableMissing
      ? {
          reason: "table_deleted" as const,
          targetEnvironmentLabel:
            routeEnvironmentName?.trim() ||
            appAtomRegistry
              .get(environmentCatalog.catalogValueAtom)
              .entries.get(environmentId)
              ?.target.label?.trim() ||
            String(environmentId),
          ...(initialBaseTable ? { originalTableName: initialBaseTable } : {}),
        }
      : undefined);

  const showFallbackNotice = Boolean(
    isBase && effectiveFallbackNotice && !fallbackDismissed && !activeTable && !showingMovedStatus,
  );
  const fallbackSubtitle =
    showFallbackNotice && effectiveFallbackNotice
      ? [resolvedProjectName, effectiveFallbackNotice.targetEnvironmentLabel]
          .filter(Boolean)
          .join(" · ") || undefined
      : undefined;

  const handleOpenMatchedTarget = async () => {
    const confirmed = await openMatchedTarget();
    if (!confirmed) return;

    removeRelocatedPersistedPinnedAppEntry({
      environmentId,
      projectId,
      appId,
      tableId: resolvedTableId,
      tableName: currentBaseTableName,
      route: effectiveRoute || undefined,
    });

    if (confirmed.kind === "table_fallback") {
      navigation.dispatch(
        StackActions.replace("BottegaApp", {
          environmentId: confirmed.targetEnvironmentId,
          projectId: confirmed.targetProjectId,
          appId: BOTTEGA_BASE_APP_ID,
          route: confirmed.route,
          projectName: confirmed.targetProjectTitle,
          environmentName: confirmed.targetEnvironmentLabel,
          fallbackNotice: {
            reason: confirmed.reason,
            targetEnvironmentLabel: confirmed.targetEnvironmentLabel,
            ...(confirmed.originalTableName
              ? { originalTableName: confirmed.originalTableName }
              : {}),
            ...(confirmed.originalAppName ? { originalAppName: confirmed.originalAppName } : {}),
          },
        }),
      );
      return;
    }

    navigation.dispatch(
      StackActions.replace("BottegaApp", {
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
      }),
    );
  };

  const handleChooseAnotherTargetTable = () => {
    if (movedChecking || openingTarget || movedResolution?.kind !== "matched") return;
    removeRelocatedPersistedPinnedAppEntry({
      environmentId,
      projectId,
      appId,
      tableId: resolvedTableId,
      tableName: currentBaseTableName,
      route: effectiveRoute || undefined,
    });
    navigation.dispatch(
      StackActions.replace("BottegaApp", {
        environmentId: movedResolution.targetEnvironmentId,
        projectId: movedResolution.targetProjectId,
        appId: BOTTEGA_BASE_APP_ID,
        route: BASE_TABLE_LIST_ROUTE,
        projectName: movedResolution.targetProjectTitle,
        environmentName: movedResolution.targetEnvironmentLabel,
      }),
    );
  };

  return (
    <View
      className="flex-1 bg-screen"
      style={{
        paddingTop: top,
        paddingBottom: useNativeBaseDock && !showingMovedStatus ? 0 : insets.bottom,
      }}
    >
      {showingMovedStatus || redirectingToFallback ? (
        <SettingsAppBar title="" guardBack onBack={() => navigation.goBack()} />
      ) : isBase ? (
        <SettingsAppBar
          title={baseBar.title}
          subtitle={baseBar.subtitle ?? fallbackSubtitle}
          guardBack
          onBack={() => (baseBar.interceptsBack ? triggerBaseBack() : navigation.goBack())}
          actions={
            baseMoreAction
              ? [
                  ...(baseChatAction ? [baseChatAction] : []),
                  ...(baseSearchAction ? [baseSearchAction] : []),
                  tools.toggle,
                  baseMoreAction,
                ]
              : [
                  ...(baseChatAction ? [baseChatAction] : []),
                  tools.toggle,
                  ...(baseMoveAction ? [baseMoveAction] : []),
                  ...(baseBar.showsPinButton && shortcutState.action ? [shortcutState.action] : []),
                ]
          }
        />
      ) : (
        <AppBar
          title={settingsOpen ? gt`App settings` : (app?.name ?? gt`App`)}
          onClose={() => (settingsOpen ? setSettingsOpen(false) : navigation.goBack())}
          closeAccessibilityLabel={gt`Back`}
          actions={
            app && !settingsOpen
              ? [...(shortcutState.action ? [shortcutState.action] : []), tools.toggle]
              : []
          }
        />
      )}
      {showingMovedStatus && movedResolution ? (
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
      ) : redirectingToFallback ? (
        <View className="flex-1 items-center justify-center">
          <AppActivityIndicator />
        </View>
      ) : (
        <>
          <MobileProjectMoveReadOnlyBanner activeMove={activeMove} />
          {showFallbackNotice && effectiveFallbackNotice ? (
            <MobileProjectMoveFallbackNotice
              info={effectiveFallbackNotice}
              onDismiss={() => setFallbackDismissed(true)}
            />
          ) : null}
          {app && !app.builtIn && !settingsOpen ? (
            <AppActions
              environmentId={environmentId}
              app={app}
              allowWrite={!writeLockedByMove}
              onEdit={editable ? edit : undefined}
              onShowSettings={() => setSettingsOpen(true)}
            />
          ) : null}
          {appWebView ? (
            <View className={settingsOpen ? "hidden" : "flex-1"}>
              <AppToolsPane
                key={tools.key}
                tools={tools}
                frame={{
                  app: appWebView.props.app,
                  origin: appWebView.props.origin,
                  environmentId,
                  visibleForAi: isFocused && !settingsOpen,
                  onTask: appWebView.props.onTask,
                  onOpenProjectFile: appWebView.props.onOpenProjectFile,
                }}
              >
                {isBase ? (
                  <BaseNativeDockHost
                    enabled={useNativeBaseDock && !tools.covered}
                    dock={baseDock}
                    bottomInset={windowBottomInset}
                    onAction={triggerBaseDockAction}
                  >
                    {appWebView}
                  </BaseNativeDockHost>
                ) : (
                  appWebView
                )}
              </AppToolsPane>
            </View>
          ) : movedChecking ? (
            <View className="flex-1 items-center justify-center">
              <AppActivityIndicator />
            </View>
          ) : detail.error || !origin ? (
            <View className="flex-1 items-center justify-center gap-3 px-6">
              <AppText className="text-center text-foreground">
                {detail.error ?? gt`Connect to the App's computer and try again.`}
              </AppText>
              {origin ? <Button label={gt`Try again`} onPress={detail.refresh} /> : null}
            </View>
          ) : (
            <View className="flex-1 items-center justify-center">
              <AppActivityIndicator />
            </View>
          )}
        </>
      )}
      {!showingMovedStatus && !redirectingToFallback && baseSearch ? (
        <BaseRecordSearchSheet
          session={writeLockedByMove ? { ...baseSearch, canAdd: false } : baseSearch}
          onChangeQuery={changeBaseSearchQuery}
          onSelectRow={selectBaseSearchRow}
          onLoadMore={loadMoreBaseSearch}
          onRetry={retryBaseSearch}
          onRetryPage={loadMoreBaseSearch}
          onAddRow={addBaseSearchRow}
          onClose={closeBaseSearch}
        />
      ) : null}
      {!showingMovedStatus && !redirectingToFallback && activeBaseMenu ? (
        <BaseTableMoreSheet
          menu={
            writeLockedByMove
              ? { ...activeBaseMenu, canWrite: false, writable: false }
              : activeBaseMenu
          }
          pin={{
            canShow: shortcutState.canShowPin,
            pinned: shortcutState.pinState.pinned,
            canToggle: shortcutState.pinState.canToggle,
            saving: shortcutState.saving,
          }}
          onTogglePin={
            shortcutState.toggle
              ? () => {
                  void shortcutState.toggle?.();
                }
              : undefined
          }
          onMoveToFolder={openMoveActiveBaseTable ? () => openMoveActiveBaseTable(true) : undefined}
          onAction={triggerBaseMenuAction}
          onClose={() => setBaseMoreOpen(false)}
        />
      ) : null}
      <SpaceMoveToFolderSheet
        key={
          moveBaseTarget
            ? moveBaseTarget.kind === "folder"
              ? moveBaseTarget.folder.key
              : moveBaseTarget.itemKey
            : "base-move-closed"
        }
        target={
          !showingMovedStatus && !redirectingToFallback && !writeLockedByMove
            ? moveBaseTarget
            : null
        }
        onClose={() => setMoveBaseTarget(null)}
      />
      {!showingMovedStatus && !redirectingToFallback && settingsOpen && app ? (
        <AppSettings app={app} environmentId={environmentId} allowWrite={!writeLockedByMove} />
      ) : null}
    </View>
  );
}

function useAppShortcut(options: {
  readonly app: AppDetail | null;
  readonly environmentId: EnvironmentId;
  readonly route?: string;
  readonly allowWrite?: boolean;
  readonly tableId?: string;
  readonly projectName?: string;
  readonly environmentName?: string;
}) {
  const {
    app,
    environmentId,
    route,
    allowWrite = true,
    tableId,
    projectName,
    environmentName,
  } = options;
  const gt = useGT();
  const allowed = useAtomValue(mobileApps.pinApp.permissionAtom(environmentId)) && allowWrite;
  const save = useAtomCommand(mobileApps.pinApp);
  const [saving, setSaving] = useState(false);
  const table = app?.builtIn && route ? baseTableFromRoute(route) : undefined;
  const apps = useEnvironmentQuery(
    app && (table || app.builtIn) ? mobileApps.appList({ environmentId, input: {} }) : null,
  );
  const pin = resolveAppShortcutPin(app, table, allowed, apps.data);
  if (!pin) {
    return {
      action: null,
      pinState: { canToggle: false, pinned: false },
      canShowPin: false,
      saving: false,
      toggle: undefined,
    };
  }
  const { pinned, input } = pin;
  const catalogEntry = apps.data?.find(
    ({ appId, projectId }) => appId === app!.appId && projectId === app!.projectId,
  );
  const effectiveTableId =
    tableId?.trim() ||
    (table ? catalogEntry?.baseTablePinIds?.[table]?.trim() : undefined) ||
    (table ? app?.baseTablePinIds?.[table]?.trim() : undefined) ||
    undefined;
  const toggle = () => {
    setSaving(true);
    return save({ environmentId, input })
      .then((result) => {
        if (result._tag !== "Success" || !app) return;
        const resolvedEnvName =
          appAtomRegistry
            .get(environmentCatalog.catalogValueAtom)
            .entries.get(environmentId)
            ?.target.label?.trim() ||
          environmentName?.trim() ||
          undefined;
        const resolvedProject = projectName?.trim() || app.projectName.trim();
        if (input.pinned) {
          const isBaseApp = app.appId === BOTTEGA_BASE_APP_ID;
          const entryKey = isBaseApp
            ? table
              ? spaceBaseItemKey(environmentId, app.projectId, table)
              : `base-app:${environmentId}:${app.projectId}`
            : `app:${environmentId}:${app.projectId}:${app.appId}`;
          upsertPersistedPinnedAppEntry({
            key: entryKey,
            environmentId,
            projectId: app.projectId,
            appId: app.appId,
            ...(isBaseApp && table ? { route: baseTableRoute(table) } : {}),
            ...(isBaseApp && table && effectiveTableId ? { tableId: effectiveTableId } : {}),
            ...(isBaseApp && table ? { tableName: table } : {}),
            title: isBaseApp && table ? table : app.name,
            projectName: resolvedProject,
            ...(resolvedEnvName ? { environmentName: resolvedEnvName } : {}),
            sortTimestamp: Date.now(),
          });
        } else {
          removeRelocatedPersistedPinnedAppEntry({
            environmentId,
            projectId: app.projectId,
            appId: app.appId,
            ...(table && effectiveTableId ? { tableId: effectiveTableId } : {}),
            ...(table ? { tableName: table, route: baseTableRoute(table) } : {}),
          });
        }
        refreshBaseCatalog(environmentId);
      })
      .finally(() => {
        setSaving(false);
      });
  };
  const action: AppBarAction = {
    icon: pinned ? "pin.slash" : "pin",
    accessibilityLabel: pinned ? gt`Remove from navigation` : gt`Add to navigation`,
    loading: saving,
    onPress: () => {
      void toggle();
    },
  };
  return {
    action,
    pinState: { canToggle: !saving, pinned },
    canShowPin: true,
    saving,
    toggle,
  };
}

function AppActions({
  environmentId,
  app,
  allowWrite = true,
  onEdit,
  onShowSettings,
}: {
  readonly environmentId: EnvironmentId;
  readonly app: AppDetail;
  readonly allowWrite?: boolean;
  readonly onEdit: ((repair: boolean) => void) | undefined;
  readonly onShowSettings: () => void;
}) {
  const gt = useGT();
  const canIgnore =
    useAtomValue(mobileApps.clearAppErrors.permissionAtom(environmentId)) && allowWrite;
  const clearErrors = useAtomCommand(mobileApps.clearAppErrors);
  const [clearing, setClearing] = useState(false);
  const target = { environmentId, input: { projectId: app.projectId, appId: app.appId } };
  const errors = useEnvironmentQuery(onEdit || canIgnore ? mobileApps.appErrors(target) : null);

  function ignore() {
    setClearing(true);
    void clearErrors(target)
      .then((result) => {
        if (result._tag === "Success") errors.refresh();
      })
      .finally(() => setClearing(false));
  }

  return (
    <View className="gap-2 px-4 pb-2">
      <View className="flex-row flex-wrap justify-end gap-2">
        <Button label={gt`App settings`} size="compact" tone="text" onPress={onShowSettings} />
        {onEdit ? <Button label={gt`Edit`} size="compact" onPress={() => onEdit(false)} /> : null}
      </View>
      {errors.data?.errors.length ? (
        <View className="gap-2 rounded-xl bg-subtle p-2">
          <AppText className="text-foreground">{gt`This App reported an error.`}</AppText>
          <View className="flex-row flex-wrap justify-end gap-2">
            {canIgnore ? (
              <Button
                label={gt`Ignore`}
                size="compact"
                tone="text"
                loading={clearing}
                onPress={ignore}
              />
            ) : null}
            {onEdit ? (
              <Button label={gt`Fix with AI`} size="compact" onPress={() => onEdit(true)} />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const isAppRuntimeError = Schema.is(AppRuntimeError);

function AppSettings({
  environmentId,
  app,
  allowWrite = true,
}: {
  environmentId: EnvironmentId;
  app: AppDetail;
  allowWrite?: boolean;
}) {
  const gt = useGT();
  const target = { environmentId, input: { projectId: app.projectId, appId: app.appId } };
  const messages = useMessages();
  const settings = usePublishedSelections(environmentId, app, true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const canSave =
    useAtomValue(mobileApps.saveAppAiSettings.permissionAtom(environmentId)) && allowWrite;
  const save = useAtomCommand(mobileApps.saveAppAiSettings);
  const [choosing, setChoosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const result = settings.resolved?.result;
  const options = (result?.choices ?? []).map(({ instanceId, model }) => {
    const provider = settings.providers.find((p) => p.instanceId === instanceId);
    return {
      selection: { instanceId, model },
      label: provider?.models.find((m) => m.slug === model)?.name ?? model,
      group: provider?.displayName ?? provider?.driver ?? instanceId,
    };
  });
  const functions = app.manifest.ai?.functions ?? [];
  const selection = result?.aiModelSelection ?? null;
  const selected = options.find(
    (option) =>
      selection !== null &&
      option.selection.instanceId === selection.instanceId &&
      option.selection.model === selection.model,
  );
  const inherit = gt`Use global setting`;
  const modelLabel = selection
    ? selected
      ? `${selected.group} · ${selected.label}`
      : gt`Unavailable model`
    : inherit;

  function update(aiModelSelection: ModelSelection | null) {
    setSaving(true);
    setSaveError(null);
    void save({ environmentId, input: { ...target.input, settings: { aiModelSelection } } })
      .then((result) => {
        if (result._tag === "Success") {
          settings.refresh();
          setChoosing(false);
        } else {
          const error = Cause.squash(result.cause);
          setSaveError(
            Cause.hasInterruptsOnly(result.cause)
              ? messages(ENVIRONMENT_REQUEST_INTERRUPTED)
              : isAppRuntimeError(error) && error.code === "agent_unavailable"
                ? gt`Unavailable model`
                : gt`Could not save changes`,
          );
        }
      })
      .finally(() => setSaving(false));
  }

  return (
    <ScreenScrollView contentInsetAdjustmentBehavior="never" contentContainerClassName="gap-5 p-4">
      <View className="gap-2">
        <AppText className="font-t3-semibold text-foreground">{gt`Agent for AI calls`}</AppText>
        {saveError ? <AppText className="text-foreground">{saveError}</AppText> : null}
        {settings.failed ? <Button label={gt`Try again`} onPress={settings.refresh} /> : null}
        <Button
          label={modelLabel}
          loading={settings.isPending || saving}
          disabled={!canSave || !result || (!options.length && !selection)}
          onPress={() => setChoosing(!choosing)}
        />
        {result && !options.length ? (
          <AppText className="text-foreground-muted">
            {gt`No available providers support app AI calls.`}
          </AppText>
        ) : null}
        {choosing ? (
          <View>
            <SelectionRow
              title={inherit}
              selected={!selection}
              disabled={saving || !canSave}
              isFirst
              isLast={!options.length}
              onPress={() => update(null)}
            />
            {options.map((option, index) => (
              <SelectionRow
                key={JSON.stringify([option.selection.instanceId, option.selection.model])}
                title={option.label}
                subtitle={option.group}
                selected={selected === option}
                disabled={saving || !canSave}
                isLast={index === options.length - 1}
                onPress={() => update(option.selection)}
              />
            ))}
          </View>
        ) : null}
      </View>
      <View className="gap-2">
        <AppText className="font-t3-semibold text-foreground">{gt`Declared functions`}</AppText>
        {functions.length ? (
          functions.map(({ name, description }) => (
            <View key={name}>
              <AppText className="text-foreground">{name}</AppText>
              <AppText className="text-foreground-muted">{description}</AppText>
            </View>
          ))
        ) : (
          <AppText className="text-foreground-muted">{gt`This app has no AI functions.`}</AppText>
        )}
      </View>
      <AiHistory environmentId={environmentId} projectId={app.projectId} appId={app.appId} />
    </ScreenScrollView>
  );
}

function AiHistory({
  environmentId,
  projectId,
  appId,
}: Pick<Params, "environmentId" | "projectId" | "appId">) {
  const gt = useGT();
  const messages = useMessages();
  const providers = useEnvironmentServerConfig(environmentId)?.providers ?? [];
  const agentNames = new Map(
    providers.map(({ instanceId, displayName }) => [instanceId, displayName]),
  );
  const history = useEnvironmentQuery(
    mobileApps.appAiLog({ environmentId, input: { projectId, appId } }),
  );
  return (
    <View className="gap-3">
      <AppText className="font-t3-semibold text-foreground">{gt`AI history`}</AppText>
      {history.isPending ? <AppActivityIndicator /> : null}
      {history.error ? <AppText className="text-foreground">{history.error}</AppText> : null}
      {history.data?.length === 0 ? (
        <AppText className="text-foreground-muted">{gt`No AI calls yet.`}</AppText>
      ) : null}
      {history.data?.map((entry) => (
        <View key={entry.id} className="gap-1 rounded-xl bg-subtle p-3">
          <AppText className="font-t3-semibold text-foreground">{entry.name}</AppText>
          <AppText className="text-foreground-muted">
            {agentNames.get(entry.instanceId) ?? entry.instanceId} · {entry.model}
          </AppText>
          <AppText className="text-foreground-muted">
            {entry.status === "completed"
              ? gt({ context: "agent status" })`Completed`
              : entry.status === "agent_timeout"
                ? gt`Timed out`
                : gt({ context: "agent status" })`Failed`}
            {" · "}
            {formatDuration(entry.durationMs, messages)} · {new Date(entry.at).toLocaleString()}
          </AppText>
        </View>
      ))}
    </View>
  );
}
