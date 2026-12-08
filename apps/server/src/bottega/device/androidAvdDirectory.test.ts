/**
 * [INPUT]: Temporary host directories, mocked FileSystem permission failures, and real ServerSettingsService persistence.
 * [OUTPUT]: Unit and integration test coverage for local Android AVD directory resolution, inspection, env precedence, and settings validation.
 * [POS]: Test suite for apps/server/src/bottega/device/androidAvdDirectory.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";

import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../config.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ManagedPolicy from "../../policy/ManagedPolicy.ts";
import * as ServerSettings from "../../serverSettings.ts";
import {
  inspectAndroidAvdDirectory,
  resolveAndroidAvdDirectory,
  resolveInheritedAndroidAvdDirectory,
  validateLocalAndroidAvdDirectoryPatch,
} from "./androidAvdDirectory.ts";

const makePermissionDeniedError = (method: "stat" | "readDirectory", targetPath: string) =>
  PlatformError.systemError({
    _tag: "PermissionDenied",
    module: "FileSystem",
    method,
    pathOrDescriptor: targetPath,
    description: "EACCES: permission denied",
  });

const layerRealServerSettings = () =>
  ServerSettings.layer.pipe(
    Layer.provide(ServerSecretStore.layer),
    Layer.provide(ManagedPolicy.layerTest()),
    Layer.provideMerge(Layer.fresh(SqlitePersistence.layerMemory)),
    Layer.provideMerge(
      Layer.fresh(
        ServerConfig.layerTest(process.cwd(), {
          prefix: "bottega-avd-settings-test-",
        }),
      ),
    ),
    Layer.provideMerge(NodeServices.layer),
    Layer.provideMerge(NodeCrypto.layer),
  );

describe("androidAvdDirectory", () => {
  it.effect("resolves empty, home-relative, and absolute paths while rejecting invalid roots", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      expect(resolveAndroidAvdDirectory("", path, "/Users/dev")).toEqual({ ok: true, path: null });
      expect(resolveAndroidAvdDirectory("   ", path, "/Users/dev")).toEqual({
        ok: true,
        path: null,
      });
      expect(resolveAndroidAvdDirectory("~/simulators/avds", path, "/Users/dev")).toEqual({
        ok: true,
        path: path.resolve("/Users/dev/simulators/avds"),
      });
      expect(resolveAndroidAvdDirectory("/Volumes/SSD/avds/", path, "/Users/dev")).toEqual({
        ok: true,
        path: path.resolve("/Volumes/SSD/avds"),
      });
      expect(resolveAndroidAvdDirectory("relative/avds", path, "/Users/dev")).toEqual({
        ok: false,
        error: "not_absolute",
      });
      expect(resolveAndroidAvdDirectory("/", path, "/Users/dev")).toEqual({
        ok: false,
        error: "filesystem_root",
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "follows Android SDK environment precedence: ANDROID_AVD_HOME > ANDROID_EMULATOR_HOME > ANDROID_USER_HOME > default",
    () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const home = "/Users/dev";

        expect(
          resolveInheritedAndroidAvdDirectory(
            {
              ANDROID_AVD_HOME: "/custom/avd",
              ANDROID_EMULATOR_HOME: "/custom/emulator-home",
              ANDROID_USER_HOME: "/custom/user-home",
            },
            path,
            home,
          ),
        ).toEqual({
          source: "ANDROID_AVD_HOME",
          path: path.resolve("/custom/avd"),
        });

        expect(
          resolveInheritedAndroidAvdDirectory(
            {
              ANDROID_EMULATOR_HOME: "/custom/emulator-home",
              ANDROID_USER_HOME: "/custom/user-home",
            },
            path,
            home,
          ),
        ).toEqual({
          source: "ANDROID_EMULATOR_HOME",
          path: path.resolve("/custom/emulator-home/avd"),
        });

        expect(
          resolveInheritedAndroidAvdDirectory(
            {
              ANDROID_USER_HOME: "/custom/user-home",
            },
            path,
            home,
          ),
        ).toEqual({
          source: "ANDROID_USER_HOME",
          path: path.resolve("/custom/user-home/avd"),
        });

        expect(resolveInheritedAndroidAvdDirectory({}, path, home)).toEqual({
          source: null,
          path: path.resolve("/Users/dev/.android/avd"),
        });

        // A root ANDROID_EMULATOR_HOME / ANDROID_USER_HOME still yields a valid non-root `/avd` path.
        expect(
          resolveInheritedAndroidAvdDirectory({ ANDROID_EMULATOR_HOME: "/" }, path, home),
        ).toEqual({
          source: "ANDROID_EMULATOR_HOME",
          path: path.resolve("/avd"),
        });
        expect(resolveInheritedAndroidAvdDirectory({ ANDROID_USER_HOME: "/" }, path, home)).toEqual(
          {
            source: "ANDROID_USER_HOME",
            path: path.resolve("/avd"),
          },
        );
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "inspects default, env, and custom Android AVD directories with AVD counts, env vars, and errors",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-avd-inspect-" });
        const defaultDir = path.join(root, ".android", "avd");
        const envDir = path.join(root, "env-avds");
        const emulatorHome = path.join(root, "emulator-home");
        const emulatorAvdDir = path.join(emulatorHome, "avd");
        const customDir = path.join(root, "custom-avds");
        const missingDir = path.join(root, "not-created-yet");
        const regularFile = path.join(root, "not-a-dir.txt");
        yield* fs.makeDirectory(defaultDir, { recursive: true });
        yield* fs.makeDirectory(envDir, { recursive: true });
        yield* fs.makeDirectory(emulatorAvdDir, { recursive: true });
        yield* fs.makeDirectory(customDir, { recursive: true });
        yield* fs.writeFileString(path.join(defaultDir, "Pixel_9.ini"), "path=/tmp/Pixel_9.avd\n");
        yield* fs.writeFileString(path.join(envDir, "Wear_OS.ini"), "path=/tmp/Wear_OS.avd\n");
        yield* fs.writeFileString(path.join(envDir, "Tablet.ini"), "path=/tmp/Tablet.avd\n");
        yield* fs.writeFileString(path.join(emulatorAvdDir, "Fold.ini"), "path=/tmp/Fold.avd\n");
        yield* fs.writeFileString(path.join(customDir, "Pixel_8.ini"), "path=/tmp/Pixel_8.avd\n");
        yield* fs.makeDirectory(path.join(customDir, "Folder.ini"), { recursive: true });
        yield* fs.writeFileString(path.join(customDir, "README.txt"), "ignored");
        yield* fs.writeFileString(regularFile, "file");

        const withoutEnv = yield* inspectAndroidAvdDirectory({
          fs,
          path,
          environment: { HOME: root },
          home: root,
          requestedPath: customDir,
        });
        expect(withoutEnv.emptyInheritsEnv).toBe(false);
        expect(withoutEnv.choices).toEqual([
          { id: "default", path: defaultDir, exists: true, avdCount: 1 },
        ]);
        expect(withoutEnv.inspected).toEqual({
          inputPath: customDir,
          resolvedPath: customDir,
          exists: true,
          isDirectory: true,
          avdCount: 1,
        });

        const withEnv = yield* inspectAndroidAvdDirectory({
          fs,
          path,
          environment: { HOME: root, ANDROID_AVD_HOME: envDir },
          home: root,
          requestedPath: regularFile,
        });
        expect(withEnv.emptyInheritsEnv).toBe(true);
        expect(withEnv.choices).toEqual([
          { id: "env", envVar: "ANDROID_AVD_HOME", path: envDir, exists: true, avdCount: 2 },
          { id: "default", path: defaultDir, exists: true, avdCount: 1 },
        ]);
        expect(withEnv.inspected).toEqual({
          inputPath: regularFile,
          resolvedPath: regularFile,
          exists: true,
          isDirectory: false,
          avdCount: 0,
          error: "not_a_directory",
        });

        const withEmulatorHome = yield* inspectAndroidAvdDirectory({
          fs,
          path,
          environment: { HOME: root, ANDROID_EMULATOR_HOME: emulatorHome },
          home: root,
          requestedPath: missingDir,
        });
        expect(withEmulatorHome.emptyInheritsEnv).toBe(true);
        expect(withEmulatorHome.choices).toEqual([
          {
            id: "env",
            envVar: "ANDROID_EMULATOR_HOME",
            path: emulatorAvdDir,
            exists: true,
            avdCount: 1,
          },
          { id: "default", path: defaultDir, exists: true, avdCount: 1 },
        ]);
        expect(withEmulatorHome.inspected).toEqual({
          inputPath: missingDir,
          resolvedPath: missingDir,
          exists: false,
          isDirectory: false,
          avdCount: 0,
        });

        const relative = yield* inspectAndroidAvdDirectory({
          fs,
          path,
          environment: { HOME: root },
          home: root,
          requestedPath: "relative/avds",
        });
        expect(relative.inspected).toEqual({
          inputPath: "relative/avds",
          resolvedPath: null,
          exists: false,
          isDirectory: false,
          avdCount: 0,
          error: "not_absolute",
        });
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "distinguishes permission-denied directories from missing directories during inspection and validation",
    () =>
      Effect.gen(function* () {
        const realFs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* realFs.makeTempDirectoryScoped({ prefix: "bottega-avd-perm-" });
        const statDeniedDir = path.join(root, "stat-denied");
        const readDeniedDir = path.join(root, "read-denied");
        yield* realFs.makeDirectory(readDeniedDir, { recursive: true });

        const guardedFs: FileSystem.FileSystem = {
          ...realFs,
          stat: (target) =>
            target === statDeniedDir
              ? Effect.fail(makePermissionDeniedError("stat", target))
              : realFs.stat(target),
          readDirectory: (target, options) =>
            target === readDeniedDir
              ? Effect.fail(makePermissionDeniedError("readDirectory", target))
              : realFs.readDirectory(target, options),
        };

        const statDenied = yield* inspectAndroidAvdDirectory({
          fs: guardedFs,
          path,
          environment: { HOME: root, ANDROID_AVD_HOME: statDeniedDir },
          home: root,
          requestedPath: statDeniedDir,
        });
        expect(statDenied.choices[0]).toEqual({
          id: "env",
          envVar: "ANDROID_AVD_HOME",
          path: statDeniedDir,
          exists: true,
          avdCount: 0,
          error: "permission_denied",
        });
        expect(statDenied.inspected).toEqual({
          inputPath: statDeniedDir,
          resolvedPath: statDeniedDir,
          exists: true,
          isDirectory: true,
          avdCount: 0,
          error: "permission_denied",
        });

        const readDenied = yield* inspectAndroidAvdDirectory({
          fs: guardedFs,
          path,
          environment: { HOME: root },
          home: root,
          requestedPath: readDeniedDir,
        });
        expect(readDenied.inspected).toEqual({
          inputPath: readDeniedDir,
          resolvedPath: readDeniedDir,
          exists: true,
          isDirectory: true,
          avdCount: 0,
          error: "permission_denied",
        });

        const statFailure = yield* validateLocalAndroidAvdDirectoryPatch(
          { localAndroidAvdDirectory: statDeniedDir },
          { fs: guardedFs, path, settingsPath: "/tmp/settings.json", home: root },
        ).pipe(Effect.flip);
        expect(statFailure).toMatchObject({
          _tag: "ServerSettingsError",
          operation: "normalize",
        });

        const readFailure = yield* validateLocalAndroidAvdDirectoryPatch(
          { localAndroidAvdDirectory: readDeniedDir },
          { fs: guardedFs, path, settingsPath: "/tmp/settings.json", home: root },
        ).pipe(Effect.flip);
        expect(readFailure).toMatchObject({
          _tag: "ServerSettingsError",
          operation: "normalize",
        });
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "rejects invalid localAndroidAvdDirectory paths in ServerSettingsService.updateSettings without mutating stored settings",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const settings = yield* ServerSettings.ServerSettingsService;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-avd-persist-" });
        const validDir = path.join(root, "valid-avds");
        const missingDir = path.join(root, "future-avds");
        const regularFile = path.join(root, "not-a-dir.txt");
        const linkToRoot = path.join(root, "link-to-root");
        yield* fs.makeDirectory(validDir, { recursive: true });
        yield* fs.writeFileString(regularFile, "file");
        yield* fs.symlink("/", linkToRoot);

        const inspectedRootLink = yield* inspectAndroidAvdDirectory({
          fs,
          path,
          environment: { HOME: root },
          home: root,
          requestedPath: linkToRoot,
        });
        expect(inspectedRootLink.inspected?.error).toBe("filesystem_root");

        // Valid existing directory persists cleanly.
        const savedValid = yield* settings.updateSettings({ localAndroidAvdDirectory: validDir });
        expect(savedValid.localAndroidAvdDirectory).toBe(validDir);

        // Relative path, filesystem root, symlink to root, and regular file are rejected and preserve prior setting.
        for (const badPath of ["relative/avds", "/", linkToRoot, regularFile]) {
          const error = yield* settings
            .updateSettings({ localAndroidAvdDirectory: badPath })
            .pipe(Effect.flip);
          expect(error).toMatchObject({
            _tag: "ServerSettingsError",
            operation: "normalize",
          });
          expect((yield* settings.getSettings).localAndroidAvdDirectory).toBe(validDir);
        }

        // Not-yet-created absolute directory and clearing back to "" are allowed.
        const savedMissing = yield* settings.updateSettings({
          localAndroidAvdDirectory: missingDir,
        });
        expect(savedMissing.localAndroidAvdDirectory).toBe(missingDir);
        const cleared = yield* settings.updateSettings({ localAndroidAvdDirectory: "" });
        expect(cleared.localAndroidAvdDirectory).toBe("");
      }).pipe(Effect.provide(layerRealServerSettings())),
  );
});
