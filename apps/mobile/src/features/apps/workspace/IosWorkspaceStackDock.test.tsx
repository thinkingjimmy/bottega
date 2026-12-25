/**
 * [INPUT]: The iOS workspace stack navigator driven through Chats Home, Settings Home, split inspector state, and modal routes.
 * [OUTPUT]: Regression coverage for modal dock visibility, split lifetimes and inspector ownership on iOS.
 * [POS]: Guards iOS Liquid Glass dock visibility and prevents hidden split tabs from claiming shared inspector content.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ParamListBase, StackNavigationState } from "@react-navigation/native";
import { act, createContext, use, type ComponentProps, type Context, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Stack as NativeStack } from "react-native-screens";
import { expect, it, vi } from "vite-plus/test";
import type { InspectorContent } from "../../layout/inspector-panes";

type ScreenProps = ComponentProps<typeof NativeStack.Screen>;
type RouteEntry = { readonly key: string; readonly name: string; readonly presentation?: string };

const harness = vi.hoisted(() => ({
  screens: new Map<string, ScreenProps>(),
  routes: [] as RouteEntry[],
  selectedTab: "threads" as "threads" | "space",
  tabsContext: null as Context<{
    readonly state: { readonly selectedTab: "threads" | "space" };
    readonly settingsOpen: boolean;
  } | null> | null,
  tabsContextInNavigationContent: false,
  usesSplitView: false,
  toggleAuxiliaryPane: vi.fn(),
  splitHostProps: null as {
    readonly showInspector?: boolean;
    readonly onInspectorHide?: () => void;
  } | null,
  inspectorProps: null as {
    readonly content?: unknown;
    readonly overlay?: ReactNode;
    readonly onClose?: () => void;
  } | null,
  navigationContext: null as Context<unknown> | null,
  navigationRouteContext: null as Context<
    { readonly key: string; readonly name: string } | undefined
  > | null,
  spacePreviewContext: null as {
    readonly paneRole: string | null;
    readonly routeKey: string | undefined;
    readonly hasNavigation: boolean;
  } | null,
}));

vi.mock("expo", () => ({
  requireNativeView: () => () => <div role="tablist" />,
  requireNativeModule: () => ({}),
  requireOptionalNativeModule: () => null,
}));
vi.mock("expo-linking", () => ({
  createURL: () => "",
  addEventListener: () => ({ remove: () => undefined }),
}));
vi.mock("../../../state/use-thread-pr", () => ({
  withKnownPullRequestSummary: (value: unknown) => value,
}));
vi.mock("../../layout/workspace/workspace-selection-store", () => ({
  currentWorkspaceSelections: () => ({}),
  workspaceSelectionCheck: () => true,
}));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  PlatformColor: (name: string) => ({ semantic: [name] }),
  StyleSheet: {
    absoluteFill: {},
    flatten: (style: unknown) => style,
  },
  View: ({ children }: { readonly children?: ReactNode }) => children,
}));
vi.mock("react-native-reanimated", () => ({
  default: {
    View: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
  },
  Easing: { out: (fn: unknown) => fn, ease: (value: number) => value },
  useAnimatedStyle: (fn: () => object) => fn(),
  useSharedValue: (initial: number) => ({ value: initial, set: () => undefined }),
  withTiming: (value: number) => value,
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { readonly children?: ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 34 }),
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: { readonly children?: ReactNode }) => children,
}));
vi.mock("react-native-screens", () => ({
  Split: {
    Host: (props: {
      readonly children?: ReactNode;
      readonly showInspector?: boolean;
      readonly onInspectorHide?: () => void;
    }) => {
      harness.splitHostProps = props;
      return harness.usesSplitView ? <>{props.children}</> : null;
    },
    Column: ({ children }: { readonly children?: ReactNode }) => children,
  },
  Stack: {
    Host: ({ children }: { readonly children?: ReactNode }) => children,
    Screen: (props: ScreenProps) => {
      harness.screens.set(props.screenKey, props);
      return props.screenKey === "workspace-empty" && props.activityMode === "attached"
        ? props.children
        : null;
    },
  },
}));
vi.mock("@react-navigation/native", () => {
  const NavigationContent = ({ children }: { readonly children?: ReactNode }) => {
    const ctx = harness.tabsContext;
    harness.tabsContextInNavigationContent = ctx !== null && use(ctx) !== null;
    return children;
  };
  const NavigationContext = createContext<unknown>(undefined);
  const NavigationRouteContext = createContext<
    { readonly key: string; readonly name: string } | undefined
  >(undefined);
  harness.navigationContext = NavigationContext;
  harness.navigationRouteContext = NavigationRouteContext;
  return {
    createNavigatorFactory: (Navigator: unknown) => () => ({ Navigator }),
    NavigationContext,
    NavigationRouteContext,
    StackRouter: {},
    useNavigation: () => ({ navigate: vi.fn(), dispatch: vi.fn() }),
    usePreventRemoveContext: () => ({ preventedRoutes: {} }),
    useNavigationBuilder: () => {
      const state: StackNavigationState<ParamListBase> = {
        key: "root",
        type: "stack",
        stale: false,
        index: Math.max(0, harness.routes.length - 1),
        routeNames: harness.routes.map((route) => route.name),
        routes: harness.routes.map(({ key, name }) => ({ key, name })),
        preloadedRoutes: [],
      };
      const navigation = { getState: () => state, emit: vi.fn(), dispatch: vi.fn() };
      const describe = (route: { readonly key: string; readonly name: string }) => {
        const match = harness.routes.find((candidate) => candidate.key === route.key);
        return {
          route,
          navigation,
          options: match?.presentation ? { presentation: match.presentation } : {},
          render: () => null,
        };
      };
      const descriptors = Object.fromEntries(
        state.routes.map((route) => [route.key, describe(route)]),
      );
      return {
        state,
        describe,
        descriptors,
        navigation,
        NavigationContent,
      };
    },
  };
});
vi.mock("@react-navigation/native-stack", () => ({
  NativeStackView: (props: {
    readonly state: StackNavigationState<ParamListBase>;
    readonly descriptors: Record<string, { readonly render: () => ReactNode }>;
  }) => (
    <>
      {props.state.routes.map((route) => (
        <div key={route.key}>{props.descriptors[route.key]?.render()}</div>
      ))}
    </>
  ),
}));
vi.mock("../../../lib/appState", () => ({
  useReduceMotionEnabled: () => false,
}));
vi.mock("../../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({ colors: {}, colorScheme: "light" }),
}));
vi.mock("../../../native/native-layout-metrics", () => ({
  useDeviceType: () => (harness.usesSplitView ? "pad" : "phone"),
  useNativeLayoutMetrics: () => ({ verticalBarEdge: "none" }),
}));
vi.mock("../../../native/NativeWorkspaceColumns", () => ({
  useNativeWorkspaceColumnsReady: () => true,
  useNativeWorkspaceColumnsSupported: () => harness.usesSplitView,
}));
vi.mock("../../../native/NativeColumnContent.ios", () => ({
  NativeColumnContent: ({ children }: { readonly children?: ReactNode }) => children,
}));
vi.mock("../../../native/NativeScrollViewMarker", () => ({
  NativeScrollEdgeEffectsContext: createContext(undefined),
}));
vi.mock("../../../native/V5StackHeader.ios", () => ({
  V5StackHeader: () => null,
}));
vi.mock("../../layout/adaptive-workspace-context", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    layout: {
      variant: harness.usesSplitView ? "expanded" : "compact",
      usesSplitView: harness.usesSplitView,
    },
    startNewTask: vi.fn(),
  }),
}));
vi.mock("../../layout/AdaptiveWorkspaceLayout", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    layout: {
      variant: harness.usesSplitView ? "expanded" : "compact",
      usesSplitView: harness.usesSplitView,
    },
    setPrimarySidebarVisible: vi.fn(),
    toggleAuxiliaryPane: harness.toggleAuxiliaryPane,
    startNewTask: vi.fn(),
    openWorkspaceTab: vi.fn(),
    nativeInspectorWidth: 320,
    setNativeInspectorWidth: vi.fn(),
  }),
  useWorkspacePaneState: () => ({
    panes: { primarySidebarVisible: false, primarySidebarWhenExpanded: true },
  }),
}));
vi.mock("../../layout/workspace/navigation-tabs", () => ({
  useEnabledNavigationTabs: () => ["threads"],
}));
vi.mock("../../layout/workspace/useSelectWorkspaceTab", () => ({
  useSelectWorkspaceTab: () => vi.fn(),
}));
vi.mock("./useHomeDockSlots", () => ({
  useHomeDockSlots: (options: {
    readonly enabledTabs: readonly string[];
    readonly selectedTab: string;
    readonly settingsOpen: boolean;
    readonly onSelectTab: (
      tab: "threads" | "pullRequests" | "issues" | "space" | "settings",
    ) => void;
  }) => ({
    dock: {
      slots: [
        {
          slotRole: "chats",
          key: "tab:threads",
          target: { kind: "tab", tab: "threads" },
          icon: "text.bubble",
          selectedIcon: "text.bubble.fill",
          label: "Chats",
          active: !options.settingsOpen && options.selectedTab === "threads",
        },
        {
          slotRole: "space",
          key: "tab:space",
          target: { kind: "tab", tab: "space" },
          icon: "bottega.space",
          selectedIcon: "bottega.space.fill",
          customIcon: "space",
          label: "Space",
          active: !options.settingsOpen && options.selectedTab === "space",
        },
        {
          slotRole: "settings",
          key: "tab:settings",
          target: { kind: "tab", tab: "settings" },
          icon: "gearshape",
          selectedIcon: "gearshape.fill",
          label: "Settings",
          active: options.settingsOpen,
        },
      ],
      activeIndex: options.settingsOpen ? 2 : options.selectedTab === "space" ? 1 : 0,
      showCompose: options.enabledTabs.includes("threads"),
      tabPillMaxWidth: 248,
    },
    openSlot: (slot: { readonly target: { readonly tab: string } }) => {
      options.onSelectTab(
        slot.target.tab as "threads" | "pullRequests" | "issues" | "space" | "settings",
      );
    },
  }),
}));
vi.mock("../../layout/workspace/WorkspaceTabsContext", () => {
  const ctx = createContext<{
    readonly state: { readonly selectedTab: "threads" | "space" };
    readonly settingsOpen: boolean;
  } | null>(null);
  harness.tabsContext = ctx;
  return {
    WorkspaceTabsProvider: ({
      settingsOpen = false,
      children,
    }: {
      readonly settingsOpen?: boolean;
      readonly children?: ReactNode;
    }) => (
      <ctx.Provider value={{ state: { selectedTab: harness.selectedTab }, settingsOpen }}>
        {children}
      </ctx.Provider>
    ),
    useWorkspaceTabs: () => ({
      state: { selectedTab: harness.selectedTab },
      settingsOpen: harness.routes.some((route) => route.name === "Settings"),
    }),
    useWorkspaceTabControls: () => ({
      settingsOpen: harness.routes.some((route) => route.name === "Settings"),
    }),
    useWorkspaceTabsSelector: (
      select: (state: { readonly selectedTab: "threads" | "space" }) => unknown,
    ) => select({ selectedTab: harness.selectedTab }),
  };
});
vi.mock("../../layout/workspace/WorkspaceNativeTabs.ios", async () => {
  const { IosHomeDock } = await import("./IosHomeDock");
  return {
    WorkspaceNativeTabs: (props: {
      readonly hidden: boolean;
      readonly children: (
        workspace: {
          readonly state: { readonly selectedTab: "threads" | "space" };
          readonly settingsOpen: boolean;
        },
        headerOnly: boolean,
      ) => ReactNode;
    }) => (
      <>
        {props.children(
          {
            state: { selectedTab: harness.selectedTab },
            settingsOpen: harness.routes.some((route) => route.name === "Settings"),
          },
          use(NativeWorkspaceTabActivityContext)?.headerOnly ?? false,
        )}
        <IosHomeDock visible={!props.hidden} />
      </>
    ),
  };
});
vi.mock("./IosWorkspaceComposeButton", () => ({
  IosWorkspaceComposeButton: () => <button>New chat</button>,
}));
vi.mock("../../layout/inspector-host", () => ({
  InspectorColumnScreens: (props: {
    readonly content?: unknown;
    readonly overlay?: ReactNode;
    readonly onClose?: () => void;
  }) => {
    harness.inspectorProps = props;
    return null;
  },
}));
vi.mock("../../layout/WorkspaceEmptyDetail", () => ({ WorkspaceEmptyDetail: () => null }));
vi.mock("../space/SpaceSplitPreviewPane", async () => {
  const { usePaneRole } = await import("../../../components/ui/Pane");
  return {
    SpaceSplitPreviewPane: () => {
      const paneRole = usePaneRole();
      const nav = harness.navigationContext ? use(harness.navigationContext) : undefined;
      const route = harness.navigationRouteContext
        ? use(harness.navigationRouteContext)
        : undefined;
      harness.spacePreviewContext = {
        paneRole,
        routeKey: route?.key,
        hasNavigation: nav !== undefined,
      };
      return <div data-testid="space-split-preview" />;
    },
  };
});
vi.mock("../../layout/workspace-pane-divider", () => ({ WorkspacePaneDivider: () => null }));
vi.mock("../../layout/useCollapsedSplitColumn", () => ({
  useCollapsedSplitColumn: () => ({
    followAppearance: vi.fn(),
    onCollapse: vi.fn(),
    onExpand: vi.fn(),
  }),
}));
vi.mock("../../layout/useWorkspaceSidebarHeaderItem", () => ({
  useWorkspaceSidebarHeaderItem: () => null,
}));

import { createWorkspaceStackNavigator } from "../../layout/createWorkspaceStackNavigator.ios";
import {
  NativeWorkspaceInspectorContext,
  NativeWorkspaceTabActivityContext,
} from "../../../native/v5-workspace-context";

const Stack = createWorkspaceStackNavigator();

function fire(
  key: string,
  event: "onWillAppear" | "onDidAppear" | "onWillDisappear" | "onDidDisappear",
) {
  const handler = harness.screens.get(key)?.[event] as (() => void) | undefined;
  if (!handler) throw new Error(`No ${event} for ${key}`);
  act(() => handler());
}

function mountNavigator(
  initialRoutes: RouteEntry[],
  options?: {
    readonly usesSplitView?: boolean;
    readonly selectedTab?: "threads" | "space";
    readonly tabActive?: boolean;
    readonly headerOnly?: boolean;
    readonly inspector?: {
      readonly routeKey: string | undefined;
      readonly content: InspectorContent | undefined;
      readonly visible: boolean;
    };
  },
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  harness.screens.clear();
  harness.routes = initialRoutes;
  harness.selectedTab = options?.selectedTab ?? "threads";
  harness.tabsContextInNavigationContent = false;
  harness.usesSplitView = options?.usesSplitView ?? false;
  harness.toggleAuxiliaryPane.mockReset();
  harness.splitHostProps = null;
  harness.inspectorProps = null;
  const host = document.createElement("div");
  const root = createRoot(host);
  const Navigator = Stack.Navigator as unknown as () => ReactNode;
  const tabActivity =
    options?.tabActive === undefined
      ? null
      : {
          active: options.tabActive,
          isActive: () => options.tabActive!,
          headerOnly: options.headerOnly === true,
        };
  let inspector = options?.inspector ?? {
    routeKey: undefined,
    content: undefined,
    visible: false,
  };
  const render = () =>
    act(() =>
      root.render(
        <NativeWorkspaceInspectorContext value={inspector}>
          <NativeWorkspaceTabActivityContext value={tabActivity}>
            <Navigator />
          </NativeWorkspaceTabActivityContext>
        </NativeWorkspaceInspectorContext>,
      ),
    );
  render();
  return {
    dockMounted: () => host.querySelector('[role="tablist"]') !== null,
    setRoutes: (next: RouteEntry[]) => {
      harness.routes = next;
      render();
    },
    setInspectorVisible: (visible: boolean) => {
      inspector = { ...inspector, visible };
      render();
    },
    [Symbol.dispose]() {
      act(() => root.unmount());
      harness.selectedTab = "threads";
      harness.usesSplitView = false;
      vi.unstubAllGlobals();
    },
  };
}

it.each([
  {
    label: "Chats Home",
    homeRoutes: [{ key: "home", name: "Home" }],
    modalRoute: { key: "app-modal", name: "BottegaApp", presentation: "fullScreenModal" },
  },
  {
    label: "Settings Home",
    homeRoutes: [
      { key: "home", name: "Home" },
      { key: "settings", name: "Settings" },
    ],
    modalRoute: { key: "legal-modal", name: "SettingsLegal", presentation: "fullScreenModal" },
  },
])(
  "unmounts the iOS dock while a fullScreenModal covers $label and restores it after dismissal completes",
  ({ homeRoutes, modalRoute }) => {
    using nav = mountNavigator(homeRoutes);
    expect(nav.dockMounted()).toBe(true);

    // Opening a full-screen modal unmounts the dock before UIKit detaches the underlying window.
    nav.setRoutes([...homeRoutes, modalRoute]);
    expect(nav.dockMounted()).toBe(false);
    fire("home", "onWillDisappear");
    expect(nav.dockMounted()).toBe(false);

    // Dismissing keeps the dock unmounted until UIKit finishes reattaching Home.
    nav.setRoutes(homeRoutes);
    expect(nav.dockMounted()).toBe(false);
    fire("home", "onWillAppear");
    expect(nav.dockMounted()).toBe(false);
    fire("home", "onDidAppear");
    expect(nav.dockMounted()).toBe(true);
  },
);

it("keeps the iOS dock mounted behind a formSheet opened from Home", () => {
  const homeRoutes = [{ key: "home", name: "Home" }];
  using nav = mountNavigator(homeRoutes);
  expect(nav.dockMounted()).toBe(true);

  nav.setRoutes([
    ...homeRoutes,
    { key: "sheet-1", name: "GitOverview", presentation: "formSheet" },
  ]);
  expect(nav.dockMounted()).toBe(true);
});

it("defers an unvisited tab's split until its controller can attach to the window", () => {
  const home = { key: "home", name: "Home" };
  {
    // Pairing can replace the workspace before the tab ever becomes visible.
    using _unvisitedTab = mountNavigator([home], {
      usesSplitView: true,
      tabActive: false,
      headerOnly: true,
    });
    expect(harness.splitHostProps).toBeNull();
  }

  const routes = [home, { key: "remembered", name: "Thread" }];
  using tab = mountNavigator(routes, {
    usesSplitView: true,
    tabActive: true,
  });
  expect(harness.screens.get("remembered")?.animatesPush).toBe(false);
  tab.setRoutes([...routes, { key: "next", name: "PullRequest" }]);
  expect(harness.screens.get("next")?.animatesPush).toBe(true);
});

it("scopes shared iOS split inspector content and visibility to the active workspace tab", () => {
  const routes = [
    { key: "home", name: "Home" },
    { key: "thread-1", name: "Thread" },
  ];
  const content = { active: "preview", panes: [] as const };

  {
    using _hiddenTab = mountNavigator(routes, {
      usesSplitView: true,
      tabActive: false,
      inspector: { routeKey: "thread-1", content, visible: true },
    });
    expect(harness.splitHostProps?.showInspector).toBe(false);
    expect(harness.inspectorProps?.content).toBeUndefined();
    expect(harness.inspectorProps?.overlay).toBeNull();
    harness.splitHostProps?.onInspectorHide?.();
    expect(harness.toggleAuxiliaryPane).not.toHaveBeenCalled();
  }

  {
    using _activeTab = mountNavigator(routes, {
      usesSplitView: true,
      tabActive: true,
      inspector: { routeKey: "thread-1", content, visible: true },
    });
    expect(harness.splitHostProps?.showInspector).toBe(true);
    expect(harness.inspectorProps?.content).toBe(content);
    expect(harness.inspectorProps?.overlay).toBeTruthy();
    harness.splitHostProps?.onInspectorHide?.();
    expect(harness.toggleAuxiliaryPane).toHaveBeenCalledTimes(1);
  }
});

it("releases the overview while the inspector is closed across threads and keeps Files mounted", () => {
  const home = { key: "home", name: "Home" };
  const files = { key: "files", render: () => null, prewarm: true };
  const overview = { key: "overview", render: () => null, unmountOnHide: true };
  const content = { active: "overview", panes: [overview, files] };
  using tab = mountNavigator([home, { key: "thread-1", name: "Thread" }], {
    usesSplitView: true,
    tabActive: true,
    inspector: { routeKey: "thread-1", content, visible: true },
  });
  expect(harness.inspectorProps?.content).toBe(content);
  tab.setInspectorVisible(false);
  expect(harness.inspectorProps?.content).toMatchObject({ panes: [files] });
  tab.setRoutes([home, { key: "thread-2", name: "Thread" }]);
  expect(harness.inspectorProps?.content).toMatchObject({ panes: [files] });
  tab.setInspectorVisible(true);
  expect(harness.inspectorProps?.content).toBe(content);
});

it("exposes WorkspaceTabsContext, keeps iPad Space inside split columns, and hides compact Space dock over pushed routes", () => {
  const homeRoutes = [{ key: "home", name: "Home" }];

  {
    harness.spacePreviewContext = null;
    using _splitNav = mountNavigator(homeRoutes, { usesSplitView: true, selectedTab: "space" });
    expect(harness.tabsContextInNavigationContent).toBe(true);
    expect(harness.splitHostProps).not.toBeNull();
    expect(harness.spacePreviewContext).toEqual({
      paneRole: "content",
      routeKey: "home",
      hasNavigation: true,
    });
  }

  {
    using compactNav = mountNavigator(homeRoutes, { usesSplitView: false, selectedTab: "space" });
    expect(compactNav.dockMounted()).toBe(true);

    compactNav.setRoutes([...homeRoutes, { key: "thread-1", name: "Thread" }]);
    expect(compactNav.dockMounted()).toBe(false);

    compactNav.setRoutes(homeRoutes);
    fire("home", "onDidAppear");
    expect(compactNav.dockMounted()).toBe(true);
  }
});
