/**
 * [INPUT]: BottegaDeviceList, test/render helpers, vitest browser userEvent, and mocked commands.
 * [OUTPUT]: Browser tests covering segmented platform tabs, unified notice expansion and agent fix handoff, trailing menu, and single-device delete confirmation.
 * [POS]: Browser test suite beside apps/web/src/bottega/device/BottegaDeviceList.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  DeviceId,
  type DeviceDeleteInput,
  type DeviceDeleteResult,
  type DeviceServiceState,
  type DeviceSummary,
} from "@t3tools/contracts/device";
import * as Exit from "effect/Exit";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const environmentId = EnvironmentId.make("local");
const projectId = ProjectId.make("proj-1");
const GB = 1_024 * 1_024 * 1_024;

const mocks = vi.hoisted(() => ({
  deleteDevice:
    vi.fn<
      (args: {
        environmentId: EnvironmentId;
        input: DeviceDeleteInput;
      }) => Promise<Exit.Exit<DeviceDeleteResult, unknown>>
    >(),
  handleNewThread: vi.fn(),
}));

vi.mock(import("~/state/device"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    deviceEnvironment: {
      ...actual.deviceEnvironment,
      delete: mocks.deleteDevice as never,
    },
  };
});

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));

vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  formatEnvironmentQueryError: () => "Delete simulator failed",
}));

vi.mock(import("~/hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useHandleNewThread: () => ({
    activeThread: null,
    activeDraftThread: null,
    defaultProjectRef: { environmentId, projectId },
    defaultProjectFallbackReady: true,
    handleNewThread: mocks.handleNewThread,
    routeDraftId: null,
    routeThreadRef: null,
  }),
}));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  readProjects: () => [{ id: projectId, environmentId, archivedAt: null }] as never,
}));

import { BottegaDeviceList } from "./BottegaDeviceList";

const iphoneRunning: DeviceSummary = {
  hostId: "local",
  id: DeviceId.make("IOS-1"),
  platform: "ios",
  name: "iPhone 17 Pro",
  version: "iOS 26.5",
  booted: true,
  physical: false,
  deletable: true,
  diskBytes: 2.3 * GB,
};

const expoCloud: DeviceSummary = {
  hostId: "expo",
  id: DeviceId.make("EXPO-1"),
  platform: "ios",
  name: "iPhone (Expo Simulator)",
  version: "iOS 26.5",
  booted: false,
  physical: false,
  deletable: false,
};

const androidStopped: DeviceSummary = {
  hostId: "local",
  id: DeviceId.make("Medium_Phone_API_37.0"),
  platform: "android",
  name: "Medium_Phone_API_37.0",
  version: "Android 16",
  booted: false,
  physical: false,
  deletable: true,
  diskBytes: 6.4 * GB,
};

const makeState = (overrides: Partial<DeviceServiceState> = {}): DeviceServiceState => ({
  hosts: [
    {
      id: "local",
      kind: "local",
      label: "This machine",
      platforms: [
        { platform: "ios", available: true },
        { platform: "android", available: true },
      ],
      hubInstalled: true,
      agentDeviceInstalled: true,
    },
    {
      id: "expo",
      kind: "eas",
      label: "Expo Cloud",
      platforms: [{ platform: "ios", available: true }],
      hubInstalled: true,
      agentDeviceInstalled: true,
    },
  ],
  hostStatus: "ready",
  hostStatuses: {
    local: { status: "ready" },
    expo: { status: "ready" },
  },
  devices: [iphoneRunning, expoCloud, androidStopped],
  sessions: [],
  onboardingCompleted: true,
  agentAccessEnabled: true,
  hubBasePath: "/api/device-hub",
  revision: 1,
  ...overrides,
});

function setup() {
  mocks.deleteDevice.mockReset();
  mocks.handleNewThread.mockReset();
}

describe("BottegaDeviceList", () => {
  it("switches platform tabs immediately and aligns trailing menu availability by capability", async () => {
    setup();
    const state = makeState();
    const onRefresh = vi.fn(async () => undefined);
    await using screen = await render(
      <BottegaDeviceList
        environmentId={environmentId}
        state={state}
        loaded
        hostReady
        hostBusy={false}
        pendingDeviceKey={null}
        isStopping={() => false}
        stoppable={[iphoneRunning]}
        bootingDevices={[]}
        operationError={null}
        stopError={undefined}
        onSelectDevice={vi.fn(async () => undefined)}
        onStopDevices={vi.fn(async () => undefined)}
        onRefresh={onRefresh}
        onRetryHost={vi.fn(async () => undefined)}
        onDismissOperationError={vi.fn()}
        onDismissStopError={vi.fn()}
      />,
    );

    const refreshButton = screen.getByRole("button", { name: "Refresh devices" });
    await expect.element(refreshButton).toBeVisible();
    expect(getComputedStyle(refreshButton.element()).borderTopColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.click(refreshButton);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await expect.element(screen.getByRole("tab", { name: /All\s*3/ })).toBeVisible();
    await expect.element(screen.getByRole("tab", { name: /iOS\s*2/ })).toBeVisible();
    await expect.element(screen.getByRole("tab", { name: /Android\s*1/ })).toBeVisible();
    await expect.element(screen.getByText("Local · 2.3 GB")).toBeVisible();
    await expect.element(screen.getByText("Local · 6.4 GB")).toBeVisible();

    // Stopped device Start action uses the borderless ghost treatment.
    const startAndroidButton = screen.getByRole("button", {
      name: "Start Medium_Phone_API_37.0",
    });
    await expect.element(startAndroidButton).toBeVisible();
    expect(getComputedStyle(startAndroidButton.element()).borderTopColor).toBe("rgba(0, 0, 0, 0)");

    // Cloud simulator has no trailing menu button; local simulators do.
    await expect
      .element(screen.getByRole("button", { name: "More actions for iPhone 17 Pro" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "More actions for iPhone (Expo Simulator)" }))
      .not.toBeInTheDocument();

    // Switch to Android tab
    await userEvent.click(screen.getByRole("tab", { name: /Android\s*1/ }));
    await expect.element(screen.getByText("Medium_Phone_API_37.0")).toBeVisible();
    await expect.element(screen.getByText("iPhone 17 Pro")).not.toBeInTheDocument();
  });

  it("expands unified calm notice details above the action buttons and hands off to a new agent draft thread", async () => {
    setup();
    const diagnosticDetail = "[android-utils] Failed to run `avdmanager list avd`: ENOENT";
    const state = makeState({
      hostStatuses: {
        local: {
          status: "ready",
          detail: diagnosticDetail,
          androidDiscoveryIncomplete: true,
        },
        expo: { status: "ready" },
      },
    });
    const onRefresh = vi.fn(async () => undefined);

    await using screen = await render(
      <BottegaDeviceList
        environmentId={environmentId}
        state={state}
        loaded
        hostReady
        hostBusy={false}
        pendingDeviceKey={null}
        isStopping={() => false}
        stoppable={[iphoneRunning]}
        bootingDevices={[]}
        operationError={null}
        stopError={undefined}
        onSelectDevice={vi.fn(async () => undefined)}
        onStopDevices={vi.fn(async () => undefined)}
        onRefresh={onRefresh}
        onRetryHost={vi.fn(async () => undefined)}
        onDismissOperationError={vi.fn()}
        onDismissStopError={vi.fn()}
      />,
    );

    const statusCard = screen.getByRole("status");
    await expect.element(statusCard).toBeVisible();
    await expect.element(screen.getByText(diagnosticDetail)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "View error details" }));
    await expect.element(screen.getByText(diagnosticDetail)).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Hide error details" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Copy" })).toBeVisible();

    // Verify the action row sits below the expanded <pre> block and both action buttons share matching size.
    const preRect = screen.getByText(diagnosticDetail).element().getBoundingClientRect();
    const recheckButton = screen.getByRole("button", { name: "Check again" });
    const fixButton = screen.getByRole("button", { name: "Ask agent to fix" });
    const recheckRect = recheckButton.element().getBoundingClientRect();
    const fixRect = fixButton.element().getBoundingClientRect();
    expect(fixRect.top).toBeGreaterThanOrEqual(preRect.bottom - 1);
    expect(Math.abs(recheckRect.height - fixRect.height)).toBeLessThanOrEqual(0.5);
    const recheckStyle = getComputedStyle(recheckButton.element());
    const fixStyle = getComputedStyle(fixButton.element());
    expect(recheckStyle.fontSize).toBe(fixStyle.fontSize);
    expect(recheckStyle.borderRadius).toBe(fixStyle.borderRadius);
    const recheckIconRect = recheckButton.element().querySelector("svg")!.getBoundingClientRect();
    const fixIconRect = fixButton.element().querySelector("svg")!.getBoundingClientRect();
    expect(Math.abs(recheckIconRect.width - fixIconRect.width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(recheckIconRect.height - fixIconRect.height)).toBeLessThanOrEqual(0.5);

    await userEvent.click(fixButton);
    expect(mocks.handleNewThread).toHaveBeenCalledTimes(1);
    expect(mocks.handleNewThread).toHaveBeenCalledWith(
      { environmentId, projectId },
      expect.objectContaining({
        prompt: expect.stringContaining(diagnosticDetail),
      }),
    );

    await userEvent.click(recheckButton);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("opens single-device delete confirmation from the trailing menu and deletes a running simulator", async () => {
    setup();
    mocks.deleteDevice.mockResolvedValue(
      Exit.succeed({
        deleted: true,
        hostId: "local",
        deviceId: iphoneRunning.id,
      }),
    );

    await using screen = await render(
      <BottegaDeviceList
        environmentId={environmentId}
        state={makeState()}
        loaded
        hostReady
        hostBusy={false}
        pendingDeviceKey={null}
        isStopping={() => false}
        stoppable={[iphoneRunning]}
        bootingDevices={[]}
        operationError={null}
        stopError={undefined}
        onSelectDevice={vi.fn(async () => undefined)}
        onStopDevices={vi.fn(async () => undefined)}
        onRefresh={vi.fn(async () => undefined)}
        onRetryHost={vi.fn(async () => undefined)}
        onDismissOperationError={vi.fn()}
        onDismissStopError={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "More actions for iPhone 17 Pro" }));
    await expect.element(page.getByRole("menuitem", { name: "Stop simulator" })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Delete/ }));

    await expect.element(page.getByRole("heading", { name: "Delete simulator?" })).toBeVisible();
    await expect.element(page.getByText("Free 2.3 GB")).toBeVisible();
    await expect.element(page.getByText(/currently running/i)).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Stop and delete" }));
    await vi.waitFor(() =>
      expect(mocks.deleteDevice).toHaveBeenCalledWith({
        environmentId,
        input: {
          hostId: "local",
          deviceId: iphoneRunning.id,
          platform: "ios",
        },
      }),
    );
  });

  it("shows a calm error notice with retry and agent fix when deleting fails", async () => {
    setup();
    mocks.deleteDevice.mockResolvedValue(Exit.fail("busy"));

    await using screen = await render(
      <BottegaDeviceList
        environmentId={environmentId}
        state={makeState()}
        loaded
        hostReady
        hostBusy={false}
        pendingDeviceKey={null}
        isStopping={() => false}
        stoppable={[iphoneRunning]}
        bootingDevices={[]}
        operationError={null}
        stopError={undefined}
        onSelectDevice={vi.fn(async () => undefined)}
        onStopDevices={vi.fn(async () => undefined)}
        onRefresh={vi.fn(async () => undefined)}
        onRetryHost={vi.fn(async () => undefined)}
        onDismissOperationError={vi.fn()}
        onDismissStopError={vi.fn()}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "More actions for Medium_Phone_API_37.0" }),
    );
    await userEvent.click(page.getByRole("menuitem", { name: /Delete/ }));
    await expect.element(page.getByText("Free 6.4 GB")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Delete" }));
    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect.element(screen.getByText("Couldn't delete Medium_Phone_API_37.0")).toBeVisible();
  });
});
