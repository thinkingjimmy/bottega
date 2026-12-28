/**
 * [INPUT]: Root routes, iOS workspace metrics, selections, and detail panel geometry.
 * [OUTPUT]: The stack navigator for the iOS workspace and its presented routes.
 * [POS]: Connects React Navigation to the native iOS columns and tabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import {
  createNavigatorFactory,
  NavigationContext,
  NavigationRouteContext,
  StackRouter,
  useNavigationBuilder,
  type NavigatorTypeBagBase,
  type ParamListBase,
  type StackActionHelpers,
  type StackNavigationState,
  type StackRouterOptions,
  type StaticConfig,
  type TypedNavigator,
} from "@react-navigation/native";
import {
  NativeStackView,
  type NativeStackNavigationEventMap,
  type NativeStackNavigationOptions,
  type NativeStackNavigatorProps,
  type NativeStackTypeBag,
} from "@react-navigation/native-stack";
import { Fragment, use, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { withKnownPullRequestSummary } from "../../state/use-thread-pr";
import {
  currentWorkspaceSelections,
  workspaceSelectionCheck,
} from "./workspace/workspace-selection-store";
import { workspaceTabPage } from "./workspace/workspace-tab-navigation";
import { StyleSheet, View } from "react-native";
import { Split, Stack, type SplitHostCommands } from "react-native-screens";
import { SafeAreaView } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { INSPECTOR_MIN_MAIN_WIDTH, nativeSidebarColumnWidth } from "../../lib/layout";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { WorkspaceTabsProvider, useWorkspaceTabs } from "./workspace/WorkspaceTabsContext";
import { WorkspaceNativeTabs } from "./workspace/WorkspaceNativeTabs.ios";
import { WorkspaceTabDock } from "./workspace/WorkspaceTabDock";
// bottega: The compact home dock follows the active native card and full-screen modals.
import {
  iosWorkspaceDockCoverKey,
  useIosWorkspaceDockVisibility,
} from "../apps/workspace/useIosWorkspaceDockVisibility";
// bottega: Share iOS workspace compose ownership between the dock and native columns.
import { useIosColumnDetailCompose } from "../apps/workspace/useIosWorkspaceTabBar";
import { workspaceUsesColumns } from "./workspace/workspace-tabs-state";
import { useWorkspaceCompose } from "./workspace/useWorkspaceCompose";
import { useCompactWorkspaceTabs } from "./workspace/useSystemWorkspaceTabBar";
import { NAVIGATION_TAB_ORDER } from "./workspace/navigation-tab-order";
import { selectedIssueKeyOf } from "../issues/issueParams";
import { isSettingsRoute, settingsOpenIn } from "../settings/settings-navigation";
// bottega: Keep iOS split Settings detail panel corners concentric with 20px Settings cards.
import { SETTINGS_DETAIL_PANEL_RADIUS } from "../apps/settings/iosSettingsStyle";
// bottega: Keep the native inspector screens and joined workspace panels in sync.
import {
  iosInspectorContent,
  resolveIosWorkspacePanelJoinedEdge,
} from "../apps/workspace/inspectorChrome.logic";
// bottega: Render the live Option-C Space preview workbench and manage split Space dock placement on iOS.
import { SpaceSplitPreviewPane } from "../apps/space/SpaceSplitPreviewPane";
import { isIosSplitSpaceSidebarDock } from "../apps/space/spaceSplitLayout";
import { WORKSPACE_PANEL_GUTTER } from "../../lib/designTokens";
import { workspaceRoutesOf } from "./workspace-overlay-routes";
import { setNativelyPoppingWorkspaceRoute } from "./workspace/workspace-detail-selection";
import { threadSelectionDeferral } from "./deferred-navigation";
import { useCollapsedSplitColumn } from "./useCollapsedSplitColumn";
import { useDeviceType, useNativeLayoutMetrics } from "../../native/native-layout-metrics";

import { useAdaptiveWorkspaceLayout, useWorkspacePaneState } from "./AdaptiveWorkspaceLayout";
import { WorkspacePaneDivider } from "./workspace-pane-divider";
import { WorkspaceEmptyDetail } from "./WorkspaceEmptyDetail";
import { NativeColumnContent as ColumnContent } from "../../native/NativeColumnContent.ios";
import {
  modalEnvelopeOptions,
  V5CardStackView,
  V5StackView,
} from "../../native/createV5StackNavigator.ios";
import {
  useNativeWorkspaceColumnsReady,
  useNativeWorkspaceColumnsSupported,
} from "../../native/NativeWorkspaceColumns";
import { V5StackHeader } from "../../native/V5StackHeader.ios";
import { InspectorColumnScreens } from "./inspector-host";
import { PaneContext } from "../../components/ui/Pane";
import { useWorkspaceSidebarHeaderItem } from "./useWorkspaceSidebarHeaderItem";
import type { AppNativeStackNavigationOptions } from "../../native/StackHeader";
import {
  detailScreenKey,
  nativeWorkspacePopAction,
  nextDetailScreenKeys,
  projectWorkspaceStack,
  partitionStackPresentations,
  reconcileStackScreens,
  isPresentedRoute,
} from "../../native/workspace-stack-projection";
import {
  NativePrimaryColumnContext,
  NativeWorkspaceInspectorContext,
  NativeWorkspaceModeContext,
  NativeWorkspaceTabActivityContext,
  WorkspaceSlotOptionsContext,
  slotScreenOptions,
} from "../../native/v5-workspace-context";

type ViewProps = ComponentProps<typeof NativeStackView>;
type Descriptor = ViewProps["descriptors"][string];
type Route = ViewProps["state"]["routes"][number];

const isPullRequestRoute = (route: Route) =>
  route.name === "PullRequest" ||
  route.name === "PullRequestFile" ||
  route.name === "PullRequestFiles";

const isIssueRoute = (route: Route) => route.name.startsWith("Issue");

// Every step of starting a task, from the project picker to the draft thread itself.
const isNewTaskRoute = (route: Route) =>
  route.name.startsWith("NewTask") ||
  route.name.startsWith("AddProject") ||
  (route.params !== undefined && "draft" in route.params && Boolean(route.params.draft));
function ColumnScreen(props: {
  readonly descriptor: Descriptor;
  readonly screenKey?: string;
  readonly primary?: boolean;
  readonly attached?: boolean;
  // bottega: Only the top visible detail route publishes to the shared framed detail metric.
  readonly isTopDetail?: boolean;
  readonly animatesPush?: boolean;
  // bottega: Join the middle detail surface flush when an inspector workspace panel sits beside it.
  readonly inspectorJoined?: boolean;
  readonly selectedThreadKey?: string | null;
  readonly selectedPullRequestKey?: string | null;
  readonly selectedIssueKey?: string | null;
  readonly onDismiss: (routeKey: string, native: boolean) => void;
  readonly onAppearance: (
    type: "willAppear" | "didAppear" | "willDisappear" | "didDisappear",
    key: string,
  ) => void;
  readonly onCompose?: () => void;
  readonly navigation: ViewProps["navigation"];
  readonly footer?: ReactNode;
}) {
  const { descriptor } = props;
  const { layout } = useAdaptiveWorkspaceLayout();
  // A collapsed split shows the primary column as the page itself, not as a sidebar.
  const sidebar = props.primary === true && layout.usesSplitView;
  const isSettings = isSettingsRoute(descriptor.route.name);
  // bottega: Start the same detail surface at the edge of the iOS column.
  const workspacePanel =
    !props.primary &&
    layout.usesSplitView &&
    (descriptor.route.name.startsWith("Thread") || isNewTaskRoute(descriptor.route) || isSettings);
  // Options a screen set inside this workspace tab slot, over its route's.
  const options = slotScreenOptions(
    use(WorkspaceSlotOptionsContext),
    descriptor.route.key,
    descriptor.options,
  );
  const [presented, setPresented] = useState(false);
  const primaryColumn = props.primary
    ? {
        presented,
        selectedThreadKey: props.selectedThreadKey ?? null,
        selectedPullRequestKey: props.selectedPullRequestKey ?? null,
        selectedIssueKey: props.selectedIssueKey ?? null,
      }
    : null;
  const key = descriptor.route.key;
  return (
    <Stack.Screen
      screenKey={props.screenKey ?? key}
      activityMode={props.attached === false ? "detached" : "attached"}
      animatesPush={props.animatesPush}
      onDismiss={() => props.onDismiss(key, false)}
      onNativeDismiss={() => props.onDismiss(key, true)}
      onWillAppear={() => {
        props.onAppearance("willAppear", key);
        props.navigation.emit({ type: "transitionStart", target: key, data: { closing: false } });
      }}
      onDidAppear={() => {
        setPresented(true);
        props.onAppearance("didAppear", key);
        props.navigation.emit({ type: "transitionEnd", target: key, data: { closing: false } });
      }}
      onWillDisappear={() => {
        setPresented(false);
        props.onAppearance("willDisappear", key);
        props.navigation.emit({ type: "transitionStart", target: key, data: { closing: true } });
      }}
      onDidDisappear={() => {
        props.onAppearance("didDisappear", key);
        props.navigation.emit({ type: "transitionEnd", target: key, data: { closing: true } });
      }}
    >
      <PaneContext value={sidebar ? "sidebar" : "content"}>
        <NavigationContext value={descriptor.navigation}>
          <NavigationRouteContext value={descriptor.route}>
            <V5StackHeader
              options={options}
              canGoBack={!props.primary}
              column={props.primary ? "primary" : "detail"}
              onCompose={isNewTaskRoute(descriptor.route) ? undefined : props.onCompose}
            />
            <ColumnContent
              primary={sidebar}
              workspacePanel={workspacePanel}
              // bottega: Remove the inner radius and gap when the inspector column joins flush.
              workspacePanelJoinedEdge={resolveIosWorkspacePanelJoinedEdge({
                workspacePanel,
                isSettings,
                inspectorJoined: props.inspectorJoined === true,
              })}
              // bottega: Settings detail panels use a 24px frame concentric with 20px cards.
              workspacePanelRadius={
                workspacePanel && isSettings ? SETTINGS_DETAIL_PANEL_RADIUS : undefined
              }
              // bottega: Publish only the top visible framed detail column's header inset so inline inspector bars align directly with it.
              column={
                props.primary
                  ? "primary"
                  : workspacePanel && props.attached !== false && props.isTopDetail === true
                    ? "detail-panel"
                    : undefined
              }
              insetHorizontally={
                (options as AppNativeStackNavigationOptions).nativeContentInsetHorizontally
              }
            >
              <NativePrimaryColumnContext value={primaryColumn}>
                {/* The Settings slot swaps pages here; its column keeps its measured insets. */}
                <Fragment key={key}>{descriptor.render()}</Fragment>
              </NativePrimaryColumnContext>
            </ColumnContent>
            {props.footer}
          </NavigationRouteContext>
        </NavigationContext>
      </PaneContext>
    </Stack.Screen>
  );
}

function EmptyDetailHeader(props: { readonly onCompose: (() => void) | undefined }) {
  const sidebarItem = useWorkspaceSidebarHeaderItem();
  return (
    <V5StackHeader
      options={{
        headerShown: true,
        title: "",
        unstable_headerLeftItems: () => (sidebarItem ? [sidebarItem] : []),
      }}
      canGoBack={false}
      column="detail"
      onCompose={props.onCompose}
    />
  );
}

function WorkspaceColumns(
  props: ViewProps & { readonly primary: Route; readonly detail: Route[] },
) {
  const gt = useGT();
  const {
    layout,
    setPrimarySidebarVisible,
    toggleAuxiliaryPane,
    startNewTask,
    openWorkspaceTab,
    nativeInspectorWidth,
    setNativeInspectorWidth,
  } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const deviceType = useDeviceType();
  // UIKit can reserve a blank column if a rotation hides the inspector but still gives it a width.
  const inspectorWidth = panes.supportsAuxiliaryPane ? nativeInspectorWidth : 0;
  const resizeStartWidth = useRef(inspectorWidth);
  const settingsDetailIn = (detail: readonly Route[]) =>
    layout.usesSplitView && detail[0] && isSettingsRoute(detail[0].name) ? detail[0] : undefined;
  // Split screens must remain mounted while UIKit animates a detached route away.
  const [screens, setScreens] = useState({
    routes: props.detail,
    descriptors: props.descriptors,
    observedRoutes: props.detail,
    observedDescriptors: props.descriptors,
    completed: new Set<string>(),
    screenKeys: nextDetailScreenKeys(
      { slot: undefined, byRoute: {} },
      new Set(),
      props.detail,
      settingsDetailIn(props.detail)?.key,
    ),
  });
  const settingsSlot = settingsDetailIn(props.detail);
  if (
    screens.observedRoutes !== props.detail ||
    screens.observedDescriptors !== props.descriptors ||
    screens.screenKeys.slot !== settingsSlot?.key
  ) {
    const active = new Set(props.detail.map((route) => route.key));
    const routes = reconcileStackScreens(screens.routes, props.detail, screens.completed).filter(
      // The slot's native screen stays; the pages it showed, and any above them, just go.
      (route) => !settingsSlot || active.has(route.key) || !isSettingsRoute(route.name),
    );
    const retained = new Set(routes.map((route) => route.key));
    setScreens({
      routes,
      descriptors: Object.fromEntries(
        Object.entries({ ...screens.descriptors, ...props.descriptors }).filter(([key]) =>
          retained.has(key),
        ),
      ),
      observedRoutes: props.detail,
      observedDescriptors: props.descriptors,
      completed: new Set([...screens.completed].filter((key) => active.has(key))),
      screenKeys: nextDetailScreenKeys(
        screens.screenKeys,
        new Set(screens.routes.map((route) => route.key)),
        routes,
        settingsSlot?.key,
      ),
    });
  }

  const workspaceTabs = useWorkspaceTabs();
  const selectedTab = workspaceTabs?.state.selectedTab;
  const settingsOpen = workspaceTabs?.settingsOpen ?? false;
  const openNewTask = startNewTask;
  const compose = useWorkspaceCompose();
  // bottega: iPad and portrait Duo place New chat in the workspace dock instead of the detail bar.
  const detailCompose = useIosColumnDetailCompose(compose);
  // bottega: Keep shared inspector content mounted only in the active tab so hidden tabs do not steal pooled WebViews.
  const tabActivity = use(NativeWorkspaceTabActivityContext);
  const tabActive = tabActivity?.active ?? true;
  // Animating a detail change during prewarm can leave the columns at their pre-rotation size.
  const headerOnly = tabActivity?.headerOnly === true;
  // bottega: Mounting on first selection should show the tab's remembered pages in place.
  const [initialDetailKeys] = useState(() => new Set(props.detail.map((route) => route.key)));
  const inspector = use(NativeWorkspaceInspectorContext);
  const activeDetailKey = props.detail.at(-1)?.key;
  // Every retained tab has its own split, and a column opened in a hidden one can stay open. The
  // page that registers an inspector is on top, and its tab keeps it until another page registers:
  // that happens after a push or pop commits, and letting go in between would close the column.
  const [owned, setOwned] = useState<{ tabActive: boolean; routeKey: string | undefined }>({
    tabActive,
    routeKey: undefined,
  });
  let ownedRouteKey = owned.routeKey;
  if (activeDetailKey !== undefined && activeDetailKey === inspector.routeKey)
    ownedRouteKey = activeDetailKey;
  // A tab reopens on its own page, which may not be the one it owned.
  else if (tabActive && !owned.tabActive) ownedRouteKey = undefined;
  if (owned.tabActive !== tabActive || owned.routeKey !== ownedRouteKey)
    setOwned({ tabActive, routeKey: ownedRouteKey });
  // bottega: Scope shared inspector state to the active tab and owning route so hidden tabs cannot claim pooled WebViews or hide the inspector.
  const showInspector =
    tabActive &&
    inspector.visible &&
    ownedRouteKey !== undefined &&
    ownedRouteKey === inspector.routeKey;
  // bottega: Release only transient screens so Files and Git keep their local state.
  const inspectorContent = tabActive
    ? iosInspectorContent(inspector.content, showInspector)
    : undefined;
  const hideInspector = () => {
    if (showInspector) toggleAuxiliaryPane();
  };
  const compactColumn = activeDetailKey ? "secondary" : "primary";
  const hostRef = useRef<SplitHostCommands>(null);
  const { followAppearance, onCollapse, onExpand } = useCollapsedSplitColumn({
    hostRef,
    usesSplitView: layout.usesSplitView,
    compactColumn,
    primaryKey: props.primary.key,
    navigation: props.navigation,
  });
  const threadParams = props.detail.findLast((route) => route.name === "Thread")?.params;
  const pullRequestParams = props.detail.findLast(isPullRequestRoute)?.params;
  const selectedPullRequestKey =
    pullRequestParams &&
    "environmentId" in pullRequestParams &&
    "host" in pullRequestParams &&
    "repository" in pullRequestParams &&
    "number" in pullRequestParams &&
    typeof pullRequestParams.environmentId === "string" &&
    typeof pullRequestParams.host === "string" &&
    typeof pullRequestParams.repository === "string" &&
    typeof pullRequestParams.number === "number"
      ? `${pullRequestParams.environmentId}:${pullRequestParams.host}:${pullRequestParams.repository}:${pullRequestParams.number}`
      : null;
  const selectedIssueKey = selectedIssueKeyOf(props.detail.findLast(isIssueRoute)?.params);
  const selectedThreadKey =
    threadParams &&
    "environmentId" in threadParams &&
    "threadId" in threadParams &&
    typeof threadParams.environmentId === "string" &&
    typeof threadParams.threadId === "string"
      ? scopedThreadKey(
          EnvironmentId.make(threadParams.environmentId),
          ThreadId.make(threadParams.threadId),
        )
      : null;
  const handleNativeDismiss = (key: string, native: boolean) => {
    setScreens((current) => ({
      ...current,
      routes: current.routes.filter((route) => route.key !== key),
      completed: new Set([...current.completed, key]),
    }));
    if (native) {
      const state = props.navigation.getState();
      const action = nativeWorkspacePopAction(state, key);
      if (action) props.navigation.dispatch(action);
    }
  };

  const primary = props.descriptors[props.primary.key];
  if (!primary) return null;
  // bottega: Treat the Threads inspector column as a flush workspace panel joined to the middle column.
  const inspectorWorkspacePanel = !settingsOpen && selectedTab === "threads";
  const inspectorJoined = inspectorWorkspacePanel && showInspector;
  const primaryColumnWidth = nativeSidebarColumnWidth(layout);
  return (
    <Split.Host
      ref={hostRef}
      testID="adaptive-workspace-layout"
      preferredSplitBehavior={layout.variant === "medium" ? "overlay" : "tile"}
      primaryBackgroundStyle={deviceType === "pad" ? "none" : "default"}
      topColumnForCollapsing={compactColumn}
      onCollapse={onCollapse}
      onExpand={() => {
        onExpand();
        // Native callbacks can outlive the render that created them, so decide from the live
        // router state. An expanded split has columns, so its tab gets a page beside the list.
        const live = props.navigation.getState();
        const { workspace } = workspaceRoutesOf(live.routes.slice(0, live.index + 1));
        if (workspace.some((route) => route.name !== "Home" && route.name !== "Settings")) return;
        const tab = workspace.some((route) => route.name === "Settings")
          ? "settings"
          : // bottega: Keep Space active when expanding from compact to split view.
            ([...NAVIGATION_TAB_ORDER, "space"] as const).find((candidate) =>
              workspaceTabs?.isTabActive(candidate),
            );
        openWorkspaceTab(tab ?? "threads", { columns: true, keepPages: true });
      }}
      preferredDisplayMode={sidebarDisplayMode(
        // UIKit expands before JS receives the new width, so keep the expanded preference ready.
        (layout.usesSplitView ? panes.primarySidebarVisible : panes.primarySidebarWhenExpanded) ||
          (!layout.usesSplitView && !activeDetailKey),
        layout.variant === "medium",
      )}
      onDisplayModeWillChange={({ nativeEvent }) => {
        if (layout.variant !== "medium") return;
        if (nativeEvent.nextDisplayMode === "oneOverSecondary") setPrimarySidebarVisible(true);
        else if (nativeEvent.nextDisplayMode === "secondaryOnly") setPrimarySidebarVisible(false);
      }}
      displayModeButtonVisibility="never"
      presentsWithGesture
      // bottega: Only show the shared inspector column on the active workspace tab.
      showInspector={showInspector}
      onInspectorHide={hideInspector}
      columnMetrics={{
        minimumPrimaryColumnWidth: layout.variant === "medium" ? primaryColumnWidth : 280,
        maximumPrimaryColumnWidth:
          layout.variant === "medium" ? primaryColumnWidth : Math.max(380, primaryColumnWidth),
        preferredPrimaryColumnWidthOrFraction: primaryColumnWidth,
        minimumSecondaryColumnWidth: INSPECTOR_MIN_MAIN_WIDTH,
        // UIKit can retain its automatic width despite a new preference; constrain both edges.
        minimumInspectorColumnWidth: inspectorWidth,
        maximumInspectorColumnWidth: inspectorWidth,
        preferredInspectorColumnWidthOrFraction: inspectorWidth,
      }}
    >
      <Split.Column>
        <Stack.Host>
          <ColumnScreen
            descriptor={primary}
            primary
            footer={deviceType === "pad" ? <WorkspaceTabDock placement="column" /> : undefined}
            selectedThreadKey={selectedThreadKey}
            selectedPullRequestKey={selectedPullRequestKey}
            selectedIssueKey={selectedIssueKey}
            onDismiss={handleNativeDismiss}
            onAppearance={followAppearance}
            navigation={props.navigation}
          />
        </Stack.Host>
      </Split.Column>
      <Split.Column>
        <Stack.Host>
          <Stack.Screen
            screenKey="workspace-empty"
            activityMode={layout.usesSplitView && !activeDetailKey ? "attached" : "detached"}
          >
            {/* bottega: Bind workspace-empty (including SpaceSplitPreviewPane) to Home's navigation and content contexts for focus and sidebar toggle parity. */}
            <PaneContext value="content">
              <NavigationContext value={primary.navigation}>
                <NavigationRouteContext value={primary.route}>
                  {!settingsOpen && selectedTab === "space" ? (
                    // bottega: SpaceSplitPreviewPane owns its integrated workbench header inside the framed detail panel.
                    <V5StackHeader
                      options={{ headerShown: false, title: "" }}
                      canGoBack={false}
                      column="detail"
                    />
                  ) : (
                    <EmptyDetailHeader onCompose={detailCompose} />
                  )}
                  <ColumnContent
                    column="empty-detail"
                    // bottega: Frame split Space in the same inset workspace panel as Threads and Settings.
                    workspacePanel={
                      settingsOpen || selectedTab === "threads" || selectedTab === "space"
                    }
                    // bottega: Keep the empty Settings detail frame concentric with 20px Settings cards.
                    workspacePanelRadius={settingsOpen ? SETTINGS_DETAIL_PANEL_RADIUS : undefined}
                  >
                    {!settingsOpen && selectedTab === "space" ? (
                      // bottega: Pair the split Space sidebar with a live Base/Artifact preview stage.
                      <SpaceSplitPreviewPane />
                    ) : (
                      <WorkspaceEmptyDetail
                        tab={settingsOpen ? "settings" : selectedTab}
                        onStartNewTask={detailCompose ? undefined : openNewTask}
                      />
                    )}
                  </ColumnContent>
                </NavigationRouteContext>
              </NavigationContext>
            </PaneContext>
          </Stack.Screen>
          {screens.routes.map((route) => {
            const descriptor = props.descriptors[route.key] ?? screens.descriptors[route.key];
            const screenKey = detailScreenKey(screens.screenKeys, route.key);
            return descriptor ? (
              <ColumnScreen
                key={screenKey}
                screenKey={screenKey}
                descriptor={descriptor}
                attached={props.detail.some((current) => current.key === route.key)}
                isTopDetail={route.key === activeDetailKey}
                // bottega: Only pages pushed after the tab opens animate.
                animatesPush={!headerOnly && !initialDetailKeys.has(route.key)}
                inspectorJoined={inspectorJoined}
                onDismiss={handleNativeDismiss}
                onAppearance={followAppearance}
                onCompose={isPullRequestRoute(route) ? undefined : detailCompose}
                navigation={props.navigation}
              />
            ) : null;
          })}
        </Stack.Host>
      </Split.Column>
      <InspectorColumnScreens
        // bottega: Mount inspector content only in the active tab so hidden tabs cannot claim pooled native WebViews.
        content={inspectorContent}
        workspacePanel={inspectorWorkspacePanel}
        onClose={hideInspector}
        overlay={
          showInspector ? (
            <GestureHandlerRootView
              style={[StyleSheet.absoluteFill, { zIndex: 100 }]}
              pointerEvents="box-none"
              collapsable={false}
            >
              <SafeAreaView style={{ flex: 1 }} edges={["left", "right"]} pointerEvents="box-none">
                <View className="flex-1" pointerEvents="box-none">
                  {/* bottega: Match the vertical gutter of flush-joined workspace panels on iOS. */}
                  <View
                    className="absolute left-0 w-[22px] flex-row"
                    style={{
                      top: inspectorWorkspacePanel ? WORKSPACE_PANEL_GUTTER : 0,
                      bottom: inspectorWorkspacePanel ? WORKSPACE_PANEL_GUTTER : 0,
                    }}
                    pointerEvents="box-none"
                  >
                    <WorkspacePaneDivider
                      accessibilityLabel={gt`Resize inspector`}
                      currentWidth={inspectorWidth}
                      resizeDirection={-1}
                      onResizeStart={() => {
                        resizeStartWidth.current = inspectorWidth;
                      }}
                      onResizeBy={(delta) =>
                        setNativeInspectorWidth(resizeStartWidth.current + delta)
                      }
                    />
                  </View>
                </View>
              </SafeAreaView>
            </GestureHandlerRootView>
          ) : null
        }
      />
    </Split.Host>
  );
}

/**
 * Native Back takes a card off UIKit's stack when the pop starts. A selection that mounts before
 * the pop ends makes react-native-screens drop Home in that card's place, leaving the selection
 * with no Back, so opening a thread or a Settings page waits until UIKit finishes or cancels the
 * pop.
 */
function followNativeCardPop(key: string | null) {
  setNativelyPoppingWorkspaceRoute(key);
  threadSelectionDeferral.hold(key !== null);
}

function WorkspaceStackView(props: ViewProps & { readonly nativeColumns: boolean }) {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  const workspace = useWorkspaceTabs()!;
  const compactTabs = useCompactWorkspaceTabs();
  const metrics = useNativeLayoutMetrics();
  const projection = projectWorkspaceStack(props.state, (route) => {
    return isPresentedRoute(props.descriptors[route.key]?.options);
  });
  // bottega: Hide and unmount the compact dock while a detail page or full-screen modal covers Home.
  const dock = useIosWorkspaceDockVisibility(
    iosWorkspaceDockCoverKey(projection.detail, projection.overlays, props.descriptors),
    compactTabs,
  );
  // Detail-only histories must stay single-stack: placeholder descriptors cannot own sidebar actions or setOptions.
  const primaryRoute = projection.primary;
  if (!primaryRoute) return <V5StackView {...props} />;
  const primaryDescriptor = props.descriptors[primaryRoute.key]!;
  const descriptors = props.descriptors;
  const baseRoute = { key: `${props.state.key}:workspace`, name: "Workspace" };
  const visibleRoute = projection.detail.at(-1) ?? primaryRoute;
  const workspacePage = !workspaceUsesColumns(workspace.state.selectedTab, workspace.settingsOpen);
  const baseDescriptor: Descriptor = {
    ...primaryDescriptor,
    navigation: props.descriptors[visibleRoute.key]!.navigation,
    // Identify the real visible route under the stable envelope key, or useIsFocused closes media viewers.
    route: visibleRoute,
    // iOS takes the status bar style from this envelope screen, not from the screens inside the tabs.
    options: { headerShown: false, statusBarStyle: primaryDescriptor.options.statusBarStyle },
    render: () => (
      <WorkspaceNativeTabs
        // bottega: Keep the iPad Space dock inside the sidebar column on both native (iPadOS 26+) and JS (iPadOS 18-25) splits.
        tabsInSidebarColumn={isIosSplitSpaceSidebarDock({
          usesSplitView: layout.usesSplitView,
          nativeColumns: props.nativeColumns,
          settingsOpen: workspace.settingsOpen,
          selectedTab: workspace.state.selectedTab,
          deviceType,
          workspacePage,
        })}
        hidden={
          // bottega: Hide the window dock when a pushed page covers a single-page tab like Space even in split view.
          dock.hidden &&
          (!layout.usesSplitView || workspacePage) &&
          (metrics?.verticalBarEdge ?? "none") === "none"
        }
      >
        {(slotWorkspace, headerOnly) => {
          // bottega: An offscreen split can be torn down before UIKit creates its controller.
          const nativeColumns =
            props.nativeColumns &&
            workspaceUsesColumns(slotWorkspace.state.selectedTab, slotWorkspace.settingsOpen);
          if (nativeColumns && headerOnly) return null;
          // A tab not shown yet renders the page opening it shows, under the key it opens with,
          // so that page is already on screen in the tab when it's selected.
          const tab = slotWorkspace.settingsOpen ? "settings" : slotWorkspace.state.selectedTab;
          const page = headerOnly
            ? (workspaceTabPage(props.state, tab, currentWorkspaceSelections(), {
                columns: layout.usesSplitView,
                check: workspaceSelectionCheck,
                seedPullRequest: withKnownPullRequestSummary,
              }) as Route | undefined)
            : undefined;
          const detail = headerOnly ? (page ? [page] : []) : projection.detail;
          const slotDescriptors =
            page && !descriptors[page.key]
              ? { ...descriptors, [page.key]: props.describe(page, true) }
              : descriptors;
          // bottega: Use the same decision for cold and retained slots.
          return nativeColumns ? (
            <WorkspaceColumns
              {...props}
              descriptors={slotDescriptors}
              primary={primaryRoute}
              detail={detail}
            />
          ) : (
            <V5CardStackView
              {...props}
              onRootVisibilityChange={dock.onRootVisibilityChange}
              onNativePopChange={followNativeCardPop}
              descriptors={slotDescriptors}
              state={{
                ...props.state,
                routes: [primaryRoute, ...detail],
                index: detail.length,
                preloadedRoutes: [],
              }}
            />
          );
        }}
      </WorkspaceNativeTabs>
    ),
  };
  const overlays = partitionStackPresentations(projection.overlays, (route) => {
    return isPresentedRoute(props.descriptors[route.key]?.options);
  });
  const routes = [baseRoute, ...overlays.map((group) => group[0]!)];
  return (
    <NativeStackView
      presentationEnvelope
      {...props}
      state={{ ...props.state, routes, index: routes.length - 1, preloadedRoutes: [] }}
      descriptors={{
        ...Object.fromEntries(
          overlays.map((group) => {
            const route = group[0]!;
            const descriptor = props.descriptors[route.key]!;
            const visibleRoute = group.at(-1)!;
            return [
              route.key,
              {
                ...descriptor,
                navigation: props.descriptors[visibleRoute.key]!.navigation,
                route: visibleRoute,
                options: modalEnvelopeOptions(descriptor.options),
                // Before iOS 26 the JS columns wrap this whole navigator in the content pane.
                render: () => (
                  <PaneContext value={null}>
                    <V5CardStackView
                      {...props}
                      state={{
                        ...props.state,
                        routes: group,
                        index: group.length - 1,
                        preloadedRoutes: [],
                      }}
                    />
                  </PaneContext>
                ),
              },
            ];
          }),
        ),
        [baseRoute.key]: baseDescriptor,
      }}
    />
  );
}

function WorkspaceStackNavigator({
  id,
  initialRouteName,
  UNSTABLE_routeNamesChangeBehavior,
  children,
  layout,
  screenListeners,
  screenOptions,
  screenLayout,
  UNSTABLE_router,
  ...rest
}: NativeStackNavigatorProps) {
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const nativeWorkspaceColumnsReady = useNativeWorkspaceColumnsReady();
  const { state, describe, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    StackNavigationState<ParamListBase>,
    StackRouterOptions,
    StackActionHelpers<ParamListBase>,
    NativeStackNavigationOptions,
    NativeStackNavigationEventMap
  >(StackRouter, {
    id,
    initialRouteName,
    UNSTABLE_routeNamesChangeBehavior,
    children,
    layout,
    screenListeners,
    screenOptions,
    screenLayout,
    UNSTABLE_router,
  });
  if (!nativeWorkspaceColumnsReady) return null;
  const settingsOpen = settingsOpenIn(
    state.routes.slice(0, state.index + 1).filter((route) => {
      return !isPresentedRoute(descriptors[route.key]?.options);
    }),
  );
  return (
    <NativeWorkspaceModeContext value={usesNativeWorkspaceColumns}>
      {/* bottega: Wrap NavigationContent so the iPadOS 18-25 JS sidebar shares WorkspaceTabsContext. */}
      <WorkspaceTabsProvider settingsOpen={settingsOpen}>
        <NavigationContent>
          <WorkspaceStackView
            nativeColumns={usesNativeWorkspaceColumns}
            {...rest}
            state={state}
            describe={describe}
            descriptors={descriptors}
            navigation={navigation}
          />
        </NavigationContent>
      </WorkspaceTabsProvider>
    </NativeWorkspaceModeContext>
  );
}

type WorkspaceTypeBag<
  ParamList extends ParamListBase,
  NavigatorID extends string | undefined,
> = Omit<NativeStackTypeBag<ParamList, NavigatorID>, "Navigator"> & {
  Navigator: typeof WorkspaceStackNavigator;
};

export function createWorkspaceStackNavigator<
  const ParamList extends ParamListBase,
  const NavigatorID extends string | undefined = string | undefined,
  const TypeBag extends NavigatorTypeBagBase = WorkspaceTypeBag<ParamList, NavigatorID>,
  const Config extends StaticConfig<TypeBag> = StaticConfig<TypeBag>,
>(config?: Config): TypedNavigator<TypeBag, Config> {
  return createNavigatorFactory(WorkspaceStackNavigator)(config);
}

function sidebarDisplayMode(visible: boolean, overlay: boolean) {
  if (!visible) return "secondaryOnly";
  return overlay ? "oneOverSecondary" : "oneBesideSecondary";
}
