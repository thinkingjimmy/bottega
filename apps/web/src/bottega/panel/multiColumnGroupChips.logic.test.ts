/**
 * [INPUT]: multiColumnGroupChips.logic and synthetic EnvironmentThreadShell / MultiColumnCard fixtures.
 * [OUTPUT]: Unit tests for 3-bucket classification, single vs aggregate mode, settled history partitioning, visit-state resolution, and right-dock card filtering.
 * [POS]: Unit coverage beside apps/web/src/bottega/panel/multiColumnGroupChips.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import type { MultiColumnCard } from "./multiColumnDeck.logic";
import {
  deriveMultiColumnClosedGroupThreads,
  deriveMultiColumnGroupChipBuckets,
  filterNonGroupMinimizedCards,
} from "./multiColumnGroupChips.logic";

const ENV_LOCAL = EnvironmentId.make("env-local");
const ENV_REMOTE = EnvironmentId.make("env-remote");
const PROJECT_A = ProjectId.make("project-a");
const PROVIDER_ID = ProviderInstanceId.make("provider-1");

function makeThread(
  id: string,
  overrides: Partial<Omit<EnvironmentThreadShell, "lastVisitedAt">> & {
    readonly lastVisitedAt?: string | null | undefined;
  } = {},
): EnvironmentThreadShell {
  return {
    environmentId: ENV_LOCAL,
    id: ThreadId.make(id),
    projectId: PROJECT_A,
    title: `Thread ${id}`,
    providerInstanceId: PROVIDER_ID,
    modelSelection: { instanceId: PROVIDER_ID, model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    lineage: { parentThreadId: null, sideChat: false },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    handoff: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: null,
    runtime: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [PROVIDER_ID],
    goal: null,
    itemCount: 1,
    visibleItemCount: 1,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T01:00:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    pullRequests: [],
    lastVisitedAt: "2026-12-20T00:30:00.000Z",
    deletedAt: null,
    source: { pendingRuntimeRequest: null },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

function makeRuntime(
  status: NonNullable<EnvironmentThreadShell["runtime"]>["status"],
  extra: Partial<NonNullable<EnvironmentThreadShell["runtime"]>> = {},
): NonNullable<EnvironmentThreadShell["runtime"]> {
  return {
    status,
    activeRunId: RunId.make("run-1"),
    providerInstanceId: PROVIDER_ID,
    providerName: "codex",
    lastError: null,
    updatedAt: "2026-12-20T02:00:00.000Z",
    ...extra,
  };
}

function makeCard(
  surface: MultiColumnCard["surface"],
  category: MultiColumnCard["category"],
): MultiColumnCard {
  return {
    id: surface.id,
    category,
    surface,
    surfaces: [surface],
    surfaceIds: [surface.id],
    container: false,
  };
}

describe("multiColumnGroupChips.logic", () => {
  it("excludes visible, archived, deleted, and duplicate members and returns empty when all are on canvas", () => {
    const visible = makeThread("t-visible", { runtime: makeRuntime("running") });
    const archived = makeThread("t-archived", {
      archivedAt: "2026-12-20T03:00:00.000Z",
      hasPendingApprovals: true,
    });
    const deleted = makeThread("t-deleted", {
      deletedAt: "2026-12-20T03:00:00.000Z",
      hasPendingUserInput: true,
    });

    const visibleKeys = new Set([scopedThreadKey(scopeThreadRef(ENV_LOCAL, visible.id))]);
    expect(
      deriveMultiColumnGroupChipBuckets({
        members: [visible, visible, archived, deleted],
        visibleThreadKeys: visibleKeys,
        localLastVisitedAtById: {},
      }),
    ).toEqual([]);
  });

  it("classifies off-canvas members into at most 3 ordered buckets and sorts attention by urgency", () => {
    const idle = makeThread("t-idle", { title: "Idle thread" });
    const unreadDone = makeThread("t-done", {
      title: "Unread done",
      lastVisitedAt: "2026-12-20T01:00:00.000Z",
      latestRun: {
        runId: RunId.make("run-done"),
        status: "completed",
        requestedAt: "2026-12-20T01:00:00.000Z",
        startedAt: "2026-12-20T01:01:00.000Z",
        completedAt: "2026-12-20T02:00:00.000Z",
        assistantMessageId: null,
      },
    });
    const preparing = makeThread("t-prep", { runtime: makeRuntime("preparing") });
    const working = makeThread("t-work", { runtime: makeRuntime("running") });
    const failed = makeThread("t-failed", {
      runtime: makeRuntime("failed"),
      lastVisitedAt: "2026-12-20T01:00:00.000Z",
      latestRun: {
        runId: RunId.make("run-fail"),
        status: "failed",
        requestedAt: "2026-12-20T01:00:00.000Z",
        startedAt: "2026-12-20T01:01:00.000Z",
        completedAt: "2026-12-20T02:00:00.000Z",
        assistantMessageId: null,
      },
    });
    const limited = makeThread("t-limited", {
      runtime: makeRuntime("failed", { lastErrorClass: "usage_limit" }),
    });
    const guestRequest = makeThread("t-request", { pendingGuestMessageCount: 1 });
    const approval = makeThread("t-approval", { hasPendingApprovals: true });
    const input = makeThread("t-input", { hasPendingUserInput: true });

    const buckets = deriveMultiColumnGroupChipBuckets({
      members: [
        idle,
        unreadDone,
        preparing,
        working,
        failed,
        limited,
        guestRequest,
        approval,
        input,
      ],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: {},
    });

    expect(buckets.map((bucket) => bucket.bucket)).toEqual(["attention", "working", "other"]);

    const [attentionBucket, workingBucket, otherBucket] = buckets;
    expect(attentionBucket?.mode).toBe("aggregate");
    expect(attentionBucket?.totalCount).toBe(5);
    expect(attentionBucket?.items.map((item) => item.thread.id)).toEqual([
      input.id,
      approval.id,
      guestRequest.id,
      limited.id,
      failed.id,
    ]);
    expect(attentionBucket?.leadItem.status).toBe("input");

    expect(workingBucket?.mode).toBe("aggregate");
    expect(workingBucket?.items.map((item) => item.thread.id)).toEqual([working.id, preparing.id]);

    expect(otherBucket?.mode).toBe("aggregate");
    expect(otherBucket?.items.map((item) => item.thread.id)).toEqual([unreadDone.id, idle.id]);
    expect(otherBucket?.items[0]?.unread).toBe(true);
  });

  it("uses single-display mode for a lone active member and collapses to aggregate when >= 2 or settled history is present", () => {
    const loneApproval = makeThread("t-approval", {
      title: "Approve migration",
      hasPendingApprovals: true,
    });
    const loneWorking = makeThread("t-working", {
      title: "Run test suite",
      runtime: makeRuntime("running"),
    });
    const loneOther = makeThread("t-other", { title: "Follow-up notes" });

    const singleBuckets = deriveMultiColumnGroupChipBuckets({
      members: [loneApproval, loneWorking, loneOther],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: {},
    });

    expect(
      singleBuckets.map((bucket) => [bucket.bucket, bucket.mode, bucket.singleItem?.title]),
    ).toEqual([
      ["attention", "single", "Approve migration"],
      ["working", "single", "Run test suite"],
      ["other", "single", "Follow-up notes"],
    ]);

    const settledOlder = makeThread("t-settled-old", {
      title: "Older settled",
      settledOverride: "settled",
      settledAt: "2026-12-20T01:00:00.000Z",
      hasPendingApprovals: true,
    });
    const settledNewer = makeThread("t-settled-new", {
      title: "Newer settled",
      settledOverride: "settled",
      settledAt: "2026-12-20T05:00:00.000Z",
    });

    // Settled threads stay out of the active top-shelf chips; they live in the Closed dropdown.
    const mixedOther = deriveMultiColumnGroupChipBuckets({
      members: [settledOlder, loneOther, settledNewer],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: {},
    });
    expect(mixedOther).toHaveLength(1);
    expect(mixedOther[0]?.bucket).toBe("other");
    expect(mixedOther[0]?.mode).toBe("single");
    expect(mixedOther[0]?.singleItem?.thread.id).toBe(loneOther.id);
    expect(mixedOther[0]?.items.map((item) => item.thread.id)).toEqual([loneOther.id]);

    const settledOnly = deriveMultiColumnGroupChipBuckets({
      members: [settledNewer],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: {},
    });
    expect(settledOnly).toEqual([]);

    // Explicitly closed idle threads leave the top shelf, while closed attention/working threads resurface.
    const loneOtherKey = scopedThreadKey(scopeThreadRef(ENV_LOCAL, loneOther.id));
    const approvalKey = scopedThreadKey(scopeThreadRef(ENV_LOCAL, loneApproval.id));
    const workingKey = scopedThreadKey(scopeThreadRef(ENV_LOCAL, loneWorking.id));
    const withClosed = deriveMultiColumnGroupChipBuckets({
      members: [loneApproval, loneWorking, loneOther, settledOlder, settledNewer],
      visibleThreadKeys: new Set(),
      closedThreadKeys: new Set([loneOtherKey, approvalKey, workingKey]),
      localLastVisitedAtById: {},
    });
    expect(withClosed.map((bucket) => bucket.bucket)).toEqual(["attention", "working"]);

    const closedDropdown = deriveMultiColumnClosedGroupThreads({
      members: [loneApproval, loneWorking, loneOther, settledOlder, settledNewer],
      visibleThreadKeys: new Set(),
      closedMemberKeys: [loneOtherKey, approvalKey],
      localLastVisitedAtById: {},
    });
    expect(closedDropdown.closedActiveThreads.map((thread) => thread.id)).toEqual([loneOther.id]);
    expect(closedDropdown.settledThreads.map((entry) => entry.thread.id)).toEqual([
      settledNewer.id,
      settledOlder.id,
    ]);
  });

  it("uses localLastVisitedAtById for legacy servers without lastVisitedAt and prefers server visits when present", () => {
    const legacyFailedThread = makeThread("t-fail-legacy", {
      title: "Build failed",
      runtime: makeRuntime("failed"),
      lastVisitedAt: undefined,
      latestRun: {
        runId: RunId.make("run-fail"),
        status: "failed",
        requestedAt: "2026-12-20T01:00:00.000Z",
        startedAt: "2026-12-20T01:01:00.000Z",
        completedAt: "2026-12-20T02:00:00.000Z",
        assistantMessageId: null,
      },
    });
    const legacyKey = scopedThreadKey(scopeThreadRef(ENV_LOCAL, legacyFailedThread.id));

    const unseen = deriveMultiColumnGroupChipBuckets({
      members: [legacyFailedThread],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: {},
    });
    expect(unseen[0]?.bucket).toBe("attention");

    const seenLocally = deriveMultiColumnGroupChipBuckets({
      members: [legacyFailedThread],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: { [legacyKey]: "2026-12-20T03:00:00.000Z" },
    });
    expect(seenLocally[0]?.bucket).toBe("other");
    expect(seenLocally[0]?.singleItem?.status).toBe("ready");

    // Server-tracked lastVisitedAt overrides a newer local watermark (e.g. mark-unread rewind).
    const serverRewoundThread = makeThread("t-fail-server", {
      title: "Server failure",
      runtime: makeRuntime("failed"),
      lastVisitedAt: "2026-12-20T01:00:00.000Z",
      latestRun: legacyFailedThread.latestRun,
    });
    const serverKey = scopedThreadKey(scopeThreadRef(ENV_LOCAL, serverRewoundThread.id));
    const stillUnseen = deriveMultiColumnGroupChipBuckets({
      members: [serverRewoundThread],
      visibleThreadKeys: new Set(),
      localLastVisitedAtById: { [serverKey]: "2026-12-20T03:00:00.000Z" },
    });
    expect(stillUnseen[0]?.bucket).toBe("attention");
  });

  it("filters minimized group member thread cards out of the right dock while keeping tools and side chats", () => {
    const memberLocal = makeThread("t-member-1", { environmentId: ENV_LOCAL });
    const memberRemote = makeThread("t-member-remote", { environmentId: ENV_REMOTE });
    const sideChatCard = makeCard(
      { id: "thread:side-chat-1", kind: "thread", threadId: ThreadId.make("side-chat-1") },
      "chat",
    );
    const localMemberCard = makeCard(
      { id: "thread:t-member-1", kind: "thread", threadId: memberLocal.id },
      "chat",
    );
    const remoteMemberCard = makeCard(
      {
        id: "linked-thread:env-local:env-remote:t-member-remote",
        kind: "linked-thread",
        viaEnvironmentId: ENV_LOCAL,
        environmentId: ENV_REMOTE,
        threadId: memberRemote.id,
        label: "Remote",
        title: "Remote member",
      },
      "chat",
    );
    const browserCard = makeCard(
      { id: "browser:tab-1", kind: "preview", resourceId: "tab-1" },
      "browser",
    );
    const cards = [sideChatCard, localMemberCard, remoteMemberCard, browserCard];
    const activeRef = scopeThreadRef(ENV_LOCAL, ThreadId.make("t-main"));

    expect(filterNonGroupMinimizedCards(cards, activeRef, undefined)).toBe(cards);
    expect(
      filterNonGroupMinimizedCards(cards, activeRef, { members: [memberLocal, memberRemote] }).map(
        (card) => card.id,
      ),
    ).toEqual([sideChatCard.id, browserCard.id]);
  });
});
