/**
 * [INPUT]: Project group members, representative project, group key, and resolved groups.
 * [OUTPUT]: Short repository group labels with owner/host disambiguation only on label collision.
 * [POS]: Overrides upstream owner/repo default group naming while preserving collision clarity.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  repositoryGroupingDisplayNameOf,
  repositoryGroupingKeyOf,
  type RepositoryIdentity,
} from "@t3tools/contracts/environment";

import type { EnvironmentProject } from "../state/models.ts";
import { normalizeProjectPathForComparison, preferredPathSeparator } from "../state/projects.ts";

type ProjectLabelMember = Pick<
  EnvironmentProject,
  "title" | "hasCustomTitle" | "repositoryIdentity" | "workspaceRoot"
>;

interface ProjectGroupLabelInput {
  readonly groupKey: string;
  readonly representative: Pick<EnvironmentProject, "title" | "repositoryIdentity">;
  readonly members: ReadonlyArray<ProjectLabelMember>;
}

interface DisambiguatableProjectGroupMember {
  readonly project: Pick<
    EnvironmentProject,
    "title" | "hasCustomTitle" | "repositoryIdentity" | "workspaceRoot" | "isScratch"
  >;
}

interface DisambiguatableProjectGroup {
  readonly key: string;
  readonly label: string;
  readonly archived: boolean;
  readonly representative: Pick<
    EnvironmentProject,
    "title" | "hasCustomTitle" | "repositoryIdentity" | "workspaceRoot" | "isScratch"
  >;
  readonly members: ReadonlyArray<DisambiguatableProjectGroupMember>;
}

function uniqueNonEmptyValues(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
}

function normalizeLabel(label: string): string {
  return label.trim().toLowerCase();
}

function lastPathSegment(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const segments = trimmed.split("/").filter((segment) => segment.length > 0);
  return segments.at(-1) ?? null;
}

function deriveRepositoryRelativeProjectPath(
  project: Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity">,
): string | null {
  const rootPath = project.repositoryIdentity?.rootPath?.trim();
  if (!rootPath) {
    return null;
  }

  const normalizedProjectPath = normalizeProjectPathForComparison(project.workspaceRoot);
  const normalizedRootPath = normalizeProjectPathForComparison(rootPath);
  if (normalizedProjectPath.length === 0 || normalizedRootPath.length === 0) {
    return null;
  }

  if (normalizedProjectPath === normalizedRootPath) {
    return "";
  }

  const separator = preferredPathSeparator(normalizedRootPath);
  const rootPrefix = normalizedRootPath.endsWith(separator)
    ? normalizedRootPath
    : `${normalizedRootPath}${separator}`;
  if (!normalizedProjectPath.startsWith(rootPrefix)) {
    return null;
  }

  const relativePath = normalizedProjectPath.slice(rootPrefix.length);
  return separator === "\\" ? relativePath.replaceAll("\\", "/") : relativePath;
}

function isSubfolderOfRepositoryGroup(
  groupKey: string,
  member: Pick<EnvironmentProject, "workspaceRoot" | "repositoryIdentity">,
): boolean {
  return (
    member.repositoryIdentity != null &&
    groupKey === repositoryGroupingKeyOf(member.repositoryIdentity) &&
    Boolean(deriveRepositoryRelativeProjectPath(member))
  );
}

/**
 * Extracts the short repository name for the grouping remote (`origin` for forks, otherwise primary).
 */
function repositoryShortNameOf(identity: RepositoryIdentity): string | null {
  const groupingDisplayName = repositoryGroupingDisplayNameOf(identity)?.trim();
  if (groupingDisplayName) {
    return lastPathSegment(groupingDisplayName);
  }
  if (!identity.origin) {
    const repositoryName = identity.name?.trim();
    if (repositoryName) return repositoryName;
  }
  const key = repositoryGroupingKeyOf(identity).trim();
  const segments = key.split("/").filter((segment) => segment.length > 0);
  return segments.length >= 2 ? (segments.at(-1) ?? null) : null;
}

/**
 * Derives a concise base label for a project group without an `owner/` prefix.
 */
export function deriveBottegaProjectGroupLabel(input: ProjectGroupLabelInput): string {
  const renamedTitles = uniqueNonEmptyValues(
    input.members
      .filter(
        (member) =>
          member.hasCustomTitle === true && !isSubfolderOfRepositoryGroup(input.groupKey, member),
      )
      .map((member) => member.title),
  );
  if (renamedTitles.length === 1) {
    return renamedTitles[0]!;
  }

  const sharedTitles = uniqueNonEmptyValues(input.members.map((member) => member.title));
  if (sharedTitles.length === 1) {
    return sharedTitles[0]!;
  }

  const isWholeRepositoryGroup = input.members.some(
    (member) =>
      member.repositoryIdentity != null &&
      input.groupKey === repositoryGroupingKeyOf(member.repositoryIdentity),
  );
  if (isWholeRepositoryGroup) {
    const sharedShortNames = uniqueNonEmptyValues(
      input.members.map((member) =>
        member.repositoryIdentity ? repositoryShortNameOf(member.repositoryIdentity) : null,
      ),
    );
    if (sharedShortNames.length === 1) {
      return sharedShortNames[0]!;
    }

    const representativeIdentity = input.representative.repositoryIdentity;
    if (
      representativeIdentity &&
      input.groupKey === repositoryGroupingKeyOf(representativeIdentity)
    ) {
      return repositoryShortNameOf(representativeIdentity) ?? input.representative.title;
    }
  }

  return input.representative.title;
}

function hasExplicitGroupTitle(group: DisambiguatableProjectGroup): boolean {
  if (group.members.length === 1) {
    return group.representative.hasCustomTitle === true;
  }
  const renamedTitles = uniqueNonEmptyValues(
    group.members
      .filter(
        ({ project }) =>
          project.hasCustomTitle === true && !isSubfolderOfRepositoryGroup(group.key, project),
      )
      .map(({ project }) => project.title),
  );
  return renamedTitles.length === 1;
}

function isSubfolderOnlyGroup(group: DisambiguatableProjectGroup): boolean {
  return (
    group.members.length > 0 &&
    group.members.every(({ project }) => Boolean(deriveRepositoryRelativeProjectPath(project)))
  );
}

function isDisambiguationEligible(group: DisambiguatableProjectGroup): boolean {
  return (
    !group.representative.isScratch && !hasExplicitGroupTitle(group) && !isSubfolderOnlyGroup(group)
  );
}

function qualifiedDisplayNameOf(group: DisambiguatableProjectGroup): string | null {
  const names = uniqueNonEmptyValues(
    group.members.map(({ project }) =>
      project.repositoryIdentity
        ? repositoryGroupingDisplayNameOf(project.repositoryIdentity)
        : null,
    ),
  );
  if (names.length === 1) {
    return names[0]!;
  }
  const representativeIdentity = group.representative.repositoryIdentity;
  return representativeIdentity
    ? repositoryGroupingDisplayNameOf(representativeIdentity)?.trim() || null
    : null;
}

function qualifiedCanonicalKeyOf(group: DisambiguatableProjectGroup): string | null {
  const keys = uniqueNonEmptyValues(
    group.members.map(({ project }) =>
      project.repositoryIdentity ? repositoryGroupingKeyOf(project.repositoryIdentity) : null,
    ),
  );
  if (keys.length === 1) {
    return keys[0]!;
  }
  const representativeIdentity = group.representative.repositoryIdentity;
  return representativeIdentity
    ? repositoryGroupingKeyOf(representativeIdentity).trim() || null
    : null;
}

function resolveDisambiguatedLabel<TGroup extends DisambiguatableProjectGroup>(
  group: TGroup,
  peerPool: ReadonlyArray<TGroup>,
): string {
  const baseKey = normalizeLabel(group.label);
  if (!baseKey || !isDisambiguationEligible(group)) {
    return group.label;
  }

  const basePeers = peerPool.filter((peer) => normalizeLabel(peer.label) === baseKey);
  if (basePeers.length <= 1) {
    return group.label;
  }

  const level1For = (peer: TGroup): string =>
    isDisambiguationEligible(peer) ? (qualifiedDisplayNameOf(peer) ?? peer.label) : peer.label;
  const level2For = (peer: TGroup): string =>
    isDisambiguationEligible(peer)
      ? (qualifiedCanonicalKeyOf(peer) ?? level1For(peer))
      : peer.label;

  const level1Label = level1For(group);
  const level1Distinct = new Set(basePeers.map((peer) => normalizeLabel(level1For(peer))));
  if (level1Distinct.size > 1) {
    const level1Key = normalizeLabel(level1Label);
    const level1Peers = basePeers.filter((peer) => normalizeLabel(level1For(peer)) === level1Key);
    if (level1Peers.length > 1) {
      const level2Distinct = new Set(level1Peers.map((peer) => normalizeLabel(level2For(peer))));
      if (level2Distinct.size > 1) {
        return level2For(group);
      }
    }
    return level1Label;
  }

  const level2Distinct = new Set(basePeers.map((peer) => normalizeLabel(level2For(peer))));
  if (level2Distinct.size > 1) {
    return level2For(group);
  }

  return group.label;
}

/**
 * Qualifies colliding project group labels with `owner/repo` (and host if still colliding).
 * Active groups only check collisions against other active groups so archived projects stay silent.
 */
export function disambiguateProjectGroupLabels<TGroup extends DisambiguatableProjectGroup>(
  groups: ReadonlyArray<TGroup>,
): TGroup[] {
  if (groups.length <= 1) {
    return [...groups];
  }
  const activeGroups = groups.filter((group) => !group.archived);
  return groups.map((group) => {
    const peerPool = group.archived ? groups : activeGroups;
    const label = resolveDisambiguatedLabel(group, peerPool);
    return label === group.label ? group : { ...group, label };
  });
}
