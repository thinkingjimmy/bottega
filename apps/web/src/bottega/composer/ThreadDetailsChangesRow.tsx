/**
 * [INPUT]: Thread, comparison scope, diff totals, base label, file breakdown and open-diff callback.
 * [OUTPUT]: Single-line borderless Changes row with diff counts, trailing chevron, and breakdown tooltip.
 * [POS]: Bottega's redesigned working-tree Changes row inside GitActionsControl.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestChangeBreakdown } from "@t3tools/contracts/pullRequest";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, FileDiffIcon } from "~/bottega/icons";
import { useId } from "react";

import { ChangeBreakdownGrid } from "~/components/pullRequest/ChangeBreakdownGrid";
import { useDiffTotalFormat } from "~/components/chat/DiffStatLabel";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useDiffPanelStore } from "~/diffPanelStore";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";

export function ThreadDetailsChangesRow({
  threadRef,
  scope,
  changesBaseLabel,
  changesTotals,
  changesBreakdown,
  onOpenChanges,
}: {
  readonly threadRef: ScopedThreadRef | null;
  readonly scope: "unstaged" | "branch";
  readonly changesBaseLabel: string | null;
  readonly changesTotals: { readonly insertions: number; readonly deletions: number };
  readonly changesBreakdown: PullRequestChangeBreakdown | null;
  readonly onOpenChanges?: (() => void) | undefined;
}) {
  const gt = useGT();
  const formatCount = new Intl.NumberFormat(useFormattingLocale()).format;
  const formatDiffTotal = useDiffTotalFormat();
  const labelId = useId();
  const baseId = useId();
  const countsId = useId();
  const hasCounts = changesTotals.insertions > 0 || changesTotals.deletions > 0;
  const hasTooltip = changesBaseLabel !== null || (changesBreakdown !== null && hasCounts);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ThreadDetailsControl
            type="button"
            variant="ghost"
            size="sm"
            part="row"
            data-code-row=""
            aria-labelledby={
              changesBaseLabel ? `${labelId} ${baseId} ${countsId}` : `${labelId} ${countsId}`
            }
            disabled={!onOpenChanges}
            onClick={() => {
              // Opening the panel first selects the repository and resets its default scope.
              onOpenChanges?.();
              if (threadRef) useDiffPanelStore.getState().selectGitScope(threadRef, scope);
            }}
            className="group/changes-row"
          />
        }
      >
        <FileDiffIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        <span
          id={labelId}
          data-code-row-title=""
          className={cn("shrink-0", THREAD_DETAILS_PANEL_LABEL_CLASS)}
        >
          <T>Changes</T>
        </span>
        {changesBaseLabel ? (
          <span id={baseId} className="sr-only">
            {changesBaseLabel}
          </span>
        ) : null}
        <span
          id={countsId}
          role="group"
          aria-label={gt`${{ additions: changesTotals.insertions }} additions, ${{ deletions: changesTotals.deletions }} deletions`}
          className="ms-auto flex shrink-0 items-baseline gap-2 ps-2 font-mono text-xs tabular-nums"
        >
          <span
            aria-hidden="true"
            className={
              changesTotals.insertions ? "text-diff-addition-foreground" : "text-muted-foreground"
            }
          >
            +{formatDiffTotal(changesTotals.insertions)}
          </span>
          <span
            aria-hidden="true"
            className={
              changesTotals.deletions ? "text-diff-deletion-foreground" : "text-muted-foreground"
            }
          >
            -{formatDiffTotal(changesTotals.deletions)}
          </span>
        </span>
        {onOpenChanges ? (
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ease-out group-hover/changes-row:translate-x-0.5 motion-reduce:transition-none rtl:rotate-180"
          />
        ) : null}
      </TooltipTrigger>
      {hasTooltip ? (
        // Base UI fixes the popup width on open; remeasure when the breakdown changes.
        <TooltipPopup
          key={`${changesBaseLabel ?? ""}:${JSON.stringify(changesBreakdown)}`}
          side="bottom"
        >
          <div className="flex flex-col gap-1.5">
            {changesBaseLabel ? (
              <span dir="ltr" className="text-xs text-muted-foreground">
                {changesBaseLabel}
              </span>
            ) : null}
            {changesBreakdown && hasCounts ? (
              <ChangeBreakdownGrid
                breakdown={changesBreakdown}
                total={{ additions: changesTotals.insertions, deletions: changesTotals.deletions }}
                formatCount={formatCount}
              />
            ) : null}
          </div>
        </TooltipPopup>
      ) : null}
    </Tooltip>
  );
}
