/**
 * [INPUT]: Thread context usage, a live provider's category counts, and the composer's compact action.
 * [OUTPUT]: ThreadContextWindow plus reusable context meter and bar, breakdown list, auto-compact note, and compact button.
 * [POS]: Shared context window renderer for the thread details card and the composer usage popover.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ProviderThreadId, ThreadId } from "@t3tools/contracts";
import { useGT, useLocale, useMessages } from "gt-react";
import { useId } from "react";
import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { formatContextWindowCompactionMessage } from "~/components/chat/compaction.logic";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { formatContextWindowTokens as tokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useEnvironmentQuery } from "~/state/query";
import {
  contextBreakdownRows,
  contextCategoryColor,
  contextCategoryLabel,
} from "./contextBreakdown";

export type ThreadCompaction = Pick<ThreadContextDetails, "onCompact" | "isCompacting">;

export interface ThreadContextDetails {
  readonly providerThreadId: ProviderThreadId;
  readonly revision: string;
  readonly onCompact: (() => void) | null;
  readonly isCompacting: boolean;
}

type ResolvedContextBreakdown = NonNullable<ReturnType<typeof contextBreakdownRows>>;

export function useThreadContextMetrics({
  usage,
  details,
  environmentId,
  threadId,
  enabled = true,
}: {
  readonly usage: ContextWindowSnapshot | null;
  readonly details: ThreadContextDetails | null;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly enabled?: boolean;
}) {
  const query = useEnvironmentQuery(
    enabled && usage && details && threadId
      ? orchestrationEnvironment.contextBreakdown({
          environmentId,
          input: {
            threadId,
            providerThreadId: details.providerThreadId,
            revision: details.revision,
          },
        })
      : null,
  );
  const breakdown =
    usage && query.isSuccess && query.data ? contextBreakdownRows(query.data, usage) : null;
  const used = breakdown?.usedTokens ?? usage?.usedTokens ?? 0;
  const max = breakdown?.maxTokens ?? usage?.maxTokens ?? null;
  const fill = max !== null && max > 0 ? Math.min(100, (used / max) * 100) : null;
  const threshold = breakdown
    ? breakdown.autoCompactThreshold
    : (usage?.autoCompactThreshold ?? null);
  return { breakdown, used, max, fill, threshold };
}

function ContextWindowMeter({
  used,
  max,
  fill,
  breakdown,
  className,
}: {
  readonly used: number;
  readonly max: number | null;
  readonly fill: number | null;
  readonly breakdown: ResolvedContextBreakdown | null;
  readonly className?: string;
}) {
  const gt = useGT();
  const label =
    fill !== null
      ? gt`${{ used: Math.round(fill) }}% used`
      : gt`${{ usedTokens: tokens(used) }} tokens used`;
  return (
    <span className={cn("flex flex-col gap-1.5 px-2.5 py-1.5", className)}>
      <span className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
        <span className="font-medium text-foreground">{label}</span>
        {max != null && max > 0 ? (
          <span className="text-muted-foreground">
            {tokens(used)} / {tokens(max)}
          </span>
        ) : null}
      </span>
      <ContextWindowBar used={used} fill={fill} breakdown={breakdown} label={label} />
    </span>
  );
}

/** The fill bar alone, colored by category when the provider reports them. */
export function ContextWindowBar({
  used,
  fill,
  breakdown,
  label,
}: {
  readonly used: number;
  readonly fill: number | null;
  readonly breakdown: ResolvedContextBreakdown | null;
  readonly label: string;
}) {
  const gt = useGT();
  const title = gt`Context window`;
  const usedRows = breakdown?.categories.filter((row) => row.kind === "used") ?? [];
  const usedScale = Math.max(
    used,
    usedRows.reduce((sum, row) => sum + row.tokens, 0),
    1,
  );
  return (
    <span
      role="progressbar"
      aria-label={title}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fill === null ? undefined : Math.round(fill)}
      aria-valuetext={label}
      className="flex h-1 w-full overflow-hidden rounded-full bg-muted-foreground/15"
    >
      {fill !== null && (
        <span
          className="flex h-full shrink-0 overflow-hidden bg-muted-foreground/75"
          style={{ width: `${fill}%` }}
        >
          {usedRows.map((row) => (
            <span
              key={row.id ?? row.label}
              className={cn("h-full shrink-0", contextCategoryColor(row))}
              style={{ width: `${(row.tokens / usedScale) * 100}%` }}
            />
          ))}
        </span>
      )}
      {breakdown?.categories
        .filter((row) => row.kind === "buffer")
        .map((row) => (
          <span
            key={row.id ?? row.label}
            className={contextCategoryColor(row)}
            style={{ width: `${(row.tokens / breakdown.maxTokens) * 100}%` }}
          />
        ))}
    </span>
  );
}

export function ContextBreakdownList({
  breakdown,
}: {
  readonly breakdown: ResolvedContextBreakdown;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  return (
    <>
      <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-2.5 gap-y-1.5 text-xs tabular-nums">
        {breakdown.categories.map((row) => (
          <li
            key={row.id ?? row.label}
            className="col-span-full grid grid-cols-subgrid items-baseline"
          >
            <span className="flex min-w-0 items-baseline gap-2">
              <span
                aria-hidden
                className={cn("size-2 shrink-0 self-center rounded-xs", contextCategoryColor(row))}
              />
              <span className="min-w-0 text-muted-foreground">{contextCategoryLabel(row, m)}</span>
            </span>
            <span className="text-end text-muted-foreground">{tokens(row.tokens)}</span>
            <span className="text-end">
              {row.kind === "deferred"
                ? "–"
                : (row.tokens / breakdown.maxTokens).toLocaleString(locale, {
                    style: "percent",
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}
            </span>
          </li>
        ))}
      </ul>
      {((breakdown.mcpToolCount ?? 0) > 0 || (breakdown.memoryFileCount ?? 0) > 0) && (
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 border-t border-border/60 pt-2 text-xs text-muted-foreground tabular-nums">
          {breakdown.mcpToolCount ? (
            <>
              <dt>{gt`MCP tools`}</dt>
              <dd className="text-end">{breakdown.mcpToolCount}</dd>
            </>
          ) : null}
          {breakdown.memoryFileCount ? (
            <>
              <dt>{gt`Memory files`}</dt>
              <dd className="text-end">{breakdown.memoryFileCount}</dd>
            </>
          ) : null}
        </dl>
      )}
    </>
  );
}

function ContextAutoCompactNote({
  threshold,
  used,
  className,
}: {
  readonly threshold: number;
  readonly used: number;
  readonly className?: string;
}) {
  const gt = useGT();
  return (
    <span className={cn("text-2xs text-muted-foreground tabular-nums", className)}>
      {gt`${{ tokens: tokens(Math.max(0, threshold - used)) }} until auto-compact`}
    </span>
  );
}

function CompactSessionButton({
  details,
  onAfterCompact,
}: {
  readonly details: ThreadContextDetails;
  readonly onAfterCompact?: () => void;
}) {
  const gt = useGT();
  return (
    <Button
      size="xs"
      variant="secondary"
      disabled={!details.onCompact}
      onClick={() => {
        if (!details.onCompact) return;
        details.onCompact();
        onAfterCompact?.();
      }}
    >
      {details.isCompacting ? gt`Compacting…` : gt`Compact session`}
    </Button>
  );
}

export function ThreadContextWindow({
  usage,
  details,
  expanded,
  onToggle,
  environmentId,
  threadId,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly details: ThreadContextDetails | null;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const detailsId = useId();
  const { breakdown, used, max, fill, threshold } = useThreadContextMetrics({
    usage,
    details,
    environmentId,
    threadId,
  });
  const label =
    fill !== null
      ? gt`${{ used: Math.round(fill) }}% used`
      : gt`${{ usedTokens: tokens(used) }} tokens used`;
  const title = gt`Context window`;
  const exact =
    max && max > 0
      ? gt`${{ used: used.toLocaleString(locale) }} of ${{ max: max.toLocaleString(locale) }} tokens`
      : label;
  const summary = <ContextWindowMeter used={used} max={max} fill={fill} breakdown={breakdown} />;
  return (
    <ThreadDetailsSection headingId={`${detailsId}-heading`} title={title} showHeading={false}>
      <div className="text-xs">
        <Tooltip>
          <TooltipTrigger
            render={
              breakdown ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailsId : undefined}
                  aria-label={gt`${{ label: title }}: ${{ value: label }}`}
                  className="w-full cursor-pointer rounded-lg text-start outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={onToggle}
                />
              ) : (
                <div />
              )
            }
          >
            {summary}
          </TooltipTrigger>
          <TooltipPopup side="left" sideOffset={16}>
            <div className="flex flex-col gap-0.5">
              <span>{title}</span>
              <span>{exact}</span>
              {threshold ? <span>{formatContextWindowCompactionMessage(threshold, m)}</span> : null}
            </div>
          </TooltipPopup>
        </Tooltip>
        {expanded && breakdown && details && (
          <div id={detailsId} data-thread-context-breakdown className="px-2.5 pt-2">
            <ContextBreakdownList breakdown={breakdown} />
            <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-border/60 pt-2">
              {threshold ? (
                <ContextAutoCompactNote
                  threshold={threshold}
                  used={used}
                  className="min-w-0 flex-1 truncate"
                />
              ) : null}
              <CompactSessionButton details={details} />
            </div>
          </div>
        )}
      </div>
    </ThreadDetailsSection>
  );
}
