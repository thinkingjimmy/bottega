/**
 * [INPUT]: MessagePullRequestCardView rendered with real PR detail, mixed checks, and cleaned review summaries.
 * [OUTPUT]: Zero-mock browser coverage for production merge selection, auto-merge confirmation, inline CI, and responsive layout.
 * [POS]: Verifies interactive message PR card pointer, menu, and container-query behavior in a real browser.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  resolveMessagePullRequestReviewsStatus,
  summarizeMessagePullRequestActivity,
  type MessagePullRequestActivitySummary,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import { SourceControlProviderKind, type PullRequestActivity } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import {
  MessagePullRequestCardView,
  type MessagePullRequestCardViewProps,
} from "./MessagePullRequestCard";

const BASE_DETAIL: NonNullable<MessagePullRequestCardViewProps["detail"]> = {
  provider: SourceControlProviderKind.make("github"),
  headBranch: "fix/website-terms-footer-style",
  baseBranch: "main",
  headSha: "e6831c68be000000000000000000000000000000",
  changedFiles: 3,
  additions: 42,
  deletions: 18,
  checks: [
    { name: "web / typecheck", status: "success", description: null, url: "https://ci.example/1" },
    { name: "docs / optional", status: "skipped", description: null, url: null },
  ],
};

const CLEAN_ACTIVITY: PullRequestActivity = {
  comments: [],
  commentCount: 0,
  commentsTruncated: false,
  reviewThreadsTruncated: false,
  reviewThreads: [],
  commits: [],
};

const REVIEW_ACTIVITY: PullRequestActivity = {
  comments: [],
  commentCount: 2,
  commentsTruncated: false,
  reviewThreadsTruncated: false,
  reviewThreads: [
    {
      id: "thread-p1",
      path: "apps/web/src/components/ChatView.tsx",
      line: 5072,
      side: "right",
      isResolved: false,
      isOutdated: false,
      commentCount: 2,
      comments: [
        {
          id: "c-1",
          author: {
            isBot: true,
            login: "chatgpt-codex-connector[bot]",
            name: null,
            avatarUrl: null,
          },
          body: "**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange)</sub></sub>  Preserve App frames when crossing breakpoint**",
          createdAt: "2026-12-18T00:05:00.000Z",
          url: "https://github.com/thinkingjimmy/bottega/pull/242#discussion_r9001",
        },
      ],
    },
  ],
  commits: [],
};

function renderCard({
  width = 640,
  cardAction = "merge",
  checksState = "passing",
  projectDefaultMergeMethod = "merge",
  lastSelectedMergeMethod = "squash",
  activitySummary = summarizeMessagePullRequestActivity(CLEAN_ACTIVITY),
  onConfirmMerge = vi.fn(),
}: {
  readonly width?: number;
  readonly cardAction?: MessagePullRequestCardViewProps["cardAction"];
  readonly checksState?: MessagePullRequestCardViewProps["checksState"];
  readonly projectDefaultMergeMethod?: MessagePullRequestCardViewProps["projectDefaultMergeMethod"];
  readonly lastSelectedMergeMethod?: MessagePullRequestCardViewProps["lastSelectedMergeMethod"];
  readonly activitySummary?: MessagePullRequestActivitySummary | null;
  readonly onConfirmMerge?: MessagePullRequestCardViewProps["onConfirmMerge"];
}) {
  return render(
    <div style={{ width }}>
      <MessagePullRequestCardView
        cardScopeKey="env-1:proj-1:github.com:thinkingjimmy/bottega#242"
        number={242}
        title="fix(website): align terms page footer & contact links"
        url="https://github.com/thinkingjimmy/bottega/pull/242"
        state="open"
        isDraft={false}
        detail={BASE_DETAIL}
        loadingDetail={false}
        checksState={checksState}
        activitySummary={activitySummary}
        reviewsStatus={resolveMessagePullRequestReviewsStatus(activitySummary)}
        loadingActivity={false}
        cardAction={cardAction}
        allowedMergeMethods={["squash", "merge", "rebase"]}
        projectDefaultMergeMethod={projectDefaultMergeMethod}
        lastSelectedMergeMethod={lastSelectedMergeMethod}
        actionPending={false}
        isStacked={false}
        canDisableAutoMerge={false}
        localUnsyncedWarning={null}
        onConfirmMerge={onConfirmMerge}
        onPersistMergeMethod={vi.fn()}
        onOpenPanel={vi.fn()}
        onOpenCheck={vi.fn()}
        onHandoff={vi.fn()}
        onDisableAutoMerge={vi.fn()}
        onMarkReady={vi.fn()}
      />
    </div>,
  );
}

it("overrides a conflicting project default via the split menu, aligns check counts, and pins headSha on confirm", async () => {
  const onConfirmMerge = vi.fn();
  await using screen = await renderCard({
    projectDefaultMergeMethod: "merge",
    lastSelectedMergeMethod: "squash",
    onConfirmMerge,
  });

  // 1 success + 1 skipped displays as 1/2 collapsed and "1 of 2 passing" expanded.
  await expect.element(screen.getByText("#242")).toBeVisible();
  await expect.element(screen.getByText("1/2")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Expand pull request card" }));
  await expect.element(screen.getByText("1 of 2 passing")).toBeVisible();
  await expect.element(screen.getByText("web / typecheck")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "1 of 2 passing" }));
  await expect.element(screen.getByText("web / typecheck")).toBeVisible();

  // Project default ("merge") starts selected; switching to Rebase overrides it and closes the menu.
  await expect.element(screen.getByRole("button", { name: "Merge" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Change merge method" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: /Rebase and merge/ }));
  await expect
    .element(page.getByRole("menuitemradio", { name: /Rebase and merge/ }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Rebase merge" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Rebase merge" }));
  await expect.element(screen.getByText("Into main · e6831c6")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Confirm Rebase merge" }));

  expect(onConfirmMerge).toHaveBeenCalledWith({
    action: "merge",
    method: "rebase",
    expectedHeadSha: BASE_DETAIL.headSha,
    expectedBaseBranch: BASE_DETAIL.baseBranch,
  });
});

it("requires confirmation with pinned head and visible merge method before enabling auto-merge", async () => {
  const onConfirmMerge = vi.fn();
  await using screen = await renderCard({
    cardAction: "enable-auto-merge",
    checksState: "pending",
    projectDefaultMergeMethod: "squash",
    onConfirmMerge,
  });

  // Clicking collapsed Auto-merge expands into confirmation without firing immediately.
  await userEvent.click(screen.getByRole("button", { name: "Auto-merge" }));
  expect(onConfirmMerge).not.toHaveBeenCalled();
  await expect.element(screen.getByText("Into main · e6831c6")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Confirm auto-merge (Squash merge)" }))
    .toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Confirm auto-merge (Squash merge)" }));
  expect(onConfirmMerge).toHaveBeenCalledWith({
    action: "enable-auto-merge",
    method: "squash",
    expectedHeadSha: BASE_DETAIL.headSha,
    expectedBaseBranch: BASE_DETAIL.baseBranch,
  });
});

it("hides long review file paths at narrow container widths while keeping them visible when wide", async () => {
  const reviewSummary = summarizeMessagePullRequestActivity(REVIEW_ACTIVITY);

  await using wideScreen = await renderCard({
    width: 640,
    cardAction: "address-reviews",
    activitySummary: reviewSummary,
  });

  await expect.element(wideScreen.getByText("1 unresolved")).toBeVisible();
  await userEvent.click(wideScreen.getByRole("button", { name: "Expand pull request card" }));
  await expect.element(wideScreen.getByText("P1")).toBeVisible();
  await expect
    .element(wideScreen.getByText("Preserve App frames when crossing breakpoint"))
    .toBeVisible();
  await expect.element(wideScreen.getByText("ChatView.tsx:5072")).toBeVisible();

  await using narrowScreen = await renderCard({
    width: 360,
    cardAction: "address-reviews",
    activitySummary: reviewSummary,
  });
  await userEvent.click(narrowScreen.getByRole("button", { name: "Expand pull request card" }));
  await expect
    .element(narrowScreen.getByText("Preserve App frames when crossing breakpoint"))
    .toBeVisible();
  await expect.element(narrowScreen.getByText("ChatView.tsx:5072")).not.toBeVisible();
});
