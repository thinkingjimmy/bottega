/**
 * [INPUT]: A BottegaDesignStyle ID and optional className.
 * [OUTPUT]: A 16x16 ground + accent mini swatch for built-in presets or crisp icon badge for project/none.
 * [POS]: Visual indicator shared by the Chat Composer cascading menu and Space New Design picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BottegaDesignStyle } from "@t3tools/contracts/bottega";
import {
  BOTTEGA_DESIGN_PRESET_META,
  isBottegaDesignBuiltinStyle,
} from "@t3tools/shared/bottega/designOptions";
import { CircleSlash2Icon, FileTextIcon } from "lucide-react";
import { cn } from "~/lib/utils";

export function DesignStyleSwatch({
  designStyle,
  className,
}: {
  readonly designStyle: BottegaDesignStyle;
  readonly className?: string;
}) {
  if (isBottegaDesignBuiltinStyle(designStyle)) {
    const preset = BOTTEGA_DESIGN_PRESET_META[designStyle];
    return (
      <span
        aria-hidden
        data-design-swatch={designStyle}
        className={cn(
          "relative inline-flex size-4 shrink-0 items-center justify-center rounded-sm ring-1 ring-inset ring-black/15 dark:ring-white/18",
          className,
        )}
        style={{ backgroundColor: preset.ground }}
      >
        <span
          className="size-1.75 rounded-full ring-1 ring-black/10"
          style={{ backgroundColor: preset.accent }}
        />
      </span>
    );
  }
  if (designStyle === "project") {
    return (
      <span
        aria-hidden
        data-design-swatch="project"
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground ring-1 ring-inset ring-border/80",
          className,
        )}
      >
        <FileTextIcon className="size-2.5" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      data-design-swatch="none"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-muted/70 text-muted-foreground ring-1 ring-inset ring-border/70",
        className,
      )}
    >
      <CircleSlash2Icon className="size-2.5" />
    </span>
  );
}
