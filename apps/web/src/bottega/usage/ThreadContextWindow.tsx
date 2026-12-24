/**
 * [INPUT]: Thread context usage, a live provider's category counts, and the composer's compact action.
 * [OUTPUT]: useThreadContextMetrics (including input/cached/output token counts), the context bar and the breakdown list.
 * [POS]: Context window pieces shared by the composer usage popover and thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ProviderThreadId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT, useLocale, useMessages } from "gt-react";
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
  const inputTokens = usage?.inputTokens ?? null;
  const cachedInputTokens = usage?.cachedInputTokens ?? null;
  const outputTokens = usage?.outputTokens ?? null;
  return { breakdown, used, max, fill, threshold, inputTokens, cachedInputTokens, outputTokens };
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
            <span className="text-end text-muted-foreground">{tokens(row.tokens, locale)}</span>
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
