/**
 * [INPUT]: The current checkout, requested Git action, and lazy commit suggestion.
 * [OUTPUT]: A checked-out feature branch and any prepared commit message.
 * [POS]: Shared checkout path for a new commit and review of an existing local commit.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  GitManagerError,
  type GitManagerServiceError,
  type GitRunStackedActionInput,
} from "@t3tools/contracts/git";
import {
  resolveAutoFeatureBranchName,
  sanitizeBranchFragment,
  sanitizeFeatureBranchName,
} from "@t3tools/shared/git";
import * as Effect from "effect/Effect";
import type { GitStatusDetails, GitVcsDriver } from "../vcs/GitVcsDriver.ts";

export interface CommitAndBranchSuggestion {
  subject: string;
  body: string;
  branch?: string | undefined;
  commitMessage: string;
}

export const createFeatureBranch = Effect.fn("GitManager.createFeatureBranch")(function* ({
  gitCore,
  input,
  initialStatus,
  recordCheckout,
  beforeCheckout,
  commitSuggestion,
}: {
  gitCore: GitVcsDriver["Service"];
  input: GitRunStackedActionInput;
  initialStatus: GitStatusDetails;
  recordCheckout: (branch: string) => Effect.Effect<void>;
  beforeCheckout: Effect.Effect<void, GitManagerServiceError>;
  commitSuggestion: Effect.Effect<CommitAndBranchSuggestion | null, GitManagerServiceError>;
}) {
  const { cwd } = input;
  const { branch } = initialStatus;
  const fromCommittedHead = input.action === "create_pr";
  if (
    fromCommittedHead &&
    (!initialStatus.branch ||
      !input.expectedBranch ||
      initialStatus.hasWorkingTreeChanges ||
      initialStatus.aheadCount < 1 ||
      initialStatus.behindCount > 0)
  ) {
    return yield* new GitManagerError({
      operation: "runStackedAction",
      cwd: input.cwd,
      detail:
        "Creating a review branch requires a clean checkout with unpushed commits and no incoming commits.",
    });
  }

  // A detached checkout is identified by its commit; an unborn one has neither.
  const readStartPoint = Effect.fn("GitManager.readStartPoint")(function* (
    checkedOutBranch: string | null,
  ) {
    const headCommit = yield* gitCore.resolveCommit({ cwd, revision: "HEAD" }).pipe(
      Effect.map((resolved): string | null => resolved.commitSha),
      Effect.orElseSucceed(() => null),
    );
    if (headCommit === null) return null;
    // Pin a review of existing work to the exact commit through checkout.
    return checkedOutBranch !== null && !fromCommittedHead
      ? `refs/heads/${checkedOutBranch}`
      : headCommit;
  });
  const startPoint = yield* readStartPoint(branch);
  // Never stage or regenerate changes for a review of existing commits.
  const suggestion = fromCommittedHead ? undefined : yield* commitSuggestion;
  // A clean review branch still needs a valid HEAD.
  if (!suggestion && !(fromCommittedHead && startPoint)) {
    return yield* new GitManagerError({
      operation: "runFeatureBranchStep",
      cwd,
      detail: "Cannot create a feature branch because there are no changes to commit.",
    });
  }

  // Stable, unique default without a text generation call.
  const preferredBranch = suggestion
    ? (suggestion.branch ??
      sanitizeFeatureBranchName(sanitizeBranchFragment(suggestion.subject).replaceAll("/", "-")))
    : `review-${startPoint?.slice(0, 8)}`;
  const existingBranchNames = yield* gitCore.listLocalBranchNames(cwd);
  const resolvedBranch = resolveAutoFeatureBranchName(
    startPoint === null && branch !== null ? [...existingBranchNames, branch] : existingBranchNames,
    preferredBranch,
  );

  yield* beforeCheckout;
  // Another checkout can switch HEAD while the branch name is generated.
  // Never carry a later edit onto a branch meant to contain only existing commits.
  const local = fromCommittedHead
    ? yield* gitCore.statusDetailsLocal(cwd, {
        includeDivergence: false,
        includeBranchChanges: false,
      })
    : null;
  if (local?.hasWorkingTreeChanges) {
    return yield* new GitManagerError({
      operation: "runFeatureBranchStep",
      cwd,
      detail: "Creating a review branch requires a clean checkout. Nothing was changed.",
    });
  }
  const checkedOutBranch = local ? local.branch : yield* gitCore.readCurrentBranch(cwd);
  if (checkedOutBranch !== branch || (yield* readStartPoint(checkedOutBranch)) !== startPoint) {
    return yield* new GitManagerError({
      operation: "runFeatureBranchStep",
      cwd,
      detail: `${branch ?? "The starting commit"} is no longer checked out at ${cwd}. Nothing was changed.`,
    });
  }
  if (startPoint !== null) {
    yield* gitCore.createRef({
      cwd,
      refName: resolvedBranch,
      startPoint,
    });
  }
  const checkout =
    startPoint === null
      ? gitCore
          .execute({
            operation: "GitManager.runFeatureBranchStep.unbornCheckout",
            cwd,
            args: ["checkout", "-b", resolvedBranch, "--"],
            timeoutMs: null,
          })
          .pipe(Effect.asVoid)
      : Effect.scoped(gitCore.switchRef({ cwd, refName: resolvedBranch })).pipe(Effect.asVoid);
  yield* checkout.pipe(
    Effect.tap(() => recordCheckout(resolvedBranch)),
    // A failing post-checkout hook can leave HEAD on the new branch.
    Effect.tapError(() =>
      gitCore.readCurrentBranch(cwd).pipe(
        Effect.flatMap((branch) =>
          branch === resolvedBranch ? recordCheckout(resolvedBranch) : Effect.void,
        ),
        Effect.ignore,
      ),
    ),
  );

  return {
    branchStep: { status: "created" as const, name: resolvedBranch },
    // No commit phase runs when the new branch starts at a local commit.
    resolvedCommitMessage: suggestion?.commitMessage,
    resolvedCommitSuggestion: suggestion ?? undefined,
  };
});
