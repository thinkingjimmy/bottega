/**
 * [INPUT]: Empty state primitives, translated list copy, and list actions.
 * [OUTPUT]: RepositoryListEmptyState and RepositoryListNoResults for PR and Issue lists.
 * [POS]: Shared empty list presentation for the web and desktop developer Apps.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT, Var } from "gt-react";
import { SearchIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PullRequestListGhost } from "~/components/pullRequest/PullRequestGhosts";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { RefreshIcon } from "~/components/ui/refresh-icon";

const queryGraphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function shortQuery(query: string): string {
  if (query.length <= 48) return query;
  // Cut between grapheme clusters so a flag or joined emoji is never left half drawn.
  let shown = "";
  for (const { segment } of queryGraphemes.segment(query)) {
    if (shown.length + segment.length > 48) break;
    shown += segment;
  }
  return `${shown.trimEnd()}…`;
}

export function RepositoryListEmptyState({
  title,
  description,
  children,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <Empty>
      <svg
        aria-hidden
        viewBox="0 0 120 72"
        className="h-20 w-32 text-muted-foreground/60"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10 58h100" className="text-muted-foreground/30" stroke="currentColor" />
        <circle cx="10" cy="58" r="5" fill="currentColor" fillOpacity={0.25} />
        <circle cx="110" cy="58" r="5" fill="currentColor" fillOpacity={0.25} />
        <path d="M30 58c0-18 8-26 24-26h4" />
        <path
          d="M90 58c0-18-8-26-24-26h-4"
          strokeDasharray="2 7"
          className="text-muted-foreground/50"
        />
        <circle cx="60" cy="32" r="4" className="text-muted-foreground/45" />
      </svg>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <div className="flex flex-wrap justify-center gap-2">{children}</div>}
    </Empty>
  );
}

export function RepositoryListNoResults({
  title,
  description,
  searchHint,
  query,
  filtered,
  searching,
  refreshing,
  onClearQuery,
  onRefresh,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly searchHint: ReactNode;
  readonly query: string;
  readonly filtered: boolean;
  readonly searching: boolean;
  readonly refreshing: boolean;
  readonly onClearQuery: () => void;
  readonly onRefresh: () => void;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const shownQuery = shortQuery(query);
  if (searching) {
    return (
      <PullRequestListGhost
        rows={5}
        caption={gt`Searching every host for “${{ query: shownQuery }}”`}
      />
    );
  }

  return (
    <RepositoryListEmptyState
      title={
        query ? (
          <T>
            Nothing matches “<Var>{shownQuery}</Var>”
          </T>
        ) : filtered ? (
          gt`Nothing under these filters`
        ) : (
          title
        )
      }
      description={
        query
          ? searchHint
          : filtered
            ? gt`Widen the state, involvement or project filter to see more.`
            : description
      }
    >
      {query ? (
        <Button size="sm" variant="outline" onClick={onClearQuery}>
          <SearchIcon className="size-3.5" />
          <T>Clear search</T>
        </Button>
      ) : (
        children
      )}
      <Button size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}>
        <RefreshIcon size="sm" refreshing={refreshing} />
        {refreshing ? gt`Checking...` : gt`Check again`}
      </Button>
    </RepositoryListEmptyState>
  );
}
