/**
 * [INPUT]: Theme variables and gallery image requests.
 * [OUTPUT]: A static thumbnail loading placeholder.
 * [POS]: Adapted Base UI primitive.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CSSProperties } from "react";
import { cn } from "../lib/utils";

//

const TILE = 14;
const dots: CSSProperties = {
  backgroundImage: "radial-gradient(var(--muted-foreground) 1.1px, transparent 1.3px)",
  backgroundSize: `${TILE}px ${TILE}px`,
};

const field: CSSProperties = {
  ...dots,
};

const wander: CSSProperties = {
  ...dots,
  maskImage: "radial-gradient(circle, #000 0%, transparent 62%)",
  maskSize: "62% 62%",
  maskRepeat: "no-repeat",
};

const vignette = "[mask-image:radial-gradient(115%_95%_at_42%_38%,#000_25%,transparent_78%)]";

export type ImageShimmerProps = {
  className?: string;
  label?: string;
};

export const ImageShimmer = ({ className, label = "Loading image" }: ImageShimmerProps) => (
  <div
    aria-label={label}
    className={cn(
      "relative aspect-square w-full max-w-xs overflow-hidden rounded-3xl bg-muted",
      className,
    )}
    data-slot="image-shimmer"
    role="img"
  >
    {}
    <div className={cn("absolute inset-0", vignette)}>
      <div className="absolute inset-0 opacity-25" style={field} />
      <div className="absolute inset-0 opacity-70" style={wander} />
    </div>
  </div>
);
