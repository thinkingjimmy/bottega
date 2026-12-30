/**
 * [INPUT]: AppPage rendering Base for pinned and unpinned tables inside a desktop workspace frame.
 * [OUTPUT]: Checks that the host page header hides for pinned Base tables while the desktop sidebar is open, and returns when collapsed, unpinned, or under top tabs.
 * [POS]: Browser coverage for pinned Base page-header visibility in AppPage.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  AppId,
  BOTTEGA_BASE_APP_ID,
  baseTableRoute,
  type BaseHeader,
  type BasePinState,
} from "@t3tools/contracts/bottega";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useContext, useSyncExternalStore } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { restoreFailedDraftThread, useComposerDraftStore } from "../../composerDraftStore";
import { useThreadPopoutStore, type ThreadPopout } from "../../threadPopoutStore";
import { useBaseChatStore } from "../base/baseChatStore";
import { SpaceWorkbenchCardTargetContext } from "../space/spaceWorkbenchContext";
import { AppPaneToggle, StandaloneApp } from "./AppPane";
import { appDetailFixture } from "./appFixtures";
import { AppPage } from "./AppPage";

const DEFAULT_BASE_TABLES = [
  { name: "Ledger", description: "Ledger entries", pinned: true, tableId: "tbl-ledger" },
  { name: "Reading", description: "Reading list", pinned: true, tableId: "tbl-reading" },
  { name: "Budget", description: "Budget plan", pinned: false, tableId: "tbl-budget" },
  { name: "Expenses", description: "Expense log", pinned: false, tableId: "tbl-expenses" },
];

const state = vi.hoisted(() => ({
  baseTablePins: ["Ledger"] as string[],
  baseTables: [
    { name: "Ledger", description: "Ledger entries", pinned: true, tableId: "tbl-ledger" },
    { name: "Reading", description: "Reading list", pinned: true, tableId: "tbl-reading" },
    { name: "Budget", description: "Budget plan", pinned: false, tableId: "tbl-budget" },
    { name: "Expenses", description: "Expense log", pinned: false, tableId: "tbl-expenses" },
  ] as Array<{
    name: string;
    description: string;
    pinned: boolean;
    tableId?: string;
  }>,
  shells: [] as EnvironmentThreadShell[],
  shellListeners: new Set<() => void>(),
  setShells(next: EnvironmentThreadShell[]) {
    state.shells = next;
    for (const listener of state.shellListeners) listener();
  },
  detailVersion: 0,
  detailListeners: new Set<() => void>(),
  setBaseTables(
    next: Array<{
      name: string;
      description: string;
      pinned: boolean;
      tableId?: string;
    }>,
  ) {
    state.baseTables = next;
    state.detailVersion += 1;
    for (const listener of state.detailListeners) listener();
  },
  togglePin: vi.fn(),
  refreshDetail: vi.fn(),
  emitStatus: undefined as
    | ((status: "loading" | "ready" | "failed" | "navigated") => void)
    | undefined,
  emitHeader: undefined as ((header: BaseHeader) => void) | undefined,
  emitRoute: undefined as ((route: string) => void) | undefined,
  framePin: undefined as BasePinState | undefined,
  frameRoute: undefined as string | undefined,
  frameOnTogglePin: undefined as (() => Promise<void> | void) | undefined,
  frameOnOpenProjectFile: undefined as
    | ((request: { relativePath: string }) => Promise<string> | string)
    | undefined,
  project: {
    id: "project-1" as ProjectId,
    environmentId: "environment-1" as EnvironmentId,
    title: "Bottega",
    workspaceRoot: "/workspace/bottega",
  } as {
    id: ProjectId;
    environmentId: EnvironmentId;
    title: string;
    workspaceRoot: string;
  } | null,
  openMenuSignal: 0,
  backSignal: 0,
  lastChatProps: null as null | {
    readonly routeKind: "server" | "draft";
    readonly threadId: ThreadId;
    readonly draftId?: string | undefined;
    readonly embedded?: {
      readonly lockProject?: boolean | undefined;
      readonly baseChat?: {
        readonly tableName: string;
        readonly tableId: string;
        readonly onThreadCreated: (threadId: ThreadId) => void;
      };
    };
  },
}));

vi.mock("../../state/entities", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../state/entities")>();
  return {
    ...actual,
    useQuietThreadShells: () =>
      useSyncExternalStore(
        (listener) => {
          state.shellListeners.add(listener);
          return () => state.shellListeners.delete(listener);
        },
        () => state.shells,
      ),
    readThreadShell: (ref: { environmentId: EnvironmentId; threadId: ThreadId }) =>
      state.shells.find(
        (shell) => shell.environmentId === ref.environmentId && shell.id === ref.threadId,
      ) ?? null,
    useProject: (ref: { environmentId: EnvironmentId; projectId: ProjectId } | null) =>
      ref && state.project && state.project.id === ref.projectId ? state.project : null,
  };
});
vi.mock("../../components/files/FilePreviewPanel", () => ({
  default: (props: { readonly relativePath: string | null; readonly cwd: string }) => (
    <div
      data-testid="file-preview-panel-stub"
      data-relative-path={props.relativePath ?? ""}
      data-cwd={props.cwd}
    >
      {props.relativePath}
    </div>
  ),
}));
vi.mock("../../components/ChatView", () => ({
  default: function ChatViewStub(props: {
    readonly routeKind: "server" | "draft";
    readonly threadId: ThreadId;
    readonly draftId?: string | undefined;
    readonly embedded?: {
      readonly lockProject?: boolean | undefined;
      readonly baseChat?: {
        readonly tableName: string;
        readonly tableId: string;
        readonly onThreadCreated: (threadId: ThreadId) => void;
      };
    };
  }) {
    state.lastChatProps = props;
    const target = useContext(SpaceWorkbenchCardTargetContext);
    return (
      <div
        data-testid="chat-view-stub"
        data-route-kind={props.routeKind}
        data-thread-id={props.threadId}
        data-draft-id={props.draftId ?? ""}
      >
        <button
          type="button"
          data-testid="trigger-base-card"
          onClick={() =>
            target?.openBase({
              projectId: baseApp.projectId,
              route: baseTableRoute("Expenses"),
              title: "Expenses",
            })
          }
        >
          Open card
        </button>
        <button
          type="button"
          data-testid="trigger-same-table-card"
          onClick={() =>
            target?.openBase({
              projectId: baseApp.projectId,
              route: baseTableRoute("Ledger"),
              title: "Ledger",
            })
          }
        >
          Open current table
        </button>
      </div>
    );
  },
}));

vi.mock("./AppFrame", () => ({
  AppFrame: ({
    app,
    route,
    pin,
    openMenuSignal = 0,
    backSignal = 0,
    onHeader,
    onTogglePin,
    onOpenProjectFile,
    reportRoute,
    onStatusChange,
  }: {
    app: { appId: string };
    route?: string;
    pin?: BasePinState;
    openMenuSignal?: number;
    backSignal?: number;
    onHeader?: (header: BaseHeader) => void;
    onTogglePin?: () => Promise<void> | void;
    onOpenProjectFile?: (request: { relativePath: string }) => Promise<string> | string;
    reportRoute?: (route: string) => void;
    onStatusChange?: (status: "loading" | "ready" | "failed" | "navigated") => void;
  }) => {
    state.emitStatus = onStatusChange;
    state.emitHeader = onHeader;
    state.frameOnOpenProjectFile = onOpenProjectFile;
    state.emitRoute = reportRoute;
    state.frameRoute = route;
    state.framePin = pin;
    state.frameOnTogglePin = onTogglePin;
    state.openMenuSignal = openMenuSignal;
    state.backSignal = backSignal;
    return (
      <div data-testid="app-frame" data-app-id={app.appId}>
        {onOpenProjectFile ? (
          <button
            type="button"
            onClick={() =>
              void onOpenProjectFile({
                relativePath: ".agents/skills/find-clean-domain/SKILL.md",
              })
            }
          >
            Open project file
          </button>
        ) : null}
      </div>
    );
  },
}));
vi.mock("./AppProblem", () => ({
  AppProblemIndicator: () => null,
  appReloadKey: () => "reload-key",
}));
vi.mock("./appNavigation", async () => {
  const { appDetailFixture } = await import("./appFixtures.ts");
  return {
    usePanelApps: () => ({ published: [] }),
    AppMenu: () => <button type="button">App options</button>,
    useAppDetail: (app: { appId: string }) => {
      useSyncExternalStore(
        (listener) => {
          state.detailListeners.add(listener);
          return () => state.detailListeners.delete(listener);
        },
        () => state.detailVersion,
      );
      return {
        target: null,
        detail: {
          refresh: state.refreshDetail,
          data: {
            ...appDetailFixture(app),
            builtIn: app.appId === BOTTEGA_BASE_APP_ID,
            baseTablePins: state.baseTablePins,
            baseTables: state.baseTables,
          },
        },
      };
    },
    useAppSidebarToggle: (_app: unknown, _env: unknown, route?: string) => {
      const table = route?.startsWith("table/") ? decodeURIComponent(route.slice(6)) : undefined;
      return {
        visible: table !== undefined,
        available: table !== undefined,
        added: table !== undefined && state.baseTablePins.includes(table),
        toggle: state.togglePin,
      };
    },
  };
});
vi.mock("./appRpc", async (original) => {
  const actual = await original<typeof import("./appRpc")>();
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    ...actual,
    appErrors: () => Atom.make(AsyncResult.success({ errors: [], recentCalls: [] })),
    runAppCommand: vi.fn(),
    getAppAccess: vi.fn(),
  };
});

const environmentId = EnvironmentId.make("environment-1");
const baseApp = { projectId: ProjectId.make("project-1"), appId: BOTTEGA_BASE_APP_ID };

function FramedBasePage({
  route,
  sidebarState = "expanded",
  topTabs = false,
  fromSpace,
}: {
  route: string;
  sidebarState?: "expanded" | "collapsed";
  topTabs?: boolean;
  fromSpace?: boolean;
}) {
  return (
    <div
      data-workspace-frame="card"
      data-sidebar-state={sidebarState}
      {...(topTabs ? { "data-workspace-top-tabs": "true" } : {})}
    >
      <SidebarProvider defaultOpen={sidebarState === "expanded"}>
        <AppPage
          app={baseApp}
          environmentId={environmentId}
          route={route}
          {...(fromSpace !== undefined ? { fromSpace } : {})}
        />
      </SidebarProvider>
    </div>
  );
}

function setup() {
  const initialDraftState = useComposerDraftStore.getState();
  const initialChatState = useBaseChatStore.getState();
  const initialPopoutState = useThreadPopoutStore.getState();
  state.baseTablePins = ["Ledger"];
  state.baseTables = DEFAULT_BASE_TABLES.map((table) => ({ ...table }));
  state.shells = [];
  state.togglePin.mockReset();
  state.refreshDetail.mockReset();
  state.emitStatus = undefined;
  state.emitHeader = undefined;
  state.emitRoute = undefined;
  state.framePin = undefined;
  state.frameRoute = undefined;
  state.frameOnTogglePin = undefined;
  state.frameOnOpenProjectFile = undefined;
  state.openMenuSignal = 0;
  state.backSignal = 0;
  state.lastChatProps = null;
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  useBaseChatStore.setState({ byTable: {}, selectionVersionByTable: {} });
  useThreadPopoutStore.setState({ popouts: [], citations: {}, workingKey: null });
  return {
    [Symbol.dispose]() {
      state.setShells([]);
      useComposerDraftStore.setState(initialDraftState, true);
      useBaseChatStore.setState(initialChatState, true);
      useThreadPopoutStore.setState(initialPopoutState, true);
    },
  };
}

it("hides the page header for a pinned Base table when the desktop sidebar is open, and restores it otherwise", async () => {
  using _env = setup();
  await page.viewport(1280, 800);

  await using screen = await render(<FramedBasePage route={baseTableRoute("Ledger")} />);
  const header = () => screen.container.querySelector("header")!;
  expect(header()).not.toBeNull();
  expect(getComputedStyle(header()).display).toBe("none");

  // Collapsing the sidebar brings the header back so floating window/sidebar controls have clearance.
  await screen.rerender(
    <FramedBasePage route={baseTableRoute("Ledger")} sidebarState="collapsed" />,
  );
  expect(getComputedStyle(header()).display).toBe("flex");

  // Top-tab mode keeps the header visible because there is no sidebar row App menu.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} topTabs />);
  expect(getComputedStyle(header()).display).toBe("flex");

  // Navigating to an unpinned table shows the header again.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Budget")} />);
  expect(getComputedStyle(header()).display).toBe("flex");

  // Back on the pinned table, an iframe load or bridge failure restores the header so navigation stays reachable.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} />);
  expect(getComputedStyle(header()).display).toBe("none");
  await act(() => {
    state.emitStatus?.("failed");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
  // Starting a retry returns to "loading"; keep the header visible until the replacement iframe reports "ready".
  await act(() => {
    state.emitStatus?.("loading");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
  await act(() => {
    state.emitStatus?.("ready");
  });
  expect(getComputedStyle(header()).display).toBe("none");
  await act(() => {
    state.emitStatus?.("navigated");
  });
  expect(getComputedStyle(header()).display).toBe("flex");

  // Opening even a pinned Base table from Space keeps the lightweight Space back bar visible.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} fromSpace />);
  await act(() => {
    state.emitStatus?.("ready");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
  await expect.element(screen.getByRole("link", { name: "Space" })).toBeVisible();
});

it("renders one merged header and forwards pin, More, and Back on narrow mobile web Base", async () => {
  using _env = setup();
  await page.viewport(390, 844);

  await using screen = await render(<FramedBasePage route="" />);
  await act(() => {
    state.emitRoute?.(baseTableRoute("Ledger"));
    state.emitHeader?.({ title: "Ledger", subtitle: "2 rows", narrow: true });
  });

  const headers = screen.container.querySelectorAll("header");
  expect(headers).toHaveLength(1);
  expect(headers[0]?.dataset.baseMobileHeader).toBe("merged");
  await expect.element(screen.getByRole("heading", { name: "Ledger" })).toBeVisible();
  await expect.element(screen.getByText("2 rows")).toBeVisible();
  expect(state.framePin).toEqual({ canToggle: true, pinned: true });
  await state.frameOnTogglePin?.();
  expect(state.togglePin).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(state.openMenuSignal).toBe(1);
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(state.backSignal).toBe(1);

  await act(() => {
    state.emitStatus?.("loading");
  });
  expect(screen.container.querySelector("header")?.dataset.baseMobileHeader).toBeUndefined();

  await act(() => {
    state.emitStatus?.("ready");
    state.emitHeader?.({ title: "Ledger", subtitle: "2 rows", narrow: true });
  });
  expect(screen.container.querySelector("header")?.dataset.baseMobileHeader).toBe("merged");

  // Existing Base side conversations (including pending approvals) remain reachable on narrow phone screens
  // via the merged header control, opening a full-width overlay with a way back to the table.
  await act(() => {
    state.setShells([
      {
        environmentId,
        id: ThreadId.make("thread-mobile-approval"),
        projectId: baseApp.projectId,
        title: "Ledger approval",
        hasPendingApprovals: true,
        hasPendingUserInput: false,
        pendingSubagentRequest: null,
        pendingGuestMessageCount: 0,
        runtime: null,
        blockedOnThreadWait: false,
        connectionPhase: "connected",
        remoteWorking: false,
        pendingBackgroundTasks: [],
        archivedAt: null,
        deletedAt: null,
        settledAt: null,
        settledOverride: null,
        updatedAt: "2026-12-16T10:00:00.000Z",
        origin: {
          kind: "app",
          appId: AppId.make(BOTTEGA_BASE_APP_ID),
          baseTable: "Ledger",
          baseTableId: "tbl-ledger",
        },
        lineage: {
          parentThreadId: null,
          relationshipToParent: null,
          rootThreadId: ThreadId.make("thread-mobile-approval"),
          sideChat: true,
        },
      } as unknown as EnvironmentThreadShell,
    ]);
  });
  const narrowChatToggle = screen.getByRole("button", { name: "Open conversation" });
  await expect.element(narrowChatToggle).toBeVisible();
  expect(
    screen.container
      .querySelector("[data-base-chat-narrow-toggle] [data-base-table-status]")
      ?.getAttribute("data-base-table-status"),
  ).toBe("attention");
  await userEvent.click(narrowChatToggle);
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-thread-id", "thread-mobile-approval");
  expect(
    screen.container
      .querySelector("[data-base-chat-pane]")
      ?.getAttribute("data-base-chat-presentation"),
  ).toBe("overlay");
  await userEvent.click(
    screen.container.querySelector(
      '[data-base-chat-pane] button[aria-label="Hide conversation"]',
    ) as HTMLElement,
  );
  await expect.element(screen.getByLabelText("Conversation")).not.toBeInTheDocument();

  await act(() => {
    state.emitStatus?.("failed");
  });
  expect(screen.container.querySelector("header")?.dataset.baseMobileHeader).toBeUndefined();
});

it("toggles the third-column chat pane on pinned Base tables, remembers open state per table, and preserves access for unpinned tables with history", async () => {
  using _env = setup();
  await page.viewport(1280, 800);
  state.baseTablePins = ["Ledger", "Reading"];

  // Before a table receives its stable tableId, Base keeps the third column unavailable and refreshes on ready.
  state.baseTables = [{ name: "Ledger", description: "Legacy", pinned: true }];
  await using screen = await render(<FramedBasePage route={baseTableRoute("Ledger")} />);
  expect(screen.container.querySelector("[data-base-chat-toggle-anchor]")).toBeNull();
  await act(() => {
    state.emitStatus?.("ready");
  });
  expect(state.refreshDetail).toHaveBeenCalledTimes(1);

  await act(() => {
    state.setBaseTables(DEFAULT_BASE_TABLES.map((table) => ({ ...table })));
  });

  const openButton = screen.getByRole("button", { name: "Open conversation" });
  await expect.element(openButton).toBeVisible();
  expect(screen.container.querySelector("[data-base-chat-pane]")).toBeNull();

  // Opening on Ledger expands the real third column with a locked-project draft and pressed toggle.
  await userEvent.click(openButton);
  const hideButton = screen.getByRole("button", { name: "Hide conversation" });
  await expect.element(hideButton).toBeVisible();
  expect(
    screen.container.querySelector("[data-base-chat-pane]")?.getAttribute("data-base-chat-pane"),
  ).toBe("Ledger");
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-route-kind", "draft");
  const currentChatProps = () => state.lastChatProps;
  const firstDraftId = currentChatProps()!.draftId!;
  const firstDraftThreadId = currentChatProps()!.threadId;
  expect(currentChatProps()?.embedded?.lockProject).toBe(true);
  expect(currentChatProps()?.embedded?.baseChat?.tableId).toBe("tbl-ledger");

  // Unsent draft text survives switching to an existing conversation and back, and survives a delayed launch failure.
  await act(() => {
    useComposerDraftStore.getState().setPrompt(firstDraftId as never, "Keep unsent ledger note");
    state.setShells([
      {
        environmentId,
        id: ThreadId.make("thread-ledger-existing"),
        projectId: baseApp.projectId,
        title: "Monthly ledger check",
        hasPendingApprovals: false,
        hasPendingUserInput: false,
        pendingSubagentRequest: null,
        pendingGuestMessageCount: 0,
        runtime: null,
        blockedOnThreadWait: false,
        connectionPhase: "connected",
        remoteWorking: false,
        pendingBackgroundTasks: [],
        archivedAt: null,
        deletedAt: null,
        settledAt: null,
        settledOverride: null,
        updatedAt: "2026-12-16T10:00:00.000Z",
        origin: {
          kind: "app",
          appId: AppId.make(BOTTEGA_BASE_APP_ID),
          baseTable: "Ledger",
          baseTableId: "tbl-ledger",
        },
        lineage: {
          parentThreadId: null,
          relationshipToParent: null,
          rootThreadId: ThreadId.make("thread-ledger-existing"),
          sideChat: true,
        },
      } as unknown as EnvironmentThreadShell,
    ]);
  });
  // Base automatically adopts the active side thread; switching back to New thread restores the unsent draft.
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-thread-id", "thread-ledger-existing");

  // Base cards navigate via router search params without leaving a stuck frame override after same-table clicks.
  const navigateSpy = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined as never);
  await userEvent.click(screen.getByTestId("trigger-base-card"));
  expect(navigateSpy).toHaveBeenCalledTimes(1);
  const firstSearchFn = (
    navigateSpy.mock.calls[0]?.[0] as { search?: (prev: Record<string, unknown>) => unknown }
  )?.search;
  expect(firstSearchFn?.({})).toEqual({ route: baseTableRoute("Expenses") });
  // Clicking a card for the already-open table without any iframe report must not block later sidebar navigation.
  await userEvent.click(screen.getByTestId("trigger-same-table-card"));
  await screen.rerender(<FramedBasePage route={baseTableRoute("Reading")} />);
  expect(state.frameRoute).toBe(baseTableRoute("Reading"));
  expect(screen.container.querySelector("[data-base-chat-pane]")).toBeNull();
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} />);
  expect(state.frameRoute).toBe(baseTableRoute("Ledger"));
  navigateSpy.mockRestore();

  await userEvent.click(screen.getByRole("button", { name: "New thread" }));
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-draft-id", firstDraftId);
  expect(useComposerDraftStore.getState().getComposerDraft(firstDraftId as never)?.prompt).toBe(
    "Keep unsent ledger note",
  );

  const onThreadCreated = currentChatProps()!.embedded!.baseChat!.onThreadCreated;
  await act(() => {
    useComposerDraftStore.getState().markDraftThreadPromoting(firstDraftId as never);
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-draft-id", firstDraftId);
  const promoted = useComposerDraftStore.getState().draftThreadsByThreadKey[firstDraftId]!;
  await act(() => {
    restoreFailedDraftThread(firstDraftId as never, promoted, firstDraftThreadId);
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-draft-id", firstDraftId);
  expect(useComposerDraftStore.getState().getComposerDraft(firstDraftId as never)?.prompt).toBe(
    "Keep unsent ledger note",
  );

  // Late launch completion after switching to another thread or selecting New thread does not steal selection.
  await userEvent.click(screen.getByRole("button", { name: "Switch conversation" }));
  await userEvent.click(screen.getByRole("menuitem", { name: /Monthly ledger check/ }));
  await act(() => {
    onThreadCreated(ThreadId.make("thread-late-launch"));
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-thread-id", "thread-ledger-existing");
  await userEvent.click(screen.getByRole("button", { name: "New thread" }));
  await act(() => {
    onThreadCreated(ThreadId.make("thread-late-after-new"));
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-route-kind", "draft");
  // Launching a fresh thread keeps it mounted before its shell arrives, retires the pending handoff
  // once its shell lands, and falls back to New thread when that thread later settles or is deleted.
  const freshOnThreadCreated = currentChatProps()!.embedded!.baseChat!.onThreadCreated;
  const freshThreadId = ThreadId.make("thread-fresh-lifecycle");
  await act(() => {
    freshOnThreadCreated(freshThreadId);
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-route-kind", "server");
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-thread-id", freshThreadId);
  const freshShell = {
    environmentId,
    id: freshThreadId,
    projectId: baseApp.projectId,
    title: "Fresh lifecycle thread",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    pendingBackgroundTasks: [],
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    settledOverride: null,
    updatedAt: "2026-12-16T11:00:00.000Z",
    origin: {
      kind: "app",
      appId: AppId.make(BOTTEGA_BASE_APP_ID),
      baseTable: "Ledger",
      baseTableId: "tbl-ledger",
    },
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: freshThreadId,
      sideChat: true,
    },
  } as unknown as EnvironmentThreadShell;
  await act(() => {
    state.setShells([freshShell]);
  });
  await act(() => {
    state.setShells([
      {
        ...freshShell,
        settledAt: "2026-12-16T11:05:00.000Z",
        settledOverride: "settled",
      } as unknown as EnvironmentThreadShell,
    ]);
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-route-kind", "draft");
  // Removing the shell completely (deleted/purged) must not re-engage the retired pre-shell handoff.
  await act(() => {
    state.setShells([]);
  });
  await expect
    .element(screen.getByTestId("chat-view-stub"))
    .toHaveAttribute("data-route-kind", "draft");
  // Restore existing active thread for pop-out and viewport checks below.
  await act(() => {
    state.setShells([
      {
        environmentId,
        id: ThreadId.make("thread-ledger-existing"),
        projectId: baseApp.projectId,
        title: "Monthly ledger check",
        hasPendingApprovals: false,
        hasPendingUserInput: false,
        pendingSubagentRequest: null,
        pendingGuestMessageCount: 0,
        runtime: null,
        blockedOnThreadWait: false,
        connectionPhase: "connected",
        remoteWorking: false,
        pendingBackgroundTasks: [],
        archivedAt: null,
        deletedAt: null,
        settledAt: null,
        settledOverride: null,
        updatedAt: "2026-12-16T10:00:00.000Z",
        origin: {
          kind: "app",
          appId: AppId.make(BOTTEGA_BASE_APP_ID),
          baseTable: "Ledger",
          baseTableId: "tbl-ledger",
        },
        lineage: {
          parentThreadId: null,
          relationshipToParent: null,
          rootThreadId: ThreadId.make("thread-ledger-existing"),
          sideChat: true,
        },
      } as unknown as EnvironmentThreadShell,
    ]);
  });
  await userEvent.click(screen.getByRole("button", { name: "Switch conversation" }));
  await userEvent.click(screen.getByRole("menuitem", { name: /Monthly ledger check/ }));

  // Popped-out threads render the pop-out placeholder instead of mounting a second ChatView.
  const existingRef = scopeThreadRef(environmentId, ThreadId.make("thread-ledger-existing"));
  await act(() => {
    useThreadPopoutStore.setState({
      popouts: [
        {
          key: scopedThreadKey(existingRef),
          name: "popout-ledger",
          threadRef: existingRef,
          window,
          chat: document.createElement("div"),
          popups: document.createElement("div"),
          ChatView: (() => null) as unknown as ThreadPopout["ChatView"],
          stopMirroringStyles: () => {},
        },
      ],
    });
  });
  expect(screen.container.querySelector('[data-testid="chat-view-stub"]')).toBeNull();
  await act(() => {
    useThreadPopoutStore.setState({ popouts: [] });
  });

  // Clicking the anchored toggle again collapses the third column.
  await userEvent.click(screen.getByRole("button", { name: "Hide conversation" }));
  expect(screen.container.querySelector("[data-base-chat-pane]")).toBeNull();

  // Reopen Ledger, then shrink below desktop width: split pane collapses while narrow header toggle
  // remains available to open an overlay conversation and close back out to the table.
  await userEvent.click(screen.getByRole("button", { name: "Open conversation" }));
  await expect.element(screen.getByLabelText("Conversation")).toBeVisible();
  await page.viewport(640, 800);
  await expect.element(screen.getByLabelText("Conversation")).not.toBeInTheDocument();
  const narrowFallbackToggle = screen.container.querySelector(
    "[data-base-chat-narrow-toggle]",
  ) as HTMLElement;
  expect(narrowFallbackToggle).not.toBeNull();
  await userEvent.click(narrowFallbackToggle);
  await expect.element(screen.getByLabelText("Conversation")).toBeVisible();
  expect(
    screen.container
      .querySelector("[data-base-chat-pane]")
      ?.getAttribute("data-base-chat-presentation"),
  ).toBe("overlay");
  await userEvent.click(
    screen.container.querySelector(
      '[data-base-chat-pane] button[aria-label="Hide conversation"]',
    ) as HTMLElement,
  );
  await expect.element(screen.getByLabelText("Conversation")).not.toBeInTheDocument();
  await page.viewport(1280, 800);
  await expect.element(screen.getByLabelText("Conversation")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Hide conversation" }));

  // An unpinned table without Base side-chat history hides the toggle; existing history keeps it reachable
  // and anchors the toggle inside the table split below AppPageHeader rather than in the Space bar.
  state.baseTablePins = [];
  await screen.rerender(<FramedBasePage route={baseTableRoute("Budget")} />);
  expect(screen.container.querySelector("[data-base-chat-toggle-anchor]")).toBeNull();

  await act(() => {
    state.setShells([
      {
        environmentId,
        id: ThreadId.make("thread-budget-side"),
        projectId: baseApp.projectId,
        title: "Budget summary",
        hasPendingApprovals: false,
        hasPendingUserInput: false,
        pendingSubagentRequest: null,
        pendingGuestMessageCount: 0,
        runtime: null,
        blockedOnThreadWait: false,
        connectionPhase: "connected",
        remoteWorking: false,
        pendingBackgroundTasks: [],
        archivedAt: null,
        deletedAt: null,
        settledAt: null,
        settledOverride: null,
        updatedAt: "2026-12-16T10:00:00.000Z",
        origin: {
          kind: "app",
          appId: AppId.make(BOTTEGA_BASE_APP_ID),
          baseTable: "Budget",
          baseTableId: "tbl-budget",
        },
        lineage: {
          parentThreadId: null,
          relationshipToParent: null,
          rootThreadId: ThreadId.make("thread-budget-side"),
          sideChat: true,
        },
      } as unknown as EnvironmentThreadShell,
    ]);
  });
  await expect.element(screen.getByRole("button", { name: "Open conversation" })).toBeVisible();
  const visibleHeader = screen.container.querySelector("header");
  const toggleAnchor = screen.container.querySelector("[data-base-chat-toggle-anchor]");
  expect(visibleHeader).not.toBeNull();
  expect(toggleAnchor).not.toBeNull();
  expect(toggleAnchor!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    visibleHeader!.getBoundingClientRect().bottom - 1,
  );
});

it("opens BaseFilePane beside full-page Base on desktop and clears the anchored chat toggle in tablet overlay mode", async () => {
  using _env = setup();
  await page.viewport(1280, 800);
  await using screen = await render(<FramedBasePage route={baseTableRoute("Ledger")} />);
  const appFrameEl = screen.container.querySelector('[data-testid="app-frame"]');
  expect(appFrameEl).not.toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "Open project file" }));
  const filePane = screen.container.querySelector("[data-base-file-pane]");
  expect(filePane).not.toBeNull();
  expect(filePane?.getAttribute("data-base-file-presentation")).toBe("split");
  await expect
    .element(screen.getByTestId("file-preview-panel-stub"))
    .toHaveAttribute("data-relative-path", ".agents/skills/find-clean-domain/SKILL.md");
  // Base frame stays mounted in place while the file preview pane is open.
  expect(screen.container.querySelector('[data-testid="app-frame"]')).toBe(appFrameEl);

  await userEvent.click(screen.getByRole("button", { name: "Close file preview" }));
  expect(screen.container.querySelector("[data-base-file-pane]")).toBeNull();
  expect(screen.container.querySelector('[data-testid="app-frame"]')).toBe(appFrameEl);

  // On a coarse-pointer tablet (>= md, < 1064px) with a non-merged header and visible anchored
  // conversation toggle, the overlay's real close button reserves clearance to the left of the z-40
  // toggle and remains clickable.
  const realMatchMedia = window.matchMedia.bind(window);
  using _coarseMedia = vi.spyOn(window, "matchMedia").mockImplementation((query: string) =>
    query === "(pointer: coarse)"
      ? ({
          matches: true,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        } as MediaQueryList)
      : realMatchMedia(query),
  );
  await page.viewport(900, 800);
  await using tabletScreen = await render(<FramedBasePage route={baseTableRoute("Ledger")} />);
  await userEvent.click(tabletScreen.getByRole("button", { name: "Open project file" }));
  await expect
    .poll(() =>
      tabletScreen.container
        .querySelector("[data-base-file-pane]")
        ?.getAttribute("data-base-file-presentation"),
    )
    .toBe("overlay");
  const closeButton = tabletScreen.getByRole("button", { name: "Close file preview" });
  const anchoredToggle = tabletScreen.container.querySelector(
    '[data-base-chat-toggle-anchor] button[aria-label="Open conversation"]',
  );
  expect(anchoredToggle).not.toBeNull();
  const closeRect = closeButton.element().getBoundingClientRect();
  const toggleRect = anchoredToggle!.getBoundingClientRect();
  expect(closeRect.right).toBeLessThanOrEqual(toggleRect.left + 1);
  await userEvent.click(closeButton);
  expect(tabletScreen.container.querySelector("[data-base-file-pane]")).toBeNull();
});

it("keeps standalone panel choices separate and mounts custom routes only once without nesting", async () => {
  using _env = setup();
  await page.viewport(1300, 800);
  const notebook = appDetailFixture({ appId: "notebook" });
  const other = appDetailFixture({ appId: "workbook" });
  const workbook = {
    ...other,
    manifest: {
      ...other.manifest,
      panel: {
        initiallyOpen: true,
        tabs: [
          { title: "Outline", route: "outline" },
          { title: "Ideas", route: "ideas" },
        ],
      },
    },
  };
  function Frame({ route }: { route?: string }) {
    return <input aria-label={route} />;
  }
  const host = (app: typeof notebook, embedded = false) => (
    <div style={{ display: "flex", width: 1100, height: 640 }}>
      <StandaloneApp app={app} environmentId={environmentId} frame={<Frame />} embedded={embedded}>
        <AppPaneToggle />
      </StandaloneApp>
    </div>
  );
  const key = (app: typeof notebook) =>
    "bottega:app-panel:" + JSON.stringify([environmentId, app.projectId, app.appId]);
  using _clean = {
    [Symbol.dispose]: () => {
      for (const app of [notebook, workbook]) localStorage.removeItem(key(app));
    },
  };
  await using screen = await render(host(notebook));
  const toggle = () =>
    screen.container.querySelector<HTMLButtonElement>("[data-right-panel-toggle]")!;
  expect(toggle().getAttribute("aria-pressed")).toBe("false");
  await userEvent.click(toggle());
  await screen.rerender(host(workbook));
  expect(toggle().getAttribute("aria-pressed")).toBe("true");
  const input = screen.container.querySelector<HTMLInputElement>('input[aria-label="outline"]')!;
  await userEvent.fill(input, "Notes");
  await userEvent.click(screen.getByRole("tab", { name: "Ideas" }));
  await userEvent.click(toggle());
  await userEvent.click(toggle());
  await userEvent.click(screen.getByRole("tab", { name: "Outline" }));
  expect(screen.container.querySelector('input[aria-label="outline"]')).toBe(input);
  expect(input.value).toBe("Notes");
  await userEvent.click(toggle());
  await screen.rerender(host(notebook));
  expect(toggle().getAttribute("aria-pressed")).toBe("true");
  await screen.rerender(host(workbook));
  expect(toggle().getAttribute("aria-pressed")).toBe("false");
  await screen.rerender(host(workbook, true));
  expect(screen.container.querySelector("[data-app-workspace]")).toBeNull();
  expect(toggle()).toBeNull();
});

it("navigates submitted addresses in a browser tab without desktop access", async () => {
  const { AppPanelBrowser } = await import("./browser/AppPanelBrowser");
  await using screen = await render(
    <AppPanelBrowser
      id="sample-tab"
      environmentId={EnvironmentId.make("env-1")}
      profileId="default"
      initialUrl="https://first.invalid/"
      active
      onTitle={() => {}}
      onOpen={() => {}}
    />,
  );
  const address = screen.getByRole("textbox", { name: "Search or enter URL" });
  await userEvent.click(address);
  await userEvent.fill(address, "https://second.invalid/");
  await userEvent.keyboard("{Enter}");
  const current = () => screen.container.querySelector("iframe")?.getAttribute("src");
  expect(current()).toBe("https://second.invalid/");
  const back = screen.getByRole("button", { name: "Back", exact: true });
  expect(back.element()).toBeEnabled();
  await userEvent.click(back);
  expect(current()).toBe("https://first.invalid/");
  await userEvent.click(screen.getByRole("button", { name: "Forward", exact: true }));
  expect(current()).toBe("https://second.invalid/");
  const openExternal = vi.fn(async () => true);
  const browserPopup = vi.spyOn(window, "open").mockReturnValue(null);
  await userEvent.hover(address);
  vi.stubGlobal("desktopBridge", {
    ...window.desktopBridge,
    openExternal,
    getLocalEnvironmentBootstraps: async () => [],
  });
  try {
    await userEvent.click(screen.getByRole("button", { name: "Open in system browser" }));
    expect(openExternal).toHaveBeenCalledWith("https://second.invalid/");
    expect(browserPopup).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    browserPopup.mockRestore();
  }
});
