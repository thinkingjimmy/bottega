/**
 * [INPUT]: Paired provider limits, the display preference, and account popover triggers.
 * [OUTPUT]: A sortable desktop comparison of five-hour and weekly limits.
 * [POS]: Compact subscription view in the Usage settings Limits tab.
 * [PROTOCOL]: Update this header when making changes.
 */
import { type LimitPoolWindow, usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";
import { formatDuration, formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowUpIcon,
  CalendarDaysIcon,
  ChevronsUpDownIcon,
  RotateCwIcon,
  TicketIcon,
  TimerIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { nextPoolReset } from "~/components/chat/ThreadDetailsUsage.logic";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import type { usePaceMark } from "~/components/usage/UsageLimits";
import { type LimitPeriod, type LimitRow, sortUsageLimits } from "./usageLimitsTable.logic";

export function UsageLimitMeter({
  percent,
  color,
  paceMark,
}: {
  readonly percent: number;
  readonly color: string | undefined;
  readonly paceMark: ReturnType<typeof usePaceMark>[1];
}) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2"
    >
      <span
        className="absolute inset-0 overflow-hidden rounded-sm bg-foreground/7 dark:bg-foreground/15"
        style={paceMark?.gap}
      >
        <span
          className="block h-full rounded-sm bg-foreground/60 [--limit-tint:12%] dark:bg-foreground/85 dark:[--limit-tint:26%]"
          style={{
            width: `${percent}%`,
            backgroundColor: color
              ? `color-mix(in srgb, ${color}, white var(--limit-tint))`
              : undefined,
          }}
        />
      </span>
      {paceMark ? (
        <span
          className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
          style={paceMark.tick}
        />
      ) : null}
    </span>
  );
}

function ResetCredits({ row }: { readonly row: LimitRow }) {
  const gt = useGT();
  const accounts = new Set(
    [...(row.session?.members ?? []), ...(row.weekly?.members ?? [])].map(({ account }) => account),
  );
  let count = 0;
  for (const account of accounts) count += account.limits.resetCredits?.availableCount ?? 0;
  if (!count) return null;
  const label = gt`${plural(
    { count },
    {
      one: part`${{ count }} reset credit banked`,
      other: part`${{ count }} reset credits banked`,
    },
  )}`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="inline-flex h-5 items-center gap-1 rounded-sm bg-muted px-1.5 text-xs font-medium tabular-nums"
        />
      }
    >
      <TicketIcon aria-hidden className="size-3.5" />
      {count}
    </SharedTooltipTrigger>
  );
}

function ProviderCell({ row, links }: { readonly row: LimitRow; readonly links: ReactNode }) {
  const label = providerClients.get(row.driver)?.label ?? String(row.driver);
  return (
    <th scope="row" className="px-3 py-1 text-start font-normal @3xl/limits:px-5">
      <div className="flex items-center gap-2.5">
        <ProviderInstanceIcon
          driverKind={row.driver}
          displayName={label}
          indicatorBackground="var(--background)"
          className="size-5 shrink-0"
          iconClassName="size-5 text-foreground"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 text-sm font-medium">
            <span className="wrap-anywhere">{label}</span>
            <ResetCredits row={row} />
            {links}
          </div>
          {row.model ? (
            <div className="text-xs leading-4.5 wrap-anywhere text-muted-foreground">
              {row.model === "Claude and GPT" ? <T>Claude and GPT</T> : row.model}
            </div>
          ) : null}
        </div>
      </div>
    </th>
  );
}

function ResetTime({ limit, now }: { readonly limit: LimitPoolWindow; readonly now: number }) {
  const m = useMessages();
  if (limit.members.length > 1) {
    const next = nextPoolReset(limit, now);
    return next ? (
      <span className="tabular-nums">
        <T context="usage limit refill">
          <span className="font-medium text-foreground">
            ↻ +<Var>{next.restoresPercent}</Var>%
          </span>{" "}
          in <Var>{formatDuration(next.at - now, m)}</Var>
        </T>
      </span>
    ) : null;
  }
  const member = limit.members[0];
  const reset = member && formatResetsIn(member.window, now, m);
  return reset ? (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      <RotateCwIcon aria-hidden className="size-3.5 shrink-0" />
      {reset}
    </span>
  ) : null;
}

const periods = ["session", "weekly"] as const;

export function UsageLimitsTable({
  rows,
  now,
  showUsed,
  renderBar,
  renderLinks,
}: {
  readonly rows: readonly LimitRow[];
  readonly now: number;
  readonly showUsed: boolean;
  readonly renderBar: (limit: LimitPoolWindow, driver: LimitRow["driver"]) => ReactNode;
  readonly renderLinks: (driver: LimitRow["driver"]) => ReactNode;
}) {
  const [sort, setSort] = useState<LimitPeriod | null>(null);
  const gt = useGT();
  if (!rows.length) return null;
  const sorted = sortUsageLimits(rows, sort, showUsed);
  const hasPace = rows.some((row) => row.session?.pace != null || row.weekly?.pace != null);
  return (
    <div className="@container/limits min-w-0 space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-160 table-fixed border-collapse text-xs">
          <thead className="bg-sidebar">
            <tr>
              <th
                scope="col"
                className="w-[27.27%] px-3 text-start font-medium text-muted-foreground @3xl/limits:px-5"
              >
                <T>Provider and model</T>
              </th>
              {periods.map((period) => {
                const Icon = period === "session" ? TimerIcon : CalendarDaysIcon;
                const SortIcon = sort === period ? ArrowUpIcon : ChevronsUpDownIcon;
                return (
                  <th
                    key={period}
                    scope="col"
                    aria-sort={sort === period ? "ascending" : undefined}
                  >
                    <button
                      type="button"
                      className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-sm font-medium text-foreground/85 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @3xl/limits:px-5"
                      onClick={() => setSort(sort === period ? null : period)}
                    >
                      <Icon aria-hidden className="size-4 text-muted-foreground" />
                      {period === "session" ? gt`5-hour limit` : gt`Weekly limit`}
                      <SortIcon aria-hidden className="ms-auto size-3.5 text-muted-foreground" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.key} className="h-14 border-t hover:bg-muted/50">
                <ProviderCell
                  row={row}
                  links={
                    rows.find((item) => item.driver === row.driver) === row &&
                    renderLinks(row.driver)
                  }
                />
                {periods.map((period) => {
                  const limit = row[period];
                  return (
                    <td key={period} className="px-3 py-1 text-muted-foreground @3xl/limits:px-5">
                      {limit ? (
                        <>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-1">
                            <span className="inline-flex items-baseline gap-1.5">
                              <span className="font-mono text-base leading-5.5 font-medium tracking-tight text-foreground tabular-nums">
                                {usageLimitDisplayPercent(limit.remainingPercent, showUsed)}%
                              </span>
                              {showUsed ? (
                                <T context="consumed usage percentage">used</T>
                              ) : (
                                <T context="remaining usage percentage">left</T>
                              )}
                            </span>
                            <ResetTime limit={limit} now={now} />
                          </div>
                          {renderBar(limit, row.driver)}
                        </>
                      ) : (
                        <div className="text-center">
                          <T>Not provided</T>
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasPace ? (
        <div className="flex items-center gap-2 px-0.5 text-xs leading-4.5 text-muted-foreground">
          <span aria-hidden className="relative h-1.5 w-5.5 shrink-0 rounded-xs bg-foreground/10">
            <span className="block h-full w-2 rounded-xs bg-muted-foreground/65" />
            <span className="absolute top-1/2 left-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" />
          </span>
          {showUsed
            ? gt`The line shows how much you would have used at an even pace.`
            : gt`The line shows how much you would have left at an even pace.`}
        </div>
      ) : null}
    </div>
  );
}
