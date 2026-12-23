/**
 * [INPUT]: Local DeviceOperations, Effect FileSystem/Path, process runner, and host environment.
 * [OUTPUT]: Local simulator/emulator disk-size enrichment and safe single-simulator deletion.
 * [POS]: Bottega server device helper wrapping LocalDeviceHost's DeviceHubOperations without modifying remote/cloud hosts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { DeviceOperationError } from "@t3tools/contracts/device";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import type { DeviceHostReady, DeviceOperations, HostDevice } from "../../device/DeviceHost.ts";
import { resolveInheritedAndroidAvdDirectory } from "./androidAvdDirectory.ts";

const EMULATOR_SERIAL = /^emulator-\d+$/;
const SIMCTL_LIST_TIMEOUT = Duration.seconds(10);
const SIMCTL_DELETE_TIMEOUT_MS = 30_000;
const AVD_DELETE_TIMEOUT_MS = 30_000;
const AVD_SIZE_TIMEOUT = Duration.seconds(5);
const MAX_DIRECTORY_WALK_ENTRIES = 10_000;

const SimctlDeviceEntry = Schema.Struct({
  udid: Schema.optional(Schema.String),
  dataPathSize: Schema.optional(Schema.Number),
});

const SimctlDeviceList = Schema.Struct({
  devices: Schema.Record(Schema.String, Schema.Array(SimctlDeviceEntry)),
});

const decodeSimctlDeviceList = Schema.decodeUnknownOption(Schema.fromJsonString(SimctlDeviceList));

export function isSafeAvdName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed !== name) return false;
  if (trimmed === "." || trimmed === "..") return false;
  if (trimmed.includes("..") || trimmed.includes("/") || trimmed.includes("\\")) return false;
  if (trimmed.includes("\0")) return false;
  return true;
}

function resolveAndroidAvdRoot(environment: NodeJS.ProcessEnv, path: Path.Path): string | null {
  const home = (environment.HOME ?? environment.USERPROFILE ?? "").trim();
  return resolveInheritedAndroidAvdDirectory(environment, path, home).path;
}

export function parseAvdIniPath(iniContent: string): string | null {
  for (const line of iniContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) continue;
    const match = /^path\s*=\s*(.+)$/.exec(trimmed);
    if (match?.[1]) {
      const value = match[1].trim();
      if (value.length > 0) return value;
    }
  }
  return null;
}

export function isStrictlyInsideDirectory(
  rootRealPath: string,
  targetRealPath: string,
  path: Path.Path,
): boolean {
  const relative = path.relative(rootRealPath, targetRealPath);
  return relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export function parseSimctlDiskBytes(stdout: string): ReadonlyMap<string, number> {
  const decoded = decodeSimctlDeviceList(stdout);
  if (Option.isNone(decoded)) return new Map();
  const sizes = new Map<string, number>();
  for (const entries of Object.values(decoded.value.devices)) {
    for (const entry of entries) {
      if (
        typeof entry.udid === "string" &&
        entry.udid.length > 0 &&
        typeof entry.dataPathSize === "number" &&
        Number.isFinite(entry.dataPathSize) &&
        entry.dataPathSize >= 0
      ) {
        sizes.set(entry.udid, entry.dataPathSize);
      }
    }
  }
  return sizes;
}

const measureDirectoryBytes = Effect.fn("LocalDeviceManagement.measureDirectoryBytes")(
  function* (fs: FileSystem.FileSystem, path: Path.Path, directoryPath: string) {
    const rootInfo = yield* fs.lstat(directoryPath).pipe(Effect.option);
    if (Option.isNone(rootInfo) || rootInfo.value.type !== "Directory") return undefined;

    let totalBytes = 0;
    let visitedEntries = 0;
    const stack: Array<string> = [directoryPath];

    while (stack.length > 0) {
      const current = stack.pop()!;
      const entries = yield* fs.readDirectory(current).pipe(Effect.orElseSucceed(() => []));
      for (const entry of entries) {
        if (++visitedEntries > MAX_DIRECTORY_WALK_ENTRIES) return totalBytes;
        const entryPath = path.join(current, entry);
        const info = yield* fs.lstat(entryPath).pipe(Effect.option);
        if (Option.isNone(info)) continue;
        if (info.value.type === "File") {
          totalBytes += Number(info.value.size);
        } else if (info.value.type === "Directory") {
          stack.push(entryPath);
        }
      }
    }

    return totalBytes;
  },
  Effect.timeoutOption(AVD_SIZE_TIMEOUT),
  Effect.map((result) => Option.getOrUndefined(result)),
  Effect.orElseSucceed(() => undefined),
);

const resolveAvdDirectoryCandidate = Effect.fn(
  "LocalDeviceManagement.resolveAvdDirectoryCandidate",
)(function* (fs: FileSystem.FileSystem, path: Path.Path, avdRoot: string, avdName: string) {
  const iniPath = path.join(avdRoot, `${avdName}.ini`);
  const iniContent = yield* fs.readFileString(iniPath).pipe(Effect.option);
  const configured = Option.isSome(iniContent) ? parseAvdIniPath(iniContent.value) : null;
  const avdDirPath = configured
    ? path.isAbsolute(configured)
      ? configured
      : path.resolve(avdRoot, configured)
    : path.join(avdRoot, `${avdName}.avd`);
  return { iniPath, avdDirPath };
});

const resolveAvdManagerCommand = Effect.fn("LocalDeviceManagement.resolveAvdManagerCommand")(
  function* (
    fs: FileSystem.FileSystem,
    path: Path.Path,
    environment: NodeJS.ProcessEnv,
    hostPlatform: NodeJS.Platform,
  ) {
    const binary = hostPlatform === "win32" ? "avdmanager.bat" : "avdmanager";
    const sdkRoot = environment.ANDROID_HOME?.trim() || environment.ANDROID_SDK_ROOT?.trim();
    if (!sdkRoot) return binary;

    const candidates = [
      path.join(sdkRoot, "cmdline-tools", "latest", "bin", binary),
      path.join(sdkRoot, "tools", "bin", binary),
    ];
    for (const candidate of candidates) {
      if (yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
        return candidate;
      }
    }
    const cmdlineDir = path.join(sdkRoot, "cmdline-tools");
    const versions = yield* fs.readDirectory(cmdlineDir).pipe(Effect.orElseSucceed(() => []));
    for (const version of versions.toSorted().toReversed()) {
      const candidate = path.join(cmdlineDir, version, "bin", binary);
      if (yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
        return candidate;
      }
    }
    return binary;
  },
);

const isCommandMissingResult = (result: { readonly code: number; readonly stderr: string }) =>
  result.code === 127 ||
  /\bENOENT\b|NotFound|command not found|No such file or directory/i.test(result.stderr);

const deleteAndroidAvdFilesFallback = Effect.fn(
  "LocalDeviceManagement.deleteAndroidAvdFilesFallback",
)(function* (options: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly environment: NodeJS.ProcessEnv;
  readonly avdName: string;
}) {
  const { fs, path, environment, avdName } = options;
  if (!isSafeAvdName(avdName)) {
    return yield* new DeviceOperationError({
      operation: "delete",
      reason: "invalid_payload",
      cause: new Error(`Unsafe Android AVD name: ${avdName}`),
    });
  }
  const avdRoot = resolveAndroidAvdRoot(environment, path);
  if (!avdRoot) {
    return yield* new DeviceOperationError({
      operation: "delete",
      reason: "command_failed",
      cause: new Error("Could not determine the Android AVD directory."),
    });
  }
  const avdRootReal = yield* fs.realPath(avdRoot).pipe(
    Effect.mapError(
      (cause) =>
        new DeviceOperationError({
          operation: "delete",
          reason: "command_failed",
          cause,
        }),
    ),
  );
  const { iniPath, avdDirPath } = yield* resolveAvdDirectoryCandidate(fs, path, avdRoot, avdName);

  const iniLstat = yield* fs.lstat(iniPath).pipe(Effect.option);
  const avdDirLstat = yield* fs.lstat(avdDirPath).pipe(Effect.option);

  if (Option.isNone(iniLstat) && Option.isNone(avdDirLstat)) {
    return yield* new DeviceOperationError({
      operation: "delete",
      reason: "command_failed",
      cause: new Error(`Android AVD "${avdName}" files were not found under ${avdRoot}.`),
    });
  }

  let verifiedIniReal: string | null = null;
  if (Option.isSome(iniLstat)) {
    const iniReal = yield* fs.realPath(iniPath).pipe(
      Effect.mapError(
        (cause) =>
          new DeviceOperationError({
            operation: "delete",
            reason: "command_failed",
            cause,
          }),
      ),
    );
    if (!isStrictlyInsideDirectory(avdRootReal, iniReal, path)) {
      return yield* new DeviceOperationError({
        operation: "delete",
        reason: "invalid_payload",
        cause: new Error(`Refusing to remove AVD metadata outside ${avdRootReal}.`),
      });
    }
    verifiedIniReal = iniReal;
  }

  let verifiedAvdDirReal: string | null = null;
  if (Option.isSome(avdDirLstat)) {
    if (avdDirLstat.value.type === "SymbolicLink") {
      return yield* new DeviceOperationError({
        operation: "delete",
        reason: "invalid_payload",
        cause: new Error(`Refusing to remove symlinked AVD directory for "${avdName}".`),
      });
    }
    const avdDirReal = yield* fs.realPath(avdDirPath).pipe(
      Effect.mapError(
        (cause) =>
          new DeviceOperationError({
            operation: "delete",
            reason: "command_failed",
            cause,
          }),
      ),
    );
    if (!isStrictlyInsideDirectory(avdRootReal, avdDirReal, path)) {
      return yield* new DeviceOperationError({
        operation: "delete",
        reason: "invalid_payload",
        cause: new Error(`Refusing to remove AVD directory outside ${avdRootReal}.`),
      });
    }
    verifiedAvdDirReal = avdDirReal;
  }

  if (verifiedAvdDirReal !== null) {
    yield* fs.remove(verifiedAvdDirReal, { recursive: true, force: true }).pipe(
      Effect.mapError(
        (cause) =>
          new DeviceOperationError({
            operation: "delete",
            reason: "command_failed",
            cause,
          }),
      ),
    );
  }
  if (verifiedIniReal !== null) {
    yield* fs.remove(iniPath, { force: true }).pipe(
      Effect.mapError(
        (cause) =>
          new DeviceOperationError({
            operation: "delete",
            reason: "command_failed",
            cause,
          }),
      ),
    );
  }
});

export function withLocalDeviceManagement(
  operations: DeviceOperations,
  options: {
    readonly run: DeviceHostReady["run"];
    readonly fs: FileSystem.FileSystem;
    readonly path: Path.Path;
    readonly getEnvironment: Effect.Effect<NodeJS.ProcessEnv>;
    readonly hostPlatform: NodeJS.Platform;
    readonly assertCurrent?: (
      operation: "list" | "delete",
    ) => Effect.Effect<void, DeviceOperationError>;
  },
): DeviceOperations {
  const { run, fs, path, getEnvironment, hostPlatform, assertCurrent } = options;

  const lookupIosDiskBytes = (devices: ReadonlyArray<HostDevice>) => {
    if (
      hostPlatform !== "darwin" ||
      !devices.some((device) => device.platform === "ios" && !device.physical)
    ) {
      return Effect.succeed<ReadonlyMap<string, number>>(new Map());
    }
    return run("xcrun", ["simctl", "list", "devices", "--json"], {
      timeoutMs: Duration.toMillis(SIMCTL_LIST_TIMEOUT),
      maxOutputBytes: 8 * 1024 * 1024,
    }).pipe(
      Effect.timeoutOption(SIMCTL_LIST_TIMEOUT),
      Effect.map((result) =>
        Option.isSome(result) && result.value.code === 0
          ? parseSimctlDiskBytes(result.value.stdout)
          : new Map<string, number>(),
      ),
      Effect.orElseSucceed(() => new Map<string, number>()),
    );
  };

  const lookupAndroidAvdBytes = (
    device: HostDevice,
    avdRoot: string | null,
  ): Effect.Effect<number | undefined> => {
    if (!avdRoot || device.platform !== "android" || device.physical) {
      return Effect.undefined;
    }
    const avdName = !EMULATOR_SERIAL.test(device.name)
      ? device.name
      : !EMULATOR_SERIAL.test(device.id)
        ? device.id
        : null;
    if (!avdName || !isSafeAvdName(avdName)) {
      return Effect.undefined;
    }
    return resolveAvdDirectoryCandidate(fs, path, avdRoot, avdName).pipe(
      Effect.flatMap(({ avdDirPath }) => measureDirectoryBytes(fs, path, avdDirPath)),
      Effect.orElseSucceed(() => undefined),
    );
  };

  const list: DeviceOperations["list"] = Effect.gen(function* () {
    if (assertCurrent) yield* assertCurrent("list");
    const listed = yield* operations.list;
    if (assertCurrent) yield* assertCurrent("list");
    if (listed.devices.length === 0) return listed;

    const environment = yield* getEnvironment.pipe(Effect.orElseSucceed(() => ({})));
    const avdRoot = resolveAndroidAvdRoot(environment, path);
    const iosDiskBytes = yield* lookupIosDiskBytes(listed.devices);

    const enrichedDevices = yield* Effect.forEach(
      listed.devices,
      (device): Effect.Effect<HostDevice> => {
        if (device.physical) {
          return Effect.succeed(device);
        }
        if (device.platform === "ios") {
          const diskBytes = iosDiskBytes.get(device.id);
          return Effect.succeed({
            ...device,
            deletable: true,
            ...(diskBytes !== undefined ? { diskBytes } : {}),
          });
        }
        return lookupAndroidAvdBytes(device, avdRoot).pipe(
          Effect.map((diskBytes) => ({
            ...device,
            deletable: true,
            ...(diskBytes !== undefined ? { diskBytes } : {}),
          })),
        );
      },
      { concurrency: 4 },
    );

    return {
      ...listed,
      devices: enrichedDevices,
    };
  });

  const deleteDevice: NonNullable<DeviceOperations["delete"]> = Effect.fn(
    "LocalDeviceManagement.delete",
  )(function* (device) {
    if (device.physical) {
      return yield* new DeviceOperationError({
        operation: "delete",
        reason: "hub_rejected",
        cause: new Error(`Physical device ${device.name} cannot be deleted.`),
      });
    }

    if (device.platform === "ios") {
      const result = yield* run("xcrun", ["simctl", "delete", device.id], {
        timeoutMs: SIMCTL_DELETE_TIMEOUT_MS,
      });
      if (result.code !== 0) {
        return yield* new DeviceOperationError({
          operation: "delete",
          reason: "command_failed",
          exitCode: result.code,
          cause: result.stderr.trim() || result.stdout.trim() || "xcrun simctl delete failed.",
        });
      }
      return;
    }

    let avdName: string | undefined = !EMULATOR_SERIAL.test(device.name)
      ? device.name
      : !EMULATOR_SERIAL.test(device.id)
        ? device.id
        : undefined;

    if (!avdName && EMULATOR_SERIAL.test(device.id)) {
      const lookup = yield* run("adb", ["-s", device.id, "emu", "avd", "name"], {
        timeoutMs: 5_000,
      });
      if (lookup.code === 0) {
        avdName = lookup.stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find((line) => line.length > 0 && line !== "OK" && !line.startsWith("KO"));
      }
    }

    if (!avdName || !isSafeAvdName(avdName)) {
      return yield* new DeviceOperationError({
        operation: "delete",
        reason: "invalid_payload",
        cause: new Error(`Could not determine a valid Android AVD name for ${device.id}.`),
      });
    }

    const environment = yield* getEnvironment.pipe(Effect.orElseSucceed(() => ({})));
    const avdmanager = yield* resolveAvdManagerCommand(fs, path, environment, hostPlatform);
    if (assertCurrent) yield* assertCurrent("delete");
    const result = yield* run(avdmanager, ["delete", "avd", "-n", avdName], {
      timeoutMs: AVD_DELETE_TIMEOUT_MS,
    });
    if (result.code === 0) return;

    if (isCommandMissingResult(result)) {
      if (assertCurrent) yield* assertCurrent("delete");
      yield* deleteAndroidAvdFilesFallback({ fs, path, environment, avdName });
      return;
    }

    return yield* new DeviceOperationError({
      operation: "delete",
      reason: "command_failed",
      exitCode: result.code,
      cause: result.stderr.trim() || result.stdout.trim() || "avdmanager delete avd failed.",
    });
  });

  return {
    ...operations,
    list,
    delete: deleteDevice,
  };
}
