/**
 * [INPUT]: DeviceServiceState and thread identifiers.
 * [OUTPUT]: Unit test suite verifying sidebar running simulator selection and deduplication.
 * [POS]: Unit tests for apps/web/src/bottega/device/sidebarDevices.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import { describe, expect, it } from "vite-plus/test";

import { selectThreadRunningDevices } from "./sidebarDevices.logic";

describe("selectThreadRunningDevices", () => {
  it("selects deduplicated running devices for the target thread with host labels and stoppability", () => {
    const threadA = ThreadId.make("thread-a");
    const threadB = ThreadId.make("thread-b");
    const state: DeviceServiceState = {
      hosts: [
        {
          id: "local",
          label: "This machine",
          kind: "local",
          platforms: [],
          hubInstalled: true,
          agentDeviceInstalled: true,
        },
      ],
      hostStatus: "ready",
      hostStatuses: { local: { status: "ready" } },
      devices: [
        {
          hostId: "local",
          id: "sim-1",
          name: "iPhone 17 Pro",
          platform: "ios",
          version: "iOS 26.5",
          booted: true,
          physical: false,
        },
        {
          hostId: "local",
          id: "usb-1",
          name: "USB iPhone",
          platform: "ios",
          version: "iOS 26.5",
          booted: true,
          physical: true,
        },
      ],
      sessions: [
        {
          hostId: "local",
          deviceId: "sim-1",
          platform: "ios",
          threadId: threadA,
          openedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          hostId: "local",
          deviceId: "sim-1",
          platform: "ios",
          threadId: threadA,
          openedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          hostId: "local",
          deviceId: "usb-1",
          platform: "ios",
          threadId: threadA,
          openedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          hostId: "local",
          deviceId: "sim-1",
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

    const result = selectThreadRunningDevices(state, threadA);
    expect(result).toEqual([
      {
        key: "local\u0000sim-1",
        hostId: "local",
        deviceId: "sim-1",
        platform: "ios",
        name: "iPhone 17 Pro",
        version: "iOS 26.5",
        hostLabel: "This machine",
        stoppable: true,
      },
      {
        key: "local\u0000usb-1",
        hostId: "local",
        deviceId: "usb-1",
        platform: "ios",
        name: "USB iPhone",
        version: "iOS 26.5",
        hostLabel: "This machine",
        stoppable: false,
      },
    ]);
    expect(selectThreadRunningDevices(null, threadA)).toEqual([]);
  });
});
