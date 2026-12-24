/**
 * [INPUT]: Current thread turn-derived artifacts, non-archived group member shells, open-artifact catalogs by environment, and optional live PR observation reconciler.
 * [OUTPUT]: Aggregated mobile inspector artifact resources (with lightweight source thread names for siblings) and deduplicated group pull request resources.
 * [POS]: Pure projection logic for ThreadInspectorLauncherSheet and wide ThreadInspectorOverview when viewing a grouped thread.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadArtifactResource } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  linkedPullRequestMenuTitle,
  threadPullRequestKeyOf,
  threadPullRequestsOf,
  visibleThreadPullRequests,
} from "@t3tools/client-runtime/thread-pull-requests";
import type {
  EnvironmentId,
  ProjectId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactSummary, OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";

import { scopedThreadKey } from "../../../../lib/scopedEntities";

export interface MobileInspectorArtifactResource {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** Present for artifacts discovered in the current thread's turn items; null for sibling catalog artifacts. */
  readonly itemId: TurnItemId | null;
  readonly artifactId: string;
  readonly artifactType?: OpenArtifactTypeId | undefined;
  readonly title: string;
  /** Lightweight source thread title shown only on artifacts produced by sibling group members. */
  readonly sourceThreadTitle?: string | undefined;
}

export type MobileInspectorPullRequestState = "open" | "draft" | "merged" | "closed";

export interface MobileInspectorPullRequestResource {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly link: ThreadPullRequestLink;
  readonly title: string;
  readonly numberLabel: string;
  readonly state: MobileInspectorPullRequestState;
  /** Lightweight source thread title shown only when the PR belongs to sibling thread(s) in the group. */
  readonly sourceThreadTitle?: string | undefined;
}

export type GroupArtifactMemberLike = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "title" | "archivedAt"
>;

export type GroupPullRequestMemberLike = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "projectId" | "title" | "archivedAt" | "pullRequests"
> &
  Partial<Pick<EnvironmentThreadShell, "linkedPullRequest">>;

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso) return -Infinity;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : -Infinity;
}

function artifactDedupKey(environmentId: EnvironmentId, artifactId: string): string {
  return `${environmentId}:${artifactId}`;
}

function resolvePullRequestState(link: ThreadPullRequestLink): MobileInspectorPullRequestState {
  const snapshot = link.snapshot;
  if (snapshot === null) return "open";
  if (snapshot.state === "merged") return "merged";
  if (snapshot.state === "closed") return "closed";
  return snapshot.isDraft ? "draft" : "open";
}

function pullRequestStateRank(state: MobileInspectorPullRequestState): number {
  switch (state) {
    case "open":
      return 0;
    case "draft":
      return 1;
    case "merged":
      return 2;
    case "closed":
      return 3;
  }
}

/**
 * Merges the active thread's turn-item artifacts with Open Artifacts across every non-archived
 * member of its group. Current-thread artifacts keep their `itemId` and omit `sourceThreadTitle`;
 * sibling-thread artifacts carry a lightweight `sourceThreadTitle`.
 */
export function deriveGroupInspectorArtifacts(input: {
  readonly currentEnvironmentId: EnvironmentId;
  readonly currentThreadId: ThreadId;
  readonly currentThreadArtifacts: ReadonlyArray<ThreadArtifactResource>;
  readonly groupMembers: ReadonlyArray<GroupArtifactMemberLike>;
  readonly openArtifactsByEnvironment: ReadonlyMap<
    EnvironmentId,
    ReadonlyArray<OpenArtifactSummary>
  >;
  readonly fallbackTitle: string;
}): ReadonlyArray<MobileInspectorArtifactResource> {
  if (input.groupMembers.length === 0) {
    return input.currentThreadArtifacts.map((artifact) => ({
      key: artifact.key,
      environmentId: input.currentEnvironmentId,
      threadId: input.currentThreadId,
      itemId: artifact.itemId,
      artifactId: artifact.artifactId,
      ...(artifact.artifactType ? { artifactType: artifact.artifactType } : {}),
      title: artifact.title,
    }));
  }

  const memberByKey = new Map<string, GroupArtifactMemberLike>();
  const environmentIds = new Set<EnvironmentId>();
  for (const member of input.groupMembers) {
    if (member.archivedAt !== null) continue;
    memberByKey.set(scopedThreadKey(member.environmentId, member.id), member);
    environmentIds.add(member.environmentId);
  }

  const currentCatalogById = new Map<string, OpenArtifactSummary>();
  for (const summary of input.openArtifactsByEnvironment.get(input.currentEnvironmentId) ?? []) {
    currentCatalogById.set(summary.id, summary);
  }

  interface RankedArtifact {
    readonly resource: MobileInspectorArtifactResource;
    readonly sortMs: number;
    readonly isCurrent: boolean;
    readonly order: number;
  }

  const seen = new Set<string>();
  const ranked: RankedArtifact[] = [];
  let order = 0;

  for (const artifact of input.currentThreadArtifacts) {
    const dedup = artifactDedupKey(input.currentEnvironmentId, artifact.artifactId);
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    const catalog = currentCatalogById.get(artifact.artifactId);
    const title = catalog?.title.trim() || artifact.title || input.fallbackTitle;
    const artifactType = catalog?.type ?? artifact.artifactType;
    ranked.push({
      resource: {
        key: `artifact:${input.currentEnvironmentId}:${artifact.artifactId}`,
        environmentId: input.currentEnvironmentId,
        threadId: input.currentThreadId,
        itemId: artifact.itemId,
        artifactId: artifact.artifactId,
        ...(artifactType ? { artifactType } : {}),
        title,
      },
      sortMs: parseIsoMs(catalog?.updatedAt ?? catalog?.createdAt),
      isCurrent: true,
      order: order++,
    });
  }

  for (const envId of environmentIds) {
    const summaries = input.openArtifactsByEnvironment.get(envId) ?? [];
    for (const summary of summaries) {
      if (summary.threadId === null) continue;
      const member = memberByKey.get(scopedThreadKey(envId, summary.threadId));
      if (!member) continue;
      const dedup = artifactDedupKey(envId, summary.id);
      if (seen.has(dedup)) continue;
      seen.add(dedup);

      const isCurrent =
        envId === input.currentEnvironmentId && summary.threadId === input.currentThreadId;
      const sourceThreadTitle = isCurrent
        ? undefined
        : member.title.trim() || summary.threadTitle?.trim() || undefined;
      ranked.push({
        resource: {
          key: `artifact:${envId}:${summary.id}`,
          environmentId: envId,
          threadId: summary.threadId,
          itemId: null,
          artifactId: summary.id,
          artifactType: summary.type,
          title: summary.title.trim() || input.fallbackTitle,
          ...(sourceThreadTitle ? { sourceThreadTitle } : {}),
        },
        sortMs: parseIsoMs(summary.updatedAt ?? summary.createdAt),
        isCurrent,
        order: order++,
      });
    }
  }

  ranked.sort((left, right) => {
    if (left.sortMs !== right.sortMs) {
      // Keep current-thread turn artifacts without a catalog timestamp ahead of undated items.
      if (left.sortMs === -Infinity && right.sortMs === -Infinity) {
        if (left.isCurrent !== right.isCurrent) return left.isCurrent ? -1 : 1;
      } else {
        return right.sortMs - left.sortMs;
      }
    }
    if (left.isCurrent !== right.isCurrent) return left.isCurrent ? -1 : 1;
    return left.order - right.order;
  });

  return ranked.map((entry) => entry.resource);
}

/**
 * Aggregates visible pull requests across all non-archived members of a thread group,
 * deduplicating by canonical PR key (preferring current-thread ownership when shared)
 * and sorting open/draft PRs ahead of merged/closed ones.
 */
export function deriveGroupInspectorPullRequests(input: {
  readonly currentEnvironmentId: EnvironmentId;
  readonly currentThreadId: ThreadId;
  readonly groupMembers: ReadonlyArray<GroupPullRequestMemberLike>;
  readonly reconcileLinks?: (
    environmentId: EnvironmentId,
    links: ReadonlyArray<ThreadPullRequestLink>,
  ) => ReadonlyArray<ThreadPullRequestLink>;
}): ReadonlyArray<MobileInspectorPullRequestResource> {
  if (input.groupMembers.length === 0) return [];

  const currentKey = scopedThreadKey(input.currentEnvironmentId, input.currentThreadId);
  const nonArchived = input.groupMembers.filter((member) => member.archivedAt === null);
  // Process the currently viewed thread first so shared PRs omit the sibling source badge.
  const orderedMembers = [
    ...nonArchived.filter(
      (member) => scopedThreadKey(member.environmentId, member.id) === currentKey,
    ),
    ...nonArchived.filter(
      (member) => scopedThreadKey(member.environmentId, member.id) !== currentKey,
    ),
  ];

  interface RankedPullRequest {
    readonly resource: MobileInspectorPullRequestResource;
    readonly rank: number;
    readonly sortMs: number;
    readonly isCurrent: boolean;
    readonly order: number;
  }

  const seenPrKeys = new Set<string>();
  const ranked: RankedPullRequest[] = [];
  let order = 0;

  for (const member of orderedMembers) {
    const visible = visibleThreadPullRequests(threadPullRequestsOf(member));
    if (visible.length === 0) continue;
    const links = input.reconcileLinks
      ? input.reconcileLinks(member.environmentId, visible)
      : visible;
    const isCurrent = scopedThreadKey(member.environmentId, member.id) === currentKey;
    const sourceThreadTitle = isCurrent ? undefined : member.title.trim() || undefined;

    for (const link of links) {
      const prKey = threadPullRequestKeyOf(link);
      if (seenPrKeys.has(prKey)) continue;
      seenPrKeys.add(prKey);

      const state = resolvePullRequestState(link);
      const numberLabel = linkedPullRequestMenuTitle(link);
      const title = link.snapshot?.title?.trim() || numberLabel;
      ranked.push({
        resource: {
          key: `pr:${prKey}`,
          environmentId: member.environmentId,
          projectId: member.projectId,
          threadId: member.id,
          link,
          title,
          numberLabel,
          state,
          ...(sourceThreadTitle ? { sourceThreadTitle } : {}),
        },
        rank: pullRequestStateRank(state),
        sortMs: parseIsoMs(link.snapshot?.updatedAt ?? link.linkedAt),
        isCurrent,
        order: order++,
      });
    }
  }

  ranked.sort((left, right) => {
    if (left.rank !== right.rank) return left.rank - right.rank;
    if (left.sortMs !== right.sortMs) return right.sortMs - left.sortMs;
    if (left.isCurrent !== right.isCurrent) return left.isCurrent ? -1 : 1;
    return left.order - right.order;
  });

  return ranked.map((entry) => entry.resource);
}
