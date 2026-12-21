/**
 * [INPUT]: Group members, active thread timeline artifacts, per-environment Open Artifact lists, and checkout targets.
 * [OUTPUT]: Pure group-wide artifact aggregation, group-wide PR aggregation, and Option B checkout menu resolution for Files/Diff/Terminal.
 * [POS]: Logic layer for MultiColumnAddMenu when operating inside a multi-column thread group.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadArtifactResource } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  legacyThreadPullRequestKey,
  threadPullRequestKeyOf,
  visibleThreadPullRequests,
} from "@t3tools/client-runtime/thread-pull-requests";
import {
  threadIssueKeyOf,
  type EnvironmentId,
  type OpenArtifactSummary,
  type OpenArtifactTypeId,
  type ProjectId,
  type ScopedThreadRef,
  type ThreadId,
  type ThreadIssueLink,
  type ThreadPullRequestLink,
  type TurnItemId,
} from "@t3tools/contracts";

import type { MultiColumnGroupCheckoutTarget } from "./multiColumnGroupTypes";

export interface OpenArtifactListByEnvironment {
  readonly environmentId: EnvironmentId;
  readonly artifacts: ReadonlyArray<OpenArtifactSummary>;
}

export interface MultiColumnGroupArtifactEntry {
  readonly key: string;
  readonly artifactId: string;
  readonly artifactType?: OpenArtifactTypeId | undefined;
  readonly title: string;
  /** Persisted turn item ID when the artifact is present in the active thread's timeline. */
  readonly itemId?: TurnItemId | undefined;
  readonly environmentId: EnvironmentId;
  readonly sourceThreadId: ThreadId | null;
  readonly sourceThreadTitle: string | null;
  readonly summary?: OpenArtifactSummary | undefined;
}

export interface MultiColumnGroupArtifactsResult {
  readonly artifacts: readonly MultiColumnGroupArtifactEntry[];
  /** True when listed artifacts originate from >= 2 distinct threads. */
  readonly hasMultipleSources: boolean;
}

export interface MultiColumnGroupPullRequestEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly host?: string | undefined;
  readonly repository: string;
  readonly number: number;
  readonly url: string;
  readonly title: string | null;
  readonly state: "open" | "merged" | "closed" | null;
  readonly isDraft: boolean;
  readonly sourceThreadRef: ScopedThreadRef;
  readonly sourceThreadTitle: string | null;
}

export interface MultiColumnGroupPullRequestsResult {
  readonly pullRequests: readonly MultiColumnGroupPullRequestEntry[];
  /** True when listed pull requests originate from >= 2 distinct threads. */
  readonly hasMultipleSources: boolean;
}

export type MultiColumnGroupCheckoutTool = "files" | "diff" | "terminal";

export type MultiColumnGroupCheckoutAction =
  | {
      readonly mode: "direct";
      readonly available: boolean;
      readonly target: MultiColumnGroupCheckoutTarget | null;
    }
  | {
      readonly mode: "submenu";
      readonly available: true;
      readonly targets: readonly MultiColumnGroupCheckoutTarget[];
    };

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function isoTimeMs(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function isLiveMember(member: EnvironmentThreadShell): boolean {
  return member.archivedAt == null && member.deletedAt == null;
}

/**
 * Returns deduplicated environment IDs spanned by live group members, preserving order.
 */
export function collectGroupEnvironmentIds(
  members: readonly EnvironmentThreadShell[],
  fallbackEnvironmentId: EnvironmentId,
): readonly EnvironmentId[] {
  const seen = new Set<EnvironmentId>();
  const result: EnvironmentId[] = [];
  for (const member of members) {
    if (!isLiveMember(member)) continue;
    if (seen.has(member.environmentId)) continue;
    seen.add(member.environmentId);
    result.push(member.environmentId);
  }
  if (result.length === 0) {
    result.push(fallbackEnvironmentId);
  }
  return result;
}

/**
 * Aggregates Open Artifacts from `openArtifactList` belonging to any member thread in the group
 * and merges timeline preview items from the active thread, deduplicating by artifact ID and
 * annotating each entry with its source thread title.
 */
export function deriveMultiColumnGroupArtifacts(input: {
  readonly activeThreadRef: ScopedThreadRef;
  readonly activeThreadArtifacts: ReadonlyArray<ThreadArtifactResource>;
  readonly openArtifactsByEnvironment: ReadonlyArray<OpenArtifactListByEnvironment>;
  readonly groupMembers: readonly EnvironmentThreadShell[];
}): MultiColumnGroupArtifactsResult {
  const memberByKey = new Map<string, EnvironmentThreadShell>();
  for (const member of input.groupMembers) {
    if (!isLiveMember(member)) continue;
    const key = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
    if (!memberByKey.has(key)) memberByKey.set(key, member);
  }

  const activeByArtifactId = new Map<string, ThreadArtifactResource>();
  for (const resource of input.activeThreadArtifacts) {
    if (!activeByArtifactId.has(resource.artifactId)) {
      activeByArtifactId.set(resource.artifactId, resource);
    }
  }

  const matchedSummaries: Array<{
    readonly environmentId: EnvironmentId;
    readonly summary: OpenArtifactSummary;
    readonly member: EnvironmentThreadShell;
  }> = [];

  for (const envGroup of input.openArtifactsByEnvironment) {
    for (const summary of envGroup.artifacts) {
      if (summary.threadId === null) continue;
      const memberKey = scopedThreadKey(scopeThreadRef(envGroup.environmentId, summary.threadId));
      const member = memberByKey.get(memberKey);
      if (!member) continue;
      matchedSummaries.push({ environmentId: envGroup.environmentId, summary, member });
    }
  }

  matchedSummaries.sort((left, right) => {
    const updatedDelta = isoTimeMs(right.summary.updatedAt) - isoTimeMs(left.summary.updatedAt);
    if (updatedDelta !== 0) return updatedDelta;
    const createdDelta = isoTimeMs(right.summary.createdAt) - isoTimeMs(left.summary.createdAt);
    if (createdDelta !== 0) return createdDelta;
    return left.summary.id < right.summary.id ? -1 : left.summary.id > right.summary.id ? 1 : 0;
  });

  const seenArtifactKeys = new Set<string>();
  const entries: MultiColumnGroupArtifactEntry[] = [];

  for (const { environmentId, summary, member } of matchedSummaries) {
    const dedupKey = `${environmentId}:${summary.id}`;
    if (seenArtifactKeys.has(dedupKey)) continue;
    seenArtifactKeys.add(dedupKey);

    const activeMatch =
      environmentId === input.activeThreadRef.environmentId
        ? activeByArtifactId.get(summary.id)
        : undefined;
    const sourceThreadTitle = nonEmpty(member.title) ?? nonEmpty(summary.threadTitle);
    const title = nonEmpty(summary.title) ?? nonEmpty(activeMatch?.title) ?? summary.id;

    entries.push({
      key: dedupKey,
      artifactId: summary.id,
      artifactType: summary.type,
      title,
      ...(activeMatch ? { itemId: activeMatch.itemId } : {}),
      environmentId,
      sourceThreadId: summary.threadId,
      sourceThreadTitle,
      summary,
    });
  }

  const activeMember = memberByKey.get(scopedThreadKey(input.activeThreadRef));
  const activeThreadTitle = nonEmpty(activeMember?.title);

  for (const resource of input.activeThreadArtifacts) {
    const dedupKey = `${input.activeThreadRef.environmentId}:${resource.artifactId}`;
    if (seenArtifactKeys.has(dedupKey)) continue;
    seenArtifactKeys.add(dedupKey);

    entries.push({
      key: dedupKey,
      artifactId: resource.artifactId,
      artifactType: resource.artifactType,
      title: resource.title,
      itemId: resource.itemId,
      environmentId: input.activeThreadRef.environmentId,
      sourceThreadId: input.activeThreadRef.threadId,
      sourceThreadTitle: activeThreadTitle,
    });
  }

  const distinctSources = new Set<string>();
  for (const entry of entries) {
    if (entry.sourceThreadId === null) continue;
    distinctSources.add(scopedThreadKey(scopeThreadRef(entry.environmentId, entry.sourceThreadId)));
  }

  return {
    artifacts: entries,
    hasMultipleSources: distinctSources.size >= 2,
  };
}

/**
 * Aggregates and deduplicates visible pull requests across all live member threads of a group,
 * ordering open PRs before merged or closed ones.
 */
export function deriveMultiColumnGroupPullRequests(
  members: readonly EnvironmentThreadShell[],
): MultiColumnGroupPullRequestsResult {
  const seenPrKeys = new Set<string>();
  const collected: Array<{
    readonly entry: MultiColumnGroupPullRequestEntry;
    readonly order: number;
  }> = [];
  let order = 0;

  for (const member of members) {
    if (!isLiveMember(member)) continue;
    const sourceThreadRef = scopeThreadRef(member.environmentId, member.id);
    const sourceThreadTitle = nonEmpty(member.title);
    const visible = visibleThreadPullRequests(member.pullRequests);

    if (visible.length > 0) {
      for (const link of visible) {
        const prKey = threadPullRequestKeyOf(link);
        if (seenPrKeys.has(prKey)) continue;
        seenPrKeys.add(prKey);
        collected.push({
          order: order++,
          entry: {
            key: prKey,
            environmentId: member.environmentId,
            projectId: member.projectId,
            host: link.host,
            repository: link.repository,
            number: link.number,
            url: link.url,
            title: nonEmpty(link.snapshot?.title),
            state: link.snapshot?.state ?? null,
            isDraft: link.snapshot?.isDraft ?? false,
            sourceThreadRef,
            sourceThreadTitle,
          },
        });
      }
      continue;
    }

    const legacy = member.linkedPullRequest ?? member.branchPullRequest;
    if (legacy) {
      const prKey = threadPullRequestKeyOf(legacyThreadPullRequestKey(legacy));
      if (seenPrKeys.has(prKey)) continue;
      seenPrKeys.add(prKey);
      collected.push({
        order: order++,
        entry: {
          key: prKey,
          environmentId: member.environmentId,
          projectId: legacy.projectId,
          repository: legacy.repository,
          number: legacy.number,
          url: legacy.url,
          title: null,
          state: null,
          isDraft: false,
          sourceThreadRef,
          sourceThreadTitle,
        },
      });
    }
  }

  const isOpen = (entry: MultiColumnGroupPullRequestEntry) =>
    entry.state === null || entry.state === "open";

  collected.sort((left, right) => {
    const openDelta = Number(isOpen(right.entry)) - Number(isOpen(left.entry));
    return openDelta !== 0 ? openDelta : left.order - right.order;
  });

  const pullRequests = collected.map((item) => item.entry);
  const distinctSources = new Set(
    pullRequests.map((entry) => scopedThreadKey(entry.sourceThreadRef)),
  );

  return {
    pullRequests,
    hasMultipleSources: distinctSources.size >= 2,
  };
}

function isCheckoutToolAvailable(
  target: MultiColumnGroupCheckoutTarget,
  tool: MultiColumnGroupCheckoutTool,
): boolean {
  switch (tool) {
    case "files":
      return target.filesAvailable;
    case "diff":
      return target.diffAvailable;
    case "terminal":
      return target.terminalAvailable;
  }
}

/**
 * Resolves Option B behavior for Files / Diff / Terminal:
 * - <= 1 deduplicated available checkout target -> direct 1-level menu item.
 * - >= 2 deduplicated available checkout targets -> submenu to choose target thread/branch.
 */
export function resolveMultiColumnGroupCheckoutAction(input: {
  readonly tool: MultiColumnGroupCheckoutTool;
  readonly checkoutTargets: readonly MultiColumnGroupCheckoutTarget[] | undefined;
  readonly fallbackAvailable: boolean;
}): MultiColumnGroupCheckoutAction {
  const { tool, checkoutTargets, fallbackAvailable } = input;
  if (!checkoutTargets || checkoutTargets.length === 0) {
    return {
      mode: "direct",
      available: fallbackAvailable,
      target: null,
    };
  }

  const dedupedByKey = new Map<string, MultiColumnGroupCheckoutTarget>();
  for (const target of checkoutTargets) {
    const existing = dedupedByKey.get(target.key);
    if (
      !existing ||
      (!isCheckoutToolAvailable(existing, tool) && isCheckoutToolAvailable(target, tool))
    ) {
      dedupedByKey.set(target.key, target);
    }
  }

  const availableTargets = [...dedupedByKey.values()].filter((target) =>
    isCheckoutToolAvailable(target, tool),
  );

  if (availableTargets.length >= 2) {
    return {
      mode: "submenu",
      available: true,
      targets: availableTargets,
    };
  }

  if (availableTargets.length === 1) {
    return {
      mode: "direct",
      available: true,
      target: availableTargets[0]!,
    };
  }

  return {
    mode: "direct",
    available: false,
    target: null,
  };
}

export interface AggregatedGroupLinkedItems {
  readonly rawPullRequests: readonly ThreadPullRequestLink[];
  readonly issues: readonly ThreadIssueLink[];
  readonly ownerByPullRequestKey: ReadonlyMap<
    string,
    {
      readonly threadRef: ScopedThreadRef;
      readonly projectId: ProjectId;
      readonly thread: EnvironmentThreadShell;
    }
  >;
  readonly ownerEnvironmentByIssueKey: ReadonlyMap<string, EnvironmentId>;
}

/**
 * Aggregates linked pull requests and issues across all live group members (including remote
 * environments) so the Linked items panel reflects the whole group while preserving each link's
 * owning thread ref and ensuring visible PR links always win over `stack-dismissed` entries.
 */
export function aggregateGroupLinkedItems(
  hostThreadRef: ScopedThreadRef,
  groupMembers: readonly EnvironmentThreadShell[],
): AggregatedGroupLinkedItems {
  const rawPullRequests: ThreadPullRequestLink[] = [];
  const seenPrKeys = new Set<string>();
  const ownerByPullRequestKey = new Map<
    string,
    {
      readonly threadRef: ScopedThreadRef;
      readonly projectId: ProjectId;
      readonly thread: EnvironmentThreadShell;
    }
  >();
  const issues: ThreadIssueLink[] = [];
  const seenIssueKeys = new Set<string>();
  const ownerEnvironmentByIssueKey = new Map<string, EnvironmentId>();

  const hostKey = scopedThreadKey(hostThreadRef);
  const orderedMembers = [...groupMembers]
    .filter((member) => isLiveMember(member))
    .toSorted((left, right) => {
      const leftIsHost =
        scopedThreadKey(scopeThreadRef(left.environmentId, left.id)) === hostKey ? 0 : 1;
      const rightIsHost =
        scopedThreadKey(scopeThreadRef(right.environmentId, right.id)) === hostKey ? 0 : 1;
      return leftIsHost - rightIsHost;
    });

  // Collect visible PR links first so a host's `stack-dismissed` entry cannot suppress
  // another member's visible link to the same PR.
  for (const member of orderedMembers) {
    const memberRef = scopeThreadRef(member.environmentId, member.id);
    for (const link of visibleThreadPullRequests(member.pullRequests)) {
      const key = `${link.host}/${link.repository}#${link.number}`;
      if (seenPrKeys.has(key)) continue;
      seenPrKeys.add(key);
      rawPullRequests.push(link);
      ownerByPullRequestKey.set(key, {
        threadRef: memberRef,
        projectId: member.projectId,
        thread: member,
      });
    }
  }

  for (const member of orderedMembers) {
    const memberRef = scopeThreadRef(member.environmentId, member.id);
    for (const link of member.pullRequests ?? []) {
      if (link.source !== "stack-dismissed") continue;
      const key = `${link.host}/${link.repository}#${link.number}`;
      if (seenPrKeys.has(key)) continue;
      seenPrKeys.add(key);
      rawPullRequests.push(link);
      ownerByPullRequestKey.set(key, {
        threadRef: memberRef,
        projectId: member.projectId,
        thread: member,
      });
    }
    for (const issue of member.issues ?? []) {
      const key = threadIssueKeyOf(issue);
      if (seenIssueKeys.has(key)) continue;
      seenIssueKeys.add(key);
      issues.push(issue);
      ownerEnvironmentByIssueKey.set(key, member.environmentId);
    }
  }

  return { rawPullRequests, issues, ownerByPullRequestKey, ownerEnvironmentByIssueKey };
}
