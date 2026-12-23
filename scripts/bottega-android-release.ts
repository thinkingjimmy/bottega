#!/usr/bin/env node
/**
 * [INPUT]: A release version, the frozen origin/main commit and optional --submit.
 * [OUTPUT]: An offline preview or a single production-signed internal APK build receipt.
 * [POS]: Starts the device build alongside the desktop candidate. Never submits to a store.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A synchronous release command.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { mobileRelease } from "./bottega-mobile-release.ts";

const profile = "device-apk";

function buildId(id: unknown): string {
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    throw new Error("Missing or invalid EAS build ID.");
  }
  return id;
}

function git(...args: string[]) {
  return NodeChildProcess.execFileSync(
    "git",
    ["--no-lazy-fetch", "--no-replace-objects", ...args],
    {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    },
  );
}

function verifySource(root: string, commit: string, override?: string) {
  const blobs = git("ls-tree", "--full-tree", "-rz", commit).split("\0").filter(Boolean);
  const expectedFiles = new Set<string>();
  for (const entry of blobs) {
    const match = /^(100644|100755|120000) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
    if (!match) throw new Error("Unexpected entry in the frozen source.");
    const [, mode, expected, name] = match;
    if (
      !name ||
      /(^|\/)(\.env(?!\.example$)(\..*)?|\.npmrc|credentials\.json|.*\.(jks|keystore|p12))$/i.test(
        name,
      )
    ) {
      throw new Error("Refusing to upload private configuration.");
    }
    const file = NodePath.join(root, name);
    expectedFiles.add(file);
    const link = mode === "120000";
    if (
      NodeFS.lstatSync(file).isSymbolicLink() !== link ||
      !NodeFS.realpathSync(file).startsWith(root + NodePath.sep)
    ) {
      throw new Error(`Link leaves the frozen source: ${name}`);
    }
    const bytes = link ? NodeFS.readlinkSync(file, "buffer") : NodeFS.readFileSync(file);
    if (override && name === "apps/mobile/eas.json") {
      if (bytes.toString() !== override) throw new Error("Unexpected APK build profile.");
      continue;
    }
    const digest = NodeCrypto.createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    if (digest !== expected) throw new Error(`Source mismatch: ${name}`);
  }
  // The EAS no-VCS client always excludes node_modules. Reject every other extra file.
  function checkDirectory(dir: string) {
    for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      const file = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") checkDirectory(file);
      } else if (!expectedFiles.has(file)) throw new Error(`Unexpected upload file: ${entry.name}`);
    }
  }
  checkDirectory(root);
  return blobs.length;
}

function main() {
  const { values } = NodeUtil.parseArgs({
    options: {
      version: { type: "string" },
      commit: { type: "string" },
      submit: { type: "boolean" },
    },
  });
  const release = mobileRelease(values.version, values.commit);
  const { version, commit } = release;
  const { submit } = values;
  const runs = submit ? release.runs : NodeOS.tmpdir();
  if (submit) NodeFS.mkdirSync(runs, { recursive: true });
  using temp = NodeFS.mkdtempDisposableSync(NodePath.join(runs, `android-release-${version}-`));
  const root = NodePath.join(NodeFS.realpathSync(temp.path), "source");
  const archive = NodePath.join(temp.path, "source.tar");
  NodeFS.mkdirSync(root);
  git("archive", "--format=tar", `--output=${archive}`, commit);
  NodeChildProcess.execFileSync("tar", ["-xf", archive, "-C", root]);
  const verifiedTrackedBlobsBeforePackaging = verifySource(root, commit);
  const mobile = NodePath.join(root, "apps/mobile");
  const configFile = NodePath.join(mobile, "eas.json");
  const config = JSON.parse(NodeFS.readFileSync(configFile, "utf8"));
  if (
    config.cli.appVersionSource !== "remote" ||
    config.build.production.env.APP_VARIANT !== "production"
  ) {
    throw new Error("Expected the production profile with remote build numbers.");
  }
  config.build[profile] = {
    extends: "production",
    environment: "production",
    distribution: "internal",
    autoIncrement: true,
    credentialsSource: "remote",
    env: { T3CODE_MOBILE_VERSION: version },
    android: {
      buildType: "apk",
      gradleCommand: ":app:assembleRelease -x lintVitalAnalyzeRelease -x lintVitalRelease",
    },
  };
  const configBytes = JSON.stringify(config, null, 2) + "\n";
  NodeFS.writeFileSync(configFile, configBytes);
  const source = {
    version,
    commit,
    gitTree: git("rev-parse", `${commit}^{tree}`).trim(),
    verifiedTrackedBlobsBeforePackaging,
    buildOnlyOverride: "apps/mobile/eas.json device-apk profile extends production",
    easConfigSHA256: NodeCrypto.createHash("sha256").update(configBytes).digest("hex"),
  };
  if (!submit) return { status: "preview", ...source };

  const evidence = NodePath.join(release.evidence, "android");
  const receipt = NodePath.join(evidence, "eas-submission.json");
  const jobFile = NodePath.join(evidence, "eas-job.json");
  const reservation = NodePath.join(evidence, "source.json");
  const message = `Bottega ${version} from ${commit}`;
  const identity = {
    platform: "ANDROID",
    distribution: "INTERNAL",
    buildProfile: profile,
    appIdentifier: "app.getbottega.mobile",
    appVersion: version,
    message,
  };
  function verify(job: Record<string, unknown>) {
    const id = buildId(job.id);
    const { appBuildVersion } = job;
    if (
      !/^[1-9]\d*$/.test(String(appBuildVersion)) ||
      Object.entries(identity).some(([key, value]) => job[key] !== value)
    ) {
      throw new Error(
        `EAS job ${id} is incomplete or mismatched. Check its metadata and rerun --submit to reconcile.`,
      );
    }
    return { id, ...identity, appBuildVersion: String(appBuildVersion) };
  }
  const submitted = NodeFS.existsSync(receipt)
    ? verify(JSON.parse(NodeFS.readFileSync(receipt, "utf8")))
    : undefined;
  if (NodeFS.existsSync(reservation)) {
    const previous = JSON.parse(NodeFS.readFileSync(reservation, "utf8"));
    if (previous.commit !== commit || previous.gitTree !== source.gitTree) {
      throw new Error("This version was already reserved for a different source tree.");
    }
  }

  const { PATH, HOME, TMPDIR, LANG } = process.env;
  const env = { PATH, HOME, TMPDIR, LANG, CI: "1" };
  NodeChildProcess.execFileSync(
    "vp",
    [
      "install",
      "--frozen-lockfile",
      "--ignore-scripts",
      "--prefer-offline",
      "--filter",
      "@t3tools/mobile...",
    ],
    {
      cwd: root,
      env,
      stdio: "pipe",
    },
  );
  verifySource(root, commit, configBytes);
  function eas(...args: string[]): Record<string, unknown> | undefined {
    const view = args[0] === "build:view";
    const result = NodeChildProcess.spawnSync(
      "eas",
      view
        ? [...args, "--json"]
        : [...args, "--platform", "android", "--non-interactive", "--json"],
      {
        cwd: mobile,
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...env,
          EXPO_TOKEN: process.env.EXPO_TOKEN,
          EXPO_NO_TELEMETRY: "1",
          EXPO_NO_DOTENV: "1",
          EAS_PROJECT_ROOT: root,
          EAS_NO_VCS: "1",
          NODE_USE_SYSTEM_CA: "1",
        },
      },
    );
    if (result.status !== 0)
      throw new Error(`EAS ${args[0]} failed. Check the build list for ${message}.`);
    let data: unknown;
    try {
      data = JSON.parse(result.stdout);
    } catch {
      throw new Error(`Unreadable EAS response. Reconcile ${message} with the build list.`);
    }
    const jobs = view ? [data] : data;
    if (!Array.isArray(jobs) || jobs.length > 1)
      throw new Error("Expected at most one EAS job for this version.");
    if (!jobs.length) return undefined;
    const job = jobs[0];
    const id = buildId(job?.id);
    if (Object.entries(identity).some(([key, value]) => job[key] != null && job[key] !== value)) {
      throw new Error(
        `EAS job ${id} belongs to a different release. Check its source and version.`,
      );
    }
    if (["ERRORED", "CANCELED", "FAILED"].includes(job.status)) {
      throw new Error(
        `EAS job ${id} ended with status ${job.status}. Check the build before continuing.`,
      );
    }
    return job;
  }

  const known =
    submitted ??
    (NodeFS.existsSync(jobFile)
      ? { id: buildId(JSON.parse(NodeFS.readFileSync(jobFile, "utf8")).id) }
      : undefined);
  let job: Record<string, unknown> | undefined =
    known ??
    eas("build:list", "--app-version", version, "--build-profile", profile, "--limit", "2");
  NodeFS.mkdirSync(evidence, { recursive: true });
  // An upload may allocate a build number even if its response never arrives.
  // Keep the exclusive reservation on failure. A retry can only recover an existing job.
  if (!NodeFS.existsSync(reservation)) {
    NodeFS.writeFileSync(reservation, JSON.stringify(source, null, 2) + "\n", { flag: "wx" });
    if (!job)
      job = eas(
        "build",
        "--profile",
        profile,
        "--freeze-credentials",
        "--no-wait",
        "--message",
        message,
      );
  }
  if (!job)
    throw new Error(`Submission already attempted. Reconcile ${message} with EAS before retrying.`);
  const id = buildId(job.id);
  if (!known) NodeFS.writeFileSync(jobFile, JSON.stringify({ id }) + "\n", { flag: "wx" });
  // Receipts identify submissions. A build can fail or be canceled after it enters the queue.
  if (known || !job.appBuildVersion || Object.keys(identity).some((key) => job?.[key] == null)) {
    job = eas("build:view", id);
    if (job?.id !== id) throw new Error(`Could not recover EAS job ${id}.`);
  }
  const result = verify(job);
  if (submitted && submitted.appBuildVersion !== result.appBuildVersion)
    throw new Error(`EAS job ${id} no longer matches the saved build number.`);
  if (!submitted)
    NodeFS.writeFileSync(receipt, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  return result;
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(main(), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
