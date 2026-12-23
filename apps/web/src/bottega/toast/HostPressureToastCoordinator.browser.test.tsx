/**
 * [INPUT]: Mocked host pressure atoms, connection presentations, thread shells, force-stop hook, real ToastProvider, and SidebarChromeFooter.
 * [OUTPUT]: Browser tests verifying bottom-right host pressure toast lifecycle, scoped settings navigation, expandable Linux and macOS agent controls, dismissal persistence, and absence from SidebarChromeFooter.
 * [POS]: Component-level browser coverage for HostPressureToastCoordinator.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { CALM_HOST_PRESSURE, type HostPressure } from "@t3tools/contracts/resourceTelemetry";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { createContext, type ReactNode, use } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "~/components/settings/settingsScopeNavigation";
import { SidebarChromeFooter } from "~/components/sidebar/SidebarChrome";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { SidebarProvider } from "~/components/ui/sidebar";
import { ToastProvider } from "~/components/ui/toast";
import { render } from "../../../test/render";
import { HOST_PRESSURE_DISMISSALS_KEY } from "./hostPressureToast.logic";

type MachineConfig = {
  readonly environment: {
    readonly label: string;
    readonly capabilities: { readonly threadHandoffBlocked?: boolean };
  };
  readonly hostPressure: HostPressure;
};

type MockThreadShell = {
  readonly title: string;
  readonly archivedAt: string | null;
  readonly handoff: null;
  readonly runtime: { readonly status: "idle" | "running" };
  readonly source: { readonly handoffBlocked?: boolean };
  readonly pendingBackgroundTasks: ReadonlyArray<{ readonly kind: string }>;
};

const mocks = vi.hoisted(() => ({
  configs: new Map<EnvironmentId, MachineConfig>(),
  disconnected: new Set<EnvironmentId>(),
  threadShells: new Map<string, MockThreadShell>(),
  canForceStop: true,
  canMoveThreads: true,
  forceStopThread: vi.fn(async (_threadId: ThreadId) => {}),
  openThreadHandoffDialog: vi.fn(),
  presentationsAtom: Symbol("presentationsAtom"),
  hostPressureAtom: Symbol("hostPressureAtom"),
  canMoveThreadsAtom: Symbol("canMoveThreadsAtom"),
}));

vi.mock("~/state/presentation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/state/presentation")>();
  return {
    ...actual,
    environmentPresentations: {
      ...actual.environmentPresentations,
      presentationsAtom: mocks.presentationsAtom,
    },
    environmentHostPressureAtom: mocks.hostPressureAtom,
  };
});

vi.mock("@effect/atom-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@effect/atom-react")>();
  return {
    ...actual,
    useAtomValue: (atom: unknown, ...rest: ReadonlyArray<unknown>) => {
      if (atom === mocks.presentationsAtom) {
        return new Map(
          [...mocks.configs].map(([id, config]) => [
            id,
            {
              environmentId: id,
              entry: {
                enabled: true,
                target: { _tag: "LocalConnectionTarget", label: config.environment.label },
              },
              connection: {
                phase: mocks.disconnected.has(id) ? "offline" : "connected",
                error: null,
                traceId: null,
              },
              serverConfig: null,
              refusedRouteIds: [],
            },
          ]),
        );
      }
      if (atom === mocks.hostPressureAtom) {
        return new Map([...mocks.configs].map(([id, config]) => [id, config.hostPressure]));
      }
      if (atom === mocks.canMoveThreadsAtom) {
        return mocks.canMoveThreads;
      }
      return (actual.useAtomValue as (...args: ReadonlyArray<unknown>) => unknown)(atom, ...rest);
    },
  };
});

vi.mock("~/state/entities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/entities")>()),
  useServerConfigs: () => mocks.configs,
  useQuietThreadShell: (threadRef: { environmentId: EnvironmentId; threadId: ThreadId } | null) => {
    if (threadRef === null) return null;
    return mocks.threadShells.get(threadRef.threadId) ?? null;
  },
}));

vi.mock("~/state/threadHandoff", () => ({
  canMoveThreadsAtom: () => mocks.canMoveThreadsAtom,
  openThreadHandoffDialog: mocks.openThreadHandoffDialog,
}));

vi.mock("~/components/chat/useForceStopThread", () => ({
  useForceStopThread: () => ({
    canForceStop: mocks.canForceStop,
    stoppingThreadId: null,
    forceStopThread: mocks.forceStopThread,
  }),
}));

import { HostPressureToastCoordinator } from "./HostPressureToastCoordinator";

function setMachines(
  machines: Record<string, Partial<HostPressure>>,
  options: {
    readonly disconnected?: ReadonlyArray<string>;
    readonly threadTitles?: Record<string, string>;
    readonly threadShells?: Record<string, Partial<MockThreadShell> & { readonly title: string }>;
  } = {},
) {
  mocks.disconnected = new Set((options.disconnected ?? []).map((id) => EnvironmentId.make(id)));
  const shells = new Map<string, MockThreadShell>();
  for (const [id, title] of Object.entries(options.threadTitles ?? {})) {
    shells.set(id, {
      title,
      archivedAt: null,
      handoff: null,
      runtime: { status: "idle" },
      source: {},
      pendingBackgroundTasks: [],
    });
  }
  for (const [id, shell] of Object.entries(options.threadShells ?? {})) {
    shells.set(id, {
      archivedAt: null,
      handoff: null,
      runtime: { status: "idle" },
      source: {},
      pendingBackgroundTasks: [],
      ...shell,
    });
  }
  mocks.threadShells = shells;
  mocks.configs = new Map(
    Object.entries(machines).map(([label, pressure]) => [
      EnvironmentId.make(label),
      {
        environment: { label, capabilities: { threadHandoffBlocked: true } },
        hostPressure: {
          ...CALM_HOST_PRESSURE,
          ...pressure,
        },
      },
    ]),
  );
}

function setup(
  machines: Record<string, Partial<HostPressure>>,
  options: {
    readonly disconnected?: ReadonlyArray<string>;
    readonly threadTitles?: Record<string, string>;
    readonly threadShells?: Record<string, Partial<MockThreadShell> & { readonly title: string }>;
  } = {},
) {
  window.localStorage.removeItem(HOST_PRESSURE_DISMISSALS_KEY);
  mocks.canForceStop = true;
  mocks.canMoveThreads = true;
  mocks.forceStopThread.mockReset().mockResolvedValue(undefined);
  mocks.openThreadHandoffDialog.mockReset();
  setMachines(machines, options);
}

const RoutedContent = createContext<ReactNode>(null);

function RoutedShell() {
  return (
    <>
      {use(RoutedContent)}
      <Outlet />
    </>
  );
}

function createSettingsScopedRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: RoutedShell });
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "settings",
    validateSearch: validateSettingsRouteSearch,
    search: { middlewares: [retainSettingsScope] },
    component: () => <Outlet />,
  });
  const generalRoute = createRoute({
    getParentRoute: () => settingsRoute,
    path: "general",
    component: () => null,
  });
  const worktreesRoute = createRoute({
    getParentRoute: () => settingsRoute,
    path: "worktrees",
    component: () => null,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([settingsRoute.addChildren([generalRoute, worktreesRoute])]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
    disableGlobalCatchBoundary: true,
  });
}

describe("HostPressureToastCoordinator", () => {
  it("renders severe disk warnings in ToastProvider only and scopes Worktrees settings to the strained machine", async () => {
    using _cleanup = {
      [Symbol.dispose]: () => window.localStorage.removeItem(HOST_PRESSURE_DISMISSALS_KEY),
    };

    setup({
      "Mac mini": {
        disk: "severe",
        diskFreeBytes: 4_200_000_000,
        severeSince: { disk: 1_000 },
      },
    });
    const router = createSettingsScopedRouter(
      "/settings/general?machine=other-machine&project=proj-a",
    );
    await router.load();
    const renderTree = () => (
      <RoutedContent
        value={
          <SharedTooltipProvider>
            <SidebarProvider>
              <ToastProvider>
                <SidebarChromeFooter isElectron={false} />
                <HostPressureToastCoordinator />
              </ToastProvider>
            </SidebarProvider>
          </SharedTooltipProvider>
        }
      >
        <RouterProvider router={router} />
      </RoutedContent>
    );
    // Mounts the real retainSettingsScope middleware so a missing explicit scope reset fails.
    await using screen = await render(renderTree(), { router: false });

    await expect.element(page.getByText("Mac mini is almost out of disk space")).toBeVisible();
    expect(screen.container.querySelector("[data-host-pressure]")).toBeNull();

    const worktreesButton = page.getByRole("button", { name: "Worktrees" });
    await expect.element(worktreesButton).toBeVisible();
    await userEvent.click(worktreesButton);
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/worktrees");
      expect(router.state.location.hash).toBe("storage-worktrees");
      expect(router.state.location.search).toEqual({ machine: "Mac mini" });
    });

    // When a second machine is also low on disk, clicking Worktrees clears the single-machine scope.
    setMachines({
      "Mac mini": {
        disk: "severe",
        diskFreeBytes: 4_200_000_000,
        severeSince: { disk: 1_000 },
      },
      "prod-linux-01": {
        disk: "severe",
        diskFreeBytes: 1_800_000_000,
        severeSince: { disk: 1_000 },
      },
    });
    await screen.rerender(renderTree());

    await expect.element(page.getByText("2 machines are almost out of disk space")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Worktrees" }));
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/worktrees");
      expect(router.state.location.hash).toBe("storage-worktrees");
      expect(router.state.location.search).toEqual({});
    });
  });

  it("shows expandable Linux agent rows with thread navigation, Move, and Force stop, then clears actions and details in place", async () => {
    using _cleanup = {
      [Symbol.dispose]: () => window.localStorage.removeItem(HOST_PRESSURE_DISMISSALS_KEY),
    };
    const heavyThreadId = ThreadId.make("thread-heavy");
    const blockedThreadId = ThreadId.make("thread-blocked");
    setup(
      {
        "prod-linux-01": {
          memory: "severe",
          disk: "severe",
          diskFreeBytes: 2_500_000_000,
          severeSince: { memory: 1_000, disk: 1_000 },
          heaviestAgents: [
            {
              threadId: heavyThreadId,
              agent: "codex",
              memoryBytes: 6_400_000_000,
              cpuCores: 2,
            },
            {
              threadId: blockedThreadId,
              agent: "claude",
              memoryBytes: 4_200_000_000,
              cpuCores: 1,
            },
          ],
        },
      },
      {
        threadShells: {
          [heavyThreadId]: { title: "Refactor indexing worker" },
          [blockedThreadId]: { title: "Held follow-up thread", source: { handoffBlocked: true } },
        },
      },
    );

    await using screen = await render(
      <ToastProvider>
        <HostPressureToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("prod-linux-01 is low on memory")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Worktrees" })).toBeVisible();

    const showDetails = page.getByRole("button", { name: "Show details" });
    await expect.element(showDetails).toBeVisible();
    await userEvent.click(showDetails);

    const threadButton = page.getByRole("button", { name: "Refactor indexing worker" });
    await expect.element(threadButton).toBeVisible();
    // Only the idle unblocked thread gets Move; the blocked thread omits it.
    const moveButtons = page.getByRole("button", { name: "Move", exact: true });
    await expect.element(moveButtons).toBeVisible();
    expect(moveButtons.elements()).toHaveLength(1);
    await userEvent.click(moveButtons);
    expect(mocks.openThreadHandoffDialog).toHaveBeenCalledExactlyOnceWith({
      environmentId: EnvironmentId.make("prod-linux-01"),
      threadId: heavyThreadId,
    });

    const forceStopButton = page.getByRole("button", { name: "Force stop" }).first();
    await expect.element(forceStopButton).toBeVisible();
    await userEvent.click(forceStopButton);
    expect(mocks.forceStopThread).toHaveBeenCalledExactlyOnceWith(heavyThreadId);

    await userEvent.click(threadButton);
    await vi.waitFor(() => {
      expect(screen.router!.state.location.pathname).toBe(`/prod-linux-01/${heavyThreadId}`);
    });

    // Updating in place to memory-only with no agent list clears both the Worktrees button and details toggle.
    setMachines({
      "prod-linux-01": {
        memory: "severe",
        disk: "none",
        heaviestAgents: [],
        severeSince: { memory: 1_000 },
      },
    });
    await screen.rerender(
      <ToastProvider>
        <HostPressureToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("prod-linux-01 is low on memory")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Worktrees" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Show details" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Hide details" }))
      .not.toBeInTheDocument();
  });

  it("persists manual dismissal for the episode without saving programmatic closes on /welcome or unmount", async () => {
    using _cleanup = {
      [Symbol.dispose]: () => window.localStorage.removeItem(HOST_PRESSURE_DISMISSALS_KEY),
    };
    setup({
      "Mac mini": {
        disk: "severe",
        diskFreeBytes: 3_000_000_000,
        severeSince: { disk: 1_000 },
      },
    });

    await using screen = await render(
      <ToastProvider>
        <HostPressureToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Mac mini is almost out of disk space")).toBeVisible();

    // Navigating to /welcome closes programmatically without persisting dismissal.
    await screen.router!.navigate({ href: "/welcome" });
    await expect
      .element(page.getByText("Mac mini is almost out of disk space"))
      .not.toBeInTheDocument();
    expect(window.localStorage.getItem(HOST_PRESSURE_DISMISSALS_KEY)).toBeNull();

    // Leaving /welcome brings the toast back.
    await screen.router!.navigate({ href: "/" });
    await expect.element(page.getByText("Mac mini is almost out of disk space")).toBeVisible();

    // Manual dismiss saves dismissal for episode 1_000.
    await userEvent.click(page.getByRole("button", { name: "Dismiss notification" }));
    await expect
      .element(page.getByText("Mac mini is almost out of disk space"))
      .not.toBeInTheDocument();
    const saved = window.localStorage.getItem(HOST_PRESSURE_DISMISSALS_KEY);
    expect(saved).toContain('"kind":"disk"');
    expect(saved).toContain('"since":1000');

    // A new severeSince episode shows the warning again.
    setMachines({
      "Mac mini": {
        disk: "severe",
        diskFreeBytes: 3_000_000_000,
        severeSince: { disk: 90_000 },
      },
    });
    await screen.rerender(
      <ToastProvider>
        <HostPressureToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Mac mini is almost out of disk space")).toBeVisible();

    // Programmatic unmount must not record dismissal for episode 90_000.
    await screen.unmount();
    expect(window.localStorage.getItem(HOST_PRESSURE_DISMISSALS_KEY)).toBe(saved);
  });

  it("renders macOS agent memory details, shared provider rows, and multi-machine macOS breakdown in ToastProvider", async () => {
    using _cleanup = {
      [Symbol.dispose]: () => window.localStorage.removeItem(HOST_PRESSURE_DISMISSALS_KEY),
    };
    const macThreadId = ThreadId.make("thread-mac-heavy");
    setup(
      {
        "Mac mini": {
          memory: "elevated",
          macOSMemory: { since: 5_000, agentBytes: 9_000_000_000 },
          severeSince: {},
          heaviestAgents: [
            {
              threadId: macThreadId,
              agent: "claude",
              memoryBytes: 6_000_000_000,
              cpuCores: null,
            },
            {
              threadId: null,
              agent: "codex",
              memoryBytes: 3_000_000_000,
              cpuCores: null,
            },
          ],
        },
      },
      {
        threadTitles: { [macThreadId]: "Build release pipeline" },
      },
    );

    await using screen = await render(
      <ToastProvider>
        <HostPressureToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("Mac mini is low on memory")).toBeVisible();
    await expect
      .element(
        page.getByText(
          "Local agents and their tools use about 8.38 GB. macOS can include this in Bottega’s memory total.",
        ),
      )
      .toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Show details" }));
    await expect
      .element(page.getByRole("button", { name: "Build release pipeline" }))
      .toBeVisible();
    await expect.element(page.getByText("codex (shared)")).toBeVisible();

    // Multi-machine details include the macOS agent memory breakdown for the macOS host.
    setMachines(
      {
        "Mac mini": {
          memory: "elevated",
          macOSMemory: { since: 5_000, agentBytes: 9_000_000_000 },
          severeSince: {},
          heaviestAgents: [
            {
              threadId: macThreadId,
              agent: "claude",
              memoryBytes: 6_000_000_000,
              cpuCores: null,
            },
          ],
        },
        "prod-linux-01": {
          disk: "severe",
          diskFreeBytes: 2_000_000_000,
          severeSince: { disk: 1_000 },
        },
      },
      {
        threadTitles: { [macThreadId]: "Build release pipeline" },
      },
    );
    await screen.rerender(
      <ToastProvider>
        <HostPressureToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("2 machines need attention")).toBeVisible();
    await expect
      .element(
        page.getByText(
          "Local agents and their tools use about 8.38 GB. macOS can include this in Bottega’s memory total.",
        ),
      )
      .toBeVisible();
  });
});
