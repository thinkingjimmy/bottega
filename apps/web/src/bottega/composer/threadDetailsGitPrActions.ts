/**
 * [INPUT]: Repository VcsStatusResult, matched current-branch PR workflow, and write/branch capabilities.
 * [OUTPUT]: Single-CTA quick action and overflow menu items unifying Git commits/pushes with PR updates and merges.
 * [POS]: Bottega's Git + PR action state machine used inside GitActionsControl and ThreadDetailsPanel.
 * [PROTOCOL]: Update this header when making changes.
 */
import { changeRequestTerminologyFor } from "@t3tools/client-runtime/state/vcs";
import type { GitStackedAction, VcsStatusResult } from "@t3tools/contracts";
import { msg, select } from "gt-react";

import {
  buildMenuItems,
  getMenuActionDisabledReason,
  hasUsableGitMenuContent,
  resolveQuickAction,
  type GitActionMenuItem,
  type GitQuickAction,
} from "~/components/GitActionsControl.logic";
import { changeRequestTermKind } from "~/components/pullRequest/changeRequestTerm";
import { m, type MessageResolver } from "~/i18n/messages";

export interface RepoPrPrimaryAction {
  readonly kind: "merge" | "fix" | "resolve" | "ready";
  readonly label: string;
  readonly pendingLabel?: string | undefined;
  readonly pending?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly destructive?: boolean | undefined;
  readonly tooltip: string;
  readonly onRun: () => void;
}

export interface RepoPrWorkflow {
  /** Open PR on the repository's current checked-out branch, if any. */
  readonly openPr: {
    readonly number: number;
    readonly url?: string | undefined;
    readonly title?: string | undefined;
  } | null;
  /** Merged or closed PR on the repository's current checked-out branch (when no open PR exists). */
  readonly closedPr: {
    readonly number: number;
    readonly state: "merged" | "closed";
  } | null;
  /** Primary PR lifecycle action when the branch is clean and synced with its open PR. */
  readonly syncedPrimaryAction: RepoPrPrimaryAction | null;
  /** Opens merge confirmation for the open PR (with safety warning when local work is unsynced). */
  readonly onMergeRemote?: (() => void) | undefined;
  /** Opens the PR detail view or link. */
  readonly onOpenPr?: (() => void) | undefined;
}

export type BottegaActionIcon =
  | "commit"
  | "push"
  | "pr"
  | "branch_plus"
  | "merge"
  | "fix"
  | "resolve"
  | "ready";

export type BottegaQuickAction =
  | (GitQuickAction & {
      readonly featureBranch?: boolean | undefined;
      readonly expectedBranch?: string | undefined;
      readonly tone?: "default" | "success" | "destructive" | undefined;
      readonly iconOverride?: BottegaActionIcon | undefined;
    })
  | {
      readonly kind: "run_pr_action";
      readonly label: string;
      readonly disabled: boolean;
      readonly hint?: string | undefined;
      readonly tone: "default" | "success" | "destructive";
      readonly iconOverride: "merge" | "fix" | "resolve" | "ready";
      readonly prAction: RepoPrPrimaryAction;
    };

export interface BottegaGitOverflowItem {
  readonly id: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly disabledReason?: string | null | undefined;
  readonly icon: BottegaActionIcon;
  readonly separatorBefore?: boolean | undefined;
  readonly kind: "run_stacked" | "open_commit_dialog" | "merge_remote_pr" | "open_pr";
  readonly action?: GitStackedAction | undefined;
  readonly featureBranch?: boolean | undefined;
  readonly legacyItem?: GitActionMenuItem | undefined;
}

function resolveEffectivePrs(
  gitStatus: VcsStatusResult | null,
  pullRequestsEnabled: boolean,
  repoPrWorkflow?: RepoPrWorkflow | null,
): {
  readonly openPr: RepoPrWorkflow["openPr"];
  readonly closedPr: RepoPrWorkflow["closedPr"];
} {
  if (!pullRequestsEnabled) {
    return { openPr: null, closedPr: null };
  }
  if (repoPrWorkflow !== null && repoPrWorkflow !== undefined) {
    return {
      openPr: repoPrWorkflow.openPr,
      closedPr: repoPrWorkflow.openPr === null ? repoPrWorkflow.closedPr : null,
    };
  }
  if (gitStatus?.pr?.state === "open") {
    return {
      openPr: { number: gitStatus.pr.number, url: gitStatus.pr.url, title: gitStatus.pr.title },
      closedPr: null,
    };
  }
  if (gitStatus?.pr && (gitStatus.pr.state === "merged" || gitStatus.pr.state === "closed")) {
    return {
      openPr: null,
      closedPr: { number: gitStatus.pr.number, state: gitStatus.pr.state },
    };
  }
  return { openPr: null, closedPr: null };
}

/**
 * Aligns gitStatus.pr with the authoritative workflow PR state so neither a newly opened PR nor
 * a confirmed merge, closure, or dismissal is overridden by a lagging Git status snapshot.
 */
function withEffectiveOpenPr(
  gitStatus: VcsStatusResult | null,
  openPr: RepoPrWorkflow["openPr"],
): VcsStatusResult | null {
  if (!gitStatus) return null;
  if (openPr === null) {
    return gitStatus.pr?.state === "open" ? { ...gitStatus, pr: null } : gitStatus;
  }
  if (gitStatus.pr?.state === "open" && gitStatus.pr.number === openPr.number) {
    return gitStatus;
  }
  return {
    ...gitStatus,
    pr: {
      number: openPr.number,
      title: openPr.title ?? `#${openPr.number}`,
      url: openPr.url ?? "",
      baseRef: "",
      headRef: gitStatus.refName ?? "",
      state: "open",
    },
  };
}

export function resolveBottegaQuickAction(
  input: {
    readonly gitStatus: VcsStatusResult | null;
    readonly isBusy: boolean;
    readonly isDefaultRef: boolean;
    readonly hasPrimaryRemote: boolean;
    readonly pullRequestsEnabled: boolean;
    readonly canCreateFeatureBranch: boolean;
    readonly repoPrWorkflow?: RepoPrWorkflow | null | undefined;
  },
  resolve: MessageResolver = m,
): BottegaQuickAction {
  const {
    gitStatus,
    isBusy,
    isDefaultRef,
    hasPrimaryRemote,
    pullRequestsEnabled,
    canCreateFeatureBranch,
    repoPrWorkflow,
  } = input;

  const { openPr, closedPr } = resolveEffectivePrs(gitStatus, pullRequestsEnabled, repoPrWorkflow);
  const effectiveStatus = withEffectiveOpenPr(gitStatus, openPr);
  const fallback = resolveQuickAction(
    effectiveStatus,
    isBusy,
    isDefaultRef,
    hasPrimaryRemote,
    resolve,
    { pullRequestsEnabled },
  );

  if (isBusy || !gitStatus || gitStatus.refName === null) {
    return fallback;
  }

  const hasChanges = gitStatus.hasWorkingTreeChanges;
  const isAhead = gitStatus.aheadCount > 0;
  const isBehind = gitStatus.behindCount > 0;
  const canReachRemote = gitStatus.hasUpstream || hasPrimaryRemote;
  const terminology = changeRequestTerminologyFor(gitStatus);
  const term = changeRequestTermKind(terminology);

  if (hasChanges) {
    if (isBehind || !canReachRemote) {
      return fallback;
    }
    if (openPr !== null) {
      return {
        kind: "run_action",
        action: "commit_push",
        expectedBranch: gitStatus.refName,
        disabled: false,
        iconOverride: "push",
        label: resolve(msg`Commit & push to #${{ number: openPr.number }}`),
      };
    }
    if (closedPr !== null && pullRequestsEnabled && canCreateFeatureBranch) {
      return {
        kind: "run_action",
        action: "commit_push_pr",
        featureBranch: true,
        disabled: false,
        iconOverride: "branch_plus",
        label: resolve(
          msg`Commit & create ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })} on new branch`,
        ),
      };
    }
    return fallback;
  }

  if (isAhead && !isBehind && canReachRemote && openPr !== null) {
    return {
      kind: "run_action",
      action: "push",
      expectedBranch: gitStatus.refName,
      disabled: false,
      iconOverride: "push",
      label: resolve(msg`Push to #${{ number: openPr.number }}`),
    };
  }

  if (!isAhead && !isBehind && openPr !== null && repoPrWorkflow?.syncedPrimaryAction) {
    const prAction = repoPrWorkflow.syncedPrimaryAction;
    const label =
      prAction.pending && prAction.pendingLabel
        ? prAction.pendingLabel
        : prAction.kind === "merge"
          ? resolve(msg`Merge #${{ number: openPr.number }}`)
          : prAction.label;
    return {
      kind: "run_pr_action",
      label,
      disabled: Boolean(prAction.disabled || prAction.pending),
      tone: prAction.destructive
        ? "destructive"
        : prAction.kind === "merge"
          ? "success"
          : "default",
      iconOverride: prAction.kind,
      prAction,
    };
  }

  return fallback;
}

export function buildBottegaOverflowItems(
  input: {
    readonly gitStatus: VcsStatusResult | null;
    readonly isBusy: boolean;
    readonly isDefaultRef: boolean;
    readonly hasPrimaryRemote: boolean;
    readonly pullRequestsEnabled: boolean;
    readonly canCreateFeatureBranch: boolean;
    readonly repoPrWorkflow?: RepoPrWorkflow | null | undefined;
  },
  resolve: MessageResolver = m,
): ReadonlyArray<BottegaGitOverflowItem> {
  const {
    gitStatus,
    isBusy,
    isDefaultRef,
    hasPrimaryRemote,
    pullRequestsEnabled,
    canCreateFeatureBranch,
    repoPrWorkflow,
  } = input;

  if (!gitStatus) return [];

  const { openPr, closedPr } = resolveEffectivePrs(gitStatus, pullRequestsEnabled, repoPrWorkflow);
  const effectiveStatus = withEffectiveOpenPr(gitStatus, openPr);
  const hasBranch = gitStatus.refName !== null;
  const hasChanges = gitStatus.hasWorkingTreeChanges;
  const isAhead = gitStatus.aheadCount > 0;
  const isBehind = gitStatus.behindCount > 0;
  const canReachRemote = gitStatus.hasUpstream || hasPrimaryRemote;
  const terminology = changeRequestTerminologyFor(gitStatus);
  const term = changeRequestTermKind(terminology);

  const commitDialogItem: BottegaGitOverflowItem = {
    id: "commit-dialog",
    label: resolve(msg`Commit...`),
    disabled: isBusy || !hasChanges,
    icon: "commit",
    kind: "open_commit_dialog",
  };

  if (hasChanges && hasBranch && !isBehind && canReachRemote) {
    const items: BottegaGitOverflowItem[] = [];
    if (openPr !== null) {
      if (pullRequestsEnabled && canCreateFeatureBranch) {
        items.push({
          id: "new-branch-pr",
          label: resolve(
            msg`Commit, push & ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })} on new branch`,
          ),
          disabled: isBusy,
          icon: "branch_plus",
          kind: "run_stacked",
          action: "commit_push_pr",
          featureBranch: true,
        });
      }
      items.push(commitDialogItem);
      if (repoPrWorkflow?.onMergeRemote) {
        items.push({
          id: "merge-remote-pr",
          label: resolve(msg`Merge remote #${{ number: openPr.number }}`),
          disabled: isBusy,
          icon: "merge",
          separatorBefore: true,
          kind: "merge_remote_pr",
        });
      }
      return items;
    }

    if (closedPr !== null && pullRequestsEnabled && canCreateFeatureBranch) {
      items.push(commitDialogItem);
      if (repoPrWorkflow?.onOpenPr) {
        items.push({
          id: "open-pr",
          label: resolve(msg`Open #${{ number: closedPr.number }}`),
          disabled: false,
          icon: "pr",
          separatorBefore: true,
          kind: "open_pr",
        });
      }
      return items;
    }

    if (isDefaultRef && pullRequestsEnabled) {
      if (canCreateFeatureBranch) {
        items.push({
          id: "new-branch-pr",
          label: resolve(
            msg`Commit, push & ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })} on new branch`,
          ),
          disabled: isBusy,
          icon: "branch_plus",
          kind: "run_stacked",
          action: "commit_push_pr",
          featureBranch: true,
        });
      }
      items.push(commitDialogItem);
      return items;
    }

    if (!isDefaultRef && pullRequestsEnabled) {
      items.push({
        id: "commit-push",
        label: resolve(msg("Commit & push")),
        disabled: isBusy,
        icon: "push",
        kind: "run_stacked",
        action: "commit_push",
      });
      items.push(commitDialogItem);
      return items;
    }

    return [commitDialogItem];
  }

  if (!hasChanges && hasBranch && openPr !== null) {
    const items: BottegaGitOverflowItem[] = [];
    if (isAhead && !isBehind && repoPrWorkflow?.onMergeRemote) {
      items.push({
        id: "merge-remote-pr",
        label: resolve(msg`Merge remote #${{ number: openPr.number }}`),
        disabled: isBusy,
        icon: "merge",
        kind: "merge_remote_pr",
      });
    }
    if (repoPrWorkflow?.onOpenPr) {
      items.push({
        id: "open-pr",
        label: resolve(msg`Open #${{ number: openPr.number }}`),
        disabled: false,
        icon: "pr",
        separatorBefore: items.length > 0,
        kind: "open_pr",
      });
    }
    if (items.length > 0) {
      return items;
    }
  }

  return buildMenuItems(effectiveStatus, isBusy, hasPrimaryRemote, resolve, {
    pullRequestsEnabled,
  }).map((item) => ({
    id: item.id,
    label: item.label,
    disabled: item.disabled,
    disabledReason: getMenuActionDisabledReason(
      { item, gitStatus: effectiveStatus, isBusy, hasPrimaryRemote },
      resolve,
    ),
    icon: item.icon,
    kind:
      item.dialogAction === "commit"
        ? "open_commit_dialog"
        : item.dialogAction === "push"
          ? "run_stacked"
          : "run_stacked",
    ...(item.dialogAction === "push"
      ? { action: "push" as const }
      : item.dialogAction === "create_pr"
        ? { action: "create_pr" as const }
        : {}),
    legacyItem: item,
  }));
}

export function hasUsableBottegaGitMenuContent(input: {
  readonly overflowItems: ReadonlyArray<BottegaGitOverflowItem>;
  readonly canWriteSourceControl: boolean;
  readonly canPublishRepository: boolean;
  readonly hasNotice: boolean;
}): boolean {
  const hasPrOnlyItem = input.overflowItems.some(
    (item) => !item.disabled && (item.kind === "open_pr" || item.kind === "merge_remote_pr"),
  );
  if (hasPrOnlyItem) return true;
  const writeGatedItems: GitActionMenuItem[] = input.overflowItems
    .filter((item) => item.kind !== "open_pr" && item.kind !== "merge_remote_pr")
    .map(
      (item) =>
        item.legacyItem ?? {
          id: "commit",
          label: item.label,
          disabled: item.disabled,
          icon: "commit",
          kind: "open_dialog",
          dialogAction: "commit",
        },
    );
  return hasUsableGitMenuContent({
    menuItems: writeGatedItems,
    canWriteSourceControl: input.canWriteSourceControl,
    canPublishRepository: input.canPublishRepository,
    hasNotice: input.hasNotice,
  });
}
