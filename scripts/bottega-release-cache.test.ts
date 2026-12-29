/**
 * [INPUT]: Isolated release areas, real simulator bundle hashes and local publication receipts.
 * [OUTPUT]: Checks that release cleanup only retires owned, superseded builds.
 * [POS]: Exercises local release completion without Xcode or a network connection.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercise real directory ownership and symlinks.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { expect, it } from "vite-plus/test";
import {
  finishReleaseCache,
  lockCache,
  prepareReleaseCache,
  recordAcceptedClient,
} from "./bottega-release-cache.ts";
import { hashBundle } from "./mobile-native-client.ts";

function write(file: string, data: unknown) {
  NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
  NodeFS.writeFileSync(file, JSON.stringify(data));
}

function release(work: string, version: string) {
  return {
    work,
    version,
    commit: "a".repeat(40),
    runs: NodePath.join(work, "runs"),
    simulator: NodePath.join(work, "ios-m7"),
    evidence: NodePath.join(work, "artifacts", "release-v" + version),
  };
}

async function client(root: string, digit: string, content = digit) {
  const key = digit.repeat(64);
  const dir = NodePath.join(root, "bottega-ios-simulator-v1", key);
  const file = NodePath.join(dir, "BottegaDev.app");
  write(NodePath.join(file, "Info.plist"), "plist");
  NodeFS.writeFileSync(NodePath.join(file, "BottegaDev"), content, { mode: 0o755 });
  const digest = await hashBundle(file).pipe(
    Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
    Effect.runPromise,
  );
  write(NodePath.join(dir, "build.json"), { key, digest, buildMs: 12 });
  return file;
}

function publish(target: ReturnType<typeof release>) {
  const { evidence, version, commit } = target;
  const tag = "v" + version;
  const verified = NodePath.join(evidence, "public-verification");
  write(NodePath.join(verified, "asset-integrity.json"), {
    tag,
    commit,
    latest: true,
    verifiedAt: "ok",
  });
  write(NodePath.join(verified, "website-live.json"), {
    tag,
    desktopCommit: commit,
    verifiedAt: "ok",
  });
}

it.each(["ordered", "delayed", "different simulator roots", "closed", "closed and evicted"])(
  "protects overlapping releases (%s)",
  async (scenario) => {
    const reverse = scenario !== "ordered";
    using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-cache-"));
    const work = NodeFS.realpathSync(temp.path);
    const before = release(work, "0.2.9");
    const current = release(work, reverse ? "0.2.11" : "0.2.10");
    const first = prepareReleaseCache(before);
    const old = await client(first.simulator, "a");
    const priorCache = NodePath.join(first.compiler, "modules");
    write(priorCache, "warm");
    publish(before);
    recordAcceptedClient(before, old);
    await finishReleaseCache(before);
    expect(NodeFS.existsSync(priorCache)).toBe(true);

    const next = prepareReleaseCache(current);
    expect(next.previousCompiler).toBe(first.compiler);
    const app = await client(next.simulator, "b");
    const extra = await client(next.simulator, "c");
    const pending = release(work, reverse ? "0.2.10" : "0.2.11");
    const inProgress = prepareReleaseCache(pending);
    const pendingCache = NodePath.join(inProgress.compiler, "modules");
    write(pendingCache, "warm");
    expect(inProgress.previousCompiler).toBe(first.compiler);
    const pendingApp = await client(inProgress.simulator, "d");
    recordAcceptedClient(pending, pendingApp);
    const archive = NodePath.join(current.evidence, "ios", "Bottega.ipa");
    const unrelated = NodePath.join(work, "runs", "release-028", "device.json");
    const cache = NodePath.join(next.compiler, "modules");
    const readOnly = NodePath.join(next.scratch, "unpacked", "DevTools.app");
    write(NodePath.join(readOnly, "manifest.json"), {});
    NodeFS.symlinkSync(first.compiler, NodePath.join(readOnly, "external"), "dir");
    NodeFS.chmodSync(readOnly, 0o555);
    for (const file of [archive, unrelated, cache, NodePath.join(next.scratch, "source")])
      write(file, "keep");
    recordAcceptedClient(current, app);
    publish(current);
    await finishReleaseCache(current, true);
    for (const file of [priorCache, old, extra, next.scratch])
      expect(NodeFS.existsSync(file)).toBe(true);
    try {
      await finishReleaseCache(current);
    } finally {
      if (NodeFS.existsSync(readOnly)) NodeFS.chmodSync(readOnly, 0o755);
    }
    await finishReleaseCache(current);
    for (const file of [old, extra, next.scratch]) expect(NodeFS.existsSync(file)).toBe(false);
    for (const file of [priorCache, archive, unrelated, cache, app, inProgress.scratch, pendingApp])
      expect(NodeFS.existsSync(file)).toBe(true);
    let newer = reverse ? [cache, app] : [pendingCache, pendingApp];
    const older = reverse ? [pendingCache, pendingApp] : [cache, app];
    if (scenario === "different simulator roots") {
      const other = { ...release(work, "0.2.12"), simulator: NodePath.join(work, "custom") };
      const otherCache = NodePath.join(prepareReleaseCache(other).compiler, "modules");
      const otherApp = await client(other.simulator, "e");
      write(otherCache, "warm");
      recordAcceptedClient(other, otherApp);
      publish(other);
      await finishReleaseCache(other);
      newer = [app, otherCache, otherApp];
      older.push(cache);
    }
    expect(prepareReleaseCache(pending).previousCompiler).toBe(first.compiler);
    publish(pending);
    if (scenario === "delayed" || scenario.startsWith("closed")) {
      // Force the final marker rename to fail after ordinary cleanup has run.
      const root = NodePath.dirname(inProgress.scratch);
      const blocked = NodePath.join(root, "completed.json");
      NodeFS.mkdirSync(blocked);
      await expect(finishReleaseCache(pending)).rejects.toThrow();
      expect(NodeFS.existsSync(inProgress.scratch)).toBe(false);
      expect(NodeFS.existsSync(pendingApp)).toBe(true);
      NodeFS.rmdirSync(blocked);
      if (scenario.startsWith("closed")) {
        // Resume on either side of evicting the superseded simulator client.
        NodeFS.renameSync(NodePath.join(root, "active.json"), blocked);
        newer.push(await client(inProgress.simulator, "f"));
        if (scenario === "closed and evicted")
          NodeFS.renameSync(NodePath.dirname(pendingApp), NodePath.join(work, "evicted"));
      }
    }
    await finishReleaseCache(pending);
    for (const file of [priorCache, ...older, inProgress.scratch])
      expect(NodeFS.existsSync(file), file).toBe(false);
    for (const file of [archive, unrelated, ...newer])
      expect(NodeFS.existsSync(file), file).toBe(true);
  },
);

it("keeps a verified cache hit even when an unused build is newer", async () => {
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-hit-"));
  const work = NodeFS.realpathSync(temp.path);
  const previous = release(work, "0.2.9");
  const first = prepareReleaseCache(previous);
  const modules = NodePath.join(first.compiler, "ModuleCache.noindex", "module.pcm");
  write(modules, "warm");
  const hit = await client(first.simulator, "a");
  recordAcceptedClient(previous, hit);
  publish(previous);
  await finishReleaseCache(previous);
  const current = release(work, "0.2.10");
  const next = prepareReleaseCache(current);
  NodeFS.mkdirSync(NodePath.join(next.compiler, "ModuleCache.noindex"));
  const unused = await client(next.simulator, "b");
  recordAcceptedClient(current, hit);
  publish(current);
  await finishReleaseCache(current);
  expect(NodeFS.existsSync(hit)).toBe(true);
  expect(NodeFS.existsSync(unused)).toBe(false);
  expect(NodeFS.existsSync(modules)).toBe(true);
  expect(prepareReleaseCache(release(work, "0.2.11")).previousCompiler).toBe(first.compiler);
});

it("does not evict a good build on incomplete publication, active acceptance or corrupt input", async () => {
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-guard-"));
  const target = release(NodeFS.realpathSync(temp.path), "0.3.0");
  const area = prepareReleaseCache(target);
  const good = await client(area.simulator, "a");
  const next = await client(area.simulator, "b");
  recordAcceptedClient(target, next);
  await expect(finishReleaseCache(target)).rejects.toThrow("Missing verified release");
  publish(target);
  {
    using _lock = lockCache(area.simulator);
    await expect(finishReleaseCache(target)).rejects.toThrow();
  }
  NodeFS.writeFileSync(NodePath.join(next, "Info.plist"), "corrupt");
  await expect(finishReleaseCache(target)).rejects.toThrow();
  await client(area.simulator, "b", "replacement");
  await expect(finishReleaseCache(target)).rejects.toThrow("integrity");
  expect(NodeFS.existsSync(good)).toBe(true);
  expect(NodeFS.existsSync(area.scratch)).toBe(true);
});

it("serializes compiler selection across simulator overrides", () => {
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-shared-"));
  const work = NodeFS.realpathSync(temp.path);
  const target = release(work, "0.3.0");
  prepareReleaseCache(target);
  using _lock = lockCache(NodePath.join(target.runs, "releases"));
  expect(() =>
    prepareReleaseCache({ ...release(work, "0.3.1"), simulator: NodePath.join(work, "custom") }),
  ).toThrow();
});

it("releases the cache lock even when the owner exits without disposing it", () => {
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-lock-"));
  const root = NodeFS.realpathSync(temp.path);
  const source = new URL("./bottega-release-cache.ts", import.meta.url).href;
  NodeChildProcess.execFileSync(process.execPath, [
    "--input-type=module",
    "-e",
    `import { lockCache } from ${JSON.stringify(source)}; lockCache(process.argv[1]); process.exit(0);`,
    root,
  ]);
  using _lock = lockCache(root);
});

it("never follows redirected entries or erases unknown files in a shared cache", async () => {
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-links-"));
  const work = NodeFS.realpathSync(temp.path);
  const target = release(work, "1.0.0");
  const area = prepareReleaseCache(target);
  const app = await client(area.simulator, "b");
  const parent = NodePath.dirname(NodePath.dirname(app));
  const outside = NodePath.join(work, "personal");
  const note = NodePath.join(outside, "note");
  write(note, "personal");
  NodeFS.symlinkSync(outside, NodePath.join(parent, "c".repeat(64)), "dir");
  const unknown = NodePath.join(parent, "d".repeat(64), "note");
  write(unknown, "unknown");
  const invalid = NodePath.join(parent, "e".repeat(64));
  NodeFS.mkdirSync(NodePath.join(invalid, "BottegaDev.app"), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(invalid, "build.json"), "{");
  recordAcceptedClient(target, app);
  publish(target);
  await finishReleaseCache(target);
  expect(NodeFS.existsSync(note)).toBe(true);
  expect(NodeFS.existsSync(unknown)).toBe(true);
  expect(NodeFS.existsSync(invalid)).toBe(true);
  expect(NodeFS.lstatSync(NodePath.join(parent, "c".repeat(64))).isSymbolicLink()).toBe(true);
});

it("finishes against the tag after main advances and waits for requested devices", async () => {
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "release-tag-"));
  const base = NodeFS.realpathSync(temp.path);
  const cwd = NodePath.join(base, "repo");
  NodeFS.mkdirSync(cwd);
  const git = (...args: string[]) =>
    NodeChildProcess.execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.org",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "tag.gpgsign=false",
        ...args,
      ],
      { cwd, encoding: "utf8" },
    ).trim();
  git("init", "-qb", "main");
  const advance = (message: string) => {
    git("commit", "--allow-empty", "-qm", message);
    git("update-ref", "refs/remotes/origin/main", "HEAD");
  };
  advance("Release");
  const work = NodePath.join(base, "bottega-work");
  const target = { ...release(work, "2.0.0"), commit: git("rev-parse", "HEAD") };
  const { version, commit, simulator, evidence } = target;
  const run = (command: string, ...flags: string[]) =>
    NodeChildProcess.spawnSync(
      process.execPath,
      [
        NodePath.join(import.meta.dirname, "bottega-release-cache.ts"),
        command,
        "--version",
        version,
        "--commit",
        commit,
        ...flags,
      ],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, BOTTEGA_IOS_SIMULATOR_CACHE_DIR: simulator },
      },
    );
  const prepared = run("prepare", "--devices");
  expect(prepared.status, prepared.stderr).toBe(0);
  const { scratch } = JSON.parse(prepared.stdout);
  recordAcceptedClient(target, await client(simulator, "b"));
  publish(target);
  advance("Website");
  const android = NodePath.join(evidence, "android", "installed-xiaomi.json");
  write(android, { commit, version, running: true, launch: "ok" });
  const ledger = NodePath.join(evidence, "ledger.json");
  write(ledger, {
    version,
    commit,
    allDevicesVerifiedAt: "ok",
    deviceReceipts: ["android/installed-xiaomi.json"],
  });
  expect(run("finish").stderr).toContain("refs/tags/v" + version);
  git("tag", "v" + version, commit);
  write(ledger, {
    version,
    commit,
    allDevicesVerifiedAt: "ok",
    deviceReceipts: ["ios/phone.json", "android/installed-xiaomi.json"],
  });
  expect(run("finish").status).not.toBe(0);
  expect(NodeFS.existsSync(scratch)).toBe(true);
  write(NodePath.join(evidence, "ios", "phone.json"), {
    sourceCommit: commit,
    installed: { version },
    launch: "verified running",
  });
  write(android, { commit, version, running: false, launch: "ok" });
  expect(run("finish").stderr).toContain("Device delivery");
  expect(NodeFS.existsSync(scratch)).toBe(true);
  write(android, { commit, version, running: true, launch: "ok" });
  const finished = run("finish");
  expect(finished.status, finished.stderr).toBe(0);
  expect(NodeFS.existsSync(scratch)).toBe(false);
});
