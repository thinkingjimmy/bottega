/**
 * [INPUT]: React, Radix Slot, and Base scroll styles.
 * [OUTPUT]: An element with a thin themed scrollbar and a forwarded ref.
 * [POS]: Adapted Base UI primitive.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import { cn } from "../lib/utils";

export function SlimScroller({
  asChild = false,
  className,
  ref,
  ...props
}: ComponentProps<"div"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "div";
  return (
    <Comp
      data-slot="slim-scroller"
      ref={ref}
      className={cn("scrollbar-slim", className)}
      {...props}
    />
  );
}
