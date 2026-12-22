/**
 * [INPUT]: Optional EnvironmentProject metadata, fallback title/environmentId, and size preset.
 * [OUTPUT]: Consistent Sidebar ProjectFavicon for real projects and neutral dashed badge for Personal drafts.
 * [POS]: Shared project icon renderer across Space Home project cards, breadcrumbs, hero headers, and Move dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { PenLineIcon } from "lucide-react";
import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { cn } from "~/lib/utils";
import { deriveProjectIdentity } from "~/projectIdentity";

const SIZE_CLASSES = {
  sm: {
    favicon: "size-4.5 shrink-0",
    personalBox: "size-4.5 rounded-[5px]",
    personalIcon: "size-2.5",
  },
  md: {
    favicon: "size-8 shrink-0",
    personalBox: "size-8 rounded-lg",
    personalIcon: "size-4",
  },
  lg: {
    favicon: "size-10 shrink-0",
    personalBox: "size-10 rounded-[10px]",
    personalIcon: "size-4.5",
  },
} as const;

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
  const preset = SIZE_CLASSES[size];

  if (projectId === null) {
    return (
      <span
        aria-hidden="true"
        data-slot="space-personal-icon"
        className={cn(
          "inline-flex shrink-0 items-center justify-center border border-dashed border-border bg-muted text-muted-foreground",
          preset.personalBox,
          className,
        )}
      >
        <PenLineIcon className={preset.personalIcon} strokeWidth={1.9} />
      </span>
    );
  }

  if (project && (project.projectIcon != null || project.workspaceRoot.trim().length > 0)) {
    return <ProjectFavicon project={project} className={cn(preset.favicon, className)} />;
  }

  const identity = deriveProjectIdentity(project?.title ?? fallbackTitle ?? projectId);
  return (
    <ProjectMonogram
      text={identity.monogram}
      color={identity.color}
      className={cn(preset.favicon, className)}
    />
  );
}
