/**
 * [INPUT]: Target candidates, preflight summary, Step 2 blocker classification, live transfer status, and action callbacks.
 * [OUTPUT]: Pure interactive dialog views: ProjectMoveConfirmDialog (Step 1), ProjectMoveStep2Dialog (Step 2 No Git & blockers), and ProjectMoveProgressDialog (3-stage stepper & concurrent read-only progress).
 * [POS]: Presentational layer for ProjectMoveDialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  PROJECT_MOVE_MAX_ENTRIES,
  type ProjectMoveBlocker,
  type ProjectMovePreflightResult,
  type ProjectMoveStatus,
} from "@t3tools/contracts/bottega";
import { part, plural, T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  FolderOpenIcon,
  InfoIcon,
} from "lucide-react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import {
  formatMiB,
  mapProjectMovePhaseToStepper,
  summarizeSkippedItems,
  type ClassifiedPreflightStep2,
  type ProjectMoveTargetCandidate,
} from "./projectMove.logic";

function blockerCategoryLabel(
  code: ProjectMoveBlocker["code"],
  gt: ReturnType<typeof useGT>,
): string {
  switch (code) {
    case "external_tracked_folders":
      return gt`External folder`;
    case "nested_bottega_project":
      return gt`Nested project`;
    case "git_worktrees_present":
      return gt`worktree`;
    case "external_open_artifact":
      return gt`External artifact`;
    case "git_incomplete_operation":
      return gt`Unfinished Git action`;
    case "git_corrupt_repository":
      return gt`Git history issue`;
    case "unsafe_paths":
      return gt`Unsupported path`;
    case "case_collision":
      return gt`Conflicting file names`;
    default:
      return gt`Unsupported item`;
  }
}

function blockerFallbackDetail(
  code: ProjectMoveBlocker["code"],
  gt: ReturnType<typeof useGT>,
): string {
  switch (code) {
    case "external_tracked_folders":
      return gt`Remove linked folders outside the main project folder`;
    case "nested_bottega_project":
      return gt`Nested Bottega project folder found inside this project`;
    case "git_worktrees_present":
      return gt`Close or remove extra Git worktrees first`;
    case "external_open_artifact":
      return gt`Move referenced artifacts inside this project folder first`;
    case "git_incomplete_operation":
      return gt`Finish or cancel the in-progress merge or rebase first`;
    case "git_corrupt_repository":
      return gt`Check the repository's Git history before moving`;
    case "unsafe_paths":
      return gt`Rename paths with characters unsupported on another computer`;
    case "case_collision":
      return gt`Rename files that differ only by uppercase/lowercase letters`;
    default:
      return gt`Resolve this item on the original computer first`;
  }
}

export function ProjectMoveConfirmDialog({
  projectLabel,
  sourceLabel,
  targets,
  effectiveTargetId,
  selectedTarget,
  preflight,
  preflightLoading,
  detailsExpanded,
  submitting,
  errorMessage,
  onSelectTarget,
  onToggleDetails,
  onOpenConnect,
  onStartMove,
  onClose,
}: {
  readonly projectLabel: string;
  readonly sourceLabel: string;
  readonly targets: ReadonlyArray<ProjectMoveTargetCandidate>;
  readonly effectiveTargetId: EnvironmentId | null;
  readonly selectedTarget: ProjectMoveTargetCandidate | null;
  readonly preflight: ProjectMovePreflightResult | null;
  readonly preflightLoading: boolean;
  readonly detailsExpanded: boolean;
  readonly submitting: boolean;
  readonly errorMessage: string | null;
  readonly onSelectTarget: (targetId: EnvironmentId) => void;
  readonly onToggleDetails: () => void;
  readonly onOpenConnect: () => void;
  readonly onStartMove: (target: ProjectMoveTargetCandidate) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const skippedSummary = summarizeSkippedItems(preflight?.skippedItems ?? []);
  const hasAnyTargets = targets.length > 0;
  const hasSelectableTarget = targets.some((target) => target.selectable);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-[524px]" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            {gt`Move "${{ project: projectLabel }}" from ${{ source: sourceLabel }} to another computer`}
          </DialogTitle>
          <DialogDescription>
            {gt`The ${{ source: sourceLabel }} copy will become read-only.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {!hasAnyTargets ? (
            <div className="flex flex-col gap-1.5 py-1">
              <p className="text-sm font-medium text-foreground">
                <T>No other computers connected yet</T>
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <T>
                  Open Bottega on another computer and sign in with the same account. It will appear
                  here automatically.
                </T>
              </p>
            </div>
          ) : (
            <>
              <RadioGroup
                aria-label={gt`Computer to move project to`}
                value={effectiveTargetId ?? ""}
                disabled={submitting}
                onValueChange={(value) => onSelectTarget(value as EnvironmentId)}
              >
                {targets.map((target) => {
                  const statusLabel =
                    target.availability === "ready"
                      ? target.isThisWindow
                        ? gt`Online · this window`
                        : gt`Online`
                      : target.availability === "offline"
                        ? gt`Offline`
                        : target.availability === "read_only"
                          ? gt`Read-only`
                          : target.availability === "disconnected"
                            ? gt`Disconnected`
                            : gt`Update needed`;

                  const reason =
                    target.availability === "offline"
                      ? gt`Currently offline. Turn it on and connect to move here.`
                      : target.availability === "read_only"
                        ? target.readOnlyBySourceLink
                          ? gt`${{ source: sourceLabel }} only has read-only access to this computer.`
                          : gt`This connection only has read-only access to this computer.`
                        : target.availability === "disconnected"
                          ? gt`You turned off this connection. Reconnect manually in Connect settings.`
                          : target.availability === "unsupported_version"
                            ? gt`Bottega on this computer is too old to receive projects.`
                            : null;

                  return (
                    <label
                      key={target.environmentId}
                      className={cn(
                        "flex items-start gap-2.5 text-sm",
                        target.selectable ? "cursor-pointer" : "cursor-default opacity-60",
                      )}
                    >
                      <Radio
                        className="mt-0.5"
                        value={target.environmentId}
                        disabled={!target.selectable}
                      />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <EnvironmentMachineIcon
                            kind={target.machine}
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="truncate font-medium text-foreground">
                            {target.label}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 text-xs font-normal",
                              target.availability === "ready"
                                ? "text-success"
                                : "text-muted-foreground",
                            )}
                          >
                            {statusLabel}
                          </span>
                        </span>
                        {reason ? (
                          <span className="text-xs text-muted-foreground">
                            {reason}
                            {target.availability === "disconnected" ? (
                              <>
                                {" "}
                                <button
                                  type="button"
                                  className="cursor-pointer underline underline-offset-2 hover:text-foreground"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    onOpenConnect();
                                  }}
                                >
                                  <T>Open Connect settings</T>
                                </button>
                              </>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </RadioGroup>

              {selectedTarget ? (
                <div className="flex flex-col gap-2 border-t border-border pt-3.5 text-xs leading-relaxed text-muted-foreground">
                  {preflightLoading && !preflight ? (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Spinner size="sm" />
                      {gt`Checking transfer details for ${{ target: selectedTarget.label }}…`}
                    </p>
                  ) : (
                    <>
                      {preflight?.sameTitleOnTarget ? (
                        <p>
                          ·{" "}
                          {gt`${{ target: selectedTarget.label }} already has "${{ project: projectLabel }}". This project will appear as "${{ project: projectLabel }} (from ${{ source: sourceLabel }})" without replacing the existing one.`}
                        </p>
                      ) : null}
                      <p>
                        ·{" "}
                        {preflight && preflight.affectedScheduledTaskCount > 0
                          ? gt`Past chats stay read-only on ${{ source: sourceLabel }}; ${plural(
                              { count: preflight.affectedScheduledTaskCount },
                              {
                                one: part`${{ count: preflight.affectedScheduledTaskCount }} scheduled task pauses`,
                                other: part`${{ count: preflight.affectedScheduledTaskCount }} scheduled tasks pause`,
                              },
                            )}.`
                          : gt`Past chats stay read-only on ${{ source: sourceLabel }}.`}
                      </p>
                      {preflight?.sameRepositoryOnTarget ? (
                        <p>
                          ·{" "}
                          {gt`${{ target: selectedTarget.label }} already has a checkout of this repository. Moving the project creates a separate copy without merging code. To continue a chat there, use Move conversation instead.`}
                        </p>
                      ) : null}

                      {preflight ? (
                        <div className="flex flex-col gap-2 pt-0.5">
                          <button
                            type="button"
                            aria-expanded={detailsExpanded}
                            onClick={onToggleDetails}
                            className="inline-flex w-fit cursor-pointer items-center gap-1 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <span>
                              {detailsExpanded
                                ? gt`Hide details`
                                : skippedSummary.localConfigPaths.length > 0
                                  ? gt`Details (${{ size: formatMiB(preflight.estimatedBytes) }} · ${plural(
                                      { count: skippedSummary.localConfigPaths.length },
                                      {
                                        one: part`${{ count: skippedSummary.localConfigPaths.length }} local file skipped`,
                                        other: part`${{ count: skippedSummary.localConfigPaths.length }} local files skipped`,
                                      },
                                    )})`
                                  : gt`Details (${{ size: formatMiB(preflight.estimatedBytes) }})`}
                            </span>
                            {detailsExpanded ? (
                              <ChevronUpIcon className="size-3.5" aria-hidden />
                            ) : (
                              <ChevronDownIcon className="size-3.5" aria-hidden />
                            )}
                          </button>

                          {detailsExpanded ? (
                            <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                              <p>
                                <strong className="font-medium text-foreground">
                                  <T>Moves:</T>
                                </strong>{" "}
                                {gt`All Base tables and data, attachments, ${plural(
                                  { apps: preflight.publishedAppCount },
                                  {
                                    one: part`${{ apps: preflight.publishedAppCount }} published App`,
                                    other: part`${{ apps: preflight.publishedAppCount }} published Apps`,
                                  },
                                )}, ${plural(
                                  { artifacts: preflight.openArtifactCount },
                                  {
                                    one: part`${{ artifacts: preflight.openArtifactCount }} project artifact`,
                                    other: part`${{ artifacts: preflight.openArtifactCount }} project artifacts`,
                                  },
                                )}, and project files.`}
                                {preflight.openArtifactExternalDependencyNotice
                                  ? ` ${gt`Artifacts that rely on local connectors or external design systems will need setup on ${{ target: selectedTarget.label }}.`}`
                                  : ""}
                              </p>
                              <p>
                                <strong className="font-medium text-foreground">
                                  <T>Paused / stays:</T>
                                </strong>{" "}
                                {gt`Past chats (read-only), permissions, model selections, device and MCP settings stay on ${{ source: sourceLabel }}.`}
                                {preflight.disabledScriptCount > 0 ||
                                preflight.hadAutoPull ||
                                preflight.sharedAgentConfigPaths.length > 0
                                  ? ` ${gt`Project scripts, auto-pull, and shared repository config stay off until approved on ${{ target: selectedTarget.label }}.`}`
                                  : ""}
                                {preflight.hasGit
                                  ? ` ${gt`File filtering only applies to working files and does not rewrite Git history.`}`
                                  : ""}
                              </p>
                              {skippedSummary.localConfigPaths.length > 0 ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <strong className="font-medium text-foreground">
                                    <T>Skipped:</T>
                                  </strong>
                                  {skippedSummary.localConfigPaths.map((item) => (
                                    <span
                                      key={item.path}
                                      className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-foreground/85"
                                    >
                                      {item.path}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                              {skippedSummary.hasAppEnvWarning ? (
                                <p>
                                  {gt`Skipped environment files inside an App stay on ${{ source: sourceLabel }} and may need to be set up again on ${{ target: selectedTarget.label }}.`}
                                </p>
                              ) : null}
                              {skippedSummary.cacheDirectoryCount > 0 ? (
                                <p>
                                  <T>Dependency and build cache folders are excluded.</T>
                                </p>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </>
          )}

          {errorMessage ? (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter className="sm:justify-end">
          {!hasAnyTargets || !hasSelectableTarget ? (
            <Button size="sm" onClick={onOpenConnect}>
              <T>Open Connect settings</T>
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={submitting || selectedTarget === null || (preflightLoading && !preflight)}
              onClick={() => {
                if (selectedTarget) onStartMove(selectedTarget);
              }}
            >
              {submitting
                ? gt`Starting…`
                : selectedTarget
                  ? gt`Move to ${{ target: selectedTarget.label }}`
                  : gt`Choose a computer`}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function ProjectMoveStep2Dialog({
  projectTitle,
  sourceLabel,
  target,
  preflight,
  step2,
  gitChoice,
  onGitChoiceChange,
  activeThreads,
  canOpenFolder,
  submitting,
  actionError,
  onBack,
  onClose,
  onOpenFolder,
  onOpenConnect,
  onOpenThread,
  onRecheck,
  onConfirmStripGit,
}: {
  readonly projectTitle: string;
  readonly sourceLabel: string;
  readonly target: ProjectMoveTargetCandidate;
  readonly preflight: ProjectMovePreflightResult | null;
  readonly step2: ClassifiedPreflightStep2;
  readonly gitChoice: "install" | "strip";
  readonly onGitChoiceChange: (choice: "install" | "strip") => void;
  readonly activeThreads: ReadonlyArray<{ readonly id: ThreadId; readonly title: string }>;
  readonly canOpenFolder: boolean;
  readonly submitting: boolean;
  readonly actionError: string | null;
  readonly onBack: () => void;
  readonly onClose: () => void;
  readonly onOpenFolder: () => void;
  readonly onOpenConnect: () => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onRecheck: () => void;
  readonly onConfirmStripGit: () => void;
}) {
  const gt = useGT();

  let title: string;
  let description: string;
  let showOpenFolder = false;

  if (step2.kind === "gitless") {
    title = gt`${{ target: target.label }} does not have Git installed`;
    description = gt`"${{ project: projectTitle }}" has local commit history that cannot move directly without Git.`;
  } else if (step2.kind === "too_large") {
    const limitBytes = step2.blockers[0]?.limitBytes ?? preflight?.maxBytes ?? 200 * 1024 * 1024;
    const actualBytes = step2.blockers[0]?.actualBytes ?? preflight?.estimatedBytes ?? 0;
    const overBytes = Math.max(0, actualBytes - limitBytes);
    title = gt`"${{ project: projectTitle }}" exceeds ${{ limit: formatMiB(limitBytes) }}`;
    description = gt`Currently ${{ actual: formatMiB(actualBytes) }} (caches excluded). Free at least ${{ over: formatMiB(overBytes) }} first.`;
    showOpenFolder = canOpenFolder;
  } else if (step2.kind === "too_many_entries") {
    const actualCount = step2.blockers[0]?.count ?? preflight?.entryCount ?? 0;
    title = gt`"${{ project: projectTitle }}" has too many files`;
    description = gt`Currently ${{ count: actualCount.toLocaleString() }} files and folders (limit ${{ limit: PROJECT_MOVE_MAX_ENTRIES.toLocaleString() }}). Remove unnecessary items on ${{ source: sourceLabel }} first.`;
    showOpenFolder = canOpenFolder;
  } else if (step2.kind === "missing_database") {
    title = gt`Cannot move "${{ project: projectTitle }}"`;
    description = gt`The project data file is missing on ${{ source: sourceLabel }}. Transfer stopped.`;
    showOpenFolder = canOpenFolder;
  } else if (step2.kind === "active_threads") {
    title = gt`A conversation is running`;
    description = gt`Wait for it to finish or stop it before moving "${{ project: projectTitle }}".`;
  } else if (step2.kind === "structure") {
    title = gt`Unsupported items found`;
    description = gt`Only single-folder projects are supported. Resolve these items on ${{ source: sourceLabel }}:`;
    showOpenFolder = canOpenFolder;
  } else if (step2.kind === "source_unavailable") {
    const primaryCode = step2.blockers[0]?.code;
    if (primaryCode === "workspace_not_found") {
      title = gt`Project folder not found on ${{ source: sourceLabel }}`;
      description = gt`The folder for "${{ project: projectTitle }}" is missing or unmounted on ${{ source: sourceLabel }}. Restore access to the folder, then check again.`;
    } else if (primaryCode === "already_moved_out") {
      title = gt`"${{ project: projectTitle }}" already moved`;
      description = gt`This project on ${{ source: sourceLabel }} is already read-only because it moved to another computer.`;
    } else if (primaryCode === "move_in_progress") {
      title = gt`Move already in progress`;
      description = gt`"${{ project: projectTitle }}" is already being moved from ${{ source: sourceLabel }}.`;
    } else {
      title = gt`Cannot move "${{ project: projectTitle }}"`;
      description = gt`Personal spaces without a project folder cannot be moved as a project.`;
    }
  } else {
    title = gt`Cannot move to ${{ target: target.label }} right now`;
    description =
      step2.blockers[0]?.code === "target_read_only"
        ? gt`${{ source: sourceLabel }} only has read-only access to ${{ target: target.label }}.`
        : step2.blockers[0]?.code === "target_disconnected" ||
            step2.blockers[0]?.code === "target_permission_denied"
          ? gt`You turned off this connection. Reconnect manually in Connect settings.`
          : step2.blockers[0]?.code === "target_unsupported_version"
            ? gt`Bottega on ${{ target: target.label }} is too old to receive projects.`
            : step2.blockers[0]?.code === "target_insufficient_space"
              ? gt`${{ target: target.label }} does not have enough free disk space for this project.`
              : gt`Currently offline. Turn it on and connect to move here.`;
  }

  const limitBytes = step2.blockers[0]?.limitBytes ?? preflight?.maxBytes ?? 200 * 1024 * 1024;
  const actualBytes = step2.blockers[0]?.actualBytes ?? preflight?.estimatedBytes ?? 0;
  const overBytes = Math.max(0, actualBytes - limitBytes);
  const limitPercent =
    actualBytes > 0 ? Math.min(100, Math.round((limitBytes / actualBytes) * 100)) : 100;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-[524px]" showCloseButton>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {step2.kind === "gitless" ? (
            <RadioGroup
              aria-label={gt`Choose how to handle Git history`}
              value={gitChoice}
              disabled={submitting}
              onValueChange={(value) => {
                if (value === "install" || value === "strip") onGitChoiceChange(value);
              }}
            >
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <Radio className="mt-0.5" value="install" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-foreground">
                    {gt`Install Git on ${{ target: target.label }} first (recommended)`}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <T>Keep local commit history after installing Git.</T>
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <Radio className="mt-0.5" value="strip" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium text-foreground">
                    <T>Continue without commit history (strip .git/)</T>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {gt`Moves all tables, attachments, Apps, and files; ${{ source: sourceLabel }} keeps full history.`}
                  </span>
                </span>
              </label>
            </RadioGroup>
          ) : null}

          {step2.kind === "too_large" ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5 tabular-nums">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    {formatMiB(actualBytes)}{" "}
                    <span className="font-normal text-muted-foreground">
                      / {formatMiB(limitBytes)}
                    </span>
                  </span>
                  <span className="text-destructive">
                    {gt`${{ over: formatMiB(overBytes) }} over`}
                  </span>
                </div>
                <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="bg-foreground" style={{ width: `${limitPercent}%` }} />
                  <div className="flex-1 bg-destructive" />
                </div>
              </div>
              {preflight && preflight.largestEntries.length > 0 ? (
                <ul className="flex flex-col gap-2 text-xs tabular-nums">
                  {preflight.largestEntries.slice(0, 5).map((entry, index) => (
                    <li key={entry.path} className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate font-mono text-foreground/90">
                        {entry.path}
                      </span>
                      <span
                        className={cn(
                          "shrink-0",
                          index === 0 ? "font-medium text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {formatMiB(entry.sizeBytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {step2.kind === "missing_database" ? (
            <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
              <li>
                · <T>Check if cloud sync set this folder to online-only</T>
              </li>
              <li>
                · <T>Restore the project data file from backup if needed</T>
              </li>
              <li>· {gt`Confirm Base opens on ${{ source: sourceLabel }}, then try again`}</li>
            </ul>
          ) : null}

          {step2.kind === "active_threads" ? (
            <div className="flex flex-col gap-2">
              {activeThreads.length > 0 ? (
                activeThreads.map((thread) => (
                  <div
                    key={thread.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden />
                      <span className="truncate font-medium text-foreground">
                        {thread.title || gt`Running conversation`}
                      </span>
                    </span>
                    <Button size="xs" variant="outline" onClick={() => onOpenThread(thread.id)}>
                      <T>Open chat</T>
                    </Button>
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">
                  <T>Stop the running conversation in this project, then check again.</T>
                </p>
              )}
            </div>
          ) : null}

          {step2.kind === "structure" ? (
            <ul className="flex flex-col gap-2.5 text-xs">
              {step2.blockers.flatMap((blocker) => {
                const category = blockerCategoryLabel(blocker.code, gt);
                const paths =
                  blocker.paths && blocker.paths.length > 0
                    ? blocker.paths
                    : [blockerFallbackDetail(blocker.code, gt)];
                return paths.map((entryPath) => (
                  <li
                    key={`${blocker.code}:${entryPath}`}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <strong className="shrink-0 font-medium text-foreground">{category}</strong>
                    <span className="min-w-0 truncate font-mono text-muted-foreground">
                      {entryPath}
                    </span>
                  </li>
                ));
              })}
            </ul>
          ) : null}

          {actionError ? (
            <p role="alert" className="text-xs text-destructive">
              {actionError}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter className="sm:justify-between">
          <Button type="button" size="sm" variant="outline" disabled={submitting} onClick={onBack}>
            <ArrowLeftIcon className="size-3.5" aria-hidden />
            <T>Back</T>
          </Button>
          <div className="flex items-center gap-2">
            {showOpenFolder ? (
              <Button type="button" size="sm" variant="ghost" onClick={onOpenFolder}>
                <FolderOpenIcon className="size-3.5" aria-hidden />
                <T>Open folder</T>
              </Button>
            ) : null}
            {step2.kind === "gitless" ? (
              gitChoice === "strip" ? (
                <Button size="sm" disabled={submitting} onClick={onConfirmStripGit}>
                  {submitting
                    ? gt`Starting…`
                    : gt`Move without history to ${{ target: target.label }}`}
                </Button>
              ) : (
                <Button size="sm" onClick={onClose}>
                  <T>Got it</T>
                </Button>
              )
            ) : step2.requiresConnectSettings ? (
              <>
                <Button size="sm" variant="outline" disabled={submitting} onClick={onRecheck}>
                  <T>Check again</T>
                </Button>
                <Button size="sm" onClick={onOpenConnect}>
                  <T>Open Connect settings</T>
                </Button>
              </>
            ) : (
              <Button size="sm" disabled={submitting} onClick={onRecheck}>
                {submitting ? gt`Checking…` : gt`Check again`}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function ProjectMoveProgressDialog({
  move,
  sourceLabel,
  concurrentReadOnly,
  cancelling,
  actionError,
  onCancel,
  onClose,
}: {
  readonly move: ProjectMoveStatus;
  readonly sourceLabel: string;
  readonly concurrentReadOnly: boolean;
  readonly cancelling: boolean;
  readonly actionError: string | null;
  readonly onCancel: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const stepper = mapProjectMovePhaseToStepper(move);

  const steps = [
    {
      title: gt`Checking data and preparing snapshot`,
      description: gt`Waiting for in-flight saves and pausing edits, tasks, and auto-pull on ${{ source: sourceLabel }}.`,
      rightLabel: gt`Preparing…`,
    },
    {
      title: gt`Sending to ${{ target: move.targetLabel }}`,
      description: gt`Sent between your computers · never stored on Bottega servers.`,
      rightLabel:
        stepper.totalBytes > 0
          ? `${formatMiB(stepper.uploadedBytes)} / ${formatMiB(stepper.totalBytes)} · ${stepper.percent}%`
          : `${stepper.percent}%`,
    },
    {
      title: gt`Verifying files and opening project`,
      description: gt`Verifying tables, attachments, Apps, and artifacts on ${{ target: move.targetLabel }} before opening automatically.`,
      rightLabel: move.phase === "cancelling" ? gt`Cancelling…` : gt`Verifying…`,
    },
  ] as const;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-[496px]" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            {gt`Moving "${{ project: move.projectTitle }}" to ${{ target: move.targetLabel }}`}
          </DialogTitle>
          <DialogDescription>
            {gt`From ${{ source: sourceLabel }} to ${{ target: move.targetLabel }} · Opens automatically once verified.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {concurrentReadOnly ? (
            <div className="flex items-start gap-2 border-b border-border pb-2.5 text-xs text-muted-foreground">
              <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {gt`A transfer from ${{ source: sourceLabel }} to ${{ target: move.targetLabel }} is already running. Showing live progress only.`}
              </span>
            </div>
          ) : null}

          <ol className="flex flex-col" aria-label={gt`Transfer progress`}>
            {steps.map((item, index) => {
              const done = index < stepper.activeIndex;
              const active = index === stepper.activeIndex;
              const hasNext = index < steps.length - 1;
              return (
                <li
                  key={item.title}
                  data-move-step-index={index}
                  data-move-step-state={done ? "done" : active ? "active" : "pending"}
                  className="flex items-stretch gap-3"
                >
                  <div className="flex w-5 shrink-0 flex-col items-center">
                    <span
                      className={cn(
                        "inline-flex size-5 items-center justify-center rounded-full border text-3xs font-semibold",
                        done
                          ? "border-success bg-success text-white"
                          : active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border text-muted-foreground",
                      )}
                    >
                      {done ? <CheckIcon className="size-3" aria-hidden /> : index + 1}
                    </span>
                    {hasNext ? (
                      <span
                        aria-hidden
                        className={cn(
                          "my-1 min-h-4 w-px flex-1",
                          done ? "bg-success" : "bg-border",
                        )}
                      />
                    ) : null}
                  </div>
                  <div
                    className={cn(
                      "flex min-w-0 flex-1 flex-col gap-1.5",
                      hasNext ? (active ? "pb-4" : "pb-3.5") : "pb-0.5",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={cn(
                          "text-sm",
                          active
                            ? "font-semibold text-foreground"
                            : done
                              ? "font-medium text-foreground"
                              : "font-medium text-muted-foreground",
                        )}
                      >
                        {item.title}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-xs tabular-nums",
                          done ? "text-success" : "text-muted-foreground",
                        )}
                      >
                        {done ? gt`Done` : active ? item.rightLabel : null}
                      </span>
                    </div>
                    {active ? (
                      <div className="flex flex-col gap-1.5">
                        <div
                          role="progressbar"
                          aria-valuenow={stepper.percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-1.5 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className="h-full rounded-full bg-foreground transition-[width] duration-200"
                            style={{ width: `${stepper.percent}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground">{item.description}</span>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>

          {actionError ? (
            <p role="alert" className="text-xs text-destructive">
              {actionError}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter className="sm:justify-end">
          {concurrentReadOnly ? (
            <Button size="sm" variant="outline" onClick={onClose}>
              <T>Close</T>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={cancelling || move.phase === "finalizing"}
              onClick={onCancel}
            >
              {cancelling ? gt`Cancelling…` : gt`Cancel`}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
