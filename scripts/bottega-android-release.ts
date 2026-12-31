#!/usr/bin/env node
/**
 * [INPUT]: A release version, the frozen origin/main commit and optional --submit.
 * [OUTPUT]: An offline preview or a single production-signed internal APK build receipt.
 * [POS]: Starts the device build alongside the desktop candidate. Never submits to a store.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A synchronous release command.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { buildId, prepareMobileSource } from "./bottega-mobile-archive.ts";
import { mobileRelease } from "./bottega-mobile-release.ts";

const profile = "device-apk";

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
  const { mobile, source, easEnv, install } = prepareMobileSource(release, temp.path, profile);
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
  const reserved = NodeFS.existsSync(reservation);
  if (reserved) {
    const previous = JSON.parse(NodeFS.readFileSync(reservation, "utf8"));
    if (previous.commit !== commit || previous.gitTree !== source.gitTree) {
      throw new Error("This version was already reserved for a different source tree.");
    }
    if (previous.easConfigSHA256 !== source.easConfigSHA256) {
      throw new Error(
        "This version used a different EAS configuration. Reconcile the existing build before retrying.",
      );
    }
  }

  install();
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
        env: easEnv,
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
  if (!reserved && job) {
    throw new Error(
      "This APK has no local reservation. Reconcile the existing build with EAS before retrying.",
    );
  }
  NodeFS.mkdirSync(evidence, { recursive: true });
  // An upload may allocate a build number even if its response never arrives.
  // Keep the exclusive reservation on failure. A retry can only recover an existing job.
  if (!reserved) {
    NodeFS.writeFileSync(reservation, JSON.stringify(source, null, 2) + "\n", { flag: "wx" });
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
