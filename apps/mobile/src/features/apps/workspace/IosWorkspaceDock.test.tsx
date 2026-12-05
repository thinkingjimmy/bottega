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
  showsCompose: boolean;
  onCompose: () => void;
  onSelectionChange: (event: { nativeEvent: { tab: string } }) => void;
}

function NativeBar(props: NativeBarProps) {
  return (
    <>
      {props.tabs.map((tab) => (
        <button
          key={tab}
          role="tab"
          aria-selected={props.selectedTab === tab}
          onClick={() => props.onSelectionChange({ nativeEvent: { tab } })}
        >
          {tab}
        </button>
      ))}
      {props.showsCompose && <button onClick={props.onCompose}>New chat</button>}
    </>
  );
}

vi.mock("expo", () => ({ requireNativeView: () => NativeBar }));
vi.mock("react-native", () => ({
  View: ({ children }: { children: ReactNode }) => children,
  useWindowDimensions: () => ({ width: 390 }),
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
  useFloatingWorkspaceTabs: () => true,
}));

it.each([false, true])(
  "switches between Chats and Settings, with compose only in Chats (settings open: %s)",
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
    expect(tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent).toBe(
      settingsOpen ? "settings" : "threads",
    );
    const target = settingsOpen ? "threads" : "settings";
    await act(async () => tabs.find((tab) => tab.textContent === target)?.click());
    expect(state.selectTab).toHaveBeenCalledWith(target);
    const compose = host.querySelector<HTMLButtonElement>("button:not([role])");
    if (settingsOpen) {
      expect(compose).toBeNull();
    } else {
      expect(compose).not.toBeNull();
      await act(async () => compose?.click());
      expect(state.startNewTask).toHaveBeenCalledOnce();
    }
  },
);
