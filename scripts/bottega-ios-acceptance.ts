#!/usr/bin/env node
/**
 * [INPUT]: A frozen release commit, local Xcode and an optional iOS runtime.
 * [OUTPUT]: One native M7 report and a pin for the client that passed acceptance.
 * [POS]: Isolates pairing and test state while reusing the compiled development client.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date -- Host-side release CLI and timing log.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import { mobileRelease } from "./bottega-mobile-release.ts";
import { lockCache, prepareReleaseCache, recordAcceptedClient } from "./bottega-release-cache.ts";
import { nativeBuildMode } from "./mobile-native-client.ts";

type Simctl = (...args: string[]) => string;

export async function localReleaseEnvironment(env: NodeJS.ProcessEnv) {
  // Read the host policy before replacing HOME with the disposable test home.
  const policy = await nativeBuildMode(env.HOME ?? NodeOS.homedir()).pipe(
    Effect.provideService(HostProcess.Environment, env),
    Effect.provide(NodeServices.layer),
    Effect.runPromise,
  );
  if (policy.mode === "remote") throw new Error(`Only remote builds are allowed. ${policy.reason}`);
  const local = { ...env };
  delete local.AGENT_DEVICE_DAEMON_BASE_URL;
  delete local.AGENT_DEVICE_DAEMON_AUTH_TOKEN;
  delete local.AGENT_DEVICE_CONFIG;
  return local;
}

/** Reinstalling the app alone can leave the previous fixture's pairing in Keychain. */
export function withReleaseSimulator(
  simctl: Simctl,
  run: (id: string) => void,
  { runtime, prepare }: { runtime?: string | undefined; prepare?: () => void } = {},
) {
  // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- A process-independent name for this shell's simulator.
  const name = `Bottega M7 ${crypto.randomUUID()}`;
  const device = simctl(
    "create",
    name,
    "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
    ...(runtime ? [runtime] : []),
  ).trim();
  const assertOwnership = () => {
    const { devices } = JSON.parse(simctl("list", "devices", "--json")) as {
      devices: Record<string, { udid: string; name: string }[]>;
    };
    if (
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(device) ||
      !Object.values(devices)
        .flat()
        .some((d) => d.udid === device && d.name === name)
    )
      throw new Error("Cannot establish simulator ownership.");
  };
  assertOwnership();
  try {
    // Boot a clean Keychain in parallel with dependency setup and any native build.
    simctl("boot", device);
    prepare?.();
    simctl("bootstatus", device);
    run(device);
  } finally {
    assertOwnership();
    try {
      simctl("shutdown", device);
    } finally {
      simctl("delete", device);
    }
  }
}

async function main() {
  const { values } = NodeUtil.parseArgs({
    options: {
      version: { type: "string" },
      commit: { type: "string" },
      runtime: { type: "string" },
    },
  });
  const release = mobileRelease(values.version, values.commit);
  const { version, commit, runs, evidence } = release;
  const local = await localReleaseEnvironment(process.env);
  if (values.runtime && !/^com\.apple\.CoreSimulator\.SimRuntime\.iOS-[\w-]+$/.test(values.runtime))
    throw new Error("Use an installed iOS runtime identifier from xcrun simctl list runtimes.");
  const simctl: Simctl = (...args) =>
    NodeChildProcess.execFileSync("xcrun", ["simctl", ...args], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
  NodeChildProcess.execFileSync("xcrun", ["--find", "xcodebuild"]);
  const { simulator } = prepareReleaseCache(release);
  using _lock = lockCache(simulator);
  const reports = NodePath.join(evidence, "acceptance");
  NodeFS.mkdirSync(reports, { recursive: true });
  NodeFS.mkdirSync(runs, { recursive: true });
  const out = NodeFS.mkdtempSync(NodePath.join(reports, "ios-"));
  using scratch = NodeFS.mkdtempDisposableSync(NodePath.join(runs, "ios-m7-"));
  const root = NodeFS.realpathSync(scratch.path);
  const cwd = NodePath.join(root, "source");
  const home = NodePath.join(root, "home");
  // AgentDevice's local socket must fit the platform's path limit, even in deep worktrees.
  using session = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "m7-"));
  NodeFS.mkdirSync(home);
  const events = NodePath.join(out, "steps.jsonl");
  function record(step: string) {
    const at = new Date().toISOString();
    NodeFS.appendFileSync(events, JSON.stringify({ at, step, commit, version }) + "\n");
    console.log(at, step);
  }
  console.log("M7 evidence", out);
  record("Prepare the frozen checkout");
  // Expo prebuild --clean must never run in the developer's working copy.
  NodeChildProcess.execFileSync("git", [
    "clone",
    "--quiet",
    "--local",
    "--shared",
    "--no-checkout",
    "--no-tags",
    ".",
    cwd,
  ]);
  NodeChildProcess.execFileSync("git", ["checkout", "--quiet", "--detach", commit], { cwd });
  const env = {
    ...local,
    CI: "1",
    DO_NOT_TRACK: "1",
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
    COCOAPODS_DISABLE_STATS: "true",
    BOTTEGA_E2E_FOCUS_MODE: "background",
    T3_NATIVE_CLIENT_CACHE: "off",
    T3_NATIVE_CLIENT_BUILD: "local",
    BOTTEGA_IOS_SIMULATOR_CACHE_DIR: simulator,
    BOTTEGA_M7_REPORT_DIR: out,
    AGENT_DEVICE_STATE_DIR: NodePath.join(session.path, "device"),
    // Metro prefetches a read-only DevTools bundle. Keep it in its usual cache outside HOME.
    DOTSLASH_CACHE:
      process.env.DOTSLASH_CACHE ??
      NodePath.join(NodeOS.homedir(), "Library", "Caches", "dotslash"),
    PLAYWRIGHT_BROWSERS_PATH:
      process.env.PLAYWRIGHT_BROWSERS_PATH ??
      NodePath.join(NodeOS.homedir(), "Library", "Caches", "ms-playwright"),
    COREPACK_HOME:
      process.env.COREPACK_HOME ?? NodePath.join(NodeOS.homedir(), ".cache", "node", "corepack"),
    PATH: NodePath.join(cwd, "node_modules", ".bin") + NodePath.delimiter + process.env.PATH,
  };
  const isolated = { ...env, HOME: home };
  function prepare() {
    record("Install the frozen dependencies");
    NodeChildProcess.execFileSync("vp", ["install", "--frozen-lockfile"], {
      cwd,
      env,
      stdio: "inherit",
    });
    record("Prepare the simulator client");
    // A cold Xcode build writes many megabytes before the final JSON line.
    const log = NodeFS.openSync(NodePath.join(out, "prepare.log"), "wx+", 0o600);
    const tail = Buffer.alloc(16 * 1024);
    let size: number;
    try {
      NodeChildProcess.execFileSync(
        process.execPath,
        ["scripts/mobile-native-client.ts", "ensure", "ios", "--prepare"],
        { cwd, env: isolated, stdio: ["ignore", log, log] },
      );
      const start = Math.max(0, NodeFS.fstatSync(log).size - tail.length);
      size = NodeFS.readSync(log, tail, 0, tail.length, start);
    } finally {
      NodeFS.closeSync(log);
    }
    const receipt = JSON.parse(tail.toString("utf8", 0, size).trim().split("\n").at(-1) ?? "");
    if (receipt.status !== "ready" || !["local", "build"].includes(receipt.source))
      throw new Error("Expected a verified local simulator client.");
    NodeFS.writeFileSync(
      NodePath.join(out, "client.json"),
      JSON.stringify(receipt, null, 2) + "\n",
    );
    record(`Simulator client ready (${receipt.source})`);
  }
  record("Start a fresh simulator");
  withReleaseSimulator(
    simctl,
    (device) => {
      record("Run M7 on a fresh simulator");
      try {
        NodeChildProcess.execFileSync(
          process.execPath,
          ["scripts/mobile-e2e.ts", "--m7", "--platform", "ios", "--device", device],
          { cwd, env: isolated, stdio: "inherit" },
        );
      } finally {
        if (NodeFS.existsSync(env.AGENT_DEVICE_STATE_DIR)) {
          NodeChildProcess.execFileSync(
            process.execPath,
            [
              "scripts/node_modules/agent-device/bin/agent-device.mjs",
              "daemon",
              "stop",
              "--state-dir",
              env.AGENT_DEVICE_STATE_DIR,
            ],
            { cwd, env: isolated, stdio: "inherit" },
          );
        }
      }
    },
    { runtime: values.runtime, prepare },
  );
  const report = JSON.parse(NodeFS.readFileSync(NodePath.join(out, "report.json"), "utf8"));
  if (
    report.scenario !== "m7-mobile" ||
    report.target !== "ios" ||
    report.passed !== true ||
    !Array.isArray(report.checks) ||
    report.checks.length < 14 ||
    !Number.isFinite(report.syncDurationMs) ||
    report.syncDurationMs <= 0 ||
    report.syncDurationMs > 2000
  )
    throw new Error("Missing successful native iOS acceptance and sync measurement.");
  record("M7 passed and simulator removed");
  const client = JSON.parse(NodeFS.readFileSync(NodePath.join(out, "client.json"), "utf8"));
  recordAcceptedClient(release, client.artifact);
}

if (import.meta.main) await main();
