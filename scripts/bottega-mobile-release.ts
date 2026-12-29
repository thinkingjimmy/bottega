/**
 * [INPUT]: The requested version and the full commit frozen for a Bottega release.
 * [OUTPUT]: A validated source and separate scratch and evidence roots.
 * [POS]: Shared by mobile builds, release checks and post-publication cleanup.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Read the release checkout without fetching.
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import { workRoot } from "./bottega-work.ts";

export function mobileRelease(
  version: string | undefined,
  commit: string | undefined,
  ref: "main" | "tag" = "main",
) {
  if (!version || !/^\d+\.\d+\.\d+$/.test(version) || !commit || !/^[a-f0-9]{40}$/.test(commit)) {
    throw new Error("Expected --version X.Y.Z --commit <full SHA>.");
  }
  const source = NodeChildProcess.execFileSync(
    "git",
    [
      "--no-lazy-fetch",
      "--no-replace-objects",
      "rev-parse",
      "--verify",
      ref === "tag" ? `refs/tags/v${version}^{commit}` : "refs/remotes/origin/main^{commit}",
    ],
    { encoding: "utf8" },
  );
  if (source.trim() !== commit) {
    if (ref === "tag") throw new Error("The release tag does not match the frozen commit.");
    throw new Error("The frozen commit must match the fetched origin/main.");
  }
  const work = workRoot(process.cwd());
  return {
    version,
    commit,
    work,
    runs: NodePath.join(work, "runs"),
    simulator:
      process.env.BOTTEGA_IOS_SIMULATOR_CACHE_DIR ?? NodePath.join(work, "cache", "ios-m7"),
    evidence: NodePath.join(work, "artifacts", `release-v${version}`),
  };
}
