/**
 * [INPUT]: AndroidHomeDock rendered with retained workspace navigation states and LTR/RTL directions.
 * [OUTPUT]: Coverage for retained dock sliding springs on workspace switches and RTL indicator placement.
 * [POS]: Guards AndroidHomeDock indicator transitions across split/compact tabs and RTL locales.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";

const state = vi.hoisted(() => ({
  isRTL: false,
  selectedTab: "threads" as NavigationTab,
  enabledTabs: ["threads", "pullRequests", "issues"] as readonly NavigationTab[],
  settingsOpen: false,
  reduceMotion: false,
  springTargets: [] as number[],
  setCalls: [] as number[],
  lastTrackLayout: null as ((event: { nativeEvent: { layout: { width: number } } }) => void) | null,
  lastIndicatorStyle: null as Record<string, unknown> | null,
}));

vi.mock("expo-blur", () => ({
  BlurTargetView: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
  BlurView: () => null,
}));
vi.mock("react-native", () => ({
  I18nManager: {
    get isRTL() {
      return state.isRTL;
    },
  },
  Platform: { OS: "android", Version: 35 },
  StyleSheet: { absoluteFill: {}, hairlineWidth: 1 },
  Pressable: ({
    children,
    onPress,
    accessibilityRole,
    accessibilityLabel,
  }: {
    readonly children?: ReactNode;
    readonly onPress?: () => void;
    readonly accessibilityRole?: string;
    readonly accessibilityLabel?: string;
  }) => (
    <button role={accessibilityRole} aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
  View: ({
    children,
    accessibilityRole,
    onLayout,
  }: {
    readonly children?: ReactNode;
    readonly accessibilityRole?: string;
    readonly onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }) => {
    if (accessibilityRole === "tablist" && onLayout) state.lastTrackLayout = onLayout;
    return <div role={accessibilityRole}>{children}</div>;
  },
}));
vi.mock("react-native-reanimated", () => ({
  default: {
    View: ({ style }: { readonly style?: unknown }) => {
      const merged = Array.isArray(style)
        ? Object.assign({}, ...style.filter(Boolean))
        : (style as Record<string, unknown> | undefined);
      state.lastIndicatorStyle = merged ?? null;
      return <div data-testid="dock-indicator" />;
    },
  },
  useAnimatedStyle: (fn: () => object) => fn(),
  useSharedValue: (initial: number) => {
    const [shared] = useState(() => {
      const valueHolder = {
        value: initial,
        set(next: number | { readonly __springTarget: number }) {
          if (typeof next === "object" && next !== null && "__springTarget" in next) {
            state.springTargets.push(next.__springTarget);
            valueHolder.value = next.__springTarget;
            return;
          }
          state.setCalls.push(next);
          valueHolder.value = next;
        },
      };
      return valueHolder;
    });
    return shared;
  },
  withSpring: (target: number) => ({ __springTarget: target }),
}));
vi.mock("../../../components/ui/AppSymbol", () => ({
  SymbolView: () => null,
}));
vi.mock("../../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({ colorScheme: "light", colors: {} }),
}));
vi.mock("../../../lib/appState", () => ({
  useReduceMotionEnabled: () => state.reduceMotion,
}));
vi.mock("../../../state/workspace", () => ({
  useWorkspaceConnectionState: () => ({ hasReadyEnvironment: true }),
}));
vi.mock("../../keyboard/useSoftKeyboardShowing", () => ({
  useSoftKeyboardShowing: () => false,
}));
vi.mock("../../layout/workspace/navigation-tabs", () => ({
  useEnabledNavigationTabs: () => state.enabledTabs,
}));
vi.mock("../../layout/workspace/WorkspaceTabsContext", () => ({
  useWorkspaceTabsSelector: (
    select: (current: { readonly selectedTab: NavigationTab }) => unknown,
  ) => select({ selectedTab: state.selectedTab }),
}));
vi.mock("../../layout/workspace/AndroidWorkspaceTabsProvider", () => ({
  useAndroidWorkspaceRoot: () => ({
    key: "root",
    settingsOpen: state.settingsOpen,
    settingsRoute: undefined,
    settingsPage: null,
  }),
}));

import { AndroidHomeDock } from "./AndroidHomeDock.android";

function resetState(
  overrides: Partial<{
    isRTL: boolean;
    selectedTab: NavigationTab;
    enabledTabs: readonly NavigationTab[];
    settingsOpen: boolean;
  }> = {},
) {
  state.isRTL = overrides.isRTL ?? false;
  state.selectedTab = overrides.selectedTab ?? "threads";
  state.enabledTabs = overrides.enabledTabs ?? ["threads", "pullRequests", "issues"];
  state.settingsOpen = overrides.settingsOpen ?? false;
  state.reduceMotion = false;
  state.springTargets = [];
  state.setCalls = [];
  state.lastTrackLayout = null;
  state.lastIndicatorStyle = null;
}

it("springs retained docks across Chats, Pull requests, Issues, and Settings switches", async () => {
  resetState({ selectedTab: "threads", settingsOpen: false });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

  const renderAll = (settingsVisible: boolean) =>
    act(async () =>
      root.render(
        <>
          <AndroidHomeDock
            selectedTab="threads"
            bottom={0}
            onSelectTab={vi.fn()}
            onNewThread={vi.fn()}
          />
          <AndroidHomeDock
            selectedTab="pullRequests"
            bottom={0}
            onSelectTab={vi.fn()}
            onNewThread={vi.fn()}
          />
          <AndroidHomeDock
            selectedTab="issues"
            bottom={0}
            onSelectTab={vi.fn()}
            onNewThread={vi.fn()}
          />
          <AndroidHomeDock
            selectedTab="settings"
            bottom={0}
            hidden={!settingsVisible}
            onSelectTab={vi.fn()}
            onNewThread={vi.fn()}
          />
        </>,
      ),
    );

  // Start on Chats (index 0).
  await renderAll(false);
  state.springTargets = [];
  state.setCalls = [];

  // Switch to Pull requests (index 1).
  state.selectedTab = "pullRequests";
  await renderAll(false);
  expect(state.setCalls).toContain(0);
  expect(state.springTargets).toEqual([1]);

  // Switch to Issues (index 2).
  state.springTargets = [];
  state.setCalls = [];
  state.selectedTab = "issues";
  await renderAll(false);
  expect(state.setCalls).toContain(1);
  expect(state.springTargets).toEqual([2]);

  // Switch to Settings (index 3; Home docks remain mounted underneath).
  state.springTargets = [];
  state.setCalls = [];
  state.settingsOpen = true;
  await renderAll(true);
  expect(state.setCalls).toContain(2);
  expect(state.springTargets).toEqual([3]);

  // Return directly to Chats (index 0): retained Chats dock snaps to Settings (3) and springs to 0.
  state.springTargets = [];
  state.setCalls = [];
  state.settingsOpen = false;
  state.selectedTab = "threads";
  await renderAll(false);
  expect(state.setCalls).toContain(3);
  expect(state.springTargets).toEqual([0]);
});

it("uses logical start and negative translateX for the sliding indicator in RTL", async () => {
  resetState({ isRTL: true, settingsOpen: true });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

  await act(async () =>
    root.render(
      <AndroidHomeDock
        selectedTab="settings"
        bottom={0}
        onSelectTab={vi.fn()}
        onNewThread={vi.fn()}
      />,
    ),
  );
  await act(async () => state.lastTrackLayout?.({ nativeEvent: { layout: { width: 304 } } }));

  expect(state.lastIndicatorStyle).not.toBeNull();
  expect(state.lastIndicatorStyle?.start).toBe(4);
  expect(state.lastIndicatorStyle?.left).toBeUndefined();
  expect(state.lastIndicatorStyle?.transform).toEqual([{ translateX: -222 }]);
});
