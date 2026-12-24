/**
 * [INPUT]: Multi-device classification, memory guardrail, and narrow/wide stage layout helpers.
 * [OUTPUT]: Unit test suite verifying grouping, Start/Open verbs, local RAM guardrail, and 2-up/3-up layout.
 * [POS]: Unit tests for apps/web/src/bottega/device/deviceWorkspace.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceServiceState } from "@t3tools/contracts/device";
import { describe, expect, it } from "vite-plus/test";

import {
  classifyWorkspaceAddableDevices,
  countRunningLocalSimulators,
  resolveWorkspaceStageLayout,
  shouldShowLocalMemoryGuard,
} from "./deviceWorkspace.logic";
import { workspaceDeviceKey } from "./deviceWorkspaceStore";

function makeState(overrides?: Partial<DeviceServiceState>): DeviceServiceState {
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
      {
        hostId: "local",
        id: "iphone-17",
        name: "iPhone 17 Pro",
        platform: "ios",
        version: "iOS 26.5",
        booted: true,
        physical: false,
      },
      {
        hostId: "local",
        id: "ipad-pro",
        name: "iPad Pro 13-inch (M5)",
        platform: "ios",
        version: "iOS 26.5",
        booted: true,
        physical: false,
      },
      {
        hostId: "local",
        id: "android-phone",
        name: "Medium_Phone_API_37.0",
        platform: "android",
        version: "Android 16",
        booted: false,
        physical: false,
      },
      {
        hostId: "expo",
        id: "expo-android",
        name: "Android (Expo Simulator)",
        platform: "android",
        version: "Cloud",
        booted: true,
        physical: false,
      },
      {
        hostId: "local",
        id: "usb-iphone",
        name: "My iPhone",
        platform: "ios",
        version: "iOS 26.5",
        booted: true,
        physical: true,
      },
    ],
    sessions: [],
    onboardingCompleted: true,
    agentAccessEnabled: true,
    hubBasePath: "/api/device-hub",
    revision: 1,
    ...overrides,
  };
}

describe("countRunningLocalSimulators & shouldShowLocalMemoryGuard", () => {
  it("counts only local non-physical booted simulators and ignores cloud or physical devices", () => {
    const state = makeState();
    expect(countRunningLocalSimulators(state)).toBe(2);
    expect(shouldShowLocalMemoryGuard(state)).toBe(true);

    const oneLocal = makeState({
      devices: state.devices.map((device) =>
        device.id === "ipad-pro" ? { ...device, booted: false } : device,
      ),
    });
    expect(countRunningLocalSimulators(oneLocal)).toBe(1);
    expect(shouldShowLocalMemoryGuard(oneLocal)).toBe(false);
  });
});

describe("classifyWorkspaceAddableDevices", () => {
  it("groups wide-form, cross-platform, remote cloud, and other local devices with Open/Start/active states", () => {
    const state = makeState();
    const groups = classifyWorkspaceAddableDevices({
      state,
      activeDeviceKeys: new Set([workspaceDeviceKey({ hostId: "local", deviceId: "iphone-17" })]),
      primaryPlatform: "ios",
    });

    expect(groups.wideForm.map((entry) => [entry.device.id, entry.action])).toEqual([
      ["ipad-pro", "open"],
    ]);
    expect(groups.crossPlatform.map((entry) => [entry.device.id, entry.action])).toEqual([
      ["android-phone", "start"],
    ]);
    expect(groups.remoteCloud.map((entry) => [entry.device.id, entry.isLocal])).toEqual([
      ["expo-android", false],
    ]);
    expect(groups.otherLocal.map((entry) => [entry.device.id, entry.action])).toEqual([
      ["iphone-17", "active"],
      ["usb-iphone", "open"],
    ]);
  });
});

describe("resolveWorkspaceStageLayout", () => {
  const devices = [{ key: "a" }, { key: "b" }, { key: "c" }];

  it("caps narrow stage at 2 side-by-side devices and respects preferred secondary swap", () => {
    const narrow = resolveWorkspaceStageLayout({
      devices,
      isMaximized: false,
      stageWidth: 680,
      preferredSecondaryKey: "c",
    });

    expect(narrow.maxSideBySide).toBe(2);
    expect(narrow.visibleDevices.map((entry) => entry.key)).toEqual(["a", "c"]);
    expect(narrow.hiddenDevices.map((entry) => entry.key)).toEqual(["b"]);
  });

  it("unlocks 3 devices side-by-side when maximized or wide", () => {
    const maximized = resolveWorkspaceStageLayout({
      devices,
      isMaximized: true,
      stageWidth: 680,
      preferredSecondaryKey: null,
    });
    expect(maximized.visibleDevices.map((entry) => entry.key)).toEqual(["a", "b", "c"]);
    expect(maximized.hiddenDevices).toEqual([]);

    const wide = resolveWorkspaceStageLayout({
      devices,
      isMaximized: false,
      stageWidth: 1000,
      preferredSecondaryKey: null,
    });
    expect(wide.visibleDevices.map((entry) => entry.key)).toEqual(["a", "b", "c"]);
  });
});
