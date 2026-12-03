/**
 * [INPUT]: Depends on React element props, shared class merging, and theme tokens.
 * [OUTPUT]: Provides the Skeleton loading placeholder with caller-defined dimensions.
 * [POS]: Base UI primitive ported from the legacy UI package.
 * [PROTOCOL]: Update this header when making changes.
 */
import { cn } from "../lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  );
}

export { Skeleton };
