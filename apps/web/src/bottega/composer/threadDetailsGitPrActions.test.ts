/**
 * [INPUT]: Synthetic VcsStatusResult snapshots and RepoPrWorkflow fixtures across Git/PR lifecycle states.
 * [OUTPUT]: Unit test coverage for resolveBottegaQuickAction and buildBottegaOverflowItems.
 * [POS]: Verifies Bottega's unified Git + PR single-CTA state machine and escape-hatch overflow menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { VcsStatusResult } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  buildBottegaOverflowItems,
  resolveBottegaQuickAction,
  type RepoPrWorkflow,
} from "./threadDetailsGitPrActions";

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

describe("threadDetailsGitPrActions", () => {
  it("recommends Commit, push & PR on a dirty feature branch with no PR, with complementary overflow actions", () => {
    const gitStatus = makeStatus({ hasWorkingTreeChanges: true });
    const input = {
      gitStatus,
      isBusy: false,
      isDefaultRef: false,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
    };

    const quick = resolveBottegaQuickAction(input);
    expect(quick).toMatchObject({
      kind: "run_action",
      action: "commit_push_pr",
      disabled: false,
    });

    const overflow = buildBottegaOverflowItems(input);
    expect(overflow.map((item) => ({ id: item.id, kind: item.kind, action: item.action }))).toEqual(
      [
        { id: "commit-push", kind: "run_stacked", action: "commit_push" },
        { id: "commit-dialog", kind: "open_commit_dialog", action: undefined },
      ],
    );
  });

  it("offers new-branch PR and Commit dialog in overflow on a dirty default branch", () => {
    const gitStatus = makeStatus({
      refName: "main",
      isDefaultRef: true,
      hasWorkingTreeChanges: true,
    });
    const input = {
      gitStatus,
      isBusy: false,
      isDefaultRef: true,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
    };

    const quick = resolveBottegaQuickAction(input);
    expect(quick).toMatchObject({
      kind: "run_action",
      action: "commit_push",
      disabled: false,
    });

    const overflow = buildBottegaOverflowItems(input);
    expect(
      overflow.map((item) => ({
        id: item.id,
        action: item.action,
        featureBranch: item.featureBranch,
      })),
    ).toEqual([
      { id: "new-branch-pr", action: "commit_push_pr", featureBranch: true },
      { id: "commit-dialog", action: undefined, featureBranch: undefined },
    ]);
  });

  it("drives Commit & push to #N when an open PR has uncommitted changes, keeping new-branch PR and Merge remote #N in overflow", () => {
    const onMergeRemote = vi.fn();
    const repoPrWorkflow: RepoPrWorkflow = {
      openPr: { number: 124, url: "https://github.com/org/repo/pull/124", title: "Panel work" },
      closedPr: null,
      syncedPrimaryAction: null,
      onMergeRemote,
      onOpenPr: vi.fn(),
    };
    const gitStatus = makeStatus({ hasWorkingTreeChanges: true });
    const input = {
      gitStatus,
      isBusy: false,
      isDefaultRef: false,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
      repoPrWorkflow,
    };

    const quick = resolveBottegaQuickAction(input);
    expect(quick).toMatchObject({
      kind: "run_action",
      action: "commit_push",
      expectedBranch: "feat/code-panel",
      label: "Commit & push to #124",
      disabled: false,
    });

    const overflow = buildBottegaOverflowItems(input);
    expect(
      overflow.map((item) => ({
        id: item.id,
        label: item.label,
        featureBranch: item.featureBranch,
        separatorBefore: item.separatorBefore,
      })),
    ).toEqual([
      {
        id: "new-branch-pr",
        label: "Commit, push & PR on new branch",
        featureBranch: true,
        separatorBefore: undefined,
      },
      {
        id: "commit-dialog",
        label: "Commit...",
        featureBranch: undefined,
        separatorBefore: undefined,
      },
      {
        id: "merge-remote-pr",
        label: "Merge remote #124",
        featureBranch: undefined,
        separatorBefore: true,
      },
    ]);
  });

  it("drives Push to #N when an open PR has unpushed local commits", () => {
    const repoPrWorkflow: RepoPrWorkflow = {
      openPr: { number: 124 },
      closedPr: null,
      syncedPrimaryAction: null,
      onMergeRemote: vi.fn(),
      onOpenPr: vi.fn(),
    };
    const input = {
      gitStatus: makeStatus({ aheadCount: 2 }),
      isBusy: false,
      isDefaultRef: false,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
      repoPrWorkflow,
    };

    expect(resolveBottegaQuickAction(input)).toMatchObject({
      kind: "run_action",
      action: "push",
      expectedBranch: "feat/code-panel",
      label: "Push to #124",
      disabled: false,
    });
    expect(buildBottegaOverflowItems(input).map((item) => item.id)).toEqual([
      "merge-remote-pr",
      "open-pr",
    ]);
  });

  it.each([
    {
      kind: "merge" as const,
      label: "Merge",
      destructive: false,
      expectedLabel: "Merge #124",
      expectedTone: "success" as const,
    },
    {
      kind: "fix" as const,
      label: "Fix",
      destructive: true,
      expectedLabel: "Fix",
      expectedTone: "destructive" as const,
    },
    {
      kind: "resolve" as const,
      label: "Resolve",
      destructive: true,
      expectedLabel: "Resolve",
      expectedTone: "destructive" as const,
    },
    {
      kind: "ready" as const,
      label: "Ready",
      destructive: false,
      expectedLabel: "Ready",
      expectedTone: "default" as const,
    },
  ])("surfaces synced PR primary action ($kind) when branch is clean and synced", (row) => {
    const onRun = vi.fn();
    const repoPrWorkflow: RepoPrWorkflow = {
      openPr: { number: 124 },
      closedPr: null,
      syncedPrimaryAction: {
        kind: row.kind,
        label: row.label,
        destructive: row.destructive,
        tooltip: "Tooltip",
        onRun,
      },
      onOpenPr: vi.fn(),
    };

    const quick = resolveBottegaQuickAction({
      gitStatus: makeStatus(),
      isBusy: false,
      isDefaultRef: false,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
      repoPrWorkflow,
    });

    expect(quick).toMatchObject({
      kind: "run_pr_action",
      label: row.expectedLabel,
      tone: row.expectedTone,
      iconOverride: row.kind,
      disabled: false,
    });
  });

  it("routes new local edits after a merged PR to a new branch even while Git status still reports the PR open", () => {
    const repoPrWorkflow: RepoPrWorkflow = {
      openPr: null,
      closedPr: { number: 124, state: "merged" },
      syncedPrimaryAction: null,
      onOpenPr: vi.fn(),
    };
    const input = {
      gitStatus: makeStatus({
        hasWorkingTreeChanges: true,
        pr: {
          number: 124,
          title: "Merged PR",
          url: "https://github.com/org/repo/pull/124",
          baseRef: "main",
          headRef: "feat/code-panel",
          state: "open",
        },
      }),
      isBusy: false,
      isDefaultRef: false,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
      repoPrWorkflow,
    };

    expect(resolveBottegaQuickAction(input)).toMatchObject({
      kind: "run_action",
      action: "commit_push_pr",
      featureBranch: true,
      label: "Commit & create PR on new branch",
      disabled: false,
    });
    expect(buildBottegaOverflowItems(input).map((item) => item.id)).toEqual([
      "commit-dialog",
      "open-pr",
    ]);
  });

  it("ignores stale open Git status when the workflow marks no active PR (e.g. dismissed branch PR)", () => {
    const quick = resolveBottegaQuickAction({
      gitStatus: makeStatus({
        hasWorkingTreeChanges: true,
        pr: {
          number: 124,
          title: "Dismissed PR",
          url: "https://github.com/org/repo/pull/124",
          baseRef: "main",
          headRef: "feat/code-panel",
          state: "open",
        },
      }),
      isBusy: false,
      isDefaultRef: false,
      hasPrimaryRemote: true,
      pullRequestsEnabled: true,
      canCreateFeatureBranch: true,
      repoPrWorkflow: {
        openPr: null,
        closedPr: null,
        syncedPrimaryAction: null,
      },
    });

    expect(quick).toMatchObject({
      kind: "run_action",
      action: "commit_push_pr",
      disabled: false,
    });
  });
});
