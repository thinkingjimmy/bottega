/**
 * [INPUT]: Optional EnvironmentProject metadata, fallback title/environmentId, and size preset.
 * [OUTPUT]: Consistent Sidebar ProjectFavicon for real projects and illustrated folders for Space collections.
 * [POS]: Shared project icon renderer across Space Home project cards, breadcrumbs, hero headers, and Move dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { emptyProjectsArt, uncategorizedArt } from "@t3tools/client-runtime/bottega/space-projects";
import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { cn } from "~/lib/utils";
import { deriveProjectIdentity } from "~/projectIdentity";

const SIZE_CLASSES = {
  sm: "size-4.5",
  md: "size-8",
  lg: "size-10",
  tile: "size-[42px] @min-[480px]:size-12 @min-[860px]:size-[50px]",
} as const;

const folderImages = {
  uncategorized: `data:image/svg+xml,${encodeURIComponent(uncategorizedArt)}`,
  empty: `data:image/svg+xml,${encodeURIComponent(emptyProjectsArt)}`,
};

export function SpaceFolderIcon({
  kind,
  className,
}: {
  readonly kind: keyof typeof folderImages;
  readonly className?: string | undefined;
}) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", className)}>
      {/* Both illustrations draw 118 units of artwork inside a 128-unit canvas. */}
      <img
        alt=""
        draggable={false}
        src={folderImages[kind]}
        className="size-full scale-[calc(128/118)]"
      />
    </span>
  );
}

export function SpaceProjectIcon({
  project,
  projectId,
  environmentId: _environmentId,
  fallbackTitle,
  size = "md",
  className,
}: {
  readonly project?: ProjectFaviconProject | null | undefined;
  readonly projectId: ProjectId | null;
  readonly environmentId: EnvironmentId;
  readonly fallbackTitle?: string | null | undefined;
  readonly size?: keyof typeof SIZE_CLASSES;
  readonly className?: string | undefined;
}) {
  const iconClass = cn("shrink-0", SIZE_CLASSES[size], className);

  if (projectId === null) {
    return <SpaceFolderIcon kind="uncategorized" className={iconClass} />;
  }

  if (project && (project.projectIcon != null || project.workspaceRoot.trim().length > 0)) {
    return <ProjectFavicon project={project} className={iconClass} />;
  }

  const identity = deriveProjectIdentity(project?.title ?? fallbackTitle ?? projectId);
  return <ProjectMonogram text={identity.monogram} color={identity.color} className={iconClass} />;
}
