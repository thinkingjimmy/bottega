#!/usr/bin/env node
/**
 * [INPUT]: A frozen release, its local build area and verified publication receipts.
 * [OUTPUT]: A disposable workspace and the last published compiler and simulator caches.
 * [POS]: Release-only cleanup on the build Mac, separate from the worktree sweep.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Local release CLI with explicit filesystem ownership.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeUtil from "node:util";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { simulatorNamespace, verifySimulatorArtifact } from "./bottega-ios-simulator-cache.ts";
import { mobileRelease } from "./bottega-mobile-release.ts";
import { hashBundle } from "./mobile-native-client.ts";

type Release = ReturnType<typeof mobileRelease>;
const keyPattern = /^[0-9a-f]{64}$/;
const releasePattern = /^v\d+\.\d+\.\d+-[a-f0-9]{40}$/;

function area(release: Release) {
  const parent = NodePath.join(release.runs, "releases");
  const name = `v${release.version}-${release.commit}`;
  const root = NodePath.join(parent, name);
  const { simulator } = release;
  if (!releasePattern.test(name) || !NodePath.isAbsolute(simulator))
    throw new Error("Expected a release version, a full commit and an absolute simulator path.");
  if (simulator === parent || NodePath.resolve(simulator).startsWith(parent + NodePath.sep))
    throw new Error("The reusable simulator cache must be outside release workspaces.");
  return {
    parent,
    name,
    root,
    simulator,
    compiler: NodePath.join(root, "compiler"),
    scratch: NodePath.join(root, "scratch"),
  };
}

function directory(dir: string) {
  return (
    NodeFS.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
    NodeFS.realpathSync(dir) === dir
  );
}

function read(file: string) {
  if (!NodeFS.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return undefined;
  return JSON.parse(NodeFS.readFileSync(file, "utf8"));
}

function owned(root: string, marker: string) {
  return directory(root) && read(NodePath.join(root, marker))?.release === NodePath.basename(root);
}

export function prepareReleaseCache(release: Release, devices = false) {
  const { parent, root, name, compiler, scratch, simulator } = area(release);
  using _lock = lockCache(parent);
  const { completed } = cacheHistory(parent);
  if (!NodeFS.existsSync(root)) {
    NodeFS.mkdirSync(root, { mode: 0o700 });
    const previous = completed.find(
      (dir) => dir.localeCompare(root, "en", { numeric: true }) < 0 && hasCompilerOutput(dir),
    );
    NodeFS.writeFileSync(
      NodePath.join(root, "active.json"),
      JSON.stringify({ release: name, devices, previous: previous && NodePath.basename(previous) }),
      { flag: "wx" },
    );
  }
  if (!owned(root, "active.json")) throw new Error("Release area is unowned or already closed.");
  const active = read(NodePath.join(root, "active.json"));
  if (devices && !active.devices)
    throw new Error("Device delivery was not registered when the release was prepared.");
  for (const dir of [compiler, scratch]) {
    NodeFS.mkdirSync(dir, { recursive: true });
    if (!directory(dir)) throw new Error("Refusing a redirected build directory.");
  }
  const previous = completed.find((dir) => NodePath.basename(dir) === active.previous);
  return {
    compiler,
    scratch,
    simulator,
    previousCompiler: previous && NodePath.join(previous, "compiler"),
  };
}

// An empty SQLite transaction holds an OS lock that also expires on process death.
export function lockCache(dir: string) {
  NodeFS.mkdirSync(dir, { recursive: true });
  if (!directory(dir)) throw new Error("Refusing a redirected cache directory.");
  const file = NodePath.join(dir, ".release-lock.sqlite");
  const stat = NodeFS.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1))
    throw new Error("Refusing a redirected cache lock.");
  const lock = new NodeSqlite.DatabaseSync(file);
  try {
    lock.exec("BEGIN EXCLUSIVE");
    return lock;
  } catch (cause) {
    lock.close();
    throw new Error("Release cache is busy.", { cause });
  }
}

export function recordAcceptedClient(release: Release, artifact: string) {
  const { root, name, simulator } = area(release);
  const key = NodePath.basename(NodePath.dirname(artifact));
  if (
    !owned(root, "active.json") ||
    !keyPattern.test(key) ||
    artifact !== NodePath.join(simulator, simulatorNamespace, key, "BottegaDev.app")
  ) {
    throw new Error("M7 did not use this release's simulator cache.");
  }
  const digest = simulatorDigest(NodePath.dirname(artifact));
  if (!digest) throw new Error("Missing simulator build receipt.");
  const temporary = NodePath.join(root, "accepted.tmp");
  NodeFS.writeFileSync(temporary, JSON.stringify({ release: name, artifact, digest }), {
    flag: "wx",
  });
  NodeFS.renameSync(temporary, NodePath.join(root, "accepted.json"));
}

function checkPublication({ version, commit, evidence }: Release, devices: boolean) {
  const tag = "v" + version;
  const dir = NodePath.join(evidence, "public-verification");
  const assets = read(NodePath.join(dir, "asset-integrity.json"));
  const website = read(NodePath.join(dir, "website-live.json"));
  if (
    assets?.tag !== tag ||
    assets.commit !== commit ||
    assets.latest !== true ||
    !assets.verifiedAt ||
    website?.tag !== tag ||
    website.desktopCommit !== commit ||
    !website.verifiedAt
  ) {
    throw new Error("Missing verified release or live website for the frozen commit.");
  }
  if (devices) {
    const ledger = read(NodePath.join(evidence, "ledger.json"));
    if (
      ledger?.version !== version ||
      ledger.commit !== commit ||
      !ledger.allDevicesVerifiedAt ||
      !Array.isArray(ledger.deviceReceipts) ||
      !ledger.deviceReceipts.length ||
      !ledger.deviceReceipts.every((file: unknown) => {
        if (typeof file !== "string" || !/^(ios|android)\/[\w.-]+\.json$/.test(file)) return false;
        const receipt = read(NodePath.join(evidence, file));
        return file.startsWith("ios/")
          ? receipt?.sourceCommit === commit &&
              receipt.installed?.version === version &&
              receipt.launch === "verified running"
          : receipt?.commit === commit &&
              receipt.version === version &&
              receipt.running === true &&
              receipt.launch === "ok";
      })
    )
      throw new Error("Device delivery has not been verified.");
  }
}

// A desktop-only release must not replace usable device modules with an empty folder.
function hasCompilerOutput(root: string) {
  function populated(dir: string): boolean {
    return NodeFS.readdirSync(dir, { withFileTypes: true }).some((entry) => {
      const path = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) return populated(path);
      return entry.isFile() && !entry.name.startsWith(".") && NodeFS.statSync(path).size > 0;
    });
  }
  const dir = NodePath.join(root, "compiler");
  return directory(dir) && populated(dir);
}

function cacheHistory(parent: string, closing?: string) {
  const completed: string[] = [];
  const inUse = new Set<string>();
  const apps = new Set<string>();
  for (const entry of NodeFS.readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !releasePattern.test(entry.name)) continue;
    const dir = NodePath.join(parent, entry.name);
    if (dir === closing || owned(dir, "completed.json")) {
      completed.push(dir);
    } else if (owned(dir, "active.json")) {
      const active = read(NodePath.join(dir, "active.json"));
      if (active.previous) inUse.add(active.previous);
      const app = read(NodePath.join(dir, "accepted.json"))?.artifact;
      if (app) apps.add(app);
    }
  }
  completed.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  return { completed, inUse, apps };
}

function simulatorDigest(dir: string): string | undefined {
  try {
    const receipt = read(NodePath.join(dir, "build.json"));
    if (
      receipt?.key === NodePath.basename(dir) &&
      typeof receipt.digest === "string" &&
      keyPattern.test(receipt.digest) &&
      Number.isSafeInteger(receipt.buildMs) &&
      receipt.buildMs >= 0
    )
      return receipt.digest;
  } catch (error) {
    // A torn or unfamiliar receipt does not establish ownership.
    if (!(error instanceof SyntaxError)) throw error;
  }
  return undefined;
}

function staleClients(parent: string, protectedApps: Set<string>) {
  const stale: string[] = [];
  for (const entry of NodeFS.readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !keyPattern.test(entry.name)) continue;
    const dir = NodePath.join(parent, entry.name);
    const app = NodePath.join(dir, "BottegaDev.app");
    if (
      !protectedApps.has(app) &&
      directory(app) &&
      simulatorDigest(dir) &&
      NodeFS.readdirSync(dir).length === 2
    )
      stale.push(dir);
  }
  return stale;
}

// Some unpacked developer tools have read-only directories. Never chmod files
// (which can be hard-linked into the package store) or follow links.
function removeCache(target: string) {
  function makeWritable(dir: string) {
    const info = NodeFS.lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid?.()) return;
    if (!(info.mode & 0o200)) NodeFS.chmodSync(dir, (info.mode & 0o777) | 0o200);
    for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) makeWritable(NodePath.join(dir, entry.name));
    }
  }
  try {
    NodeFS.rmSync(target, { recursive: true });
  } catch (error) {
    if (
      !NodeUtil.types.isNativeError(error) ||
      !("code" in error) ||
      !["ENOTEMPTY", "EACCES", "EPERM"].includes(String(error.code))
    )
      throw error;
    makeWritable(target);
    NodeFS.rmSync(target, { recursive: true });
  }
}

async function verifyAccepted(root: string, clients: string, allowEvicted = false) {
  const accepted = read(NodePath.join(root, "accepted.json"));
  const app = accepted?.artifact;
  if (
    accepted?.release !== NodePath.basename(root) ||
    typeof app !== "string" ||
    !directory(clients)
  )
    throw new Error("Missing accepted release cache.");
  const dir = NodePath.dirname(app);
  const key = NodePath.basename(dir);
  if (!keyPattern.test(key) || app !== NodePath.join(clients, key, "BottegaDev.app"))
    throw new Error("Simulator cache does not match M7.");
  if (allowEvicted && !NodeFS.lstatSync(dir, { throwIfNoEntry: false })) return app;
  const verified = await verifySimulatorArtifact(dir, key, hashBundle).pipe(
    Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
    Effect.runPromise,
  );
  if (!verified || verified.digest !== accepted.digest)
    throw new Error("The accepted client no longer passes integrity checks.");
  return app;
}

export async function finishReleaseCache(release: Release, dryRun = false) {
  const { parent, root, name, scratch, simulator } = area(release);
  if (!directory(root)) throw new Error("Missing release cache owner.");
  using _compilerLock = lockCache(parent);
  const closed = owned(root, "completed.json");
  const marker = read(NodePath.join(root, closed ? "completed.json" : "active.json"));
  if (marker?.release !== name) throw new Error("Missing release cache owner.");
  checkPublication(release, marker.devices);
  using _simulatorLock = lockCache(simulator);
  const clients = NodePath.join(simulator, simulatorNamespace);

  // Order by release version, even when a device delivery finishes late.
  const { completed, inUse, apps } = cacheHistory(parent, root);
  const modules = completed.find(hasCompilerOutput);
  // A simulator override has its own winner even after its device modules expire.
  const latestByCache = new Map<string, string>();
  for (const dir of completed) {
    const artifact = read(NodePath.join(dir, "accepted.json"))?.artifact;
    if (typeof artifact !== "string") continue;
    const cache = NodePath.dirname(NodePath.dirname(artifact));
    if (!latestByCache.has(cache)) latestByCache.set(cache, dir);
  }
  const latest = latestByCache.get(clients);
  if (!latest) throw new Error("Missing verified simulator client.");
  const app = await verifyAccepted(root, clients, closed && latest !== root);
  const closingClient = NodePath.dirname(app);
  const client = latest === root ? app : await verifyAccepted(latest, clients);
  apps.add(client);
  const targets: string[] = [];
  if (!closed || latest !== root) {
    const receipts = new Set(latestByCache.values());
    if (!closed && NodeFS.lstatSync(scratch, { throwIfNoEntry: false })) targets.push(scratch);
    // A retry after the marker rename may finish only this release's pending removals.
    for (const dir of closed ? [root] : completed) {
      if (dir === completed[0] || dir === modules || inUse.has(NodePath.basename(dir))) continue;
      const compiler = NodePath.join(dir, "compiler");
      const exists = NodeFS.lstatSync(compiler, { throwIfNoEntry: false });
      if (exists && !directory(compiler)) continue;
      if (receipts.has(dir)) {
        if (exists) targets.push(compiler);
        continue;
      }
      const allowed =
        dir === root && !closed
          ? ["active.json", "accepted.json", "compiler", "scratch"]
          : ["completed.json", "accepted.json", "compiler"];
      if (NodeFS.readdirSync(dir).every((file) => allowed.includes(file))) targets.push(dir);
    }
    for (const dir of staleClients(clients, apps)) {
      if (!closed || dir === closingClient) targets.push(dir);
    }
  }
  if (targets.some((target) => !directory(target)))
    throw new Error("Refusing a redirected cache entry.");
  if (!dryRun) {
    if (!closed) {
      // Until completion is recorded, a retry must be able to verify this exact client.
      for (const target of targets)
        if (target !== root && target !== closingClient) removeCache(target);
      NodeFS.renameSync(NodePath.join(root, "active.json"), NodePath.join(root, "completed.json"));
    }
    if (targets.includes(closingClient)) removeCache(closingClient);
    if (targets.includes(root)) removeCache(root);
  }
  return {
    dryRun,
    keep: modules ? [NodePath.join(modules, "compiler"), client] : [client],
    targets,
  };
}

if (import.meta.main) {
  const { values, positionals } = NodeUtil.parseArgs({
    allowPositionals: true,
    options: {
      version: { type: "string" },
      commit: { type: "string" },
      devices: { type: "boolean" },
      "dry-run": { type: "boolean" },
    },
  });
  const [command] = positionals;
  if (
    positionals.length !== 1 ||
    (command === "finish" ? values.devices : command !== "prepare" || values["dry-run"])
  )
    throw new Error(
      "Use prepare [--devices] or finish [--dry-run] with --version X.Y.Z --commit <full SHA>.",
    );
  const release = mobileRelease(
    values.version,
    values.commit,
    command === "finish" ? "tag" : "main",
  );
  const result =
    command === "prepare"
      ? prepareReleaseCache(release, values.devices)
      : await finishReleaseCache(release, values["dry-run"]);
  console.log(JSON.stringify(result, null, 2));
}
