/**
 * [INPUT]: Resize drag handlers, separator accessibility props, and the workspace divider highlight.
 * [OUTPUT]: RightPanelResizeHandle with workspace and file explorer variants.
 * [POS]: The preview shell's outer divider and the file explorer's inner divider.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComponentProps } from "react";
import { WORKSPACE_DIVIDER_HIGHLIGHT_CLASS } from "~/bottega/sidebar/workspaceFrame";
import type { ResizableWidthHandlers } from "~/hooks/useResizableWidth";
import { cn } from "~/lib/utils";

interface Props extends Pick<
  ComponentProps<"div">,
  "tabIndex" | "onKeyDown" | "aria-valuenow" | "aria-valuemin" | "aria-valuemax"
> {
  handlers: ResizableWidthHandlers;
  variant?: "split" | "workspace";
  className?: string;
  label?: string;
}

export function RightPanelResizeHandle({
  handlers,
  variant = "split",
  className,
  label,
  ...separatorProps
}: Props) {
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      {...separatorProps}
      className={cn(
        "absolute inset-y-0 left-0 z-40 w-1 cursor-col-resize touch-none select-none any-pointer-coarse:w-2",
        "after:pointer-events-none after:absolute after:inset-y-0 after:left-0 after:-translate-x-1/2 after:bg-transparent",
        // bottega: The outer divider matches the sidebar rail and softened active divider tone.
        variant === "workspace"
          ? cn(
              WORKSPACE_DIVIDER_HIGHLIGHT_CLASS,
              "focus-visible:after:bg-ring/35 active:after:bg-ring/35 active:hover:after:bg-ring/35",
            )
          : "after:w-px after:transition-colors after:duration-150 hover:after:bg-border focus-visible:after:bg-primary/60 active:after:bg-primary/60",
        className,
      )}
      {...handlers}
    />
  );
}
