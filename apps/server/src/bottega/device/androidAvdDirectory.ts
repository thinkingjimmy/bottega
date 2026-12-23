/**
 * [INPUT]: Host environment, home directory, Path/FileSystem services, ServerSettings patch/service, and local device host/daemon metadata.
 * [OUTPUT]: Pure resolution, environment injection, directory inspection, settings validation, bound local runner/runtime generation guards, and daemon AVD switch helpers.
 * [POS]: Bottega server device module owning all custom local Android AVD directory logic for ServerSettings, LocalDeviceHost, LocalDeviceManagement, and DeviceService.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  AndroidAvdDirectoryChoice,
  AndroidAvdDirectoryEnvVar,
  DeviceInspectAndroidAvdDirectoryResult,
} from "@t3tools/contracts/bottega";
import {
  DeviceOperationError,
  LOCAL_DEVICE_HOST_ID,
  type DeviceHostId,
} from "@t3tools/contracts/device";
import { ServerSettingsError, type ServerSettingsPatch } from "@t3tools/contracts/settings";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as DeviceHost from "../../device/DeviceHost.ts";
import { isFilesystemRoot } from "../../worktreesDirectory.ts";
import { isSafeAvdName } from "./localDeviceManagement.ts";

const MAX_AVD_DIRECTORY_ENTRIES = 500;
const DAEMON_AVD_DIR_FILENAME = "daemon-avd-dir.json";
const DAEMON_STATE_FILENAME = "daemon.json";

const DaemonAvdDirFile = Schema.Struct({
  androidAvdDirectory: Schema.NullOr(Schema.String),
});
const decodeDaemonAvdDirFile = Schema.decodeUnknownEffect(Schema.fromJsonString(DaemonAvdDirFile));
const encodeDaemonAvdDirFile = Schema.encodeEffect(Schema.fromJsonString(DaemonAvdDirFile));

export type AndroidAvdDirectoryResolveResult =
  | { readonly ok: true; readonly path: string | null }
  | { readonly ok: false; readonly error: "not_absolute" | "filesystem_root" };

export interface InheritedAndroidAvdDirectory {
  readonly source: AndroidAvdDirectoryEnvVar | null;
  readonly path: string | null;
}

export interface AgentDeviceDaemonIdentity {
  readonly pid?: number | undefined;
  readonly httpPort: number;
  readonly token: string;
}

export function resolveAndroidAvdDirectory(
  setting: string,
  path: Path.Path,
  home: string,
): AndroidAvdDirectoryResolveResult {
  const trimmed = setting.trim();
  if (trimmed === "") {
    return { ok: true, path: null };
  }
  const expanded = expandHomePath(trimmed, home);
  if (!path.isAbsolute(expanded)) {
    return { ok: false, error: "not_absolute" };
  }
  const resolved = path.resolve(expanded);
  if (isFilesystemRoot(resolved, path)) {
    return { ok: false, error: "filesystem_root" };
  }
  return { ok: true, path: resolved };
}

function resolveEnvParentAvdDirectory(
  envValue: string,
  path: Path.Path,
  home: string,
): string | null {
  const trimmed = envValue.trim();
  if (!trimmed) return null;
  const expanded = expandHomePath(trimmed, home);
  if (!path.isAbsolute(expanded)) return null;
  const candidate = path.resolve(path.join(expanded, "avd"));
  return isFilesystemRoot(candidate, path) ? null : candidate;
}

/**
 * Resolves the effective Android AVD directory inherited from the host environment when
 * `localAndroidAvdDirectory` is empty, following Android SDK precedence:
 * `ANDROID_AVD_HOME` > `ANDROID_EMULATOR_HOME/avd` > `ANDROID_USER_HOME/avd` > `~/.android/avd`.
 */
export function resolveInheritedAndroidAvdDirectory(
  environment: NodeJS.ProcessEnv,
  path: Path.Path,
  home: string,
): InheritedAndroidAvdDirectory {
  const trimmedHome = home.trim();
  const explicitAvd = environment.ANDROID_AVD_HOME?.trim() ?? "";
  if (explicitAvd) {
    const resolved = resolveAndroidAvdDirectory(explicitAvd, path, trimmedHome);
    if (resolved.ok && resolved.path !== null) {
      return { source: "ANDROID_AVD_HOME", path: resolved.path };
    }
  }
  const emulatorAvd = resolveEnvParentAvdDirectory(
    environment.ANDROID_EMULATOR_HOME ?? "",
    path,
    trimmedHome,
  );
  if (emulatorAvd !== null) {
    return { source: "ANDROID_EMULATOR_HOME", path: emulatorAvd };
  }
  const userAvd = resolveEnvParentAvdDirectory(
    environment.ANDROID_USER_HOME ?? "",
    path,
    trimmedHome,
  );
  if (userAvd !== null) {
    return { source: "ANDROID_USER_HOME", path: userAvd };
  }
  const defaultPath = trimmedHome ? path.resolve(path.join(trimmedHome, ".android", "avd")) : null;
  return { source: null, path: defaultPath };
}

export function applyAndroidAvdDirectory(
  environment: NodeJS.ProcessEnv,
  resolvedDirectory: string | null,
): NodeJS.ProcessEnv {
  if (resolvedDirectory === null) {
    return environment;
  }
  return {
    ...environment,
    ANDROID_AVD_HOME: resolvedDirectory,
  };
}

function classifyFsError(
  error: unknown,
): "not_found" | "permission_denied" | "not_a_directory" | "other" {
  const candidate = error as {
    readonly reason?:
      | { readonly _tag?: string; readonly cause?: { readonly code?: string } }
      | string;
    readonly cause?: { readonly code?: string };
    readonly code?: string;
  } | null;
  const reasonTag =
    typeof candidate?.reason === "object" && candidate.reason !== null
      ? candidate.reason._tag
      : typeof candidate?.reason === "string"
        ? candidate.reason
        : undefined;
  const code =
    (typeof candidate?.reason === "object" && candidate.reason !== null
      ? candidate.reason.cause?.code
      : undefined) ??
    candidate?.cause?.code ??
    candidate?.code;
  if (code === "ENOENT" || reasonTag === "NotFound") return "not_found";
  if (code === "EACCES" || code === "EPERM" || reasonTag === "PermissionDenied") {
    return "permission_denied";
  }
  if (code === "ENOTDIR") return "not_a_directory";
  return "other";
}

interface ProbeAvdDirectoryResult {
  readonly exists: boolean;
  readonly isDirectory: boolean;
  readonly avdCount: number;
  readonly error?: "filesystem_root" | "not_a_directory" | "permission_denied";
}

const probeAvdDirectory = Effect.fn("AndroidAvdDirectory.probe")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  directoryPath: string,
): Effect.fn.Return<ProbeAvdDirectoryResult> {
  const statResult = yield* fs.stat(directoryPath).pipe(Effect.result);
  if (statResult._tag === "Failure") {
    const kind = classifyFsError(statResult.failure);
    if (kind === "permission_denied") {
      return { exists: true, isDirectory: true, avdCount: 0, error: "permission_denied" };
    }
    if (kind === "not_a_directory") {
      return { exists: true, isDirectory: false, avdCount: 0, error: "not_a_directory" };
    }
    return { exists: false, isDirectory: false, avdCount: 0 };
  }
  if (statResult.success.type !== "Directory") {
    return { exists: true, isDirectory: false, avdCount: 0, error: "not_a_directory" };
  }
  // Re-check after resolving symlinks so a link pointing to `/` cannot bypass the root guard.
  const realPathResult = yield* fs.realPath(directoryPath).pipe(Effect.result);
  if (realPathResult._tag === "Failure") {
    if (classifyFsError(realPathResult.failure) === "permission_denied") {
      return { exists: true, isDirectory: true, avdCount: 0, error: "permission_denied" };
    }
  } else if (isFilesystemRoot(realPathResult.success, path)) {
    return { exists: true, isDirectory: true, avdCount: 0, error: "filesystem_root" };
  }
  const readResult = yield* fs.readDirectory(directoryPath).pipe(Effect.result);
  if (readResult._tag === "Failure") {
    const kind = classifyFsError(readResult.failure);
    if (kind === "permission_denied") {
      return { exists: true, isDirectory: true, avdCount: 0, error: "permission_denied" };
    }
    return { exists: true, isDirectory: true, avdCount: 0 };
  }
  let avdCount = 0;
  let inspectedEntries = 0;
  for (const entry of readResult.success) {
    if (++inspectedEntries > MAX_AVD_DIRECTORY_ENTRIES) break;
    if (!entry.endsWith(".ini")) continue;
    const avdName = entry.slice(0, -4);
    if (!isSafeAvdName(avdName)) continue;
    const entryInfo = yield* fs.stat(path.join(directoryPath, entry)).pipe(Effect.option);
    if (Option.isSome(entryInfo) && entryInfo.value.type === "File") {
      avdCount += 1;
    }
  }
  return { exists: true, isDirectory: true, avdCount };
});

export const inspectAndroidAvdDirectory = Effect.fn("AndroidAvdDirectory.inspect")(
  function* (options: {
    readonly fs: FileSystem.FileSystem;
    readonly path: Path.Path;
    readonly environment: NodeJS.ProcessEnv;
    readonly home: string;
    readonly requestedPath?: string | undefined;
  }): Effect.fn.Return<DeviceInspectAndroidAvdDirectoryResult> {
    const { fs, path, environment, home, requestedPath } = options;
    const trimmedHome = home.trim();
    const defaultPath = trimmedHome
      ? path.resolve(path.join(trimmedHome, ".android", "avd"))
      : null;
    const inherited = resolveInheritedAndroidAvdDirectory(environment, path, trimmedHome);
    const envDiffersFromDefault =
      inherited.source !== null &&
      inherited.path !== null &&
      (defaultPath === null || inherited.path !== defaultPath);

    const choices: Array<AndroidAvdDirectoryChoice> = [];
    if (envDiffersFromDefault && inherited.source !== null && inherited.path !== null) {
      const probe = yield* probeAvdDirectory(fs, path, inherited.path);
      choices.push({
        id: "env",
        envVar: inherited.source,
        path: inherited.path,
        exists: probe.exists && probe.isDirectory && probe.error !== "filesystem_root",
        avdCount: probe.avdCount,
        ...(probe.error === "permission_denied" ? { error: "permission_denied" as const } : {}),
      });
    }
    if (defaultPath !== null) {
      const probe = yield* probeAvdDirectory(fs, path, defaultPath);
      choices.push({
        id: "default",
        path: defaultPath,
        exists: probe.exists && probe.isDirectory && probe.error !== "filesystem_root",
        avdCount: probe.avdCount,
        ...(probe.error === "permission_denied" ? { error: "permission_denied" as const } : {}),
      });
    }

    const trimmedRequest = requestedPath?.trim() ?? "";
    if (!trimmedRequest) {
      return {
        choices,
        emptyInheritsEnv: envDiffersFromDefault,
      };
    }

    const resolvedRequest = resolveAndroidAvdDirectory(trimmedRequest, path, trimmedHome);
    if (!resolvedRequest.ok) {
      return {
        choices,
        emptyInheritsEnv: envDiffersFromDefault,
        inspected: {
          inputPath: trimmedRequest,
          resolvedPath: null,
          exists: false,
          isDirectory: false,
          avdCount: 0,
          error: resolvedRequest.error,
        },
      };
    }

    const targetPath = resolvedRequest.path;
    if (targetPath === null) {
      return {
        choices,
        emptyInheritsEnv: envDiffersFromDefault,
      };
    }

    const probe = yield* probeAvdDirectory(fs, path, targetPath);
    return {
      choices,
      emptyInheritsEnv: envDiffersFromDefault,
      inspected: {
        inputPath: trimmedRequest,
        resolvedPath: targetPath,
        exists: probe.exists,
        isDirectory: probe.isDirectory,
        avdCount: probe.avdCount,
        ...(probe.error !== undefined ? { error: probe.error } : {}),
      },
    };
  },
);

export const inspectHostAndroidAvdDirectory = Effect.fn("AndroidAvdDirectory.inspectHost")(
  function* (options: {
    readonly fs: FileSystem.FileSystem;
    readonly path: Path.Path;
    readonly environment: NodeJS.ProcessEnv;
    readonly requestedPath?: string | undefined;
  }): Effect.fn.Return<DeviceInspectAndroidAvdDirectoryResult> {
    const home = (options.environment.HOME ?? options.environment.USERPROFILE ?? "").trim();
    return yield* inspectAndroidAvdDirectory({
      fs: options.fs,
      path: options.path,
      environment: options.environment,
      home,
      requestedPath: options.requestedPath,
    });
  },
);

export const validateLocalAndroidAvdDirectoryPatch = Effect.fn(
  "AndroidAvdDirectory.validateSettingsPatch",
)(function* (
  patch: Pick<ServerSettingsPatch, "localAndroidAvdDirectory">,
  options: {
    readonly fs: FileSystem.FileSystem;
    readonly path: Path.Path;
    readonly settingsPath: string;
    readonly home?: string;
  },
): Effect.fn.Return<void, ServerSettingsError> {
  if (patch.localAndroidAvdDirectory === undefined) return;
  const trimmed = patch.localAndroidAvdDirectory.trim();
  if (trimmed === "") return;

  const home = options.home ?? (yield* HostProcess.HomeDirectory);
  const resolved = resolveAndroidAvdDirectory(trimmed, options.path, home);
  if (!resolved.ok) {
    const message =
      resolved.error === "filesystem_root"
        ? "Local Android AVD directory cannot be a filesystem root."
        : "Local Android AVD directory must be an absolute path.";
    return yield* new ServerSettingsError({
      settingsPath: options.settingsPath,
      operation: "normalize",
      cause: new Error(message),
    });
  }
  if (resolved.path === null) return;

  const probe = yield* probeAvdDirectory(options.fs, options.path, resolved.path);
  if (probe.error === "filesystem_root") {
    return yield* new ServerSettingsError({
      settingsPath: options.settingsPath,
      operation: "normalize",
      cause: new Error("Local Android AVD directory cannot be a filesystem root."),
    });
  }
  if (probe.error === "not_a_directory") {
    return yield* new ServerSettingsError({
      settingsPath: options.settingsPath,
      operation: "normalize",
      cause: new Error("Local Android AVD directory path points to a file, not a directory."),
    });
  }
  if (probe.error === "permission_denied") {
    return yield* new ServerSettingsError({
      settingsPath: options.settingsPath,
      operation: "normalize",
      cause: new Error(
        "Bottega does not have permission to access the local Android AVD directory.",
      ),
    });
  }
});

export function readConfiguredLocalAndroidAvdDirectory<E>(options: {
  readonly getSettings: Option.Option<
    Effect.Effect<{ readonly localAndroidAvdDirectory: string }, E>
  >;
  readonly path: Path.Path;
  readonly environment: NodeJS.ProcessEnv;
}): Effect.Effect<string | null> {
  if (Option.isNone(options.getSettings)) return Effect.succeed(null);
  return options.getSettings.value.pipe(
    Effect.map((settings) => {
      const home = (options.environment.HOME ?? options.environment.USERPROFILE ?? "").trim();
      const resolved = resolveAndroidAvdDirectory(
        settings.localAndroidAvdDirectory,
        options.path,
        home,
      );
      return resolved.ok ? resolved.path : null;
    }),
    Effect.orElseSucceed(() => null),
  );
}

export function readDaemonAvdDir(
  fs: FileSystem.FileSystem,
  path: Path.Path,
  stateDir: string,
): Effect.Effect<string | null> {
  return fs.readFileString(path.join(stateDir, DAEMON_AVD_DIR_FILENAME)).pipe(
    Effect.flatMap(decodeDaemonAvdDirFile),
    Effect.map((file) => file.androidAvdDirectory),
    Effect.orElseSucceed(() => null),
  );
}

function writeDaemonAvdDir(
  fs: FileSystem.FileSystem,
  path: Path.Path,
  stateDir: string,
  androidAvdDirectory: string | null,
): Effect.Effect<void> {
  const filePath = path.join(stateDir, DAEMON_AVD_DIR_FILENAME);
  return androidAvdDirectory === null
    ? fs.remove(filePath, { force: true }).pipe(Effect.ignore)
    : encodeDaemonAvdDirFile({ androidAvdDirectory }).pipe(
        Effect.flatMap((contents) => writeFileStringAtomically({ filePath, contents })),
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.ignore,
      );
}

export function removeDaemonAvdDir(
  fs: FileSystem.FileSystem,
  path: Path.Path,
  stateDir: string,
): Effect.Effect<void> {
  return fs
    .remove(path.join(stateDir, DAEMON_AVD_DIR_FILENAME), { force: true })
    .pipe(Effect.ignore);
}

function isSameAgentDeviceDaemon(
  previous: AgentDeviceDaemonIdentity,
  current: AgentDeviceDaemonIdentity,
): boolean {
  if (previous.httpPort !== current.httpPort || previous.token !== current.token) {
    return false;
  }
  if (previous.pid !== undefined && current.pid !== undefined) {
    return previous.pid === current.pid;
  }
  return true;
}

const isDaemonStillRunning = Effect.fn("AndroidAvdDirectory.isDaemonStillRunning")(function* (
  daemon: AgentDeviceDaemonIdentity,
  answersHealth: (httpPort: number) => Effect.Effect<boolean>,
  isProcessAlive: (pid: number) => Effect.Effect<boolean>,
): Effect.fn.Return<boolean> {
  const stillAnswering = yield* answersHealth(daemon.httpPort);
  const stillAlive = daemon.pid !== undefined ? yield* isProcessAlive(daemon.pid) : false;
  return stillAnswering || stillAlive;
});

export const clearDaemonAvdDirIfRetired = Effect.fn(
  "AndroidAvdDirectory.clearDaemonAvdDirIfRetired",
)(function* (options: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly stateDir: string;
  readonly recorded: Option.Option<AgentDeviceDaemonIdentity>;
  readonly answersHealth: (httpPort: number) => Effect.Effect<boolean>;
  readonly isProcessAlive: (pid: number) => Effect.Effect<boolean>;
}): Effect.fn.Return<void> {
  if (Option.isSome(options.recorded)) {
    if (
      yield* isDaemonStillRunning(
        options.recorded.value,
        options.answersHealth,
        options.isProcessAlive,
      )
    ) {
      return;
    }
    yield* removeDaemonAvdDir(options.fs, options.path, options.stateDir);
    return;
  }
  const daemonExists = yield* options.fs
    .exists(options.path.join(options.stateDir, DAEMON_STATE_FILENAME))
    .pipe(Effect.orElseSucceed(() => true));
  if (!daemonExists) {
    yield* removeDaemonAvdDir(options.fs, options.path, options.stateDir);
  }
});

export type ExistingDaemonAvdDecision =
  | { readonly action: "reuse" }
  | { readonly action: "start"; readonly replacedDaemon: AgentDeviceDaemonIdentity | null };

export const resolveExistingAgentDeviceDaemonForAvd = Effect.fn(
  "AndroidAvdDirectory.resolveExistingAgentDeviceDaemon",
)(function* (options: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly stateDir: string;
  readonly hostId: DeviceHostId;
  readonly existing: AgentDeviceDaemonIdentity;
  readonly samePin: boolean;
  readonly recordedAvdDir: string | null;
  readonly desiredAvdDir: string | null;
  readonly stopDaemon: Effect.Effect<void>;
  readonly answersHealth: (httpPort: number) => Effect.Effect<boolean>;
  readonly isProcessAlive: (pid: number) => Effect.Effect<boolean>;
}): Effect.fn.Return<ExistingDaemonAvdDecision, DeviceHost.AgentDeviceStartError> {
  const healthAlive = yield* options.answersHealth(options.existing.httpPort);
  const pidAlive =
    options.existing.pid !== undefined
      ? yield* options.isProcessAlive(options.existing.pid)
      : false;
  const sameAvdDir = options.recordedAvdDir === options.desiredAvdDir;
  if (healthAlive && options.samePin && sameAvdDir) {
    return { action: "reuse" };
  }
  if ((healthAlive || pidAlive) && !sameAvdDir) {
    yield* options.stopDaemon;
    if (
      yield* isDaemonStillRunning(options.existing, options.answersHealth, options.isProcessAlive)
    ) {
      return yield* new DeviceHost.AgentDeviceStartError({
        hostId: options.hostId,
        stateDir: options.stateDir,
        exitCode: null,
        reason: "daemon_retirement_unconfirmed",
        cause: new Error(
          "The previous agent-device daemon did not exit before switching Android AVD directories.",
        ),
      });
    }
    yield* options.fs
      .remove(options.path.join(options.stateDir, DAEMON_STATE_FILENAME), { force: true })
      .pipe(Effect.ignore);
    yield* removeDaemonAvdDir(options.fs, options.path, options.stateDir);
    return { action: "start", replacedDaemon: options.existing };
  }
  // Remove registration only when both health and recorded PID confirm the old daemon is gone.
  if (!healthAlive && !pidAlive) {
    yield* options.fs
      .remove(options.path.join(options.stateDir, DAEMON_STATE_FILENAME), { force: true })
      .pipe(Effect.ignore);
    if (!sameAvdDir) {
      yield* removeDaemonAvdDir(options.fs, options.path, options.stateDir);
    }
  }
  return { action: "start", replacedDaemon: null };
});

export const confirmAgentDeviceDaemonAvdStart = Effect.fn(
  "AndroidAvdDirectory.confirmAgentDeviceDaemonStart",
)(function* (options: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly stateDir: string;
  readonly hostId: DeviceHostId;
  readonly replacedDaemon: AgentDeviceDaemonIdentity | null;
  readonly started: AgentDeviceDaemonIdentity;
  readonly desiredAvdDir: string | null;
  readonly recordDirectory: boolean;
}): Effect.fn.Return<void, DeviceHost.AgentDeviceStartError> {
  if (
    options.replacedDaemon !== null &&
    isSameAgentDeviceDaemon(options.replacedDaemon, options.started)
  ) {
    return yield* new DeviceHost.AgentDeviceStartError({
      hostId: options.hostId,
      stateDir: options.stateDir,
      exitCode: null,
      reason: "daemon_retirement_unconfirmed",
      cause: new Error(
        "The previous agent-device daemon registration remained active after switching Android AVD directories.",
      ),
    });
  }
  if (options.recordDirectory) {
    yield* writeDaemonAvdDir(options.fs, options.path, options.stateDir, options.desiredAvdDir);
  }
});

const STALE_AVD_DIRECTORY_MESSAGE =
  "The local Android AVD directory changed while this operation was in progress.";

function staleAvdDirectoryOperationError(operation: "list" | "delete"): DeviceOperationError {
  return new DeviceOperationError({
    operation,
    reason: "command_failed",
    cause: new Error(STALE_AVD_DIRECTORY_MESSAGE),
  });
}

export function bindLocalAvdDirectoryRuntime(options: {
  readonly isCurrent: Effect.Effect<boolean>;
  readonly runWithAvdDirectory: DeviceHost.DeviceHostReady["run"];
  readonly boundEnvironment: Effect.Effect<NodeJS.ProcessEnv>;
}): {
  readonly boundRun: DeviceHost.DeviceHostReady["run"];
  readonly boundEnvironment: Effect.Effect<NodeJS.ProcessEnv>;
  readonly assertCurrent: (
    operation: "list" | "delete",
  ) => Effect.Effect<void, DeviceOperationError>;
} {
  const assertCurrent = (operation: "list" | "delete"): Effect.Effect<void, DeviceOperationError> =>
    options.isCurrent.pipe(
      Effect.flatMap((current) =>
        current ? Effect.void : Effect.fail(staleAvdDirectoryOperationError(operation)),
      ),
    );
  const boundRun: DeviceHost.DeviceHostReady["run"] = (command, args, runOptions) =>
    options.isCurrent.pipe(
      Effect.flatMap((current) =>
        current
          ? options.runWithAvdDirectory(command, args, runOptions)
          : Effect.succeed({ stdout: "", stderr: STALE_AVD_DIRECTORY_MESSAGE, code: 1 }),
      ),
    );
  return {
    boundRun,
    boundEnvironment: options.boundEnvironment,
    assertCurrent,
  };
}

export function hubBindingKey(hub: DeviceHost.DeviceHubEndpoint): string {
  return `${hub.origin}\u0000${hub.token ?? ""}`;
}

interface HostCachedBinding {
  readonly generation: number;
  readonly avdDir: string;
  readonly hubKey: string;
}

export interface HostRuntimeGenerationTracker {
  readonly generation: (hostId: DeviceHostId) => number;
  readonly isCurrent: (hostId: DeviceHostId, startedGeneration: number) => boolean;
  readonly canRetainIncompleteDevices: (
    hostId: DeviceHostId,
    avdDir: string,
    hubKey: string,
  ) => boolean;
  readonly recordPublishedListing: (
    hostId: DeviceHostId,
    startedGeneration: number,
    avdDir: string,
    hubKey: string,
  ) => void;
  readonly resetHost: (hostId: DeviceHostId) => number;
  readonly assertDeleteTargetCurrent: (options: {
    readonly hostId: DeviceHostId;
    readonly startedGeneration: number;
    readonly startedAvdDir: string;
    readonly currentAvdDir: string;
    readonly readyHubKey: string;
    readonly hasCachedDevice: boolean;
  }) => Effect.Effect<void, DeviceOperationError>;
}

export function createHostRuntimeGenerationTracker(): HostRuntimeGenerationTracker {
  const generations = new Map<DeviceHostId, number>();
  const cachedBindings = new Map<DeviceHostId, HostCachedBinding>();

  const generation = (hostId: DeviceHostId) => generations.get(hostId) ?? 0;

  return {
    generation,
    isCurrent: (hostId, startedGeneration) => generation(hostId) === startedGeneration,
    canRetainIncompleteDevices: (hostId, avdDir, hubKey) => {
      if (hostId !== LOCAL_DEVICE_HOST_ID) return true;
      const binding = cachedBindings.get(hostId);
      return binding === undefined || (binding.avdDir === avdDir && binding.hubKey === hubKey);
    },
    recordPublishedListing: (hostId, startedGeneration, avdDir, hubKey) => {
      cachedBindings.set(hostId, { generation: startedGeneration, avdDir, hubKey });
    },
    resetHost: (hostId) => {
      const next = generation(hostId) + 1;
      generations.set(hostId, next);
      cachedBindings.delete(hostId);
      return next;
    },
    assertDeleteTargetCurrent: Effect.fn("AndroidAvdDirectory.assertDeleteTargetCurrent")(
      function* ({
        hostId,
        startedGeneration,
        startedAvdDir,
        currentAvdDir,
        readyHubKey,
        hasCachedDevice,
      }) {
        if (generation(hostId) !== startedGeneration) {
          return yield* staleAvdDirectoryOperationError("delete");
        }
        if (hostId !== LOCAL_DEVICE_HOST_ID) {
          return;
        }
        if (currentAvdDir !== startedAvdDir) {
          return yield* staleAvdDirectoryOperationError("delete");
        }
        const binding = cachedBindings.get(hostId);
        if (binding !== undefined) {
          if (
            binding.generation !== startedGeneration ||
            binding.avdDir !== currentAvdDir ||
            binding.hubKey !== readyHubKey
          ) {
            return yield* staleAvdDirectoryOperationError("delete");
          }
          return;
        }
        // After a runtime reset, refuse to refresh a newly switched directory on behalf of a pre-reset delete request.
        if (!hasCachedDevice && startedGeneration > 0) {
          return yield* staleAvdDirectoryOperationError("delete");
        }
      },
    ),
  };
}

export const resetLocalHostRuntime = Effect.fn("AndroidAvdDirectory.resetLocalHostRuntime")(
  function* (options: {
    readonly hostId: DeviceHostId;
    readonly tracker: HostRuntimeGenerationTracker;
    readonly bumpListingRevision: () => void;
    readonly stopHost: Effect.Effect<void>;
    readonly clearHostCaches: () => void;
    readonly publishWithoutHost: Effect.Effect<unknown>;
  }) {
    options.tracker.resetHost(options.hostId);
    options.bumpListingRevision();
    yield* options.stopHost;
    options.clearHostCaches();
    yield* options.publishWithoutHost;
  },
);
