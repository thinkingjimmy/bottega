/**
 * [INPUT]: Readable hosts, sidebar grouping preferences, project records and Space catalogs.
 * [OUTPUT]: Logical Space projects, counts by device and a lookup by original project location.
 * [POS]: Shared navigation model for the desktop, web and native Space clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  buildProjectGroups,
  derivePhysicalProjectKey,
  type ProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";

export { emptyProjectsArt, uncategorizedArt } from "./spaceFolderArtwork";

export interface SpaceRoot {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
}

export interface SpaceProject extends SpaceRoot {
  readonly key: string;
  readonly title: string | null;
  readonly project: EnvironmentProject | null;
  readonly roots: readonly SpaceRoot[];
  readonly devices: readonly {
    readonly environmentId: EnvironmentId;
    readonly itemCount: number;
  }[];
  readonly itemCount: number;
  readonly folderCount: number;
}

interface CatalogEntry {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | null | undefined;
  readonly projectName?: string | null | undefined;
}

export function spaceRootKey({ environmentId, projectId }: CatalogEntry): string {
  return projectId == null ? `personal:${environmentId}` : `${environmentId}:${projectId}`;
}

export function spaceProjectScope(project: SpaceProject, device: EnvironmentId | null) {
  return new Set(
    project.roots.filter((root) => !device || root.environmentId === device).map(spaceRootKey),
  );
}

export function buildSpaceProjects(input: {
  readonly projects: readonly EnvironmentProject[];
  readonly settings: ProjectGroupingSettings;
  readonly environmentIds: readonly EnvironmentId[];
  readonly preferredEnvironmentId?: EnvironmentId | null;
  readonly items: readonly CatalogEntry[];
  readonly folders: readonly (CatalogEntry & { readonly parentId: string | null })[];
}) {
  const hosts = new Set(input.environmentIds);
  const projects = input.projects.filter((project) => hosts.has(project.environmentId));
  const counts = new Map<
    string,
    { items: number; folders: number; root: SpaceRoot; title: string | null }
  >();

  function count(entry: CatalogEntry, kind: "items" | "folders") {
    if (!hosts.has(entry.environmentId)) return;
    const key = spaceRootKey(entry);
    const stats = counts.get(key) ?? {
      items: 0,
      folders: 0,
      root: { environmentId: entry.environmentId, projectId: entry.projectId ?? null },
      title: entry.projectName ?? null,
    };
    stats[kind]++;
    counts.set(key, stats);
  }
  for (const item of input.items) count(item, "items");
  for (const folder of input.folders) if (folder.parentId === null) count(folder, "folders");

  const byRoot = new Map<string, SpaceProject>();
  const byGroup = new Map<string, SpaceProject>();
  const populated: SpaceProject[] = [];
  const empty: SpaceProject[] = [];

  function group(
    primary: SpaceRoot,
    roots: readonly SpaceRoot[],
    title: string | null,
    project: EnvironmentProject | null,
    key = primary.projectId === null ? "personal" : spaceRootKey(primary),
  ) {
    const devices = new Map<EnvironmentId, number>();
    let itemCount = 0;
    let folderCount = 0;
    for (const root of roots) {
      const stats = counts.get(spaceRootKey(root));
      itemCount += stats?.items ?? 0;
      folderCount += stats?.folders ?? 0;
      devices.set(root.environmentId, (devices.get(root.environmentId) ?? 0) + (stats?.items ?? 0));
    }
    const result: SpaceProject = {
      ...primary,
      key,
      title,
      project,
      roots,
      itemCount,
      folderCount,
      devices: Array.from(devices, ([environmentId, count]) => ({
        environmentId,
        itemCount: count,
      })),
    };
    byGroup.set(key, result);
    for (const root of roots) byRoot.set(spaceRootKey(root), result);
    return result;
  }

  function addProject(project: SpaceProject) {
    (project.folderCount || project.itemCount ? populated : empty).push(project);
  }

  const groups = buildProjectGroups({
    projects: projects.filter((project) => !project.isScratch),
    settings: input.settings,
    preferredEnvironmentId: input.preferredEnvironmentId ?? null,
  });
  for (const { key, representative, memberProjectRefs, label } of groups) {
    addProject(
      group(
        { environmentId: representative.environmentId, projectId: representative.id },
        memberProjectRefs,
        label,
        representative,
        // Physical sidebar keys include a local path. Only repository identities belong in URLs.
        key === derivePhysicalProjectKey(representative) ? undefined : `group:${key}`,
      ),
    );
  }

  // Direct creations have no project ID. Conversations and personal Base tables use
  // the host's scratch project. Keep both physical roots for opening and moving items.
  const personalRoots = Array.from(hosts, (environmentId) => ({ environmentId, projectId: null }));
  const primary =
    personalRoots.find((root) => root.environmentId === input.preferredEnvironmentId) ??
    personalRoots[0];
  const uncategorized = primary
    ? group(
        primary,
        [
          ...personalRoots,
          ...projects
            .filter((project) => project.isScratch)
            .map((project) => ({
              environmentId: project.environmentId,
              projectId: project.id,
            })),
        ],
        null,
        null,
      )
    : null;

  // Space catalogs can arrive before their corresponding sidebar projects.
  for (const [key, { root, title }] of counts) {
    if (!byRoot.has(key)) addProject(group(root, [root], title ?? root.projectId, null));
  }
  const byTitle = (a: SpaceProject, b: SpaceProject) =>
    (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });
  populated.sort(byTitle);
  empty.sort(byTitle);
  const projectCount = populated.length + empty.length;
  if (uncategorized) populated.push(uncategorized);
  return { populated, empty, projectCount, uncategorized, byRoot, byGroup };
}

export type SpaceProjects = ReturnType<typeof buildSpaceProjects>;

type SpaceViewLocation =
  | { readonly kind: "home" }
  | {
      readonly kind: "project" | "folder";
      readonly environmentId?: EnvironmentId;
      readonly projectId: ProjectId | null;
      readonly projectGroup?: string;
    };

// A folder always belongs to one physical root, even when entered from All devices.
export function resolveSpaceProjectView(
  catalog: SpaceProjects,
  location: SpaceViewLocation,
  filterKey: string,
) {
  const physical =
    location.kind !== "home" && location.environmentId
      ? catalog.byRoot.get(
          spaceRootKey({ environmentId: location.environmentId, projectId: location.projectId }),
        )
      : undefined;
  // Only All can follow a different checkout when the previous device goes offline.
  const currentProject =
    location.kind === "home"
      ? undefined
      : (physical ??
        (location.projectGroup ? catalog.byGroup.get(location.projectGroup) : undefined));
  const currentDevice =
    location.kind !== "home" && !location.projectGroup ? (location.environmentId ?? null) : null;
  const selectedProject =
    location.kind === "home"
      ? (catalog.byGroup.get(filterKey) ?? catalog.byRoot.get(filterKey))
      : currentProject;
  const projectScope = selectedProject
    ? spaceProjectScope(selectedProject, currentDevice)
    : undefined;
  const roots =
    currentProject?.roots.filter((root) =>
      location.kind === "folder"
        ? root.environmentId === location.environmentId
        : !currentDevice || root.environmentId === currentDevice,
    ) ?? [];
  const personal = currentProject?.projectId === null;
  return {
    currentProject,
    currentDevice,
    selectedProject,
    projectScope,
    showDevice:
      (currentProject?.devices.length ?? 0) > 1 &&
      currentDevice === null &&
      location.kind === "project",
    creationRoots:
      location.kind !== "project"
        ? []
        : personal
          ? roots.filter((root) => root.projectId === null)
          : roots,
    personalBaseRoots: personal ? roots.filter((root) => root.projectId !== null) : [],
  };
}

// Retain custom host names and avoid shortening two devices to the same model name.
export function spaceDeviceLabels(
  environments: readonly { readonly environmentId: EnvironmentId; readonly label: string }[],
) {
  const candidates = environments.map(({ environmentId, label }) => {
    const short = label.replace(/^.+(?:['’]s +|的 *)(?=(?:Mac(?:Book)?|iMac)\b)/i, "");
    return { environmentId, label, short };
  });
  return new Map(
    candidates.map(({ environmentId, label, short }) => [
      environmentId,
      candidates.some((other) => other.environmentId !== environmentId && other.short === short)
        ? label
        : short,
    ]),
  );
}
