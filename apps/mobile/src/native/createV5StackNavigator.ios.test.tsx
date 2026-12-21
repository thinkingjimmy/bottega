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
import { createDeferredNavigation } from "../features/layout/deferred-navigation";

const home = { key: "home", name: "Home" };
const thread = { key: "thread", name: "Thread" };
const other = { key: "other", name: "Thread" };

function fire(
  key: string,
  event:
    | "onWillAppear"
    | "onDidAppear"
    | "onWillDisappear"
    | "onDidDisappear"
    | "onDismiss"
    | "onNativeDismiss",
) {
  // Dismissal handlers take the screen key; the appearance handlers ignore it.
  const handler = screens.get(key)?.[event] as ((screenKey: string) => void) | undefined;
  if (!handler) throw new Error(`No ${event} for ${key}`);
  act(() => handler(key));
}

function renderThreadStack(tabActive?: boolean, followNativePop?: (key: string | null) => void) {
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
  const onNativePopChange = vi.fn(followNativePop);
  function Workspace() {
    const dock = useIosWorkspaceDockVisibility(state.routes[1]?.key, true);
    return (
      <>
        {dock.hidden ? null : <nav />}
        <V5CardStackView
          {...({
            state,
            navigation,
            descriptors: Object.fromEntries(
              state.routes.map((route) => [route.key, descriptor(route)]),
            ),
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
    navigation,
    onRootVisibilityChange,
    onNativePopChange,
    dockVisible: () => host.querySelector("nav") !== null,
    setThreadOpen: (open: boolean) => {
      state = { ...state, routes: open ? [home, thread] : [home], index: open ? 1 : 0 };
      render();
    },
    /** Renders the stack after the router moves to `routes`. */
    showRoutes(routes: (typeof home)[]) {
      state = { ...state, index: routes.length - 1, routes };
      render();
    },
    unmount: () => act(() => root.unmount()),
    [Symbol.dispose]() {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}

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

// regression: #59101 a thread tapped while native Back popped a card opened alone, with no Back
it("opens a thread selected during native Back only after UIKit removes the popped card", async () => {
  const selection = createDeferredNavigation();
  using stack = renderThreadStack(undefined, (key) => selection.hold(key !== null));
  const log: string[] = [];
  stack.navigation.dispatch.mockImplementation((action: { type: string; source?: string }) =>
    log.push(`${action.type} ${action.source}`),
  );

  fire("thread", "onWillDisappear");
  fire("home", "onWillAppear");
  selection.run(() => log.push("select other"));
  // UIKit already removed the card, so committing the selection now would drop Home instead.
  expect(log).toEqual([]);

  fire("thread", "onNativeDismiss");
  expect(log).toEqual(["POP thread"]);
  await Promise.resolve();
  expect(log).toEqual(["POP thread", "select other"]);

  screens.clear();
  stack.showRoutes([home, other]);
  expect([...screens.keys()]).toEqual(["home", "other"]);
  expect(screens.get("other")?.activityMode).toBe("attached");
});

// A held selection waits for the pop's end, also when no native dismissal reports it.
it.each<[string, (stack: ReturnType<typeof renderThreadStack>) => void]>([
  [
    "the router drops the card before UIKit removes it",
    (stack) => {
      stack.showRoutes([home]);
      fire("thread", "onDismiss");
    },
  ],
  ["the stack unmounts", (stack) => stack.unmount()],
])("reports the end of a native Back pop when %s", (_, end) => {
  using stack = renderThreadStack();
  fire("thread", "onWillDisappear");
  fire("home", "onWillAppear");
  expect(stack.onNativePopChange).toHaveBeenLastCalledWith("thread");

  end(stack);
  expect(stack.onNativePopChange).toHaveBeenLastCalledWith(null);
});
