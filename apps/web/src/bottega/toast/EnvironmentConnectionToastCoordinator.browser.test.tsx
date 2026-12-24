/**
 * [INPUT]: Mocked environment presentations, availability map, thread route target, and real ToastProvider.
 * [OUTPUT]: Browser tests verifying lightweight reconnecting toast rendering, focus mutual exclusion, offline action upgrade and clearing, recovery closure, and per-host dismissal.
 * [POS]: Component-level browser coverage for EnvironmentConnectionToastCoordinator.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { ToastProvider } from "~/components/ui/toast";
import type { EnvironmentPresentation } from "~/state/environments";
import type { ThreadRouteTarget } from "~/threadRoutes";
import { render } from "../../../test/render";

const mockState = vi.hoisted(() => ({
  isReady: true,
  environments: [] as ReadonlyArray<EnvironmentPresentation>,
  availabilityById: new Map<EnvironmentId, EnvironmentListIssue>(),
  routeTarget: null as ThreadRouteTarget | null,
  deadlinePassed: false,
  retryNow: vi.fn().mockResolvedValue({ _tag: "Success", value: undefined }),
}));

vi.mock("~/state/environments", () => ({
  useEnvironments: () => ({
    isReady: mockState.isReady,
    networkStatus: "online",
    environments: mockState.environments,
    presentationById: new Map(
      mockState.environments.map(
        (environment) => [environment.environmentId, environment] as const,
      ),
    ),
  }),
  useEnvironmentAvailabilityById: () => mockState.availabilityById,
}));

vi.mock("~/hooks/useThreadRouteTarget", () => ({
  useThreadRouteTarget: () => mockState.routeTarget,
}));

vi.mock("~/hooks/useDeadline", () => ({
  useDeadlinePassed: (deadlineMs: number | null) => deadlineMs !== null && mockState.deadlinePassed,
}));

vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: () => mockState.retryNow,
}));

import { EnvironmentConnectionToastCoordinator } from "./EnvironmentConnectionToastCoordinator";

const localMac = EnvironmentId.make("env-local-mbp");
const macMini = EnvironmentId.make("env-mac-mini");

function makeEnv(
  environmentId: EnvironmentId,
  label: string,
  phase: EnvironmentPresentation["connection"]["phase"],
): EnvironmentPresentation {
  return {
    environmentId,
    label,
    displayUrl: null,
    relayManaged: true,
    entry: {
      enabled: true,
      target: { _tag: "RelayConnectionTarget", environmentId, label },
    } as unknown as EnvironmentPresentation["entry"],
    connection: { phase, error: null, traceId: null },
    serverConfig: null,
    refusedRouteIds: [],
  };
}

function setup() {
  mockState.isReady = true;
  mockState.environments = [
    makeEnv(localMac, "MacBook Pro", "connected"),
    makeEnv(macMini, "Mac mini", "reconnecting"),
  ];
  mockState.availabilityById = new Map<EnvironmentId, EnvironmentListIssue>([
    [macMini, "reconnecting"],
  ]);
  mockState.routeTarget = {
    kind: "server",
    threadRef: { environmentId: localMac, threadId: ThreadId.make("thread-local") },
  };
  mockState.deadlinePassed = false;
  mockState.retryNow.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
}

describe("EnvironmentConnectionToastCoordinator", () => {
  it("shows a compact reconnecting toast, yields on focus, upgrades to offline, clears buttons on reconnecting, and closes on recovery", async () => {
    setup();
    await using screen = await render(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("Reconnecting Mac mini")).not.toBeInTheDocument();

    // Grace elapsed -> compact loading toast appears with NO action buttons.
    mockState.deadlinePassed = true;
    await screen.rerender(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Reconnecting Mac mini")).toBeVisible();
    await expect.element(page.getByText("Restoring in the background.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Reconnect" })).not.toBeInTheDocument();

    // Focusing a thread on Mac mini immediately yields the toast to the composer strip.
    mockState.routeTarget = {
      kind: "server",
      threadRef: { environmentId: macMini, threadId: ThreadId.make("thread-mini") },
    };
    await screen.rerender(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Reconnecting Mac mini")).not.toBeInTheDocument();

    // Returning to online MacBook while Mac mini is offline shows actions.
    mockState.routeTarget = {
      kind: "server",
      threadRef: { environmentId: localMac, threadId: ThreadId.make("thread-local") },
    };
    mockState.environments = [
      makeEnv(localMac, "MacBook Pro", "connected"),
      makeEnv(macMini, "Mac mini", "offline"),
    ];
    mockState.availabilityById = new Map<EnvironmentId, EnvironmentListIssue>([
      [macMini, "offline"],
    ]);
    await screen.rerender(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Mac mini is offline")).toBeVisible();
    const reconnectButton = page.getByRole("button", { name: "Reconnect" });
    await expect.element(reconnectButton).toBeVisible();
    await userEvent.click(reconnectButton);
    expect(mockState.retryNow).toHaveBeenCalledWith(macMini);

    // Moving from offline back to reconnecting clears stale Reconnect and Connect buttons in place.
    mockState.environments = [
      makeEnv(localMac, "MacBook Pro", "connected"),
      makeEnv(macMini, "Mac mini", "reconnecting"),
    ];
    mockState.availabilityById = new Map<EnvironmentId, EnvironmentListIssue>([
      [macMini, "reconnecting"],
    ]);
    await screen.rerender(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Reconnecting Mac mini")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Reconnect" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Connect" })).not.toBeInTheDocument();

    // Recovery closes the outage toast directly.
    mockState.environments = [
      makeEnv(localMac, "MacBook Pro", "connected"),
      makeEnv(macMini, "Mac mini", "connected"),
    ];
    mockState.availabilityById = new Map();
    await screen.rerender(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Reconnecting Mac mini")).not.toBeInTheDocument();
  });

  it("respects manual dismiss for that host until it recovers", async () => {
    setup();
    mockState.deadlinePassed = true;
    await using screen = await render(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("Reconnecting Mac mini")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Dismiss notification" }));
    await expect.element(page.getByText("Reconnecting Mac mini")).not.toBeInTheDocument();

    mockState.environments = [
      makeEnv(localMac, "MacBook Pro", "connected"),
      makeEnv(macMini, "Mac mini", "offline"),
    ];
    mockState.availabilityById = new Map<EnvironmentId, EnvironmentListIssue>([
      [macMini, "offline"],
    ]);
    await screen.rerender(
      <ToastProvider>
        <EnvironmentConnectionToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Mac mini is offline")).not.toBeInTheDocument();
  });
});
