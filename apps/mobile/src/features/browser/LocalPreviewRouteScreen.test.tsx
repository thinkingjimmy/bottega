import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const { Children, loaded, sessionKeys, injectedScripts, dispatch, alertMock, openCommand, state } =
  vi.hoisted(() => ({
    Children: ({ children }: { children?: ReactNode }) => <>{children}</>,
    loaded: [] as string[],
    sessionKeys: [] as Array<string | undefined>,
    injectedScripts: [] as Array<string | undefined>,
    dispatch: vi.fn(),
    alertMock: vi.fn(),
    openCommand: vi.fn(),
    state: {
      focused: true,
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
vi.mock("../../components/ui/Sheet", () => ({
  Sheet: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({ colorScheme: "light", colors: {} }),
}));
vi.mock("../apps/space/spaceAdapter", () => ({
  adoptSpaceArtifactToNewThread: vi.fn().mockResolvedValue({ ok: false, reason: "unsupported" }),
  reopenSpaceArtifactOwnerThread: vi.fn().mockResolvedValue({ ok: false, reason: "unsupported" }),
}));
vi.mock("../apps/workspace/BrowserBarButton", () => ({
  BrowserBarControl: () => null,
  BrowserBarGlass: Children,
}));
vi.mock("../../components/ui/Dialog", () => ({
  alert: (...args: unknown[]) => alertMock(...args),
}));
vi.mock("../../components/ui/EmptyState", () => ({ EmptyState: () => null }));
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
  useEnvironmentPreviewTunnelOff: () => false,
  useThreadShell: () => state.liveThreadShell,
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({ presentationById: new Map() }),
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
    readonly bar?: { readonly trailing?: ReactNode };
    readonly children: (page: { topInset: number; onScrollDirection: () => void }) => ReactNode;
  }) => (
    <>
      {props.bar?.trailing}
      {props.children({ topInset: 0, onScrollDirection: () => {} })}
    </>
  ),
}));
vi.mock("./TunnelWebView", () => ({
  TunnelWebView: (props: {
    readonly url: string;
    readonly sessionKey?: string;
    readonly injectedJavaScript?: string;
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
    state.onPageMessage = props.onPageMessage ?? null;
    state.onLoadError = props.onLoadError ?? null;
    return null;
  },
}));

import { LocalPreviewRouteScreen } from "./LocalPreviewRouteScreen";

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

// bottega: Verify LocalPreviewRouteScreen injects Open Artifact bridge scripts and routes onPageMessage to onSendToAgent / onAskAgent.
it("injects the Open Artifact bridge script and forwards WebView Send to agent / Ask agent messages", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  alertMock.mockReset();
  injectedScripts.length = 0;
  state.onPageMessage = null;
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
    expect(state.onPageMessage).toBeNull();

    // Thread preview of a settled thread injects bridge script and alerts on Send to agent.
    act(() =>
      root.render(
        <LocalPreviewRouteScreen
          route={{
            params: {
              environmentId: "env-1",
              url: "http://127.0.0.1:41234/a/art_1",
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
    expect(host.querySelector('[data-testid="artifact-preview-ask-agent"]')).toBeNull();

    act(() => {
      state.onPageMessage?.(JSON.stringify({ type: "bottega:send-to-agent" }));
    });
    expect(alertMock).toHaveBeenCalledWith(
      "Thread is settled",
      "This thread is settled. Unsettle it to send feedback.",
    );

    // Space preview of an archived artifact exposes one native Ask agent button and opens the sheet on bridge message.
    alertMock.mockReset();
    state.liveThreadShell = null;
    act(() =>
      root.render(
        <LocalPreviewRouteScreen
          route={{
            params: {
              environmentId: "env-1",
              url: "http://127.0.0.1:41234/a/art_2",
              spaceArtifact: {
                openedFrom: "space",
                artifact: {
                  key: "artifact:env-1:art_2",
                  kind: "artifact",
                  creationKind: "docs",
                  environmentId: "env-1" as never,
                  projectId: "proj-1" as never,
                  projectKey: "env-1:proj-1",
                  projectName: "bottega",
                  artifactId: "art_2",
                  artifactType: "docs",
                  title: "Spec",
                  url: "http://127.0.0.1:41234/a/art_2",
                  pinned: false,
                  threadId: "thread-archived" as never,
                  threadState: "archived",
                  threadTitle: "Old Spec Chat",
                  openedAt: 1,
                  updatedAt: 1,
                  createdAt: 1,
                },
              },
            },
          }}
        />,
      ),
    );
    expect(injectedScripts.at(-1)).toContain('"hideCanvasAskUi":true');
    expect(injectedScripts.at(-1)).toContain('"blockSendToAgent":true');
    expect(host.querySelector('[data-testid="artifact-preview-ask-agent"]')?.textContent).toBe(
      "Ask agent",
    );

    act(() => {
      state.onPageMessage?.(JSON.stringify({ type: "bottega:send-to-agent" }));
    });
    expect(
      host.querySelector('[data-testid="artifact-ask-agent-reopen-thread"]')?.textContent,
    ).toContain('Reopen original thread "Old Spec Chat"');
  } finally {
    state.liveThreadShell = null;
    act(() => root.unmount());
  }
});
