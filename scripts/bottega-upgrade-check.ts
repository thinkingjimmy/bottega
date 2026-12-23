#!/usr/bin/env node
/**
 * [INPUT]: The built installers in the release directory, the published GitHub releases of the repository (through `gh`).
 * [OUTPUT]: Runs the desktop launch check as an upgrade: the newest published release first, the candidate on the home it leaves. Exits nonzero when either app fails.
 * [POS]: The release-candidate gate that proves a build starts on the database the last release leaves behind, on Linux and on macOS.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date -- A CI one-shot; synchronous Node APIs keep it small.
//
//   node scripts/bottega-upgrade-check.ts --platform linux|mac --version <X.Y.Z> --release-dir release
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import * as Effect from "effect/Effect";

import { resolvePreviousReleaseTag } from "./resolve-previous-release-tag.ts";

function run(command: string, args: ReadonlyArray<string>, options?: { cwd?: string }): void {
  const result = NodeChildProcess.spawnSync(command, args, {
    cwd: options?.cwd,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with code ${result.status ?? "?"}`);
  }
}

function capture(command: string, args: ReadonlyArray<string>): string {
  const result = NodeChildProcess.spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr ?? ""}`);
  }
  return result.stdout;
}

function unpackInstaller(
  installerPath: string,
  platform: "linux" | "mac",
  destinationDir: string,
): string {
  NodeFS.mkdirSync(destinationDir, { recursive: true });
  if (platform === "linux") {
    // The AppImage runtime itself extracts into squashfs-root; the extracted tree runs
    // without the FUSE the runner does not have.
    NodeFS.chmodSync(installerPath, 0o755);
    run(installerPath, ["--appimage-extract"], { cwd: destinationDir });
    return NodePath.join(destinationDir, "squashfs-root", "AppRun");
  }
  run("ditto", ["-x", "-k", installerPath, destinationDir]);
  const app = NodeFS.readdirSync(destinationDir).find((entry) => entry.endsWith(".app"));
  if (!app) throw new Error(`No .app in ${destinationDir} after unpacking ${installerPath}`);
  const macosDir = NodePath.join(destinationDir, app, "Contents", "MacOS");
  const executables = NodeFS.readdirSync(macosDir);
  if (executables.length !== 1) throw new Error(`Expected one executable in ${macosDir}`);
  return NodePath.join(macosDir, executables[0]!);
}

// A process of the previous app that outlives its window would hold the database lock of the
// home the candidate opens next. Only look, never kill: the path is our own temporary one.
function waitUntilGone(directory: string): void {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const found = NodeChildProcess.spawnSync("pgrep", ["-f", directory], { encoding: "utf8" });
    // Exit code 1 is "no process matched"; anything else that went wrong is the check's to say.
    if (found.status === 1) return;
    if (found.status !== 0) {
      throw new Error(`pgrep -f ${directory} failed with code ${found.status}: ${found.stderr}`);
    }
    if (Date.now() > deadline) {
      throw new Error(
        `The previous app did not end: a process still runs from ${directory} after 30 seconds.`,
      );
    }
    NodeChildProcess.spawnSync("sleep", ["0.5"]);
  }
}

const { values } = NodeUtil.parseArgs({
  options: {
    platform: { type: "string" },
    version: { type: "string" },
    "release-dir": { type: "string" },
  },
});
const platform = values.platform;
const version = values.version;
const releaseDirInput = values["release-dir"];
if ((platform !== "linux" && platform !== "mac") || !version || !releaseDirInput) {
  throw new Error(
    "Usage: bottega-upgrade-check.ts --platform linux|mac --version <X.Y.Z> --release-dir <dir>",
  );
}
// Absolute: the AppImage extracts itself from another working directory.
const releaseDir = NodePath.resolve(releaseDirInput);
const repository = process.env.GITHUB_REPOSITORY;
if (!repository) throw new Error("GITHUB_REPOSITORY is not set");

const releasesJson = capture("gh", [
  "release",
  "list",
  "--repo",
  repository,
  "--json",
  "tagName,isPrerelease,isDraft",
  "--limit",
  "100",
]);
const tags = (
  JSON.parse(releasesJson) as ReadonlyArray<{
    tagName: string;
    isPrerelease: boolean;
    isDraft: boolean;
  }>
)
  .filter((release) => !release.isPrerelease && !release.isDraft)
  .map((release) => release.tagName);
// A candidate version can carry a suffix ("0.2.8-rc.1"); the release it upgrades from is
// chosen by its X.Y.Z part.
const xyz = /^\d+\.\d+\.\d+/.exec(version)?.[0];
if (xyz === undefined) throw new Error(`The version ${version} has no X.Y.Z part.`);
const previous = await Effect.runPromise(
  resolvePreviousReleaseTag("stable", `v${xyz}`, tags).pipe(Effect.orDie),
);
if (previous === undefined) {
  // Never pass without upgrading: the gate would say nothing about the candidate.
  throw new Error(`No published release before ${version}: there is nothing to upgrade from.`);
}

const workDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "bottega-upgrade-check-"));
// A stable path the workflow uploads when the check fails; the temporary tree is cleaned up.
const artifactsDir = NodePath.resolve("upgrade-check-artifacts");
const home = NodePath.join(workDir, "home");
try {
  console.log(`Checking the upgrade from ${previous} to ${version}.`);
  const pattern = platform === "linux" ? "*.AppImage" : "*-arm64.zip";
  const downloadDir = NodePath.join(workDir, "previous-download");
  NodeFS.mkdirSync(downloadDir, { recursive: true });
  run("gh", [
    "release",
    "download",
    previous,
    "--repo",
    repository,
    "--pattern",
    pattern,
    "--dir",
    downloadDir,
    "--clobber",
  ]);
  const downloaded = NodeFS.readdirSync(downloadDir);
  if (downloaded.length !== 1)
    throw new Error(`Expected one ${pattern} asset of ${previous}, found ${downloaded.length}`);
  const previousApp = unpackInstaller(
    NodePath.join(downloadDir, downloaded[0]!),
    platform,
    NodePath.join(workDir, "previous-app"),
  );
  const candidateInstaller = NodeFS.readdirSync(releaseDir).find((entry) =>
    platform === "linux" ? entry.endsWith(".AppImage") : entry.endsWith(".zip"),
  );
  if (!candidateInstaller) throw new Error(`No ${platform} installer in ${releaseDir}`);
  const candidateApp = unpackInstaller(
    NodePath.join(releaseDir, candidateInstaller),
    platform,
    NodePath.join(workDir, "candidate-app"),
  );

  // The home is seeded once: the previous release migrates it forward, and the candidate
  // then starts on what the previous release leaves — the upgrade this check proves.
  NodeFS.mkdirSync(NodePath.join(home, "t3", "userdata"), { recursive: true });
  NodeFS.copyFileSync(
    NodePath.join(import.meta.dirname, "fixtures/desktop-launch/statev2.sqlite"),
    NodePath.join(home, "t3", "userdata", "statev2.sqlite"),
  );

  const smoke = ["scripts/smoke-desktop-app.ts", "--home", home] as Array<string>;
  const launch = (executable: string, artifacts: string) => {
    const args = [...smoke, "--executable", executable, "--artifacts-dir", artifacts];
    // Linux runners have no display; xvfb gives Electron one.
    const command = platform === "linux" ? ["xvfb-run", "-a", "node", ...args] : ["node", ...args];
    run(command[0]!, command.slice(1));
  };
  const label = { previous: "previous release", candidate: "the candidate" };
  for (const [name, executable] of [
    ["previous", previousApp],
    ["candidate", candidateApp],
  ] as const) {
    if (name === "candidate") waitUntilGone(NodePath.join(workDir, "previous-app"));
    try {
      launch(executable, NodePath.join(artifactsDir, name));
    } catch (error) {
      console.error(`The upgrade check failed for ${label[name]}.`);
      throw error;
    }
  }
  console.log(`Upgrade check passed: ${version} starts on the home ${previous} leaves.`);
} finally {
  NodeFS.rmSync(workDir, { recursive: true, force: true, maxRetries: 5 });
}
