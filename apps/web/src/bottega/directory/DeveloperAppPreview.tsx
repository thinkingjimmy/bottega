/**
 * [INPUT]: The developer App entry, shared preview frames, list and detail components, and example data.
 * [OUTPUT]: Read-only list and detail previews rendered in the App listing.
 * [POS]: The preview section of the PR and Issue listings.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { IssueState } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { FileDiffIcon, ListFilterIcon } from "lucide-react";
import { IssueStateGlyph } from "~/components/issue/issuePresentation";
import {
  PullRequestDetailHeaderBody,
  PullRequestDetailTabBar,
  PullRequestDetailTitleRow,
} from "~/components/pullRequest/PullRequestDetailLayout";
import { PullRequestSearchInput } from "~/components/pullRequest/PullRequestListFilters";
import {
  PULL_REQUEST_ROW_CLASS,
  PULL_REQUEST_ROW_NUMBER_CLASS,
  PullRequestRowGlyph,
  PullRequestRowLines,
} from "~/components/pullRequest/PullRequestListRow";
import {
  PullRequestActorLabel,
  PullRequestDiffStat,
  PullRequestLabelChip,
  PullRequestMetaLine,
} from "~/components/pullRequest/pullRequestPresentation";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { builtinEntries } from "./AppDirectory";
import { AppListingPreviews, AppPreviewFrame } from "./AppListing";
import type { DevEntry } from "./directorySettings";

const tones = {
  "pull-requests": {
    list: "bg-[#e8e5f9] text-[#242137] dark:bg-[#35304d] dark:text-[#f5f2ff]",
    detail: "bg-[#302647] text-[#f5f2ff] dark:bg-[#483961]",
  },
  issues: {
    list: "bg-[#dfefe9] text-[#193a33] dark:bg-[#243f3a] dark:text-[#eefaf5]",
    detail: "bg-[#193d37] text-[#eefaf5] dark:bg-[#305249]",
  },
};

const exampleAuthor = { login: "sam", name: "Sam", avatarUrl: null };
const exampleNumber = 38;

const ignoreInput = () => undefined;

function PullRequestCodePreview({ title }: { title: string }) {
  const gt = useGT();
  return (
    <>
      <PullRequestDetailHeaderBody
        title={
          <PullRequestDetailTitleRow>
            <span className="truncate text-base font-semibold">{title}</span>
          </PullRequestDetailTitleRow>
        }
        author={<PullRequestActorLabel actor={exampleAuthor} tooltip={false} />}
        updated={null}
        base={<code>main</code>}
        head={<code className="truncate">empty-list</code>}
        files={gt("{count, plural, one {{formatted} file} other {{formatted} files}}", {
          count: 1,
          formatted: "1",
        })}
        diffStat={<PullRequestDiffStat additions={1} deletions={1} className="font-mono" />}
      />
      <PullRequestDetailTabBar
        tabs={[
          { value: "summary", label: gt("Summary", { $context: "pull request tab" }) },
          { value: "timeline", label: gt("Timeline", { $context: "pull request tab" }) },
          { value: "code", label: gt("Code", { $context: "pull request tab" }) },
        ]}
        value="code"
        inert
      />
      <div className="mx-3 mb-3 overflow-hidden rounded-md border border-border font-mono text-xs">
        <div className="flex items-center gap-1.5 bg-muted px-2 py-1.5 text-muted-foreground">
          <FileDiffIcon aria-hidden className="size-3 shrink-0" />
          <span className="truncate">empty-state.tsx</span>
        </div>
        <div className="flex gap-2 bg-diff-deletion/15 px-2 py-1 text-diff-deletion-foreground">
          <span>−</span>
          <code className="truncate">{"<EmptyState />"}</code>
        </div>
        <div className="flex gap-2 bg-diff-addition/15 px-2 py-1 text-diff-addition-foreground">
          <span>+</span>
          <code className="truncate">{"<EmptyState action={createItem} />"}</code>
        </div>
      </div>
    </>
  );
}

function IssueDetailPreview({ title, state }: { title: string; state: IssueState }) {
  return (
    <div className="space-y-3 px-4 pt-3 pb-4">
      <PullRequestDetailTitleRow className="gap-2">
        <IssueStateGlyph state={state} />
        <span className={PULL_REQUEST_ROW_NUMBER_CLASS}>#{exampleNumber}</span>
        <span className="truncate text-xs text-muted-foreground">studio/ui</span>
      </PullRequestDetailTitleRow>
      <div className="flex min-w-0 flex-col gap-2">
        <h4 className="text-base font-semibold">{title}</h4>
        <PullRequestMetaLine className="text-xs text-muted-foreground">
          <PullRequestActorLabel actor={exampleAuthor} tooltip={false} />
          <span>{state.name}</span>
        </PullRequestMetaLine>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <T>Labels</T>
        <PullRequestLabelChip label={{ name: "ui", color: "785cbd" }} />
      </div>
      <div className="space-y-1.5 rounded-md border border-border px-3 py-2">
        <div className="text-xs font-medium text-muted-foreground">
          <T>Description</T>
        </div>
        <p className="text-sm">
          <T>Show what to do next when the list is empty.</T>
        </p>
      </div>
    </div>
  );
}

export function DeveloperAppPreview({ entry }: { entry: DevEntry }) {
  const gt = useGT();
  const isPullRequests = entry === "pull-requests";
  const title = gt("Improve the empty list");
  const openState = { category: "open", name: gt("Open", { $context: "issue state" }) } as const;
  const rows = [
    {
      number: exampleNumber,
      title,
      project: "Studio",
      prState: "open",
      isDraft: false,
      issueState: openState,
    },
    {
      number: 31,
      title: gt("Fix keyboard navigation"),
      project: "Studio",
      prState: "open",
      isDraft: true,
      issueState: openState,
    },
    {
      number: 18,
      title: gt("Update the getting started guide"),
      project: "Website",
      prState: "merged",
      isDraft: false,
      issueState: {
        category: "closed",
        name: gt("Closed", { $context: "issue state" }),
        closeReason: "completed",
      },
    },
  ] as const;
  const search = isPullRequests ? gt("Search pull requests") : gt("Search issues");
  const tone = tones[entry];
  const { title: appTitle, icon: Icon } = builtinEntries[entry];

  return (
    <AppListingPreviews>
      <AppPreviewFrame
        title={appTitle}
        icon={<Icon />}
        caption={<T>Across projects</T>}
        description={<T>Filter by project and status.</T>}
        tone={tone.list}
      >
        <div className="flex min-w-0 items-center gap-2 border-b border-border px-2 py-2 sm:px-3">
          <PullRequestSearchInput
            value=""
            label={search}
            placeholder={search}
            onChange={ignoreInput}
            onSubmit={ignoreInput}
          />
          <Button variant="outline">
            <ListFilterIcon aria-hidden />
            <T>Filter</T>
          </Button>
        </div>
        <div className="space-y-0.5 p-1.5">
          {rows.map((row, index) => (
            <div
              key={row.number}
              className={cn(PULL_REQUEST_ROW_CLASS, "px-3 py-2", index === 0 && "bg-accent")}
            >
              {isPullRequests ? (
                <PullRequestRowGlyph state={row.prState} isDraft={row.isDraft} />
              ) : (
                <IssueStateGlyph state={row.issueState} />
              )}
              <PullRequestRowLines
                number={<span className={PULL_REQUEST_ROW_NUMBER_CLASS}>#{row.number}</span>}
                title={row.title}
                meta={row.project}
              />
            </div>
          ))}
        </div>
      </AppPreviewFrame>
      <AppPreviewFrame
        title={appTitle}
        icon={<Icon />}
        caption={isPullRequests ? <T>Code changes</T> : <T>Issue details</T>}
        description={
          isPullRequests ? (
            <T>Review the changes in a pull request.</T>
          ) : (
            <T>Read the description, status, and labels.</T>
          )
        }
        tone={tone.detail}
      >
        {isPullRequests ? (
          <PullRequestCodePreview title={title} />
        ) : (
          <IssueDetailPreview title={title} state={openState} />
        )}
      </AppPreviewFrame>
    </AppListingPreviews>
  );
}
