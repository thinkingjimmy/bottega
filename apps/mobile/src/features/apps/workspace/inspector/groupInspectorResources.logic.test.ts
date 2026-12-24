/**
 * [INPUT]: Synthetic grouped and ungrouped thread artifacts, open-artifact catalogs across environments, and thread pull request links.
 * [OUTPUT]: Unit test coverage for full-group Open Artifacts aggregation, source-thread attribution, PR deduplication, live-observation overlay, and priority ordering.
 * [POS]: Guards groupInspectorResources.logic.ts for mobile Inspector Drawer and iPad third-column overview.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadArtifactResource } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { EnvironmentId, ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId, type OpenArtifactSummary } from "@t3tools/contracts/bottega";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveGroupInspectorArtifacts,
  deriveGroupInspectorPullRequests,
  type GroupArtifactMemberLike,
  type GroupPullRequestMemberLike,
} from "./groupInspectorResources.logic";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");
const PROJ_A = ProjectId.make("proj-a");
const PROJ_B = ProjectId.make("proj-b");

function makeTurnArtifact(id: string, title: string): ThreadArtifactResource {
  return {
    key: `turn:${id}`,
    itemId: TurnItemId.make(`item-${id}`),
    artifactId: id,
    artifactType: "design",
    title,
  };
}

function makeSummary(
  overrides: Partial<OpenArtifactSummary> & {
    readonly id: string;
    readonly title: string;
    readonly threadId: ThreadId | null;
  },
): OpenArtifactSummary {
  return {
    type: "docs",
    projectId: PROJ_A,
    projectName: "App",
    root: "/tmp/artifact",
    threadState: "active",
    threadTitle: null,
    pinned: false,
    createdAt: "2026-12-21T10:00:00.000Z",
    updatedAt: "2026-12-21T11:00:00.000Z",
    openedAt: null,
    thumbnailUrl: null,
    ...overrides,
    id: OpenArtifactId.make(overrides.id),
  };
}

function makePrLink(
  overrides: Partial<ThreadPullRequestLink> & {
    readonly number: number;
    readonly repository?: string;
    readonly state?: "open" | "merged" | "closed";
    readonly isDraft?: boolean;
    readonly title?: string;
    readonly updatedAt?: string;
  },
): ThreadPullRequestLink {
  const repo = overrides.repository ?? "acme/web";
  return {
    provider: "github",
    host: "github.com",
    repository: repo,
    number: overrides.number,
    url: `https://github.com/${repo}/pull/${overrides.number}`,
    source: overrides.source ?? "agent",
    linkedAt: overrides.linkedAt ?? "2026-12-21T10:00:00.000Z",
    stack: null,
    snapshot:
      overrides.snapshot !== undefined
        ? overrides.snapshot
        : {
            state: overrides.state ?? "open",
            isDraft: overrides.isDraft ?? false,
            title: overrides.title ?? `PR title ${overrides.number}`,
            updatedAt: overrides.updatedAt ?? "2026-12-21T11:00:00.000Z",
          },
  } as unknown as ThreadPullRequestLink;
}

describe("groupInspectorResources.logic", () => {
  it("preserves single-thread artifacts and returns no aggregated PRs when ungrouped", () => {
    const currentArtifact = makeTurnArtifact("art_current00001", "Checkout Mock");
    const artifacts = deriveGroupInspectorArtifacts({
      currentEnvironmentId: ENV_A,
      currentThreadId: ThreadId.make("t-current"),
      currentThreadArtifacts: [currentArtifact],
      groupMembers: [],
      openArtifactsByEnvironment: new Map([
        [
          ENV_A,
          [
            makeSummary({
              id: "art_other0000001",
              title: "Other Thread Doc",
              threadId: ThreadId.make("t-other"),
            }),
          ],
        ],
      ]),
      fallbackTitle: "Artifact",
    });

    expect(artifacts).toEqual([
      {
        key: "turn:art_current00001",
        environmentId: ENV_A,
        threadId: ThreadId.make("t-current"),
        itemId: TurnItemId.make("item-art_current00001"),
        artifactId: "art_current00001",
        artifactType: "design",
        title: "Checkout Mock",
      },
    ]);

    const prs = deriveGroupInspectorPullRequests({
      currentEnvironmentId: ENV_A,
      currentThreadId: ThreadId.make("t-current"),
      groupMembers: [],
    });
    expect(prs).toEqual([]);
  });

  it("aggregates Open Artifacts across non-archived group members across environments with source labels for siblings", () => {
    const currentId = ThreadId.make("t-current");
    const siblingAId = ThreadId.make("t-sibling-a");
    const siblingBId = ThreadId.make("t-sibling-b");
    const archivedId = ThreadId.make("t-archived");
    const outsiderId = ThreadId.make("t-outsider");

    const members: GroupArtifactMemberLike[] = [
      { environmentId: ENV_A, id: currentId, title: "Frontend Flow", archivedAt: null },
      { environmentId: ENV_A, id: siblingAId, title: "API Spec", archivedAt: null },
      { environmentId: ENV_B, id: siblingBId, title: "Mobile Perf", archivedAt: null },
      {
        environmentId: ENV_A,
        id: archivedId,
        title: "Archived Member",
        archivedAt: "2026-12-20T00:00:00.000Z",
      },
    ];

    const artifacts = deriveGroupInspectorArtifacts({
      currentEnvironmentId: ENV_A,
      currentThreadId: currentId,
      currentThreadArtifacts: [makeTurnArtifact("art_current00001", "Old Name")],
      groupMembers: members,
      openArtifactsByEnvironment: new Map([
        [
          ENV_A,
          [
            makeSummary({
              id: "art_current00001",
              title: "Renamed Checkout Mock",
              type: "design",
              threadId: currentId,
              updatedAt: "2026-12-21T11:30:00.000Z",
            }),
            makeSummary({
              id: "art_siblinga0001",
              title: "OpenAPI Contract",
              type: "docs",
              threadId: siblingAId,
              updatedAt: "2026-12-21T11:10:00.000Z",
            }),
            makeSummary({
              id: "art_archived0001",
              title: "Should Exclude Archived",
              threadId: archivedId,
              updatedAt: "2026-12-21T11:55:00.000Z",
            }),
            makeSummary({
              id: "art_outsider0001",
              title: "Should Exclude Outsider",
              threadId: outsiderId,
              updatedAt: "2026-12-21T11:59:00.000Z",
            }),
          ],
        ],
        [
          ENV_B,
          [
            makeSummary({
              id: "art_siblingb0001",
              title: "Perf Flamegraph",
              type: "data",
              threadId: siblingBId,
              updatedAt: "2026-12-21T11:45:00.000Z",
            }),
          ],
        ],
      ]),
      fallbackTitle: "Artifact",
    });

    // Sorted newest-first: siblingB (11:45) > current (11:30) > siblingA (11:10); archived & outsider excluded
    expect(artifacts.map((item) => item.artifactId)).toEqual([
      "art_siblingb0001",
      "art_current00001",
      "art_siblinga0001",
    ]);

    // Sibling artifacts have itemId: null and lightweight sourceThreadTitle
    expect(artifacts[0]).toMatchObject({
      environmentId: ENV_B,
      threadId: siblingBId,
      itemId: null,
      artifactType: "data",
      title: "Perf Flamegraph",
      sourceThreadTitle: "Mobile Perf",
    });

    // Current-thread artifact keeps its itemId, adopts fresher catalog title, and omits sourceThreadTitle
    expect(artifacts[1]).toMatchObject({
      environmentId: ENV_A,
      threadId: currentId,
      itemId: TurnItemId.make("item-art_current00001"),
      title: "Renamed Checkout Mock",
    });
    expect(artifacts[1]!.sourceThreadTitle).toBeUndefined();

    expect(artifacts[2]).toMatchObject({
      environmentId: ENV_A,
      threadId: siblingAId,
      itemId: null,
      title: "OpenAPI Contract",
      sourceThreadTitle: "API Spec",
    });
  });

  it("aggregates and deduplicates group PRs with current-thread priority, live reconciliation, and open-first ordering", () => {
    const currentId = ThreadId.make("t-current");
    const siblingId = ThreadId.make("t-sibling");
    const archivedId = ThreadId.make("t-archived");

    const sharedPr = makePrLink({
      number: 101,
      title: "Shared checkout PR",
      state: "open",
      updatedAt: "2026-12-21T11:20:00.000Z",
    });
    const siblingDraftPr = makePrLink({
      number: 102,
      repository: "acme/api",
      title: "Draft billing migration",
      state: "open",
      isDraft: true,
      updatedAt: "2026-12-21T11:40:00.000Z",
    });
    const siblingMergedPr = makePrLink({
      number: 99,
      repository: "acme/api",
      title: "Prep refactor",
      state: "merged",
      updatedAt: "2026-12-21T11:50:00.000Z",
    });
    const dismissedPr = makePrLink({
      number: 88,
      source: "stack-dismissed",
      title: "Dismissed PR",
    });
    const archivedPr = makePrLink({
      number: 77,
      title: "Archived member PR",
    });

    const members: GroupPullRequestMemberLike[] = [
      // Sibling listed BEFORE current to prove current-thread ownership wins on shared PRs.
      {
        environmentId: ENV_B,
        id: siblingId,
        projectId: PROJ_B,
        title: "Backend API",
        archivedAt: null,
        pullRequests: [sharedPr, siblingDraftPr, siblingMergedPr, dismissedPr],
      },
      {
        environmentId: ENV_A,
        id: currentId,
        projectId: PROJ_A,
        title: "Frontend Cart",
        archivedAt: null,
        pullRequests: [sharedPr],
      },
      {
        environmentId: ENV_A,
        id: archivedId,
        projectId: PROJ_A,
        title: "Archived",
        archivedAt: "2026-12-20T00:00:00.000Z",
        pullRequests: [archivedPr],
      },
    ];

    const prs = deriveGroupInspectorPullRequests({
      currentEnvironmentId: ENV_A,
      currentThreadId: currentId,
      groupMembers: members,
      reconcileLinks: (_envId, links) =>
        links.map((link) =>
          link.number === 101
            ? {
                ...link,
                snapshot: {
                  ...link.snapshot!,
                  title: "Shared checkout PR (live)",
                },
              }
            : link,
        ),
    });

    // Open PRs sort ahead of draft and merged PRs; dismissed and archived entries are excluded.
    expect(prs.map((pr) => pr.link.number)).toEqual([101, 102, 99]);

    // Shared PR belongs to current thread without sibling label and carries reconciled live title
    expect(prs[0]).toMatchObject({
      environmentId: ENV_A,
      projectId: PROJ_A,
      threadId: currentId,
      title: "Shared checkout PR (live)",
      state: "open",
    });
    expect(prs[0]!.sourceThreadTitle).toBeUndefined();

    // Sibling PRs preserve sibling environment/project context and lightweight source thread title
    expect(prs[1]).toMatchObject({
      environmentId: ENV_B,
      projectId: PROJ_B,
      threadId: siblingId,
      state: "draft",
      sourceThreadTitle: "Backend API",
    });
    expect(prs[2]).toMatchObject({
      environmentId: ENV_B,
      projectId: PROJ_B,
      threadId: siblingId,
      state: "merged",
      sourceThreadTitle: "Backend API",
    });
  });
});
