/**
 * [INPUT]: PR list filters, pagination, and the shared repository list empty states.
 * [OUTPUT]: PullRequestListEmptyState with project setup, search, and refresh actions.
 * [POS]: Empty list body of the Pull Requests App on web and desktop.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";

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

  return (
    <RepositoryListNoResults
      title={gt("No pull requests")}
      description={gt("Pull requests from every project in this workspace appear here.")}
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
          {loadingMore ? gt("Loading...") : gt("Load more pull requests")}
        </Button>
      ) : null}
    </RepositoryListNoResults>
  );
}
