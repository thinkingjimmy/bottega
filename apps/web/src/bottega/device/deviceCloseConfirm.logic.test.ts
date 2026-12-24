/**
 * [INPUT]: Pure device tab close target resolution and close policy functions.
 * [OUTPUT]: Unit test suite covering stoppable device detection, companion devices, and close preferences.
 * [POS]: Unit tests for apps/web/src/bottega/device/deviceCloseConfirm.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import { describe, expect, it } from "vite-plus/test";

import type { RightPanelSurface } from "~/rightPanelStore";
import { resolveClosingDeviceTargets, resolveDeviceClosePolicy } from "./deviceCloseConfirm.logic";

const threadA = ThreadId.make("thread-a");
const threadB = ThreadId.make("thread-b");

const baseState: DeviceServiceState = {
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
    {
      hostId: "local",
      id: "ios-1",
      name: "iPhone 17 Pro",
      platform: "ios",
      version: "iOS 26.5",
      booted: true,
      physical: false,
    },
    {
      hostId: "local",
      id: "android-1",
      name: "Medium_Phone_API_37.0",
      platform: "android",
      version: "Android 16",
      booted: true,
      physical: false,
    },
    {
      hostId: "local",
      id: "ios-stopped",
      name: "iPhone 16",
      platform: "ios",
      version: "iOS 26.0",
      booted: false,
      physical: false,
    },
    {
      hostId: "local",
      id: "ios-usb",
      name: "Physical iPhone",
      platform: "ios",
      version: "iOS 26.5",
      booted: true,
      physical: true,
    },
  ],
  sessions: [
    {
      hostId: "local",
      deviceId: "ios-1",
      platform: "ios",
      threadId: threadA,
      openedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      hostId: "local",
      deviceId: "android-1",
      platform: "android",
      threadId: threadA,
      openedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      hostId: "local",
      deviceId: "ios-stopped",
      platform: "ios",
      threadId: threadA,
      openedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      hostId: "local",
      deviceId: "ios-usb",
      platform: "ios",
      threadId: threadA,
      openedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      hostId: "local",
      deviceId: "ios-1",
      platform: "ios",
      threadId: threadB,
      openedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  onboardingCompleted: true,
  agentAccessEnabled: true,
  hubBasePath: "/api/device-hub",
  revision: 1,
};

describe("resolveClosingDeviceTargets", () => {
  it("returns stoppable booted primary and companion simulators on the closing tab", () => {
    const surface: RightPanelSurface = {
      id: "device:local:ios-1",
      kind: "device",
      target: { hostId: "local", deviceId: "ios-1", platform: "ios", name: "iPhone 17 Pro" },
    };
    const targets = resolveClosingDeviceTargets({
      surfaces: [surface],
      deviceState: baseState,
      threadId: threadA,
      companionsForSurface: () => [
        { hostId: "local", deviceId: "android-1" },
        { hostId: "local", deviceId: "ios-stopped" },
        { hostId: "local", deviceId: "ios-usb" },
      ],
    });

    expect(targets.map((entry) => entry.device.id)).toEqual(["ios-1", "android-1"]);
    expect(targets[0]?.hostLabel).toBe("This machine");
  });

  it("ignores the generic device picker surface and non-device surfaces", () => {
    const targets = resolveClosingDeviceTargets({
      surfaces: [
        { id: "device", kind: "device" },
        { id: "diff", kind: "diff" },
      ],
      deviceState: baseState,
      threadId: threadA,
      companionsForSurface: () => [],
    });

    expect(targets).toEqual([]);
  });

  it("returns empty when the device session belongs only to a different thread", () => {
    const surface: RightPanelSurface = {
      id: "device:local:android-1",
      kind: "device",
      target: {
        hostId: "local",
        deviceId: "android-1",
        platform: "android",
        name: "Medium_Phone_API_37.0",
      },
    };
    const targets = resolveClosingDeviceTargets({
      surfaces: [surface],
      deviceState: baseState,
      threadId: threadB,
      companionsForSurface: () => [],
    });

    expect(targets).toEqual([]);
  });
});

describe("resolveDeviceClosePolicy", () => {
  it("maps client close preferences to policy actions", () => {
    void EnvironmentId.make("env");
    expect(resolveDeviceClosePolicy("ask")).toBe("prompt");
    expect(resolveDeviceClosePolicy("stop")).toBe("stop");
    expect(resolveDeviceClosePolicy("keep")).toBe("keep");
  });
});
