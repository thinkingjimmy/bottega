import type { ParamListBase, StackNavigationState } from "@react-navigation/native";
import { act, createContext, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Stack as NativeStack } from "react-native-screens";
import { expect, it, vi } from "vite-plus/test";

type ScreenProps = ComponentProps<typeof NativeStack.Screen>;
const screens = vi.hoisted(() => new Map<string, ScreenProps>());

vi.mock("react-native", () => ({
  StyleSheet: { flatten: (style: unknown) => style },
  View: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("react-native-screens", () => ({
  Stack: {
    Host: ({ children }: { children?: ReactNode }) => children,
    Screen: (props: ScreenProps) => {
      screens.set(props.screenKey, props);
      return null;
    },
  },
}));
vi.mock("@react-navigation/native", () => ({
  NavigationContext: createContext(undefined),
  NavigationRouteContext: createContext(undefined),
  usePreventRemoveContext: () => ({ preventedRoutes: {} }),
}));
vi.mock("@react-navigation/native-stack", () => ({ NativeStackView: () => null }));
vi.mock("./V5StackHeader.ios", () => ({ V5StackHeader: () => null }));
vi.mock("./NativeColumnContent.ios", () => ({ NativeColumnContent: () => null }));
vi.mock("./NativeScrollViewMarker", () => ({
  NativeScrollEdgeEffectsContext: createContext(undefined),
}));

import { V5CardStackView, type V5StackViewProps } from "./createV5StackNavigator.ios";
import { NativeWorkspaceTabActivityContext } from "./v5-workspace-context";
// bottega: Exercise the dock with the same card events and route changes it receives on iPhone.
import { useIosWorkspaceDockVisibility } from "../features/apps/workspace/useIosWorkspaceDockVisibility";

const home = { key: "home", name: "Home" };
const thread = { key: "thread", name: "Thread" };

function fire(
  key: string,
  event: "onWillAppear" | "onDidAppear" | "onWillDisappear" | "onDidDisappear",
) {
  const handler = screens.get(key)?.[event] as (() => void) | undefined;
  if (!handler) throw new Error(`No ${event} for ${key}`);
  act(() => handler());
}

function renderThreadStack(tabActive?: boolean) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  screens.clear();
  let state: StackNavigationState<ParamListBase> = {
    key: "stack",
    type: "stack",
    stale: false,
    index: 1,
    routeNames: ["Home", "Thread"],
    routes: [home, thread],
    preloadedRoutes: [],
  };
  const navigation = { getState: () => state, emit: vi.fn(), dispatch: vi.fn() };
  const descriptor = (route: typeof home) => ({
    route,
    navigation,
    options: {},
    render: () => null,
  });
  const onRootVisibilityChange = vi.fn();
  const onNativePopChange = vi.fn();
  function Workspace() {
    const dock = useIosWorkspaceDockVisibility(state.routes[1]?.key, true);
    return (
      <>
        {dock.hidden ? null : <nav />}
        <V5CardStackView
          {...({
            state,
            navigation,
            descriptors: { home: descriptor(home), thread: descriptor(thread) },
            describe: () => descriptor(home),
          } as unknown as V5StackViewProps)}
          onRootVisibilityChange={(visible, phase) => {
            onRootVisibilityChange(visible);
            dock.onRootVisibilityChange(visible, phase);
          }}
          onNativePopChange={onNativePopChange}
        />
      </>
    );
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  const activity =
    tabActive === undefined ? null : { active: tabActive, isActive: () => tabActive };
  const render = () =>
    act(() =>
      root.render(
        <NativeWorkspaceTabActivityContext value={activity}>
          <Workspace />
        </NativeWorkspaceTabActivityContext>,
      ),
    );
  render();
  return {
    onRootVisibilityChange,
    onNativePopChange,
    dockVisible: () => host.querySelector("nav") !== null,
    setThreadOpen: (open: boolean) => {
      state = { ...state, routes: open ? [home, thread] : [home], index: open ? 1 : 0 };
      render();
    },
    [Symbol.dispose]() {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}

it("forgets native Back when a full-screen presentation covers the top card", () => {
  using stack = renderThreadStack();

  // A presentation covers the thread: nothing in the stack appears beneath it.
  fire("thread", "onWillDisappear");
  fire("thread", "onDidDisappear");
  expect(stack.onNativePopChange).toHaveBeenLastCalledWith(null);

  // Native Back reveals Home, so the thread stays the card being popped.
  fire("thread", "onWillDisappear");
  fire("home", "onWillAppear");
  fire("thread", "onDidDisappear");
  expect(stack.onNativePopChange).toHaveBeenLastCalledWith("thread");
});

it("keeps the home dock hidden through a cancelled swipe and reveals it on a completed return", () => {
  using stack = renderThreadStack(true);

  // A deep link can put Home through appearance before the thread arrives.
  fire("home", "onWillAppear");
  expect(stack.dockVisible()).toBe(false);
  fire("home", "onDidAppear");
  fire("thread", "onWillAppear");
  fire("thread", "onDidAppear");

  fire("thread", "onWillDisappear");
  fire("home", "onWillAppear");
  expect(stack.dockVisible()).toBe(false);
  fire("home", "onWillDisappear");
  fire("thread", "onDidAppear");
  expect(stack.dockVisible()).toBe(false);

  fire("thread", "onWillDisappear");
  fire("home", "onWillAppear");
  fire("home", "onDidAppear");
  stack.setThreadOpen(false);
  expect(stack.dockVisible()).toBe(true);
});

it("waits for Home to finish appearing when the router pops the thread first", () => {
  using stack = renderThreadStack(true);
  fire("thread", "onDidAppear");
  stack.setThreadOpen(false);
  expect(stack.dockVisible()).toBe(false);
  fire("home", "onWillAppear");
  expect(stack.dockVisible()).toBe(false);
  fire("home", "onDidAppear");
  expect(stack.dockVisible()).toBe(true);

  // Switching root tabs should keep the dock available. A new detail hides it immediately.
  fire("home", "onWillDisappear");
  expect(stack.dockVisible()).toBe(true);
  stack.setThreadOpen(true);
  expect(stack.dockVisible()).toBe(false);
});

it("ignores card events from an inactive workspace tab", () => {
  using stack = renderThreadStack(false);

  fire("home", "onWillAppear");
  fire("home", "onDidAppear");
  fire("thread", "onWillDisappear");
  expect(stack.onRootVisibilityChange).not.toHaveBeenCalled();
  expect(stack.onNativePopChange).not.toHaveBeenCalled();
});
