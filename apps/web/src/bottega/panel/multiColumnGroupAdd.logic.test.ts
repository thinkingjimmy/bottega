/**
 * [INPUT]: multiColumnGroupAdd.logic and synthetic thread shells, OpenArtifactSummary, ThreadArtifactResource, and checkout target fixtures.
 * [OUTPUT]: Unit tests for group environment collection, group artifact aggregation & deduplication, group PR aggregation, and Option B checkout menu resolution.
 * [POS]: Unit coverage beside apps/web/src/bottega/panel/multiColumnGroupAdd.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadArtifactResource } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId, type OpenArtifactSummary } from "@t3tools/contracts/bottega";
import { IssueTrackerKind } from "@t3tools/contracts/issue";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import {
  aggregateGroupLinkedItems,
  collectGroupEnvironmentIds,
  deriveMultiColumnGroupArtifacts,
  deriveMultiColumnGroupPullRequests,
  resolveMultiColumnGroupCheckoutAction,
} from "./multiColumnGroupAdd.logic";
import type { MultiColumnGroupCheckoutTarget } from "./multiColumnGroupTypes";

const ENV_LOCAL = EnvironmentId.make("env-local");
const ENV_REMOTE = EnvironmentId.make("env-remote");
const PROJECT_A = ProjectId.make("project-a");
const PROJECT_B = ProjectId.make("project-b");
const PROVIDER_ID = ProviderInstanceId.make("provider-1");

function makeThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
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
    lastVisitedAt: null,
    deletedAt: null,
    source: { pendingRuntimeRequest: null },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

function makeOpenArtifact(
  id: string,
  overrides: Partial<OpenArtifactSummary> = {},
): OpenArtifactSummary {
  return {
    id: OpenArtifactId.make(id),
    title: `Artifact ${id}`,
    type: "design",
    projectId: PROJECT_A,
    projectName: "Bottega",
    root: "/repo",
    threadId: ThreadId.make("t-1"),
    threadState: "active",
    threadTitle: "Fallback Title",
    pinned: false,
    createdAt: "2026-12-20T01:00:00.000Z",
    updatedAt: "2026-12-20T02:00:00.000Z",
    openedAt: null,
    thumbnailUrl: null,
    ...overrides,
  };
}

function makePrLink(
  number: number,
  overrides: Partial<ThreadPullRequestLink> = {},
): ThreadPullRequestLink {
  return {
    provider: "github",
    host: "github.com",
    repository: "acme/bottega",
    number,
    url: `https://github.com/acme/bottega/pull/${number}`,
    source: "manual",
    linkedAt: "2026-12-20T01:00:00.000Z",
    snapshot: {
      state: "open",
      title: `PR #${number}`,
      headBranch: `feat-${number}`,
      baseBranch: "main",
      isDraft: false,
      mergeability: "mergeable",
      reviewDecision: null,
      checksState: "passing",
      updatedAt: "2026-12-20T02:00:00.000Z",
      syncedAt: "2026-12-20T02:00:00.000Z",
    },
    stack: null,
    ...overrides,
  } as unknown as ThreadPullRequestLink;
}

function makeCheckoutTarget(
  key: string,
  threadId: string,
  overrides: Partial<MultiColumnGroupCheckoutTarget> = {},
): MultiColumnGroupCheckoutTarget {
  return {
    key,
    threadRef: scopeThreadRef(ENV_LOCAL, ThreadId.make(threadId)),
    label: `Target ${threadId}`,
    filesAvailable: true,
    diffAvailable: true,
    terminalAvailable: true,
    ...overrides,
  };
}

describe("multiColumnGroupAdd.logic", () => {
  it("collects unique live member environment IDs and falls back when empty", () => {
    const localA = makeThread("t-1", { environmentId: ENV_LOCAL });
    const remote = makeThread("t-2", { environmentId: ENV_REMOTE });
    const archivedRemote = makeThread("t-3", {
      environmentId: EnvironmentId.make("env-archived"),
      archivedAt: "2026-12-20T05:00:00.000Z",
    });

    expect(collectGroupEnvironmentIds([localA, remote, localA, archivedRemote], ENV_LOCAL)).toEqual(
      [ENV_LOCAL, ENV_REMOTE],
    );
    expect(collectGroupEnvironmentIds([archivedRemote], ENV_LOCAL)).toEqual([ENV_LOCAL]);
  });

  it("aggregates Open Artifacts across group members, merges active timeline previews, deduplicates, and flags multi-source", () => {
    const memberA = makeThread("t-a", { title: "Design exploration" });
    const memberB = makeThread("t-b", { title: "Pricing sheet" });
    const outsider = makeThread("t-other", { title: "Unrelated" });

    const activeTimeline: ThreadArtifactResource[] = [
      {
        key: "art_shared1234567",
        itemId: TurnItemId.make("item-shared"),
        artifactId: "art_shared1234567",
        artifactType: "design",
        title: "Old local title",
      },
      {
        key: "preview-only-1",
        itemId: TurnItemId.make("item-preview-only"),
        artifactId: "preview-only-1",
        artifactType: "docs",
        title: "Timeline-only preview",
      },
    ];

    const openArtifacts: OpenArtifactSummary[] = [
      makeOpenArtifact("art_shared1234567", {
        title: "Landing mock",
        type: "design",
        threadId: memberA.id,
        updatedAt: "2026-12-20T03:00:00.000Z",
      }),
      makeOpenArtifact("art_memberb123456", {
        title: "Q4 Model",
        type: "sheets",
        threadId: memberB.id,
        updatedAt: "2026-12-20T05:00:00.000Z",
      }),
      makeOpenArtifact("art_outsider12345", {
        title: "Should be excluded",
        threadId: outsider.id,
        updatedAt: "2026-12-20T06:00:00.000Z",
      }),
      makeOpenArtifact("art_orphan1234567", {
        title: "No thread",
        threadId: null,
        updatedAt: "2026-12-20T07:00:00.000Z",
      }),
    ];

    const result = deriveMultiColumnGroupArtifacts({
      activeThreadRef: scopeThreadRef(ENV_LOCAL, memberA.id),
      activeThreadArtifacts: activeTimeline,
      openArtifactsByEnvironment: [{ environmentId: ENV_LOCAL, artifacts: openArtifacts }],
      groupMembers: [memberA, memberB],
    });

    expect(result.hasMultipleSources).toBe(true);
    expect(
      result.artifacts.map((entry) => ({
        artifactId: entry.artifactId,
        title: entry.title,
        itemId: entry.itemId,
        sourceThreadTitle: entry.sourceThreadTitle,
      })),
    ).toEqual([
      {
        artifactId: "art_memberb123456",
        title: "Q4 Model",
        itemId: undefined,
        sourceThreadTitle: "Pricing sheet",
      },
      {
        artifactId: "art_shared1234567",
        title: "Landing mock",
        itemId: TurnItemId.make("item-shared"),
        sourceThreadTitle: "Design exploration",
      },
      {
        artifactId: "preview-only-1",
        title: "Timeline-only preview",
        itemId: TurnItemId.make("item-preview-only"),
        sourceThreadTitle: "Design exploration",
      },
    ]);

    // Single source across multiple artifacts keeps hasMultipleSources false.
    const singleSource = deriveMultiColumnGroupArtifacts({
      activeThreadRef: scopeThreadRef(ENV_LOCAL, memberA.id),
      activeThreadArtifacts: activeTimeline,
      openArtifactsByEnvironment: [{ environmentId: ENV_LOCAL, artifacts: [openArtifacts[0]!] }],
      groupMembers: [memberA, memberB],
    });
    expect(singleSource.hasMultipleSources).toBe(false);
    expect(singleSource.artifacts).toHaveLength(2);
  });

  it("aggregates and deduplicates PRs across group members with open PRs ordered first", () => {
    const mergedPr = makePrLink(10, {
      snapshot: {
        state: "merged",
        title: "Initial setup",
        headBranch: "setup",
        baseBranch: "main",
        isDraft: false,
        mergeability: "mergeable",
        reviewDecision: "approved",
        checksState: "passing",
        updatedAt: "2026-12-20T01:00:00.000Z",
        syncedAt: "2026-12-20T01:00:00.000Z",
      },
    });
    const openPr = makePrLink(42);
    const dismissedPr = makePrLink(99, { source: "stack-dismissed" });

    const memberA = makeThread("t-a", {
      title: "Backend PR",
      pullRequests: [mergedPr, dismissedPr],
    });
    const memberB = makeThread("t-b", {
      title: "Frontend PR",
      pullRequests: [openPr, mergedPr],
    });
    const memberC = makeThread("t-c", {
      title: "Legacy PR",
      pullRequests: [],
      linkedPullRequest: {
        projectId: PROJECT_B,
        repository: "acme/bottega",
        number: 55,
        url: "https://github.com/acme/bottega/pull/55",
      },
    });

    const result = deriveMultiColumnGroupPullRequests([memberA, memberB, memberC]);
    expect(result.hasMultipleSources).toBe(true);
    expect(
      result.pullRequests.map((entry) => ({
        number: entry.number,
        state: entry.state,
        sourceThreadTitle: entry.sourceThreadTitle,
      })),
    ).toEqual([
      { number: 42, state: "open", sourceThreadTitle: "Frontend PR" },
      { number: 55, state: null, sourceThreadTitle: "Legacy PR" },
      { number: 10, state: "merged", sourceThreadTitle: "Backend PR" },
    ]);
  });

  it("applies Option B checkout resolution: direct for <= 1 unique checkout, submenu for >= 2", () => {
    const sharedA = makeCheckoutTarget("env-local:project-a:/wt/main", "t-1", {
      label: "Main checkout",
      diffAvailable: false,
    });
    const sharedADuplicate = makeCheckoutTarget("env-local:project-a:/wt/main", "t-2", {
      label: "Main checkout (git)",
      diffAvailable: true,
    });
    const worktreeB = makeCheckoutTarget("env-local:project-a:/wt/feat-auth", "t-3", {
      label: "Auth worktree",
      sublabel: "feat/auth",
      diffAvailable: false,
    });

    // Empty targets fall back to single-thread availability.
    expect(
      resolveMultiColumnGroupCheckoutAction({
        tool: "files",
        checkoutTargets: [],
        fallbackAvailable: true,
      }),
    ).toEqual({ mode: "direct", available: true, target: null });

    // Duplicate keys collapse into 1 direct target, keeping the entry where the tool is available.
    expect(
      resolveMultiColumnGroupCheckoutAction({
        tool: "diff",
        checkoutTargets: [sharedA, sharedADuplicate],
        fallbackAvailable: false,
      }),
    ).toEqual({
      mode: "direct",
      available: true,
      target: sharedADuplicate,
    });

    // >= 2 distinct available checkouts switch to submenu mode.
    const multiFiles = resolveMultiColumnGroupCheckoutAction({
      tool: "files",
      checkoutTargets: [sharedA, sharedADuplicate, worktreeB],
      fallbackAvailable: true,
    });
    expect(multiFiles.mode).toBe("submenu");
    if (multiFiles.mode === "submenu") {
      expect(multiFiles.targets.map((target) => target.key)).toEqual([
        "env-local:project-a:/wt/main",
        "env-local:project-a:/wt/feat-auth",
      ]);
    }

    // Only 1 of the 2 checkouts supports diff -> stays direct on that 1 target.
    expect(
      resolveMultiColumnGroupCheckoutAction({
        tool: "diff",
        checkoutTargets: [sharedADuplicate, worktreeB],
        fallbackAvailable: true,
      }),
    ).toEqual({
      mode: "direct",
      available: true,
      target: sharedADuplicate,
    });

    // 0 of the provided targets support terminal -> disabled direct item.
    expect(
      resolveMultiColumnGroupCheckoutAction({
        tool: "terminal",
        checkoutTargets: [
          makeCheckoutTarget("k-1", "t-1", { terminalAvailable: false }),
          makeCheckoutTarget("k-2", "t-2", { terminalAvailable: false }),
        ],
        fallbackAvailable: true,
      }),
    ).toEqual({ mode: "direct", available: false, target: null });
  });

  it("aggregates linked PRs and issues across environments and lets visible PR links win over stack-dismissed", () => {
    const dismissedOnHost = makePrLink(42, { source: "stack-dismissed" });
    const visibleOnSibling = makePrLink(42, { source: "manual" });
    const remotePr = makePrLink(77, { source: "created" });

    const host = makeThread("t-host", {
      environmentId: ENV_LOCAL,
      projectId: PROJECT_A,
      pullRequests: [dismissedOnHost],
    });
    const siblingSameEnv = makeThread("t-sib", {
      environmentId: ENV_LOCAL,
      projectId: PROJECT_A,
      pullRequests: [visibleOnSibling],
    });
    const remoteMember = makeThread("t-remote", {
      environmentId: ENV_REMOTE,
      projectId: PROJECT_B,
      pullRequests: [remotePr],
      issues: [
        {
          tracker: IssueTrackerKind.make("github"),
          host: "github.com",
          scope: "acme/bottega",
          key: "99",
          projectId: PROJECT_B,
          displayKey: "#99",
          url: "https://github.com/acme/bottega/issues/99",
          title: "Remote issue",
          linkedAt: "2026-12-20T04:00:00.000Z",
          source: "manual",
        },
      ],
    });

    const aggregated = aggregateGroupLinkedItems([host, siblingSameEnv, remoteMember]);

    expect(
      aggregated.rawPullRequests.map((link) => ({ number: link.number, source: link.source })),
    ).toEqual([
      { number: 42, source: "manual" },
      { number: 77, source: "created" },
    ]);
    expect(aggregated.ownerByPullRequestKey.get("github.com/acme/bottega#42")?.threadRef).toEqual(
      scopeThreadRef(ENV_LOCAL, siblingSameEnv.id),
    );
    expect(aggregated.ownerByPullRequestKey.get("github.com/acme/bottega#77")?.threadRef).toEqual(
      scopeThreadRef(ENV_REMOTE, remoteMember.id),
    );
    expect(aggregated.issues).toHaveLength(1);
    expect([...aggregated.ownerEnvironmentByIssueKey.values()]).toEqual([ENV_REMOTE]);
  });
});
