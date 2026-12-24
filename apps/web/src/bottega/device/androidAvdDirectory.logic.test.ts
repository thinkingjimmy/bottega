/**
 * [INPUT]: Saved single-environment localAndroidAvdDirectory value, inspection results, and custom draft paths.
 * [OUTPUT]: Unit tests for Android AVD directory normalization, browse start resolution, option mapping, and save gating.
 * [POS]: Test suite for apps/web/src/bottega/device/androidAvdDirectory.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceInspectAndroidAvdDirectoryResult } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  canSaveAndroidAvdDirectory,
  normalizeCustomAndroidAvdPath,
  resolveAndroidAvdSaveValue,
  resolveInitialAndroidAvdBrowsePath,
  resolveInitialAndroidAvdSelection,
} from "./androidAvdDirectory.logic";

const defaultOnlyInspection: DeviceInspectAndroidAvdDirectoryResult = {
  emptyInheritsEnv: false,
  choices: [{ id: "default", path: "/Users/dev/.android/avd", exists: true, avdCount: 2 }],
};

const envAndDefaultInspection: DeviceInspectAndroidAvdDirectoryResult = {
  emptyInheritsEnv: true,
  choices: [
    { id: "env", envVar: "ANDROID_AVD_HOME", path: "/env/avd", exists: true, avdCount: 1 },
    { id: "default", path: "/Users/dev/.android/avd", exists: true, avdCount: 2 },
  ],
};

describe("androidAvdDirectory.logic", () => {
  it("maps initial selection and save values cleanly with and without an env override", () => {
    expect(resolveInitialAndroidAvdSelection("", defaultOnlyInspection)).toEqual({
      selection: "default",
      customDraft: "",
    });
    expect(resolveAndroidAvdSaveValue("default", "", defaultOnlyInspection)).toBe("");

    expect(resolveInitialAndroidAvdSelection("", envAndDefaultInspection)).toEqual({
      selection: "env",
      customDraft: "",
    });
    expect(resolveAndroidAvdSaveValue("env", "", envAndDefaultInspection)).toBe("");
    // Choosing standard default when an env var is set persists an explicit override.
    expect(resolveAndroidAvdSaveValue("default", "", envAndDefaultInspection)).toBe(
      "/Users/dev/.android/avd",
    );
    expect(
      resolveInitialAndroidAvdSelection("/Users/dev/.android/avd", envAndDefaultInspection),
    ).toEqual({
      selection: "default",
      customDraft: "",
    });
    expect(resolveInitialAndroidAvdSelection("/Volumes/SSD/avd", envAndDefaultInspection)).toEqual({
      selection: "custom",
      customDraft: "/Volumes/SSD/avd",
    });
  });

  it("blocks no-op, invalid, permission-denied, and failed-inspection saves", () => {
    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "",
        selection: "default",
        customDraft: "",
        inspection: defaultOnlyInspection,
        customInspection: undefined,
        customInspectError: null,
        canInspect: true,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(false);

    // Failed inspection RPC keeps Save disabled when inspection is available.
    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "",
        selection: "custom",
        customDraft: "/Volumes/SSD/avds",
        inspection: defaultOnlyInspection,
        customInspection: undefined,
        customInspectError: "Inspection failed",
        canInspect: true,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(false);

    // Unverified custom path (no matching inspection yet) keeps Save disabled when inspection is available.
    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "",
        selection: "custom",
        customDraft: "/Volumes/SSD/avds",
        inspection: defaultOnlyInspection,
        customInspection: undefined,
        customInspectError: null,
        canInspect: true,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(false);

    for (const error of ["not_a_directory", "permission_denied"] as const) {
      expect(
        canSaveAndroidAvdDirectory({
          savedValue: "",
          selection: "custom",
          customDraft: "/Volumes/SSD/blocked",
          inspection: defaultOnlyInspection,
          customInspection: {
            inputPath: "/Volumes/SSD/blocked",
            resolvedPath: "/Volumes/SSD/blocked",
            exists: true,
            isDirectory: error === "permission_denied",
            avdCount: 0,
            error,
          },
          customInspectError: null,
          canInspect: true,
          inspectingCustom: false,
          busy: false,
        }),
      ).toBe(false);
    }

    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "",
        selection: "custom",
        customDraft: "/Volumes/SSD/avds",
        inspection: defaultOnlyInspection,
        customInspection: {
          inputPath: "/Volumes/SSD/avds",
          resolvedPath: "/Volumes/SSD/avds",
          exists: true,
          isDirectory: true,
          avdCount: 3,
        },
        customInspectError: null,
        canInspect: true,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(true);

    // Without filesystem:read permission, non-empty writes are blocked while resetting to system default ("") stays allowed.
    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "",
        selection: "custom",
        customDraft: "/Volumes/SSD/avds",
        inspection: null,
        customInspection: undefined,
        customInspectError: null,
        canInspect: false,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(false);

    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "/Volumes/SSD/avds",
        selection: "default",
        customDraft: "",
        inspection: null,
        customInspection: undefined,
        customInspectError: null,
        canInspect: false,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(true);
  });

  it("normalizes trailing browse slashes and picks a home-level starting directory for server browsing", () => {
    expect(normalizeCustomAndroidAvdPath("/Volumes/SSD/avds/")).toBe("/Volumes/SSD/avds");
    expect(normalizeCustomAndroidAvdPath("///")).toBe("/");
    expect(normalizeCustomAndroidAvdPath("C:\\")).toBe("C:\\");
    expect(normalizeCustomAndroidAvdPath("C:\\avds\\")).toBe("C:\\avds");
    expect(normalizeCustomAndroidAvdPath("~/")).toBe("~");
    expect(resolveAndroidAvdSaveValue("custom", "/Volumes/SSD/avds/", defaultOnlyInspection)).toBe(
      "/Volumes/SSD/avds",
    );
    // Browsing the already-saved directory (with trailing separator) stays a no-op save.
    expect(
      canSaveAndroidAvdDirectory({
        savedValue: "/Volumes/SSD/avds",
        selection: "custom",
        customDraft: "/Volumes/SSD/avds/",
        inspection: defaultOnlyInspection,
        customInspection: {
          inputPath: "/Volumes/SSD/avds",
          resolvedPath: "/Volumes/SSD/avds",
          exists: true,
          isDirectory: true,
          avdCount: 2,
        },
        customInspectError: null,
        canInspect: true,
        inspectingCustom: false,
        busy: false,
      }),
    ).toBe(false);

    expect(resolveInitialAndroidAvdBrowsePath("", defaultOnlyInspection, "MacIntel")).toBe(
      "/Users/dev/",
    );
    expect(
      resolveInitialAndroidAvdBrowsePath("/Volumes/SSD/avds", defaultOnlyInspection, "MacIntel"),
    ).toBe("/Volumes/SSD/avds/");
    expect(resolveInitialAndroidAvdBrowsePath("", null, "MacIntel")).toBe("~/");
  });
});
