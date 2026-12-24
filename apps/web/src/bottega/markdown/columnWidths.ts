/**
 * [INPUT]: A mounted Markdown table and its rendered text fragments.
 * [OUTPUT]: Soft width hints and wrapping for labels alongside longer descriptions.
 * [POS]: Content sizing for the shared chat and file Markdown renderer.
 * [PROTOCOL]: Update this header when making changes.
 */

const MAX_SAMPLE_ROWS = 32;
const MIN_READABLE_WIDTH_EM = 6;
const LABEL_WIDTH_EM = 10;

// Ranges include both a formatted element and its text. Count the horizontal extent of
// each line once, then add the lines to estimate the unwrapped width in the actual font.
function contentWidth(cell: HTMLTableCellElement, range: Range, lineHeight: number): number {
  range.selectNodeContents(cell);
  const rects = range.getClientRects();
  if (rects.length <= 1) return rects[0]?.width ?? 0;
  const top = rects[0]!.top;
  const lines = new Map<number, { left: number; right: number }>();
  for (const rect of rects) {
    const index = Math.round((rect.top - top) / lineHeight);
    const line = lines.get(index);
    if (line) {
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
    } else {
      lines.set(index, { left: rect.left, right: rect.right });
    }
  }
  let width = 0;
  for (const line of lines.values()) width += line.right - line.left;
  return width;
}

/** Measure once per source. Resizing only switches the hints on or off as the table fits. */
export function prepareColumnLayout(table: HTMLTableElement) {
  const headers = table.tHead?.rows[0]?.cells;
  const rows = table.tBodies[0]?.rows;
  if (!headers || headers.length < 2 || !rows?.length) return;
  const style = getComputedStyle(table);
  const fontSize = Number.parseFloat(style.fontSize);
  const zoom = table.getBoundingClientRect().width / table.offsetWidth;
  if (!zoom || !Number.isFinite(zoom)) return undefined;
  const em = fontSize * zoom;
  const lineHeight = (Number.parseFloat(style.lineHeight) || fontSize) * zoom;
  const range = table.ownerDocument.createRange();
  const count = Math.min(rows.length, MAX_SAMPLE_ROWS);
  const step = (rows.length - 1) / Math.max(count - 1, 1);
  const sample = Array.from({ length: count }, (_, i) => rows[Math.round(i * step)]!);
  const sampledRows = new Set(sample);
  const columns = Array.from(headers, (header, index) => {
    const values: number[] = [];
    for (const row of sample) {
      const cell = row.cells[index];
      if (!cell || cell.querySelector("img, svg, input, pre, [data-markdown-math]"))
        return undefined;
      const width = contentWidth(cell, range, lineHeight);
      if (width > 0) values.push(width / em);
    }
    if (!values.length) return undefined;
    values.sort((a, b) => a - b);
    const last = values.length - 1;
    // Use the lower P75 sample. With fewer than three values, keep room for both.
    const typical = values[last < 2 ? last : Math.floor(last * 0.75)]!;
    let longest = Math.max(contentWidth(header, range, lineHeight) / em, values[last]!);
    const compact = typical <= LABEL_WIDTH_EM;
    if (compact && rows.length > MAX_SAMPLE_ROWS) {
      // Find the widest unsampled candidate across all rows without extra layout reads.
      let widest: HTMLTableCellElement | undefined;
      let widestLen = LABEL_WIDTH_EM;
      for (const row of rows) {
        if (sampledRows.has(row)) continue;
        const cell = row.cells[index];
        const text = cell?.textContent;
        if (!cell || !text) continue;
        let len = 0;
        for (const ch of text) len += ch.charCodeAt(0) > 0x2e7f ? 2 : 1;
        if (len > widestLen) {
          widestLen = len;
          widest = cell;
        }
      }
      if (widest) longest = Math.max(longest, contentWidth(widest, range, lineHeight) / em);
    }
    const width = Math.min(longest, LABEL_WIDTH_EM);
    const cellStyle = getComputedStyle(header);
    const padding =
      Number.parseFloat(cellStyle.paddingLeft) + Number.parseFloat(cellStyle.paddingRight);
    const withPadding = (size: number) => (Math.ceil(size * fontSize) + padding) / fontSize;
    return {
      index,
      header,
      natural: withPadding(longest),
      width: compact ? withPadding(width) : undefined,
      minimum: withPadding(Math.min(width, MIN_READABLE_WIDTH_EM)),
    };
  });
  if (!columns.some((column) => column && column.width === undefined)) return;
  const natural = columns.reduce((sum, column) => sum + (column?.natural ?? 0), 0);
  let active = false;
  // Keep native sizing when every column fits. Only compact columns receive a preferred width.
  return (available: number | null) => {
    const needed = available !== null && available < natural * fontSize;
    if (needed === active) return;
    active = needed;
    for (const column of columns) {
      if (!column) continue;
      const { index, header, width, minimum } = column;
      if (width) header.style.setProperty("--markdown-column-width", active ? `${width}em` : null);
      header.style.setProperty("--markdown-column-min", active ? `${minimum}em` : null);
      if (width) {
        for (const row of rows) row.cells[index]?.toggleAttribute("data-wrap-label", active);
      }
    }
  };
}
