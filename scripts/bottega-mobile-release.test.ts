/**
 * [INPUT]: A temporary main branch, desktop tag and local stand-ins for the installer and EAS.
 * [OUTPUT]: Checks isolated store staging, pinned TestFlight delivery and opt-in APK submission.
 * [POS]: Exercises the mobile release commands without uploading or building an app.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The CLI runs in an isolated Git fixture.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

const command = NodePath.join(import.meta.dirname, "bottega-android-release.ts");
const store = NodePath.join(import.meta.dirname, "bottega-store-release.ts");
const version = "1.2.3";

function setup(root: string, overrides: Record<string, unknown> = {}) {
  const cwd = NodePath.join(root, "repo");
  const bin = NodePath.join(root, "bin");
  const work = NodePath.join(root, "bottega-work");
  const evidence = NodePath.join(work, "artifacts", `release-v${version}`, "android");
  const mobile = NodePath.join(cwd, "apps/mobile");
  NodeFS.mkdirSync(mobile, { recursive: true });
  NodeFS.mkdirSync(bin);
  const git = (...args: string[]) =>
    NodeChildProcess.execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  const production = {
    env: { APP_VARIANT: "production" },
    autoIncrement: true,
    android: { gradleCommand: ":app:bundleRelease" },
  };
  const config = JSON.stringify({
    cli: { appVersionSource: "remote" },
    build: { production, testflight: { extends: "production", ...overrides } },
  });
  NodeFS.writeFileSync(NodePath.join(mobile, "eas.json"), config);
  NodeFS.writeFileSync(NodePath.join(mobile, "app.ts"), "frozen");
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "fixture",
  );
  const commit = git("rev-parse", "HEAD");
  git("config", `url.${cwd}.insteadOf`, "https://github.com/thinkingjimmy/bottega.git");
  git("update-ref", "refs/remotes/origin/main", commit);
  NodeFS.writeFileSync(NodePath.join(mobile, "app.ts"), "dirty");
  NodeFS.writeFileSync(NodePath.join(cwd, ".env.local"), "private");
  NodeFS.writeFileSync(NodePath.join(mobile, "scratch"), "private");
  const job = {
    id: "8abc0c72-7088-45ab-b68b-b8686d223c09",
    platform: "ANDROID",
    distribution: "INTERNAL",
    buildProfile: "device-apk",
    appIdentifier: "app.getbottega.mobile",
    appVersion: version,
    appBuildVersion: "9",
    message: `Bottega ${version} from ${commit}`,
    status: "IN_QUEUE",
  };
  const log = NodePath.join(root, "calls");
  const fake = (name: string, code: string) =>
    NodeFS.writeFileSync(NodePath.join(bin, name), `#!${process.execPath}\n${code}`, {
      mode: 0o755,
    });
  fake(
    "gh",
    `
    const pinned = process.argv.includes("repos/thinkingjimmy/bottega/releases/tags/v${version}");
    const newer = require("node:fs").existsSync(${JSON.stringify(root)} + "/newer");
    console.log(process.argv.includes(".sha") ? "${commit}" : (newer && !pinned ? "v1.2.4" : "v${version}"));
  `,
  );
  fake(
    "curl",
    `
    const path = process.argv[process.argv.indexOf("--output") + 1];
    require("node:fs").writeFileSync(path, "test ipa");
  `,
  );
  fake(
    "pnpm",
    `
    const [command, pkg, ...args] = process.argv.slice(2);
    if (command !== "dlx" || !pkg.startsWith("eas-cli@")) process.exit(1);
    require("node:child_process").execFileSync("eas", args, { stdio: "inherit" });
  `,
  );
  fake(
    "vp",
    `
    const fs = require("node:fs");
    if (fs.existsSync(${JSON.stringify(NodePath.join(root, "extra"))})) fs.writeFileSync("private-file", "local");
  `,
  );
  fake(
    "eas",
    `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    const config = JSON.parse(fs.readFileSync("eas.json", "utf8"));
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({
      args, config, source: fs.readFileSync("app.ts", "utf8"),
      leaked: ["../../.env.local", "scratch", "../../.git"].some(p => fs.existsSync(p)),
      isolated: process.env.EAS_NO_VCS === "1" && process.env.EAS_PROJECT_ROOT === require("node:path").resolve("../..")
    }) + "\\n");
    const fixture = ${JSON.stringify(root)};
    const job = ${JSON.stringify(job)};
    if (args.includes("production")) {
      job.distribution = "STORE";
      job.buildProfile = "production";
      job.status = "FINISHED";
      const jobs = [job];
      if (args.includes("all") && !fs.existsSync(fixture + "/partial")) {
        jobs.push({ ...job, platform: "IOS", appBuildVersion: "19", id: "79d5714c-59f5-4bca-8c7e-466a3fa9e331" });
      }
      console.log(JSON.stringify(jobs));
      return;
    }
    if (args.includes("testflight") || (args.includes("ios") && args.includes("store"))) {
      job.platform = "IOS";
      job.buildProfile = "testflight";
      job.distribution = "STORE";
      job.status = "FINISHED";
      job.app = {id:"f4df513f-8b5f-4f65-a662-ccf1dc226f4f"};
      job.artifacts = {applicationArchiveUrl: "https://expo.dev/artifacts/eas/fixture.ipa"};
      if (fs.existsSync(fixture + "/bad-id")) job.id = "invalid";
      if (fs.existsSync(fixture + "/stale")) job.appVersion = "0.1.1";
      if (args.includes("build") && fs.existsSync(fixture + "/newer")) {
        fs.writeFileSync(fixture + "/list", JSON.stringify([job]));
      }
    }
    if (args[0] === "build:list") {
      const data = fs.existsSync(fixture + "/list") ? JSON.parse(fs.readFileSync(fixture + "/list", "utf8")) : [];
      const profile = args.indexOf("--build-profile");
      console.log(JSON.stringify(profile < 0 ? data : data.filter(item => !item.buildProfile || item.buildProfile === args[profile + 1])));
    }
    else if (args[0] === "build:view" && args[1] === job.id) {
      if (fs.existsSync(fixture + "/canceled")) job.status = "CANCELED";
      console.log(JSON.stringify(!fs.existsSync(fixture + "/interrupt") || fs.existsSync(fixture + "/ready") ? job : { id: job.id }));
    }
    else if (fs.existsSync(fixture + "/interrupt")) process.exit(1);
    else console.log(JSON.stringify([job]));
  `,
  );
  const invoke = (script: string, ...args: string[]) =>
    NodeChildProcess.spawnSync(process.execPath, [script, ...args], {
      cwd: args.includes("--build") ? mobile : cwd,
      encoding: "utf8",
      env: {
        TMPDIR: NodeOS.tmpdir(),
        GIT_ALLOW_PROTOCOL: "file",
        HOME: root,
        GITHUB_ACTIONS: args.includes("all") ? "true" : "false",
        PATH: [bin, "/usr/bin", "/bin"].join(NodePath.delimiter),
      },
    });
  const frozen = ["--version", version, "--commit", commit];
  const run = (...extra: string[]) => invoke(command, ...frozen, ...extra);
  const stage = (out: string) => invoke(store, ...frozen, "--out", out);
  const build = (platform = "ios") => invoke(store, "--build", "--platform", platform);
  const testflight = (out: string, sha = commit) =>
    invoke(
      store,
      "--testflight",
      "--version",
      version,
      "--commit",
      sha,
      "--out",
      NodePath.join(root, out),
    );
  const builds = () =>
    NodeFS.readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((call) => call.args[0] === "build");
  return { run, stage, build, testflight, log, job, builds, evidence, git, config, mobile, commit };
}

it("pins TestFlight to the published commit and reuses only its matching finished iOS build", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "testflight-tag-"));
  const { git, builds, testflight, log, job, commit } = setup(root.path);
  git("tag", `v${version}`);
  NodeFS.writeFileSync(NodePath.join(root.path, "newer"), "");
  expect(testflight("wrong", "a".repeat(40)).status).not.toBe(0);
  expect(NodeFS.existsSync(log)).toBe(false);
  const list = NodePath.join(root.path, "list");
  const first = NodePath.join(root.path, "first", "build.json");
  const restore = (out: string) => {
    NodeFS.mkdirSync(NodePath.join(root.path, out));
    NodeFS.copyFileSync(first, NodePath.join(root.path, out, "build.json"));
  };
  for (const out of ["first", "resume"]) {
    if (out === "resume") {
      expect(testflight("untrusted").status).not.toBe(0);
      restore(out);
      const [saved] = JSON.parse(NodeFS.readFileSync(list, "utf8"));
      NodeFS.writeFileSync(list, JSON.stringify([{ ...saved, buildProfile: "production" }, saved]));
    }
    const run = testflight(out);
    expect(run.status, run.stderr).toBe(0);
    expect(
      JSON.parse(NodeFS.readFileSync(NodePath.join(root.path, out, "build.json"), "utf8")),
    ).toMatchObject({ version, commit, buildNumber: "9", easId: job.id });
    expect(NodeFS.existsSync(NodePath.join(root.path, out, `Bottega-${version}-9.ipa`))).toBe(true);
  }
  const [, saved] = JSON.parse(NodeFS.readFileSync(list, "utf8"));
  for (const [index, jobs] of [
    [],
    [{ ...saved, id: "a9d5714c-59f5-4bca-8c7e-466a3fa9e330" }],
    [{ ...saved, message: "Wrong source" }],
    [{ ...saved, status: "IN_PROGRESS" }],
    [saved, saved],
  ].entries()) {
    NodeFS.writeFileSync(list, JSON.stringify(jobs));
    restore(`rejected-${index}`);
    expect(testflight(`rejected-${index}`).status).not.toBe(0);
  }
  expect(builds()).toHaveLength(1);
});

it("uses the published tag from the mobile package and rejects stale EAS output", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "mobile-tag-"));
  const { build, git, builds, job } = setup(root.path);
  git("tag", `v${version}`);
  git("remote", "add", "origin", ".");
  const result = build();
  expect(result.status, result.stderr).toBe(0);
  expect(builds()).toMatchObject([
    {
      args: expect.arrayContaining(["--freeze-credentials", "testflight", "ios", job.message]),
      config: { build: { production: { env: { T3CODE_MOBILE_VERSION: version } } } },
      isolated: true,
      leaked: false,
      source: "frozen",
    },
  ]);
  NodeFS.writeFileSync(NodePath.join(root.path, "stale"), "");
  expect(build().stderr).toContain("Unexpected EAS store build");
  NodeFS.unlinkSync(NodePath.join(root.path, "stale"));
  NodeFS.writeFileSync(NodePath.join(root.path, "bad-id"), "");
  expect(build().stderr).toContain("invalid EAS build ID");
});

it("accepts distinct store build numbers in CI and requires every requested platform", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "mobile-ci-"));
  const { build, git } = setup(root.path);
  git("tag", `v${version}`);
  git("remote", "add", "origin", ".");
  const result = build("all");
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain(`ANDROID ${version} (9)`);
  expect(result.stdout).toContain(`IOS ${version} (19)`);
  NodeFS.writeFileSync(NodePath.join(root.path, "partial"), "");
  expect(build("all").stderr).toContain("Missing EAS store build");
});

it("stages the desktop tag for both stores and TestFlight with independent build counters", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "mobile-store-"));
  const { stage, build, git, config, mobile, commit, log } = setup(root.path);
  const out = NodePath.join(root.path, "store");
  expect(stage(out).status).not.toBe(0);
  git("tag", `v${version}`, commit);
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qam",
    "newer main",
  );
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const result = stage(out);
  expect(result.status, result.stderr).toBe(0);
  const staged = NodePath.join(out, "source/apps/mobile");
  expect(NodeFS.readFileSync(NodePath.join(staged, "app.ts"), "utf8")).toBe("frozen");
  const expected = JSON.parse(config);
  expected.build.production.env.T3CODE_MOBILE_VERSION = version;
  expected.build.production.env.T3CODE_CLERK_JWT_TEMPLATE = "@session";
  expect(JSON.parse(NodeFS.readFileSync(NodePath.join(staged, "eas.json"), "utf8"))).toEqual(
    expected,
  );
  expect(NodeFS.readFileSync(NodePath.join(mobile, "eas.json"), "utf8")).toBe(config);
  expect(NodeFS.existsSync(log)).toBe(false);
  expect(stage(out).status).not.toBe(0);
  git("tag", "-f", `v${version}`, "HEAD");
  expect(stage(out + "-mismatch").stderr).toContain("does not match the frozen commit");
  git("remote", "add", "origin", ".");
  expect(build().status).not.toBe(0);
  expect(NodeFS.existsSync(log)).toBe(false);
});

it.each([
  { env: { T3CODE_CLERK_JWT_TEMPLATE: "bottega-relay" } },
  { ios: { env: { T3CODE_MOBILE_VERSION: "0.1.1" } } },
  { ios: { autoIncrement: "version" } },
])("checks TestFlight overrides only when building that profile %j", (override) => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "mobile-conflict-"));
  const { build, git, log } = setup(root.path, override);
  git("tag", `v${version}`);
  const result = build("ios");
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("selected profiles must inherit");
  expect(NodeFS.existsSync(log)).toBe(false);
  const android = build("android");
  expect(android.status, android.stderr).toBe(0);
});

it("previews offline without reserving a version and rejects a stale freeze before submission", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "android-preview-"));
  const { run, log, evidence, git } = setup(root.path);
  const preview = run();
  expect(preview.status, preview.stderr).toBe(0);
  expect(JSON.parse(preview.stdout)).toMatchObject({
    status: "preview",
    verifiedTrackedBlobsBeforePackaging: 2,
  });
  git("update-ref", "-d", "refs/remotes/origin/main");
  expect(run("--submit").status).not.toBe(0);
  expect(NodeFS.existsSync(log)).toBe(false);
  expect(NodeFS.existsSync(evidence)).toBe(false);
});

it("submits the frozen APK once and keeps the store build and local files untouched", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "android-submit-"));
  const { run, builds, job, evidence, mobile, config } = setup(root.path);
  const first = run("--submit");
  expect(first.status, first.stderr).toBe(0);
  expect(run("--submit").stdout).toContain(job.id);
  NodeFS.writeFileSync(NodePath.join(root.path, "canceled"), "");
  const canceled = run("--submit");
  expect(canceled.status).not.toBe(0);
  expect(canceled.stderr).toContain("CANCELED");
  const file = NodePath.join(evidence, "source.json");
  const previous = JSON.parse(NodeFS.readFileSync(file, "utf8"));
  NodeFS.writeFileSync(file, JSON.stringify({ ...previous, easConfigSHA256: "old-profile" }));
  expect(run("--submit").stderr).toContain("different EAS configuration");
  const calls = builds();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    source: "frozen",
    leaked: false,
    isolated: true,
    args: expect.arrayContaining([
      "--no-wait",
      "--freeze-credentials",
      "--non-interactive",
      "--json",
      "device-apk",
      job.message,
    ]),
    config: {
      build: {
        "device-apk": {
          extends: "production",
          distribution: "internal",
          env: { T3CODE_MOBILE_VERSION: version, T3CODE_CLERK_JWT_TEMPLATE: "@session" },
          android: {
            buildType: "apk",
            gradleCommand: expect.stringContaining(":app:assembleRelease"),
          },
        },
      },
    },
  });
  expect(NodeFS.readFileSync(NodePath.join(mobile, "eas.json"), "utf8")).toBe(config);
  expect(
    JSON.parse(NodeFS.readFileSync(NodePath.join(evidence, "eas-submission.json"), "utf8")),
  ).toMatchObject({ id: job.id, message: job.message });
});

it("recovers an interrupted upload by ID without submitting another build", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "android-interrupt-"));
  const { run, builds, job } = setup(root.path);
  NodeFS.writeFileSync(NodePath.join(root.path, "interrupt"), "");
  expect(run("--submit").status).not.toBe(0);
  expect(run("--submit").status).not.toBe(0);
  NodeFS.writeFileSync(NodePath.join(root.path, "list"), JSON.stringify([{ id: job.id }]));
  expect(run("--submit").stderr).toContain(job.id);
  NodeFS.writeFileSync(NodePath.join(root.path, "ready"), "");
  expect(run("--submit").stdout).toContain(job.id);
  expect(builds()).toHaveLength(1);
});

it("stops before upload if dependency setup added a file outside node_modules", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "android-files-"));
  const { run, log } = setup(root.path);
  NodeFS.writeFileSync(NodePath.join(root.path, "extra"), "");
  expect(run("--submit").status).not.toBe(0);
  expect(NodeFS.existsSync(log)).toBe(false);
});

it("refuses to claim or replace an existing job from another commit", () => {
  using root = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "android-mismatch-"));
  const { run, job, builds, evidence } = setup(root.path);
  NodeFS.writeFileSync(
    NodePath.join(root.path, "list"),
    JSON.stringify([{ ...job, message: "Another source" }]),
  );
  expect(run("--submit").status).not.toBe(0);
  expect(NodeFS.existsSync(evidence)).toBe(false);
  NodeFS.writeFileSync(NodePath.join(root.path, "list"), JSON.stringify([job]));
  expect(run("--submit").stderr).toContain("no local reservation");
  expect(NodeFS.existsSync(evidence)).toBe(false);
  expect(builds()).toHaveLength(0);
});
