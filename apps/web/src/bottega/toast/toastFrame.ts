/**
 * [INPUT]: useMediaQuery from ~/hooks/useMediaQuery, cn from ~/lib/utils, and the toast-solid utility in index.css.
 * [OUTPUT]: Provides the solid toast card, inner dismiss button, error icon badge, and title class names, plus useToastPlacement.
 * [POS]: apps/web/src/bottega/toast's look and placement; components/ui/toast.tsx renders global and anchored toasts with them.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";

export const TOAST_CARD_CLASS = "toast-solid rounded-xl";

export const TOAST_DISMISS_CLASS = cn(
  "absolute top-2.5 right-2.5 z-20 inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none",
  "transition-colors hover:bg-foreground/8 hover:text-foreground",
  "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
);

export const TOAST_ERROR_BADGE_CLASS =
  "-my-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--error-surface) text-destructive [&>svg]:size-4 [&_svg]:pointer-events-none";

/** Room on the body's right for the dismiss button. */
export const TOAST_BODY_END_PAD_CLASS = "pr-7";

/** Lines the description up with the title, past the 28px badge and its 8px gap. */
export const TOAST_ERROR_TEXT_INDENT_CLASS = "pl-9";

export function toastTitleClass(type: unknown) {
  return type === "error" ? "font-semibold" : "font-medium";
}

/** Wide windows put toasts in the bottom-right corner; phones keep them at the top, clear of the composer. */
export function useToastPlacement() {
  return useMediaQuery("sm") ? "bottom-right" : "top-right";
}
