/**
 * [INPUT]: SidebarThreadDeviceStatusButton and mocked running simulator state.
 * [OUTPUT]: Browser regression tests verifying the sidebar running-device badge renders cleanly without an overhanging clipped dot.
 * [POS]: Component-level browser test for BottegaSidebarDevices.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "~/index.css";
import { SidebarThreadDeviceStatusButton } from "./BottegaSidebarDevices";
import type { SidebarRunningDevice } from "./sidebarDevices.logic";

const mocks = vi.hoisted(() => ({
  openDevice: vi.fn(),
}));

vi.mock("~/rightPanelStore", () => ({
  useRightPanelStore: {
    getState: () => ({
      openDevice: mocks.openDevice,
    }),
  },
}));

const threadRef = {
  environmentId: EnvironmentId.make("env-1"),
  threadId: ThreadId.make("thread-1"),
};

const iphone: SidebarRunningDevice = {
  key: "local\u0000iphone-18-pro",
  hostId: "local",
  hostLabel: "This machine",
  deviceId: "iphone-18-pro",
  name: "iPhone 18 Pro",
  platform: "ios",
  version: "iOS 27.0",
  stoppable: true,
};

const pixel: SidebarRunningDevice = {
  key: "local\u0000pixel-9",
  hostId: "local",
  hostLabel: "This machine",
  deviceId: "pixel-9",
  name: "Pixel 9",
  platform: "android",
  version: "Android 15",
  stoppable: true,
};

describe("SidebarThreadDeviceStatusButton", () => {
  it("renders a green running smartphone icon without an overhanging corner dot and opens the device on click", async () => {
    mocks.openDevice.mockClear();
    const onThreadActivate = vi.fn();

    await using screen = await render(
      <div className="flex items-center overflow-x-clip">
        <SidebarThreadDeviceStatusButton
          threadRef={threadRef}
          devices={[iphone]}
          onThreadActivate={onThreadActivate}
        />
      </div>,
    );

    const button = screen.getByTestId("sidebar-device-status-thread-1").element();
    expect(button.className).toContain("text-success-foreground");
    expect(getComputedStyle(button).cursor).toBe("pointer");
    expect(button.querySelector(".rounded-full")).toBeNull();
    expect(button.textContent).toBe("");

    await screen.getByTestId("sidebar-device-status-thread-1").click();
    expect(mocks.openDevice).toHaveBeenCalledWith(threadRef, {
      hostId: "local",
      deviceId: "iphone-18-pro",
      platform: "ios",
      name: "iPhone 18 Pro",
    });
    expect(onThreadActivate).toHaveBeenCalledWith(threadRef);
  });

  it("shows the running simulator count when multiple devices are active", async () => {
    await using screen = await render(
      <SidebarThreadDeviceStatusButton
        threadRef={threadRef}
        devices={[iphone, pixel]}
        onThreadActivate={vi.fn()}
      />,
    );

    const button = screen.getByTestId("sidebar-device-status-thread-1").element();
    expect(button.textContent).toBe("2");
    expect(button.querySelector(".rounded-full")).toBeNull();
  });
});
