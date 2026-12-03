/**
 * [INPUT]: The composer context strip, background work, and ChatView's draft hero state.
 * [OUTPUT]: ComposerTopBar, narrow-composer control classes, and draft hero layout classes.
 * [POS]: Attaches checkout and background work to the composer and positions the new-thread headline.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/**
 * One tab shares the card's top edge even when both checkout and background work are present.
 */
export function ComposerTopBar({ children, work }: { children: ReactNode; work: ReactNode }) {
  if (!children && !work) return null;
  return (
    <div
      data-composer-top-bar=""
      className={cn(
        "pointer-events-auto relative z-0 mx-3 -mb-3 flex min-w-0 flex-col rounded-t-xl bg-muted px-1 pb-3 *:data-[slot=composer-context-strip]:min-w-0 *:data-[slot=composer-context-strip]:bg-transparent *:data-[slot=composer-context-strip]:py-1.5 *:data-[slot=composer-context-strip]:backdrop-blur-none [&>[data-slot=composer-context-strip]:empty]:hidden",
        !work &&
          "not-has-[>[data-slot=composer-context-strip]]:hidden has-[>[data-slot=composer-context-strip]:empty]:hidden",
        "[&>[data-slot=composer-context-strip]:not(:empty)+[data-background-work-bar]]:border-t",
      )}
    >
      {children}
      {work}
    </div>
  );
}

// A new thread keeps its composer at the bottom, where a sent thread has it, so sending does not
// move it. The headline fills the space above and centers in it.
export const DRAFT_HERO_OVERLAY_CLASS_NAME =
  "pointer-events-none absolute inset-0 z-20 flex flex-col";
export const DRAFT_HERO_LANE_CLASS_NAME = "flex min-h-0 flex-1 flex-col";
export const DRAFT_HERO_STACK_CLASS_NAME = "flex min-h-0 flex-1 flex-col";
// The headline's own controls opt back into pointer events.
export const DRAFT_HERO_HEADLINE_CLASS_NAME =
  "pointer-events-none flex min-h-0 flex-1 flex-col justify-center";

// Shared narrow-composer breakpoint (420 px): keep checkout, branch, and model triggers icon-only
// so narrow chat columns never crush labels into clipped slivers.
export const COMPOSER_NARROW_SR_ONLY_CLASS_NAME = "@max-[420px]/composer-surface:sr-only";
export const COMPOSER_NARROW_HIDDEN_CLASS_NAME = "@max-[420px]/composer-surface:hidden";
export const COMPOSER_NARROW_MODEL_TRIGGER_CLASS_NAME = "@max-[420px]/composer-surface:min-w-0";
export const COMPOSER_NARROW_ICON_CENTER_CLASS_NAME =
  "@max-[420px]/composer-surface:justify-center";
