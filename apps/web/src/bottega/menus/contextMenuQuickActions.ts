/**
 * [INPUT]: Leading quick-action context menu entries, icon factory, and interaction callbacks.
 * [OUTPUT]: Menu icons, a compact quick-action bar with floating shortcut tooltips, aligned row icons, and keyboard navigation.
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
  "undo-2": [
    { tag: "path", attrs: { d: "M9 14 4 9l5-5" } },
    {
      tag: "path",
      attrs: { d: "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" },
    },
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

const QUICK_TOOLTIP_GAP_PX = 6;
const QUICK_TOOLTIP_VIEWPORT_MARGIN_PX = 6;

function shouldShowQuickActionTooltip<T extends string>(item: ContextMenuItem<T>): boolean {
  return Boolean(item.detail) || (item.shortLabel != null && item.shortLabel !== item.label);
}

function createQuickActionTooltipController(
  menu: HTMLDivElement,
  container: HTMLDivElement,
): {
  readonly show: (
    button: HTMLButtonElement,
    item: Pick<ContextMenuItem, "label" | "detail">,
  ) => void;
  readonly hide: (button?: HTMLButtonElement) => void;
  readonly dispose: () => void;
} {
  let tooltip: HTMLDivElement | null = null;
  let activeButton: HTMLButtonElement | null = null;
  let frameId: number | null = null;

  const cancelFrame = () => {
    if (frameId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frameId);
    }
    frameId = null;
  };

  const position = () => {
    if (!tooltip || !activeButton || !activeButton.isConnected || !menu.isConnected) {
      return;
    }
    const buttonRect = activeButton.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const preferredLeft = buttonRect.left + buttonRect.width / 2 - tooltipRect.width / 2;
    const alignedLeft =
      tooltipRect.width <= menuRect.width
        ? Math.min(Math.max(menuRect.left, preferredLeft), menuRect.right - tooltipRect.width)
        : preferredLeft;
    const left = Math.min(
      Math.max(QUICK_TOOLTIP_VIEWPORT_MARGIN_PX, alignedLeft),
      Math.max(
        QUICK_TOOLTIP_VIEWPORT_MARGIN_PX,
        window.innerWidth - tooltipRect.width - QUICK_TOOLTIP_VIEWPORT_MARGIN_PX,
      ),
    );
    const topAbove = menuRect.top - tooltipRect.height - QUICK_TOOLTIP_GAP_PX;
    const maxTop = Math.max(
      QUICK_TOOLTIP_VIEWPORT_MARGIN_PX,
      window.innerHeight - tooltipRect.height - QUICK_TOOLTIP_VIEWPORT_MARGIN_PX,
    );
    const top =
      topAbove >= QUICK_TOOLTIP_VIEWPORT_MARGIN_PX
        ? topAbove
        : Math.min(
            Math.max(QUICK_TOOLTIP_VIEWPORT_MARGIN_PX, buttonRect.bottom + QUICK_TOOLTIP_GAP_PX),
            maxTop,
          );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  const schedulePosition = () => {
    cancelFrame();
    if (typeof requestAnimationFrame !== "function") return;
    frameId = requestAnimationFrame(() => {
      frameId = null;
      position();
    });
  };

  container.addEventListener("scroll", position, { passive: true });

  const hide = (button?: HTMLButtonElement) => {
    if (button && activeButton !== button) return;
    cancelFrame();
    activeButton = null;
    if (tooltip) {
      tooltip.remove();
      tooltip = null;
    }
  };

  const show = (button: HTMLButtonElement, item: Pick<ContextMenuItem, "label" | "detail">) => {
    if (activeButton === button && tooltip?.isConnected) {
      position();
      schedulePosition();
      return;
    }
    hide();
    activeButton = button;
    const el = document.createElement("div");
    el.dataset.contextMenuQuickTooltip = "true";
    el.setAttribute("role", "tooltip");
    el.className =
      "pointer-events-none fixed z-[10001] flex max-w-80 items-center gap-1.5 whitespace-nowrap rounded-md border bg-popover px-2 py-1 font-sans text-xs leading-snug text-popover-foreground not-dark:bg-clip-padding shadow-md/5";
    el.style.cssText = "position:fixed;z-index:10001;pointer-events:none;left:0;top:0;";

    const label = document.createElement("span");
    label.textContent = item.label;
    el.appendChild(label);

    if (item.detail) {
      const kbd = document.createElement("kbd");
      kbd.dataset.contextMenuQuickShortcut = "true";
      kbd.setAttribute("aria-hidden", "true");
      kbd.className =
        "inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded bg-foreground/[0.07] px-1 font-medium font-sans text-[11px] leading-none text-muted-foreground tabular-nums";
      kbd.textContent = item.detail;
      el.appendChild(kbd);
    }

    document.body.appendChild(el);
    tooltip = el;
    position();
    schedulePosition();
  };

  return {
    show,
    hide,
    dispose: () => {
      container.removeEventListener?.("scroll", position);
      hide();
    },
  };
}

function buildQuickActionBar<T extends string>(input: {
  readonly menu: HTMLDivElement;
  readonly container: HTMLDivElement;
  readonly items: readonly ContextMenuItem<T>[];
  readonly createIcon: ContextMenuIconFactory;
  readonly onHover: () => void;
  readonly onActivate: (id: T) => void;
}): {
  readonly bar: HTMLDivElement;
  readonly disposeTooltip: () => void;
} {
  const bar = document.createElement("div");
  bar.dataset.contextMenuQuickBar = "true";
  bar.setAttribute("role", "group");
  bar.className = "grid grid-flow-col auto-cols-[minmax(0,1fr)] gap-0.5";
  const tooltipController = createQuickActionTooltipController(input.menu, input.container);

  for (const item of input.items) {
    const button = document.createElement("button");
    button.type = "button";
    const isDisabled = item.disabled === true;
    const isDestructive = item.destructive === true;
    const hasTooltip = shouldShowQuickActionTooltip(item);
    button.disabled = isDisabled;
    button.tabIndex = -1;
    button.setAttribute("role", "menuitem");
    button.setAttribute("aria-label", item.detail ? `${item.label}, ${item.detail}` : item.label);
    button.setAttribute("aria-disabled", String(isDisabled));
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
        "text-muted-foreground group-hover:text-foreground group-focus:text-foreground",
    );
    label.textContent = item.shortLabel ?? item.label;
    button.appendChild(label);

    if (!isDisabled) {
      button.addEventListener("mouseenter", () => {
        button.focus({ preventScroll: true });
        if (hasTooltip) tooltipController.show(button, item);
        input.onHover();
      });
      button.addEventListener("mouseleave", () => {
        tooltipController.hide(button);
      });
      button.addEventListener("focus", () => {
        if (hasTooltip) tooltipController.show(button, item);
      });
      button.addEventListener("blur", () => {
        tooltipController.hide(button);
      });
      button.addEventListener("click", () => {
        input.onActivate(item.id);
      });
    }

    bar.appendChild(button);
  }

  return {
    bar,
    disposeTooltip: tooltipController.dispose,
  };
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
  readonly dispose?: () => void;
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
  let dispose: (() => void) | undefined;
  if (hasQuickBar) {
    input.menu.dataset.contextMenuQuickBarHost = "true";
    input.menu.style.minWidth = "14rem";
    const built = buildQuickActionBar({
      menu: input.menu,
      container: input.container,
      items: quickItems,
      createIcon: input.createIcon,
      onHover: input.onHover,
      onActivate: input.onActivate,
    });
    dispose = built.disposeTooltip;
    input.container.appendChild(built.bar);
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

  return {
    listItems,
    hasLeadingSlot,
    hasQuickBar: usesCompactChrome,
    ...(dispose ? { dispose } : {}),
  };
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
