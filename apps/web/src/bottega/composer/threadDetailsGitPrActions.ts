/**
 * [INPUT]: Live Git status, the current branch's PR and checkout permissions.
 * [OUTPUT]: The primary Git action, an optional local alternative and a status hint.
 * [POS]: Only local work appears here. PR lifecycle actions belong to the PR row.
 * [PROTOCOL]: Update this header when making changes.
 */
import { changeRequestTerminologyFor } from "@t3tools/client-runtime/state/vcs";
import type { GitActionProgressPhase, GitStackedAction, VcsStatusResult } from "@t3tools/contracts";
import { mSource, msg, select, plural, part } from "gt-react";

import { changeRequestTermKind } from "~/components/pullRequest/changeRequestTerm";
import type { MessageResolver } from "~/i18n/messages";

export interface RepoPrWorkflow {
  readonly openPr: { readonly number: number } | null;
  readonly closedPr: { readonly number: number; readonly state: "merged" | "closed" } | null;
}

export interface ThreadGitAction {
  readonly action: GitStackedAction | "publish" | "pull" | "retry";
  readonly label: string;
  readonly featureBranch?: boolean;
}

interface ThreadGitActions {
  readonly primary?: ThreadGitAction;
  readonly secondary?: ThreadGitAction;
  readonly hint?: string;
  readonly canIsolate?: boolean;
}

export function resolveThreadGitActions(
  {
    gitStatus: status,
    repoPrWorkflow,
    canCreateFeatureBranch,
    pullRequestsEnabled,
    canWriteSourceControl,
    error,
    failedPhase,
  }: {
    readonly gitStatus: VcsStatusResult | null;
    readonly repoPrWorkflow: RepoPrWorkflow | null;
    readonly canCreateFeatureBranch: boolean;
    readonly pullRequestsEnabled: boolean;
    readonly canWriteSourceControl: boolean;
    readonly failedPhase?: GitActionProgressPhase | null;
    readonly error?: string | null;
  },
  resolve: MessageResolver = mSource,
): ThreadGitActions {
  if (error) return { hint: error, primary: { action: "retry", label: resolve(msg`Retry`) } };
  if (!status) return { hint: resolve(msg`Loading...`) };
  if (!canWriteSourceControl)
    return { hint: resolve(msg`This connection cannot change source control.`) };
  const {
    hasWorkingTreeChanges: dirty,
    refName: branch,
    aheadCount: ahead,
    behindCount: behind,
  } = status;
  const remote = status.hasUpstream || status.hasPrimaryRemote;
  const local = { action: "commit", label: resolve(msg`Commit locally`) } as const;
  const commitOnly = { action: "commit", label: resolve(msg`Commit only`) } as const;
  if (branch === null)
    return {
      hint: resolve(msg`Detached HEAD: check out a branch before pushing.`),
      ...(dirty ? { primary: commitOnly } : {}),
    };
  const pushOnly = { action: "push", label: resolve(msg`Push only`) } as const;
  if (failedPhase === "commit" && dirty)
    return { primary: { action: "commit", label: resolve(msg`Retry commit`) } };
  if (status.isUnbornHead) {
    if (!dirty) return { hint: resolve(msg`Add files to make your first commit.`) };
    return remote
      ? {
          primary: { action: "commit_push", label: resolve(msg`First commit & push`) },
          secondary: commitOnly,
        }
      : { primary: { action: "commit", label: resolve(msg`First commit`) } };
  }
  if (!remote)
    return dirty
      ? { primary: local }
      : {
          hint: resolve(msg`Committed locally`),
          primary: { action: "publish", label: resolve(msg`Publish repository`) },
        };
  if (behind > 0) {
    const hint =
      ahead > 0
        ? resolve(msg`Branch has diverged from upstream. Rebase/merge first.`)
        : resolve(
            msg`${plural(
              { count: behind },
              {
                one: part`${{ count: behind }} commit behind`,
                other: part`${{ count: behind }} commits behind`,
              },
            )}`,
          );
    if (dirty) return { hint, primary: local };
    return ahead > 0 ? { hint } : { hint, primary: { action: "pull", label: resolve(msg`Pull`) } };
  }
  // A workflow can dismiss a stale PR or close it before Git status catches up.
  const active = !pullRequestsEnabled
    ? null
    : repoPrWorkflow
      ? repoPrWorkflow.openPr
      : status.pr?.state === "open"
        ? status.pr
        : null;
  const closed =
    pullRequestsEnabled &&
    (repoPrWorkflow ? !!repoPrWorkflow.closedPr : status.pr !== null && status.pr.state !== "open");
  const term = changeRequestTermKind(changeRequestTerminologyFor(status));
  const delta =
    ahead > 0
      ? {
          hint: resolve(
            msg`${plural(
              { count: ahead },
              {
                one: part`${{ count: ahead }} commit to push`,
                other: part`${{ count: ahead }} commits to push`,
              },
            )}`,
          ),
        }
      : {};
  // A partial success should retry one remaining phase without repeating a commit.
  if (failedPhase === "push" && ahead > 0 && !dirty && !closed && !status.isDefaultRef)
    return { ...delta, primary: { action: "push", label: resolve(msg`Retry push`) } };
  if (
    failedPhase === "pr" &&
    !active &&
    !closed &&
    !dirty &&
    ahead === 0 &&
    !status.isDefaultRef &&
    pullRequestsEnabled &&
    status.hasUpstream
  ) {
    return {
      primary: {
        action: "create_pr",
        label: resolve(
          msg`Retry creating ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
        ),
      },
    };
  }
  if (active) {
    const number = active.number;
    if (dirty)
      return {
        ...delta,
        primary: { action: "commit_push", label: resolve(msg`Commit & push to #${{ number }}`) },
        secondary: commitOnly,
        canIsolate: canCreateFeatureBranch,
      };
    return ahead > 0
      ? { ...delta, primary: { action: "push", label: resolve(msg`Push to #${{ number }}`) } }
      : {};
  }
  if (!status.hasUpstream && status.isDefaultRef && !dirty && !ahead) {
    return { primary: { action: "push", label: resolve(msg`Push to ${{ branch }}`) } };
  }
  if ((dirty || ahead > 0) && pullRequestsEnabled && (status.isDefaultRef || closed)) {
    if (!canCreateFeatureBranch) {
      const hint = resolve(msg`This workspace cannot switch branches right now.`);
      return dirty ? { hint, primary: local } : { hint };
    }
    return {
      ...delta,
      primary: {
        action: dirty ? "commit_push_pr" : "create_pr",
        featureBranch: true,
        label: resolve(
          msg`Create ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })} on new branch`,
        ),
      },
      ...(dirty
        ? { secondary: commitOnly }
        : !closed
          ? { secondary: { action: "push", label: resolve(msg`Push to ${{ branch }}`) } }
          : {}),
    };
  }
  if (dirty)
    return {
      ...delta,
      primary: pullRequestsEnabled
        ? {
            action: "commit_push_pr",
            label: resolve(
              msg`Commit & create ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
            ),
          }
        : { action: "commit_push", label: resolve(msg`Commit & push`) },
      secondary: commitOnly,
    };
  if (ahead > 0)
    return pullRequestsEnabled
      ? {
          ...delta,
          primary: {
            action: "create_pr",
            label: resolve(
              msg`Push & create ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
            ),
          },
          secondary: pushOnly,
        }
      : {
          ...delta,
          primary: { action: "push", label: resolve(msg({ context: "verb, git action" })`Push`) },
        };
  if (closed) return {};
  if (
    pullRequestsEnabled &&
    !status.isDefaultRef &&
    status.hasUpstream &&
    (status.aheadOfDefaultCount ?? 0) > 0
  ) {
    return {
      primary: {
        action: "create_pr",
        label: resolve(
          msg`Create ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
        ),
      },
    };
  }
  if (!status.hasUpstream) return {};
  return { hint: resolve(msg`Up to date`) };
}
