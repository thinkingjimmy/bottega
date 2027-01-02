#!/usr/bin/env node
/**
 * [INPUT]: A verified IPA for a desktop tag, App Store Connect access and optional --submit.
 * [OUTPUT]: Read-only status or the exact TestFlight review and automatic notification state.
 * [POS]: Resumes at the first incomplete Apple step. Never releases to the App Store.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Standalone release tool.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { buildId } from "./bottega-mobile-archive.ts";
import { mobileRelease } from "./bottega-mobile-release.ts";

const app = "6838967669";
type Resource = { type: string; id: string; attributes: Record<string, unknown> };

function runAsc(...args: string[]) {
  const result = NodeChildProcess.spawnSync("asc", [...args, "--output", "json"], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const action = args
      .slice(
        0,
        args.findIndex((arg) => arg.startsWith("--")),
      )
      .join(" ");
    throw new Error(`asc ${action} failed. Check App Store Connect before resuming this release.`);
  }
  return result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
}

type Asc = typeof runAsc;

function groups(asc: Asc) {
  const rows: Resource[] = asc("testflight", "groups", "list", "--app", app, "--paginate").data;
  function find(name: string, internal: boolean) {
    const matches = rows.filter(
      ({ attributes }) => attributes.name === name && attributes.isInternalGroup === internal,
    );
    if (matches.length !== 1) throw new Error(`Expected one existing ${name} group.`);
    return buildId(matches[0]?.id);
  }
  return { internal: find("Personal Testing", true), external: find("External Testing", false) };
}

function lookup(asc: Asc, version: string, number: string) {
  const { data, included }: { data: Resource[]; included: Resource[] } = asc(
    "builds",
    "list",
    "--app",
    app,
    "--platform",
    "IOS",
    "--version",
    version,
    "--build-number",
    number,
    "--processing-state",
    "all",
    "--limit",
    "2",
    "--include",
    "preReleaseVersion,buildUpload,buildBetaDetail,betaGroups,betaAppReviewSubmission,betaBuildLocalizations",
  );
  if (!data.length) return undefined;
  const build = data[0];
  const related = (type: string) => included.filter((record) => record.type === type);
  const train = related("preReleaseVersions")[0]?.attributes;
  if (
    data.length !== 1 ||
    !build ||
    build.attributes.version !== number ||
    train?.version !== version ||
    train.platform !== "IOS" ||
    build.attributes.expired !== false
  ) {
    throw new Error(
      "Expected one unexpired iOS build matching the desktop version and EAS number.",
    );
  }
  return {
    id: buildId(build.id),
    attributes: build.attributes,
    upload: related("buildUploads")[0],
    detail: related("buildBetaDetails")[0],
    review: related("betaAppReviewSubmissions")[0]?.attributes.betaReviewState,
    groups: related("betaGroups").map((group) => group.id),
    notes: related("betaBuildLocalizations").map((note) => note.attributes.locale),
  };
}

function verifyUpload(asc: Asc, upload: Resource | undefined, bytes: Buffer) {
  if (!upload) throw new Error("Missing Apple upload record.");
  const { data } = asc("builds", "uploads", "files", "list", "--upload", buildId(upload.id));
  const file = data[0]?.attributes;
  // Apple reports the original file checksum separately from the chunk checksum.
  const checksum = file?.sourceFileChecksums?.file;
  if (
    data.length !== 1 ||
    file?.fileSize !== bytes.length ||
    checksum?.algorithm !== "MD5" ||
    checksum.hash !== NodeCrypto.createHash("md5").update(bytes).digest("hex")
  ) {
    throw new Error("Apple's upload does not match the verified EAS package.");
  }
}

function readPackage() {
  const { values } = NodeUtil.parseArgs({
    options: {
      version: { type: "string" },
      commit: { type: "string" },
      dir: { type: "string" },
      submit: { type: "boolean" },
    },
  });
  const { version, commit } = mobileRelease(values.version, values.commit, "tag");
  if (!values.dir) throw new Error("Expected --dir with a verified IPA.");
  const receipt = JSON.parse(
    NodeFS.readFileSync(NodePath.join(values.dir, "verified.json"), "utf8"),
  );
  const number = receipt.buildNumber;
  if (
    receipt.version !== version ||
    receipt.commit !== commit ||
    typeof number !== "string" ||
    !/^[1-9]\d*$/.test(number)
  ) {
    throw new Error("Verification receipt does not match the desktop tag.");
  }
  const easId = buildId(receipt.easId);
  const ipa = NodePath.join(values.dir, `Bottega-${version}-${number}.ipa`);
  const bytes = NodeFS.readFileSync(ipa);
  if (NodeCrypto.createHash("sha256").update(bytes).digest("hex") !== receipt.sha256) {
    throw new Error("The IPA changed after verification.");
  }

  return { version, number, commit, easId, ipa, bytes, submit: values.submit === true };
}

export function distributeTestFlight(pkg: ReturnType<typeof readPackage>, asc: Asc) {
  const { version, number, commit, easId, ipa, bytes, submit } = pkg;
  const target = groups(asc);
  const readBuild = () => lookup(asc, version, number);
  let current = readBuild();
  if (!submit) {
    if (current?.attributes.processingState === "VALID") verifyUpload(asc, current.upload, bytes);
    return {
      version,
      number,
      easId,
      status: "preview",
      external: current?.detail?.attributes.externalBuildState,
      review: current?.review,
    };
  }
  if (!current) {
    const { nextBuildNumber } = asc(
      "builds",
      "next-build-number",
      "--app",
      app,
      "--platform",
      "IOS",
    );
    if (!/^[1-9]\d*$/.test(nextBuildNumber))
      throw new Error("Cannot verify Apple's build counter.");
    if (Number(number) >= Number(nextBuildNumber)) {
      asc(
        "builds",
        "upload",
        "--app",
        app,
        "--ipa",
        ipa,
        "--version",
        version,
        "--build-number",
        number,
      );
    } else {
      // A previous upload may have finished before build discovery. Never upload over it.
      const uploads = asc(
        "builds",
        "uploads",
        "list",
        "--app",
        app,
        "--platform",
        "IOS",
        "--cf-bundle-short-version",
        version,
        "--cf-bundle-version",
        number,
      ).data;
      if (uploads.length !== 1) throw new Error("EAS build number is behind Apple's counter.");
      verifyUpload(asc, uploads[0], bytes);
    }
  }
  if (!current || current.attributes.processingState === "PROCESSING") {
    asc(
      "builds",
      "wait",
      "--app",
      app,
      "--platform",
      "IOS",
      "--version",
      version,
      "--build-number",
      number,
      "--fail-on-invalid",
      "--timeout",
      "30m",
    );
    current = readBuild();
  }
  if (
    !current?.detail ||
    current.attributes.processingState !== "VALID" ||
    current.attributes.buildAudienceType !== "APP_STORE_ELIGIBLE" ||
    current.attributes.usesNonExemptEncryption !== false
  ) {
    throw new Error("Check build processing, distribution eligibility and export compliance.");
  }
  verifyUpload(asc, current.upload, bytes);
  const { id, detail, review } = current;
  const state = detail.attributes.externalBuildState;
  const ready = state === "READY_FOR_BETA_SUBMISSION" && !review;
  const submitted = ["WAITING_FOR_REVIEW", "IN_REVIEW", "APPROVED"];
  if (!ready && !submitted.includes(String(review))) {
    throw new Error(`Check TestFlight before continuing: ${review ?? state}.`);
  }
  if (!ready && !current.groups.includes(target.external)) {
    throw new Error("This review does not include External Testing. Check its audience.");
  }
  if (detail.attributes.autoNotifyEnabled !== true) {
    if (review === "APPROVED") {
      throw new Error(
        "Already approved without automatic notification. Check delivery in TestFlight.",
      );
    }
    asc("testflight", "distribution", "edit", "--id", buildId(detail.id), "--auto-notify");
    if (readBuild()?.detail?.attributes.autoNotifyEnabled !== true) {
      throw new Error("Automatic notification is not enabled. Stopping before distribution.");
    }
  }
  if (ready) {
    const notes = {
      "en-US": `Bottega ${version} (${number})\nSign in, connect to your computer and open a project. Check that drafts and conversations survive a network change. Send feedback in TestFlight.`,
      "zh-Hans": `Bottega ${version}（${number}）\n请登录并连接你的电脑，打开一个项目。切换网络后，检查草稿和对话是否保留。可通过 TestFlight 发送反馈。`,
    };
    for (const [locale, text] of Object.entries(notes)) {
      if (!current.notes.includes(locale)) {
        asc(
          "builds",
          "test-notes",
          "create",
          "--build-id",
          id,
          "--locale",
          locale,
          "--whats-new",
          text,
        );
      }
    }
    if (!current.groups.includes(target.internal)) {
      asc("builds", "add-groups", "--build-id", id, "--group", target.internal);
    }
    if (!current.groups.includes(target.external)) {
      asc(
        "builds",
        "add-groups",
        "--build-id",
        id,
        "--group",
        target.external,
        "--submit",
        "--confirm",
      );
    } else {
      asc("testflight", "review", "submit", "--build-id", id, "--confirm");
    }
  }
  const result = readBuild();
  if (
    result?.id !== id ||
    !result.groups.includes(target.external) ||
    result.detail?.attributes.autoNotifyEnabled !== true ||
    !submitted.includes(String(result.review)) ||
    (result.review === "APPROVED" &&
      result.detail.attributes.externalBuildState !== "IN_BETA_TESTING")
  ) {
    throw new Error(
      "External review or automatic notification is not confirmed. Resume this release.",
    );
  }
  return {
    version,
    number,
    commit,
    easId,
    buildId: id,
    review: result.review,
    ...result.detail.attributes,
  };
}

if (import.meta.main) {
  const result = distributeTestFlight(readPackage(), runAsc);
  console.log(JSON.stringify(result, null, 2));
}
