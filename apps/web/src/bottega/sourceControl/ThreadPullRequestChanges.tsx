/**
 * [INPUT]: A pull request's file and line counts, environment, and optional reference.
 * [OUTPUT]: ThreadPullRequestChanges shows the totals and file categories in the same columns.
 * [POS]: Change statistics in the thread details pull request tooltip.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetail, PullRequestRef } from "@t3tools/contracts/pullRequest";
import { part as gtPart, plural, useGT } from "gt-react";
import { FileDiffIcon } from "lucide-react";

import { PullRequestChangeBreakdownRows } from "~/components/pullRequest/PullRequestChangeBreakdownStat";
import { PullRequestDiffStat } from "~/components/pullRequest/pullRequestPresentation";
import { useFormattingLocale } from "~/i18n/I18nProvider";

export function ThreadPullRequestChanges({
  environmentId,
  reference,
  detail,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef | null;
  detail: Pick<PullRequestDetail, "changedFiles" | "additions" | "deletions">;
}) {
  const gt = useGT();
  const formatCount = new Intl.NumberFormat(useFormattingLocale()).format;
  const { changedFiles, additions, deletions } = detail;
  return (
    <div className="flex min-w-0 items-start gap-2 text-foreground/75">
      <FileDiffIcon aria-hidden className="mt-0.5 size-3 shrink-0 stroke-muted-foreground" />
      <div className="grid min-w-0 grid-cols-[minmax(0,max-content)_max-content_max-content] items-baseline gap-x-2.5 gap-y-1 font-mono tabular-nums">
        <span className="min-w-0 font-sans font-medium">
          {gt`${plural(
            { count: changedFiles },
            {
              one: gtPart`${{ formatted: formatCount(changedFiles) }} file`,
              other: gtPart`${{ formatted: formatCount(changedFiles) }} files`,
            },
          )}`}
        </span>
        <PullRequestDiffStat
          formatCount={formatCount}
          additions={additions}
          deletions={deletions}
          className="contents text-right font-medium whitespace-nowrap"
        />
        {reference !== null && (additions > 0 || deletions > 0) ? (
          <PullRequestChangeBreakdownRows
            formatCount={formatCount}
            environmentId={environmentId}
            reference={reference}
            className="contents"
          />
        ) : null}
      </div>
    </div>
  );
}
