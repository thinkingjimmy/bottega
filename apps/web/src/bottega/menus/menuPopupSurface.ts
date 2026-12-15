/**
 * [INPUT]: Menu popup surface mode ("glass" or "solid").
 * [OUTPUT]: Shared surface class names for MenuPopup and MenuSubPopup.
 * [POS]: Bottega menu surface selector kept outside inherited ui/menu.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

export type MenuPopupSurface = "glass" | "solid";

export function menuPopupSurfaceClassName(surface: MenuPopupSurface = "glass"): string {
  return surface === "solid"
    ? "dropdown-solid rounded-lg text-popover-foreground"
    : "dropdown-glass rounded-lg";
}
