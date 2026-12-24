/**
 * [INPUT]: MessagePullRequestCardView and a multi-reply MessagesTimeline seeded via RegistryProvider.
 * [OUTPUT]: Zero-mock browser coverage for merge actions, responsive layout, and single consolidated PR card rendering per turn.
 * [POS]: Verifies interactive message PR card behavior and timeline deduplication in a real browser.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryProvider } from "@effect/atom-react";
import type { LegendListRef } from "@legendapp/list/react";
import {
  resolveMessagePullRequestReviewsStatus,
  summarizeMessagePullRequestActivity,
  type MessagePullRequestActivitySummary,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import { AVAILABLE_CONNECTION_STATE } from "@t3tools/client-runtime/connection";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { environmentConnectionAtom } from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type {
  PullRequestActivity,
  PullRequestDetail,
  PullRequestRef,
} from "@t3tools/contracts/pullRequest";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as Context from "effect/Context";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Option from "effect/Option";
import { createRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { MessagesTimeline } from "~/components/chat/MessagesTimeline";
import { environmentCatalog } from "~/connection/catalog";
import { connectionAtomRuntime } from "~/connection/runtime";
import type { TimelineEntry } from "~/session-logic";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { serverEnvironment } from "~/state/server";
import { environmentSession } from "~/state/session";
import { environmentShell, environmentSnapshotAtom } from "~/state/shell";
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

it("renders a single consolidated PR card beneath the final reply in a multi-reply timeline turn", async () => {
  const environmentId = EnvironmentId.make("env-pr-dedup");
  const projectId = ProjectId.make("proj-pr-dedup");
  const threadId = ThreadId.make("thread-pr-dedup");
  const runId = RunId.make("run-pr-dedup");
  const prUrl = "https://github.com/thinkingjimmy/bottega/pull/260";
  const prTitle = "fix(website): polish workflow link and layout";
  const reference: PullRequestRef = {
    projectId,
    host: "github.com",
    repository: "thinkingjimmy/bottega",
    number: 260,
  };
  const project = {
    environmentId,
    id: projectId,
    title: "bottega",
    workspaceRoot: "/workspace/bottega",
    repositoryIdentity: {
      canonicalKey: "github.com/thinkingjimmy/bottega",
      locator: {
        source: "git-remote",
        remoteName: "origin",
        remoteUrl: "https://github.com/thinkingjimmy/bottega.git",
      },
      webUrl: "https://github.com/thinkingjimmy/bottega",
      rootPath: "/workspace/bottega",
      displayName: "thinkingjimmy/bottega",
      provider: SourceControlProviderKind.make("github"),
      owner: "thinkingjimmy",
      name: "bottega",
    },
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
  };
  const serverConfig = {
    environment: {
      environmentId,
      platform: { os: "darwin", arch: "arm64" },
      capabilities: { pullRequestChecks: false },
    },
    settings: DEFAULT_SERVER_SETTINGS,
  };
  const prDetail = {
    provider: SourceControlProviderKind.make("github"),
    capabilities: {
      diff: true,
      comment: true,
      actions: ["merge"],
      mergeMethods: ["squash", "merge", "rebase"],
      search: true,
      review: {
        inlineComment: true,
        reply: true,
        resolve: true,
        verdicts: ["approve", "comment"],
      },
      reviewers: { request: true, listCandidates: true },
    },
    viewerPermissions: {
      actions: ["merge"],
      comment: true,
      resolve: true,
      verdicts: ["approve", "comment"],
      requestReviewers: true,
    },
    projectId,
    projectTitle: "bottega",
    workspaceRoot: "/workspace/bottega",
    repository: "thinkingjimmy/bottega",
    number: 260,
    title: prTitle,
    body: "Polish workflow links and layout.",
    url: prUrl,
    author: null,
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 42,
    deletions: 12,
    changedFiles: 3,
    headBranch: "fix/website-polish",
    headSha: "bd3a991525300000000000000000000000000000",
    baseBranch: "main",
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:01:00.000Z",
    mergedAt: null,
    closedAt: null,
    reviewers: [],
    labels: [],
    checks: [
      {
        name: "web / typecheck",
        status: "success",
        description: null,
        url: "https://ci.example/1",
      },
      { name: "web / unit", status: "success", description: null, url: "https://ci.example/2" },
    ],
    mergeCapabilities: { merge: true, squash: true, rebase: true },
  } as unknown as PullRequestDetail;

  const timelineEntries: TimelineEntry[] = [
    {
      id: "user-1",
      kind: "message",
      createdAt: "2026-12-19T00:00:00.000Z",
      message: {
        id: MessageId.make("user-1"),
        role: "user",
        runId,
        text: "Please push all changes and open the PR.",
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z",
        streaming: false,
      },
    },
    {
      id: "sent-1",
      kind: "sent-message",
      createdAt: "2026-12-19T00:01:00.000Z",
      runId,
      text: `PR [#260](${prUrl}) created and linked, cleaning temporary worktree.`,
    },
    {
      id: "work-cmd-1",
      kind: "work",
      createdAt: "2026-12-19T00:01:30.000Z",
      entry: {
        id: "work-cmd-1",
        createdAt: "2026-12-19T00:01:30.000Z",
        label: "Remove temporary worktree",
        tone: "tool",
        itemType: "command_execution",
        runId,
        command: "git worktree remove tmp",
        toolLifecycleStatus: "completed",
      },
    },
    {
      id: "assistant-final",
      kind: "message",
      createdAt: "2026-12-19T00:02:00.000Z",
      message: {
        id: MessageId.make("assistant-final"),
        role: "assistant",
        runId,
        text: `Finished pushing and cleaned up the temporary worktree:\n- PR: ${prUrl}`,
        createdAt: "2026-12-19T00:02:00.000Z",
        updatedAt: "2026-12-19T00:02:00.000Z",
        streaming: false,
      },
    },
  ];

  const catalogEntry = {
    target: { _tag: "PrimaryConnectionTarget", id: environmentId, label: "Test" },
    profile: Option.none(),
    enabled: true,
  };
  const shellSnapshot = {
    projects: [project],
    threads: [],
    snapshotSequence: 1,
    updatedAt: "2026-12-19T00:00:00.000Z",
  };
  await page.viewport(1280, 800);
  await using screen = await render(
    <RegistryProvider
      initialValues={[
        [
          connectionAtomRuntime,
          AsyncResult.success(Context.empty()) as never,
          { skipInitialRun: true },
        ],
        [
          environmentConnectionAtom(connectionAtomRuntime, environmentId),
          AsyncResult.success(null),
          { skipInitialRun: true },
        ],
        [
          environmentCatalog.catalogAtom,
          AsyncResult.success({
            isReady: true,
            entries: new Map([[environmentId, catalogEntry]]),
          }) as never,
          { skipInitialRun: true },
        ],
        [
          environmentCatalog.stateAtom(environmentId),
          AsyncResult.success({
            ...AVAILABLE_CONNECTION_STATE,
            desired: true,
            phase: "connected",
          }) as never,
          { skipInitialRun: true },
        ],
        [
          environmentSession.sessionStateAtom(environmentId),
          AsyncResult.success({
            status: "authenticated",
            scopes: [AuthSourceControlWriteScope],
          }) as never,
          { skipInitialRun: true },
        ],
        [
          environmentShell.stateAtom(environmentId),
          AsyncResult.success({
            status: "live",
            snapshot: Option.some(shellSnapshot),
            error: null,
          }) as never,
          { skipInitialRun: true },
        ],
        [environmentSnapshotAtom(environmentId), shellSnapshot as never, { skipInitialRun: true }],
        [
          environmentSession.initialConfigAtom(environmentId),
          AsyncResult.success(serverConfig as never),
          { skipInitialRun: true },
        ],
        [
          serverEnvironment.configValueAtom(environmentId),
          serverConfig as never,
          { skipInitialRun: true },
        ],
        [
          pullRequestEnvironment.detail({
            environmentId,
            input: { ...reference, allowStale: true },
          }),
          AsyncResult.success(prDetail),
          { skipInitialRun: true },
        ],
        [
          pullRequestEnvironment.activity({ environmentId, input: reference }),
          AsyncResult.success(CLEAN_ACTIVITY),
          { skipInitialRun: true },
        ],
      ]}
    >
      <div className="flex h-[480px] w-[760px] flex-col bg-background p-4">
        <MessagesTimeline
          listRef={createRef<LegendListRef | null>()}
          routeThreadKey={scopedThreadKey({ environmentId, threadId })}
          activeThreadEnvironmentId={environmentId}
          isWorking={false}
          activeTurnStartedAt={null}
          timelineEntries={timelineEntries}
          latestRun={{
            runId,
            status: "completed",
            startedAt: "2026-12-19T00:00:00.000Z",
            completedAt: "2026-12-19T00:02:00.000Z",
          }}
          turnDiffSummaries={[]}
          supportsConversationRollback={false}
          markdownCwd="/workspace/bottega"
          resolvedTheme="light"
          timestampFormat="24-hour"
          workspaceRoot="/workspace/bottega"
          skills={[]}
          runs={[]}
          anchorMessageId={null}
          onAnchorReady={() => {}}
          onAnchorSizeChanged={() => {}}
          contentInsetEndAdjustment={0}
          emptyPlaceholderInset={0}
          onIsAtEndChange={() => {}}
          liveFollowEnabled={false}
          isRevertingCheckpoint={false}
          onImageExpand={() => {}}
          onOpenThread={() => {}}
          canOperateThread
        />
      </div>
    </RegistryProvider>,
  );

  await expect
    .element(screen.getByText(/created and linked, cleaning temporary worktree/))
    .toBeVisible();
  await expect.element(screen.getByText(/Finished pushing and cleaned up/)).toBeVisible();
  await expect.element(screen.getByText(prTitle).first()).toBeVisible();

  const expandButtons = screen.container.querySelectorAll(
    'button[aria-label="Expand pull request card"]',
  );
  expect(expandButtons).toHaveLength(1);

  const sentRow = screen.container.querySelector('[data-timeline-row-kind="sent-message"]');
  const finalRow = screen.container.querySelector('[data-message-id="assistant-final"]');
  expect(sentRow).not.toBeNull();
  expect(finalRow).not.toBeNull();
  expect(sentRow?.querySelector('button[aria-label="Expand pull request card"]')).toBeNull();
  expect(finalRow?.querySelector('button[aria-label="Expand pull request card"]')).toBe(
    expandButtons[0],
  );
});
