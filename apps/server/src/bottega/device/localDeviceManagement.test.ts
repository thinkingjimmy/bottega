/**
 * [INPUT]: withLocalDeviceManagement and helpers, Effect NodeServices FileSystem/Path.
 * [OUTPUT]: Unit tests for local iOS/Android disk-size enrichment and safe single-simulator deletion.
 * [POS]: Unit test suite beside apps/server/src/bottega/device/localDeviceManagement.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { DeviceHostReady, DeviceOperations, HostDevice } from "../../device/DeviceHost.ts";
import {
  isSafeAvdName,
  isStrictlyInsideDirectory,
  parseAvdIniPath,
  parseSimctlDiskBytes,
  withLocalDeviceManagement,
} from "./localDeviceManagement.ts";

const baseOperations = (devices: ReadonlyArray<HostDevice>): DeviceOperations => ({
  list: Effect.succeed({ devices, detail: undefined }),
  boot: () => Effect.die("unused"),
  attach: () => Effect.void,
  shutdown: () => Effect.void,
  screenshot: () => Effect.die("unused"),
});

describe("localDeviceManagement helpers", () => {
  it("validates safe Android AVD names", () => {
    expect(isSafeAvdName("Pixel_9_Pro")).toBe(true);
    expect(isSafeAvdName("Medium Phone API 37.0")).toBe(true);
    expect(isSafeAvdName("")).toBe(false);
    expect(isSafeAvdName("  ")).toBe(false);
    expect(isSafeAvdName(".")).toBe(false);
    expect(isSafeAvdName("..")).toBe(false);
    expect(isSafeAvdName("../escape")).toBe(false);
    expect(isSafeAvdName("nested/avd")).toBe(false);
    expect(isSafeAvdName("nested\\avd")).toBe(false);
    expect(isSafeAvdName("has..dots")).toBe(false);
  });

  it("parses path= from Android AVD .ini files and ignores comments", () => {
    expect(
      parseAvdIniPath(
        "# comment\navd.ini.encoding=UTF-8\npath=/Users/test/.android/avd/Pixel_9.avd\ntarget=android-36\n",
      ),
    ).toBe("/Users/test/.android/avd/Pixel_9.avd");
    expect(parseAvdIniPath("; path=/ignored\navd.ini.encoding=UTF-8\n")).toBeNull();
  });

  it("parses dataPathSize values from xcrun simctl list devices --json", () => {
    const sizes = parseSimctlDiskBytes(
      JSON.stringify({
        devices: {
          "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [
            { udid: "SIM-1", dataPathSize: 2_300_000_000 },
            { udid: "SIM-2", dataPathSize: 0 },
            { udid: "SIM-BAD", dataPathSize: -5 },
          ],
        },
      }),
    );
    expect(sizes.get("SIM-1")).toBe(2_300_000_000);
    expect(sizes.get("SIM-2")).toBe(0);
    expect(sizes.has("SIM-BAD")).toBe(false);
    expect(parseSimctlDiskBytes("not json").size).toBe(0);
  });
});

describe("withLocalDeviceManagement", () => {
  it.effect(
    "enriches local non-physical iOS simulators and Android AVDs with deletable and diskBytes while keeping physical devices non-deletable",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-avd-size-" });
        const avdRoot = path.join(tempRoot, "avd");
        const pixelAvdDir = path.join(avdRoot, "Pixel_9.avd");
        const nestedDir = path.join(pixelAvdDir, "snapshots");
        yield* fs.makeDirectory(nestedDir, { recursive: true });
        yield* fs.writeFileString(path.join(pixelAvdDir, "userdata.img"), "a".repeat(120));
        yield* fs.writeFileString(path.join(nestedDir, "boot.img"), "b".repeat(80));
        yield* fs.writeFileString(
          path.join(avdRoot, "Pixel_9.ini"),
          `avd.ini.encoding=UTF-8\npath=${pixelAvdDir}\n`,
        );

        const defaultAvdDir = path.join(avdRoot, "Fallback_AVD.avd");
        yield* fs.makeDirectory(defaultAvdDir, { recursive: true });
        yield* fs.writeFileString(path.join(defaultAvdDir, "disk.img"), "c".repeat(55));

        const ops = withLocalDeviceManagement(
          baseOperations([
            {
              id: "IOS-SIM-1",
              name: "iPhone 17 Pro",
              platform: "ios",
              version: "iOS 26.5",
              booted: true,
              physical: false,
            },
            {
              id: "IOS-PHONE-1",
              name: "USB iPhone",
              platform: "ios",
              version: "iOS 26.5",
              booted: true,
              physical: true,
            },
            {
              id: "emulator-5554",
              name: "Pixel_9",
              platform: "android",
              version: "Android 16",
              booted: true,
              physical: false,
            },
            {
              id: "Fallback_AVD",
              name: "Fallback_AVD",
              platform: "android",
              version: "Android",
              booted: false,
              physical: false,
            },
            {
              id: "USB-ANDROID",
              name: "Pixel USB",
              platform: "android",
              version: "Android 15",
              booted: true,
              physical: true,
            },
          ]),
          {
            fs,
            path,
            hostPlatform: "darwin",
            getEnvironment: Effect.succeed({ ANDROID_AVD_HOME: avdRoot }),
            run: (command, args) => {
              if (command === "xcrun" && args.includes("simctl")) {
                return Effect.succeed({
                  code: 0,
                  stdout: JSON.stringify({
                    devices: {
                      "com.apple.CoreSimulator.SimRuntime.iOS-26-5": [
                        { udid: "IOS-SIM-1", dataPathSize: 2_469_606_195 },
                      ],
                    },
                  }),
                  stderr: "",
                });
              }
              return Effect.succeed({ code: 1, stdout: "", stderr: "unexpected" });
            },
          },
        );

        const listed = yield* ops.list;
        expect(listed.devices).toEqual([
          expect.objectContaining({
            id: "IOS-SIM-1",
            deletable: true,
            diskBytes: 2_469_606_195,
          }),
          {
            id: "IOS-PHONE-1",
            name: "USB iPhone",
            platform: "ios",
            version: "iOS 26.5",
            booted: true,
            physical: true,
          },
          expect.objectContaining({
            id: "emulator-5554",
            deletable: true,
            diskBytes: 200,
          }),
          expect.objectContaining({
            id: "Fallback_AVD",
            deletable: true,
            diskBytes: 55,
          }),
          {
            id: "USB-ANDROID",
            name: "Pixel USB",
            platform: "android",
            version: "Android 15",
            booted: true,
            physical: true,
          },
        ]);
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("never fails device listing when simctl or AVD stat lookups fail", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const ops = withLocalDeviceManagement(
        baseOperations([
          {
            id: "IOS-SIM-1",
            name: "iPhone 17 Pro",
            platform: "ios",
            version: "iOS 26.5",
            booted: false,
            physical: false,
          },
          {
            id: "Missing_AVD",
            name: "Missing_AVD",
            platform: "android",
            version: "Android",
            booted: false,
            physical: false,
          },
        ]),
        {
          fs,
          path,
          hostPlatform: "darwin",
          getEnvironment: Effect.succeed({ ANDROID_AVD_HOME: "/nonexistent/avd-home" }),
          run: () => Effect.succeed({ code: 1, stdout: "", stderr: "simctl failed" }),
        },
      );

      const listed = yield* ops.list;
      expect(listed.devices).toEqual([
        {
          id: "IOS-SIM-1",
          name: "iPhone 17 Pro",
          platform: "ios",
          version: "iOS 26.5",
          booted: false,
          physical: false,
          deletable: true,
        },
        {
          id: "Missing_AVD",
          name: "Missing_AVD",
          platform: "android",
          version: "Android",
          booted: false,
          physical: false,
          deletable: true,
        },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("deletes iOS simulators with xcrun simctl delete and rejects physical devices", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const calls: Array<{ command: string; args: ReadonlyArray<string> }> = [];
      const ops = withLocalDeviceManagement(baseOperations([]), {
        fs,
        path,
        hostPlatform: "darwin",
        getEnvironment: Effect.succeed({}),
        run: (command, args) => {
          calls.push({ command, args });
          return Effect.succeed({ code: 0, stdout: "", stderr: "" });
        },
      });

      yield* ops.delete!({
        id: "SIM-UDID-99",
        name: "iPhone 17 Pro",
        platform: "ios",
        version: "iOS 26.5",
        booted: false,
        physical: false,
        deletable: true,
      });
      expect(calls).toEqual([{ command: "xcrun", args: ["simctl", "delete", "SIM-UDID-99"] }]);

      const physicalError = yield* Effect.flip(
        ops.delete!({
          id: "USB-1",
          name: "My iPhone",
          platform: "ios",
          version: "iOS 26.5",
          booted: true,
          physical: true,
        }),
      );
      expect(physicalError).toMatchObject({
        _tag: "DeviceOperationError",
        operation: "delete",
        reason: "hub_rejected",
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("prefers avdmanager for Android AVD deletion and resolves serials via adb", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const calls: Array<{ command: string; args: ReadonlyArray<string> }> = [];
      const run: DeviceHostReady["run"] = (command, args) => {
        calls.push({ command, args });
        if (command === "adb" && args.includes("avd")) {
          return Effect.succeed({ code: 0, stdout: "Pixel_9_Pro\nOK\n", stderr: "" });
        }
        return Effect.succeed({ code: 0, stdout: "", stderr: "" });
      };
      const ops = withLocalDeviceManagement(baseOperations([]), {
        fs,
        path,
        hostPlatform: "darwin",
        getEnvironment: Effect.succeed({}),
        run,
      });

      yield* ops.delete!({
        id: "emulator-5554",
        name: "emulator-5554",
        platform: "android",
        version: "Android 16",
        booted: false,
        physical: false,
        deletable: true,
      });

      expect(calls).toEqual([
        { command: "adb", args: ["-s", "emulator-5554", "emu", "avd", "name"] },
        { command: "avdmanager", args: ["delete", "avd", "-n", "Pixel_9_Pro"] },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "falls back to safe filesystem removal when avdmanager is missing and rejects paths escaping AVD root",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-avd-del-" });
        const avdRoot = path.join(tempRoot, "avd");
        const outsideDir = path.join(tempRoot, "outside");
        yield* fs.makeDirectory(avdRoot, { recursive: true });
        yield* fs.makeDirectory(outsideDir, { recursive: true });
        yield* fs.writeFileString(path.join(outsideDir, "keep.txt"), "precious");

        // Safe AVD inside avdRoot
        const safeAvdDir = path.join(avdRoot, "Safe_AVD.avd");
        const safeIni = path.join(avdRoot, "Safe_AVD.ini");
        yield* fs.makeDirectory(safeAvdDir, { recursive: true });
        yield* fs.writeFileString(path.join(safeAvdDir, "userdata.img"), "data");
        yield* fs.writeFileString(safeIni, `path=${safeAvdDir}\n`);

        // Escaping AVD whose .ini points outside avdRoot
        const escapeIni = path.join(avdRoot, "Escape_AVD.ini");
        yield* fs.writeFileString(escapeIni, `path=${outsideDir}\n`);

        const ops = withLocalDeviceManagement(baseOperations([]), {
          fs,
          path,
          hostPlatform: "darwin",
          getEnvironment: Effect.succeed({ ANDROID_AVD_HOME: avdRoot }),
          run: () => Effect.succeed({ code: 127, stdout: "", stderr: "spawn avdmanager ENOENT" }),
        });

        // Safe deletion succeeds and removes both .avd dir and .ini file
        yield* ops.delete!({
          id: "Safe_AVD",
          name: "Safe_AVD",
          platform: "android",
          version: "Android 16",
          booted: false,
          physical: false,
          deletable: true,
        });
        expect(yield* fs.exists(safeAvdDir)).toBe(false);
        expect(yield* fs.exists(safeIni)).toBe(false);

        // Escaping .ini path is rejected without deleting outsideDir or the ini
        const escapeError = yield* Effect.flip(
          ops.delete!({
            id: "Escape_AVD",
            name: "Escape_AVD",
            platform: "android",
            version: "Android 16",
            booted: false,
            physical: false,
            deletable: true,
          }),
        );
        expect(escapeError).toMatchObject({
          _tag: "DeviceOperationError",
          operation: "delete",
          reason: "invalid_payload",
        });
        expect(yield* fs.exists(path.join(outsideDir, "keep.txt"))).toBe(true);
        expect(yield* fs.exists(escapeIni)).toBe(true);

        // Unsafe name with path traversal is rejected
        const traversalError = yield* Effect.flip(
          ops.delete!({
            id: "../outside",
            name: "../outside",
            platform: "android",
            version: "Android 16",
            booted: false,
            physical: false,
            deletable: true,
          }),
        );
        expect(traversalError).toMatchObject({
          _tag: "DeviceOperationError",
          operation: "delete",
          reason: "invalid_payload",
        });

        // Helper boundary verification
        expect(isStrictlyInsideDirectory(avdRoot, safeAvdDir, path)).toBe(true);
        expect(isStrictlyInsideDirectory(avdRoot, avdRoot, path)).toBe(false);
        expect(isStrictlyInsideDirectory(avdRoot, outsideDir, path)).toBe(false);
      }).pipe(Effect.provide(NodeServices.layer)),
  );
});
