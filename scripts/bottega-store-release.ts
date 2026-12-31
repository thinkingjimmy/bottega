#!/usr/bin/env node
/**
 * [INPUT]: A published desktop tag for staging, or --build for the latest public release.
 * [OUTPUT]: A verified source directory or the matching EAS store build IDs.
 * [POS]: Shared by the mobile production scripts and the manual store workflow. Never submits to a store.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A release command.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeReadlinePromises from "node:readline/promises";
import * as NodeUtil from "node:util";
import { prepareMobileSource } from "./bottega-mobile-archive.ts";
import { mobileRelease } from "./bottega-mobile-release.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    version: { type: "string" },
    commit: { type: "string" },
    out: { type: "string" },
    build: { type: "boolean" },
    platform: { type: "string", short: "p" },
  },
});

function latestDesktopRelease() {
  const git = (...args: string[]) =>
    NodeChildProcess.execFileSync("git", args, { encoding: "utf8" }).trim();
  process.chdir(git("rev-parse", "--show-toplevel"));
  const tag = NodeChildProcess.execFileSync(
    "gh",
    ["api", "repos/thinkingjimmy/bottega/releases/latest", "--jq", ".tag_name"],
    { encoding: "utf8" },
  ).trim();
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Expected a published desktop release.");
  const ref = `refs/tags/${tag}`;
  const depth = process.env.GITHUB_ACTIONS === "true" ? ["--depth=1"] : [];
  git("fetch", "--no-tags", ...depth, "origin", `${ref}:${ref}`);
  return mobileRelease(tag.slice(1), git("rev-parse", "--verify", `${ref}^{commit}`), "tag");
}

async function build() {
  if (values.out || values.version || values.commit)
    throw new Error("--build uses the latest desktop release.");
  let platform = values.platform;
  if (!platform && process.stdin.isTTY) {
    using prompt = NodeReadlinePromises.createInterface({
      input: process.stdin,
      output: process.stderr,
    });
    platform = (await prompt.question("Platform (ios, android, all)? ")).trim();
  }
  if (!platform || !["ios", "android", "all"].includes(platform)) {
    throw new Error("Expected --platform ios, android or all.");
  }

  const release = latestDesktopRelease();
  NodeFS.mkdirSync(release.runs, { recursive: true });
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(release.runs, "mobile-store-"));
  const { mobile, source, install, easEnv } = prepareMobileSource(release, temp.path, "store");
  console.log(JSON.stringify(source, null, 2));
  install();
  const profile = platform === "ios" ? "testflight" : "production";
  const message = `Bottega ${release.version} from ${release.commit}`;
  const [cli, ...prefix] =
    process.env.GITHUB_ACTIONS === "true"
      ? (["pnpm", "dlx", "eas-cli@27.11.0"] as const)
      : (["eas"] as const);
  const result = NodeChildProcess.spawnSync(
    cli,
    [
      ...prefix,
      "build",
      "--platform",
      platform,
      "--profile",
      profile,
      "--message",
      message,
      "--non-interactive",
      "--freeze-credentials",
      "--json",
    ],
    { cwd: mobile, env: easEnv, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  if (result.status !== 0) throw new Error(`Check EAS for ${message} before retrying.`);
  const jobs = JSON.parse(result.stdout);
  const expected = new Set(platform === "all" ? ["IOS", "ANDROID"] : [platform.toUpperCase()]);
  for (const job of jobs) {
    if (
      !expected.delete(job.platform) ||
      job.status !== "FINISHED" ||
      job.appVersion !== release.version ||
      job.message !== message ||
      job.distribution !== "STORE" ||
      job.buildProfile !== profile ||
      job.appIdentifier !== "app.getbottega.mobile" ||
      !/^[1-9]\d*$/.test(String(job.appBuildVersion)) ||
      !job.id
    ) {
      throw new Error("Unexpected EAS store build. Check the platform, source and version.");
    }
    console.log(`${job.platform} ${job.appVersion} (${job.appBuildVersion}) ${job.id}`);
  }
  if (expected.size) throw new Error("Missing EAS store build.");
}

if (values.build) {
  await build();
} else {
  const release = mobileRelease(values.version, values.commit, "tag");
  if (!values.out || values.platform) throw new Error("Expected --out <new directory>.");
  NodeFS.mkdirSync(values.out);
  const { source, install } = prepareMobileSource(release, values.out, "store");
  install();
  console.log(JSON.stringify(source, null, 2));
}
