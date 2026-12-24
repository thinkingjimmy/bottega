/**
 * [INPUT]: PR list filters, pagination, and the shared repository list empty states.
 * [OUTPUT]: PullRequestListEmptyState with project setup, search, and refresh actions.
 * [POS]: Empty list body of the Pull Requests App on web and desktop.
 * [PROTOCOL]: Update this header when making changes.
 */
import { graphemePrefix } from "@t3tools/shared/graphemes";
import { part, plural, T, useGT, Var } from "gt-react";
import { PlusIcon, SearchIcon } from "lucide-react";
import { RefreshIcon } from "~/components/ui/refresh-icon";

// bottega: Share the PR empty state with Issues.
import {
  RepositoryListEmptyState,
  RepositoryListNoResults,
} from "~/bottega/sourceControl/RepositoryListEmptyState";
import { openCommandPalette } from "../../commandPaletteBus";
import { Button } from "../ui/button";

export function PullRequestListEmptyState({
  query,
  filtered,
  searching,
  searchErrors,
  hasProjects,
  canLoadMore,
  loadingMore,
  refreshing,
  onClearQuery,
  onLoadMore,
  onRefresh,
}: {
  query: string;
  filtered: boolean;
  searching: boolean;
  searchErrors: ReadonlyArray<{ readonly message: string }>;
  hasProjects: boolean;
  canLoadMore: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  onClearQuery: () => void;
  onLoadMore: () => void;
  onRefresh: () => void;
}) {
  const gt = useGT();
  if (!hasProjects) {
    return (
      <RepositoryListEmptyState
        title={<T>No projects in this workspace</T>}
        description={<T>Add a project, and the pull requests from its repository appear here.</T>}
      >
        <Button size="sm" onClick={() => openCommandPalette({ open: "add-project" })}>
          <PlusIcon className="size-3.5" />
          <T>Add project</T>
        </Button>
      </RepositoryListEmptyState>
    );
  }

  if (!searching && query.length > 0 && searchErrors.length > 0) {
    const shownQuery = graphemePrefix(query, 40);
    const searchError = searchErrors[0]!;
    const otherErrorCount = searchErrors.length - 1;
    return (
      <RepositoryListEmptyState
        title={
          <T>
            Could not finish searching for “<Var>{shownQuery}</Var>”
          </T>
        }
        description={
          otherErrorCount === 0
            ? searchError.message
            : gt`${{ error: searchError.message }} ${plural(
                { count: otherErrorCount },
                {
                  one: part`${{ count: otherErrorCount }} more project could not be searched.`,
                  other: part`${{ count: otherErrorCount }} more projects could not be searched.`,
                },
              )}`
        }
      >
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={onClearQuery}>
            <SearchIcon className="size-3.5" />
            <T>Clear search</T>
          </Button>
          <Button size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}>
            <RefreshIcon size="sm" refreshing={refreshing} />
            {refreshing ? gt`Checking...` : gt`Check again`}
          </Button>
        </div>
      </RepositoryListEmptyState>
    );
  }

  return (
    <RepositoryListNoResults
      title={gt`No pull requests`}
      description={gt`Pull requests from every project in this workspace appear here.`}
      searchHint={
        <T>
          The hosts were searched for it. Try fewer words, or search by number, author or branch.
        </T>
      }
      query={query}
      filtered={filtered}
      searching={searching}
      refreshing={refreshing}
      onClearQuery={onClearQuery}
      onRefresh={onRefresh}
    >
      {canLoadMore ? (
        <Button size="sm" variant="outline" disabled={loadingMore} onClick={onLoadMore}>
          {loadingMore ? gt`Loading...` : gt`Load more pull requests`}
        </Button>
      ) : null}
    </RepositoryListNoResults>
  );
}
