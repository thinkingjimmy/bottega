/**
 * [INPUT]: Install results with a feed that offers older, equal and newer releases, downloaded or not.
 * [OUTPUT]: Checks that the offer reads only a newer release the state does not have downloaded yet.
 * [POS]: Unit tests for installNewerOffer.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";

import { getDesktopUpdateNewerInstallOffer } from "./installNewerOffer";

const baseState: DesktopUpdateState = {
  enabled: true,
  status: "idle",
  channel: "latest",
  currentVersion: "1.0.0",
  hostArch: "x64",
  appArch: "x64",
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
};

describe("newer install offer", () => {
  it("reads the newer release a refused install defers to, and nothing else", () => {
    const refused = (version: string | null, accepted = false) => ({
      accepted,
      completed: false,
      state: { ...baseState, status: "available" as const, availableVersion: version },
    });
    expect(getDesktopUpdateNewerInstallOffer(refused("1.2.5"), "1.2.4")).toBe("1.2.5");
    expect(getDesktopUpdateNewerInstallOffer(refused("1.2.4"), "1.2.4")).toBeNull();
    expect(getDesktopUpdateNewerInstallOffer(refused("1.2.3"), "1.2.4")).toBeNull();
    expect(getDesktopUpdateNewerInstallOffer(refused(null), "1.2.4")).toBeNull();
    expect(getDesktopUpdateNewerInstallOffer(refused("1.2.5", true), "1.2.4")).toBeNull();
    // A state with an error keeps its error message: nothing is offered.
    const failed = {
      accepted: false,
      completed: false,
      state: {
        ...baseState,
        status: "available" as const,
        availableVersion: "1.2.5",
        errorContext: "download" as const,
      },
    };
    expect(getDesktopUpdateNewerInstallOffer(failed, "1.2.4")).toBeNull();
  });

  it("answers nothing when the replacement is downloaded already", () => {
    const result = {
      accepted: false,
      completed: false,
      state: {
        ...baseState,
        status: "downloaded" as const,
        availableVersion: "1.2.5",
        downloadedVersion: "1.2.5",
      },
    };
    expect(getDesktopUpdateNewerInstallOffer(result, "1.2.4")).toBeNull();
  });
});
