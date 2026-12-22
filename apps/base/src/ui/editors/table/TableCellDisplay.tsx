/**
 * [INPUT]: A Base table cell (row, column), row-height tier, column width, writability, and Lightbox / refresh hooks.
 * [OUTPUT]: Unified cell display rendering rich-media AttachmentCell, colored OptionPills, and multiline clamped text for writable, read-only, and generated cells.
 * [POS]: Single presentation path shared by TableView and TableCell, eliminating writable/read-only display divergence.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  baseCellText,
  isBinaryCell,
  type BaseColumn,
  type BaseRow,
} from "../../../core/model/base-values";
import type { TableRowHeight } from "../../../core/model/views";
import type { BaseTable } from "../../../data/catalog";
import { AttachmentCell } from "../../media/AttachmentCell";
import type { LightboxRequest } from "../../media/Lightbox";
import { ProjectFileChip } from "../../fields/ProjectFileChip";
import { OptionPills } from "./OptionPills";

export function isRichAttachmentCell(row: BaseRow, column: BaseColumn): boolean {
  if (column.type !== "attachment") return false;
  const storage = row.snapshot.find((part) => part.column === column.id)?.storage;
  return !isBinaryCell(column, storage);
}

export function TableCellContent({
  row,
  column,
  showEmptyDot = false,
}: {
  row: BaseRow;
  column: BaseColumn;
  showEmptyDot?: boolean | undefined;
}) {
  const raw = row.values[column.id];
  const emptyDot = showEmptyDot ? (
    <span aria-hidden className="empty-cell">
      ·
    </span>
  ) : null;

  if (column.type === "select" || column.type === "multiselect") {
    return <OptionPills column={column} value={raw} emptyFallback={emptyDot} />;
  }

  if (column.type === "file") {
    return <ProjectFileChip value={raw} emptyFallback={emptyDot} />;
  }

  const display = baseCellText(column, raw);
  if (!display) {
    return emptyDot;
  }
  return <span className="cell-text-lines">{display}</span>;
}

export function TableCellDisplay({
  table,
  row,
  column,
  rowHeight,
  writable,
  mobile = false,
  columnWidth,
  onOpenLightbox,
  onRefresh,
  onError,
}: {
  table: BaseTable;
  row: BaseRow;
  column: BaseColumn;
  rowHeight: TableRowHeight;
  writable: boolean;
  mobile?: boolean | undefined;
  columnWidth: number;
  onOpenLightbox: (request: LightboxRequest) => void;
  onRefresh?: (() => Promise<number>) | undefined;
  onError?: ((message: string) => void) | undefined;
}) {
  if (isRichAttachmentCell(row, column)) {
    return (
      <AttachmentCell
        table={table}
        row={row}
        column={column}
        rowHeight={rowHeight}
        writable={writable}
        mobile={mobile}
        columnWidth={columnWidth}
        onOpenLightbox={onOpenLightbox}
        onRefresh={onRefresh}
        onError={onError}
      />
    );
  }

  const isPillColumn =
    column.type === "select" || column.type === "multiselect" || column.type === "file";
  return (
    <span className={isPillColumn ? "cell-text cell-pills" : "cell-text"}>
      <TableCellContent row={row} column={column} />
    </span>
  );
}
