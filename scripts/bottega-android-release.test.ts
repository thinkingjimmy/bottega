/**
 * [INPUT]: A temporary main branch and local stand-ins for the installer and EAS.
 * [OUTPUT]: Checks that a frozen release is isolated, opt-in, and submitted at most once.
 * [POS]: Exercises the Android release command without uploading or building an app.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The CLI runs in an isolated Git fixture.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

const command = NodePath.join(import.meta.dirname, "bottega-android-release.ts");
const version = "1.2.3";

function setup(root: string) {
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
  const config = JSON.stringify({ cli: { appVersionSource: "remote" }, build: { production } });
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
    if (args[0] === "build:list") console.log(fs.existsSync(fixture + "/list") ? fs.readFileSync(fixture + "/list", "utf8") : "[]");
    else if (args[0] === "build:view" && args[1] === job.id) {
      if (fs.existsSync(fixture + "/canceled")) job.status = "CANCELED";
      console.log(JSON.stringify(!fs.existsSync(fixture + "/interrupt") || fs.existsSync(fixture + "/ready") ? job : { id: job.id }));
    }
    else if (fs.existsSync(fixture + "/interrupt")) process.exit(1);
    else console.log(JSON.stringify([job]));
  `,
  );
  const run = (...extra: string[]) =>
    NodeChildProcess.spawnSync(
      process.execPath,
      [command, "--version", version, "--commit", commit, ...extra],
      {
        cwd,
        encoding: "utf8",
        env: {
          TMPDIR: NodeOS.tmpdir(),
          HOME: root,
          PATH: [bin, "/usr/bin", "/bin"].join(NodePath.delimiter),
        },
      },
    );
  const builds = () =>
    NodeFS.readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((call) => call.args[0] === "build");
  return { run, log, job, builds, evidence, git, config, mobile };
}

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
          env: { T3CODE_MOBILE_VERSION: version },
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
  expect(builds()).toHaveLength(0);
});
