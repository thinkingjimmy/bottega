/**
 * [INPUT]: OwnerWindowContext from ~/lib/ownerWindow, cn from ~/lib/utils, and the toast-solid utility in index.css.
 * [OUTPUT]: Provides the toast card, dismiss button and its clearance, body stack and description classes, error badge, title styles, and useToastPlacement.
 * [POS]: apps/web/src/bottega/toast's look and placement; components/ui/toast.tsx renders global and anchored toasts with them.
 * [PROTOCOL]: Update this header when making changes.
 */
import { use, useSyncExternalStore } from "react";

import { OwnerWindowContext } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";

export const TOAST_CARD_CLASS = "toast-solid rounded-xl";

export const TOAST_DISMISS_CLASS = cn(
  "absolute top-2.5 right-2.5 z-20 inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none",
  "transition-colors hover:bg-foreground/8 hover:text-foreground",
  "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
);

export const TOAST_ERROR_BADGE_CLASS =
  "-my-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--error-surface) text-destructive [&>svg]:size-4 [&_svg]:pointer-events-none";

/** End padding for the title row beside the corner dismiss button. */
export const TOAST_DISMISS_PADDING_CLASS = "pr-7";

/** Clears the 24px corner dismiss button before full-width body content starts below the title. */
export const TOAST_BODY_STACK_CLASS = "flex min-h-0 min-w-0 flex-col gap-1";

/** Lines the description up with the title, past the 28px badge and its 8px gap. */
const TOAST_ERROR_TEXT_INDENT_CLASS = "pl-9";

/** Below the title row, descriptions and expandable panels use the card's full inner width;
 * reserve dismiss-button clearance only when no title row sits above them. */
export function toastDescriptionWrapClass(options: {
  readonly errorBadge: boolean;
  readonly expandableDescriptionTrigger: boolean;
}) {
  return cn(
    "flex min-w-0 flex-col gap-1 empty:hidden peer-empty:pr-7",
    options.expandableDescriptionTrigger && "mt-0.5 peer-empty:mt-0",
    options.errorBadge && TOAST_ERROR_TEXT_INDENT_CLASS,
  );
}

export function toastTitleClass(type: unknown) {
  return type === "error" ? "font-semibold" : "font-medium";
}

const WIDE_TOAST_MEDIA_QUERY = "(min-width: 640px)";

/** Wide windows put toasts in the bottom-right corner; phones keep them at the top, clear of the composer. */
export function useToastPlacement(targetWindow?: Window | null) {
  const ownerWindow = use(OwnerWindowContext);
  const view = targetWindow ?? ownerWindow ?? (typeof window === "undefined" ? null : window);
  const isWide = useSyncExternalStore(
    (callback) => {
      if (view === null) return () => {};
      const mql = view.matchMedia(WIDE_TOAST_MEDIA_QUERY);
      mql.addEventListener("change", callback);
      return () => mql.removeEventListener("change", callback);
    },
    () => view?.matchMedia(WIDE_TOAST_MEDIA_QUERY).matches ?? false,
    () => false,
  );
  return isWide ? "bottom-right" : "top-right";
}
