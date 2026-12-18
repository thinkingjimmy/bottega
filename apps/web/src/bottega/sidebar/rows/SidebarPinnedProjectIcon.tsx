/**
 * [INPUT]: Project icon node or ProjectFavicon inputs, pinned/drag state, and icon size variant.
 * [OUTPUT]: SidebarPinnedProjectIcon and SidebarThreadProjectIcon, rendering a bare corner pushpin with a radial cutout mask on pinned project icons.
 * [POS]: Provides a resting visual pin indicator in sidebar thread rows and Settings previews without shifting left-rail icon alignment.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ReactNode } from "react";

import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";
import type { SidebarDropVerb } from "~/components/Sidebar.logic";
import { cn } from "~/lib/utils";

const MASK_CLASS_BY_SIZE = {
  md: "[mask-image:radial-gradient(circle_at_0.925rem_0.9rem,transparent_0.2875rem,black_0.31875rem)]",
  sm: "[mask-image:radial-gradient(circle_at_0.809375rem_0.7875rem,transparent_0.2515625rem,black_0.2789rem)]",
} as const;

const PIN_CLASS_BY_SIZE = {
  md: "-right-[0.2rem] -bottom-[0.175rem] size-[0.5375rem]",
  sm: "-right-[0.175rem] -bottom-[0.153rem] size-[0.492rem]",
} as const;

/**
 * Wraps a sidebar project icon with a bare tilted pushpin badge at its bottom-right corner
 * when pinned. Uses a radial cutout mask in rem units so the icon stays aligned on the left
 * rail, scales with interface zoom, and blends cleanly across rest, hover, and active row fills.
 */
export function SidebarPinnedProjectIcon(props: {
  readonly pinned: boolean;
  readonly size?: "md" | "sm" | undefined;
  readonly children: ReactNode;
}) {
  if (!props.pinned) {
    return <>{props.children}</>;
  }
  const size = props.size ?? "md";
  return (
    <span
      data-pinned-icon-badge=""
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        size === "sm" ? "size-3.5" : "size-4",
      )}
    >
      <span
        className={cn(
          "inline-flex size-full items-center justify-center",
          MASK_CLASS_BY_SIZE[size],
        )}
      >
        {props.children}
      </span>
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        fill="currentColor"
        className={cn(
          "pointer-events-none absolute text-sidebar-foreground/85",
          PIN_CLASS_BY_SIZE[size],
        )}
      >
        <path d="M7.65 1.35a.65.65 0 0 1 .92 0l2.08 2.08a.65.65 0 0 1 0 .92l-.7.7a.55.55 0 0 1-.48.15l-.55-.08-1.62 1.62.12.95a.6.6 0 0 1-.17.5l-.46.46a.55.55 0 0 1-.78 0L4.7 7.34 2.38 9.66a.55.55 0 0 1-.78-.78L3.92 6.56 2.61 5.25a.55.55 0 0 1 0-.78l.46-.46a.6.6 0 0 1 .5-.17l.95.12L6.14 2.34l-.08-.55a.55.55 0 0 1 .15-.48l.7-.7Z" />
      </svg>
    </span>
  );
}

/**
 * Renders a sidebar thread row's project favicon with the resting corner pin badge when
 * pinned, hiding the badge while dragging the row out of the Pinned section.
 */
export function SidebarThreadProjectIcon(props: {
  readonly project: ProjectFaviconProject;
  readonly fallbackProjects: ReadonlyArray<ProjectFaviconProject>;
  readonly isPinned: boolean;
  readonly isDragging: boolean;
  readonly dragOverPinned: boolean;
  readonly dropVerb: SidebarDropVerb | null;
}) {
  const showPinnedBadge =
    props.isPinned && (!props.isDragging || (props.dragOverPinned && props.dropVerb === null));
  return (
    <SidebarPinnedProjectIcon pinned={showPinnedBadge}>
      <ProjectFavicon
        project={props.project}
        fallbackProjects={props.fallbackProjects}
        className="size-4 shrink-0"
      />
    </SidebarPinnedProjectIcon>
  );
}
