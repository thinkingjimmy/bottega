/**
 * [INPUT]: Markdown cell contents and the rendered table in its scroll viewport.
 * [OUTPUT]: Column sizing, short value wrapping, pinning, and geometry for find and export.
 * [POS]: Shared layout rules for Markdown tables in chat and file previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Element as HastElement } from "hast";
import { useLayoutEffect, useRef } from "react";
import { observeResize } from "~/lib/observeResize";
import { prepareColumnLayout } from "./columnWidths";

const MAX_PINNED_FRACTION = 0.3;
const MAX_SHORT_HEADING_UNITS = 16;
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const NUMERIC_VALUE = /^(?=.*\p{N})[\p{N}\p{Sc}\s.,:%％+−–—→↔↑↓/()年月日时分秒-]+$/u;
const TIME_PART = String.raw`\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:\s?(?:[AP]\.?M\.?|UTC|GMT|Z|[+-]\d{2}:?\d{2}))?`;
const MONTH_NAME = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?`;
const SHORT_DATE_TIME = new RegExp(
  `^(?:` +
    `\\d{4}-\\d{2}-\\d{2}(?:[T\\s]${TIME_PART})?` +
    `|${TIME_PART}` +
    `|${MONTH_NAME}\\s+\\d{1,2}(?:,?\\s+\\d{4})?(?:\\s+${TIME_PART})?` +
    `|\\d{1,2}\\s+${MONTH_NAME}(?:\\s+\\d{4})?(?:\\s+${TIME_PART})?` +
    `)$`,
  "i",
);

function plainCellText(cell: HastElement | undefined): string | null {
  const allowCode = cell?.tagName === "th";
  let text = "";
  for (const child of cell?.children ?? []) {
    if (child.type === "text") text += child.value;
    else if (
      child.type === "element" &&
      (child.tagName === "strong" ||
        child.tagName === "em" ||
        (allowCode && child.tagName === "code"))
    ) {
      for (const part of child.children) {
        if (part.type !== "text") return null;
        text += part.value;
      }
    } else return null;
    if (text.length > 24) return null;
  }
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function headingUnits(text: string): number {
  let units = 0;
  for (const char of text) units += CJK_CHAR.test(char) ? 2 : 1;
  return units;
}

// Keep short headings, dates, and values like "331 → 142" intact. Rich content stays free to wrap.
export function isShortTableValue(cell: HastElement | undefined): boolean {
  const text = plainCellText(cell);
  if (!text) return false;
  if (cell?.tagName === "th") return headingUnits(text) <= MAX_SHORT_HEADING_UNITS;
  return text.length <= 6 || NUMERIC_VALUE.test(text) || SHORT_DATE_TIME.test(text);
}

export function useMarkdownTableRef(source: HastElement | undefined) {
  const ref = useRef<HTMLTableElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measure the mounted cells and detach their resize observer when the rendered table changes.
  useLayoutEffect(() => observeMarkdownTable(ref.current, source !== undefined), [source]);
  return ref;
}

function observeMarkdownTable(table: HTMLTableElement | null, settled: boolean) {
  const viewport = table?.parentElement;
  const first = table?.rows[0]?.cells[0];
  // The first cell of each row must describe the same column.
  if (!table || !viewport || !first || table.querySelector("table, [colspan], [rowspan]")) return;

  const doc = table.ownerDocument;
  const fonts = doc.fonts;
  const fontKey = () => {
    const style = getComputedStyle(table);
    return `${style.fontFamily}\0${style.fontSize}\0${style.getPropertyValue("--font-mono")}`;
  };
  let measured = false;
  let measuredFont = "";
  let fitColumns: ReturnType<typeof prepareColumnLayout>;
  const remeasure = () => {
    fitColumns?.(null);
    fitColumns = undefined;
    measured = false;
    measuredFont = "";
    if (!table.offsetWidth) return;
    fitColumns = prepareColumnLayout(table);
    measured = true;
    measuredFont = fontKey();
    fitColumns?.(viewport.clientWidth);
  };
  const onFontStyleChange = () => {
    if (measured && fontKey() !== measuredFont) remeasure();
  };
  let rootObserver: MutationObserver | undefined;
  if (settled) {
    remeasure();
    fonts.addEventListener("loadingdone", remeasure);
    rootObserver = new MutationObserver(onFontStyleChange);
    rootObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });
  }

  const unpin = () => {
    if (!viewport.dataset.pinnedColumn) return;
    viewport.removeAttribute("data-pinned-column");
    viewport.style.removeProperty("--pinned-column-width");
  };
  const stop = observeResize([viewport, table, first], () => {
    const available = viewport.clientWidth;
    // A table inside a closed disclosure has no text geometry until it opens.
    if (settled && available && (!measured || fontKey() !== measuredFont)) remeasure();
    else fitColumns?.(available);
    const width = first.offsetWidth;
    if (table.offsetWidth <= available || !width || width > available * MAX_PINNED_FRACTION) {
      unpin();
      return;
    }
    // Appending rows during streaming often changes only the table's height.
    const side = table.matches(":dir(rtl)") ? "right" : "left";
    if (viewport.dataset.pinnedColumn !== side) viewport.dataset.pinnedColumn = side;
    viewport.style.setProperty("--pinned-column-width", `${width}px`);
  });
  return () => {
    stop();
    rootObserver?.disconnect();
    fonts.removeEventListener("loadingdone", remeasure);
    fitColumns?.(null);
    unpin();
  };
}

/** Find uses physical coordinates, including for tables with their first column on the right. */
export function markdownViewportBounds(viewport: Element, range: Range): DOMRect {
  const bounds = viewport.getBoundingClientRect();
  const side = viewport instanceof HTMLElement ? viewport.dataset.pinnedColumn : undefined;
  if (!side) return bounds;
  const first = range.startContainer.parentElement?.closest("tr")?.cells[0];
  if (!first || first.contains(range.startContainer)) return bounds;
  const width = first.getBoundingClientRect().width;
  if (side === "left") bounds.x += width;
  bounds.width -= width;
  return bounds;
}

/** The first cell's original edge is flush with the table, even when it is off screen. */
export function pinnedCellOffset(cell: Element, table: DOMRect): number {
  if (!(cell instanceof HTMLTableCellElement) || cell.cellIndex !== 0) return 0;
  const side = cell.closest<HTMLElement>("[data-pinned-column]")?.dataset.pinnedColumn;
  if (!side) return 0;
  const rect = cell.getBoundingClientRect();
  return side === "right" ? rect.right - table.right : rect.left - table.left;
}
