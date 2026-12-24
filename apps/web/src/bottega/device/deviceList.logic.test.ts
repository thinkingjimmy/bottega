/**
 * [INPUT]: Pure helpers from deviceList.logic.ts and DeviceServiceState fixtures.
 * [OUTPUT]: Unit tests for disk-size formatting, platform filtering, grouping, row capabilities, and notice extraction.
 * [POS]: Unit test suite beside apps/web/src/bottega/device/deviceList.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { DeviceId, type DeviceServiceState, type DeviceSummary } from "@t3tools/contracts/device";
import { describe, expect, it } from "vite-plus/test";

import {
  countDevicesByPlatform,
  extractDiscoveryDiagnostics,
  extractHostStatusNotices,
  filterBannerBootingDevices,
  formatDeviceDiskSize,
  formatDeviceHostLabel,
  getDeviceRowCapabilities,
  groupAndFilterDevices,
} from "./deviceList.logic";

const GB = 1_024 * 1_024 * 1_024;
const MB = 1_024 * 1_024;

const makeDevice = (overrides: Partial<DeviceSummary> = {}): DeviceSummary => ({
  hostId: "local",
  id: DeviceId.make("sim-1"),
  platform: "ios",
  name: "iPhone 17 Pro",
  version: "iOS 26.5",
  booted: false,
  physical: false,
  deletable: true,
  ...overrides,
});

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
      platforms: [
        { platform: "ios", available: true },
        { platform: "android", available: true },
      ],
      hubInstalled: true,
      agentDeviceInstalled: true,
    },
  ],
  hostStatus: "ready",
  hostStatuses: { local: { status: "ready" }, expo: { status: "ready" } },
  devices: [],
  sessions: [],
  onboardingCompleted: true,
  agentAccessEnabled: true,
  hubBasePath: "/api/device-hub",
  revision: 1,
  ...overrides,
});

describe("formatDeviceDiskSize", () => {
  it("formats positive byte sizes cleanly and omits missing or zero sizes", () => {
    expect(formatDeviceDiskSize(undefined)).toBeNull();
    expect(formatDeviceDiskSize(0)).toBeNull();
    expect(formatDeviceDiskSize(-100)).toBeNull();
    expect(formatDeviceDiskSize(512 * 1_024)).toBe("512 KB");
    expect(formatDeviceDiskSize(480 * MB)).toBe("480 MB");
    expect(formatDeviceDiskSize(2.3 * GB)).toBe("2.3 GB");
    expect(formatDeviceDiskSize(15 * GB)).toBe("15.0 GB");
  });
});

describe("groupAndFilterDevices and countDevicesByPlatform", () => {
  const devices: ReadonlyArray<DeviceSummary> = [
    makeDevice({
      id: DeviceId.make("ios-b"),
      name: "iPad Pro",
      booted: false,
      diskBytes: 1.9 * GB,
    }),
    makeDevice({
      id: DeviceId.make("ios-a"),
      name: "iPhone 17 Pro",
      booted: true,
      diskBytes: 2.3 * GB,
    }),
    makeDevice({
      hostId: "expo",
      id: DeviceId.make("ios-cloud"),
      name: "iPhone (Expo)",
      booted: false,
      deletable: false,
    }),
    makeDevice({
      id: DeviceId.make("and-1"),
      platform: "android",
      name: "Medium_Phone_API_37.0",
      version: "Android 16",
      booted: false,
      diskBytes: 6.4 * GB,
    }),
  ];

  it("counts devices per platform and filters groups without losing sort order or disk subtotals", () => {
    const state = makeState({ devices });
    expect(countDevicesByPlatform(devices)).toEqual({ all: 4, ios: 3, android: 1 });

    const allGroups = groupAndFilterDevices(state, "all");
    expect(allGroups.map((group) => group.platform)).toEqual(["ios", "android"]);
    expect(allGroups[0]?.devices.map((device) => device.name)).toEqual([
      "iPhone 17 Pro",
      "iPad Pro",
      "iPhone (Expo)",
    ]);
    expect(allGroups[0]?.localDiskBytes).toBeCloseTo(4.2 * GB);
    expect(allGroups[0]?.allCloud).toBe(false);
    expect(allGroups[1]?.localDiskBytes).toBeCloseTo(6.4 * GB);

    const androidOnly = groupAndFilterDevices(state, "android");
    expect(androidOnly).toHaveLength(1);
    expect(androidOnly[0]?.platform).toBe("android");
  });

  it("marks all-cloud groups with null local disk bytes", () => {
    const state = makeState({
      devices: [
        makeDevice({
          hostId: "expo",
          id: DeviceId.make("expo-1"),
          name: "Expo Simulator",
          deletable: false,
        }),
      ],
    });
    const groups = groupAndFilterDevices(state, "all");
    expect(groups[0]?.localDiskBytes).toBeNull();
    expect(groups[0]?.allCloud).toBe(true);
  });
});

describe("getDeviceRowCapabilities", () => {
  it("exposes stop and delete actions only when permitted", () => {
    expect(
      getDeviceRowCapabilities(makeDevice({ booted: true, deletable: true }), "local"),
    ).toEqual({
      canStop: true,
      canDelete: true,
      hasMoreMenu: true,
      isCloud: false,
    });
    expect(
      getDeviceRowCapabilities(makeDevice({ booted: false, deletable: true }), "local"),
    ).toEqual({
      canStop: false,
      canDelete: true,
      hasMoreMenu: true,
      isCloud: false,
    });
    expect(
      getDeviceRowCapabilities(
        makeDevice({ booted: true, physical: true, deletable: true }),
        "local",
      ),
    ).toEqual({
      canStop: false,
      canDelete: false,
      hasMoreMenu: false,
      isCloud: false,
    });
    expect(
      getDeviceRowCapabilities(
        makeDevice({ hostId: "expo", booted: false, deletable: false }),
        "eas",
      ),
    ).toEqual({
      canStop: false,
      canDelete: false,
      hasMoreMenu: false,
      isCloud: true,
    });
  });
});

describe("extractDiscoveryDiagnostics and extractHostStatusNotices", () => {
  it("extracts ready-host warnings and non-ready host failures separately", () => {
    const state = makeState({
      hostStatuses: {
        local: {
          status: "ready",
          detail: "avdmanager ENOENT",
          androidDiscoveryIncomplete: true,
        },
        expo: {
          status: "failed",
          detail: "Expo token expired",
        },
      },
    });
    expect(extractDiscoveryDiagnostics(state)).toEqual([
      {
        hostId: "local",
        label: "This machine",
        detail: "avdmanager ENOENT",
        incompletePlatforms: ["android"],
        cause: "android\u0000avdmanager ENOENT",
      },
    ]);
    expect(extractHostStatusNotices(state)).toEqual([
      {
        hostId: "expo",
        label: "Expo Cloud",
        kind: "eas",
        status: "failed",
        detail: "Expo token expired",
      },
    ]);
  });
});

describe("filterBannerBootingDevices and formatDeviceHostLabel", () => {
  it("omits only the focused booting device from the top strip", () => {
    const ios = makeDevice({ id: DeviceId.make("ios-1"), name: "iPhone 18 Pro" });
    const android = makeDevice({
      id: DeviceId.make("and-1"),
      platform: "android",
      name: "Pixel 9",
    });
    expect(filterBannerBootingDevices([ios, android], null)).toEqual([ios, android]);
    expect(filterBannerBootingDevices([ios, android], ios)).toEqual([android]);
    expect(filterBannerBootingDevices([ios], ios)).toEqual([]);
  });

  it("localizes the default local host label and preserves custom remote labels", () => {
    expect(formatDeviceHostLabel("This machine", "本机", "Device host")).toBe("本机");
    expect(formatDeviceHostLabel("Expo Cloud", "本机", "Device host")).toBe("Expo Cloud");
    expect(formatDeviceHostLabel(undefined, "本机", "Device host")).toBe("Device host");
  });
});
