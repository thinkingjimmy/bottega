/**
 * [INPUT]: BottegaDeviceWorkspace with mocked stream/device RPC hooks and client settings.
 * [OUTPUT]: Browser tests covering pure-floating Tools popover, Flat view border switch, and multi-device Compare with memory guardrail.
 * [POS]: Browser tests for apps/web/src/bottega/device/BottegaDeviceWorkspace.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState, DeviceSummary } from "@t3tools/contracts/device";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { render } from "../../../test/render";
import { useDeviceWorkspaceStore } from "./deviceWorkspaceStore";

const mocks = vi.hoisted(() => ({
  openCalls: [] as Array<unknown>,
  closeCalls: [] as Array<unknown>,
  controlActions: [] as Array<unknown>,
  flatFrameSeen: new Map<string, boolean>(),
}));

vi.mock("~/components/device/DeviceStreamView", () => ({
  DeviceStreamView: (props: {
    readonly deviceId: string;
    readonly deviceName?: string;
    readonly flatFrame?: boolean;
    readonly renderControls?: (view: {
      phone: boolean;
      streaming: boolean;
      phoneUnavailableReason: string | null;
      showPhone: () => void;
      showFlat: () => void;
      resetView: () => void;
      keyboard: null;
      handle: null;
    }) => ReactNode;
  }) => {
    mocks.flatFrameSeen.set(props.deviceId, Boolean(props.flatFrame));
    return (
      <div
        data-testid={`mock-stream-${props.deviceId}`}
        data-flat-frame={props.flatFrame ? "on" : "off"}
        className="relative size-full"
      >
        <span>{props.deviceName}</span>
        {props.renderControls?.({
          phone: false,
          streaming: true,
          phoneUnavailableReason: null,
          showPhone: () => {},
          showFlat: () => {},
          resetView: () => {},
          keyboard: null,
          handle: null,
        })}
      </div>
    );
  },
}));

vi.mock("~/components/device/useDeviceControls", () => ({
  useDeviceControls: () => ({
    detail: {
      settings: {
        appearance: "light",
        textSize: "default",
        liquidGlass: "clear",
        colorFilter: "none",
        reduceMotion: false,
        increaseContrast: false,
        reduceTransparency: false,
        showBorders: false,
        voiceOver: false,
        networkEnabled: true,
      },
    },
    pending: false,
    error: null,
    foregroundApp: { id: "com.example.app" },
    disabled: false,
    act: async (action: unknown) => {
      mocks.controlActions.push(action);
      return true;
    },
  }),
}));

vi.mock("~/state/device", () => ({
  deviceEnvironment: { open: "device.open", close: "device.close" },
  useDeviceHubAccess: () => null,
  refreshDeviceHubAccess: () => {},
}));

vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand:
    (command: unknown) =>
    async (request: { readonly input: { readonly hostId: string; readonly deviceId: string } }) => {
      if (command === "device.open") {
        mocks.openCalls.push(request.input);
        return {
          _tag: "Success" as const,
          value: { hostId: request.input.hostId, deviceId: request.input.deviceId },
        };
      }
      mocks.closeCalls.push(request.input);
      return { _tag: "Success" as const, value: {} };
    },
}));

import { BottegaDeviceWorkspace } from "./BottegaDeviceWorkspace";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("env-1"),
  threadId: ThreadId.make("thread-1"),
};

const iphone: DeviceSummary = {
  hostId: "local",
  id: "iphone-17",
  name: "iPhone 17 Pro",
  platform: "ios",
  version: "iOS 26.5",
  booted: true,
  physical: false,
};

const android: DeviceSummary = {
  hostId: "local",
  id: "android-phone",
  name: "Medium_Phone_API_37.0",
  platform: "android",
  version: "Android 16",
  booted: true,
  physical: false,
};

function makeState(withAndroidSession = false): DeviceServiceState {
  return {
    hosts: [
      {
        id: "local",
        label: "This machine",
        kind: "local",
        platforms: [],
        hubInstalled: true,
        agentDeviceInstalled: true,
      },
      {
        id: "expo",
        label: "Expo Simulator",
        kind: "eas",
        platforms: [],
        hubInstalled: true,
        agentDeviceInstalled: false,
      },
    ],
    hostStatus: "ready",
    hostStatuses: { local: { status: "ready" }, expo: { status: "ready" } },
    devices: [
      iphone,
      android,
      {
        hostId: "expo",
        id: "expo-android",
        name: "Android (Expo Simulator)",
        platform: "android",
        version: "Cloud",
        booted: false,
        physical: false,
      },
    ],
    sessions: [
      {
        hostId: "local",
        deviceId: "iphone-17",
        platform: "ios",
        threadId: threadRef.threadId,
        openedAt: "2026-01-01T00:00:00.000Z",
      },
      ...(withAndroidSession
        ? [
            {
              hostId: "local",
              deviceId: "android-phone",
              platform: "android" as const,
              threadId: threadRef.threadId,
              openedAt: "2026-01-01T00:00:00.000Z",
            },
          ]
        : []),
    ],
    onboardingCompleted: true,
    agentAccessEnabled: true,
    hubBasePath: "/api/device-hub",
    revision: 1,
  };
}

function setup() {
  mocks.openCalls = [];
  mocks.closeCalls = [];
  mocks.controlActions = [];
  mocks.flatFrameSeen.clear();
  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    deviceFlatFrame: true,
  });
  useRightPanelStore.setState({ byThreadKey: {} });
  useDeviceWorkspaceStore.setState({ companionsBySurfaceKey: {} });
}

// router: false because BottegaDeviceWorkspace renders no router links or navigation.
const renderOptions = { router: false } as const;

it("toggles the floating 3-tab Tools popover and updates the flat view border setting", async () => {
  setup();
  await using screen = await render(
    <div style={{ width: 900, height: 760, display: "flex" }}>
      <BottegaDeviceWorkspace
        threadRef={threadRef}
        surfaceId="device:local:iphone-17"
        state={makeState(false)}
        primaryDevice={iphone}
        diagnosticsByHostId={new Map()}
        visible
        onFloatDevice={() => {}}
        onPowerOffPrimary={() => {}}
      />
    </div>,
    renderOptions,
  );

  await expect
    .element(screen.getByTestId("mock-stream-iphone-17"))
    .toHaveAttribute("data-flat-frame", "on");

  await userEvent.click(screen.getByTestId("device-tools-trigger"));
  await expect.element(screen.getByTestId("device-tools-popover")).toBeVisible();

  await userEvent.click(screen.getByRole("switch", { name: "Flat view border" }));
  expect(getClientSettings().deviceFlatFrame).toBe(false);
  await expect
    .element(screen.getByTestId("mock-stream-iphone-17"))
    .toHaveAttribute("data-flat-frame", "off");

  await userEvent.click(screen.getByRole("tab", { name: "App" }));
  await expect.element(screen.getByText("com.example.app")).toBeVisible();

  // Clicking Tools a second time closes the floating popover.
  await userEvent.click(screen.getByTestId("device-tools-trigger"));
  await expect.element(screen.getByTestId("device-tools-popover")).not.toBeInTheDocument();
});

it("shows the neutral local memory guardrail and adds a cross-platform Android device side-by-side", async () => {
  setup();
  await using screen = await render(
    <div style={{ width: 900, height: 760, display: "flex" }}>
      <BottegaDeviceWorkspace
        threadRef={threadRef}
        surfaceId="device:local:iphone-17"
        state={makeState(false)}
        primaryDevice={iphone}
        diagnosticsByHostId={new Map()}
        visible
        onFloatDevice={() => {}}
        onPowerOffPrimary={() => {}}
      />
    </div>,
    renderOptions,
  );

  await userEvent.click(screen.getByTestId("device-compare-trigger"));
  await expect.element(screen.getByTestId("device-add-popover")).toBeVisible();
  await expect.element(screen.getByTestId("device-memory-soft-guard")).toBeVisible();
  await expect.element(screen.getByText("Zero local RAM")).toBeVisible();

  // Booted Android simulator uses plain "Open" verb, stopped Expo uses "Start".
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(mocks.openCalls).toHaveLength(1);

  await screen.rerender(
    <div style={{ width: 900, height: 760, display: "flex" }}>
      <BottegaDeviceWorkspace
        threadRef={threadRef}
        surfaceId="device:local:iphone-17"
        state={makeState(true)}
        primaryDevice={iphone}
        diagnosticsByHostId={new Map()}
        visible
        onFloatDevice={() => {}}
        onPowerOffPrimary={() => {}}
      />
    </div>,
  );

  await expect.element(screen.getByTestId("device-stage-pane-iphone-17")).toBeVisible();
  await expect.element(screen.getByTestId("device-stage-pane-android-phone")).toBeVisible();
});

it("anchors the bottom device dock to the workspace bottom without overlapping the device stage", async () => {
  setup();
  await using screen = await render(
    <div style={{ width: 900, height: 760, display: "flex" }}>
      <BottegaDeviceWorkspace
        threadRef={threadRef}
        surfaceId="device:local:iphone-17"
        state={makeState(false)}
        primaryDevice={iphone}
        diagnosticsByHostId={new Map()}
        visible
        onFloatDevice={() => {}}
        onPowerOffPrimary={() => {}}
      />
    </div>,
    renderOptions,
  );

  const dock = screen.getByRole("complementary", { name: "Device controls" });
  await expect.element(dock).toBeVisible();
  const workspaceRect = screen
    .getByTestId("bottega-device-workspace")
    .element()
    .getBoundingClientRect();
  const stagePaneRect = screen
    .getByTestId("device-stage-pane-iphone-17")
    .element()
    .getBoundingClientRect();
  const dockRect = dock.element().getBoundingClientRect();

  // Dock must sit cleanly below the device stage (never overlapping the phone) and near the workspace bottom.
  expect(dockRect.top).toBeGreaterThanOrEqual(stagePaneRect.bottom - 1);
  expect(workspaceRect.bottom - dockRect.bottom).toBeLessThanOrEqual(20);

  // Top-right Compare and Tools triggers share cursor-pointer and pill styling with the bottom dock.
  const compareButton = screen.getByTestId("device-compare-trigger").element();
  const toolsButton = screen.getByTestId("device-tools-trigger").element();
  expect(getComputedStyle(compareButton).cursor).toBe("pointer");
  expect(getComputedStyle(toolsButton).cursor).toBe("pointer");

  // Hovering dock icons shows tooltips briskly and hands off to adjacent buttons.
  await userEvent.hover(screen.getByRole("button", { name: "Power off device" }));
  await expect.element(page.getByText("Power off device")).toBeVisible();

  await userEvent.hover(screen.getByRole("button", { name: "Float device over chat" }));
  await expect.element(page.getByText("Float device over chat")).toBeVisible();
});
