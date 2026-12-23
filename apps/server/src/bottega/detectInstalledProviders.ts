/**
 * [INPUT]: ServerSettingsService, ProviderInstanceRegistryMutator, AntigravityInstallation, withVendorCliInstallPath, HostProcess, SpawnExecutableResolution, ChildProcessSpawner, and deriveProviderInstanceConfigMap.
 * [OUTPUT]: First-run local CLI provider detection, auto-enable, and ProviderRegistry discovery builder for unconfigured default-disabled built-in providers.
 * [POS]: Bottega onboarding helper wired into ProviderRegistry.refresh when first-run setup probes installed agents on this computer.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isManagedDriverAllowed,
  type ManagedPolicySummary,
} from "@t3tools/contracts/managedPolicy";
import {
  defaultInstanceIdForDriver,
  ProviderDriverKind,
  type ProviderInstanceConfigMap,
  type ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { withVendorCliInstallPath } from "@t3tools/provider-core/server/instanceEnvironment";
import {
  providerProbeEnvironment,
  spawnAndCollect,
} from "@t3tools/provider-core/server/snapshotProbe";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSpawnCommand, SpawnExecutableResolution } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as AntigravityInstallation from "../provider/AntigravityInstallation.ts";
import { deriveProviderInstanceConfigMap } from "../provider/ProviderInstanceRegistryHydration.ts";
import * as ProviderInstanceRegistryMutator from "../provider/ProviderInstanceRegistryMutator.ts";
import * as ServerSettingsModule from "../serverSettings.ts";

interface LocalCliProviderSpec {
  readonly driver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  readonly binary: string;
  readonly kind: "simple" | "antigravity" | "fx";
}

function makeSpec(
  driverName: string,
  binary: string,
  kind: LocalCliProviderSpec["kind"] = "simple",
): LocalCliProviderSpec {
  const driver = ProviderDriverKind.make(driverName);
  return {
    driver,
    instanceId: defaultInstanceIdForDriver(driver),
    binary,
    kind,
  };
}

/**
 * Default-disabled built-in providers backed by a local CLI executable.
 * Excludes `codex`/`claudeAgent` (enabled by default) and `cursor` (bundled SDK, no local CLI).
 */
const AUTO_DETECTABLE_CLI_PROVIDERS: ReadonlyArray<LocalCliProviderSpec> = [
  makeSpec("antigravity", "agy", "antigravity"),
  makeSpec("opencode", "opencode"),
  makeSpec("pi", "pi"),
  makeSpec("kiro", "kiro-cli"),
  makeSpec("muse", "muse"),
  makeSpec("fx", "fx", "fx"),
];

const FX_DISAMBIGUATION_TIMEOUT = "2 seconds";

const FxAgentStatusProbe = Schema.fromJsonString(
  Schema.Struct({
    auth: Schema.optional(Schema.String),
    auth_help: Schema.optional(Schema.String),
    model: Schema.optional(Schema.String),
    model_source: Schema.optional(Schema.String),
    modes: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String }))),
  }),
);
const decodeFxAgentStatus = Schema.decodeUnknownOption(FxAgentStatusProbe);

export function isFxAgentStatusOutput(stdout: string): boolean {
  const decoded = decodeFxAgentStatus(stdout);
  if (Option.isNone(decoded)) return false;
  const status = decoded.value;
  return (
    status.auth !== undefined ||
    status.auth_help !== undefined ||
    status.model !== undefined ||
    status.model_source !== undefined ||
    status.modes !== undefined
  );
}

/**
 * True only when the default instance has not been configured yet and its driver is permitted by
 * managed policy. Any existing instance entry (custom binary, server URL, or explicit toggle) is
 * left untouched.
 */
export function isProviderEligibleForAutoEnable(
  spec: Pick<LocalCliProviderSpec, "driver" | "instanceId">,
  settings: Pick<ServerSettings, "providerInstances">,
  managedPolicy: ManagedPolicySummary | undefined,
): boolean {
  if (!isManagedDriverAllowed(managedPolicy, spec.driver)) {
    return false;
  }
  return !Object.hasOwn(settings.providerInstances, spec.instanceId);
}

const probeFxAgentCli = Effect.fn("detectInstalledProviders.probeFxAgentCli")(function* (
  binaryPath: string,
  environment: NodeJS.ProcessEnv,
) {
  const probeEnv = providerProbeEnvironment(environment);
  const spawnCommand = yield* resolveSpawnCommand(binaryPath, ["status", "--json"], {
    env: probeEnv,
  });
  const outcome = yield* spawnAndCollect(
    binaryPath,
    ChildProcess.make(spawnCommand.command, spawnCommand.args, {
      env: probeEnv,
      shell: spawnCommand.shell,
      stdin: "ignore",
    }),
  ).pipe(Effect.timeoutOption(FX_DISAMBIGUATION_TIMEOUT), Effect.result);
  if (Result.isFailure(outcome) || Option.isNone(outcome.success)) {
    return false;
  }
  const result = outcome.success.value;
  return result.code === 0 && isFxAgentStatusOutput(result.stdout);
});

const isSpecInstalled = Effect.fn("detectInstalledProviders.isSpecInstalled")(function* (
  spec: LocalCliProviderSpec,
) {
  const resolveExecutable = yield* SpawnExecutableResolution;
  const platform = yield* HostProcess.Platform;
  const probeEnv = yield* withVendorCliInstallPath(yield* HostProcess.Environment);

  if (spec.kind === "antigravity") {
    const antigravity = yield* Effect.serviceOption(
      AntigravityInstallation.AntigravityInstallation,
    );
    if (Option.isSome(antigravity)) {
      return yield* antigravity.value.resolve(undefined, probeEnv).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
    }
    return (
      (yield* Effect.promise(async () => resolveExecutable(spec.binary, platform, probeEnv))) !==
      undefined
    );
  }

  const foundOnPath = yield* Effect.promise(async () =>
    resolveExecutable(spec.binary, platform, probeEnv),
  );
  if (foundOnPath === undefined) {
    return false;
  }

  if (spec.kind === "fx") {
    // Disambiguate the `fx` coding agent from antonmedv's popular `fx` JSON viewer CLI.
    return yield* probeFxAgentCli(foundOnPath, probeEnv);
  }

  return true;
});

/** Detects installed default-disabled local CLI providers that have not been configured yet. */
const detectInstalledCliProviders = Effect.fn(
  "detectInstalledProviders.detectInstalledCliProviders",
)(function* (input: {
  readonly settings: Pick<ServerSettings, "providerInstances">;
  readonly managedPolicy: ManagedPolicySummary | undefined;
}) {
  const candidates = AUTO_DETECTABLE_CLI_PROVIDERS.filter((spec) =>
    isProviderEligibleForAutoEnable(spec, input.settings, input.managedPolicy),
  );
  if (candidates.length === 0) {
    return [] as ReadonlyArray<LocalCliProviderSpec>;
  }
  const checked = yield* Effect.forEach(
    candidates,
    (spec) => isSpecInstalled(spec).pipe(Effect.map((installed) => (installed ? spec : null))),
    { concurrency: "unbounded" },
  );
  return checked.filter((spec): spec is LocalCliProviderSpec => spec !== null);
});

/**
 * Probes locally installed default-disabled CLIs during first-run onboarding, atomically creates
 * `enabled: true` entries for unconfigured installed providers, and reconciles the instance registry.
 */
export const enableInstalledCliProviders = Effect.fn(
  "detectInstalledProviders.enableInstalledCliProviders",
)(function* (input: {
  readonly serverSettings: ServerSettingsModule.ServerSettingsService["Service"];
  readonly reconcile: (configMap: ProviderInstanceConfigMap) => Effect.Effect<void>;
}) {
  const initialSettingsResult = yield* input.serverSettings.getSettings.pipe(Effect.result);
  if (Result.isFailure(initialSettingsResult)) {
    return [] as ReadonlyArray<ProviderInstanceId>;
  }
  const detected = yield* detectInstalledCliProviders({
    settings: initialSettingsResult.success,
    managedPolicy: input.serverSettings.managedPolicy,
  });
  if (detected.length === 0) {
    return [] as ReadonlyArray<ProviderInstanceId>;
  }

  const enabledIds: Array<ProviderInstanceId> = [];

  for (const spec of detected) {
    // Atomic `create` fails under the settings write lock if a concurrent edit configured this id.
    const saved = yield* input.serverSettings
      .updateProviderInstance({
        operation: "create",
        instanceId: spec.instanceId,
        instance: {
          driver: spec.driver,
          enabled: true,
        },
      })
      .pipe(Effect.result);
    if (Result.isSuccess(saved)) {
      enabledIds.push(spec.instanceId);
    } else {
      yield* Effect.logDebug("skipped auto-enabling detected CLI provider", {
        instanceId: spec.instanceId,
        driver: spec.driver,
        reason: String(saved.failure),
      });
    }
  }

  if (enabledIds.length > 0) {
    // Reconcile the latest authoritative snapshot under the settings lock so concurrent edits are never dropped.
    yield* input.serverSettings
      .withSettingsSnapshot((current) => input.reconcile(deriveProviderInstanceConfigMap(current)))
      .pipe(Effect.ignore);
  }

  return enabledIds;
});

/**
 * Captures the host and settings services once during ProviderRegistry construction and returns
 * an effect that runs onboarding CLI discovery and invokes `onEnabled` when any provider is added.
 */
export const makeInstalledCliProviderDiscovery = Effect.fn(
  "detectInstalledProviders.makeInstalledCliProviderDiscovery",
)(function* (input: { readonly onEnabled: Effect.Effect<void> }) {
  const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
  const instanceRegistryMutator =
    yield* ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutator;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const hostEnvironment = yield* HostProcess.Environment;
  const hostPlatform = yield* HostProcess.Platform;
  const hostHome = yield* HostProcess.HomeDirectory;
  const spawnExecutableResolution = yield* SpawnExecutableResolution;
  const antigravityInstallation = yield* Effect.serviceOption(
    AntigravityInstallation.AntigravityInstallation,
  );

  const discoveryLayer = Layer.mergeAll(
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Layer.succeed(HostProcess.Environment, hostEnvironment),
    Layer.succeed(HostProcess.Platform, hostPlatform),
    Layer.succeed(HostProcess.HomeDirectory, hostHome),
    Layer.succeed(SpawnExecutableResolution, spawnExecutableResolution),
    ...(Option.isSome(antigravityInstallation)
      ? [
          Layer.succeed(
            AntigravityInstallation.AntigravityInstallation,
            antigravityInstallation.value,
          ),
        ]
      : []),
  );

  return Effect.gen(function* () {
    const enabledIds = yield* enableInstalledCliProviders({
      serverSettings,
      reconcile: (configMap) => instanceRegistryMutator.reconcile(configMap),
    }).pipe(Effect.provide(discoveryLayer));
    if (enabledIds.length > 0) {
      yield* input.onEnabled;
    }
  });
});
