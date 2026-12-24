/**
 * [INPUT]: AndroidHomeDock rendered with retained workspace navigation states, RTL directions, and saved sharedSlotTab preferences.
 * [OUTPUT]: Coverage for retained dock sliding springs across Chats/Space/Track/Settings, RTL placement, remembered Track navigation, and Space Create.
 * [POS]: Guards AndroidHomeDock indicator transitions and fixed four-tab behavior through the real useHomeDockSlots hook.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { NavigationTab, SharedSlotTab } from "../../layout/workspace/navigation-tab-order";
import { registerSpaceCreateHandler } from "../space/spaceCreateTrigger";

const state = vi.hoisted(() => ({
  isRTL: false,
  selectedTab: "threads" as NavigationTab,
  enabledTabs: ["threads", "pullRequests", "issues"] as readonly NavigationTab[],
  rememberedTrackTab: undefined as SharedSlotTab | undefined,
  settingsOpen: false,
  reduceMotion: false,
  springTargets: [] as number[],
  setCalls: [] as number[],
  lastTrackLayout: null as ((event: { nativeEvent: { layout: { width: number } } }) => void) | null,
  lastIndicatorStyle: null as Record<string, unknown> | null,
}));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => AsyncResult.success({ sharedSlotTab: state.rememberedTrackTab }),
}));
vi.mock("../../../state/preferences", () => ({
  mobilePreferencesAtom: {},
}));
vi.mock("./AndroidLiquidGlass", () => ({
  AndroidLiquidGlassBackdropHost: ({ children }: { readonly children?: ReactNode }) => (
    <div>{children}</div>
  ),
  AndroidLiquidGlassCapsule: ({ children }: { readonly children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }),
}));
vi.mock("react-native", () => ({
  I18nManager: {
    get isRTL() {
      return state.isRTL;
    },
  },
  Platform: { OS: "android", Version: 35 },
  StyleSheet: {
    absoluteFill: {},
    hairlineWidth: 1,
    create: <T extends Record<string, unknown>>(styles: T) => styles,
  },
  Pressable: ({
    children,
    onPress,
    accessibilityRole,
    accessibilityLabel,
    accessibilityState,
    testID,
  }: {
    readonly children?: ReactNode;
    readonly onPress?: () => void;
    readonly accessibilityRole?: string;
    readonly accessibilityLabel?: string;
    readonly accessibilityState?: { readonly selected?: boolean; readonly disabled?: boolean };
    readonly testID?: string;
  }) => (
    <button
      data-testid={testID}
      role={accessibilityRole}
      aria-label={accessibilityLabel}
      aria-selected={accessibilityState?.selected}
      onClick={onPress}
    >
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
    View: ({ style, children }: { readonly style?: unknown; readonly children?: ReactNode }) => {
      const merged = Array.isArray(style)
        ? Object.assign({}, ...style.filter(Boolean))
        : (style as Record<string, unknown> | undefined);
      if (merged && "start" in merged) {
        state.lastIndicatorStyle = merged;
      }
      return <div data-testid="dock-indicator">{children}</div>;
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
    rememberedTrackTab: SharedSlotTab | undefined;
    settingsOpen: boolean;
  }> = {},
) {
  state.isRTL = overrides.isRTL ?? false;
  state.selectedTab = overrides.selectedTab ?? "threads";
  state.enabledTabs = overrides.enabledTabs ?? ["threads", "pullRequests", "issues"];
  state.rememberedTrackTab = overrides.rememberedTrackTab;
  state.settingsOpen = overrides.settingsOpen ?? false;
  state.reduceMotion = false;
  state.springTargets = [];
  state.setCalls = [];
  state.lastTrackLayout = null;
  state.lastIndicatorStyle = null;
}

it("springs retained docks across Chats, Space, Track (PRs/Issues), and Settings without jumping between PRs and Issues", async () => {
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
            selectedTab="space"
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

  // Switch to Space (index 1).
  state.selectedTab = "space";
  await renderAll(false);
  expect(state.setCalls).toContain(0);
  expect(state.springTargets).toEqual([1]);

  // Switch to Pull requests under Track (index 2).
  state.springTargets = [];
  state.setCalls = [];
  state.selectedTab = "pullRequests";
  await renderAll(false);
  expect(state.setCalls).toContain(1);
  expect(state.springTargets).toEqual([2]);

  // Switch from Pull requests to Issues via header capsule: stays on Track (index 2).
  state.springTargets = [];
  state.setCalls = [];
  state.selectedTab = "issues";
  await renderAll(false);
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

it("reads saved sharedSlotTab through useHomeDockSlots and ignores re-tapping Track while active", async () => {
  resetState({
    selectedTab: "threads",
    rememberedTrackTab: "issues",
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const onSelectTab = vi.fn();

  await act(async () =>
    root.render(
      <AndroidHomeDock
        selectedTab="threads"
        bottom={0}
        onSelectTab={onSelectTab}
        onNewThread={vi.fn()}
      />,
    ),
  );

  const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  expect(tabs.map((tab) => tab.getAttribute("data-testid"))).toEqual([
    "android-home-chats",
    "android-home-space",
    "android-home-track",
    "android-home-settings",
  ]);

  await act(async () => {
    tabs[2]!.click();
  });
  expect(onSelectTab).toHaveBeenCalledWith("issues");

  // Re-tapping Track while Pull requests is active (even with remembered Issues) stays a no-op.
  onSelectTab.mockClear();
  state.selectedTab = "pullRequests";
  await act(async () =>
    root.render(
      <AndroidHomeDock
        selectedTab="pullRequests"
        bottom={0}
        onSelectTab={onSelectTab}
        onNewThread={vi.fn()}
      />,
    ),
  );
  const trackTab = host.querySelector<HTMLButtonElement>('[data-testid="android-home-track"]');
  await act(async () => {
    trackTab!.click();
  });
  expect(onSelectTab).not.toHaveBeenCalled();
});

it("turns the trailing dock button into Space Create and highlights fixed Slot 2 Space when active", async () => {
  resetState({ selectedTab: "space" });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const onNewThread = vi.fn();
  const openCreate = vi.fn();
  const unregister = registerSpaceCreateHandler(openCreate);
  using _unregister = { [Symbol.dispose]: () => unregister() };

  await act(async () =>
    root.render(
      <AndroidHomeDock
        selectedTab="space"
        bottom={0}
        canCompose={false}
        onSelectTab={vi.fn()}
        onNewThread={onNewThread}
      />,
    ),
  );
  await act(async () => state.lastTrackLayout?.({ nativeEvent: { layout: { width: 304 } } }));

  const spaceTab = host.querySelector<HTMLButtonElement>('[data-testid="android-home-space"]');
  expect(spaceTab?.getAttribute("aria-selected")).toBe("true");
  expect(state.lastIndicatorStyle?.transform).toEqual([{ translateX: 74 }]);

  const createButton = host.querySelector<HTMLButtonElement>('[data-testid="space-home-create"]');
  expect(createButton).not.toBeNull();
  expect(createButton?.getAttribute("aria-label")).toBe("Create");
  expect(host.querySelector('[data-testid="thread-home-new-thread"]')).toBeNull();

  await act(async () => {
    createButton!.click();
  });
  expect(openCreate).toHaveBeenCalledOnce();
  expect(onNewThread).not.toHaveBeenCalled();

  // After Space unregisters its active create handler, pressing Create is a safe no-op.
  unregister();
  await act(async () => {
    createButton!.click();
  });
  expect(openCreate).toHaveBeenCalledOnce();
});
