/**
 * [INPUT]: Available Git actions and the checkout's existing commands and dialogs.
 * [OUTPUT]: Branch actions with full-width fallbacks and anchored publishing confirmations.
 * [POS]: Local Git controls for one checkout in thread details.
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
import { createContext, use, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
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
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";
import { resolveThreadGitActions, type ThreadGitAction } from "./threadDetailsGitPrActions";

const BranchActionsHost = createContext<HTMLDivElement | null>(null);

/** Keep tab order branch → actions → PRs → changes, without moving the live Git controller. */
export function ThreadDetailsCheckout({
  branch,
  tools,
  children,
}: {
  branch: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <>
      {branch || tools ? (
        <div className="flex min-w-0 items-center gap-0.5">
          {branch ? <div className="min-w-0 flex-1">{branch}</div> : null}
          {branch ? <div ref={setHost} className="shrink-0 empty:hidden" /> : null}
          {tools}
        </div>
      ) : null}
      <BranchActionsHost value={branch ? host : null}>{children}</BranchActionsHost>
    </>
  );
}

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
  inline,
  secondary,
  branch,
  disabled,
  canIsolate,
  initialMessage,
  run,
  commands,
}: {
  item: ThreadGitAction;
  inline: boolean;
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
  const trigger = (onClick?: () => void) => {
    const button = (
      <ThreadDetailsControl
        panel={inline}
        tone="muted"
        part="icon"
        disabled={disabled}
        aria-label={label}
        size="xs"
        variant={secondary ? "outline" : "default"}
        className={
          inline
            ? "pointer-coarse:size-8 sm:pointer-coarse:size-8"
            : cn(
                "min-h-7.5 min-w-0 pointer-coarse:min-h-11",
                secondary ? "min-w-[34%] max-w-full grow" : "max-w-full grow-[100]",
              )
        }
        onClick={onClick}
      />
    );
    return (
      <SharedTooltipTrigger
        label={label}
        disabled={!inline}
        render={onClick ? button : <PopoverTrigger render={button} />}
      >
        <Icon aria-hidden className="size-3.5" />
        {!inline ? <span className="truncate">{label}</span> : null}
      </SharedTooltipTrigger>
    );
  };
  if (action === "commit" || action === "pull" || action === "publish" || action === "retry") {
    return trigger(commands[action]);
  }
  if (!branch) return null;
  // Direct pushes to the default branch already have a dedicated confirmation.
  if (action === "push") return trigger(() => run({ action, expectedBranch: branch }));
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
      {trigger()}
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
  const host = use(BranchActionsHost);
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
  // Hints, failures and publishing a repository need their full text.
  const inline = host !== null && !!primary && !failure && !error && primary.action !== "publish";
  const buttons = primary && (
    <div
      role="group"
      aria-label={label}
      className={
        inline ? "flex items-center gap-0.5 pe-1" : "mx-2 mt-1.5 mb-1 flex min-w-0 flex-wrap gap-2"
      }
    >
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
              inline={inline}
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
  );
  return (
    <div className="min-w-0 empty:hidden">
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
            "flex min-h-7 items-center gap-2.5 px-2.5 py-1 text-xs text-muted-foreground",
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
      {inline ? createPortal(buttons, host) : buttons}
    </div>
  );
}
