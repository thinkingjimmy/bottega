/**
 * [INPUT]: Optional local/cached `data:` icon URL, template built-in editor base type, and size variant.
 * [OUTPUT]: Renders a template icon tile from a `data:` URL or falls back to the built-in `SpaceTypeIcon` without external requests.
 * [POS]: Shared visual tile for template cards, detail column, create menu items, and Use Template header.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import { cn } from "~/lib/utils";
import { SPACE_TYPE_META, SpaceTypeIcon } from "../spaceTypes";

export function TemplateIcon({
  dataUrl,
  base,
  size = "md",
  className,
}: {
  readonly dataUrl: string | null | undefined;
  readonly base: OpenArtifactTypeId;
  readonly size?: "xs" | "sm" | "md" | "lg";
  readonly className?: string | undefined;
}) {
  const safeDataUrl = dataUrl && dataUrl.startsWith("data:") ? dataUrl : null;
  const meta = SPACE_TYPE_META[base];
  const containerClass =
    size === "xs"
      ? "size-5.5 rounded-md"
      : size === "sm"
        ? "size-7 rounded-lg"
        : size === "lg"
          ? "size-10 rounded-xl"
          : "size-9 rounded-lg";
  const iconClass =
    size === "xs" ? "size-3.5" : size === "sm" ? "size-4" : size === "lg" ? "size-5" : "size-4.5";

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden",
        containerClass,
        safeDataUrl ? "border border-border/60 bg-background" : meta.washClass,
        className,
      )}
    >
      {safeDataUrl ? (
        <img src={safeDataUrl} alt="" className="size-full object-contain p-1" draggable={false} />
      ) : (
        <SpaceTypeIcon type={base} className={iconClass} strokeWidth={1.7} />
      )}
    </span>
  );
}
