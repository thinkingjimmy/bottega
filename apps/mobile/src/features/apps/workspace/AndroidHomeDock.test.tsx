/**
 * [INPUT]: AndroidHomeDock rendered with retained workspace navigation states, RTL directions, and customizable slots.
 * [OUTPUT]: Coverage for retained dock sliding springs, RTL indicator placement, Slot 4 E2 switcher, and Slot 2/3 pure replacement.
 * [POS]: Guards AndroidHomeDock indicator transitions and long-press menu interactions.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/baseRoutes";
import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import { registerSpaceCreateHandler } from "../space/spaceCreateTrigger";
import {
  HOME_DOCK_SPACE_TARGET,
  resolveHomeDockSlots,
  resolveOverflowSwitcherOptions,
  resolveSlotReplaceOptions,
  type HomeDockDirectSlots,
  type HomeDockPinnedApp,
  type HomeDockSlotTarget,
} from "./homeDockSlots.logic";

const ENV_ID = "env-1" as EnvironmentId;
const PROJECT_ID = "proj-1" as ProjectId;

const BASE_PINNED: HomeDockPinnedApp = {
  key: `app:${ENV_ID}:${PROJECT_ID}:${BOTTEGA_BASE_APP_ID}:`,
  target: {
    kind: "app",
    environmentId: ENV_ID,
    projectId: PROJECT_ID,
    appId: BOTTEGA_BASE_APP_ID,
    label: "Base",
    appKind: "base",
  },
  name: "Base",
  subtitle: "bottega",
  appKind: "base",
  icon: "square.grid.2x2",
};

const state = vi.hoisted(() => ({
  isRTL: false,
  selectedTab: "threads" as NavigationTab,
  enabledTabs: ["threads", "pullRequests", "issues"] as readonly NavigationTab[],
  settingsOpen: false,
  reduceMotion: false,
  directSlots: undefined as HomeDockDirectSlots | undefined,
  overflowSelection: undefined as HomeDockSlotTarget | undefined,
  pinnedApps: [] as readonly HomeDockPinnedApp[],
  springTargets: [] as number[],
  setCalls: [] as number[],
  openedTargets: [] as unknown[],
  replacedSlots: [] as Array<{ slotIndex: 0 | 1; target: HomeDockSlotTarget }>,
  overflowSelected: [] as HomeDockSlotTarget[],
  lastTrackLayout: null as ((event: { nativeEvent: { layout: { width: number } } }) => void) | null,
  lastIndicatorStyle: null as Record<string, unknown> | null,
}));

vi.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Medium: "medium" },
  impactAsync: vi.fn().mockResolvedValue(undefined),
  selectionAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./AndroidLiquidGlass", () => ({
  AndroidLiquidGlassBackdropHost: ({ children }: { readonly children?: ReactNode }) => (
    <div>{children}</div>
  ),
  AndroidLiquidGlassCapsule: ({ children }: { readonly children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("../../../components/ui/OverlayPortal", () => ({
  OverlayPortal: ({ children }: { readonly children?: ReactNode }) => (
    <div data-testid="overlay-portal">{children}</div>
  ),
}));
vi.mock("../../../components/ui/GlassSurface", () => ({
  GlassSurface: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../lib/backHandler", () => ({
  useHardwareBack: () => undefined,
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
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  ScrollView: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
  Pressable: ({
    children,
    onPress,
    onLongPress,
    accessibilityRole,
    accessibilityLabel,
    accessibilityState,
    testID,
  }: {
    readonly children?: ReactNode;
    readonly onPress?: () => void;
    readonly onLongPress?: () => void;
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
      onContextMenu={(event) => {
        event.preventDefault();
        onLongPress?.();
      }}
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
vi.mock("react-native-reanimated", () => {
  const anim = {
    duration: () => anim,
    easing: () => anim,
    reduceMotion: () => anim,
    withInitialValues: () => anim,
  };
  return {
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
    Easing: {
      in: (fn: unknown) => fn,
      out: (fn: unknown) => fn,
      cubic: (value: number) => value,
    },
    FadeIn: anim,
    FadeOut: anim,
    ZoomIn: anim,
    ZoomOut: anim,
    ReduceMotion: { System: "system" },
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
  };
});
vi.mock("../../../components/ui/AppSymbol", () => ({
  SymbolView: () => null,
}));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: { readonly children?: ReactNode }) => <span>{children}</span>,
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
vi.mock("./useHomeDockSlots", () => ({
  useHomeDockMenuRefresh: () => {},
  useHomeDockSlots: (options: {
    readonly enabledTabs: readonly NavigationTab[];
    readonly selectedTab: NavigationTab | "settings";
    readonly settingsOpen: boolean;
    readonly onSelectTab: (
      tab: "threads" | "pullRequests" | "issues" | "space" | "settings",
    ) => void;
  }) => {
    const labels = {
      chats: "Chats",
      pullRequests: "Pull requests",
      issues: "Issues",
      settings: "Settings",
      base: "Base",
      space: "Space",
      apps: "Apps",
    };
    const dock = resolveHomeDockSlots({
      enabledTabs: options.enabledTabs,
      selectedTab: options.selectedTab,
      settingsOpen: options.settingsOpen,
      directSlots: state.directSlots,
      overflowSelection: state.overflowSelection,
      pinnedApps: state.pinnedApps,
      readyEnvironmentIds: state.pinnedApps.length > 0 ? new Set([ENV_ID]) : undefined,
      labels,
    });
    return {
      dock,
      overflowOptions: resolveOverflowSwitcherOptions({
        direct: dock.direct,
        remembered: dock.remembered,
        enabledTabs: options.enabledTabs,
        pinnedApps: state.pinnedApps,
        labels,
      }),
      getReplaceOptions: (slotIndex: 0 | 1) =>
        resolveSlotReplaceOptions({
          slotIndex,
          direct: dock.direct,
          enabledTabs: options.enabledTabs,
          pinnedApps: state.pinnedApps,
          labels,
        }),
      openTarget: (target: unknown) => {
        state.openedTargets.push(target);
        if (
          typeof target === "object" &&
          target !== null &&
          "kind" in target &&
          target.kind === "tab" &&
          "tab" in target
        ) {
          options.onSelectTab(
            target.tab as "threads" | "pullRequests" | "issues" | "space" | "settings",
          );
        }
      },
      replaceSlot: (slotIndex: 0 | 1, target: HomeDockSlotTarget) => {
        state.replacedSlots.push({ slotIndex, target });
      },
      selectOverflowOption: (target: HomeDockSlotTarget) => {
        state.overflowSelected.push(target);
      },
    };
  },
}));

import { AndroidHomeDock } from "./AndroidHomeDock.android";

function resetState(
  overrides: Partial<{
    isRTL: boolean;
    selectedTab: NavigationTab;
    enabledTabs: readonly NavigationTab[];
    settingsOpen: boolean;
    directSlots: HomeDockDirectSlots | undefined;
    overflowSelection: HomeDockSlotTarget | undefined;
    pinnedApps: readonly HomeDockPinnedApp[];
  }> = {},
) {
  state.isRTL = overrides.isRTL ?? false;
  state.selectedTab = overrides.selectedTab ?? "threads";
  state.enabledTabs = overrides.enabledTabs ?? ["threads", "pullRequests", "issues"];
  state.settingsOpen = overrides.settingsOpen ?? false;
  state.directSlots = overrides.directSlots;
  state.overflowSelection = overrides.overflowSelection;
  state.pinnedApps = overrides.pinnedApps ?? [];
  state.reduceMotion = false;
  state.springTargets = [];
  state.setCalls = [];
  state.openedTargets = [];
  state.replacedSlots = [];
  state.overflowSelected = [];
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

it("opens Slot 4 E2 switcher and Slot 2 pure replacement popover on long-press", async () => {
  resetState({
    selectedTab: "threads",
    pinnedApps: [BASE_PINNED],
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  using _globals = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };

  await act(async () =>
    root.render(
      <AndroidHomeDock
        selectedTab="threads"
        bottom={0}
        onSelectTab={vi.fn()}
        onNewThread={vi.fn()}
      />,
    ),
  );

  // Long-press Slot 4 -> opens E2 switcher with Space, Apps, pinned Base, and Settings.
  const slot4 = host.querySelector<HTMLButtonElement>('[data-testid="android-home-settings"]');
  expect(slot4).not.toBeNull();
  await act(async () => {
    slot4!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  expect(host.querySelector('[data-testid="home-dock-menu-item-tab:space"]')).not.toBeNull();
  expect(host.querySelector('[data-testid="home-dock-menu-item-screen:apps"]')).not.toBeNull();
  const baseMenuItem = host.querySelector<HTMLButtonElement>(
    `[data-testid="home-dock-menu-item-${BASE_PINNED.key}"]`,
  );
  expect(baseMenuItem).not.toBeNull();
  await act(async () => {
    baseMenuItem!.click();
  });
  expect(state.overflowSelected).toEqual([BASE_PINNED.target]);

  // Long-press Slot 2 (Pull requests) -> opens pure replacement menu excluding Slot 3 (Issues).
  const slot2 = host.querySelector<HTMLButtonElement>('[data-testid="android-home-pull-requests"]');
  expect(slot2).not.toBeNull();
  await act(async () => {
    slot2!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  expect(host.querySelector('[data-testid="home-dock-menu-item-tab:issues"]')).toBeNull();
  const baseReplaceItem = host.querySelector<HTMLButtonElement>(
    `[data-testid="home-dock-menu-item-${BASE_PINNED.key}"]`,
  );
  expect(baseReplaceItem).not.toBeNull();
  await act(async () => {
    baseReplaceItem!.click();
  });
  expect(state.replacedSlots).toEqual([{ slotIndex: 0, target: BASE_PINNED.target }]);
});

it("still opens Settings when Slot 4 holds fallback highlight for a displaced active tab", async () => {
  resetState({
    selectedTab: "pullRequests",
    directSlots: [BASE_PINNED.target, { kind: "tab", tab: "issues" }],
    pinnedApps: [BASE_PINNED],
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
        selectedTab="pullRequests"
        bottom={0}
        onSelectTab={onSelectTab}
        onNewThread={vi.fn()}
      />,
    ),
  );

  const slot4 = host.querySelector<HTMLButtonElement>('[data-testid="android-home-settings"]');
  expect(slot4).not.toBeNull();
  await act(async () => {
    slot4!.click();
  });
  expect(onSelectTab).toHaveBeenCalledWith("settings");
});

it("turns the trailing dock button into Space Create and highlights Space when active", async () => {
  resetState({
    selectedTab: "space",
    directSlots: [HOME_DOCK_SPACE_TARGET, { kind: "tab", tab: "issues" }],
  });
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
