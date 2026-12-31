/**
 * [INPUT]: Desktop update states across idle, offered, downloaded, checking, downloading, disabled, and error states.
 * [OUTPUT]: Unit coverage for silent refresh eligibility when opening update surfaces.
 * [POS]: Unit tests for checkForDesktopUpdate.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it, vi } from "vite-plus/test";

import { toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";
import {
  checkForDesktopUpdate,
  shouldRefreshDesktopUpdateOnOpen,
  shouldRefreshOfferedDesktopUpdate,
} from "./checkForDesktopUpdate";

function makeState(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  return {
    enabled: true,
    status: "idle",
    channel: "latest",
    currentVersion: "0.2.8",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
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

describe("desktop update refresh on open", () => {
  it.each([
    { label: "null state", state: null, onOpen: false, offeredOnly: false },
    { label: "idle", state: makeState({ status: "idle" }), onOpen: true, offeredOnly: false },
    {
      label: "up-to-date",
      state: makeState({ status: "up-to-date" }),
      onOpen: true,
      offeredOnly: false,
    },
    {
      label: "available offer",
      state: makeState({ status: "available", availableVersion: "0.2.9" }),
      onOpen: true,
      offeredOnly: true,
    },
    {
      label: "downloaded offer",
      state: makeState({
        status: "downloaded",
        availableVersion: "0.2.9",
        downloadedVersion: "0.2.9",
        downloadPercent: 100,
      }),
      onOpen: true,
      offeredOnly: true,
    },
    {
      label: "failed check error",
      state: makeState({ status: "error", errorContext: "check", message: "Offline" }),
      onOpen: true,
      offeredOnly: false,
    },
    {
      label: "already checking",
      state: makeState({ status: "checking" }),
      onOpen: false,
      offeredOnly: false,
    },
    {
      label: "downloading",
      state: makeState({ status: "downloading", availableVersion: "0.2.9", downloadPercent: 40 }),
      onOpen: false,
      offeredOnly: false,
    },
    {
      label: "disabled",
      state: makeState({ enabled: false, status: "disabled" }),
      onOpen: false,
      offeredOnly: false,
    },
    {
      label: "manual AppImage notice",
      state: makeState({ enabled: false, status: "manual", availableVersion: "0.2.9" }),
      onOpen: false,
      offeredOnly: false,
    },
    {
      label: "available with download failure",
      state: makeState({
        status: "available",
        availableVersion: "0.2.9",
        errorContext: "download",
        message: "Download failed.",
      }),
      onOpen: false,
      offeredOnly: false,
    },
    {
      label: "downloaded with install failure",
      state: makeState({
        status: "downloaded",
        availableVersion: "0.2.9",
        downloadedVersion: "0.2.9",
        downloadPercent: 100,
        errorContext: "install",
        message: "Install failed.",
      }),
      onOpen: false,
      offeredOnly: false,
    },
    {
      label: "background error over downloaded build",
      state: makeState({
        status: "error",
        downloadedVersion: "0.2.9",
        errorContext: null,
        message: "Background error.",
      }),
      onOpen: false,
      offeredOnly: false,
    },
  ])("decides refresh for $label", ({ state, onOpen, offeredOnly }) => {
    expect(shouldRefreshDesktopUpdateOnOpen(state)).toBe(onOpen);
    expect(shouldRefreshOfferedDesktopUpdate(state)).toBe(offeredOnly);
  });

  it("reports a manual check failure via toast without leaking raw Electron updater errors", async () => {
    using toastAdd = vi.spyOn(toastManager, "add");
    const rawMessage = "Electron updater failed to check for updates on channel latest.";
    const state = makeState({
      status: "error",
      errorContext: "check",
      message: rawMessage,
      canRetry: true,
    });
    const resolve = (() => "无法检查更新") as unknown as MessageResolver;

    await checkForDesktopUpdate(
      { checkForUpdate: async () => ({ checked: true, state }) },
      resolve,
    );

    expect(toastAdd).toHaveBeenCalledOnce();
    const toast = toastAdd.mock.calls[0]?.[0];
    expect(toast).toMatchObject({
      type: "error",
      title: "无法检查更新",
    });
    expect(toast?.description).toBeUndefined();
  });
});
