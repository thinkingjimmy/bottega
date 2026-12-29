import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
// bottega: Import Clock, Fiber, Queue, Ref, and TestClock for deterministic Connect exposure reconciliation tests.
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopManagedPolicy from "../app/DesktopManagedPolicy.ts";
import * as DesktopNetworkInterfaces from "./DesktopNetworkInterfaces.ts";
import * as DesktopServerExposure from "./DesktopServerExposure.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
// bottega: Exercise live Connect exposure reconciliation across link, revocation, and unlink transitions.
import { watchConnectLanExposure } from "../bottega/connectLanExposure.ts";

const encoder = new TextEncoder();

const emptyNetworkInterfaces: DesktopNetworkInterfaces.NetworkInterfaces = {};
const lanNetworkInterfaces: DesktopNetworkInterfaces.NetworkInterfaces = {
  en0: [
    {
      address: "192.168.1.20",
      family: "IPv4",
      internal: false,
    },
  ],
};

const tailnetNetworkInterfaces: DesktopNetworkInterfaces.NetworkInterfaces = {
  tailscale0: [
    {
      address: "100.90.1.2",
      family: "IPv4",
      internal: false,
    },
  ],
};

function layerMockSpawner(
  statusJson: string | (() => string) = "{}",
  onSpawn?: (args: ReadonlyArray<string>) => void,
) {
  return Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make((command) =>
      Effect.sync(() => {
        onSpawn?.((command as unknown as { readonly args: ReadonlyArray<string> }).args);
        return ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
          exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) }),
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          unref: Effect.succeed(Effect.void),
          stdin: Sink.drain,
          stdout: Stream.make(
            encoder.encode(typeof statusJson === "string" ? statusJson : statusJson()),
          ),
          stderr: Stream.empty,
          all: Stream.empty,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
        });
      }),
    ),
  );
}

function layerEnvironmentFor(baseDir: string, env: Record<string, string | undefined> = {}) {
  return DesktopEnvironment.layer({
    dirname: "/repo/apps/desktop/src",
    homeDirectory: baseDir,
    platform: "darwin",
    processArch: "x64",
    appVersion: "1.2.3",
    appPath: "/repo",
    isPackaged: true,
    resourcesPath: "/missing/resources",
    runningUnderArm64Translation: false,
  }).pipe(
    Layer.provide(
      Layer.mergeAll(
        NodeServices.layer,
        NodeCrypto.layer,
        DesktopConfig.layerTest({ BOTTEGA_HOME: baseDir, ...env }),
      ),
    ),
  );
}

function layer(input: {
  readonly baseDir: string;
  readonly networkInterfaces?: DesktopNetworkInterfaces.NetworkInterfaces;
  readonly env?: Record<string, string | undefined>;
  readonly spawnerLayer?: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>;
  readonly desktopSettingsLayer?: Layer.Layer<DesktopAppSettings.DesktopAppSettings>;
  readonly managedPolicyLayer?: Layer.Layer<DesktopManagedPolicy.DesktopManagedPolicy>;
}) {
  const env = { BOTTEGA_HOME: input.baseDir, ...input.env };
  const layerEnvironment = layerEnvironmentFor(input.baseDir, env);
  const layerNetwork = Layer.succeed(DesktopNetworkInterfaces.DesktopNetworkInterfaces, {
    read: Effect.succeed(input.networkInterfaces ?? emptyNetworkInterfaces),
  });

  return DesktopServerExposure.layer.pipe(
    Layer.provideMerge(input.desktopSettingsLayer ?? DesktopAppSettings.layer),
    Layer.provideMerge(input.managedPolicyLayer ?? DesktopManagedPolicy.layerTest()),
    Layer.provideMerge(NodeFileSystem.layer),
    Layer.provideMerge(NodeHttpClient.layerUndici),
    Layer.provideMerge(input.spawnerLayer ?? layerMockSpawner()),
    Layer.provideMerge(layerNetwork),
    Layer.provideMerge(DesktopConfig.layerTest(env)),
    Layer.provideMerge(layerEnvironment),
  );
}

const withHarness = <A, E, R>(
  networkInterfaces: DesktopNetworkInterfaces.NetworkInterfaces,
  effect: Effect.Effect<
    A,
    E,
    | R
    | DesktopEnvironment.DesktopEnvironment
    | FileSystem.FileSystem
    | DesktopServerExposure.DesktopServerExposure
    | DesktopAppSettings.DesktopAppSettings
  >,
  env: Record<string, string | undefined> = {},
  spawnerLayer?: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>,
  desktopSettingsLayer?: Layer.Layer<DesktopAppSettings.DesktopAppSettings>,
  managedPolicyLayer?: Layer.Layer<DesktopManagedPolicy.DesktopManagedPolicy>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({
      prefix: "t3-desktop-server-exposure-test-",
    });
    return yield* effect.pipe(
      Effect.provide(
        layer({
          baseDir,
          networkInterfaces,
          env,
          ...(spawnerLayer ? { spawnerLayer } : {}),
          ...(desktopSettingsLayer ? { desktopSettingsLayer } : {}),
          ...(managedPolicyLayer ? { managedPolicyLayer } : {}),
        }),
      ),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)), Effect.scoped);

describe("DesktopServerExposure", () => {
  it.effect("serves a network that connects after launch without a restart", () => {
    const networkInterfaces: Record<string, DesktopNetworkInterfaces.NetworkInterfaces[string]> =
      {};
    return withHarness(
      networkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        const settings = yield* DesktopAppSettings.DesktopAppSettings;
        yield* settings.setServerExposureMode("network-accessible");
        yield* serverExposure.configureFromSettings({ port: 4173 });
        assert.equal((yield* serverExposure.backendConfig).bindHost, "0.0.0.0");

        Object.assign(networkInterfaces, lanNetworkInterfaces);

        const state = yield* serverExposure.getState;
        assert.equal(state.mode, "network-accessible");
        assert.equal(state.endpointUrl, "http://192.168.1.20:4173");
      }),
    );
  });

  it.effect("starts local-only, Serve off, when a managed policy keeps clients local", () =>
    withHarness(
      lanNetworkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        const settings = yield* DesktopAppSettings.DesktopAppSettings;
        yield* settings.setServerExposureMode("network-accessible");
        yield* settings.setTailscaleServe({ enabled: true, port: Option.none() });

        const state = yield* serverExposure.configureFromSettings({ port: 4173 });
        assert.equal(state.mode, "local-only");
        const backendConfig = yield* serverExposure.backendConfig;
        assert.equal(backendConfig.bindHost, "127.0.0.1");
        assert.isFalse(backendConfig.tailscaleServeEnabled);
        // Choosing them again while the policy applies does not widen the backend either.
        yield* serverExposure.setMode("network-accessible");
        yield* serverExposure.setTailscaleServeEnabled({ enabled: true });
        assert.equal((yield* serverExposure.backendConfig).bindHost, "127.0.0.1");
        assert.isFalse((yield* serverExposure.backendConfig).tailscaleServeEnabled);
        // The saved choice returns once the policy allows it.
        const saved = yield* settings.get;
        assert.equal(saved.serverExposureMode, "network-accessible");
        assert.isTrue(saved.tailscaleServeEnabled);
      }),
      {},
      undefined,
      undefined,
      DesktopManagedPolicy.layerTest({
        schemaVersion: 1,
        organization: "Example Corp",
        limits: { clients: ["desktop"] },
      }),
    ),
  );

  it.effect("persists network-accessible mode and updates backend binding state", () =>
    withHarness(
      lanNetworkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        const settings = yield* DesktopAppSettings.DesktopAppSettings;

        yield* settings.load;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const change = yield* serverExposure.setMode("network-accessible");
        assert.equal(change.requiresRelaunch, true);
        assert.deepEqual(change.state, {
          mode: "network-accessible",
          endpointUrl: "http://192.168.1.20:4173",
          advertisedHost: "192.168.1.20",
          tailscaleServeEnabled: false,
          tailscaleServePort: 443,
        });

        const backendConfig = yield* serverExposure.backendConfig;
        assert.equal(backendConfig.bindHost, "0.0.0.0");
        assert.equal(backendConfig.httpBaseUrl.href, "http://127.0.0.1:4173/");

        const persisted = yield* settings.get;
        assert.equal(persisted.serverExposureMode, "network-accessible");
      }),
    ),
  );

  it.effect("advertises the Wi-Fi or Ethernet address ahead of bridges and tunnels", () =>
    withHarness(
      {
        bridge0: [{ address: "192.168.2.1", family: "IPv4", internal: false }],
        utun4: [{ address: "10.8.0.2", family: "IPv4", internal: false }],
        en0: [{ address: "192.168.1.20", family: "IPv4", internal: false }],
      },
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const change = yield* serverExposure.setMode("network-accessible");
        assert.equal(change.state.advertisedHost, "192.168.1.20");
      }),
    ),
  );

  it.effect("prefers a Hyper-V external switch over the Default Switch and WSL", () =>
    withHarness(
      {
        "vEthernet (WSL)": [{ address: "172.24.48.1", family: "IPv4", internal: false }],
        "vEthernet (Default Switch)": [{ address: "172.25.80.1", family: "IPv4", internal: false }],
        "vEthernet (WSL (Hyper-V firewall))": [
          { address: "172.24.144.1", family: "IPv4", internal: false },
        ],
        "vEthernet (External Switch)": [
          { address: "192.168.1.147", family: "IPv4", internal: false },
        ],
      },
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const change = yield* serverExposure.setMode("network-accessible");
        assert.equal(change.state.advertisedHost, "192.168.1.147");
      }),
    ),
  );

  it.effect("advertises a br-* host bridge only when no other LAN address exists", () =>
    withHarness(
      {
        "br-3f2a1b4c5d6e": [{ address: "172.18.0.1", family: "IPv4", internal: false }],
        "br-lan": [{ address: "192.168.10.20", family: "IPv4", internal: false }],
      },
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const change = yield* serverExposure.setMode("network-accessible");
        assert.equal(change.state.advertisedHost, "192.168.10.20");
      }),
    ),
  );

  it.effect("advertises the NIC ahead of an isolated br-* bridge listed first", () =>
    withHarness(
      {
        "br-test": [{ address: "10.99.0.1", family: "IPv4", internal: false }],
        en0: [{ address: "192.168.1.20", family: "IPv4", internal: false }],
      },
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const change = yield* serverExposure.setMode("network-accessible");
        assert.equal(change.state.advertisedHost, "192.168.1.20");
      }),
    ),
  );

  it.effect("skips RFC 2544 198.18.0.0/15 TUN adapters when advertising the LAN host", () =>
    withHarness(
      {
        Mihomo: [{ address: "198.18.0.1", family: "IPv4", internal: false }],
        Tailscale: [{ address: "100.111.91.102", family: "IPv4", internal: false }],
        Ethernet: [{ address: "192.168.1.3", family: "IPv4", internal: false }],
      },
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const change = yield* serverExposure.setMode("network-accessible");
        assert.equal(change.state.advertisedHost, "192.168.1.3");
        assert.equal(change.state.endpointUrl, "http://192.168.1.3:4173");
      }),
    ),
  );

  it.effect("advertises the current LAN address after the network changes", () => {
    const networkInterfaces: Record<
      string,
      readonly DesktopNetworkInterfaces.DesktopNetworkInterfaceInfo[] | undefined
    > = { ...lanNetworkInterfaces };

    return withHarness(
      networkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        yield* serverExposure.configureFromSettings({ port: 4173 });
        yield* serverExposure.setMode("network-accessible");

        networkInterfaces.en0 = [{ address: "10.0.0.5", family: "IPv4", internal: false }];

        const state = yield* serverExposure.getState;
        assert.equal(state.advertisedHost, "10.0.0.5");
        assert.equal(state.endpointUrl, "http://10.0.0.5:4173");
        const endpoints = yield* serverExposure.getAdvertisedEndpoints;
        assert.deepEqual(
          endpoints.map((endpoint) => endpoint.httpBaseUrl),
          ["http://127.0.0.1:4173/", "http://10.0.0.5:4173/"],
        );
        assert.equal((yield* serverExposure.backendConfig).bindHost, "0.0.0.0");
      }),
    );
  });

  it.effect("persists tailscale serve preferences atomically and retries repeated enables", () =>
    withHarness(
      emptyNetworkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        const settings = yield* DesktopAppSettings.DesktopAppSettings;

        yield* settings.load;
        yield* serverExposure.configureFromSettings({ port: 4173 });

        const alreadyOff = yield* serverExposure.setTailscaleServeEnabled({
          enabled: false,
        });
        assert.equal(alreadyOff.requiresRelaunch, false);

        const changed = yield* serverExposure.setTailscaleServeEnabled({
          enabled: true,
          port: 8443,
        });
        assert.equal(changed.requiresRelaunch, true);
        assert.equal(changed.state.tailscaleServeEnabled, true);
        assert.equal(changed.state.tailscaleServePort, 8443);

        const retried = yield* serverExposure.setTailscaleServeEnabled({
          enabled: true,
          port: 8443,
        });
        assert.equal(retried.requiresRelaunch, true);

        const persisted = yield* settings.get;
        assert.equal(persisted.tailscaleServeEnabled, true);
        assert.equal(persisted.tailscaleServePort, 8443);
      }),
    ),
  );

  it.effect.each([
    { name: "turned off", changes: [{ enabled: false }], proxyPort: 4173, removed: true },
    {
      name: "moved to another port",
      changes: [{ enabled: true, port: 8443 }],
      proxyPort: 4173,
      removed: true,
    },
    {
      name: "turned off and on again",
      changes: [{ enabled: false }, { enabled: true }],
      proxyPort: 4173,
      removed: false,
    },
    {
      name: "turned off while another app holds the route",
      changes: [{ enabled: false }],
      proxyPort: 9000,
      removed: false,
    },
  ])("retires the launch's Serve route: $name", ({ changes, proxyPort, removed }) => {
    const offCommands: Array<ReadonlyArray<string>> = [];
    // One reply answers both `tailscale status` and `tailscale serve status`.
    const status = JSON.stringify({
      Self: { DNSName: "desktop.tail.ts.net." },
      Web: {
        "desktop.tail.ts.net:443": {
          Handlers: { "/": { Proxy: `http://127.0.0.1:${proxyPort}` } },
        },
      },
    });
    return withHarness(
      emptyNetworkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        const settings = yield* DesktopAppSettings.DesktopAppSettings;
        yield* settings.setTailscaleServe({ enabled: true, port: Option.some(443) });
        yield* serverExposure.configureFromSettings({ port: 4173 });
        yield* Effect.forEach(changes, (change) => serverExposure.setTailscaleServeEnabled(change));

        yield* serverExposure.disableRetiredTailscaleServe;

        assert.deepEqual(
          offCommands,
          removed ? [["serve", "--https=443", "--set-path=/", "off"]] : [],
        );
      }),
      {},
      layerMockSpawner(status, (args) => {
        if (args.includes("off")) offCommands.push(args);
      }),
    );
  });

  it.effect("keeps Tailscale-only hosts network-accessible", () =>
    withHarness(
      tailnetNetworkInterfaces,
      Effect.gen(function* () {
        const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
        const settings = yield* DesktopAppSettings.DesktopAppSettings;
        yield* settings.setServerExposureMode("network-accessible");

        const state = yield* serverExposure.configureFromSettings({ port: 4173 });
        assert.equal(state.mode, "network-accessible");
        assert.equal(state.advertisedHost, null);
        assert.equal(state.endpointUrl, null);
        assert.equal((yield* serverExposure.backendConfig).bindHost, "0.0.0.0");

        const endpoints = yield* serverExposure.getAdvertisedEndpoints;
        assert.deepEqual(
          endpoints.map((endpoint) => [endpoint.reachability, endpoint.httpBaseUrl]),
          [
            ["loopback", "http://127.0.0.1:4173/"],
            ["private-network", "http://100.90.1.2:4173/"],
          ],
        );
      }),
    ),
  );

  it.effect(
    "refreshes Tailscale status when addresses change and caches unchanged addresses",
    () => {
      const networkInterfaces: Record<
        string,
        readonly DesktopNetworkInterfaces.DesktopNetworkInterfaceInfo[] | undefined
      > = { ...lanNetworkInterfaces };
      let statusJson = "{}";
      let statusReads = 0;

      return withHarness(
        networkInterfaces,
        Effect.gen(function* () {
          const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;
          yield* serverExposure.configureFromSettings({ port: 4173 });
          yield* serverExposure.setMode("network-accessible");

          const initial = yield* serverExposure.getAdvertisedEndpoints;
          assert.deepEqual(
            initial.map((endpoint) => endpoint.httpBaseUrl),
            ["http://127.0.0.1:4173/", "http://192.168.1.20:4173/"],
          );
          assert.equal(statusReads, 1);

          for (const [address, dnsName] of [
            ["100.90.1.2", "desktop.tail.ts.net"],
            ["100.90.1.3", "desktop.other-tail.ts.net"],
          ] as const) {
            networkInterfaces.vpn0 = [{ address, family: "IPv4", internal: false }];
            statusJson = JSON.stringify({
              Self: { DNSName: `${dnsName}.`, TailscaleIPs: [address] },
            });
            const previousReads = statusReads;

            const endpoints = yield* serverExposure.getAdvertisedEndpoints;
            assert.deepEqual(
              endpoints.map((endpoint) => endpoint.httpBaseUrl),
              [
                "http://127.0.0.1:4173/",
                "http://192.168.1.20:4173/",
                `http://${address}:4173/`,
                `https://${dnsName}/`,
              ],
            );
            assert.equal(statusReads, previousReads + 1);
            assert.deepEqual(yield* serverExposure.getAdvertisedEndpoints, endpoints);
            assert.equal(statusReads, previousReads + 1);
          }
        }),
        {},
        layerMockSpawner(
          () => statusJson,
          () => {
            statusReads += 1;
          },
        ),
      );
    },
  );

  // bottega: Connect-linked desktop hosts default to binding 0.0.0.0 with privateNetworkOnly and reconcile live link/revoke/unlink transitions without repeating startup.
  it.effect(
    "reconciles Connect private-network LAN exposure across link, revocation, relink, and unlink without repeating startup",
    () =>
      withHarness(
        emptyNetworkInterfaces,
        Effect.gen(function* () {
          const environment = yield* DesktopEnvironment.DesktopEnvironment;
          const fileSystem = yield* FileSystem.FileSystem;
          const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;

          // Boot once unlinked: stays strictly loopback-only.
          const initialState = yield* serverExposure.configureFromSettings({ port: 4173 });
          assert.equal(initialState.mode, "local-only");
          const initialConfig = yield* serverExposure.backendConfig;
          assert.equal(initialConfig.bindHost, "127.0.0.1");
          assert.isNotTrue(initialConfig.privateNetworkOnly);

          const restarts = yield* Queue.unbounded<{
            readonly bindHost: string;
            readonly privateNetworkOnly?: boolean;
          }>();
          const timers = yield* Queue.unbounded<void>();
          const testClock = yield* TestClock.testClockWith(Effect.succeed);
          const clock: Clock.Clock = {
            ...testClock,
            sleep: (duration) =>
              Queue.offer(timers, undefined).pipe(Effect.andThen(testClock.sleep(duration))),
          };
          const quitting = yield* Ref.make(false);
          const watcher = yield* watchConnectLanExposure({
            serverExposure,
            backend: {
              stop: () => Effect.void,
              start: Effect.gen(function* () {
                const next = yield* serverExposure.backendConfig;
                yield* Queue.offer(restarts, {
                  bindHost: next.bindHost,
                  ...(next.privateNetworkOnly ? { privateNetworkOnly: true } : {}),
                });
              }),
            },
            isQuitting: Ref.get(quitting),
          }).pipe(Effect.provideService(Clock.Clock, clock), Effect.forkChild);

          const secretsDir = environment.path.join(environment.stateDir, "secrets");
          const linkedUserPath = environment.path.join(secretsDir, "cloud-linked-user-id.bin");
          const revokedPath = environment.path.join(secretsDir, "cloud-link-revoked.bin");
          const runtimeConfigPath = environment.path.join(
            secretsDir,
            "cloud-endpoint-runtime-config.bin",
          );
          const confirmedOriginPath = environment.path.join(
            secretsDir,
            "cloud-endpoint-confirmed-origin.bin",
          );
          yield* fileSystem.makeDirectory(secretsDir, { recursive: true });

          const awaitNextRestart = Effect.gen(function* () {
            yield* TestClock.adjust("2 seconds");
            yield* Queue.take(timers);
            yield* TestClock.adjust("500 millis");
            const next = yield* Queue.take(restarts);
            yield* Queue.take(timers);
            return next;
          });

          // Wait until the watcher has armed its first poll sleep.
          yield* Queue.take(timers);

          // 1. Linking waits indefinitely while tunnel runtime config is still settling (even past 6 polls), then restarts on 0.0.0.0 + privateNetworkOnly once confirmed.
          yield* fileSystem.writeFileString(runtimeConfigPath, "{}");
          yield* fileSystem.writeFileString(linkedUserPath, "user_linked_1");
          for (let poll = 0; poll < 6; poll += 1) {
            yield* TestClock.adjust("2 seconds");
            yield* Queue.take(timers);
          }
          assert.equal(yield* Queue.size(restarts), 0);

          yield* fileSystem.writeFileString(confirmedOriginPath, "{}");
          assert.deepEqual(yield* awaitNextRestart, {
            bindHost: "0.0.0.0",
            privateNetworkOnly: true,
          });

          // 2. Revocation immediately returns the listener to loopback-only.
          yield* fileSystem.writeFileString(revokedPath, "true");
          assert.deepEqual(yield* awaitNextRestart, { bindHost: "127.0.0.1" });

          // 3. Clearing revocation re-enables private-network LAN binding.
          yield* fileSystem.remove(revokedPath);
          assert.deepEqual(yield* awaitNextRestart, {
            bindHost: "0.0.0.0",
            privateNetworkOnly: true,
          });

          // 4. Unlinking removes the user secret and returns the listener to loopback-only.
          yield* fileSystem.remove(linkedUserPath);
          assert.deepEqual(yield* awaitNextRestart, { bindHost: "127.0.0.1" });

          yield* Ref.set(quitting, true);
          yield* Fiber.interrupt(watcher);
        }),
      ),
  );

  it.effect(
    "keeps Connect-linked desktop hosts on loopback when managed policy disables Connect",
    () =>
      withHarness(
        lanNetworkInterfaces,
        Effect.gen(function* () {
          const environment = yield* DesktopEnvironment.DesktopEnvironment;
          const fileSystem = yield* FileSystem.FileSystem;
          const serverExposure = yield* DesktopServerExposure.DesktopServerExposure;

          const secretsDir = environment.path.join(environment.stateDir, "secrets");
          yield* fileSystem.makeDirectory(secretsDir, { recursive: true });
          yield* fileSystem.writeFileString(
            environment.path.join(secretsDir, "cloud-linked-user-id.bin"),
            "user_linked_1",
          );

          yield* serverExposure.configureFromSettings({ port: 4173 });
          const backendConfig = yield* serverExposure.backendConfig;
          assert.equal(backendConfig.bindHost, "127.0.0.1");
          assert.isNotTrue(backendConfig.privateNetworkOnly);
        }),
        {},
        undefined,
        undefined,
        DesktopManagedPolicy.layerTest({
          schemaVersion: 1,
          organization: "Example Corp",
          limits: { connect: false },
        }),
      ),
  );
});
