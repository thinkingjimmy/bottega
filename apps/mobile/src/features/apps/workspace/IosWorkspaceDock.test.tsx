/**
 * [INPUT]: The iOS workspace dock with a native tab bar test double.
 * [OUTPUT]: Coverage of the visible tabs, selection, and separate compose action.
 * [POS]: Exercises the workspace actions exposed to UIKit on iPhone.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { WorkspaceTabDock } from "../../layout/workspace/WorkspaceTabDock.ios";
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";

const state = vi.hoisted(() => ({
  settingsOpen: false,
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
  PlatformColor: (name: string) => ({ semantic: [name] }),
  View: ({ children }: { children: ReactNode }) => children,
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
vi.mock("../../../native/native-layout-metrics", () => ({ useDeviceType: () => "phone" }));
vi.mock("../../layout/adaptive-workspace-context", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    layout: { variant: "compact" },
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
vi.mock("../../layout/workspace/useSystemWorkspaceTabBar", () => ({
  useCompactWorkspaceDock: () => true,
}));

it.each([false, true])(
  "starts a new chat from either home tab (settings open: %s)",
  async (settingsOpen) => {
    state.settingsOpen = settingsOpen;
    state.selectTab.mockClear();
    state.startNewTask.mockClear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
    const host = document.createElement("div");
    const root = createRoot(host);
    using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
    await act(async () => root.render(<WorkspaceTabDock placement="window" />));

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
