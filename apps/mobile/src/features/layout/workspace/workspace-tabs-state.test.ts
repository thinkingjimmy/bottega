import { describe, expect, it, vi } from "vite-plus/test";
import { act, createElement, createContext, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { WorkspaceRootScreen } from "./WorkspaceRootScreen.android";
import {
  initialWorkspaceTabsState,
  workspaceTabsReducer,
  // bottega: Check Space single-page column behavior alongside tab reducer tests.
  workspaceUsesColumns,
  type WorkspaceTab,
  type WorkspaceTabsAction,
  type WorkspaceTabsState,
} from "./workspace-tabs-state";

describe("workspace root navigation", () => {
  it("retains separate queries and positions across tabs, and cancels only the current search", () => {
    let state = initialWorkspaceTabsState();
    state = workspaceTabsReducer(state, { type: "scroll", tab: "threads", offset: 640 });
    state = workspaceTabsReducer(state, { type: "search" });
    state = workspaceTabsReducer(state, { type: "query", query: "keyboard" });
    state = workspaceTabsReducer(state, { type: "scroll", tab: "threads", offset: 160 });
    state = workspaceTabsReducer(state, { type: "expand" });
    state = workspaceTabsReducer(state, { type: "select", tab: "pullRequests" });
    expect(state.tabs.pullRequests.query).toBe("");
    state = workspaceTabsReducer(state, { type: "scroll", tab: "pullRequests", offset: 240 });
    state = workspaceTabsReducer(state, { type: "search" });
    state = workspaceTabsReducer(state, { type: "query", query: "navigation" });
    state = workspaceTabsReducer(state, { type: "select", tab: "threads" });
    expect(state.tabs.threads).toMatchObject({
      query: "keyboard",
      scrollOffset: 160,
      searchMode: "expanded",
    });
    state = workspaceTabsReducer(state, { type: "cancel" });
    expect(state.tabs.threads).toMatchObject({
      query: "",
      scrollOffset: 640,
      searchMode: "resting",
    });
    expect(state.tabs.pullRequests).toMatchObject({
      query: "navigation",
      scrollOffset: 240,
      searchMode: "active",
    });
  });
});

const mocks = vi.hoisted(() => ({
  split: false,
  floating: false,
  paneRole: "screen" as "screen" | "sidebar",
  enabledTabs: ["threads", "pullRequests"] as readonly string[],
  state: undefined as WorkspaceTabsState | undefined,
  // bottega: Capture workspace tab dispatches from AndroidSpacePane search Back handling.
  dispatched: [] as WorkspaceTabsAction[],
  openWorkspaceTab: (_tab: string) => {},
  backListeners: new Set<() => boolean>(),
}));

vi.mock("../../settings/appearance/AppearancePreferencesProvider", () => ({
  useAndroidFloatingTabs: () => mocks.floating,
}));
vi.mock("react-native", () => ({
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      mocks.backListeners.add(listener);
      return { remove: () => mocks.backListeners.delete(listener) };
    },
  },
  Keyboard: { dismiss: () => undefined },
  StyleSheet: { absoluteFill: {}, create: <T>(styles: T) => styles },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  View: ({ children }: { children: ReactNode }) => createElement("div", null, children),
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaInsetsContext: createContext({ top: 0, right: 0, bottom: 24, left: 0 }),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}));
vi.mock("../AdaptiveWorkspaceLayout", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    layout: { usesSplitView: mocks.split },
    startNewTask: () => undefined,
  }),
}));
// bottega: Provide useNavigation and useNavigationState for AndroidSpacePane and AndroidWorkspaceSidebar.
vi.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({ navigate: () => undefined }),
  useNavigationState: () => null,
}));
vi.mock("../adaptive-workspace-context", () => ({
  useAdaptiveWorkspaceLayout: () => ({
    openWorkspaceTab: mocks.openWorkspaceTab,
    revealPrimarySidebar: () => undefined,
  }),
}));
vi.mock("./navigation-tabs", () => ({
  useEnabledNavigationTabs: () => mocks.enabledTabs,
}));
vi.mock("./WorkspaceTabsContext", () => ({
  WorkspaceTabsContext: createContext(null),
  // bottega: Route mock dispatches through workspaceTabsReducer so AndroidSpacePane search Back updates state.
  useWorkspaceTabs: () => ({
    state: mocks.state,
    dispatch: (action: WorkspaceTabsAction) => {
      mocks.dispatched.push(action);
      if (mocks.state) mocks.state = workspaceTabsReducer(mocks.state, action);
    },
  }),
  useWorkspaceTabControls: () => ({
    dispatch: (action: WorkspaceTabsAction) => {
      mocks.dispatched.push(action);
      if (mocks.state) mocks.state = workspaceTabsReducer(mocks.state, action);
    },
  }),
  useWorkspaceTabsSelector: <A>(select: (state: WorkspaceTabsState) => A) =>
    mocks.state ? select(mocks.state) : undefined,
}));
vi.mock("./WorkspaceExtraTab", () => ({
  WorkspaceExtraTab: () => null,
}));
vi.mock("../../../native/StackHeader", () => ({ NativeStackScreenOptions: () => null }));
vi.mock("../../../components/ui/AppBar", () => ({ AppBar: () => null }));
vi.mock("../WorkspaceEmptyDetail", () => ({ WorkspaceEmptyDetail: () => null }));
vi.mock("../../../components/ui/ScreenContent", () => ({
  ScreenContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
}));
vi.mock("../../../components/ui/useAndroidControlSizing", () => ({
  useAndroidControlSizing: () => ({ fabClearance: 64, scale: 1, fabSize: 56 }),
}));
// bottega: The workspace owns tab state while the projects home owns its data.
vi.mock("../../apps/WorkspaceProjects", () => ({
  WorkspaceProjects: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../home/HomeRouteScreen", () => ({ HomeRouteScreen: () => null }));
vi.mock("../../pull-requests/PullRequestFilterMenuContext", () => ({
  PullRequestFilterMenuProvider: ({ children }: { children: ReactNode }) =>
    createElement("div", null, children),
}));
// bottega: Keep AndroidSpacePane live so its Back listener coordinates with WorkspaceRootScreen.
vi.mock("../../apps/space/SpaceScreen", () => ({
  SpaceScreen: ({ sidebar }: { sidebar?: boolean }) =>
    createElement("div", { "data-testid": sidebar ? "space-sidebar" : "space-screen" }),
}));
vi.mock("../../apps/workspace/AndroidSpaceDetailPane.android", () => ({
  AndroidSpaceDetailPane: () => createElement("div", { "data-testid": "space-split-preview" }),
}));
// bottega: Stub SwipeBackSnoozeFallbackHost when rendering WorkspaceRootScreen.android in jsdom tests.
vi.mock("../../apps/workspace/SwipeBackSnoozeFallbackHost", () => ({
  SwipeBackSnoozeFallbackHost: () => null,
}));
vi.mock("../../apps/workspace/AndroidHomeDockPane", () => ({
  AndroidHomeDockPane: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../home/WorkspaceConnectionTitle", () => ({ WorkspaceConnectionTitle: () => null }));
vi.mock("./SharedSlotTitle", () => ({ SharedSlotTitle: () => null }));
vi.mock("../../settings/settings-navigation", () => ({ openSettings: () => undefined }));
vi.mock("../../pull-requests/PullRequestsScreen", () => ({ PullRequestsScreen: () => null }));
vi.mock("../../pull-requests/pullRequestSelection", () => ({
  selectedPullRequestKey: () => null,
}));
vi.mock("../../issues/IssuesScreen", () => ({ IssuesScreen: () => null }));
vi.mock("../../issues/issueParams", () => ({ selectedIssueKey: () => null }));
vi.mock("./ListSearchToolbar.android", () => ({ ListSearchToolbar: () => null }));
vi.mock("./AndroidWorkspaceNavigation", () => ({
  AndroidWorkspaceNavigation: () => null,
  FloatingWorkspaceTabs: () => null,
}));
vi.mock("./WorkspaceNoTabs", () => ({
  WorkspaceNoTabs: () => createElement("div", { "data-testid": "workspace-no-tabs" }),
}));
vi.mock("./WorkspaceThreadSidebar", () => ({ WorkspaceThreadSidebar: () => null }));
vi.mock("../../../components/ui/Pane", () => ({ usePaneRole: () => mocks.paneRole }));
vi.mock("../../../components/ui/WorkspaceAppBar.android", () => ({
  WorkspaceAppBarScope: ({ children }: { children: ReactNode }) => children,
  // bottega: Stub WorkspaceAppBar when AndroidSpacePane renders its drill-down header.
  WorkspaceAppBar: () => null,
}));

function setup(split: boolean, floating: boolean, state: WorkspaceTabsState) {
  mocks.split = split;
  mocks.floating = floating;
  mocks.paneRole = "screen";
  mocks.enabledTabs = ["threads", "pullRequests"];
  mocks.state = state;
  // bottega: Reset captured workspace tab actions between tests.
  mocks.dispatched = [];
  mocks.openWorkspaceTab = () => undefined;
  mocks.backListeners.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  return { [Symbol.dispose]: () => vi.unstubAllGlobals() };
}

function selected(tab: WorkspaceTab) {
  return workspaceTabsReducer(initialWorkspaceTabsState(), { type: "select", tab });
}

/** Android calls the newest listener first and stops at the first that handles Back. */
function pressBack() {
  return [...mocks.backListeners].reverse().some((listener) => listener());
}

it("Back from the Pulls tab returns to Threads instead of leaving the app", async () => {
  using _actEnvironment = setup(false, false, selected("pullRequests"));
  const opened: string[] = [];
  mocks.openWorkspaceTab = (tab) => opened.push(tab);
  const root = createRoot(document.createElement("div"));
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  await act(async () => root.render(createElement(WorkspaceRootScreen)));

  expect(pressBack()).toBe(true);
  expect(opened).toEqual(["threads"]);
});

// bottega: Verify Space uses split columns on wide displays and closes retained search before returning to Threads on Android Back.
it("Back from Space closes retained search across tab switches before returning to Threads", async () => {
  expect(workspaceUsesColumns("space")).toBe(true);
  expect(workspaceUsesColumns("space", true)).toBe(true);

  const spaceWithSearch = workspaceTabsReducer(selected("space"), { type: "search", tab: "space" });
  using _actEnvironment = setup(false, false, spaceWithSearch);
  const opened: string[] = [];
  mocks.openWorkspaceTab = (tab) => opened.push(tab);
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const render = () => act(async () => root.render(createElement(WorkspaceRootScreen)));

  await render();
  // Leave Space for Threads while Space search stays open, then return to Space.
  mocks.state = workspaceTabsReducer(mocks.state!, { type: "select", tab: "threads" });
  await render();
  mocks.state = workspaceTabsReducer(mocks.state!, { type: "select", tab: "space" });
  await render();

  // First Back closes Space search without switching to Threads.
  expect(pressBack()).toBe(true);
  expect(mocks.dispatched).toEqual([{ type: "cancel", tab: "space" }]);
  expect(opened).toEqual([]);

  // After search returns to resting, the next Back returns to Threads.
  await render();
  expect(pressBack()).toBe(true);
  expect(opened).toEqual(["threads"]);

  // In split view, Android's detail root mounts SpaceSplitPreviewPane beside the Space sidebar.
  mocks.split = true;
  mocks.state = selected("space");
  await render();
  expect(host.querySelector('[data-testid="space-split-preview"]')).not.toBeNull();
});

// bottega: Keep Android split Space sidebar mounted when every optional navigation tab is hidden.
it("keeps the Android split Space sidebar visible when optional navigation tabs are all disabled", async () => {
  using _actEnvironment = setup(true, false, selected("space"));
  mocks.paneRole = "sidebar";
  mocks.enabledTabs = [];
  const host = document.createElement("div");
  const root = createRoot(host);
  using _root = { [Symbol.dispose]: () => act(() => root.unmount()) };
  const render = () => act(async () => root.render(createElement(WorkspaceRootScreen)));

  await render();
  expect(host.querySelector('[data-testid="space-sidebar"]')).not.toBeNull();
  expect(host.querySelector('[data-testid="workspace-no-tabs"]')).toBeNull();

  // Disabled optional tabs still show WorkspaceNoTabs when selected.
  mocks.state = selected("threads");
  await render();
  expect(host.querySelector('[data-testid="workspace-no-tabs"]')).not.toBeNull();
});
