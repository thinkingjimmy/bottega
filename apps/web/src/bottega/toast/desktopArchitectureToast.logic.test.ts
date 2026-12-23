/**
 * [INPUT]: Synthetic DesktopUpdateState snapshots, route paths, dismissal versions, and custom message resolvers.
 * [OUTPUT]: Unit tests for resolveDesktopArchitectureToastModel and route suppression rules.
 * [POS]: Pure logic coverage for DesktopArchitectureToastCoordinator without DOM rendering.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it } from "vite-plus/test";

import { resolveDesktopArchitectureToastModel } from "./desktopArchitectureToast.logic";

function makeState(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  return {
    enabled: true,
    status: "up-to-date",
    channel: "latest",
    currentVersion: "1.0.0",
    hostArch: "arm64",
    appArch: "x64",
    runningUnderArm64Translation: true,
    availableVersion: null,
    downloadedVersion: null,
    releaseNotes: [],
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
    ...overrides,
  };
}

describe("desktopArchitectureToast.logic", () => {
  it("returns null when state is absent, architecture matches, route is /welcome, or version is dismissed", () => {
    expect(
      resolveDesktopArchitectureToastModel({
        state: null,
        pathname: "/",
        dismissedVersion: null,
        hasDesktopBridge: true,
      }),
    ).toBeNull();

    expect(
      resolveDesktopArchitectureToastModel({
        state: makeState({
          hostArch: "arm64",
          appArch: "arm64",
          runningUnderArm64Translation: false,
        }),
        pathname: "/",
        dismissedVersion: null,
        hasDesktopBridge: true,
      }),
    ).toBeNull();

    expect(
      resolveDesktopArchitectureToastModel({
        state: makeState(),
        pathname: "/welcome",
        dismissedVersion: null,
        hasDesktopBridge: true,
      }),
    ).toBeNull();

    expect(
      resolveDesktopArchitectureToastModel({
        state: makeState({ currentVersion: "1.0.0" }),
        pathname: "/",
        dismissedVersion: "1.0.0",
        hasDesktopBridge: true,
      }),
    ).toBeNull();

    // A different currentVersion overrides an earlier version's dismissal.
    expect(
      resolveDesktopArchitectureToastModel({
        state: makeState({ currentVersion: "1.1.0" }),
        pathname: "/",
        dismissedVersion: "1.0.0",
        hasDesktopBridge: true,
      }),
    ).not.toBeNull();
  });

  it("maps update states and bridge availability to the expected action and description", () => {
    const upToDate = resolveDesktopArchitectureToastModel({
      state: makeState({ status: "up-to-date" }),
      pathname: "/",
      dismissedVersion: null,
      hasDesktopBridge: true,
    });
    expect(upToDate).toMatchObject({
      version: "1.0.0",
      actionKind: null,
      downloadedVersion: null,
    });
    expect(upToDate?.description).toContain("next app update");

    const available = resolveDesktopArchitectureToastModel({
      state: makeState({ status: "available", availableVersion: "1.2.0" }),
      pathname: "/",
      dismissedVersion: null,
      hasDesktopBridge: true,
    });
    expect(available).toMatchObject({
      actionKind: "download",
      downloadedVersion: null,
    });
    expect(available?.description).toContain("Download the available update");

    const availableWithoutBridge = resolveDesktopArchitectureToastModel({
      state: makeState({ status: "available", availableVersion: "1.2.0" }),
      pathname: "/",
      dismissedVersion: null,
      hasDesktopBridge: false,
    });
    expect(availableWithoutBridge).toMatchObject({
      actionKind: null,
    });

    const downloading = resolveDesktopArchitectureToastModel({
      state: makeState({ status: "downloading", availableVersion: "1.2.0", downloadPercent: 42 }),
      pathname: "/",
      dismissedVersion: null,
      hasDesktopBridge: true,
    });
    expect(downloading).toMatchObject({
      actionKind: null,
    });

    const downloaded = resolveDesktopArchitectureToastModel({
      state: makeState({
        status: "downloaded",
        availableVersion: "1.2.0",
        downloadedVersion: "1.2.0",
      }),
      pathname: "/",
      dismissedVersion: null,
      hasDesktopBridge: true,
    });
    expect(downloaded).toMatchObject({
      actionKind: "install",
      downloadedVersion: "1.2.0",
    });
    expect(downloaded?.description).toContain("Restart to install");

    expect(upToDate?.renderedKey).not.toBe(available?.renderedKey);
    expect(available?.renderedKey).not.toBe(downloaded?.renderedKey);
  });
});
