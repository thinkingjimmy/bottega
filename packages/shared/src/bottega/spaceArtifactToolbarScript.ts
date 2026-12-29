/**
 * [INPUT]: SpaceArtifactToolbarConfig for an active Space workbench tab or merged Multi-column thread artifact card.
 * [OUTPUT]: Self-contained, XSS-safe DOM script helpers that apply toolbar insets/height, optionally inject Space Back/More controls, and measure the blank draggable span.
 * [POS]: Shared between Electron Desktop webview bridging and Playwright Server Browser stream bridging.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceArtifactToolbarConfig } from "@t3tools/contracts/bottega";

const SPACE_TOOLBAR_STYLES = `
header[data-bottega-toolbar][data-bottega-space-toolbar="active"] {
  height: var(--bottega-space-toolbar-height, 3rem) !important;
  padding-left: calc(10px + var(--bottega-space-inset-left, 0px)) !important;
  padding-right: calc(8px + var(--bottega-space-inset-right, 0px)) !important;
}
/* Multi-column unfocused card dimming: match host card header opacity and restore smoothly on hover/focus/popup. */
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"] > * {
  transition: opacity 150ms cubic-bezier(.4, 0, .2, 1);
}
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-card-focused="false"]:not([data-bottega-card-host-hover-only="true"]):not(:hover):not(:focus-within):not([data-bottega-card-header-hovered="true"]):not([data-bottega-card-local-hover="true"]):not(:has([data-popup-open], [aria-expanded="true"])) > *,
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-card-focused="false"][data-bottega-card-host-hover-only="true"]:not(:focus-within):not([data-bottega-card-header-hovered="true"]):not(:has([data-popup-open], [aria-expanded="true"])) > * {
  opacity: 0.45;
}
:is(.dark, [data-theme="dark"]) header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-card-focused="false"]:not([data-bottega-card-host-hover-only="true"]):not(:hover):not(:focus-within):not([data-bottega-card-header-hovered="true"]):not([data-bottega-card-local-hover="true"]):not(:has([data-popup-open], [aria-expanded="true"])) > *,
:is(.dark, [data-theme="dark"]) header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-card-focused="false"][data-bottega-card-host-hover-only="true"]:not(:focus-within):not([data-bottega-card-header-hovered="true"]):not(:has([data-popup-open], [aria-expanded="true"])) > * {
  opacity: 0.55;
}
@media (prefers-color-scheme: dark) {
  :root:not(.light):not([data-theme="light"]) header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-card-focused="false"]:not([data-bottega-card-host-hover-only="true"]):not(:hover):not(:focus-within):not([data-bottega-card-header-hovered="true"]):not([data-bottega-card-local-hover="true"]):not(:has([data-popup-open], [aria-expanded="true"])) > *,
  :root:not(.light):not([data-theme="light"]) header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-card-focused="false"][data-bottega-card-host-hover-only="true"]:not(:focus-within):not([data-bottega-card-header-hovered="true"]):not(:has([data-popup-open], [aria-expanded="true"])) > * {
    opacity: 0.55;
  }
}
/* Stage 1 (280-359px): fold multi-icon artifact right toolbar into a single overflow button. */
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-thread-stage="mid"][data-bottega-thread-tools-overflow="ready"] > [data-bottega-thread-right-group] {
  display: none !important;
}
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-thread-stage="mid"][data-bottega-thread-tools-overflow="ready"] > [data-bottega-thread-tools-more-wrap] {
  display: inline-flex !important;
}
/* Stage 2A (< 280px): hide guest right tools and overflow so the host card shows a single [□] [⋯]. */
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-thread-stage="narrow"] > [data-bottega-thread-right-group],
header[data-bottega-toolbar][data-bottega-space-toolbar="active"][data-bottega-toolbar-mode="thread"][data-bottega-thread-stage="narrow"] > [data-bottega-thread-tools-more-wrap] {
  display: none !important;
}
[data-bottega-thread-tools-more-wrap] {
  display: none;
  align-items: center;
  flex-shrink: 0;
}
[data-bottega-thread-tools-more] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-control, 6px);
  background: transparent;
  color: var(--open-artifacts-fg-muted, currentColor);
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), color 150ms cubic-bezier(.4, 0, .2, 1);
}
[data-bottega-thread-tools-more]:hover,
[data-bottega-thread-tools-more][data-popup-open] {
  background: var(--open-artifacts-hover, rgba(0, 0, 0, 0.05));
  color: var(--open-artifacts-fg, currentColor);
}
[data-bottega-thread-tools-more] svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}
[data-bottega-card-close-sep] {
  height: 1px;
  margin: 4px 6px;
  background: var(--open-artifacts-line, rgba(0, 0, 0, 0.1));
}
[data-bottega-card-close] {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 28px;
  padding: 4px 8px;
  border: 0;
  border-radius: calc(var(--radius-control, 6px) - 2px);
  background: transparent;
  color: var(--open-artifacts-fg, currentColor);
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.25;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
}
[data-bottega-card-close]:hover,
[data-bottega-card-close]:focus-visible {
  background: var(--open-artifacts-hover, rgba(0, 0, 0, 0.06));
}
[data-bottega-card-close] svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  color: var(--open-artifacts-fg-muted, currentColor);
  opacity: 0.85;
}
@media (max-width: 639px) {
  header[data-bottega-toolbar][data-bottega-space-toolbar="active"] {
    padding-left: calc(6px + var(--bottega-space-inset-left, 0px)) !important;
    padding-right: calc(6px + var(--bottega-space-inset-right, 0px)) !important;
  }
}
[data-bottega-space-back-wrap] {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
[data-bottega-space-back-wrap][hidden],
[data-bottega-space-more-wrap][hidden] {
  display: none !important;
}
[data-bottega-space-back] {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 32px;
  padding: 0 8px 0 4px;
  border: 0;
  border-radius: var(--radius-control, 6px);
  background: transparent;
  color: var(--open-artifacts-fg-muted, currentColor);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), color 150ms cubic-bezier(.4, 0, .2, 1);
}
[data-bottega-space-back]:hover {
  background: var(--open-artifacts-hover, rgba(0, 0, 0, 0.05));
  color: var(--open-artifacts-fg, currentColor);
}
[data-bottega-space-back]:focus-visible,
[data-bottega-space-more]:focus-visible {
  outline: 2px solid var(--open-artifacts-accent, currentColor);
  outline-offset: 1px;
}
[data-bottega-space-back] svg,
[data-bottega-space-more] svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
[data-bottega-space-back-sep] {
  width: 1px;
  height: 14px;
  margin-left: 4px;
  margin-right: -2px;
  flex-shrink: 0;
  background: var(--open-artifacts-line, rgba(0, 0, 0, 0.12));
}
@media (max-width: 520px) {
  [data-bottega-space-back] {
    width: 32px;
    justify-content: center;
    padding: 0;
  }
  [data-bottega-space-back-label] {
    display: none;
  }
  [data-bottega-space-back-sep] {
    margin-left: 2px;
  }
}
[data-bottega-space-more-wrap] {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}
[data-bottega-space-more-wrap][data-has-siblings="true"] {
  margin-right: -2px;
}
@media (max-width: 639px) {
  [data-bottega-space-more-wrap][data-has-siblings="true"] {
    margin-right: 0;
  }
}
[data-bottega-space-more] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-control, 6px);
  background: transparent;
  color: var(--open-artifacts-fg-muted, currentColor);
  cursor: pointer;
  transition: background-color 150ms cubic-bezier(.4, 0, .2, 1), color 150ms cubic-bezier(.4, 0, .2, 1);
}
[data-bottega-space-more]:hover,
[data-bottega-space-more][data-popup-open] {
  background: var(--open-artifacts-hover, rgba(0, 0, 0, 0.05));
  color: var(--open-artifacts-fg, currentColor);
}
[data-bottega-space-more-menu] {
  position: fixed;
  z-index: 9999;
  min-width: 168px;
  max-width: calc(100vw - 16px);
  padding: 4px;
  border-radius: var(--radius-control, 8px);
  background: var(--open-artifacts-surface, #ffffff);
  color: var(--open-artifacts-fg, #111111);
  box-shadow: 0 8px 24px -6px rgba(0, 0, 0, 0.2), 0 0 0 1px var(--open-artifacts-line, rgba(0, 0, 0, 0.1));
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-family: var(--default-font-family, system-ui, -apple-system, sans-serif);
}
[data-bottega-space-more-menu][hidden] {
  display: none !important;
}
[data-bottega-space-more-item] {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 28px;
  padding: 4px 8px;
  border: 0;
  border-radius: calc(var(--radius-control, 6px) - 2px);
  background: transparent;
  color: var(--open-artifacts-fg, currentColor);
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.25;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
}
[data-bottega-space-more-item]:hover,
[data-bottega-space-more-item]:focus-visible {
  background: var(--open-artifacts-hover, rgba(0, 0, 0, 0.06));
}
[data-bottega-space-more-item] svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  color: var(--open-artifacts-fg-muted, currentColor);
  opacity: 0.85;
}
[data-bottega-space-more-item][data-variant="destructive"] {
  color: var(--open-artifacts-danger, #dc2626);
}
[data-bottega-space-more-item][data-variant="destructive"] svg {
  color: currentColor;
  opacity: 0.9;
}
`;

/**
 * Returns a JS snippet installing `globalThis[Symbol.for("__bottegaSpaceToolbar")]` with `sync`/`reapply`.
 * Strictly a no-op outside `window === window.top` so child editor iframes are never touched.
 */
export function buildSpaceArtifactToolbarRuntimeHelper(): string {
  return `
    const spaceToolbarSymbol = Symbol.for("__bottegaSpaceToolbar");
    const ensureSpaceToolbarController = () => {
      if (globalThis[spaceToolbarSymbol]) return globalThis[spaceToolbarSymbol];
      const svgNs = "http://www.w3.org/2000/svg";
      const makeIcon = (kind) => {
        const svg = document.createElementNS(svgNs, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");
        const add = (tag, attrs) => {
          const el = document.createElementNS(svgNs, tag);
          for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
          svg.appendChild(el);
        };
        if (kind === "chevron-left") {
          add("path", { d: "m15 18-6-6 6-6" });
        } else if (kind === "ellipsis") {
          add("circle", { cx: "12", cy: "12", r: "1" });
          add("circle", { cx: "19", cy: "12", r: "1" });
          add("circle", { cx: "5", cy: "12", r: "1" });
        } else if (kind === "pin") {
          add("path", { d: "M12 17v5" });
          add("path", {
            d: "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
          });
        } else if (kind === "pin-off") {
          add("path", { d: "M12 17v5" });
          add("path", { d: "M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89" });
          add("path", { d: "m2 2 20 20" });
          add("path", {
            d: "M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11",
          });
        } else if (kind === "folder-input") {
          add("path", {
            d: "M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1",
          });
          add("path", { d: "M2 13h10" });
          add("path", { d: "m9 16 3-3-3-3" });
        } else if (kind === "pencil") {
          add("path", {
            d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
          });
          add("path", { d: "m15 5 4 4" });
        } else if (kind === "trash") {
          add("path", { d: "M10 11v6" });
          add("path", { d: "M14 11v6" });
          add("path", { d: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" });
          add("path", { d: "M3 6h18" });
          add("path", { d: "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" });
        } else if (kind === "x") {
          add("path", { d: "M18 6 6 18" });
          add("path", { d: "m6 6 12 12" });
        }
        return svg;
      };

      const state = {
        owner: null,
        config: null,
        onAction: () => {},
        onDragRegion: null,
        onHeaderHover: null,
        lastHeaderHover: false,
        hoverHeaderEl: null,
        hoverLeaveTimer: 0,
        hoverEnterHandler: null,
        hoverLeaveHandler: null,
        hasEmittedDragRegion: false,
        lastDragRegion: null,
        dragResizeObserver: null,
        dragObservedElements: new Set(),
        dragMeasureRaf: 0,
        lifecycleListeners: new Map(),
        readyScheduled: false,
        menuOpen: false,
        listenersBound: false,
        menuEl: null,
        moreBtnEl: null,
        threadToolsMenuOpen: false,
        threadToolsMenuEl: null,
        threadToolsBtnEl: null,
        threadRightGroupEl: null,
        cardCloseObserver: null,
      };

      const removeInjectedCardClose = () => {
        for (const el of document.querySelectorAll("[data-bottega-card-close],[data-bottega-card-close-sep]")) {
          el.remove();
        }
      };

      const injectCardCloseIntoOpenTitleMenu = () => {
        const label = state.config && state.config.labels && state.config.labels.closeCard;
        if (!label) {
          removeInjectedCardClose();
          return;
        }
        const header = document.querySelector("header[data-bottega-toolbar]");
        if (!header) return;
        const leftGroup = Array.from(header.children).find(
          (el) =>
            !el.hasAttribute("data-bottega-space-back-wrap") &&
            !el.hasAttribute("data-bottega-space-more-wrap"),
        );
        const titleOpen =
          leftGroup &&
          leftGroup.querySelector('button[data-popup-open], button[aria-expanded="true"]');
        if (!titleOpen) return;
        const existingBtn = document.querySelector("[data-bottega-card-close]");
        if (existingBtn) {
          const textNode = existingBtn.querySelector("span");
          if (textNode && textNode.textContent !== label) textNode.textContent = label;
          return;
        }
        const controlsId = titleOpen.getAttribute("aria-controls");
        const controlledEl = controlsId ? document.getElementById(controlsId) : null;
        const controlledMenu = controlledEl
          ? controlledEl.matches('[role="menu"]:not([data-bottega-space-more-menu])')
            ? controlledEl
            : controlledEl.querySelector('[role="menu"]:not([data-bottega-space-more-menu])')
          : null;
        const targetMenu =
          controlledMenu ||
          document.querySelector('[role="menu"]:not([data-bottega-space-more-menu])');
        if (!targetMenu) return;
        const sep = document.createElement("div");
        sep.setAttribute("role", "separator");
        sep.setAttribute("data-bottega-card-close-sep", "");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("role", "menuitem");
        btn.setAttribute("data-bottega-card-close", "");
        btn.appendChild(makeIcon("x"));
        const span = document.createElement("span");
        span.textContent = label;
        btn.appendChild(span);
        btn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          state.onAction("card_close");
        });
        const dangerItem = targetMenu.querySelector('[role="menuitem"].text-danger');
        if (dangerItem && dangerItem.parentElement === targetMenu) {
          const prev = dangerItem.previousElementSibling;
          const hasSeparatorBeforeDanger =
            prev !== null &&
            (prev.getAttribute("role") === "separator" || prev.tagName === "HR");
          if (!hasSeparatorBeforeDanger) {
            targetMenu.insertBefore(sep, dangerItem);
          }
          targetMenu.insertBefore(btn, dangerItem);
        } else {
          targetMenu.appendChild(sep);
          targetMenu.appendChild(btn);
        }
      };

      const syncCardCloseObserver = () => {
        const wantsClose = Boolean(state.config && state.config.labels && state.config.labels.closeCard);
        if (!wantsClose) {
          if (state.cardCloseObserver) {
            state.cardCloseObserver.disconnect();
            state.cardCloseObserver = null;
          }
          removeInjectedCardClose();
          return;
        }
        if (!state.cardCloseObserver && typeof MutationObserver === "function" && document.body) {
          state.cardCloseObserver = new MutationObserver(() => {
            injectCardCloseIntoOpenTitleMenu();
          });
          state.cardCloseObserver.observe(document.body, { childList: true, subtree: true });
        }
        injectCardCloseIntoOpenTitleMenu();
      };

      const INTERACTIVE_SELECTOR =
        'button, a, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [tabindex]';
      const LEAF_VISUAL_TAGS = new Set(["SVG", "IMG", "CANVAS", "VIDEO", "HR"]);
      const DRAG_MARGIN_PX = 6;
      const MIN_DRAG_WIDTH_PX = 24;

      const isElementHidden = (el) => {
        if (!(el instanceof HTMLElement || el instanceof SVGElement)) return true;
        if ("hidden" in el && el.hidden) return true;
        const style = getComputedStyle(el);
        return style.display === "none" || style.visibility === "hidden";
      };

      const collectOccupiedSpans = (node, headerRect, spans) => {
        if (node.nodeType === Node.TEXT_NODE) {
          if (!node.textContent || !node.textContent.trim()) return;
          try {
            const range = document.createRange();
            range.selectNodeContents(node);
            const rect = range.getBoundingClientRect();
            if (
              rect.width > 0 &&
              rect.height > 0 &&
              rect.bottom > headerRect.top &&
              rect.top < headerRect.bottom
            ) {
              spans.push([rect.left, rect.right]);
            }
          } catch {}
          return;
        }
        if (!(node instanceof Element)) return;
        if (isElementHidden(node)) return;
        const rect = node.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        if (rect.bottom <= headerRect.top || rect.top >= headerRect.bottom) return;
        if (node.matches(INTERACTIVE_SELECTOR) || LEAF_VISUAL_TAGS.has(node.tagName.toUpperCase())) {
          spans.push([rect.left, rect.right]);
          return;
        }
        if (node.childNodes.length === 0) {
          if (rect.width <= 16) {
            spans.push([rect.left, rect.right]);
          }
          return;
        }
        for (const child of Array.from(node.childNodes)) {
          collectOccupiedSpans(child, headerRect, spans);
        }
      };

      const computeDragRegion = (header) => {
        if (!state.config || !header || !header.isConnected) return null;
        const headerRect = header.getBoundingClientRect();
        if (headerRect.width <= 0 || headerRect.height <= 0) return null;
        const headerStyle = getComputedStyle(header);
        const padLeft = Math.max(0, Number.parseFloat(headerStyle.paddingLeft) || 0);
        const padRight = Math.max(0, Number.parseFloat(headerStyle.paddingRight) || 0);
        const innerLeft = headerRect.left + padLeft;
        const innerRight = headerRect.right - padRight;
        if (innerRight - innerLeft < MIN_DRAG_WIDTH_PX) return null;

        const rawSpans = [];
        for (const child of Array.from(header.children)) {
          collectOccupiedSpans(child, headerRect, rawSpans);
        }
        const clamped = [];
        for (const [start, end] of rawSpans) {
          const s = Math.max(innerLeft, start);
          const e = Math.min(innerRight, end);
          if (e > s) clamped.push([s, e]);
        }
        clamped.sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const span of clamped) {
          const last = merged[merged.length - 1];
          if (last && span[0] <= last[1]) {
            if (span[1] > last[1]) last[1] = span[1];
          } else {
            merged.push([span[0], span[1]]);
          }
        }

        let bestLeft = 0;
        let bestWidth = 0;
        let cursor = innerLeft;
        const considerGap = (start, end, hasLeftNeighbor, hasRightNeighbor) => {
          const gStart = hasLeftNeighbor ? start + DRAG_MARGIN_PX : start;
          const gEnd = hasRightNeighbor ? end - DRAG_MARGIN_PX : end;
          const gWidth = gEnd - gStart;
          if (gWidth >= MIN_DRAG_WIDTH_PX && gWidth > bestWidth) {
            bestLeft = gStart;
            bestWidth = gWidth;
          }
        };
        for (let i = 0; i < merged.length; i += 1) {
          const [occStart, occEnd] = merged[i];
          considerGap(cursor, occStart, i > 0, true);
          if (occEnd > cursor) cursor = occEnd;
        }
        considerGap(cursor, innerRight, merged.length > 0, false);

        if (bestWidth < MIN_DRAG_WIDTH_PX) return null;
        const leftRatio = Math.max(0, Math.min(1, (bestLeft - headerRect.left) / headerRect.width));
        const maxWidthRatio = Math.max(0, 1 - leftRatio);
        const widthRatio = Math.max(0, Math.min(maxWidthRatio, bestWidth / headerRect.width));
        if (widthRatio <= 0) return null;
        return {
          leftRatio: Math.round(leftRatio * 10000) / 10000,
          widthRatio: Math.round(widthRatio * 10000) / 10000,
        };
      };

      const emitDragRegion = (next) => {
        if (typeof state.onDragRegion !== "function") return;
        const prev = state.lastDragRegion;
        if (state.hasEmittedDragRegion) {
          if (next === null && prev === null) return;
          if (
            next !== null &&
            prev !== null &&
            Math.abs(next.leftRatio - prev.leftRatio) < 0.002 &&
            Math.abs(next.widthRatio - prev.widthRatio) < 0.002
          ) {
            return;
          }
        }
        state.lastDragRegion = next;
        state.hasEmittedDragRegion = true;
        try {
          state.onDragRegion(next);
        } catch {}
      };

      const teardownDragRegionObserver = () => {
        if (state.dragMeasureRaf && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(state.dragMeasureRaf);
        }
        state.dragMeasureRaf = 0;
        if (state.dragResizeObserver) {
          state.dragResizeObserver.disconnect();
          state.dragResizeObserver = null;
        }
        state.dragObservedElements.clear();
      };

      const measureNow = () => {
        if (typeof state.onDragRegion !== "function") return;
        const header = document.querySelector("header[data-bottega-toolbar]");
        emitDragRegion(computeDragRegion(header));
      };

      const scheduleDragRegionMeasure = () => {
        if (typeof state.onDragRegion !== "function") return;
        measureNow();
        if (typeof requestAnimationFrame === "function") {
          if (state.dragMeasureRaf && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(state.dragMeasureRaf);
          }
          state.dragMeasureRaf = requestAnimationFrame(() => {
            state.dragMeasureRaf = 0;
            measureNow();
          });
        }
      };

      const clearHeaderHoverTimer = () => {
        if (state.hoverLeaveTimer) {
          clearTimeout(state.hoverLeaveTimer);
          state.hoverLeaveTimer = 0;
        }
      };

      const emitHeaderHover = (hovered) => {
        const next = Boolean(hovered);
        if (state.lastHeaderHover === next) return;
        state.lastHeaderHover = next;
        if (typeof state.onHeaderHover === "function") {
          try {
            state.onHeaderHover(next);
          } catch {}
        }
      };

      const clearLocalHeaderHover = (headerEl) => {
        clearHeaderHoverTimer();
        if (headerEl) headerEl.removeAttribute("data-bottega-card-local-hover");
        emitHeaderHover(false);
      };

      const teardownHeaderHoverBinding = () => {
        clearHeaderHoverTimer();
        if (state.hoverHeaderEl) {
          if (state.hoverEnterHandler) {
            state.hoverHeaderEl.removeEventListener("pointerenter", state.hoverEnterHandler);
          }
          if (state.hoverLeaveHandler) {
            state.hoverHeaderEl.removeEventListener("pointerleave", state.hoverLeaveHandler);
          }
          state.hoverHeaderEl.removeAttribute("data-bottega-card-local-hover");
          state.hoverHeaderEl = null;
          state.hoverEnterHandler = null;
          state.hoverLeaveHandler = null;
        }
        emitHeaderHover(false);
      };

      const syncHeaderHoverBinding = (header) => {
        if (!header) {
          teardownHeaderHoverBinding();
          return;
        }
        if (state.hoverHeaderEl === header) return;
        teardownHeaderHoverBinding();
        const onEnter = () => {
          clearHeaderHoverTimer();
          header.setAttribute("data-bottega-card-local-hover", "true");
          emitHeaderHover(true);
        };
        const onLeave = (event) => {
          const rect = header.getBoundingClientRect();
          const horizontalExit =
            typeof event.clientY === "number" &&
            event.clientY >= 0 &&
            event.clientY < rect.bottom;
          if (!horizontalExit) {
            clearLocalHeaderHover(header);
            return;
          }
          // Brief grace window when gliding horizontally onto the host overlay controls prevents a 1-frame dim flicker.
          clearHeaderHoverTimer();
          state.hoverLeaveTimer = setTimeout(() => {
            state.hoverLeaveTimer = 0;
            header.removeAttribute("data-bottega-card-local-hover");
            emitHeaderHover(false);
          }, 60);
        };
        header.addEventListener("pointerenter", onEnter);
        header.addEventListener("pointerleave", onLeave);
        state.hoverHeaderEl = header;
        state.hoverEnterHandler = onEnter;
        state.hoverLeaveHandler = onLeave;
      };

      const syncDragRegionObserver = (header) => {
        if (typeof state.onDragRegion !== "function" || !state.config || !header) {
          teardownDragRegionObserver();
          return;
        }
        if (typeof ResizeObserver !== "function") return;
        if (!state.dragResizeObserver) {
          state.dragResizeObserver = new ResizeObserver(() => {
            scheduleDragRegionMeasure();
          });
        }
        const targets = new Set([header]);
        for (const child of Array.from(header.children)) {
          targets.add(child);
          for (const grandChild of Array.from(child.children)) {
            targets.add(grandChild);
          }
        }
        for (const control of Array.from(header.querySelectorAll(INTERACTIVE_SELECTOR))) {
          targets.add(control);
        }
        for (const prev of Array.from(state.dragObservedElements)) {
          if (!targets.has(prev) || !prev.isConnected) {
            state.dragResizeObserver.unobserve(prev);
            state.dragObservedElements.delete(prev);
          }
        }
        for (const next of targets) {
          if (!state.dragObservedElements.has(next)) {
            state.dragResizeObserver.observe(next);
            state.dragObservedElements.add(next);
          }
        }
      };

      const ensureStyle = () => {
        const host = document.head || document.documentElement;
        if (!host) return;
        let styleEl = document.querySelector("style[data-bottega-space-toolbar-style]");
        if (!styleEl) {
          styleEl = document.createElement("style");
          styleEl.setAttribute("data-bottega-space-toolbar-style", "");
          styleEl.textContent = ${JSON.stringify(SPACE_TOOLBAR_STYLES)};
          host.appendChild(styleEl);
        }
      };

      const bindMenuKeyboard = (menu, closeFn) => {
        menu.addEventListener("keydown", (event) => {
          const buttons = Array.from(menu.querySelectorAll('button[role="menuitem"]'));
          if (buttons.length === 0) return;
          const currentIndex = buttons.indexOf(document.activeElement);
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeFn(true);
          } else if (event.key === "Tab") {
            closeFn(false);
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            buttons[(currentIndex + 1 + buttons.length) % buttons.length]?.focus();
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            buttons[(currentIndex - 1 + buttons.length) % buttons.length]?.focus();
          } else if (event.key === "Home") {
            event.preventDefault();
            buttons[0]?.focus();
          } else if (event.key === "End") {
            event.preventDefault();
            buttons[buttons.length - 1]?.focus();
          }
        });
      };

      const bindMenuTrigger = (btn, getOpen, getMenu, openFn, closeFn) => {
        btn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (getOpen()) closeFn(false);
          else openFn(event.detail === 0 ? "first" : false);
        });
        btn.addEventListener("keydown", (event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            const focusTarget = event.key === "ArrowUp" ? "last" : "first";
            if (!getOpen()) {
              openFn(focusTarget);
            } else {
              const menu = getMenu();
              if (menu) {
                const buttons = Array.from(menu.querySelectorAll('button[role="menuitem"]'));
                const next = focusTarget === "last" ? buttons[buttons.length - 1] : buttons[0];
                next?.focus();
              }
            }
          }
        });
      };

      const closeThreadToolsMenu = (restoreFocus) => {
        if (!state.threadToolsMenuOpen) return;
        state.threadToolsMenuOpen = false;
        if (state.threadToolsMenuEl) state.threadToolsMenuEl.hidden = true;
        if (state.threadToolsBtnEl) {
          state.threadToolsBtnEl.setAttribute("aria-expanded", "false");
          state.threadToolsBtnEl.removeAttribute("data-popup-open");
          if (restoreFocus) state.threadToolsBtnEl.focus();
        }
      };

      const isHiddenWithinGroup = (el, rightGroup) => {
        let node = el;
        while (node && node !== rightGroup) {
          if (node.hidden || node.getAttribute("aria-hidden") === "true") return true;
          const style = getComputedStyle(node);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.visibility === "collapse"
          ) {
            return true;
          }
          node = node.parentElement;
        }
        return false;
      };

      const isRightGroupHiddenByGuest = (rightGroup) => {
        if (rightGroup.hidden || rightGroup.getAttribute("aria-hidden") === "true") return true;
        const hadAttr = rightGroup.hasAttribute("data-bottega-thread-right-group");
        if (hadAttr) rightGroup.removeAttribute("data-bottega-thread-right-group");
        const style = getComputedStyle(rightGroup);
        const hidden =
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse";
        if (hadAttr) rightGroup.setAttribute("data-bottega-thread-right-group", "");
        return hidden;
      };

      const collectThreadRightButtons = (rightGroup) => {
        if (!rightGroup || isRightGroupHiddenByGuest(rightGroup)) return [];
        const buttons = [];
        for (const el of Array.from(rightGroup.querySelectorAll("button"))) {
          if (!(el instanceof HTMLButtonElement)) continue;
          if (el.disabled) continue;
          if (el.closest("[data-bottega-space-more-wrap],[data-bottega-thread-tools-more-wrap]"))
            continue;
          if (isHiddenWithinGroup(el, rightGroup)) continue;
          const label = (
            el.getAttribute("aria-label") ||
            el.getAttribute("title") ||
            el.textContent ||
            ""
          ).trim();
          if (!label) continue;
          buttons.push({ el, label });
        }
        return buttons;
      };

      const openThreadToolsMenu = (focusTarget) => {
        if (!state.threadToolsBtnEl || !state.threadRightGroupEl || !document.body) return;
        const buttons = collectThreadRightButtons(state.threadRightGroupEl);
        if (buttons.length === 0) return;
        if (!state.threadToolsMenuEl || !state.threadToolsMenuEl.isConnected) {
          const menu = document.createElement("div");
          menu.setAttribute("role", "menu");
          menu.setAttribute("data-bottega-space-more-menu", "");
          menu.setAttribute("data-bottega-thread-tools-menu", "");
          menu.hidden = true;
          bindMenuKeyboard(menu, closeThreadToolsMenu);
          document.body.appendChild(menu);
          state.threadToolsMenuEl = menu;
        }
        const menu = state.threadToolsMenuEl;
        while (menu.firstChild) menu.removeChild(menu.firstChild);
        for (const entry of buttons) {
          const itemBtn = document.createElement("button");
          itemBtn.type = "button";
          itemBtn.setAttribute("role", "menuitem");
          itemBtn.setAttribute("data-bottega-space-more-item", "thread_tool");
          const icon = entry.el.querySelector("svg");
          if (icon) itemBtn.appendChild(icon.cloneNode(true));
          const span = document.createElement("span");
          span.textContent = entry.label;
          itemBtn.appendChild(span);
          itemBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeThreadToolsMenu(false);
            entry.el.click();
          });
          menu.appendChild(itemBtn);
        }
        const rect = state.threadToolsBtnEl.getBoundingClientRect();
        menu.style.top = Math.max(8, Math.round(rect.bottom + 4)) + "px";
        menu.style.right = Math.max(8, Math.round(window.innerWidth - rect.right)) + "px";
        menu.style.left = "auto";
        state.threadToolsMenuOpen = true;
        menu.hidden = false;
        state.threadToolsBtnEl.setAttribute("aria-expanded", "true");
        state.threadToolsBtnEl.setAttribute("data-popup-open", "");
        if (focusTarget === "first" || focusTarget === "last") {
          const menuButtons = Array.from(menu.querySelectorAll('button[role="menuitem"]'));
          const next = focusTarget === "last" ? menuButtons[menuButtons.length - 1] : menuButtons[0];
          next?.focus();
        }
      };

      const closeMenu = (restoreFocus) => {
        if (!state.menuOpen) return;
        state.menuOpen = false;
        if (state.menuEl) state.menuEl.hidden = true;
        if (state.moreBtnEl) {
          state.moreBtnEl.setAttribute("aria-expanded", "false");
          state.moreBtnEl.removeAttribute("data-popup-open");
          if (restoreFocus) state.moreBtnEl.focus();
        }
      };

      const positionMenu = () => {
        if (!state.menuEl || !state.moreBtnEl) return;
        const rect = state.moreBtnEl.getBoundingClientRect();
        const right = Math.max(8, Math.round(window.innerWidth - rect.right));
        const top = Math.max(8, Math.round(rect.bottom + 4));
        state.menuEl.style.top = top + "px";
        state.menuEl.style.right = right + "px";
        state.menuEl.style.left = "auto";
      };

      const rebuildMenuItems = () => {
        const cfg = state.config;
        const menu = state.menuEl;
        if (!cfg || !menu) return;
        while (menu.firstChild) menu.removeChild(menu.firstChild);
        const items = [
          {
            action: "space_toggle_pin",
            icon: cfg.pinned ? "pin-off" : "pin",
            label: cfg.pinned ? cfg.labels.removeFromSidebar : cfg.labels.addToSidebar,
            destructive: false,
          },
          ...(typeof cfg.labels.moveToFolder === "string" && cfg.labels.moveToFolder.length > 0
            ? [
                {
                  action: "space_move_to_folder",
                  icon: "folder-input",
                  label: cfg.labels.moveToFolder,
                  destructive: false,
                },
              ]
            : []),
          {
            action: "space_rename",
            icon: "pencil",
            label: cfg.labels.rename,
            destructive: false,
          },
          {
            action: "space_delete",
            icon: "trash",
            label: cfg.labels.delete,
            destructive: true,
          },
        ];
        for (const item of items) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.setAttribute("role", "menuitem");
          btn.setAttribute("data-bottega-space-more-item", item.action);
          if (item.destructive) btn.setAttribute("data-variant", "destructive");
          btn.appendChild(makeIcon(item.icon));
          const span = document.createElement("span");
          span.textContent = item.label;
          btn.appendChild(span);
          btn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeMenu(false);
            state.onAction(item.action);
          });
          menu.appendChild(btn);
        }
      };

      const openMenu = (focusTarget) => {
        if (!state.config || !state.config.showMore || !state.moreBtnEl || !document.body) return;
        if (!state.menuEl || !state.menuEl.isConnected) {
          const menu = document.createElement("div");
          menu.setAttribute("role", "menu");
          menu.setAttribute("data-bottega-space-more-menu", "");
          menu.hidden = true;
          bindMenuKeyboard(menu, closeMenu);
          document.body.appendChild(menu);
          state.menuEl = menu;
        }
        rebuildMenuItems();
        positionMenu();
        state.menuOpen = true;
        state.menuEl.hidden = false;
        state.moreBtnEl.setAttribute("aria-expanded", "true");
        state.moreBtnEl.setAttribute("data-popup-open", "");
        if (focusTarget === "first" || focusTarget === "last") {
          const buttons = Array.from(state.menuEl.querySelectorAll('button[role="menuitem"]'));
          const next = focusTarget === "last" ? buttons[buttons.length - 1] : buttons[0];
          next?.focus();
        }
      };

      const bindGlobalListeners = () => {
        if (state.listenersBound) return;
        state.listenersBound = true;
        document.addEventListener(
          "pointerdown",
          (event) => {
            const target = event.target;
            if (
              state.menuOpen &&
              !(
                target instanceof Node &&
                ((state.menuEl && state.menuEl.contains(target)) ||
                  (state.moreBtnEl && state.moreBtnEl.contains(target)))
              )
            ) {
              closeMenu(false);
            }
            if (
              state.threadToolsMenuOpen &&
              !(
                target instanceof Node &&
                ((state.threadToolsMenuEl && state.threadToolsMenuEl.contains(target)) ||
                  (state.threadToolsBtnEl && state.threadToolsBtnEl.contains(target)))
              )
            ) {
              closeThreadToolsMenu(false);
            }
          },
          true,
        );
        document.addEventListener(
          "focusin",
          (event) => {
            const target = event.target;
            if (
              state.menuOpen &&
              !(
                target instanceof Node &&
                ((state.menuEl && state.menuEl.contains(target)) ||
                  (state.moreBtnEl && state.moreBtnEl.contains(target)))
              )
            ) {
              closeMenu(false);
            }
            if (
              state.threadToolsMenuOpen &&
              !(
                target instanceof Node &&
                ((state.threadToolsMenuEl && state.threadToolsMenuEl.contains(target)) ||
                  (state.threadToolsBtnEl && state.threadToolsBtnEl.contains(target)))
              )
            ) {
              closeThreadToolsMenu(false);
            }
          },
          true,
        );
        document.addEventListener(
          "keydown",
          (event) => {
            if (state.menuOpen && event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closeMenu(true);
            } else if (state.threadToolsMenuOpen && event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              closeThreadToolsMenu(true);
            }
          },
          true,
        );
        window.addEventListener("blur", () => {
          closeMenu(false);
          closeThreadToolsMenu(false);
          clearLocalHeaderHover(state.hoverHeaderEl);
        });
        document.documentElement.addEventListener("mouseleave", () => {
          clearLocalHeaderHover(state.hoverHeaderEl);
        });
        window.addEventListener("resize", () => {
          closeMenu(false);
          closeThreadToolsMenu(false);
          scheduleDragRegionMeasure();
        });
      };

      const hasVisibleRightButtons = (rightGroup) => {
        if (!rightGroup) return false;
        for (const child of Array.from(rightGroup.children)) {
          if (!(child instanceof HTMLElement)) continue;
          if (child.hidden) continue;
          const style = getComputedStyle(child);
          if (style.display === "none" || style.visibility === "hidden") continue;
          return true;
        }
        return false;
      };

      const isPrebootErrorVisible = () => {
        const err = document.getElementById("oa-preboot-error");
        if (!err || err.hidden) return false;
        const style = getComputedStyle(err);
        return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
      };

      const isPrebootBlocking = () => {
        const preboot = document.getElementById("oa-preboot");
        if (!preboot) return false;
        if (preboot.hidden) return false;
        const style = getComputedStyle(preboot);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
          return false;
        }
        return !isPrebootErrorVisible();
      };

      const isToolbarSurfaceReady = () => {
        if (window !== window.top) return false;
        if (!state.config) return false;
        if (isPrebootBlocking() || isPrebootErrorVisible()) return false;
        const header = document.querySelector("header[data-bottega-toolbar]");
        return Boolean(header && header.getAttribute("data-bottega-space-toolbar") === "active");
      };

      const hasPendingLifecycleListener = (status) => {
        for (const entry of state.lifecycleListeners.values()) {
          if (entry.notifiedStatus !== status) return true;
        }
        return false;
      };

      const notifyLifecycle = (status) => {
        for (const entry of state.lifecycleListeners.values()) {
          if (entry.notifiedStatus === status) continue;
          entry.notifiedStatus = status;
          try {
            entry.listener(status);
          } catch {}
        }
      };

      const maybeEmitLifecycle = () => {
        if (window !== window.top) return;
        if (isPrebootErrorVisible()) {
          if (hasPendingLifecycleListener("error")) {
            notifyLifecycle("error");
          }
          return;
        }
        if (state.readyScheduled || !hasPendingLifecycleListener("ready")) return;
        if (!isToolbarSurfaceReady()) return;
        state.readyScheduled = true;
        const finish = () => {
          state.readyScheduled = false;
          if (isPrebootErrorVisible()) {
            if (hasPendingLifecycleListener("error")) {
              notifyLifecycle("error");
            }
            return;
          }
          if (!isToolbarSurfaceReady()) return;
          notifyLifecycle("ready");
        };
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => requestAnimationFrame(finish));
        } else {
          finish();
        }
      };

      const apply = (configChanged) => {
        if (window !== window.top) return;
        const header = document.querySelector("header[data-bottega-toolbar]");
        if (!header) {
          maybeEmitLifecycle();
          return;
        }
        ensureStyle();
        bindGlobalListeners();

        const cfg = state.config;
        let backWrap = header.querySelector("[data-bottega-space-back-wrap]");
        let moreWrap = header.querySelector("[data-bottega-space-more-wrap]");
        let threadToolsWrap = header.querySelector("[data-bottega-thread-tools-more-wrap]");

        if (!cfg) {
          closeMenu(false);
          closeThreadToolsMenu(false);
          header.removeAttribute("data-bottega-space-toolbar");
          header.removeAttribute("data-bottega-toolbar-mode");
          header.removeAttribute("data-bottega-thread-stage");
          header.removeAttribute("data-bottega-thread-tools-overflow");
          header.removeAttribute("data-bottega-card-focused");
          header.removeAttribute("data-bottega-card-header-hovered");
          header.removeAttribute("data-bottega-card-host-hover-only");
          header.removeAttribute("data-bottega-card-local-hover");
          header.style.removeProperty("--bottega-space-inset-left");
          header.style.removeProperty("--bottega-space-inset-right");
          header.style.removeProperty("--bottega-space-toolbar-height");
          if (backWrap && !backWrap.hidden) backWrap.hidden = true;
          if (moreWrap && !moreWrap.hidden) moreWrap.hidden = true;
          if (threadToolsWrap && !threadToolsWrap.hidden) threadToolsWrap.hidden = true;
          if (state.threadRightGroupEl) {
            state.threadRightGroupEl.removeAttribute("data-bottega-thread-right-group");
            state.threadRightGroupEl = null;
          }
          syncCardCloseObserver();
          teardownHeaderHoverBinding();
          teardownDragRegionObserver();
          emitDragRegion(null);
          maybeEmitLifecycle();
          return;
        }

        const isThreadMode = Boolean(
          cfg.headerStage ||
            typeof cfg.cardFocused === "boolean" ||
            (cfg.labels && cfg.labels.closeCard),
        );
        header.setAttribute("data-bottega-space-toolbar", "active");
        header.setAttribute("data-bottega-toolbar-mode", isThreadMode ? "thread" : "space");
        const isUnfocusedThreadCard = isThreadMode && cfg.cardFocused === false;
        const usesHostHoverOnly = isUnfocusedThreadCard && cfg.cardHostHoverOnly === true;
        if (isUnfocusedThreadCard) {
          header.setAttribute("data-bottega-card-focused", "false");
          if (usesHostHoverOnly) {
            header.setAttribute("data-bottega-card-host-hover-only", "true");
            teardownHeaderHoverBinding();
          } else {
            header.removeAttribute("data-bottega-card-host-hover-only");
            syncHeaderHoverBinding(header);
          }
          if (cfg.cardHeaderHovered === true) {
            header.setAttribute("data-bottega-card-header-hovered", "true");
            if (state.hoverLeaveTimer) {
              clearLocalHeaderHover(header);
            }
          } else {
            header.removeAttribute("data-bottega-card-header-hovered");
          }
        } else {
          header.removeAttribute("data-bottega-card-focused");
          header.removeAttribute("data-bottega-card-header-hovered");
          header.removeAttribute("data-bottega-card-host-hover-only");
          teardownHeaderHoverBinding();
        }
        const resolvedThreadStage = isThreadMode
          ? cfg.headerStage === "full" || cfg.headerStage === "mid" || cfg.headerStage === "narrow"
            ? cfg.headerStage
            : header.offsetWidth > 0
              ? header.offsetWidth < 280
                ? "narrow"
                : header.offsetWidth < 360
                  ? "mid"
                  : "full"
              : "full"
          : null;
        if (resolvedThreadStage) {
          header.setAttribute("data-bottega-thread-stage", resolvedThreadStage);
          if (resolvedThreadStage !== "mid") closeThreadToolsMenu(false);
        } else {
          header.removeAttribute("data-bottega-thread-stage");
        }
        header.style.setProperty("--bottega-space-inset-left", Math.max(0, Math.round(cfg.insetLeft || 0)) + "px");
        header.style.setProperty("--bottega-space-inset-right", Math.max(0, Math.round(cfg.insetRight || 0)) + "px");
        if (typeof cfg.toolbarHeight === "number" && Number.isFinite(cfg.toolbarHeight)) {
          header.style.setProperty("--bottega-space-toolbar-height", Math.round(cfg.toolbarHeight) + "px");
        } else {
          header.style.removeProperty("--bottega-space-toolbar-height");
        }

        const reactChildren = Array.from(header.children).filter(
          (el) =>
            !el.hasAttribute("data-bottega-space-back-wrap") &&
            !el.hasAttribute("data-bottega-space-more-wrap") &&
            !el.hasAttribute("data-bottega-thread-tools-more-wrap"),
        );
        const leftGroup = reactChildren[0] || null;
        const rightGroup = reactChildren.length > 1 ? reactChildren[reactChildren.length - 1] : null;
        if (state.threadRightGroupEl && state.threadRightGroupEl !== rightGroup) {
          state.threadRightGroupEl.removeAttribute("data-bottega-thread-right-group");
        }
        state.threadRightGroupEl = isThreadMode ? rightGroup : null;
        if (isThreadMode && rightGroup) {
          rightGroup.setAttribute("data-bottega-thread-right-group", "");
          const multiButtons = collectThreadRightButtons(rightGroup).length >= 2;
          if (multiButtons) {
            if (!threadToolsWrap) {
              threadToolsWrap = document.createElement("div");
              threadToolsWrap.setAttribute("data-bottega-thread-tools-more-wrap", "");
              const btn = document.createElement("button");
              btn.type = "button";
              btn.setAttribute("data-bottega-thread-tools-more", "");
              btn.setAttribute("aria-haspopup", "menu");
              btn.setAttribute("aria-expanded", "false");
              btn.setAttribute("aria-label", cfg.labels.more || "More tools");
              btn.setAttribute("title", cfg.labels.more || "More tools");
              btn.appendChild(makeIcon("ellipsis"));
              bindMenuTrigger(
                btn,
                () => state.threadToolsMenuOpen,
                () => state.threadToolsMenuEl,
                openThreadToolsMenu,
                closeThreadToolsMenu,
              );
              threadToolsWrap.appendChild(btn);
              state.threadToolsBtnEl = btn;
            } else {
              state.threadToolsBtnEl = threadToolsWrap.querySelector("[data-bottega-thread-tools-more]");
              if (state.threadToolsBtnEl) {
                state.threadToolsBtnEl.setAttribute("aria-label", cfg.labels.more || "More tools");
                state.threadToolsBtnEl.setAttribute("title", cfg.labels.more || "More tools");
              }
            }
            if (threadToolsWrap.nextElementSibling !== rightGroup) {
              header.insertBefore(threadToolsWrap, rightGroup);
            }
            threadToolsWrap.hidden = false;
            header.setAttribute("data-bottega-thread-tools-overflow", "ready");
          } else {
            header.removeAttribute("data-bottega-thread-tools-overflow");
            if (threadToolsWrap) threadToolsWrap.hidden = true;
            closeThreadToolsMenu(false);
          }
        } else {
          header.removeAttribute("data-bottega-thread-tools-overflow");
          if (threadToolsWrap) threadToolsWrap.hidden = true;
          closeThreadToolsMenu(false);
        }

        if (cfg.showBack) {
          if (!backWrap) {
            backWrap = document.createElement("div");
            backWrap.setAttribute("data-bottega-space-back-wrap", "");
            const backBtn = document.createElement("button");
            backBtn.type = "button";
            backBtn.setAttribute("data-bottega-space-back", "");
            backBtn.appendChild(makeIcon("chevron-left"));
            const labelSpan = document.createElement("span");
            labelSpan.setAttribute("data-bottega-space-back-label", "");
            backBtn.appendChild(labelSpan);
            backBtn.addEventListener("click", (event) => {
              event.preventDefault();
              event.stopPropagation();
              closeMenu(false);
              state.onAction("space_back");
            });
            const sep = document.createElement("span");
            sep.setAttribute("data-bottega-space-back-sep", "");
            sep.setAttribute("aria-hidden", "true");
            backWrap.appendChild(backBtn);
            backWrap.appendChild(sep);
          }
          if (leftGroup && backWrap.nextElementSibling !== leftGroup) {
            header.insertBefore(backWrap, leftGroup);
          } else if (!leftGroup && !backWrap.isConnected) {
            header.prepend(backWrap);
          }
          backWrap.hidden = false;
          const backBtn = backWrap.querySelector("[data-bottega-space-back]");
          const backLabel = backWrap.querySelector("[data-bottega-space-back-label]");
          if (backBtn) {
            backBtn.setAttribute("aria-label", cfg.labels.backAriaLabel || cfg.labels.back);
            backBtn.setAttribute("title", cfg.labels.backAriaLabel || cfg.labels.back);
          }
          if (backLabel && backLabel.textContent !== cfg.labels.back) {
            backLabel.textContent = cfg.labels.back;
          }
        } else if (backWrap) {
          backWrap.hidden = true;
        }

        if (cfg.showMore) {
          if (!moreWrap) {
            moreWrap = document.createElement("div");
            moreWrap.setAttribute("data-bottega-space-more-wrap", "");
            const moreBtn = document.createElement("button");
            moreBtn.type = "button";
            moreBtn.setAttribute("data-bottega-space-more", "");
            moreBtn.setAttribute("aria-haspopup", "menu");
            moreBtn.setAttribute("aria-expanded", "false");
            moreBtn.appendChild(makeIcon("ellipsis"));
            bindMenuTrigger(
              moreBtn,
              () => state.menuOpen,
              () => state.menuEl,
              openMenu,
              closeMenu,
            );
            moreWrap.appendChild(moreBtn);
            state.moreBtnEl = moreBtn;
          } else {
            state.moreBtnEl = moreWrap.querySelector("[data-bottega-space-more]");
          }
          if (rightGroup && moreWrap.nextElementSibling !== rightGroup) {
            header.insertBefore(moreWrap, rightGroup);
          } else if (!rightGroup && !moreWrap.isConnected) {
            header.appendChild(moreWrap);
          }
          moreWrap.hidden = false;
          moreWrap.setAttribute("data-has-siblings", hasVisibleRightButtons(rightGroup) ? "true" : "false");
          if (state.moreBtnEl) {
            state.moreBtnEl.setAttribute("aria-label", cfg.labels.more);
            state.moreBtnEl.setAttribute("title", cfg.labels.more);
          }
        } else {
          if (moreWrap) moreWrap.hidden = true;
          closeMenu(false);
        }
        if (state.menuOpen && configChanged) {
          rebuildMenuItems();
          positionMenu();
        }
        if (typeof state.onDragRegion === "function") {
          syncDragRegionObserver(header);
          scheduleDragRegionMeasure();
        }
        syncCardCloseObserver();
        maybeEmitLifecycle();
      };

      const canWriteOwner = (owner) => !(owner === "desktop" && state.owner === "server");

      const controller = {
        sync(config, onAction, owner) {
          if (!canWriteOwner(owner)) return;
          if (owner) state.owner = owner;
          state.config = config || null;
          if (typeof onAction === "function") state.onAction = onAction;
          apply(true);
        },
        setConfig(config, owner, onAction) {
          if (!canWriteOwner(owner)) return;
          if (owner) state.owner = owner;
          state.config = config || null;
          if (typeof onAction === "function") state.onAction = onAction;
          apply(true);
        },
        setDragRegionListener(listener) {
          const nextListener = typeof listener === "function" ? listener : null;
          if (nextListener === state.onDragRegion) return;
          state.onDragRegion = nextListener;
          state.hasEmittedDragRegion = false;
          state.lastDragRegion = null;
          if (!nextListener) {
            teardownDragRegionObserver();
            return;
          }
          bindGlobalListeners();
          const header = document.querySelector("header[data-bottega-toolbar]");
          if (header && state.config) {
            syncDragRegionObserver(header);
          } else {
            teardownDragRegionObserver();
          }
          scheduleDragRegionMeasure();
        },
        setHeaderHoverListener(listener) {
          const nextListener = typeof listener === "function" ? listener : null;
          if (nextListener === state.onHeaderHover) return;
          state.onHeaderHover = nextListener;
          if (nextListener && state.lastHeaderHover) {
            try {
              nextListener(true);
            } catch {}
          }
        },
        setLifecycleListener(owner, listener) {
          const key = owner || "default";
          if (typeof listener !== "function") {
            state.lifecycleListeners.delete(key);
            return;
          }
          const existing = state.lifecycleListeners.get(key);
          state.lifecycleListeners.set(key, {
            listener,
            notifiedStatus: existing ? existing.notifiedStatus : null,
          });
          maybeEmitLifecycle();
        },
        reapply() {
          apply(false);
        },
      };
      globalThis[spaceToolbarSymbol] = controller;
      return controller;
    };
  `;
}

export function buildSpaceArtifactToolbarUpdateScript(
  config: SpaceArtifactToolbarConfig | null,
): string {
  return `(() => {
    if (window !== window.top) return;
    const ctrl = globalThis[Symbol.for("__bottegaSpaceToolbar")];
    if (ctrl && typeof ctrl.setConfig === "function") {
      ctrl.setConfig(${JSON.stringify(config)}, "server", (action) => {
        const trigger = globalThis.__bottegaSpaceToolbarAction;
        if (typeof trigger === "function") void trigger(action);
      });
    }
  })();`;
}
