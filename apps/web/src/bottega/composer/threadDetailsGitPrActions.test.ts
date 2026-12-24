/**
 * [INPUT]: Synthetic VcsStatusResult snapshots and RepoPrWorkflow fixtures across Git/PR lifecycle states.
 * [OUTPUT]: Local command selection across branch transitions, retries and host restrictions.
 * [POS]: Tests the checkout controls independently from live PR actions.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { VcsStatusResult } from "@t3tools/contracts/git";
import { describe, expect, it } from "vite-plus/test";

import { threadChangesComparison } from "./openThreadChangesInDiffPanel";
import { resolveThreadGitActions, type RepoPrWorkflow } from "./threadDetailsGitPrActions";

function makeStatus(overrides: Partial<VcsStatusResult> = {}): VcsStatusResult {
  return {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feat/code-panel",
    hasWorkingTreeChanges: false,
    workingTree: {
      files: [],
      insertions: 0,
      deletions: 0,
    },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    aheadOfDefaultCount: 0,
    pr: null,
    ...overrides,
  };
}

const open: RepoPrWorkflow = { openPr: { number: 124 }, closedPr: null };
const closed: RepoPrWorkflow = { openPr: null, closedPr: { number: 124, state: "merged" } };
const local = { hasUpstream: false, hasPrimaryRemote: false };
const dirty = { hasWorkingTreeChanges: true };
const main = { refName: "main", isDefaultRef: true };
const ahead = { aheadCount: 2 };

function actions(
  status: Partial<VcsStatusResult>,
  options: Partial<Parameters<typeof resolveThreadGitActions>[0]> = {},
) {
  return resolveThreadGitActions({
    gitStatus: makeStatus(status),
    canCreateFeatureBranch: true,
    canWriteSourceControl: true,
    pullRequestsEnabled: true,
    repoPrWorkflow: null,
    ...options,
  });
}

describe("thread details local actions", () => {
  it.each([
    { name: "empty repository", status: { ...local, isUnbornHead: true }, expected: [] },
    {
      name: "first local commit",
      status: { ...local, isUnbornHead: true, ...dirty },
      expected: ["commit"],
    },
    {
      name: "first connected commit",
      status: { isUnbornHead: true, ...dirty, ...main },
      expected: ["commit_push", "commit"],
    },
    { name: "local only", status: local, expected: ["publish"] },
    {
      name: "local tracking without remote",
      status: { hasUpstream: true, hasPrimaryRemote: false, ...ahead },
      expected: ["publish"],
    },
    {
      name: "remote without upstream on main",
      status: { ...main, hasUpstream: false },
      expected: ["push"],
    },
    { name: "new branch without commits", status: { hasUpstream: false }, expected: [] },
    {
      name: "uncommitted and ahead",
      status: { ...dirty, ...ahead },
      expected: ["commit_push_pr", "commit"],
    },
    {
      name: "committed and unpublished",
      status: { ...ahead, hasUpstream: false },
      expected: ["create_pr", "push"],
    },
    { name: "committed and ahead", status: ahead, expected: ["create_pr", "push"] },
    { name: "pushed", status: { aheadOfDefaultCount: 2 }, expected: ["create_pr"] },
    { name: "clean and behind", status: { behindCount: 2 }, expected: ["pull"] },
    { name: "dirty and behind", status: { ...dirty, behindCount: 2 }, expected: ["commit"] },
    { name: "diverged", status: { ...ahead, behindCount: 2 }, expected: [] },
    { name: "dirty detached HEAD", status: { ...dirty, refName: null }, expected: ["commit"] },
    { name: "clean detached HEAD", status: { refName: null }, expected: [] },
    { name: "clean and synced", status: main, expected: [] },
  ])("selects the next step for $name", ({ status, expected }) => {
    const { primary, secondary } = actions(status);
    expect([primary?.action, secondary?.action].filter(Boolean)).toEqual(expected);
  });

  it("resumes from the remaining local work and leaves a synced PR to its status row", () => {
    const repoPrWorkflow = open;
    expect(actions({ ...dirty, ...ahead }, { repoPrWorkflow })).toMatchObject({
      primary: { action: "commit_push", label: "Commit & push to #124" },
      secondary: { action: "commit" },
      canIsolate: true,
    });
    expect(actions(ahead, { repoPrWorkflow })).toMatchObject({
      primary: { action: "push", label: "Push to #124" },
    });
    expect(actions({ aheadOfDefaultCount: 1 }, { repoPrWorkflow })).toEqual({});
  });

  it("keeps a closed or dismissed PR authoritative when Git status lags", () => {
    const pr = {
      number: 124,
      title: "Panel work",
      url: "https://github.com/org/repo/pull/124",
      baseRef: "main",
      headRef: "feat/code-panel",
      state: "open" as const,
    };
    expect(actions({ pr, ...dirty }, { repoPrWorkflow: closed }).primary).toMatchObject({
      action: "commit_push_pr",
      featureBranch: true,
    });
    expect(actions({ pr, ...ahead }, { repoPrWorkflow: closed }).primary).toMatchObject({
      action: "create_pr",
      featureBranch: true,
    });
    expect(actions({ pr, aheadOfDefaultCount: 1 }, { repoPrWorkflow: closed })).toEqual({});
    expect(
      actions({ pr, ...dirty }, { repoPrWorkflow: { openPr: null, closedPr: null } }).primary
        ?.featureBranch,
    ).toBeUndefined();
    expect(actions({ pr, ...dirty }).primary?.action).toBe("commit_push");
  });

  it("keeps binary files visible on the branch but excludes them from local PR edits", () => {
    const preview = {
      id: "branch",
      kind: "branch-range",
      title: "Branch",
      baseRef: "main",
      headRef: "feature",
      diff: "",
      diffHash: "binary",
      truncated: false,
      files: [{ path: "icon.png", previousPath: null, additions: 0, deletions: 0 }],
    } as const;
    expect(threadChangesComparison(makeStatus(), false, preview).hasChanges).toBe(true);
    expect(threadChangesComparison(makeStatus(), true, preview).hasChanges).toBe(false);
    const undone = makeStatus({
      ...dirty,
      workingTree: { files: [], insertions: 0, deletions: 1 },
      branchChanges: { baseRef: "main", insertions: 1, deletions: 0 },
    });
    const empty = { ...preview, files: [] };
    expect(threadChangesComparison(undone, false, empty).totals).toMatchObject({
      baseRef: null,
      insertions: 0,
      deletions: 1,
    });
    expect(threadChangesComparison(undone, false, empty, "main").totals?.baseRef).toBe("main");
  });

  it("keeps the pending commit count separate from the working tree diff", () => {
    const options = { repoPrWorkflow: open };
    expect(actions(dirty, options).hint).toBeUndefined();
    expect(actions({ ...dirty, aheadCount: 1 }, options).hint).toBe("1 commit to push");
    expect(actions({ aheadCount: 3 }, options).hint).toBe("3 commits to push");
  });

  it("retries the unfinished phase only while the checkout still matches", () => {
    expect(actions(dirty, { failedPhase: "commit" })).toMatchObject({
      primary: { action: "commit", label: "Retry commit" },
    });
    expect(actions(ahead, { failedPhase: "push" })).toMatchObject({
      primary: { action: "push", label: "Retry push" },
    });
    expect(actions({ aheadOfDefaultCount: 1 }, { failedPhase: "pr" })).toMatchObject({
      primary: { action: "create_pr", label: "Retry creating PR" },
    });
    expect(actions({ ...ahead, ...dirty }, { failedPhase: "push" }).primary?.action).toBe(
      "commit_push_pr",
    );
    expect(
      actions(ahead, { failedPhase: "push", canWriteSourceControl: false }).primary,
    ).toBeUndefined();
    expect(actions({ ...ahead, behindCount: 1 }, { failedPhase: "push" }).primary).toBeUndefined();
    expect(actions({}, { failedPhase: "pr", repoPrWorkflow: open })).toEqual({});
  });

  it("prefers a review branch on main, without inventing a second commit", () => {
    expect(actions({ ...main, ...dirty })).toMatchObject({
      primary: { action: "commit_push_pr", featureBranch: true },
      secondary: { action: "commit" },
    });
    expect(actions({ ...main, ...ahead })).toMatchObject({
      primary: { action: "create_pr", featureBranch: true },
      secondary: { action: "push" },
    });
    expect(actions({ ...main, ...dirty }, { canCreateFeatureBranch: false }).primary?.action).toBe(
      "commit",
    );
    expect(
      actions({ ...main, ...ahead }, { canCreateFeatureBranch: false }).primary,
    ).toBeUndefined();
  });

  it("does not offer writes through read-only connections or stale Git snapshots", () => {
    expect(actions(dirty, { canWriteSourceControl: false }).primary).toBeUndefined();
    expect(actions(dirty, { error: "Timed out" }).primary?.action).toBe("retry");
    expect(actions(dirty, { pullRequestsEnabled: false })).toMatchObject({
      primary: { action: "commit_push" },
      secondary: { action: "commit" },
    });
    expect(actions(ahead, { pullRequestsEnabled: false })).toMatchObject({
      primary: { action: "push" },
    });
  });
});
