/**
 * [INPUT]: Leading quick-action context menu entries, icon factory, and interaction callbacks.
 * [OUTPUT]: Menu icons, a compact quick-action bar, aligned row icons, and keyboard navigation.
 * [POS]: Bottega presentation for the shared web and desktop context menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextMenuItem } from "@t3tools/contracts";

import { cn } from "~/lib/utils";

export type ContextMenuIconPath = {
  readonly tag: string;
  readonly attrs: Record<string, string>;
};

export type ContextMenuIconFactory = (
  name: string,
  tone: "neutral" | "destructive",
) => SVGSVGElement | null;

/** Icons specific to Bottega's quick actions and submenus. */
export const BOTTEGA_CONTEXT_MENU_ICONS: Record<string, ReadonlyArray<ContextMenuIconPath>> = {
  "pin-tilted": [
    {
      tag: "path",
      attrs: {
        d: "M15 3 21 9M16 4 9.8 9.2 6.2 9a2 2 0 0 0-1.6.6L3.4 11 13 20.6l1.4-1.2a2 2 0 0 0 .6-1.6l-.2-3.6L20 8M8.2 15.8 3 21",
      },
    },
  ],
  "pin-tilted-filled": [
    {
      tag: "path",
      attrs: {
        fill: "currentColor",
        d: "M14.6 3.4 20.6 9.4 15 14.4l.1 3.2a2.6 2.6 0 0 1-.7 1.9l-1.3 1.2-9.8-9.8 1.2-1.3a2.6 2.6 0 0 1 1.9-.7l3.2.1z",
      },
    },
    { tag: "path", attrs: { d: "m8.4 15.6-5.2 5.2" } },
  ],
  "circle-check-filled": [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "9.4", fill: "currentColor" } },
    { tag: "path", attrs: { d: "m8 12.1 2.75 2.75 5.4-5.6", stroke: "var(--popover)" } },
  ],
  mail: [
    { tag: "rect", attrs: { x: "2.5", y: "4.75", width: "19", height: "14.5", rx: "2.5" } },
    { tag: "path", attrs: { d: "m3 6.2 8 6a1.65 1.65 0 0 0 2 0l8-6" } },
  ],
  "square-arrow-out-up-right": [
    { tag: "path", attrs: { d: "M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6" } },
    { tag: "path", attrs: { d: "m21 3-9 9" } },
    { tag: "path", attrs: { d: "M15 3h6v6" } },
  ],
  "square-arrow-down-left": [
    { tag: "rect", attrs: { width: "18", height: "18", x: "3", y: "3", rx: "2" } },
    { tag: "path", attrs: { d: "m16 8-8 8" } },
    { tag: "path", attrs: { d: "M16 16H8V8" } },
  ],
  ellipsis: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "1" } },
    { tag: "circle", attrs: { cx: "19", cy: "12", r: "1" } },
    { tag: "circle", attrs: { cx: "5", cy: "12", r: "1" } },
  ],
};

function extractLeadingQuickActions<T extends string>(
  entries: readonly ContextMenuItem<T>[],
): {
  readonly quickItems: readonly ContextMenuItem<T>[];
  readonly listItems: readonly ContextMenuItem<T>[];
} {
  let count = 0;
  for (const item of entries) {
    if (
      item.quickAction === true &&
      item.header !== true &&
      (!item.children || item.children.length === 0)
    ) {
      count += 1;
    } else {
      break;
    }
  }
  if (count < 2) {
    return { quickItems: [], listItems: entries };
  }
  return {
    quickItems: entries.slice(0, count),
    listItems: entries.slice(count),
  };
}

function buildQuickActionBar<T extends string>(input: {
  readonly items: readonly ContextMenuItem<T>[];
  readonly createIcon: ContextMenuIconFactory;
  readonly onHover: () => void;
  readonly onActivate: (id: T) => void;
}): HTMLDivElement {
  const bar = document.createElement("div");
  bar.dataset.contextMenuQuickBar = "true";
  bar.setAttribute("role", "group");
  bar.className = "grid grid-flow-col auto-cols-[minmax(0,1fr)] gap-0.5";

  for (const item of input.items) {
    const button = document.createElement("button");
    button.type = "button";
    const isDisabled = item.disabled === true;
    const isDestructive = item.destructive === true;
    button.disabled = isDisabled;
    button.tabIndex = -1;
    button.setAttribute("role", "menuitem");
    button.setAttribute("aria-label", item.label);
    button.setAttribute("aria-disabled", String(isDisabled));
    button.title = item.label;
    button.dataset.contextMenuQuickAction = "true";

    // Equal-width concentric rounded tiles (12px outer - 5px padding = 7px radius).
    button.className = cn(
      "group flex h-11.5 min-w-0 flex-col items-center justify-center gap-1",
      "select-none px-1 text-center font-sans transition-colors",
      "enabled:cursor-pointer disabled:pointer-events-none disabled:opacity-55",
      "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground/65 hover:focus-visible:outline-none",
      "motion-safe:enabled:active:scale-96",
      isDestructive
        ? "text-destructive-foreground hover:bg-destructive/10 focus:bg-destructive/10"
        : item.checked
          ? "bg-foreground/8 font-medium text-foreground hover:bg-foreground/12 focus:bg-foreground/12"
          : "text-foreground/72 hover:bg-accent hover:text-foreground focus:bg-accent focus:text-foreground",
    );
    button.style.borderRadius = "0.4375rem";

    if (typeof item.icon === "string") {
      const icon = input.createIcon(item.icon, isDestructive ? "destructive" : "neutral");
      if (icon) {
        icon.setAttribute("stroke-width", "1.7");
        icon.setAttribute("class", "size-[15px] shrink-0");
        button.appendChild(icon);
      }
    }

    const label = document.createElement("span");
    label.className = cn(
      "max-w-full truncate text-2xs leading-none transition-colors",
      !isDestructive &&
        !item.checked &&
        "text-muted-foreground group-hover:text-foreground group-focus:text-foreground",
    );
    label.textContent = item.shortLabel ?? item.label;
    button.appendChild(label);

    if (!isDisabled) {
      button.addEventListener("mouseenter", () => {
        button.focus({ preventScroll: true });
        input.onHover();
      });
      button.addEventListener("click", () => {
        input.onActivate(item.id);
      });
    }

    bar.appendChild(button);
  }

  return bar;
}

/**
 * Mounts the adaptive top quick-action bar (when at least 2 leading quick actions exist at level 0)
 * and returns the remaining list entries plus whether rows share the compact concentric styling.
 */
export function mountContextMenuQuickActions<T extends string>(input: {
  readonly menu: HTMLDivElement;
  readonly container: HTMLDivElement;
  readonly entries: readonly ContextMenuItem<T>[];
  readonly level: number;
  readonly hasQuickBarAncestor?: boolean;
  readonly createIcon: ContextMenuIconFactory;
  readonly onHover: () => void;
  readonly onActivate: (id: T) => void;
}): {
  readonly listItems: readonly ContextMenuItem<T>[];
  readonly hasLeadingSlot: boolean;
  readonly hasQuickBar: boolean;
} {
  const { quickItems, listItems } =
    input.level === 0
      ? extractLeadingQuickActions(input.entries)
      : { quickItems: [], listItems: input.entries };

  const hasQuickBar = quickItems.length > 0;
  const usesCompactChrome = hasQuickBar || input.hasQuickBarAncestor === true;
  if (usesCompactChrome) {
    input.menu.style.borderRadius = "0.75rem";
    input.container.style.padding = "0.3125rem";
  }
  if (hasQuickBar) {
    input.menu.dataset.contextMenuQuickBarHost = "true";
    input.menu.style.minWidth = "14rem";
    input.container.appendChild(
      buildQuickActionBar({
        items: quickItems,
        createIcon: input.createIcon,
        onHover: input.onHover,
        onActivate: input.onActivate,
      }),
    );
    if (listItems.length > 0) {
      const separator = document.createElement("div");
      separator.className = "mx-1.5 my-1 h-px bg-border";
      separator.style.cssText =
        "height:1px;margin:0.25rem 0.375rem;background:var(--contrast-border);";
      separator.dataset.contextMenuSeparator = "true";
      separator.setAttribute("role", "separator");
      input.container.appendChild(separator);
    }
  }

  const hasLeadingSlot = listItems.some(
    (item) =>
      item.header !== true &&
      (typeof item.checked === "boolean" ||
        typeof item.iconImage === "string" ||
        typeof item.icon === "string"),
  );

  return { listItems, hasLeadingSlot, hasQuickBar: usesCompactChrome };
}

/**
 * Aligns row labels across checkmarks, images, icons, and empty leading slots.
 */
export function appendContextMenuLeadingSlot<T extends string>(input: {
  readonly button: HTMLButtonElement;
  readonly item: ContextMenuItem<T>;
  readonly isLeafDestructive: boolean;
  readonly hasLeadingSlot: boolean;
  readonly hasQuickBar: boolean;
  readonly createIcon: ContextMenuIconFactory;
}): void {
  const { button, item, isLeafDestructive, hasLeadingSlot, createIcon } = input;
  let appendedLeading = false;
  if (input.hasQuickBar) {
    // Symmetric 14px padding inset (5px container + 9px row), 13px desktop density, and 7px concentric corners.
    button.style.minHeight = "1.875rem";
    button.style.padding = "0 0.5625rem";
    button.style.gap = "0.5625rem";
    button.style.borderRadius = "0.4375rem";
    button.style.fontSize = "0.8125rem";
    button.style.lineHeight = "1.125rem";
    button.className +=
      " [&>svg]:stroke-[1.7] [&>[aria-hidden]:first-child]:size-[15px] [&>[data-context-menu-chevron]]:me-0 [&>[data-context-menu-chevron]]:size-3.5 [&>[data-context-menu-chevron]]:opacity-65";
  }

  if (typeof item.checked === "boolean") {
    button.setAttribute("role", "menuitemradio");
    button.setAttribute("aria-checked", item.checked ? "true" : "false");
    const check = item.checked ? createIcon("check", "neutral") : null;
    if (check) {
      button.appendChild(check);
      appendedLeading = true;
    }
  } else if (typeof item.iconImage === "string") {
    const image = document.createElement("img");
    image.src = item.iconImage;
    image.alt = "";
    image.className = input.hasQuickBar ? "size-[15px] shrink-0" : "size-4.5 shrink-0 sm:size-4";
    button.appendChild(image);
    appendedLeading = true;
  } else if (typeof item.icon === "string") {
    const icon = createIcon(item.icon, isLeafDestructive ? "destructive" : "neutral");
    if (icon) {
      button.appendChild(icon);
      appendedLeading = true;
    }
  }

  if (!appendedLeading && hasLeadingSlot) {
    const spacer = document.createElement("span");
    spacer.className = input.hasQuickBar
      ? "inline-block size-[15px] shrink-0"
      : "inline-block size-4.5 shrink-0 sm:size-4";
    spacer.setAttribute("aria-hidden", "true");
    button.appendChild(spacer);
  }
}

/**
 * Resolves horizontal/vertical arrow navigation when a menu starts with a quick-action bar.
 * Returns `undefined` when standard vertical menu navigation should handle the key.
 */
export function resolveQuickBarKeyTarget(
  key: string,
  buttons: readonly HTMLButtonElement[],
  currentIndex: number,
): HTMLButtonElement | undefined {
  const quickButtons = buttons.filter((button) => button.dataset.contextMenuQuickAction === "true");
  if (quickButtons.length === 0 || currentIndex < 0) return undefined;

  const current = buttons[currentIndex];
  if (!current) return undefined;
  const quickIndex = quickButtons.indexOf(current);
  const firstListButton = buttons[quickButtons.length];

  if (quickIndex >= 0) {
    if (key === "ArrowRight") {
      return quickButtons[(quickIndex + 1) % quickButtons.length];
    }
    if (key === "ArrowLeft") {
      return quickButtons[(quickIndex - 1 + quickButtons.length) % quickButtons.length];
    }
    if (key === "ArrowDown") {
      return firstListButton ?? quickButtons[0];
    }
    if (key === "ArrowUp") {
      return buttons.at(-1);
    }
    return undefined;
  }

  if (key === "ArrowUp" && currentIndex === quickButtons.length) {
    return quickButtons[0];
  }
  return undefined;
}
