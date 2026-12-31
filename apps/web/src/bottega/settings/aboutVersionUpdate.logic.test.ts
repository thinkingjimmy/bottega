/**
 * [INPUT]: Desktop update states covering up-to-date, off-track, passive idle/checking, and actionable error/disabled cases.
 * [OUTPUT]: Unit coverage for separating up-to-date status from the Settings action button and suppressing passive tooltips.
 * [POS]: Unit tests for aboutVersionUpdate.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it } from "vite-plus/test";

import { resolveAboutVersionUpdatePresentation } from "./aboutVersionUpdate.logic";

function makeState(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  return {
    enabled: true,
    status: "up-to-date",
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

describe("resolveAboutVersionUpdatePresentation", () => {
  it.each<{
    readonly label: string;
    readonly updateState: DesktopUpdateState;
    readonly appOffTrack?: boolean;
    readonly disabledReason?: string | null;
    readonly expected: {
      readonly buttonLabel: string;
      readonly buttonTooltip: string | null;
      readonly statusDescription: string;
    };
  }>([
    {
      label:
        "up-to-date on track puts status in description, keeps Check for Updates, and omits passive tooltip",
      updateState: makeState({ status: "up-to-date" }),
      expected: {
        buttonLabel: "Check for Updates",
        buttonTooltip: null,
        statusDescription: "Up to date",
      },
    },
    {
      label:
        "up-to-date off track preserves track-mismatch guidance tooltip and avoids claiming up to date",
      updateState: makeState({ status: "up-to-date", channel: "nightly" }),
      appOffTrack: true,
      expected: {
        buttonLabel: "Check for Updates",
        buttonTooltip:
          "This Stable build ignores Nightly releases. Review the update track in Settings to finish the switch.",
        statusDescription: "Current version of the application.",
      },
    },
    {
      label: "idle suppresses passive Up to date tooltip",
      updateState: makeState({ status: "idle" }),
      expected: {
        buttonLabel: "Check for Updates",
        buttonTooltip: null,
        statusDescription: "Current version of the application.",
      },
    },
    {
      label: "checking keeps Checking… and suppresses passive tooltip",
      updateState: makeState({ status: "checking" }),
      expected: {
        buttonLabel: "Checking…",
        buttonTooltip: null,
        statusDescription: "Current version of the application.",
      },
    },
    {
      label: "check error preserves error tooltip while keeping Check for Updates",
      updateState: makeState({
        status: "error",
        errorContext: "check",
        message: "Internal channel error",
      }),
      expected: {
        buttonLabel: "Check for Updates",
        buttonTooltip: "Could not check for updates",
        statusDescription: "Current version of the application.",
      },
    },
    {
      label: "disabled reason stays in description without tooltip",
      updateState: makeState({ enabled: false, status: "disabled" }),
      disabledReason: "Updates are disabled by policy.",
      expected: {
        buttonLabel: "Check for Updates",
        buttonTooltip: null,
        statusDescription: "Updates are disabled by policy.",
      },
    },
  ])("$label", ({ updateState, appOffTrack = false, disabledReason = null, expected }) => {
    expect(
      resolveAboutVersionUpdatePresentation({
        updateState,
        action: "none",
        appOffTrack,
        disabledReason,
      }),
    ).toEqual(expected);
  });
});
