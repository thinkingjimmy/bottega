/**
 * [INPUT]: enableInstalledCliProviders, isProviderEligibleForAutoEnable, isFxAgentStatusOutput, AntigravityInstallation, ServerSettingsService.layerTest, ChildProcessSpawner, and NodeServices.
 * [OUTPUT]: Unit and Effect integration tests for first-run local CLI provider auto-detection and auto-enable.
 * [POS]: Test suite for apps/server/src/bottega/detectInstalledProviders.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ManagedPolicySummary } from "@t3tools/contracts/managedPolicy";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderInstanceConfigMap,
} from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { SpawnExecutableResolution } from "@t3tools/shared/shell";
import { vendorCliInstallDirectories } from "@t3tools/shared/vendorCliInstall";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Redacted from "effect/Redacted";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

import * as AntigravityInstallation from "../provider/AntigravityInstallation.ts";
import * as ModelManifest from "../provider/ModelManifest.ts";
import * as ServerSettingsModule from "../serverSettings.ts";
import {
  enableInstalledCliProviders,
  isFxAgentStatusOutput,
  isProviderEligibleForAutoEnable,
} from "./detectInstalledProviders.ts";

const encoder = new TextEncoder();

function makeProcessHandle(stdout: string, code: number, stderr = "") {
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(900_000_201),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(code)),
    exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(code) }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout: stdout.length === 0 ? Stream.empty : Stream.succeed(encoder.encode(stdout)),
    stderr: stderr.length === 0 ? Stream.empty : Stream.succeed(encoder.encode(stderr)),
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });
}

function makeFakeSpawner(
  respond: (command: { readonly command: string; readonly args: ReadonlyArray<string> }) => {
    readonly stdout: string;
    readonly code: number;
    readonly stderr?: string;
  },
) {
  return ChildProcessSpawner.make((command) => {
    if (command._tag !== "StandardCommand") {
      return Effect.succeed(makeProcessHandle("", 1));
    }
    const args = command.args.map((arg) => (typeof arg === "string" ? arg : Redacted.value(arg)));
    const reply = respond({ command: command.command, args });
    return Effect.succeed(makeProcessHandle(reply.stdout, reply.code, reply.stderr ?? ""));
  });
}

const makeTestLayer = (
  overrides?: Parameters<typeof ServerSettingsModule.ServerSettingsService.layerTest>[0],
  managedPolicy?: ManagedPolicySummary,
) =>
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    ServerSettingsModule.ServerSettingsService.layerTest(overrides, managedPolicy),
  );

const makeAntigravityTestInstallation = Effect.fn("test.makeAntigravityTestInstallation")(
  function* (options: {
    readonly baseDir: string;
    readonly platform: NodeJS.Platform;
    readonly arch: NodeJS.Architecture;
    readonly env: NodeJS.ProcessEnv;
    readonly home: string;
    readonly spawner: ChildProcessSpawner.ChildProcessSpawner["Service"];
  }) {
    return yield* AntigravityInstallation.makeAntigravityInstallation({
      baseDir: options.baseDir,
      validate: () => Effect.void,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, options.spawner),
          Layer.succeed(HostProcess.Platform, options.platform),
          Layer.succeed(HostProcess.Architecture, options.arch),
          Layer.succeed(HostProcess.Environment, options.env),
          Layer.succeed(HostProcess.HomeDirectory, options.home),
          Layer.succeed(ModelManifest.ModelManifest, {
            current: Effect.succeed(ModelManifest.BUNDLED_MODEL_MANIFEST),
            refresh: Effect.succeed(ModelManifest.BUNDLED_MODEL_MANIFEST),
            forceRefresh: Effect.succeed(ModelManifest.BUNDLED_MODEL_MANIFEST),
            refreshOnDemand: Effect.succeed(ModelManifest.BUNDLED_MODEL_MANIFEST),
            refreshInBackground: Effect.void,
          }),
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make((request) =>
              Effect.succeed(
                HttpClientResponse.fromWeb(request, new Response("{}", { status: 404 })),
              ),
            ),
          ),
        ),
      ),
    );
  },
);

describe("detectInstalledProviders", () => {
  it("recognizes fx agent status JSON and rejects unrelated output", () => {
    expect(isFxAgentStatusOutput('{"auth":"missing"}')).toBe(true);
    expect(isFxAgentStatusOutput('{"auth":"gateway","model":"gpt-5"}')).toBe(true);
    expect(isFxAgentStatusOutput('{"unrelated":true}')).toBe(false);
    expect(isFxAgentStatusOutput("not json")).toBe(false);
  });

  it("skips any already-configured instance and enforces managed policy", () => {
    const spec = {
      driver: ProviderDriverKind.make("opencode"),
      instanceId: ProviderInstanceId.make("opencode"),
    };

    expect(isProviderEligibleForAutoEnable(spec, DEFAULT_SERVER_SETTINGS, undefined)).toBe(true);
    expect(
      isProviderEligibleForAutoEnable(
        spec,
        {
          providerInstances: {
            [spec.instanceId]: { driver: spec.driver, enabled: false },
          },
        },
        undefined,
      ),
    ).toBe(false);
    // An existing entry without an explicit `enabled` flag (e.g. custom binaryPath or serverUrl) must be skipped.
    expect(
      isProviderEligibleForAutoEnable(
        spec,
        {
          providerInstances: {
            [spec.instanceId]: {
              driver: spec.driver,
              config: { serverUrl: "http://127.0.0.1:4096" },
            },
          },
        },
        undefined,
      ),
    ).toBe(false);
    expect(
      isProviderEligibleForAutoEnable(
        spec,
        {
          providerInstances: {
            [spec.instanceId]: { driver: ProviderDriverKind.make("codex") },
          },
        },
        undefined,
      ),
    ).toBe(false);
    expect(
      isProviderEligibleForAutoEnable(spec, DEFAULT_SERVER_SETTINGS, {
        organization: "Acme",
        lockedSettings: [],
        limits: {
          providers: {
            allowedDrivers: [ProviderDriverKind.make("codex")],
          },
        },
      }),
    ).toBe(false);
  });

  it.effect("enables installed default-disabled CLIs and reconciles the registry", () =>
    Effect.gen(function* () {
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
      const reconciled: Array<ProviderInstanceConfigMap> = [];

      const enabled = yield* enableInstalledCliProviders({
        serverSettings,
        reconcile: (configMap) =>
          Effect.sync(() => {
            reconciled.push(configMap);
          }),
      });

      expect(enabled).toEqual([
        ProviderInstanceId.make("antigravity"),
        ProviderInstanceId.make("opencode"),
        ProviderInstanceId.make("kiro"),
      ]);
      const next = yield* serverSettings.getSettings;
      expect(next.providerInstances[ProviderInstanceId.make("antigravity")]?.enabled).toBe(true);
      expect(next.providerInstances[ProviderInstanceId.make("opencode")]?.enabled).toBe(true);
      expect(next.providerInstances[ProviderInstanceId.make("kiro")]?.enabled).toBe(true);
      expect(next.providerInstances[ProviderInstanceId.make("pi")]).toBeUndefined();
      expect(next.providerInstances[ProviderInstanceId.make("muse")]).toBeUndefined();
      expect(reconciled).toHaveLength(1);
      expect(reconciled[0]![ProviderInstanceId.make("opencode")]?.enabled).toBe(true);
    }).pipe(
      Effect.provide(
        Layer.merge(
          makeTestLayer(),
          Layer.succeed(SpawnExecutableResolution, async (command) => {
            if (command === "agy") return "/usr/local/bin/agy";
            if (command === "opencode") return "/usr/local/bin/opencode";
            if (command === "kiro-cli") return "/usr/local/bin/kiro-cli";
            return undefined;
          }),
        ),
      ),
    ),
  );

  it.effect("ignores a stale managed Antigravity active.json without a usable release", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const platform: NodeJS.Platform =
        HostProcess.Platform.defaultValue() === "win32" ? "win32" : "linux";
      const arch: NodeJS.Architecture = "x64";
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-detect-agy-stale-" });
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-detect-agy-stale-home-" });
      const emptyPathDir = yield* fs.makeTempDirectoryScoped({
        prefix: "bottega-detect-agy-stale-path-",
      });
      const env: NodeJS.ProcessEnv =
        platform === "win32"
          ? {
              USERPROFILE: home,
              LOCALAPPDATA: path.join(home, "AppData", "Local"),
              PATH: emptyPathDir,
              PATHEXT: ".EXE;.CMD",
            }
          : { HOME: home, PATH: emptyPathDir };

      const managedDir = path.join(baseDir, "tools", "antigravity-acp", `${platform}-${arch}`);
      yield* fs.makeDirectory(managedDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(managedDir, "active.json"),
        JSON.stringify({ releaseId: "missing-release" }),
      );

      const installation = yield* makeAntigravityTestInstallation({
        baseDir,
        platform,
        arch,
        env,
        home,
        spawner: makeFakeSpawner(() => ({ stdout: "", code: 1 })),
      });
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;

      const enabled = yield* enableInstalledCliProviders({
        serverSettings,
        reconcile: () => Effect.void,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(AntigravityInstallation.AntigravityInstallation, installation),
            Layer.succeed(HostProcess.Platform, platform),
            Layer.succeed(HostProcess.HomeDirectory, home),
            Layer.succeed(HostProcess.Environment, env),
            Layer.succeed(SpawnExecutableResolution, async () => undefined),
          ),
        ),
      );
      expect(enabled).toEqual([]);
    }).pipe(Effect.provide(makeTestLayer()), Effect.scoped),
  );

  it.effect("detects a vendor-only Antigravity CLI outside PATH", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const platform: NodeJS.Platform =
        HostProcess.Platform.defaultValue() === "win32" ? "win32" : "linux";
      const arch: NodeJS.Architecture = "x64";
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-detect-agy-vendor-" });
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-detect-agy-vendor-home-" });
      const emptyPathDir = yield* fs.makeTempDirectoryScoped({
        prefix: "bottega-detect-agy-vendor-path-",
      });
      const env: NodeJS.ProcessEnv =
        platform === "win32"
          ? {
              USERPROFILE: home,
              LOCALAPPDATA: path.join(home, "AppData", "Local"),
              PATH: emptyPathDir,
              PATHEXT: ".EXE;.CMD",
            }
          : { HOME: home, PATH: emptyPathDir };

      const vendorDirs = vendorCliInstallDirectories({ platform, home, env });
      const agyVendorDir =
        platform === "win32"
          ? vendorDirs.find((dir) => dir.toLowerCase().endsWith("\\agy\\bin"))!
          : vendorDirs[0]!;
      yield* fs.makeDirectory(agyVendorDir, { recursive: true });
      const agyBinary = path.join(agyVendorDir, platform === "win32" ? "agy.exe" : "agy");
      yield* fs.writeFileString(agyBinary, "antigravity vendor cli\n", { mode: 0o755 });

      const spawner = makeFakeSpawner(({ args }) => {
        if (args.includes("--version")) return { stdout: "1.5.5\n", code: 0 };
        if (args.includes("acp") && args.includes("--help")) {
          return { stdout: "Usage: agy acp\n", code: 0 };
        }
        return { stdout: "", code: 1 };
      });
      const installation = yield* makeAntigravityTestInstallation({
        baseDir,
        platform,
        arch,
        env,
        home,
        spawner,
      });
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;

      const enabled = yield* enableInstalledCliProviders({
        serverSettings,
        reconcile: () => Effect.void,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(AntigravityInstallation.AntigravityInstallation, installation),
            Layer.succeed(HostProcess.Platform, platform),
            Layer.succeed(HostProcess.HomeDirectory, home),
            Layer.succeed(HostProcess.Environment, env),
            Layer.succeed(SpawnExecutableResolution, async () => undefined),
          ),
        ),
      );
      expect(enabled).toEqual([ProviderInstanceId.make("antigravity")]);
      const saved = yield* serverSettings.getSettings;
      expect(saved.providerInstances[ProviderInstanceId.make("antigravity")]).toEqual({
        driver: ProviderDriverKind.make("antigravity"),
        enabled: true,
      });
    }).pipe(Effect.provide(makeTestLayer()), Effect.scoped),
  );

  it.effect(
    "skips existing configured instances without an explicit enabled flag and reconciles the latest snapshot after a concurrent conflict",
    () =>
      Effect.gen(function* () {
        const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
        const reconciled: Array<ProviderInstanceConfigMap> = [];

        // Simulate a concurrent user edit creating `kiro` between initial settings read and atomic
        // `create`, while `antigravity` succeeds and `opencode` is already configured without `enabled`.
        const staleSnapshot = yield* serverSettings.getSettings;
        yield* serverSettings.updateProviderInstance({
          operation: "create",
          instanceId: ProviderInstanceId.make("kiro"),
          instance: {
            driver: ProviderDriverKind.make("kiro"),
            enabled: false,
            config: { binaryPath: "/custom/kiro-cli" },
          },
        });
        const racingSettings: ServerSettingsModule.ServerSettingsService["Service"] = {
          ...serverSettings,
          getSettings: Effect.succeed(staleSnapshot),
        };

        const enabled = yield* enableInstalledCliProviders({
          serverSettings: racingSettings,
          reconcile: (configMap) =>
            Effect.sync(() => {
              reconciled.push(configMap);
            }),
        }).pipe(
          Effect.provideService(SpawnExecutableResolution, async (command) => {
            if (command === "agy") return "/usr/local/bin/agy";
            if (command === "opencode") return "/usr/local/bin/opencode";
            if (command === "kiro-cli") return "/usr/local/bin/kiro-cli";
            return undefined;
          }),
        );

        expect(enabled).toEqual([ProviderInstanceId.make("antigravity")]);
        expect(reconciled).toHaveLength(1);
        expect(reconciled[0]![ProviderInstanceId.make("antigravity")]).toMatchObject({
          driver: ProviderDriverKind.make("antigravity"),
          enabled: true,
        });
        expect(reconciled[0]![ProviderInstanceId.make("kiro")]).toMatchObject({
          driver: ProviderDriverKind.make("kiro"),
          enabled: false,
          config: { binaryPath: "/custom/kiro-cli" },
        });
        expect(reconciled[0]![ProviderInstanceId.make("opencode")]).toMatchObject({
          driver: ProviderDriverKind.make("opencode"),
          config: { serverUrl: "http://127.0.0.1:4096" },
        });
        const next = yield* serverSettings.getSettings;
        expect(next.providerInstances[ProviderInstanceId.make("opencode")]).toEqual({
          driver: ProviderDriverKind.make("opencode"),
          config: { serverUrl: "http://127.0.0.1:4096" },
        });
        expect(next.providerInstances[ProviderInstanceId.make("kiro")]).toEqual({
          driver: ProviderDriverKind.make("kiro"),
          enabled: false,
          config: { binaryPath: "/custom/kiro-cli" },
        });
      }).pipe(
        Effect.provide(
          makeTestLayer({
            providerInstances: {
              [ProviderInstanceId.make("opencode")]: {
                driver: ProviderDriverKind.make("opencode"),
                config: { serverUrl: "http://127.0.0.1:4096" },
              },
            },
          }),
        ),
      ),
  );

  it.effect("distinguishes the real fx agent CLI from an unrelated fx binary", () =>
    Effect.gen(function* () {
      const serverSettings = yield* ServerSettingsModule.ServerSettingsService;

      const viewerEnabled = yield* enableInstalledCliProviders({
        serverSettings,
        reconcile: () => Effect.void,
      }).pipe(
        Effect.provide(
          Layer.merge(
            Layer.succeed(SpawnExecutableResolution, async (command) =>
              command === "fx" ? "/usr/local/bin/fx-viewer" : undefined,
            ),
            Layer.succeed(
              ChildProcessSpawner.ChildProcessSpawner,
              makeFakeSpawner(() => ({ stdout: "", stderr: "SyntaxError", code: 1 })),
            ),
          ),
        ),
      );
      expect(viewerEnabled).toEqual([]);

      const agentEnabled = yield* enableInstalledCliProviders({
        serverSettings,
        reconcile: () => Effect.void,
      }).pipe(
        Effect.provide(
          Layer.merge(
            Layer.succeed(SpawnExecutableResolution, async (command) =>
              command === "fx" ? "/usr/local/bin/fx-agent" : undefined,
            ),
            Layer.succeed(
              ChildProcessSpawner.ChildProcessSpawner,
              makeFakeSpawner(({ args }) =>
                args[0] === "status" && args[1] === "--json"
                  ? { stdout: '{"auth":"missing"}', code: 0 }
                  : { stdout: "", code: 1 },
              ),
            ),
          ),
        ),
      );
      expect(agentEnabled).toEqual([ProviderInstanceId.make("fx")]);
    }).pipe(Effect.provide(makeTestLayer())),
  );
});
