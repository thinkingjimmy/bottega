/**
 * [INPUT]: Pending or waiting_turn_end project move proposal metadata, target candidates, preflight summary, and user action handlers.
 * [OUTPUT]: Pure interactive proposal card views (PendingProjectMoveProposalView and WaitingProjectMoveProposalView).
 * [POS]: Presentational layer for ProjectMoveProposalCard.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectMovePreflightResult } from "@t3tools/contracts/bottega";
import { part, plural, T, useGT } from "gt-react";
import { MonitorUpIcon } from "lucide-react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

import { formatMiB, type ProjectMoveTargetCandidate } from "./projectMove.logic";

export function WaitingProjectMoveProposalView({
  sourceLabel,
  targetLabel,
  canOperate,
  cancelling,
  onCancel,
}: {
  readonly sourceLabel: string;
  readonly targetLabel: string;
  readonly canOperate: boolean;
  readonly cancelling: boolean;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  return (
    <div
      data-v2-item-type="project_move_request"
      data-project-move-proposal-status="waiting_turn_end"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
    >
      <span className="min-w-0">
        <strong className="font-medium text-foreground">
          <T>Confirmed move · waiting for this reply to finish</T>
        </strong>
        {" · "}
        {sourceLabel} → {targetLabel}
      </span>
      {canOperate ? (
        <Button type="button" size="xs" variant="ghost" disabled={cancelling} onClick={onCancel}>
          {cancelling ? gt`Cancelling…` : gt`Cancel move`}
        </Button>
      ) : null}
    </div>
  );
}

export function PendingProjectMoveProposalView({
  projectTitle,
  sourceLabel,
  displayTargetLabel,
  targets,
  effectiveTargetId,
  selectedTarget,
  preflight,
  canOperate,
  submitting,
  error,
  onSelectTarget,
  onReviewChecklist,
  onDecline,
  onAccept,
}: {
  readonly projectTitle: string;
  readonly sourceLabel: string;
  readonly displayTargetLabel: string;
  readonly targets: ReadonlyArray<ProjectMoveTargetCandidate>;
  readonly effectiveTargetId: EnvironmentId | null;
  readonly selectedTarget: ProjectMoveTargetCandidate | null;
  readonly preflight: ProjectMovePreflightResult | null;
  readonly canOperate: boolean;
  readonly submitting: boolean;
  readonly error: string | null;
  readonly onSelectTarget: (targetId: EnvironmentId) => void;
  readonly onReviewChecklist: () => void;
  readonly onDecline: () => void;
  readonly onAccept: () => void;
}) {
  const gt = useGT();

  return (
    <section
      data-v2-item-type="project_move_request"
      data-project-move-proposal-status="pending"
      aria-label={gt`Move "${{ project: projectTitle }}" from ${{ source: sourceLabel }} to ${{ target: displayTargetLabel }}`}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-card p-4"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            <MonitorUpIcon className="size-3.5 shrink-0 text-icon-muted" aria-hidden />
            <span className="truncate">
              {gt`Move "${{ project: projectTitle }}" from ${{ source: sourceLabel }} to ${{ target: displayTargetLabel }}`}
            </span>
          </h3>
          <p className="text-xs text-muted-foreground">
            <T>Only runs after you click confirm below.</T>
          </p>
        </div>
        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {sourceLabel} → {displayTargetLabel}
        </span>
      </div>

      <Select
        value={effectiveTargetId}
        disabled={submitting || !canOperate || targets.length === 0}
        onValueChange={(value) => {
          if (value) onSelectTarget(value);
        }}
      >
        <SelectTrigger size="sm" aria-label={gt`Target computer`}>
          <SelectValue>
            {selectedTarget ? (
              <span className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <EnvironmentMachineIcon
                    aria-hidden
                    kind={selectedTarget.machine}
                    className="size-3.5 shrink-0"
                  />
                  <span className="truncate font-medium text-foreground">
                    {selectedTarget.label}{" "}
                    <span className="font-normal text-success">
                      {selectedTarget.isThisWindow ? gt`Online · this window` : gt`Online`}
                    </span>
                  </span>
                </span>
                {preflight ? (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {formatMiB(preflight.estimatedBytes)}
                  </span>
                ) : null}
              </span>
            ) : (
              gt`Choose a computer`
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false}>
          {targets.map((target) => (
            <SelectItem
              key={target.environmentId}
              value={target.environmentId}
              disabled={!target.selectable}
            >
              <span className="flex min-w-0 items-center gap-2">
                <EnvironmentMachineIcon
                  aria-hidden
                  kind={target.machine}
                  className="size-3.5 shrink-0"
                />
                <span className="truncate">
                  {target.selectable
                    ? target.label
                    : target.availability === "offline"
                      ? gt`${{ target: target.label }} (Offline)`
                      : target.availability === "disconnected"
                        ? gt`${{ target: target.label }} (Disconnected)`
                        : target.availability === "read_only"
                          ? gt`${{ target: target.label }} (Read-only)`
                          : gt`${{ target: target.label }} (Update needed)`}
                </span>
              </span>
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>

      <div className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
        <p>
          {preflight
            ? gt`Moves: Base tables, attachments, ${plural(
                { apps: preflight.publishedAppCount },
                {
                  one: part`${{ apps: preflight.publishedAppCount }} App`,
                  other: part`${{ apps: preflight.publishedAppCount }} Apps`,
                },
              )}, ${plural(
                { artifacts: preflight.openArtifactCount },
                {
                  one: part`${{ artifacts: preflight.openArtifactCount }} artifact`,
                  other: part`${{ artifacts: preflight.openArtifactCount }} artifacts`,
                },
              )}, and project files.`
            : gt`Moves: Base tables, attachments, Apps, project artifacts, and project files.`}
        </p>
        <p>
          {preflight && preflight.affectedScheduledTaskCount > 0
            ? gt`Stays / paused: past chats stay read-only on ${{ source: sourceLabel }}; ${plural(
                { count: preflight.affectedScheduledTaskCount },
                {
                  one: part`${{ count: preflight.affectedScheduledTaskCount }} task pauses`,
                  other: part`${{ count: preflight.affectedScheduledTaskCount }} tasks pause`,
                },
              )}; local environment files are skipped; shared config and scripts stay off until approved.`
            : gt`Stays / paused: past chats stay read-only on ${{ source: sourceLabel }}; local environment files are skipped; shared config and scripts stay off until approved.`}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : !canOperate ? (
        <p className="text-xs text-muted-foreground">
          <T>Only someone with write access on this computer can confirm or decline.</T>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" size="xs" variant="link" onClick={onReviewChecklist}>
          <T>Review full checklist</T>
        </Button>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost-muted"
            disabled={submitting || !canOperate}
            onClick={onDecline}
          >
            <T>Not now</T>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={submitting || !canOperate || selectedTarget === null}
            onClick={onAccept}
          >
            {submitting
              ? gt`Starting…`
              : selectedTarget
                ? gt`Move to ${{ target: selectedTarget.label }}`
                : gt`Move project`}
          </Button>
        </div>
      </div>
    </section>
  );
}
