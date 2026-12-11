/**
 * [INPUT]: Leading quick-action context menu entries, icon factory, and interaction callbacks.
 * [OUTPUT]: Missing Lucide SVG icon paths, adaptive quick-action bar mounter, leading-slot renderer, and keyboard navigation helper.
 * [POS]: Bottega presentation module for contextMenuFallback's Apple HIG quick-action bar, icon coverage, and alignment.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextMenuItem } from "@t3tools/contracts";

export type ContextMenuIconPath = {
  readonly tag: string;
  readonly attrs: Record<string, string>;
};

export type ContextMenuIconFactory = (
  name: string,
  tone: "neutral" | "destructive",
) => SVGSVGElement | null;

/** Icon paths missing from upstream contextMenuFallback or needed by Bottega submenus. */
export const BOTTEGA_CONTEXT_MENU_ICONS: Record<string, ReadonlyArray<ContextMenuIconPath>> = {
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
  const columns = input.items.length;
  bar.dataset.contextMenuQuickBar = "true";
  bar.setAttribute("role", "group");
  bar.className = "grid gap-1 p-0.5";
  bar.style.cssText = `display:grid;grid-template-columns:repeat(${columns},minmax(0,1fr));gap:0.25rem;padding:0.125rem;min-width:${Math.min(columns, 4) * 54}px;`;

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

    button.className = isDisabled
      ? "flex min-w-0 cursor-not-allowed flex-col items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-center text-muted-foreground opacity-55 outline-none"
      : isDestructive
        ? "flex min-w-0 cursor-default select-none flex-col items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-center text-destructive-foreground outline-none transition-colors"
        : "flex min-w-0 cursor-default select-none flex-col items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-center text-foreground outline-none transition-colors";
    button.style.cssText =
      "display:flex;min-width:0;flex-direction:column;align-items:center;justify-content:center;gap:0.25rem;border:0;border-radius:var(--radius-sm);background:color-mix(in srgb,var(--contrast-foreground) 3.5%,transparent);padding:0.375rem 0.25rem;color:var(--contrast-foreground);font-family:var(--font-sans,system-ui,sans-serif);text-align:center;cursor:default;";

    if (isDestructive) {
      button.style.color = "var(--destructive-foreground)";
    }
    if (isDisabled) {
      button.style.color = "var(--contrast-muted-foreground)";
      button.style.opacity = "0.55";
      button.style.pointerEvents = "none";
    }

    if (typeof item.icon === "string") {
      const icon = input.createIcon(item.icon, isDestructive ? "destructive" : "neutral");
      if (icon) {
        icon.setAttribute("class", "size-4 shrink-0 text-current");
        button.appendChild(icon);
      }
    }

    const label = document.createElement("span");
    label.className = "max-w-full truncate text-[11px] font-medium leading-tight";
    label.style.cssText =
      "max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.6875rem;font-weight:500;line-height:1.15;color:var(--contrast-muted-foreground);";
    label.textContent = item.shortLabel ?? item.label;
    button.appendChild(label);

    if (!isDisabled) {
      let isHovered = false;
      let isFocused = false;
      const updateHighlight = () => {
        const active = isHovered || isFocused;
        button.style.background = active
          ? isDestructive
            ? "color-mix(in srgb, var(--destructive) 12%, transparent)"
            : "var(--accent)"
          : "color-mix(in srgb, var(--contrast-foreground) 3.5%, transparent)";
        button.style.color = active
          ? isDestructive
            ? "var(--destructive-foreground)"
            : "var(--contrast-accent-foreground)"
          : isDestructive
            ? "var(--destructive-foreground)"
            : "var(--contrast-foreground)";
        label.style.color = active
          ? isDestructive
            ? "var(--destructive-foreground)"
            : "var(--contrast-accent-foreground)"
          : "var(--contrast-muted-foreground)";
      };
      button.addEventListener("mouseenter", () => {
        button.focus({ preventScroll: true });
        isHovered = true;
        updateHighlight();
        input.onHover();
      });
      button.addEventListener("mouseleave", () => {
        isHovered = false;
        updateHighlight();
      });
      button.addEventListener("focus", () => {
        isFocused = true;
        updateHighlight();
      });
      button.addEventListener("blur", () => {
        isFocused = false;
        updateHighlight();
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
 * and returns the remaining list entries plus whether rows need a shared leading icon gutter.
 */
export function mountContextMenuQuickActions<T extends string>(input: {
  readonly container: HTMLDivElement;
  readonly entries: readonly ContextMenuItem<T>[];
  readonly level: number;
  readonly createIcon: ContextMenuIconFactory;
  readonly appendSeparator: () => void;
  readonly onHover: () => void;
  readonly onActivate: (id: T) => void;
}): {
  readonly listItems: readonly ContextMenuItem<T>[];
  readonly hasLeadingSlot: boolean;
} {
  const { quickItems, listItems } =
    input.level === 0
      ? extractLeadingQuickActions(input.entries)
      : { quickItems: [], listItems: input.entries };

  if (quickItems.length >= 2) {
    input.container.appendChild(
      buildQuickActionBar({
        items: quickItems,
        createIcon: input.createIcon,
        onHover: input.onHover,
        onActivate: input.onActivate,
      }),
    );
    if (listItems.length > 0 && listItems[0]?.separatorBefore !== true) {
      input.appendSeparator();
    }
  }

  const hasLeadingSlot = listItems.some(
    (item) =>
      item.header !== true &&
      (typeof item.checked === "boolean" ||
        typeof item.iconImage === "string" ||
        typeof item.icon === "string"),
  );

  return { listItems, hasLeadingSlot };
}

/**
 * Appends a row's leading checkmark, image, icon, or responsive spacer so labels stay aligned
 * across all viewport sizes (matching the 18px <sm / 16px >=sm icon dimensions).
 */
export function appendContextMenuLeadingSlot<T extends string>(input: {
  readonly button: HTMLButtonElement;
  readonly item: ContextMenuItem<T>;
  readonly isLeafDestructive: boolean;
  readonly hasLeadingSlot: boolean;
  readonly createIcon: ContextMenuIconFactory;
}): void {
  const { button, item, isLeafDestructive, hasLeadingSlot, createIcon } = input;
  let appendedLeading = false;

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
    image.className = "size-4.5 shrink-0 sm:size-4";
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
    spacer.className = "inline-block size-4.5 shrink-0 sm:size-4";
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
  const quickButtons = buttons.filter(
    (button) => button.dataset.contextMenuQuickAction === "true",
  );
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
