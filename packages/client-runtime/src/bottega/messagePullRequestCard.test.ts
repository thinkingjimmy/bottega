/**
 * [INPUT]: Markdown messages, real GitHub/GitLab comment payloads, and PR status combinations.
 * [OUTPUT]: Unit test coverage for URL extraction, review cleaning, and card action resolution.
 * [POS]: Verifies shared message PR card logic used across web, desktop, and mobile clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import type {
  PullRequestActivity,
  PullRequestComment,
  PullRequestDetail,
} from "@t3tools/contracts/pullRequest";
import { describe, expect, it } from "vite-plus/test";

import {
  classifyMessagePullRequestChecks,
  cleanPullRequestCommentHeadline,
  collectTurnPullRequestMentions,
  deriveTurnPullRequestKeys,
  extractMessagePullRequestMentions,
  isBotReviewSummaryComment,
  pullRequestCodeTabUrl,
  resolveMessagePullRequestCardAction,
  resolveMessagePullRequestReviewsStatus,
  sameMessagePullRequestMentions,
  shortFileLocation,
  summarizeMessagePullRequestActivity,
  summarizeMessagePullRequestCheckCounts,
} from "./messagePullRequestCard.ts";

describe("extractMessagePullRequestMentions", () => {
  it("extracts bare, autolink, and markdown PR links including URL labels and adjacent CJK text", () => {
    const markdown = [
      "已推送更新到 PR #242：",
      "- PR: https://github.com/thinkingjimmy/bottega/pull/242。",
      "- URL 作为链接文本 [https://github.com/thinkingjimmy/bottega/pull/242](https://github.com/thinkingjimmy/bottega/pull/242)",
      "- 紧跟中文标点与正文 [PR #243](https://github.com/thinkingjimmy/bottega/pull/243)，已经合并了",
      "- 裸链接紧跟中文 https://github.com/thinkingjimmy/bottega/pull/244，请看一下",
      "- 再次提及 [PR #242 讨论](https://github.com/thinkingjimmy/bottega/pull/242#discussion_r123)",
      "- 行内代码跳过 `https://github.com/thinkingjimmy/bottega/pull/999`",
      "- 图片跳过 ![badge](https://github.com/thinkingjimmy/bottega/pull/888)",
      "```sh",
      "gh pr view https://github.com/thinkingjimmy/bottega/pull/777",
      "```",
      "- 下游 [MR !15](https://gitlab.com/acme/web/-/merge_requests/15)",
      "- Commit 链接忽略 https://github.com/thinkingjimmy/bottega/commit/abcdef1",
    ].join("\n");

    const mentions = extractMessagePullRequestMentions(markdown);
    expect(mentions).toHaveLength(4);
    expect(mentions.map((m) => [m.provider, m.number])).toEqual([
      ["github", 242],
      ["github", 243],
      ["github", 244],
      ["gitlab", 15],
    ]);
    expect(mentions[0]).toMatchObject({
      provider: "github",
      host: "github.com",
      repository: "thinkingjimmy/bottega",
      number: 242,
      url: "https://github.com/thinkingjimmy/bottega/pull/242",
    });

    // Standalone URL-as-label markdown link and unmatched brackets must extract linearly.
    expect(
      extractMessagePullRequestMentions(
        "见 [https://github.com/thinkingjimmy/bottega/pull/501](https://github.com/thinkingjimmy/bottega/pull/501) 与 <https://github.com/thinkingjimmy/bottega/pull/502>",
      ).map((m) => m.number),
    ).toEqual([501, 502]);

    expect(
      extractMessagePullRequestMentions(
        `${"[".repeat(1000)} [PR](https://github.com/thinkingjimmy/bottega/pull/503)`,
      ).map((m) => m.number),
    ).toEqual([503]);
  });

  it("caps extracted cards per message", () => {
    const markdown = [1, 2, 3, 4, 5, 6]
      .map((n) => `- https://github.com/thinkingjimmy/bottega/pull/${n}`)
      .join("\n");
    expect(extractMessagePullRequestMentions(markdown).map((m) => m.number)).toEqual([1, 2, 3, 4]);
  });
});

describe("collectTurnPullRequestMentions", () => {
  const prUrl = (number: number) => `https://github.com/thinkingjimmy/bottega/pull/${number}`;

  it("deduplicates repeated PR links across multi-row turns, preserves first-seen order up to 4, and anchors on the turn tail", () => {
    const byRow = collectTurnPullRequestMentions([
      {
        id: "r1",
        turnKey: "run-1",
        text: `PR [#260](${prUrl(260)}) 已创建，同时参考 ${prUrl(261)}。`,
      },
      {
        id: "r2",
        turnKey: "run-1",
        text: `更新了 ${prUrl(260)}、${prUrl(262)}、${prUrl(263)} 与 ${prUrl(264)}。`,
      },
      { id: "r3", turnKey: "run-1", text: "全部验证通过，临时 worktree 已移除。" },
    ]);

    expect(byRow.size).toBe(1);
    expect(byRow.get("r1")).toBeUndefined();
    expect(byRow.get("r2")).toBeUndefined();
    expect(byRow.get("r3")?.map((mention) => mention.number)).toEqual([260, 261, 262, 263]);
  });

  it("ignores streaming tail rows and non-anchorable empty rows while keeping separate turns isolated", () => {
    const whileStreaming = collectTurnPullRequestMentions([
      { id: "t1-r1", turnKey: "run-1", text: `Created ${prUrl(260)}, cleaning up.` },
      { id: "t1-r2", turnKey: "run-1", text: `Done with ${prUrl(260)}`, streaming: true },
    ]);
    expect(whileStreaming.get("t1-r1")?.map((mention) => mention.number)).toEqual([260]);
    expect(whileStreaming.get("t1-r2")).toBeUndefined();

    const withEmptyTailAndSecondTurn = collectTurnPullRequestMentions([
      { id: "t1-r1", turnKey: "run-1", text: `Created ${prUrl(260)}.` },
      { id: "t1-empty", turnKey: "run-1", text: "   " },
      { id: "t2-r1", turnKey: "run-2", text: `Follow-up on ${prUrl(260)}.` },
      { id: "t2-attach", turnKey: "run-2", text: "", hasAttachments: true },
    ]);
    expect(withEmptyTailAndSecondTurn.get("t1-r1")?.map((mention) => mention.number)).toEqual([
      260,
    ]);
    expect(withEmptyTailAndSecondTurn.get("t1-empty")).toBeUndefined();
    expect(withEmptyTailAndSecondTurn.get("t2-r1")).toBeUndefined();
    expect(withEmptyTailAndSecondTurn.get("t2-attach")?.map((mention) => mention.number)).toEqual([
      260,
    ]);
  });

  it("groups steers and folded subagent wakes with their turn while splitting independent notifications", () => {
    const run1 = RunId.make("run-1");
    const wakeRun = RunId.make("run-wake");
    const notifRun = RunId.make("run-notif");
    const childThreadId = ThreadId.make("thread-child");
    const subagentItem = {
      id: TurnItemId.make("item-subagent"),
      type: "subagent",
      runId: run1,
      childThreadId,
      subagentId: "sub-1",
    } as unknown as OrchestrationV2TurnItem;
    const wakeNotification = {
      id: TurnItemId.make("item-wake"),
      type: "notification",
      runId: wakeRun,
      outcome: "completed",
      source: { kind: "delegated_task", childThreadId, taskIds: ["sub-1"] },
    } as unknown as OrchestrationV2TurnItem;
    const independentNotification = {
      id: TurnItemId.make("item-notif"),
      type: "notification",
      runId: notifRun,
      outcome: "completed",
      source: { kind: "scheduled_task", taskId: "cron-1" },
    } as unknown as OrchestrationV2TurnItem;

    const keys = deriveTurnPullRequestKeys([
      { kind: "user", id: "u1", runId: run1, isSteer: false },
      { kind: "reply", id: "r1-before-steer", runId: run1 },
      { kind: "user", id: "u1-steer", runId: run1, isSteer: true },
      { kind: "subagent", runId: run1, items: [subagentItem] },
      { kind: "reply", id: "r1-after-steer", runId: run1 },
      { kind: "notification", id: "n-wake", runId: wakeRun, item: wakeNotification },
      { kind: "reply", id: "r1-wake-reply", runId: wakeRun },
      { kind: "notification", id: "n-indep", runId: notifRun, item: independentNotification },
      { kind: "reply", id: "r2-notif-reply", runId: notifRun },
    ]);

    expect(keys.get("r1-before-steer")).toBe(run1);
    expect(keys.get("r1-after-steer")).toBe(run1);
    expect(keys.get("r1-wake-reply")).toBe(run1);
    expect(keys.get("r2-notif-reply")).toBe(notifRun);

    // Unloaded prompt with mixed keyed and runless replies stays in one logical turn.
    const unloadedKeys = deriveTurnPullRequestKeys([
      { kind: "reply", id: "u-r1", runId: run1 },
      { kind: "reply", id: "u-r2", runId: null },
      { kind: "reply", id: "u-r3", runId: run1 },
    ]);
    expect(unloadedKeys.get("u-r1")).toBe(run1);
    expect(unloadedKeys.get("u-r2")).toBe(run1);
    expect(unloadedKeys.get("u-r3")).toBe(run1);
    const unloadedCollected = collectTurnPullRequestMentions([
      { id: "u-r1", turnKey: unloadedKeys.get("u-r1")!, text: `Draft ${prUrl(260)}` },
      { id: "u-r2", turnKey: unloadedKeys.get("u-r2")!, text: `Update ${prUrl(260)}` },
      { id: "u-r3", turnKey: unloadedKeys.get("u-r3")!, text: `Done ${prUrl(260)}` },
    ]);
    expect([...unloadedCollected.keys()]).toEqual(["u-r3"]);
    expect(unloadedCollected.get("u-r3")?.map((mention) => mention.number)).toEqual([260]);
  });

  it("compares mention arrays structurally for timeline row stability", () => {
    const a = extractMessagePullRequestMentions(`See ${prUrl(260)}`);
    const b = extractMessagePullRequestMentions(`See ${prUrl(260)}`);
    const c = extractMessagePullRequestMentions(`See ${prUrl(261)}`);
    expect(sameMessagePullRequestMentions(undefined, undefined)).toBe(true);
    expect(sameMessagePullRequestMentions(a, b)).toBe(true);
    expect(sameMessagePullRequestMentions(a, undefined)).toBe(false);
    expect(sameMessagePullRequestMentions(a, c)).toBe(false);
  });
});

describe("pullRequestCodeTabUrl", () => {
  it("builds provider-specific code tab URLs recognized by pullRequestAnchor", () => {
    expect(
      pullRequestCodeTabUrl("https://github.com/thinkingjimmy/bottega/pull/242", "github"),
    ).toBe("https://github.com/thinkingjimmy/bottega/pull/242/files");
    expect(pullRequestCodeTabUrl("https://gitlab.com/acme/web/-/merge_requests/15", "gitlab")).toBe(
      "https://gitlab.com/acme/web/-/merge_requests/15/diffs",
    );
    expect(
      pullRequestCodeTabUrl(
        "https://dev.azure.com/org/proj/_git/repo/pullrequest/9",
        "azure-devops",
      ),
    ).toBe("https://dev.azure.com/org/proj/_git/repo/pullrequest/9?_a=files");
  });
});

describe("cleanPullRequestCommentHeadline and activity summary", () => {
  it("extracts severity badge and single-line headline from real Codex review threads", () => {
    const raw = [
      "**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub>  Preserve App frames when crossing the responsive breakpoint**",
      "",
      "When the viewport crosses from wide to narrow, `<AppFrame>` remounts and drops iframe state.",
    ].join("\n");

    expect(cleanPullRequestCommentHeadline(raw)).toEqual({
      severity: "P1",
      headline: "Preserve App frames when crossing the responsive breakpoint",
    });
  });

  it("preserves inline code, snake_case identifiers, and JSX tags while stripping formatting", () => {
    const raw = [
      "<!-- review-meta -->",
      "<details><summary>Context</summary>hidden</details>",
      "> quoted context line",
      "Guard `retry_count` and `<Foo />` before calling [merge](https://example.com/docs) with retry_count.",
    ].join("\n");

    expect(cleanPullRequestCommentHeadline(raw)).toEqual({
      severity: null,
      headline: "Guard retry_count and <Foo /> before calling merge with retry_count.",
    });

    expect(cleanPullRequestCommentHeadline("> Only quoted remark")).toEqual({
      severity: null,
      headline: "Only quoted remark",
    });

    expect(cleanPullRequestCommentHeadline("<!-- empty -->")).toEqual({
      severity: null,
      headline: null,
    });

    expect(
      cleanPullRequestCommentHeadline(
        "Keep `<details>source</details>` and `<!-- note -->` in the HTML.",
      ),
    ).toEqual({
      severity: null,
      headline: "Keep <details>source</details> and <!-- note --> in the HTML.",
    });
  });

  it("identifies Codex summary receipts and ranks unresolved threads by severity", () => {
    const receipt: PullRequestComment = {
      id: "ic-1",
      kind: "issue-comment",
      author: {
        isBot: true,
        login: "chatgpt-codex-connector[bot]",
        name: null,
        avatarUrl: null,
      },
      body: "<!-- codex-pull-request-review-summary -->\n<details>\n<summary><strong>Codex Review Summary</strong>: ✅ Completed</summary></details>",
      createdAt: "2026-12-18T00:00:00.000Z",
      url: "https://github.com/thinkingjimmy/bottega/pull/228#issuecomment-1",
      path: null,
      reviewState: null,
    };
    expect(isBotReviewSummaryComment(receipt)).toBe(true);

    const activity: PullRequestActivity = {
      comments: [receipt],
      commentCount: 5,
      commentsTruncated: false,
      reviewThreads: [
        {
          id: "t-resolved",
          path: "apps/web/src/old.ts",
          line: 10,
          side: "right",
          isResolved: true,
          isOutdated: false,
          comments: [
            {
              id: "c-0",
              author: { login: "alice", name: "Alice", avatarUrl: null },
              body: "Already fixed",
              createdAt: "2026-12-18T00:01:00.000Z",
              url: "https://github.com/thinkingjimmy/bottega/pull/228#discussion_r0",
            },
          ],
        },
        {
          id: "t-p2",
          path: "apps/web/src/bottega/panel/multiColumnStore.logic.ts",
          line: 235,
          side: "right",
          isResolved: false,
          isOutdated: false,
          commentCount: 2,
          comments: [
            {
              id: "c-2",
              author: {
                isBot: true,
                login: "chatgpt-codex-connector[bot]",
                name: null,
                avatarUrl: null,
              },
              body: "**<sub><sub>![P2 Badge](https://img.shields.io/badge/P2-yellow)</sub></sub>  Apply card quotas only when the card layout is active**",
              createdAt: "2026-12-18T00:02:00.000Z",
              url: "https://github.com/thinkingjimmy/bottega/pull/228#discussion_r2",
            },
          ],
        },
        {
          id: "t-p1",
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
              body: "**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange)</sub></sub>  Preserve App frames when crossing the responsive breakpoint**",
              createdAt: "2026-12-18T00:03:00.000Z",
              url: "https://github.com/thinkingjimmy/bottega/pull/228#discussion_r1",
            },
          ],
        },
      ],
      commits: [],
    };

    const summary = summarizeMessagePullRequestActivity(activity);
    expect(summary).not.toBeNull();
    expect(summary?.unresolvedCount).toBe(2);
    expect(summary?.botReceiptCount).toBe(1);
    expect(summary?.unresolvedThreads.map((t) => [t.severity, t.shortFile, t.replyCount])).toEqual([
      ["P1", "ChatView.tsx:5072", 2],
      ["P2", "multiColumnStore.logic.ts:235", 2],
    ]);
    expect(shortFileLocation("apps/web/src/ChatView.tsx", 5072)).toEqual({
      shortFile: "ChatView.tsx:5072",
      fullPath: "apps/web/src/ChatView.tsx:5072",
    });
  });
});

describe("resolveMessagePullRequestCardAction", () => {
  const baseDetail: Pick<
    PullRequestDetail,
    | "state"
    | "isDraft"
    | "mergeability"
    | "reviewDecision"
    | "headSha"
    | "autoMergeEnabled"
    | "mergeQueue"
    | "capabilities"
    | "viewerPermissions"
  > = {
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    reviewDecision: null,
    headSha: "e6831c68be",
    autoMergeEnabled: false,
    capabilities: {
      diff: true,
      comment: true,
      actions: ["merge", "ready", "enable-auto-merge", "disable-auto-merge"],
      mergeMethods: ["squash", "merge", "rebase"],
      search: true,
      review: { inlineComment: true, reply: true, resolve: true, verdicts: [] },
      reviewers: { request: true, listCandidates: true },
    },
    viewerPermissions: {
      actions: ["merge", "ready", "enable-auto-merge", "disable-auto-merge"],
      comment: true,
      resolve: true,
      verdicts: [],
      requestReviewers: true,
    },
  };

  it("prioritizes conflicts, failing checks, auto-merge, reviews completeness, stack guard, and merge cleanly", () => {
    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "passing",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash", "merge"],
        pendingAction: null,
      }),
    ).toBe("merge");

    // GitHub returns empty reviewThreads with reviewThreadsTruncated: true when thread reads fail.
    const truncatedActivity = summarizeMessagePullRequestActivity({
      comments: [],
      commentCount: 0,
      commentsTruncated: false,
      reviewThreadsTruncated: true,
      reviewThreads: [],
      commits: [],
    });
    expect(truncatedActivity?.threadsIncomplete).toBe(true);
    expect(resolveMessagePullRequestReviewsStatus(truncatedActivity)).toBe("incomplete");
    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "passing",
        unresolvedCount: 0,
        reviewsStatus: resolveMessagePullRequestReviewsStatus(truncatedActivity),
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("reviews-unknown");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "passing",
        unresolvedCount: 0,
        reviewsStatus: "unknown",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("reviews-unknown");

    // Pending CI must also require verified review completeness before offering auto-merge.
    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "pending",
        unresolvedCount: 0,
        reviewsStatus: "unknown",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("reviews-unknown");
    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "pending",
        unresolvedCount: 0,
        reviewsStatus: "incomplete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("reviews-unknown");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "passing",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        stackGuard: "stacked",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("merge-stack");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "pending",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        stackGuard: "checking",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("checking-stack");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "passing",
        unresolvedCount: 2,
        reviewsStatus: "incomplete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("address-reviews");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "failing",
        unresolvedCount: 2,
        reviewsStatus: "complete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("fix-checks");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "pending",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("enable-auto-merge");

    expect(
      resolveMessagePullRequestCardAction({
        detail: { ...baseDetail, autoMergeEnabled: true },
        checksState: "pending",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("auto-merge-armed");

    expect(
      resolveMessagePullRequestCardAction({
        detail: { ...baseDetail, mergeability: "conflicting" },
        checksState: "failing",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        canWrite: true,
        canHandoff: true,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("resolve-conflicts");

    expect(
      resolveMessagePullRequestCardAction({
        detail: baseDetail,
        checksState: "passing",
        unresolvedCount: 0,
        reviewsStatus: "complete",
        canWrite: false,
        canHandoff: false,
        allowedMergeMethods: ["squash"],
        pendingAction: null,
      }),
    ).toBe("readonly");

    // Skipped and neutral checks do not count as passed.
    const mixedChecks = [
      { name: "Build", status: "success" as const, description: null, url: null },
      { name: "Optional", status: "skipped" as const, description: null, url: null },
      { name: "Info", status: "neutral" as const, description: null, url: null },
    ];
    expect(summarizeMessagePullRequestCheckCounts(mixedChecks)).toEqual({
      total: 3,
      passed: 1,
      failed: 0,
      pending: 0,
    });
    expect(classifyMessagePullRequestChecks(mixedChecks)).toBe("passing");
    expect(
      classifyMessagePullRequestChecks([
        { name: "Optional", status: "skipped", description: null, url: null },
      ]),
    ).toBe("none");
  });
});
