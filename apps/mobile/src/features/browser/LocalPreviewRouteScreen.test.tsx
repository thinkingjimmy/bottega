import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";

const {
  Children,
  loaded,
  sessionKeys,
  injectedScripts,
  allowedOrigins,
  evaluatedScripts,
  dispatch,
  alertMock,
  openCommand,
  openSpaceArtifactStreamedMock,
  reopenOwnerThreadMock,
  state,
} = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => <>{children}</>,
  loaded: [] as string[],
  sessionKeys: [] as Array<string | undefined>,
  injectedScripts: [] as Array<string | undefined>,
  allowedOrigins: [] as Array<string | undefined>,
  evaluatedScripts: [] as string[],
  dispatch: vi.fn(),
  alertMock: vi.fn(),
  openCommand: vi.fn(),
  openSpaceArtifactStreamedMock: vi.fn().mockResolvedValue({
    ok: true,
    value: { threadId: "space-artifact-art_2", tabId: "tab-space-streamed" },
  }),
  reopenOwnerThreadMock: vi.fn().mockResolvedValue({
    ok: true,
    value: { threadId: "thread-archived" },
  }),
  state: {
    focused: true,
    tunnelOff: false,
    liveThreadShell: null as {
      readonly title: string | null;
      readonly archivedAt: string | null;
      readonly settledAt: string | null;
      readonly settledOverride: "settled" | "active" | null;
    } | null,
    tabs: [] as ReadonlyArray<{
      readonly threadId: string;
      readonly tabId: string;
      readonly navStatus: {
        readonly _tag: "Success";
        readonly url: string;
        readonly title: string;
      };
      readonly canGoBack: boolean;
      readonly canGoForward: boolean;
      readonly updatedAt: string;
      readonly artifactItemId?: string;
      readonly artifactThreadId?: string;
    }>,
    // bottega: Drive navigation while automatic recovery is in flight.
    submit: null as ((url: string) => void) | null,
    navigate: null as ((page: { url: string; loading: boolean }) => void) | null,
    reload: vi.fn(),
    onLoadError: null as
      | ((failure: {
          readonly url: string;
          readonly unsupported: boolean;
          readonly description: string;
          readonly cause?: "environment" | "port" | "outdated";
        }) => void)
      | null,
    onPageMessage: null as ((data: string) => void) | null,
    onMenuAction: null as ((event: { nativeEvent: { event: string } }) => void) | null,
  },
}));

vi.mock("react-native", () => ({
  View: Children,
  Pressable: ({
    children,
    onPress,
    testID,
    accessibilityLabel,
  }: {
    readonly children?: ReactNode;
    readonly onPress?: () => void;
    readonly testID?: string;
    readonly accessibilityLabel?: string;
  }) => (
    <button type="button" data-testid={testID} aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: Children,
  // bottega: Stub safe-area insets for LocalPreviewScreen bottom framing.
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("@react-navigation/native", () => ({
  StackActions: {
    push: (name: string, params: object) => ({ type: "PUSH", payload: { name, params } }),
    replace: (name: string, params: object) => ({ type: "REPLACE", payload: { name, params } }),
  },
  useIsFocused: () => state.focused,
  useNavigation: () => ({ goBack: vi.fn(), dispatch }),
  useRoute: () => ({ key: "local-preview-route-1" }),
}));
vi.mock("../../components/ui/AppActivityIndicator", () => ({ AppActivityIndicator: () => null }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/AppText", () => ({ AppText: Children }));
// bottega: The browser fixture has no native scroll-edge view.
vi.mock("../../components/ui/SheetScrollView", () => ({ SheetScrollView: Children }));
vi.mock("../../components/ui/Sheet", () => ({
  Sheet: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({ colorScheme: "light", colors: {} }),
}));
vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => [],
}));
vi.mock("../apps/space/spaceAdapter", () => ({
  spaceArtifactsAtom: { __mock: "spaceArtifacts" },
  adoptSpaceArtifactToNewThread: vi.fn().mockResolvedValue({ ok: false, reason: "unsupported" }),
  reopenSpaceArtifactOwnerThread: (...args: unknown[]) => reopenOwnerThreadMock(...args),
  openSpaceArtifactStreamed: (...args: unknown[]) => openSpaceArtifactStreamedMock(...args),
  closeSpaceArtifactPreviewTab: vi.fn(),
}));
// bottega: Stub SpaceMoveToFolderSheet and Space design-default draft helpers so LocalPreviewRouteScreen tests stay isolated from native Expo modules.
vi.mock("../apps/space/SpaceMoveToFolderSheet", () => ({
  SpaceMoveToFolderSheet: () => null,
}));
vi.mock("../apps/space/spaceDesignDefaults", () => ({
  consumePendingSpaceDesignOptions: () => null,
  seedSpaceArtifactDesignDraft: () => false,
}));
// bottega: The shared browser control exposes Ask agent as an accessible button.
vi.mock("../apps/workspace/BrowserBarButton", async () => ({
  BrowserBarControl: (await import("react-native")).Pressable,
}));
vi.mock("../../components/ui/Dialog", () => ({
  alert: (...args: unknown[]) => alertMock(...args),
}));
// bottega: Check whether automatic recovery covers the error until it settles.
vi.mock("../../components/ui/EmptyState", () => ({
  EmptyState: ({ onAction }: { readonly onAction: () => void }) => (
    <button type="button" data-retry onClick={onAction} />
  ),
}));
vi.mock("../../components/ui/Menu", () => ({
  Menu: (props: {
    readonly children?: ReactNode;
    readonly onPressAction?: (event: { nativeEvent: { event: string } }) => void;
  }) => {
    state.onMenuAction = props.onPressAction ?? null;
    return <>{props.children}</>;
  },
}));
vi.mock("../../state/entities", () => ({
  useEnvironmentPreviewTunnelOff: () => state.tunnelOff,
  useThreadShell: () => state.liveThreadShell,
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({ presentationById: new Map() }),
}));
// bottega: Stub environment scope checks for Space folder actions in LocalPreviewRouteScreen tests.
vi.mock("../../state/session", () => ({
  useEnvironmentScope: () => true,
}));
vi.mock("../../state/preview", () => ({
  previewEnvironment: { open: "preview.open" },
  useThreadServerBrowserTabs: () => ({ tabs: state.tabs, loaded: true }),
}));
vi.mock("../apps/artifacts/previewTunnelBridge", () => ({
  disposePreviewTunnelSession: vi.fn(),
  prewarmPreviewTunnel: vi.fn(),
  resolvePreviewTunnelAccessRequest: vi.fn(),
}));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => openCommand,
}));
vi.mock("../settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({ themeVariables: {} }),
}));
vi.mock("./BrowserBar", () => ({
  BrowserChrome: (props: {
    // bottega: The address bar stays usable during recovery.
    readonly bar: { readonly trailing?: ReactNode; readonly onSubmit: (url: string) => void };
    readonly children: (page: { topInset: number; onScrollDirection: () => void }) => ReactNode;
  }) => {
    state.submit = props.bar.onSubmit;
    return (
      <>
        {props.bar.trailing}
        {props.children({ topInset: 0, onScrollDirection: () => {} })}
      </>
    );
  },
}));
vi.mock("./TunnelWebView", () => ({
  TunnelWebView: (props: {
    readonly ref?: {
      // bottega: Expose the local navigation actions for recovery tests.
      current: {
        readonly evaluateJavaScript: (script: string) => Promise<void>;
        reload: () => void;
        loadUrl: (url: string) => void;
      } | null;
    };
    readonly url: string;
    readonly sessionKey?: string;
    readonly injectedJavaScript?: string;
    readonly bridgeAllowedOrigin?: string;
    readonly onNavigationChange: typeof state.navigate;
    readonly onPageMessage?: (data: string) => void;
    readonly onLoadError?: (failure: {
      readonly url: string;
      readonly unsupported: boolean;
      readonly description: string;
      readonly cause?: "environment" | "port" | "outdated";
    }) => void;
  }) => {
    loaded.push(props.url);
    sessionKeys.push(props.sessionKey);
    injectedScripts.push(props.injectedJavaScript);
    allowedOrigins.push(props.bridgeAllowedOrigin);
    if (props.ref && typeof props.ref === "object") {
      props.ref.current = {
        // bottega: Track the retry separately from the initial prop.
        reload: state.reload,
        loadUrl: () => {},
        evaluateJavaScript: async (script: string) => {
          evaluatedScripts.push(script);
        },
      };
    }
    // bottega: Simulate navigation outside the original artifact.
    state.navigate = props.onNavigationChange;
    state.onPageMessage = props.onPageMessage ?? null;
    state.onLoadError = props.onLoadError ?? null;
    return null;
  },
}));

// bottega: Exercise the same screen while it is parked outside the navigation stack.
import { LocalPreviewRouteScreen, LocalPreviewScreen } from "./LocalPreviewRouteScreen";

it("gives the webview only web addresses from the route, on open and on a later link", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  const show = (url: string) => {
    loaded.length = 0;
    act(() =>
      root.render(<LocalPreviewRouteScreen route={{ params: { environmentId: "env-1", url } }} />),
    );
    return loaded.at(-1);
  };

  try {
    expect(show("http://0.0.0.0:5173/app")).toBe("http://localhost:5173/app");
    expect(show("javascript:document.title='x'")).toBe("");
    expect(show("https://example.com/docs")).toBe("https://example.com/docs");
    expect(show("file:///data/local/tmp/a.html")).toBe("");
    expect(show("intent://example.com#Intent;scheme=http;end")).toBe("");
  } finally {
    act(() => root.unmount());
  }
});

// bottega: Verify artifact local preview auto-fallback on tunnel errors, on-demand switch, and cancellation on unmount/blur.
it("falls back to streamed browser on tunnel errors and ignores late responses after unmount or blur", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  dispatch.mockReset();
  openCommand.mockReset();
  sessionKeys.length = 0;
  state.focused = true;
  state.tabs = [
    {
      threadId: "thread-parent",
      tabId: "tab-art-1",
      navStatus: {
        _tag: "Success",
        url: "http://127.0.0.1:41234/a/art_0123456789",
        title: "Design 1",
      },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-09T00:00:00.000Z",
      artifactItemId: "artifact-item-1",
      artifactThreadId: "thread-side",
    },
    {
      threadId: "thread-parent",
      tabId: "tab-art-2",
      navStatus: {
        _tag: "Success",
        url: "http://127.0.0.1:41234/a/art_9876543210",
        title: "Design 2",
      },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-09T00:01:00.000Z",
      artifactItemId: "artifact-item-2",
      artifactThreadId: "thread-parent",
    },
  ];
  state.onLoadError = null;
  state.onMenuAction = null;
  openCommand.mockResolvedValue(AsyncResult.success({ tabId: "tab-streamed" }));

  const artifact = {
    panelThreadId: "thread-parent",
    artifactThreadId: "thread-side",
    artifactItemId: "artifact-item-1",
  };

  const root = createRoot(document.createElement("div"));
  try {
    act(() =>
      root.render(
        <LocalPreviewRouteScreen
          route={{
            params: {
              environmentId: "env-1",
              url: "http://127.0.0.1:41234/a/art_0123456789",
              artifact,
              sessionKey: "artifact:env-1:thread-side:artifact-item-1",
            },
          }}
        />,
      ),
    );
    expect(sessionKeys.at(-1)).toBe("artifact:env-1:thread-side:artifact-item-1");
    expect(state.onMenuAction).not.toBeNull();

    // Switching to another Open Artifact tab keeps it in LocalPreview with its own session key.
    act(() => {
      state.onMenuAction?.({ nativeEvent: { event: "tab:tab-art-2" } });
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "REPLACE",
      payload: {
        name: "ThreadLocalPreview",
        params: {
          environmentId: "env-1",
          url: "http://127.0.0.1:41234/a/art_9876543210",
          artifact: {
            panelThreadId: "thread-parent",
            artifactThreadId: "thread-parent",
            artifactItemId: "artifact-item-2",
          },
          sessionKey: "artifact:env-1:thread-parent:artifact-item-2",
        },
      },
      source: "local-preview-route-1",
    });
    dispatch.mockClear();

    // Tunnel refusal (reported as an environment failure) triggers automatic streamed fallback.
    await act(async () => {
      state.onLoadError?.({
        url: "http://127.0.0.1:41234/a/art_0123456789",
        unsupported: false,
        description: "Forbidden",
        cause: "environment",
      });
      await Promise.resolve();
    });

    expect(openCommand).toHaveBeenCalledTimes(1);
    expect(openCommand).toHaveBeenCalledWith({
      environmentId: "env-1",
      input: {
        threadId: "thread-parent",
        artifactThreadId: "thread-side",
        artifactItemId: "artifact-item-1",
        runtime: "server",
      },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "REPLACE",
      payload: {
        name: "ThreadBrowserPreview",
        params: {
          environmentId: "env-1",
          threadId: "thread-parent",
          tabId: "tab-streamed",
        },
      },
      source: "local-preview-route-1",
    });

    // Manual menu action works while active, then a deferred response after unmount is ignored.
    let resolveDeferred!: (value: unknown) => void;
    openCommand.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDeferred = resolve;
        }),
    );

    act(() => {
      state.onMenuAction?.({ nativeEvent: { event: "open-in-streamed-browser" } });
    });
    expect(openCommand).toHaveBeenCalledTimes(2);

    act(() => root.unmount());

    await act(async () => {
      resolveDeferred(AsyncResult.success({ tabId: "tab-late" }));
      await Promise.resolve();
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
  }
});

// bottega: Exercise recovery through the same address bar and retry action the user sees.
function mountArtifactPreview() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.focused = true;
  state.tunnelOff = false;
  state.tabs = [];
  state.reload.mockClear();
  dispatch.mockReset();
  const host = document.createElement("div");
  const root = createRoot(host);
  const params = {
    environmentId: "env-1",
    url: "http://127.0.0.1:41234/a/art_0123456789",
    artifact: { panelThreadId: "chat", artifactThreadId: "chat", artifactItemId: "doc" },
  };
  act(() => root.render(<LocalPreviewRouteScreen route={{ params }} />));
  return {
    close: () => act(() => root.unmount()),
    retry: () => host.querySelector<HTMLButtonElement>("[data-retry]"),
    fail: (url = params.url) =>
      act(async () => {
        state.onLoadError?.({ url, unsupported: false, description: "Connection failed" });
      }),
  };
}

it("ignores a missing URL on a later link and cancels recovery when the address changes", async () => {
  const opening = Promise.withResolvers<unknown>();
  openCommand.mockReset().mockReturnValue(opening.promise);
  const preview = mountArtifactPreview();
  try {
    act(() => state.navigate?.({ url: "https://example.com/article", loading: false }));
    await preview.fail("");
    expect(openCommand).not.toHaveBeenCalled();

    await preview.fail();
    expect(openCommand).toHaveBeenCalledOnce();
    expect(preview.retry()).toBeNull();
    act(() => state.submit?.("https://example.com/next"));
    await act(async () => opening.resolve(AsyncResult.success({ tabId: "late" })));
    expect(dispatch).not.toHaveBeenCalled();
  } finally {
    preview.close();
  }
});

it("retries locally without starting another stream after automatic recovery fails", async () => {
  openCommand.mockReset().mockRejectedValue(new Error("Offline"));
  const preview = mountArtifactPreview();
  try {
    await preview.fail("");
    expect(openCommand).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    act(() => preview.retry()?.click());
    expect(state.reload).toHaveBeenCalledOnce();
    expect(preview.retry()).toBeNull();
    await preview.fail();
    expect(preview.retry()).not.toBeNull();
    expect(openCommand).toHaveBeenCalledOnce();
  } finally {
    preview.close();
  }
});

// bottega: Verify LocalPreviewRouteScreen injects origin-scoped bridge scripts, replays held Space feedback, and falls back to streamed browser when tunnel is off.
it("injects the Open Artifact bridge script, replays held Space feedback, and supports Space streamed fallback", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  alertMock.mockReset();
  dispatch.mockReset();
  injectedScripts.length = 0;
  allowedOrigins.length = 0;
  evaluatedScripts.length = 0;
  openSpaceArtifactStreamedMock.mockClear();
  reopenOwnerThreadMock.mockClear();
  state.onPageMessage = null;
  state.tunnelOff = false;
  state.liveThreadShell = {
    title: "Settled thread",
    archivedAt: null,
    settledAt: null,
    settledOverride: "settled",
  };

  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    // Plain localhost preview injects no artifact bridge script.
    act(() =>
      root.render(
        <LocalPreviewRouteScreen
          route={{ params: { environmentId: "env-1", url: "http://localhost:3000" } }}
        />,
      ),
    );
    expect(injectedScripts.at(-1)).toBeUndefined();
    expect(allowedOrigins.at(-1)).toBeUndefined();
    expect(state.onPageMessage).toBeNull();

    // Thread preview of a settled thread injects origin-scoped bridge script and alerts on Send to agent.
    act(() =>
      root.render(
        <LocalPreviewRouteScreen
          route={{
            params: {
              environmentId: "env-1",
              url: "http://127.0.0.1:41234/a/art_1234567890",
              artifact: {
                panelThreadId: "thread-settled",
                artifactThreadId: "thread-settled",
                artifactItemId: "item-1",
              },
            },
          }}
        />,
      ),
    );
    expect(injectedScripts.at(-1)).toContain('"blockSendToAgent":true');
    expect(injectedScripts.at(-1)).toContain('"hideCanvasAskUi":true');
    expect(allowedOrigins.at(-1)).toBe("http://127.0.0.1:41234/a/art_1234567890");
    expect(host.querySelector('[data-testid="artifact-preview-ask-agent"]')).toBeNull();

    act(() => {
      state.onPageMessage?.(JSON.stringify({ type: "bottega:send-to-agent" }));
    });
    expect(alertMock).toHaveBeenCalledWith(
      "Thread is settled",
      "This thread is settled. Unsettle it to send feedback.",
    );

    // Space preview of an archived artifact exposes one native Ask agent button, holds & replays feedback after reopen.
    alertMock.mockReset();
    state.liveThreadShell = null;
    const spaceArtifactParam = {
      openedFrom: "space" as const,
      artifact: {
        key: "artifact:env-1:art_2234567890",
        kind: "artifact" as const,
        creationKind: "docs" as const,
        environmentId: "env-1" as never,
        projectId: "proj-1" as never,
        projectKey: "env-1:proj-1",
        projectName: "bottega",
        artifactId: "art_2234567890",
        artifactType: "docs" as const,
        title: "Spec",
        pinned: false,
        threadId: "thread-archived" as never,
        threadState: "archived" as const,
        threadTitle: "Old Spec Chat",
        openedAt: 1,
        updatedAt: 1,
        createdAt: 1,
      },
    };
    act(() =>
      root.render(
        <LocalPreviewRouteScreen
          route={{
            params: {
              environmentId: "env-1",
              url: "http://127.0.0.1:41234/a/art_2234567890",
              spaceArtifact: spaceArtifactParam,
            },
          }}
        />,
      ),
    );
    expect(injectedScripts.at(-1)).toContain('"holdSendToAgent":true');
    expect(allowedOrigins.at(-1)).toBe("http://127.0.0.1:41234/a/art_2234567890");
    // bottega: Identify the icon without opening the sheet before feedback arrives.
    expect(host.querySelector('[aria-label="Ask agent"]')).not.toBeNull();

    act(() => {
      state.onPageMessage?.(
        JSON.stringify({ type: "bottega:send-to-agent", replayId: "replay_42" }),
      );
    });
    const reopenBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="artifact-ask-agent-reopen-thread"]',
    );
    expect(reopenBtn?.textContent).toContain('Reopen original thread "Old Spec Chat"');

    await act(async () => {
      reopenBtn!.click();
      await Promise.resolve();
    });
    expect(reopenOwnerThreadMock).toHaveBeenCalledTimes(1);
    expect(evaluatedScripts.at(-1)).toContain('"replay_42"');
    expect(evaluatedScripts.at(-1)).toContain('"replay"');

    // With host preview tunnel disabled, Space preview automatically falls back to streamed browser via openSpaceArtifactStreamed.
    dispatch.mockClear();
    state.tunnelOff = true;
    await act(async () => {
      root.render(
        <LocalPreviewRouteScreen
          route={{
            params: {
              environmentId: "env-1",
              url: "http://127.0.0.1:41234/a/art_2234567890",
              spaceArtifact: spaceArtifactParam,
            },
          }}
        />,
      );
      await Promise.resolve();
    });
    expect(openSpaceArtifactStreamedMock).toHaveBeenCalledWith({
      environmentId: "env-1",
      artifactId: "art_2234567890",
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "REPLACE",
      payload: {
        name: "ThreadBrowserPreview",
        params: {
          environmentId: "env-1",
          threadId: "space-artifact-art_2",
          tabId: "tab-space-streamed",
          spaceArtifact: spaceArtifactParam,
          closeTabOnExit: true,
        },
      },
      source: "local-preview-route-1",
    });
    // bottega: A parked editor stays mounted without switching the underlying workspace to a stream.
    dispatch.mockClear();
    openSpaceArtifactStreamedMock.mockClear();
    loaded.length = 0;
    const showStream = vi.fn();
    const screen = (parked: boolean) => (
      <LocalPreviewScreen
        environmentId={spaceArtifactParam.artifact.environmentId}
        url="http://127.0.0.1:41234/a/art_2234567890"
        spaceArtifact={spaceArtifactParam}
        parked={parked}
        onClose={vi.fn()}
        onOpenBrowserTab={showStream}
      />
    );
    await act(async () => root.render(screen(true)));
    expect(loaded.at(-1)).toBe("http://127.0.0.1:41234/a/art_2234567890");
    expect(openSpaceArtifactStreamedMock).not.toHaveBeenCalled();
    await act(async () => root.render(screen(false)));
    expect(showStream).toHaveBeenCalledWith({
      threadId: "space-artifact-art_2",
      tabId: "tab-space-streamed",
      spaceArtifact: spaceArtifactParam,
      closeTabOnExit: true,
    });
    expect(dispatch).not.toHaveBeenCalled();
  } finally {
    state.liveThreadShell = null;
    state.tunnelOff = false;
    act(() => root.unmount());
  }
});
