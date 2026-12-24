/**
 * [INPUT]: Available Git actions and the checkout's existing commands and dialogs.
 * [OUTPUT]: One or two labeled actions and an anchored confirmation for publishing commits.
 * [POS]: Local Git controls below the PR and working tree in thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  GitStackedAction,
  GitActionProgressEvent,
  GitActionProgressPhase,
} from "@t3tools/contracts/git";
import { T, useGT, useMessages } from "gt-react";
import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import {
  CircleCheckIcon,
  CloudDownloadIcon,
  CloudUploadIcon,
  GitBranchPlusIcon,
  GitCommitIcon,
  RotateCcwIcon,
} from "~/bottega/icons";
import { useState } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";
import { resolveThreadGitActions, type ThreadGitAction } from "./threadDetailsGitPrActions";

interface GitFailure {
  branch: string | null;
  phase: GitActionProgressPhase | null;
  reason: string;
  message: string;
}

export function useThreadGitActions(
  input: Omit<Parameters<typeof resolveThreadGitActions>[0], "failedPhase">,
) {
  const [failure, setFailure] = useState<GitFailure | null>(null);
  const status = input.gitStatus;
  const current = failure?.branch === status?.refName ? failure : null;
  const actions = resolveThreadGitActions(
    { ...input, failedPhase: current?.phase ?? null },
    useMessages(),
  );
  return {
    view: {
      actions,
      failure: current,
      branch: status?.refName ?? null,
      error: !!input.error,
      ahead: (status?.aheadCount ?? 0) > 0,
      behind: (status?.behindCount ?? 0) > 0,
    },
    clearFailure: () => setFailure(null),
    start(branch: string | null, message = "") {
      setFailure(null);
      let failed: Extract<GitActionProgressEvent, { kind: "action_failed" }> | undefined;
      return {
        onProgress(event: GitActionProgressEvent) {
          if (event.kind === "action_failed") failed = event;
        },
        createdBranch: () => failed?.createdBranch,
        fail(reason: string) {
          const phase = failed?.phase ?? null;
          setFailure({
            branch: failed?.createdBranch ?? branch,
            reason,
            phase,
            // A completed commit must not supply a message to a later, unrelated commit.
            message: phase === "branch" || phase === "commit" ? message : "",
          });
        },
      };
    },
  };
}

type GitCommand = (input: {
  action: GitStackedAction;
  expectedBranch: string;
  featureBranch?: boolean;
  commitMessage?: string;
}) => void;

const glyphs = {
  commit: GitCommitIcon,
  push: CloudUploadIcon,
  commit_push: CloudUploadIcon,
  commit_push_pr: PullRequestGlyph.create,
  create_pr: PullRequestGlyph.create,
  publish: CloudUploadIcon,
  pull: CloudDownloadIcon,
  retry: RotateCcwIcon,
};

function GitActionButton({
  item,
  secondary,
  branch,
  disabled,
  canIsolate,
  initialMessage,
  run,
  commands,
}: {
  item: ThreadGitAction;
  secondary: boolean;
  branch: string | null;
  disabled: boolean;
  canIsolate: boolean;
  initialMessage: string;
  run: GitCommand;
  commands: Record<"commit" | "publish" | "pull" | "retry", () => void>;
}) {
  const gt = useGT();
  const [message, setMessage] = useState(initialMessage);
  const [includePr, setIncludePr] = useState(true);
  const [isolate, setIsolate] = useState(false);
  const { action, label } = item;
  const Icon = item.featureBranch ? GitBranchPlusIcon : glyphs[action];
  const button = {
    disabled,
    size: "xs",
    variant: secondary ? "outline" : "default",
    className: cn(
      "min-h-7.5 min-w-0 pointer-coarse:min-h-11",
      secondary ? "min-w-[34%] max-w-full grow" : "max-w-full grow-[100]",
    ),
  } as const;
  const content = (
    <>
      <Icon aria-hidden className="size-3.5" />
      <span className="truncate">{label}</span>
    </>
  );
  if (action === "commit" || action === "pull" || action === "publish" || action === "retry") {
    return (
      <Button {...button} onClick={commands[action]}>
        {content}
      </Button>
    );
  }
  if (!branch) return null;
  // Direct pushes to the default branch already have a dedicated confirmation.
  if (action === "push")
    return (
      <Button {...button} onClick={() => run({ action, expectedBranch: branch })}>
        {content}
      </Button>
    );
  const withCommit = action !== "create_pr";
  const allowPushOnly = action === "commit_push_pr" && !item.featureBranch;
  const newBranch = item.featureBranch || (canIsolate && isolate);
  const submitLabel = newBranch ? gt`Create on new branch` : !includePr ? gt`Commit & push` : label;
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) {
          setIncludePr(true);
          setIsolate(false);
        }
      }}
    >
      <PopoverTrigger render={<Button {...button} />}>{content}</PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm" padding="compact">
        <PopoverTitle>{label}</PopoverTitle>
        <p className="mt-1 wrap-anywhere text-xs text-muted-foreground">
          {newBranch
            ? gt`Create a branch from ${{ branch }} and push it for review.`
            : action === "create_pr"
              ? gt`Send commits on ${{ branch }} for review.`
              : gt`Commit all changes and push ${{ branch }}.`}
        </p>
        {withCommit && (
          <Textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            aria-label={gt`Commit message (optional)`}
            placeholder={gt`Commit message (optional)`}
            rows={2}
            size="sm"
            className="mt-2 min-h-14"
          />
        )}
        {allowPushOnly && (
          <label className="mt-2 flex items-center gap-2 text-xs">
            <Checkbox checked={includePr} onCheckedChange={setIncludePr} />
            <T>Request review after pushing</T>
          </label>
        )}
        {canIsolate && (
          <label className="mt-2 flex items-center gap-2 text-xs">
            <Checkbox checked={isolate} onCheckedChange={setIsolate} />
            <T>Request review on a new branch</T>
          </label>
        )}
        <div className="mt-3 flex justify-end gap-1">
          <PopoverClose render={<Button size="xs" variant="ghost" />}>
            <T>Cancel</T>
          </PopoverClose>
          <PopoverClose
            render={
              <Button
                size="xs"
                disabled={disabled}
                onClick={() =>
                  run({
                    action: isolate ? "commit_push_pr" : includePr ? action : "commit_push",
                    expectedBranch: branch,
                    ...(newBranch ? { featureBranch: true } : {}),
                    ...(withCommit && message.trim() ? { commitMessage: message.trim() } : {}),
                  })
                }
              />
            }
          >
            {submitLabel}
          </PopoverClose>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function ThreadGitActions({
  actions,
  branch,
  label,
  busy,
  error,
  failure,
  behind,
  ahead,
  run,
  commands,
}: {
  actions: ReturnType<typeof resolveThreadGitActions>;
  branch: string | null;
  label: string;
  busy: boolean;
  error: boolean;
  failure: { reason: string; message: string } | null;
  behind: boolean;
  ahead: boolean;
  run: GitCommand;
  commands: Record<"publish" | "pull" | "retry", () => void> & {
    commit: (message: string) => void;
  };
}) {
  const gt = useGT();
  const { primary, secondary, hint } = actions;
  const HintIcon =
    error || behind
      ? TriangleAlertIcon
      : ahead
        ? CloudUploadIcon
        : primary?.action === "publish"
          ? CircleCheckIcon
          : InfoIcon;
  if (!primary && !hint && !failure) return null;
  return (
    <div role="group" aria-label={label} className="min-w-0">
      {failure && !error ? (
        <div className="flex min-h-8 items-center gap-2.5 px-2.5 text-xs text-destructive">
          <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{gt`Action failed`}</span>
          <Popover>
            <PopoverTrigger render={<Button variant="outline" size="xs" />}>
              {gt`View reason`}
            </PopoverTrigger>
            <PopoverPopup width="sm" padding="compact" align="end" side="top">
              <PopoverTitle>{gt`Action failed`}</PopoverTitle>
              <p className="mt-1 max-h-52 overflow-auto text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                {failure.reason}
              </p>
            </PopoverPopup>
          </Popover>
        </div>
      ) : null}
      {hint ? (
        <div
          role="status"
          className={cn(
            "flex min-h-8 items-center gap-2.5 px-2.5 py-1 text-xs text-muted-foreground",
            error && "text-destructive",
          )}
        >
          <HintIcon
            aria-hidden
            className={cn("size-4 shrink-0", behind && "text-warning-foreground")}
          />
          <span className="min-w-0 wrap-anywhere">{hint}</span>
        </div>
      ) : null}
      {primary && (
        <div className="mx-2 mt-1.5 mb-1 flex min-w-0 flex-wrap gap-2">
          {[primary, secondary].map(
            (item, i) =>
              item && (
                <GitActionButton
                  key={JSON.stringify([
                    branch,
                    item.action,
                    item.featureBranch,
                    item.label,
                    actions.canIsolate,
                  ])}
                  item={item}
                  initialMessage={failure?.message ?? ""}
                  secondary={i === 1}
                  branch={branch}
                  disabled={busy}
                  canIsolate={i === 0 && !!actions.canIsolate}
                  run={run}
                  commands={{ ...commands, commit: () => commands.commit(failure?.message ?? "") }}
                />
              ),
          )}
        </div>
      )}
    </div>
  );
}
