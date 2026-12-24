/**
 * [INPUT]: The iOS workspace dock and home dock wrapper with a native tab bar test double.
 * [OUTPUT]: Coverage of phone, iPad, and Duo dock layouts plus unmounting while hidden.
 * [POS]: Exercises the workspace dock actions exposed to UIKit on iOS.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { WorkspaceTabDock } from "../../layout/workspace/WorkspaceTabDock.ios";
import type { NavigationTab, SharedSlotTab } from "../../layout/workspace/navigation-tab-order";
import type { DeviceType } from "../../../lib/device-type";
import { IosHomeDock } from "./IosHomeDock";
import { IosSpaceHeaderCreateAction } from "./IosSpaceHeaderCreateAction";
import { registerSpaceCreateHandler } from "../space/spaceCreateTrigger";
import {
  resolveIosWorkspaceTabBar,
  useIosAppBarCompose,
  useIosColumnDetailCompose,
  useIosDockOwnsCompose,
} from "./useIosWorkspaceTabBar";
import { useSystemWorkspaceTabBar } from "../../layout/workspace/useSystemWorkspaceTabBar";

const state = vi.hoisted(() => ({
  selectedTab: "threads" as NavigationTab,
  settingsOpen: false,
  rememberedTrackTab: undefined as SharedSlotTab | undefined,
  deviceType: "phone" as DeviceType,
  usesSplitView: false,
  nativeColumns: true,
  primarySidebarVisible: true,
  verticalBarEdge: "none" as "none" | "left" | "right",
  selectTab: vi.fn(),
  startNewTask: vi.fn(),
}));
const enabled: readonly NavigationTab[] = ["threads", "pullRequests", "issues"];

interface NativeBarProps {
  tabs: readonly string[];
  selectedTab: string;
  selectedSymbols: Readonly<Record<string, string>>;
  onSelectionChange: (event: { nativeEvent: { tab: string } }) => void;
  onTabRowLayout: (event: { nativeEvent: { height: number; bottom: number } }) => void;
}

function NativeBar(props: NativeBarProps) {
  return (
    <div role="tablist">
      <button
        type="button"
        data-testid="measure-tab-row"
        onClick={() => props.onTabRowLayout({ nativeEvent: { height: 60, bottom: 26 } })}
      />
      {props.tabs.map((tab) => (
        <button
          key={tab}
          role="tab"
          aria-selected={props.selectedTab === tab}
          data-selected-symbol={props.selectedSymbols[tab]}
          onClick={() => props.onSelectionChange({ nativeEvent: { tab } })}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}

vi.mock("expo", () => ({ requireNativeView: () => NativeBar }));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  PlatformColor: (name: string) => ({ semantic: [name] }),
  View: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("react-native-reanimated", () => ({
  default: {
    View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
  Easing: { out: (fn: unknown) => fn, ease: (value: number) => value },
  useAnimatedStyle: (fn: () => object) => fn(),
  useSharedValue: (initial: number) => ({ value: initial, set: () => undefined }),
  withTiming: (value: number) => value,
}));
vi.mock("../../../lib/appState", () => ({
  useReduceMotionEnabled: () => false,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 34 }),
}));
vi.mock("./IosWorkspaceComposeButton", () => ({
  IosWorkspaceComposeButton: ({
    onPress,
    bottom,
    size,
    kind = "compose",
  }: {
    onPress: () => void;
    bottom: number;
    size: number;
    kind?: "compose" | "space-create";
  }) => (
    <button
      data-bottom={String(bottom)}
      data-size={String(size)}
      data-kind={kind}
      onClick={onPress}
    >
      {kind === "space-create" ? "Create" : "New chat"}
    </button>
  ),
}));
vi.mock("../../../native/NativeWorkspaceColumns", () => ({
  useNativeWorkspaceColumnsSupported: () => state.nativeColumns,
}));
vi.mock("../../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({ colors: {}, colorScheme: "light" }),
}));
vi.mock("../../../native/native-layout-metrics", () => ({
  useDeviceType: () => state.deviceType,
  useNativeLayoutMetrics: () => ({ verticalBarEdge: state.verticalBarEdge }),
}));
vi.mock("../../layout/adaptive-workspace-context", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    layout: {
      variant: state.usesSplitView ? "expanded" : "compact",
      usesSplitView: state.usesSplitView,
    },
    startNewTask: state.startNewTask,
  }),
  useWorkspacePaneState: () => ({
    panes: {
      primarySidebarVisible: state.primarySidebarVisible,
    },
  }),
}));
vi.mock("../../layout/workspace/navigation-tabs", () => ({
  useEnabledNavigationTabs: () => enabled,
  useNavigationTabOrder: () => enabled,
  useHiddenNavigationTabs: () => [],
}));
vi.mock("../../layout/workspace/WorkspaceTabsContext", () => ({
  useWorkspaceTabs: () => ({
    state: { selectedTab: state.selectedTab },
    settingsOpen: state.settingsOpen,
  }),
  useWorkspaceTabControls: () => ({ settingsOpen: state.settingsOpen }),
  useWorkspaceTabsSelector: (select: (current: { selectedTab: NavigationTab }) => unknown) =>
    select({ selectedTab: state.selectedTab }),
}));
vi.mock("../../layout/workspace/useSelectWorkspaceTab", () => ({
  useSelectWorkspaceTab: () => state.selectTab,
}));
vi.mock("../../../components/ui/Toolbar", () => ({
  Toolbar: Object.assign(
    ({ placement, children }: { readonly placement?: string; readonly children?: ReactNode }) => (
      <div data-toolbar-placement={placement}>{children}</div>
    ),
    {
      Button: ({
        identifier,
        accessibilityLabel,
        icon,
        onPress,
      }: {
        readonly identifier?: string;
        readonly accessibilityLabel?: string;
        readonly icon?: string;
        readonly onPress?: () => void;
      }) => (
        <button
          data-testid={identifier}
          data-icon={icon}
          aria-label={accessibilityLabel}
          onClick={onPress}
        />
      ),
    },
  ),
}));
vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => AsyncResult.success({ sharedSlotTab: state.rememberedTrackTab }),
}));
vi.mock("../../../state/preferences", () => ({
  mobilePreferencesAtom: {},
}));

function resetState(
  overrides: Partial<{
    selectedTab: NavigationTab;
    settingsOpen: boolean;
    rememberedTrackTab: SharedSlotTab | undefined;
    deviceType: DeviceType;
    usesSplitView: boolean;
    nativeColumns: boolean;
    primarySidebarVisible: boolean;
    verticalBarEdge: "none" | "left" | "right";
  }> = {},
) {
  state.selectedTab = overrides.selectedTab ?? "threads";
  state.settingsOpen = overrides.settingsOpen ?? false;
  state.rememberedTrackTab = overrides.rememberedTrackTab;
  state.deviceType = overrides.deviceType ?? "phone";
  state.usesSplitView = overrides.usesSplitView ?? false;
  state.nativeColumns = overrides.nativeColumns ?? true;
  state.primarySidebarVisible = overrides.primarySidebarVisible ?? true;
  state.verticalBarEdge = overrides.verticalBarEdge ?? "none";
  state.selectTab.mockClear();
  state.startNewTask.mockClear();
}

it.each([
  {
    label: "phone Chats",
    deviceType: "phone" as const,
    usesSplitView: false,
    selectedTab: "threads" as const,
    settingsOpen: false,
    placement: "window" as const,
    clickTab: "track" as const,
    expectedSelected: "threads" as const,
    expectedTarget: "pullRequests" as const,
  },
  {
    label: "phone Chats with remembered Issues",
    deviceType: "phone" as const,
    usesSplitView: false,
    selectedTab: "threads" as const,
    rememberedTrackTab: "issues" as const,
    settingsOpen: false,
    placement: "window" as const,
    clickTab: "track" as const,
    expectedSelected: "threads" as const,
    expectedTarget: "issues" as const,
  },
  {
    label: "phone Pull requests under Track",
    deviceType: "phone" as const,
    usesSplitView: false,
    selectedTab: "pullRequests" as const,
    settingsOpen: false,
    placement: "window" as const,
    clickTab: "space" as const,
    expectedSelected: "track" as const,
    expectedTarget: "space" as const,
  },
  {
    label: "phone Issues under Track",
    deviceType: "phone" as const,
    usesSplitView: false,
    selectedTab: "issues" as const,
    settingsOpen: false,
    placement: "window" as const,
    clickTab: "threads" as const,
    expectedSelected: "track" as const,
    expectedTarget: "threads" as const,
  },
  {
    label: "phone Settings",
    deviceType: "phone" as const,
    usesSplitView: false,
    selectedTab: "threads" as const,
    settingsOpen: true,
    placement: "window" as const,
    clickTab: "threads" as const,
    expectedSelected: "settings" as const,
    expectedTarget: "threads" as const,
  },
  {
    label: "iPad split Chats",
    deviceType: "pad" as const,
    usesSplitView: true,
    selectedTab: "threads" as const,
    settingsOpen: false,
    placement: "column" as const,
    clickTab: "track" as const,
    expectedSelected: "threads" as const,
    expectedTarget: "pullRequests" as const,
  },
  {
    label: "iPad split Settings",
    deviceType: "pad" as const,
    usesSplitView: true,
    selectedTab: "threads" as const,
    settingsOpen: true,
    placement: "column" as const,
    clickTab: "threads" as const,
    expectedSelected: "settings" as const,
    expectedTarget: "threads" as const,
  },
  {
    label: "portrait Duo split",
    deviceType: "duo-unfolded" as const,
    usesSplitView: true,
    selectedTab: "threads" as const,
    settingsOpen: false,
    placement: "column" as const,
    clickTab: "settings" as const,
    expectedSelected: "threads" as const,
    expectedTarget: "settings" as const,
  },
])(
  "pairs fixed Chats, Space, Track, Settings, and a separate New chat button on $label",
  async ({
    deviceType,
    usesSplitView,
    selectedTab,
    rememberedTrackTab,
    settingsOpen,
    placement,
    clickTab,
    expectedSelected,
    expectedTarget,
  }) => {
    resetState({ deviceType, usesSplitView, selectedTab, rememberedTrackTab, settingsOpen });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const host = document.createElement("div");
    const root = createRoot(host);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    await act(async () => root.render(<WorkspaceTabDock placement={placement} />));

    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(["threads", "space", "track", "settings"]);
    expect(tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent).toBe(
      expectedSelected,
    );
    await act(async () => tabs.find((tab) => tab.textContent === clickTab)?.click());
    expect(state.selectTab).toHaveBeenCalledWith(expectedTarget);
    const compose = host.querySelector<HTMLButtonElement>("button[data-bottom]");
    expect(compose).not.toBeNull();
    expect(host.querySelector('[role="tablist"]')?.contains(compose)).toBe(false);
    await act(async () => compose?.click());
    expect(state.startNewTask).toHaveBeenCalledOnce();
  },
);

it("ignores re-tapping active Track on iOS when Pull requests is open and Issues was remembered", async () => {
  resetState({
    selectedTab: "pullRequests",
    rememberedTrackTab: "issues",
    settingsOpen: false,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  await act(async () => root.render(<WorkspaceTabDock placement="window" />));

  const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  await act(async () => tabs.find((tab) => tab.textContent === "track")?.click());
  expect(state.selectTab).not.toHaveBeenCalled();
});

it("resolves primary iOS home tabs and falls back to Settings when the active tab is hidden", () => {
  expect(
    resolveIosWorkspaceTabBar({
      enabled: ["threads", "pullRequests", "issues", "workflows"],
      selectedTab: "issues",
      settingsOpen: false,
    }),
  ).toEqual({
    primary: ["threads", "pullRequests", "issues"],
    selected: "issues",
  });
  expect(
    resolveIosWorkspaceTabBar({
      enabled: ["threads"],
      selectedTab: "pullRequests",
      settingsOpen: false,
    }),
  ).toEqual({
    primary: ["threads"],
    selected: "settings",
  });
});

it("unmounts the native dock while hidden so UIKit never attaches UITabBar at zero opacity", async () => {
  resetState();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

  await act(async () => root.render(<IosHomeDock visible={false} />));
  expect(host.querySelector('[role="tablist"]')).toBeNull();

  await act(async () => root.render(<IosHomeDock visible />));
  expect(host.querySelector('[role="tablist"]')).not.toBeNull();

  await act(async () => root.render(<IosHomeDock visible={false} />));
  expect(host.querySelector('[role="tablist"]')).toBeNull();
});

it("keeps cached native tab row metrics when the dock remounts", async () => {
  resetState();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

  await act(async () => root.render(<IosHomeDock visible />));
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[data-testid="measure-tab-row"]')?.click(),
  );
  const measuredCompose = host.querySelector<HTMLButtonElement>("button[data-bottom]");
  expect(measuredCompose?.getAttribute("data-size")).toBe("68");
  expect(measuredCompose?.getAttribute("data-bottom")).toBe("22");

  await act(async () => root.render(<IosHomeDock visible={false} />));
  await act(async () => root.render(<IosHomeDock visible />));
  const remountedCompose = host.querySelector<HTMLButtonElement>("button[data-bottom]");
  expect(remountedCompose?.getAttribute("data-size")).toBe("68");
  expect(remountedCompose?.getAttribute("data-bottom")).toBe("22");
});

it.each([
  {
    label: "iPadOS 18-25 JS split with sidebar visible",
    deviceType: "pad" as const,
    usesSplitView: true,
    nativeColumns: false,
    primarySidebarVisible: true,
    verticalBarEdge: "none" as const,
    expectedAppBarCompose: false,
    expectedColumnCompose: false,
  },
  {
    label: "iPadOS 18-25 JS split with sidebar hidden",
    deviceType: "pad" as const,
    usesSplitView: true,
    nativeColumns: false,
    primarySidebarVisible: false,
    verticalBarEdge: "none" as const,
    expectedAppBarCompose: true,
    expectedColumnCompose: false,
  },
  {
    label: "iPadOS 26+ native split",
    deviceType: "pad" as const,
    usesSplitView: true,
    nativeColumns: true,
    primarySidebarVisible: true,
    verticalBarEdge: "none" as const,
    expectedAppBarCompose: false,
    expectedColumnCompose: false,
  },
  {
    label: "portrait Duo split",
    deviceType: "duo-unfolded" as const,
    usesSplitView: true,
    nativeColumns: true,
    primarySidebarVisible: true,
    verticalBarEdge: "none" as const,
    expectedAppBarCompose: false,
    expectedColumnCompose: false,
  },
  {
    label: "landscape Duo split",
    deviceType: "duo-unfolded" as const,
    usesSplitView: true,
    nativeColumns: true,
    primarySidebarVisible: true,
    verticalBarEdge: "left" as const,
    expectedAppBarCompose: false,
    expectedColumnCompose: true,
  },
  {
    label: "generic split without workspace dock",
    deviceType: "phone" as const,
    usesSplitView: true,
    nativeColumns: false,
    primarySidebarVisible: true,
    verticalBarEdge: "none" as const,
    expectedAppBarCompose: true,
    expectedColumnCompose: false,
  },
])(
  "shares compose ownership between dock and detail bars on $label",
  async ({
    deviceType,
    usesSplitView,
    nativeColumns,
    primarySidebarVisible,
    verticalBarEdge,
    expectedAppBarCompose,
    expectedColumnCompose,
  }) => {
    resetState({
      deviceType,
      usesSplitView,
      nativeColumns,
      primarySidebarVisible,
      verticalBarEdge,
    });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const host = document.createElement("div");
    const root = createRoot(host);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    const onCompose = vi.fn();

    function Probe() {
      const appBarCompose = useIosAppBarCompose(onCompose);
      const columnCompose = useIosColumnDetailCompose(onCompose);
      return (
        <div
          data-testid="compose-probe"
          data-appbar={String(Boolean(appBarCompose))}
          data-column={String(Boolean(columnCompose))}
        />
      );
    }

    await act(async () => root.render(<Probe />));
    const probe = host.querySelector('[data-testid="compose-probe"]');
    expect(probe?.getAttribute("data-appbar")).toBe(String(expectedAppBarCompose));
    expect(probe?.getAttribute("data-column")).toBe(String(expectedColumnCompose));
  },
);

it.each([
  {
    label: "phone Space",
    deviceType: "phone" as const,
    usesSplitView: false,
    placement: "window" as const,
  },
  {
    label: "iPad split Space",
    deviceType: "pad" as const,
    usesSplitView: true,
    placement: "column" as const,
  },
  {
    label: "portrait Duo Space",
    deviceType: "duo-unfolded" as const,
    usesSplitView: true,
    placement: "column" as const,
  },
])(
  "keeps the custom iOS dock active with Space Create on $label",
  async ({ deviceType, usesSplitView, placement }) => {
    resetState({
      deviceType,
      usesSplitView,
      verticalBarEdge: "none",
      selectedTab: "space",
      settingsOpen: false,
    });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const openCreate = vi.fn();
    const unregister = registerSpaceCreateHandler(openCreate);
    using _unregister = { [Symbol.dispose]: () => unregister() };
    const host = document.createElement("div");
    const root = createRoot(host);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

    function DockWithProbe() {
      const systemTabBar = useSystemWorkspaceTabBar();
      const dockOwnsCompose = useIosDockOwnsCompose();
      return (
        <>
          <div
            data-testid="duo-dock-probe"
            data-system-tab-bar={String(systemTabBar)}
            data-dock-owns-compose={String(dockOwnsCompose)}
          />
          <WorkspaceTabDock placement={placement} />
          <IosSpaceHeaderCreateAction />
        </>
      );
    }

    await act(async () => root.render(<DockWithProbe />));

    const probe = host.querySelector('[data-testid="duo-dock-probe"]');
    expect(probe?.getAttribute("data-system-tab-bar")).toBe("false");
    expect(probe?.getAttribute("data-dock-owns-compose")).toBe("true");
    expect(host.querySelector('[data-testid="workspace-space-create"]')).toBeNull();

    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(["threads", "space", "track", "settings"]);
    expect(tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent).toBe(
      "space",
    );

    const trailing = host.querySelector<HTMLButtonElement>("button[data-bottom]");
    expect(trailing?.getAttribute("data-kind")).toBe("space-create");
    expect(trailing?.textContent).toBe("Create");
    await act(async () => trailing?.click());
    expect(openCreate).toHaveBeenCalledOnce();
    expect(state.startNewTask).not.toHaveBeenCalled();
  },
);

it("renders the header Space Create button when UIKit's vertical rail replaces the floating dock", async () => {
  resetState({
    deviceType: "duo-unfolded",
    usesSplitView: true,
    verticalBarEdge: "left",
    selectedTab: "space",
    settingsOpen: false,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const openCreate = vi.fn();
  const unregister = registerSpaceCreateHandler(openCreate);
  using _unregister = { [Symbol.dispose]: () => unregister() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

  await act(async () => root.render(<IosSpaceHeaderCreateAction />));

  const createButton = host.querySelector<HTMLButtonElement>(
    '[data-testid="workspace-space-create"]',
  );
  expect(createButton).not.toBeNull();
  expect(createButton?.getAttribute("data-icon")).toBe("plus");
  expect(createButton?.getAttribute("aria-label")).toBe("Create");
  await act(async () => createButton?.click());
  expect(openCreate).toHaveBeenCalledOnce();
});
