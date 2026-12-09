/**
 * [INPUT]: Branch diff totals, comparison base label, breakdown tooltip data, and open-diff callback.
 * [OUTPUT]: Two-line borderless Changes row so large diff counts never truncate the comparison base.
 * [POS]: Bottega's redesigned working-tree Changes row inside GitActionsControl.
 * [PROTOCOL]: Update this header when making changes.
 */
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import type { PullRequestChangeBreakdown } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { FileDiffIcon } from "lucide-react";
import { useId } from "react";

import { ChangeBreakdownGrid } from "~/components/pullRequest/ChangeBreakdownGrid";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

export function ThreadDetailsChangesRow({
  changesBaseLabel,
  changesTotals,
  changesBreakdown,
  onOpenChanges,
}: {
  readonly changesBaseLabel: string | null;
  readonly changesTotals: { readonly insertions: number; readonly deletions: number };
  readonly changesBreakdown: PullRequestChangeBreakdown | null;
  readonly onOpenChanges?: (() => void) | undefined;
}) {
  const gt = useGT();
  const labelId = useId();
  const baseId = useId();
  const countsId = useId();
  const hasCounts = changesTotals.insertions > 0 || changesTotals.deletions > 0;
  const showSecondLine = changesBaseLabel !== null || onOpenChanges !== undefined;
  const labelledBy = [labelId, changesBaseLabel ? baseId : null, countsId]
    .filter(Boolean)
    .join(" ");

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ThreadDetailsControl
            type="button"
            variant="ghost"
            size="sm"
            part="row"
            multiline={showSecondLine}
            aria-labelledby={labelledBy}
            disabled={!onOpenChanges}
            onClick={onOpenChanges}
          />
        }
      >
        <span className="flex w-full min-w-0 flex-col gap-0.5">
          <span className="flex w-full min-w-0 items-center gap-2.5">
            <FileDiffIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
            <span id={labelId} className="shrink-0">
              <T>Changes</T>
            </span>
            <span
              id={countsId}
              className="ms-auto flex shrink-0 items-baseline gap-2 ps-2 font-mono text-xs tabular-nums"
            >
              <span
                className={
                  changesTotals.insertions
                    ? "text-diff-addition-foreground"
                    : "text-muted-foreground"
                }
              >
                +{formatDiffCount(changesTotals.insertions)}
              </span>
              <span
                className={
                  changesTotals.deletions
                    ? "text-diff-deletion-foreground"
                    : "text-muted-foreground"
                }
              >
                -{formatDiffCount(changesTotals.deletions)}
              </span>
            </span>
          </span>
          {showSecondLine ? (
            <span className="flex w-full min-w-0 items-center justify-between gap-2 ps-6.5 text-2xs font-normal text-muted-foreground">
              {changesBaseLabel ? (
                <SharedTooltipTrigger
                  render={<span className="pointer-events-auto min-w-0 truncate" />}
                  label={changesBaseLabel}
                  className="max-w-96 break-words"
                >
                  <span id={baseId}>{changesBaseLabel}</span>
                </SharedTooltipTrigger>
              ) : (
                <span aria-hidden />
              )}
              {onOpenChanges ? <span className="shrink-0">{gt`View diff`}</span> : null}
            </span>
          ) : null}
        </span>
      </TooltipTrigger>
      {changesBreakdown && hasCounts ? (
        // Base UI fixes the popup width on open; remeasure when the breakdown changes.
        <TooltipPopup key={JSON.stringify(changesBreakdown)} side="bottom">
          <ChangeBreakdownGrid
            breakdown={changesBreakdown}
            total={{ additions: changesTotals.insertions, deletions: changesTotals.deletions }}
          />
        </TooltipPopup>
      ) : null}
    </Tooltip>
  );
}
