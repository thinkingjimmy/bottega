/**
 * [INPUT]: The iOS workspace stack navigator driven through Chats Home, Settings Home, and modal routes.
 * [OUTPUT]: Regression coverage verifying full-screen modals unmount and cleanly restore the compact dock.
 * [POS]: Guards iOS Liquid Glass dock visibility across fullScreenModal and formSheet presentations.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ParamListBase, StackNavigationState } from "@react-navigation/native";
import { act, createContext, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Stack as NativeStack } from "react-native-screens";
import { expect, it, vi } from "vite-plus/test";

type ScreenProps = ComponentProps<typeof NativeStack.Screen>;
type RouteEntry = { readonly key: string; readonly name: string; readonly presentation?: string };

const harness = vi.hoisted(() => ({
  screens: new Map<string, ScreenProps>(),
  routes: [] as RouteEntry[],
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
  Split: { Host: () => null, Column: () => null },
  Stack: {
    Host: ({ children }: { readonly children?: ReactNode }) => children,
    Screen: (props: ScreenProps) => {
      harness.screens.set(props.screenKey, props);
      return null;
    },
  },
}));
vi.mock("@react-navigation/native", () => {
  const NavigationContent = ({ children }: { readonly children?: ReactNode }) => children;
  return {
    createNavigatorFactory: (Navigator: unknown) => () => ({ Navigator }),
    NavigationContext: createContext(undefined),
    NavigationRouteContext: createContext(undefined),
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
  useDeviceType: () => "phone",
  useNativeLayoutMetrics: () => ({ verticalBarEdge: "none" }),
}));
vi.mock("../../../native/NativeWorkspaceColumns", () => ({
  useNativeWorkspaceColumnsReady: () => true,
  useNativeWorkspaceColumnsSupported: () => false,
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
    layout: { variant: "compact", usesSplitView: false },
    startNewTask: vi.fn(),
  }),
}));
vi.mock("../../layout/AdaptiveWorkspaceLayout", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    layout: { variant: "compact", usesSplitView: false },
    setPrimarySidebarVisible: vi.fn(),
    toggleAuxiliaryPane: vi.fn(),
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
vi.mock("./HomeDockMenus", () => ({
  HomeDockOverflowMenu: () => null,
  HomeDockSlotReplaceMenu: () => null,
}));
vi.mock("./useHomeDockSlots", () => ({
  useHomeDockSlots: (options: {
    readonly enabledTabs: readonly string[];
    readonly selectedTab: string;
    readonly settingsOpen: boolean;
    readonly onSelectTab: (tab: "threads" | "pullRequests" | "issues" | "settings") => void;
  }) => ({
    dock: {
      slots: [
        {
          slotRole: "chats",
          key: "tab:threads",
          target: { kind: "tab", tab: "threads" },
          icon: "text.bubble",
          selectedIcon: "text.bubble.fill",
          showSwitcherChevron: false,
          label: "Chats",
          active: !options.settingsOpen && options.selectedTab === "threads",
        },
        {
          slotRole: "overflow",
          key: "tab:settings",
          target: { kind: "tab", tab: "settings" },
          icon: "gearshape",
          selectedIcon: "gearshape.fill",
          showSwitcherChevron: true,
          label: "Settings",
          active: options.settingsOpen,
        },
      ],
      direct: [null, null],
      remembered: { kind: "tab", tab: "settings" },
      activeIndex: options.settingsOpen ? 1 : 0,
      showCompose: options.enabledTabs.includes("threads"),
      tabPillMaxWidth: 192,
    },
    overflowOptions: {
      items: [],
      settingsItem: {
        key: "tab:settings",
        target: { kind: "tab", tab: "settings" },
        label: "Settings",
        icon: "gearshape",
        isSelected: true,
        isSettings: true,
      },
    },
    getReplaceOptions: () => [],
    openTarget: (target: { readonly kind: string; readonly tab?: string }) => {
      if (target.kind === "tab" && target.tab) {
        options.onSelectTab(target.tab as "threads" | "pullRequests" | "issues" | "settings");
      }
    },
    replaceSlot: () => undefined,
    selectOverflowOption: () => undefined,
  }),
}));
vi.mock("../../layout/workspace/WorkspaceTabsContext", () => {
  const ctx = createContext<{
    readonly state: { readonly selectedTab: "threads" };
    readonly settingsOpen: boolean;
  } | null>(null);
  return {
    WorkspaceTabsProvider: ({
      settingsOpen = false,
      children,
    }: {
      readonly settingsOpen?: boolean;
      readonly children?: ReactNode;
    }) => (
      <ctx.Provider value={{ state: { selectedTab: "threads" }, settingsOpen }}>
        {children}
      </ctx.Provider>
    ),
    useWorkspaceTabs: () => ({
      state: { selectedTab: "threads" },
      settingsOpen: harness.routes.some((route) => route.name === "Settings"),
    }),
    useWorkspaceTabControls: () => ({
      settingsOpen: harness.routes.some((route) => route.name === "Settings"),
    }),
    useWorkspaceTabsSelector: (select: (state: { readonly selectedTab: "threads" }) => unknown) =>
      select({ selectedTab: "threads" }),
  };
});
vi.mock("../../layout/workspace/WorkspaceNativeTabs.ios", async () => {
  const { IosHomeDock } = await import("./IosHomeDock");
  return {
    WorkspaceNativeTabs: (props: {
      readonly hidden: boolean;
      readonly children: (
        workspace: {
          readonly state: { readonly selectedTab: "threads" };
          readonly settingsOpen: boolean;
        },
        headerOnly: boolean,
      ) => ReactNode;
    }) => (
      <>
        {props.children(
          {
            state: { selectedTab: "threads" },
            settingsOpen: harness.routes.some((route) => route.name === "Settings"),
          },
          false,
        )}
        <IosHomeDock visible={!props.hidden} />
      </>
    ),
  };
});
vi.mock("./IosWorkspaceComposeButton", () => ({
  IosWorkspaceComposeButton: () => <button>New chat</button>,
}));
vi.mock("../../layout/inspector-host", () => ({ InspectorColumnScreens: () => null }));
vi.mock("../../layout/WorkspaceEmptyDetail", () => ({ WorkspaceEmptyDetail: () => null }));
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

const Stack = createWorkspaceStackNavigator();

function fire(
  key: string,
  event: "onWillAppear" | "onDidAppear" | "onWillDisappear" | "onDidDisappear",
) {
  const handler = harness.screens.get(key)?.[event] as (() => void) | undefined;
  if (!handler) throw new Error(`No ${event} for ${key}`);
  act(() => handler());
}

function mountNavigator(initialRoutes: RouteEntry[]) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  harness.screens.clear();
  harness.routes = initialRoutes;
  const host = document.createElement("div");
  const root = createRoot(host);
  const Navigator = Stack.Navigator as unknown as () => ReactNode;
  const render = () => act(() => root.render(<Navigator />));
  render();
  return {
    dockMounted: () => host.querySelector('[role="tablist"]') !== null,
    setRoutes: (next: RouteEntry[]) => {
      harness.routes = next;
      render();
    },
    [Symbol.dispose]() {
      act(() => root.unmount());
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
