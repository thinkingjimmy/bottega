#!/usr/bin/env node
/**
 * [INPUT]: A local tag for staging, --build for the latest public release, or --testflight for a specific publication.
 * [OUTPUT]: A verified source directory, store build IDs or the exact EAS IPA for verification.
 * [POS]: Builds from desktop tags. Apple credentials and submission stay in a separate step.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A release command.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeReadlinePromises from "node:readline/promises";
import * as NodeUtil from "node:util";
import { buildId, prepareMobileSource } from "./bottega-mobile-archive.ts";
import { mobileRelease } from "./bottega-mobile-release.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    version: { type: "string" },
    commit: { type: "string" },
    out: { type: "string" },
    build: { type: "boolean" },
    testflight: { type: "boolean" },
    platform: { type: "string", short: "p" },
  },
});

function publishedRelease() {
  const git = (...args: string[]) =>
    NodeChildProcess.execFileSync("git", args, { encoding: "utf8" }).trim();
  process.chdir(git("rev-parse", "--show-toplevel"));
  const api = (path: string, field: string) =>
    NodeChildProcess.execFileSync(
      "gh",
      ["api", "--hostname", "github.com", `repos/thinkingjimmy/bottega/${path}`, "--jq", field],
      { encoding: "utf8" },
    ).trim();
  const requested = values.testflight ? `v${values.version}` : undefined;
  if (requested && (!/^v\d+\.\d+\.\d+$/.test(requested) || !values.commit)) {
    throw new Error("TestFlight needs the published version and commit.");
  }
  const tag = requested
    ? api(
        `releases/tags/${requested}`,
        "select(.draft == false and .prerelease == false and .published_at != null) | .tag_name",
      )
    : api("releases/latest", ".tag_name");
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Expected a published desktop release.");
  const ref = `refs/tags/${tag}`;
  const depth = process.env.GITHUB_ACTIONS === "true" ? ["--depth=1"] : [];
  const commit = api(`commits/tags/${tag}`, ".sha");
  if (requested && (tag !== requested || commit !== values.commit)) {
    throw new Error("The published desktop release does not match the requested tag and commit.");
  }
  git(
    "fetch",
    "--no-tags",
    ...depth,
    "https://github.com/thinkingjimmy/bottega.git",
    `${ref}:${ref}`,
  );
  return mobileRelease(tag.slice(1), commit, "tag");
}

async function build() {
  if (values.testflight && (values.build || !values.out || values.platform)) {
    throw new Error("Use --testflight --version X.Y.Z --commit <SHA> --out <release directory>.");
  }
  if (values.build && (values.out || values.version || values.commit))
    throw new Error("--build uses the latest desktop release.");
  let platform = values.testflight ? "ios" : values.platform;
  if (!platform && process.stdin.isTTY) {
    using prompt = NodeReadlinePromises.createInterface({
      input: process.stdin,
      output: process.stderr,
    });
    platform = (await prompt.question("Platform (ios, android, all)? ")).trim();
  }
  if (platform !== "ios" && platform !== "android" && platform !== "all") {
    throw new Error("Expected --platform ios, android or all.");
  }

  const release = publishedRelease();
  const receipt = values.out && NodePath.join(values.out, "build.json");
  const saved =
    receipt && NodeFS.existsSync(receipt)
      ? JSON.parse(NodeFS.readFileSync(receipt, "utf8"))
      : undefined;
  if (values.out && !saved) NodeFS.mkdirSync(values.out, { mode: 0o700 });
  NodeFS.mkdirSync(release.runs, { recursive: true });
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(release.runs, "mobile-store-"));
  const { mobile, source, install, easEnv } = prepareMobileSource(release, temp.path, platform);
  console.log(JSON.stringify(source, null, 2));
  install();
  const profile = platform === "ios" ? "testflight" : "production";
  const message = `Bottega ${release.version} from ${release.commit}`;
  const [cli, ...prefix] =
    process.env.GITHUB_ACTIONS === "true"
      ? (["pnpm", "dlx", "eas-cli@27.11.0"] as const)
      : (["eas"] as const);
  const eas = (...args: string[]) => {
    const result = NodeChildProcess.spawnSync(
      cli,
      [...prefix, ...args, "--non-interactive", "--json"],
      { cwd: mobile, env: easEnv, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    if (result.status !== 0) throw new Error(`Check EAS for ${message} before retrying.`);
    const jobs = JSON.parse(result.stdout);
    if (!Array.isArray(jobs)) throw new Error("Unexpected EAS response.");
    return jobs;
  };
  // A message can be copied to an unrelated build. Only this run's receipt
  // can authorize recovery of an existing EAS job.
  let jobs = values.testflight
    ? eas(
        "build:list",
        "--platform",
        "ios",
        "--distribution",
        "store",
        "--build-profile",
        profile,
        "--app-version",
        release.version,
        "--limit",
        "2",
      )
    : [];
  if (saved) {
    if (
      saved.version !== release.version ||
      saved.commit !== release.commit ||
      saved.easConfigSHA256 !== source.easConfigSHA256 ||
      jobs.length !== 1 ||
      jobs[0].id !== buildId(saved.easId) ||
      String(jobs[0].appBuildVersion) !== saved.buildNumber
    ) {
      throw new Error("The EAS job does not match the original TestFlight receipt.");
    }
  } else if (jobs.length) {
    throw new Error(
      "An EAS build already exists. Retry the original TestFlight run with its receipt.",
    );
  }
  if (!jobs.length) {
    jobs = eas(
      "build",
      "--platform",
      platform,
      "--profile",
      profile,
      "--message",
      message,
      "--freeze-credentials",
    );
  }
  if (values.testflight && jobs.length !== 1)
    throw new Error("Expected exactly one TestFlight build.");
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
      !/^[1-9]\d*$/.test(String(job.appBuildVersion))
    ) {
      throw new Error("Unexpected EAS store build. Check the platform, source and version.");
    }
    console.log(`${job.platform} ${job.appVersion} (${job.appBuildVersion}) ${buildId(job.id)}`);
    if (values.testflight && values.out && receipt) {
      if (!saved) {
        const record = {
          version: release.version,
          commit: release.commit,
          easConfigSHA256: source.easConfigSHA256,
          buildNumber: String(job.appBuildVersion),
          easId: job.id,
        };
        NodeFS.writeFileSync(receipt, JSON.stringify(record), { flag: "wx" });
      }
      const url = job.artifacts?.applicationArchiveUrl ?? job.artifacts?.buildUrl;
      if (
        job.app?.id !== "f4df513f-8b5f-4f65-a662-ccf1dc226f4f" ||
        typeof url !== "string" ||
        !/^https:\/\/expo\.dev\/artifacts\/eas\/[\w-]+\.ipa$/.test(url)
      ) {
        throw new Error("Expected a Bottega EAS application archive.");
      }
      const ipa = NodePath.join(
        values.out,
        `Bottega-${release.version}-${job.appBuildVersion}.ipa`,
      );
      const download = NodeChildProcess.spawnSync("curl", [
        "--fail",
        "--silent",
        "--location",
        "--proto",
        "=https",
        "--retry",
        "3",
        "--output",
        ipa,
        url,
      ]);
      if (download.status !== 0) throw new Error(`Could not download EAS build ${job.id}.`);
    }
  }
  if (expected.size) throw new Error("Missing EAS store build.");
}

if (values.build || values.testflight) {
  await build();
} else {
  const release = mobileRelease(values.version, values.commit, "tag");
  if (!values.out || values.platform) throw new Error("Expected --out <new directory>.");
  NodeFS.mkdirSync(values.out);
  const { source, install } = prepareMobileSource(release, values.out, "stage");
  install();
  console.log(JSON.stringify(source, null, 2));
}
