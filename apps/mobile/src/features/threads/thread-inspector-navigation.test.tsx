/**
 * [INPUT]: A real stack router, mobile platform, and available inspector geometry.
 * [OUTPUT]: Regression coverage for opening previews without replacing the parent thread.
 * [POS]: Exercises the thread inspector's navigation and registration.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeModule from "node:module";
import * as React from "react";
import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";

const harness = vi.hoisted(() => ({
  dispatch: (_action: unknown) => {},
  getState: (): unknown => undefined,
  getRoute: (): unknown => undefined,
  inspectorSupported: true,
  android: process.env.T3_MOBILE_TEST_PLATFORM === "android",
}));

vi.mock("react-native", () => ({
  Platform: { OS: harness.android ? "android" : "ios" },
}));
vi.mock("../layout/adaptive-workspace-context", () => ({
  useWorkspacePaneState: () => ({ fileInspector: { supported: harness.inspectorSupported } }),
}));
vi.mock("@react-navigation/native", async () => {
  const { createRequire } = await import("node:module");
  const requireNavigation = createRequire(
    createRequire(import.meta.url).resolve("@react-navigation/native/package.json"),
  );
  return {
    StackActions: requireNavigation("@react-navigation/routers").StackActions,
    useNavigation: () => ({ dispatch: harness.dispatch, getState: harness.getState }),
    useRoute: () => harness.getRoute(),
  };
});

import {
  fileReturnToThread,
  useOpenThreadInspector,
  useReturnToThread,
  type PullRequestInspectorTarget,
} from "./thread-inspector-navigation";
import { useOpenLinkedThread, useOpenLinkedThreadRead } from "./useOpenLinkedThread";
// bottega: Exercise third-column pull request routing and one-shot drill-in anchor consumption.
import {
  openPullRequestAnchorFile,
  useOpenPullRequestInInspector,
} from "../apps/workspace/inspector/pullRequestInspector";

const requireNavigation = NodeModule.createRequire(
  NodeModule.createRequire(import.meta.url).resolve("@react-navigation/native/package.json"),
);
const { StackRouter, StackActions } = requireNavigation("@react-navigation/routers") as {
  StackRouter: typeof import("@react-navigation/native").StackRouter;
  StackActions: typeof import("@react-navigation/native").StackActions;
};

function setup(fromAgents: boolean, fullscreen = false, inspectorSupported = true) {
  harness.inspectorSupported = inspectorSupported;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const router = StackRouter({});
  const options = {
    routeNames: [
      "Home",
      "Thread",
      "ThreadFile",
      "ThreadAgents",
      "ThreadInspectorFullscreen",
      "LinkedThread",
      "ThreadReview",
      "GitConfirm",
      "PullRequest",
      "PullRequestFile",
    ],
    routeParamList: {},
    routeGetIdList: {},
  };
  let state = router.getInitialState(options);
  const dispatch = (action: Parameters<typeof router.getStateForAction>[1]) => {
    const next = router.getStateForAction(state, action, options);
    if (!next) throw new Error(`Rejected ${action.type}`);
    state = router.getRehydratedState(next, options);
  };
  harness.dispatch = (action) => dispatch(action as Parameters<typeof dispatch>[0]);
  harness.getState = () => state;
  harness.getRoute = () => state.routes.at(-1);
  const source = { environmentId: "remote-environment", threadId: "parent" };
  dispatch(StackActions.push("Thread", { ...source, prompt: "retained prompt" }));
  const parentKey = state.routes.at(-1)!.key;
  if (fullscreen)
    dispatch(StackActions.push("ThreadInspectorFullscreen", { ...source, threadId: "child" }));
  if (fromAgents)
    dispatch(
      StackActions.push("ThreadAgents", fullscreen ? { ...source, threadId: "child" } : source),
    );
  let openInspector: ReturnType<typeof useOpenThreadInspector>;
  let openLinkedThread: ReturnType<typeof useOpenLinkedThread>;
  let openLinkedThreadRead: ReturnType<typeof useOpenLinkedThreadRead>;
  let returnToThread: ReturnType<typeof useReturnToThread>;
  let openPullRequest: ReturnType<typeof useOpenPullRequestInInspector>;
  function Probe() {
    const open = useOpenThreadInspector();
    const openLinked = useOpenLinkedThread();
    const openLinkedRead = useOpenLinkedThreadRead();
    const returnTo = useReturnToThread();
    const openPr = useOpenPullRequestInInspector({ returnToMode: "git" });
    useLayoutEffect(() => {
      openInspector = open;
      openLinkedThread = openLinked;
      openLinkedThreadRead = openLinkedRead;
      returnToThread = returnTo;
      openPullRequest = openPr;
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const rerender = () => act(() => root.render(<Probe />));
  rerender();
  return {
    source,
    parentKey,
    dispatch,
    rerender,
    get state() {
      return state;
    },
    open(target: Parameters<typeof openInspector>[1], from = source) {
      let opened = false;
      act(() => {
        opened = openInspector(from, target);
      });
      return opened;
    },
    openLinked(threadId: string) {
      act(() => openLinkedThread({ environmentId: source.environmentId, threadId }));
    },
    openLinkedRead(...input: Parameters<typeof openLinkedThreadRead>) {
      act(() => openLinkedThreadRead(...input));
    },
    returnTo(thread: Parameters<typeof returnToThread>[0]) {
      act(() => returnToThread(thread));
    },
    openPullRequest(params: Parameters<typeof openPullRequest>[0]) {
      let opened = false;
      act(() => {
        opened = openPullRequest(params);
      });
      return opened;
    },
    [Symbol.dispose]() {
      act(() => root.unmount());
    },
  };
}

it("opens a subagent from the Agents sheet without replacing the parent thread", () => {
  using screen = setup(true);
  const inspector = {
    type: "thread",
    environmentId: screen.source.environmentId,
    threadId: "child",
  } as const;
  screen.open(inspector);
  expect(screen.state.routes.map((route) => route.name)).toEqual(["Home", "Thread"]);
  expect(screen.state.routes.at(-1)).toMatchObject({
    key: screen.parentKey,
    params: { ...screen.source, prompt: "retained prompt", inspector },
  });
  screen.dispatch(StackActions.push("ThreadInspectorFullscreen", inspector));
  screen.dispatch(StackActions.pop());
  expect(screen.state.routes.at(-1)).toMatchObject({
    key: screen.parentKey,
    params: { ...screen.source, inspector },
  });
});

it.each([true, false])(
  "opens a completion link using the platform inspector (column: %s)",
  (inspectorSupported) => {
    using screen = setup(false, false, inspectorSupported);
    screen.openLinked("child");
    if (!inspectorSupported) {
      expect(screen.state.routes.map((route) => route.name)).toEqual(["Home", "Thread", "Thread"]);
      expect(screen.state.routes.at(-1)?.params).toEqual({
        ...screen.source,
        threadId: "child",
      });
      return;
    }
    expect(screen.state.routes).toHaveLength(2);
    expect(screen.state.routes.at(-1)).toMatchObject({
      key: screen.parentKey,
      params: {
        ...screen.source,
        inspector: {
          type: "thread",
          environmentId: screen.source.environmentId,
          threadId: "child",
        },
      },
    });
  },
);

it.each(["main chat", "parent chat", "delegate"])(
  "returns from a file opened in the %s to the original chat in one action",
  (origin) => {
    using screen = setup(false);
    const child = { ...screen.source, threadId: "child" };
    if (origin !== "main chat") expect(screen.open({ type: "thread", ...child })).toBe(true);
    const thread = origin === "delegate" ? child : screen.source;
    const before = screen.state;
    const paths = origin === "delegate" ? [["docs"], ["docs", "README.md"]] : [["README.md"]];
    for (const path of paths) {
      screen.dispatch(StackActions.push("ThreadFile", { ...thread, path }));
    }
    const { action, revealInspector } = fileReturnToThread(screen.state, thread);
    expect(revealInspector).toBe(origin === "delegate");
    // The text-selection guard swallows POP, so Return to chat must not be one.
    expect(action.type).toBe("POP_TO");
    screen.dispatch(action);
    expect(screen.state.routes).toEqual(before.routes);
    expect(screen.state.index).toBe(before.index);
  },
);

it.each(["other environment", "maximized delegate"])(
  "keeps the existing return-to-chat behavior for a file from the %s",
  (origin) => {
    using screen = setup(false);
    const child = { ...screen.source, threadId: "child" };
    expect(screen.open({ type: "thread", ...child })).toBe(true);
    if (origin === "maximized delegate") {
      screen.dispatch(StackActions.push("ThreadInspectorFullscreen", child));
    }
    const thread = origin === "other environment" ? { ...child, environmentId: "other" } : child;
    const before = screen.state.routes;
    screen.dispatch(StackActions.push("ThreadFile", { ...thread, path: ["README.md"] }));
    screen.dispatch(fileReturnToThread(screen.state, thread).action);
    expect(screen.state.routes.slice(0, -1)).toEqual(before);
    expect(screen.state.routes.at(-1)).toMatchObject({ name: "Thread", params: thread });
  },
);

it.each([
  { inspectorSupported: true, fromAgents: false },
  { inspectorSupported: false, fromAgents: false },
])(
  "opens a linked environment's thread in the inspector where there is one ($inspectorSupported, from Agents $fromAgents)",
  ({ inspectorSupported, fromAgents }) => {
    using screen = setup(fromAgents, false, inspectorSupported);
    const thread = {
      environmentId: EnvironmentId.make("linked-vm"),
      threadId: ThreadId.make("there"),
    };
    const linked = { viaEnvironmentId: EnvironmentId.make("remote-environment"), label: "fs-17" };
    screen.openLinkedRead(thread, linked, "Fix the build", {
      source: screen.source,
    });
    if (inspectorSupported) {
      // Beside the parent, like a subagent or a side chat; the Agents route gives way.
      expect(screen.state.routes.map((route) => route.name)).toEqual(["Home", "Thread"]);
      expect(screen.state.routes.at(-1)).toMatchObject({
        key: screen.parentKey,
        params: {
          inspector: {
            type: "linkedThread",
            ...thread,
            linked: { ...linked, title: "Fix the build" },
          },
        },
      });
      return;
    }
    // A phone has no third column: the read-only thread pushes above the current route so Back returns to Agents.
    expect(screen.state.routes.map((route) => route.name)).toEqual(
      fromAgents
        ? ["Home", "Thread", "ThreadAgents", "LinkedThread"]
        : ["Home", "Thread", "LinkedThread"],
    );
    expect(screen.state.routes.at(-1)?.params).toEqual({
      ...thread,
      ...linked,
      title: "Fix the build",
    });
    screen.dispatch(StackActions.pop());
    expect(screen.state.routes.at(-1)?.name).toBe(fromAgents ? "ThreadAgents" : "Thread");
  },
);

it.each([{ confirmFrom: "parent", routes: ["Home", "Thread"] }])(
  "returns from a Git confirmation to the $confirmFrom thread without replacing another",
  ({ confirmFrom, routes }) => {
    using screen = setup(false);
    const inspector = { type: "device", ...screen.source } as const;
    screen.open(inspector);
    const thread = { ...screen.source, threadId: confirmFrom };
    if (confirmFrom !== "parent") screen.dispatch(StackActions.push("ThreadReview", thread));
    screen.dispatch(StackActions.push("GitConfirm", thread));
    screen.returnTo(thread);
    expect(screen.state.routes.map((route) => route.name)).toEqual(routes);
    expect(screen.state.routes[1]).toMatchObject({
      key: screen.parentKey,
      params: { ...screen.source, prompt: "retained prompt", inspector },
    });
    expect(screen.state.routes.at(-1)?.params).toMatchObject(thread);
  },
);

// bottega: Cover third-column pull request routing on wide vs compact screens and standalone PullRequest routes.
it.each([true, false])(
  "opens a pull request in the third column only when a wide column is available (column: %s)",
  (inspectorSupported) => {
    using screen = setup(false, false, inspectorSupported);
    const pullRequest = {
      environmentId: screen.source.environmentId,
      projectId: "proj-1",
      repository: "thinkingjimmy/bottega",
      number: 131,
      host: "github.com",
    };
    expect(screen.openPullRequest(pullRequest)).toBe(inspectorSupported);
    expect(screen.state.routes.map((route) => route.name)).toEqual(["Home", "Thread"]);
    if (inspectorSupported) {
      expect(screen.state.routes.at(-1)).toMatchObject({
        key: screen.parentKey,
        params: {
          ...screen.source,
          prompt: "retained prompt",
          inspector: {
            type: "pullRequest",
            ...screen.source,
            pullRequest,
            returnToMode: "git",
          },
        },
      });
    } else {
      expect(screen.state.routes.at(-1)?.params).not.toHaveProperty("inspector");
    }

    // A standalone PullRequest route has no host thread and must stay on the normal stack.
    screen.dispatch(StackActions.push("PullRequest", pullRequest));
    screen.rerender();
    expect(screen.openPullRequest({ ...pullRequest, number: 132 })).toBe(false);
    expect(screen.state.routes.map((route) => route.name)).toEqual([
      "Home",
      "Thread",
      "PullRequest",
    ]);
  },
);

// bottega: Regression for /files drill-in anchors in an inspector-hosted PR: going Back must not reopen PullRequestFile.
it("consumes a /files drill-in anchor once on an inspector PR so Back stays on the thread", () => {
  using screen = setup(false, false, true);
  const filesUrl = "https://github.com/thinkingjimmy/bottega/pull/131/files";
  const pullRequest = {
    environmentId: screen.source.environmentId,
    projectId: "proj-1",
    repository: "thinkingjimmy/bottega",
    number: 131,
    host: "github.com",
    navigationUrl: filesUrl,
    navigationId: 1,
  };
  expect(screen.openPullRequest(pullRequest)).toBe(true);

  const runInspectorMount = () => {
    const threadParams = screen.state.routes.at(-1)?.params as
      | { readonly inspector?: PullRequestInspectorTarget }
      | undefined;
    const target = threadParams?.inspector;
    if (!target || target.type !== "pullRequest") return false;
    return openPullRequestAnchorFile({
      params: target.pullRequest,
      presentation: {
        onMaximize: () => {},
        onUpdateParams: (next) =>
          screen.open({
            ...target,
            pullRequest: { ...target.pullRequest, ...next },
          }),
      },
      navigate: (routeName, fileParams) =>
        screen.dispatch(StackActions.push(routeName, fileParams)),
    });
  };

  // Initial mount opens PullRequestFile with the original anchor and clears it on the inspector target.
  expect(runInspectorMount()).toBe(true);
  expect(screen.state.routes.map((route) => route.name)).toEqual([
    "Home",
    "Thread",
    "PullRequestFile",
  ]);
  expect(screen.state.routes.at(-1)?.params).toMatchObject({ navigationUrl: filesUrl, path: "" });

  // Returning via Back remounts the inspector PR; the consumed anchor must not push PullRequestFile again.
  screen.dispatch(StackActions.pop());
  expect(screen.state.routes.map((route) => route.name)).toEqual(["Home", "Thread"]);
  expect(runInspectorMount()).toBe(false);
  expect(screen.state.routes.map((route) => route.name)).toEqual(["Home", "Thread"]);
});
