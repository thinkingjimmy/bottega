/**
 * [INPUT]: The iOS workspace dock and home dock wrapper with a native tab bar test double.
 * [OUTPUT]: Coverage of phone, iPad, and Duo dock layouts plus unmounting while hidden.
 * [POS]: Exercises the workspace dock actions exposed to UIKit on iOS.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { WorkspaceTabDock } from "../../layout/workspace/WorkspaceTabDock.ios";
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import type { DeviceType } from "../../../lib/device-type";
import { IosHomeDock } from "./IosHomeDock";

const state = vi.hoisted(() => ({
  settingsOpen: false,
  deviceType: "phone" as DeviceType,
  usesSplitView: false,
  verticalBarEdge: "none" as "none" | "left" | "right",
  selectTab: vi.fn(),
  startNewTask: vi.fn(),
}));
const enabled: readonly NavigationTab[] = ["issues", "threads", "pullRequests"];

interface NativeBarProps {
  tabs: readonly string[];
  selectedTab: string;
  selectedSymbols: Readonly<Record<string, string>>;
  onSelectionChange: (event: { nativeEvent: { tab: string } }) => void;
}

function NativeBar(props: NativeBarProps) {
  return (
    <div role="tablist">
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
  IosWorkspaceComposeButton: ({ onPress }: { onPress: () => void }) => (
    <button onClick={onPress}>New chat</button>
  ),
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
}));
vi.mock("../../layout/workspace/navigation-tabs", () => ({
  useEnabledNavigationTabs: () => enabled,
  useNavigationTabOrder: () => enabled,
  useHiddenNavigationTabs: () => [],
}));
vi.mock("../../layout/workspace/WorkspaceTabsContext", () => ({
  useWorkspaceTabs: () => ({ state: { selectedTab: "threads" }, settingsOpen: state.settingsOpen }),
  useWorkspaceTabControls: () => ({ settingsOpen: state.settingsOpen }),
  useWorkspaceTabsSelector: (select: (current: { selectedTab: string }) => unknown) =>
    select({ selectedTab: "threads" }),
}));
vi.mock("../../layout/workspace/useSelectWorkspaceTab", () => ({
  useSelectWorkspaceTab: () => state.selectTab,
}));

function resetState(
  overrides: Partial<{
    settingsOpen: boolean;
    deviceType: DeviceType;
    usesSplitView: boolean;
    verticalBarEdge: "none" | "left" | "right";
  }> = {},
) {
  state.settingsOpen = overrides.settingsOpen ?? false;
  state.deviceType = overrides.deviceType ?? "phone";
  state.usesSplitView = overrides.usesSplitView ?? false;
  state.verticalBarEdge = overrides.verticalBarEdge ?? "none";
  state.selectTab.mockClear();
  state.startNewTask.mockClear();
}

it.each([
  {
    label: "phone Chats",
    deviceType: "phone" as const,
    usesSplitView: false,
    settingsOpen: false,
    placement: "window" as const,
  },
  {
    label: "phone Settings",
    deviceType: "phone" as const,
    usesSplitView: false,
    settingsOpen: true,
    placement: "window" as const,
  },
  {
    label: "iPad split Chats",
    deviceType: "pad" as const,
    usesSplitView: true,
    settingsOpen: false,
    placement: "column" as const,
  },
  {
    label: "iPad split Settings",
    deviceType: "pad" as const,
    usesSplitView: true,
    settingsOpen: true,
    placement: "column" as const,
  },
  {
    label: "portrait Duo split",
    deviceType: "duo-unfolded" as const,
    usesSplitView: true,
    settingsOpen: false,
    placement: "column" as const,
  },
])(
  "pairs Chats, Settings, and a separate New chat button on $label",
  async ({ deviceType, usesSplitView, settingsOpen, placement }) => {
    resetState({ deviceType, usesSplitView, settingsOpen });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const host = document.createElement("div");
    const root = createRoot(host);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    await act(async () => root.render(<WorkspaceTabDock placement={placement} />));

    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((tab) => tab.textContent)).toEqual(["threads", "settings"]);
    expect(tabs.map((tab) => tab.getAttribute("data-selected-symbol"))).toEqual([
      "text.bubble.fill",
      "gearshape.fill",
    ]);
    expect(tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent).toBe(
      settingsOpen ? "settings" : "threads",
    );
    const target = settingsOpen ? "threads" : "settings";
    await act(async () => tabs.find((tab) => tab.textContent === target)?.click());
    expect(state.selectTab).toHaveBeenCalledWith(target);
    const compose = host.querySelector<HTMLButtonElement>("button:not([role])");
    expect(compose).not.toBeNull();
    expect(host.querySelector('[role="tablist"]')?.contains(compose)).toBe(false);
    await act(async () => compose?.click());
    expect(state.startNewTask).toHaveBeenCalledOnce();
  },
);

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
