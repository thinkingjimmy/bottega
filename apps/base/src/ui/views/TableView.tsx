/**
 * [INPUT]: Paged SQLite rows, TanStack Table and Virtual, typed cell editors, unified cell display, Lightbox, saved column widths, and live totals.
 * [OUTPUT]: A virtual table with rich-media attachment cells, colored option pills, Lightbox preview/undo, in-cell editing, grouped totals, and resizable frozen leading columns.
 * [POS]: Adapts the former Base table's rendering and resize behavior to server paging.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/controls/button";
import { SlimScroller } from "../../components/layout/slim-scroller";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import { useCoarsePointer } from "../../components/hooks/use-mobile";
import { ColumnResizeHandle } from "./table/ColumnResizeHandle";
import { baseCellText, type BaseColumn, type BaseRow } from "../../core/model/base-values";
import { MoreRows, ReadError, useViewPages, type ViewProps } from "./common";
import { deleteRows } from "../../data/mutations";
import { FormDialog } from "../editors/FormDialog";
import { TableCell } from "../editors/table/TableCell";
import { isRichAttachmentCell, TableCellDisplay } from "../editors/table/TableCellDisplay";
import { editorKind, sameCell, useCellEditing } from "../editors/table/useCellEditing";
import { MediaLightboxOverlay, useMediaLightbox } from "../media/Lightbox";
import { ColumnMenuItems, columnIcon, type ColumnActions } from "../chrome/ColumnMenu";
import { useBaseText } from "../i18n/translate";
import type { TableCalculation, TableRowHeight } from "../../core/model/views";
import { groupRows } from "./table/groupRows";
import {
  isRichMediaTableLayout,
  resolveTableColumnWidth,
  shouldFreezeFirstColumn,
  tableRowHeight,
  tableTextClampLines,
} from "./table/mobileTableLayout.logic";
import { GroupSubtotal, TableSummary } from "./TableSummary";

const rowsPerPage = 100;
const selectionWidth = 36;
const actionsWidth = 48;

export function TableView(
  props: Omit<ViewProps<"table">, "refresh"> & {
    savingView: boolean;
    refresh: () => Promise<number>;
    columnActions: ColumnActions;
    changeWidth: (column: string, width: number) => void;
    changeCalculation: (column: string, value: TableCalculation | null) => void;
    footerRowCount?: { value: number; label: string } | undefined;
    mobile?: boolean | undefined;
    selection?:
      | {
          active: boolean;
          selected: Record<string, BaseRow>;
          toggle: (row: BaseRow, checked: boolean) => void;
          clear: () => void;
        }
      | undefined;
  },
) {
  const t = useBaseText();
  const caption = useId();
  const errorId = useId();
  const scroll = useRef<HTMLDivElement>(null);
  const summaryScroll = useRef<HTMLDivElement>(null);
  const coarse = useCoarsePointer();
  const [preview, setPreview] = useState<{ column: string; width: number } | null>(null);
  const {
    table,
    view,
    writable,
    edit,
    remove,
    changeSort,
    savingView,
    columnActions,
    mobile = false,
    selection,
  } = props;
  const [visiblePage, setVisiblePage] = useState(0);
  const [localSelected, setLocalSelected] = useState<Record<string, BaseRow>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mediaError, setMediaError] = useState<string>();
  const lightbox = useMediaLightbox({ refresh: props.refresh, mobile, writable });
  const selected = selection ? selection.selected : localSelected;
  const selectedRows = Object.values(selected);
  const clearSelection = selection?.clear ?? (() => setLocalSelected({}));
  const showSelectionColumn = selection ? selection.active : writable && !mobile;
  const data = useViewPages(props, rowsPerPage, view.config.groupBy ? undefined : visiblePage);
  const hidden = view.config.hiddenColumns;
  const visible = useMemo(
    () => table.columns.filter((column) => !column.hidden && !hidden?.includes(column.id)),
    [table.columns, hidden],
  );
  const columns = useMemo(
    () =>
      visible.map((column) => ({
        id: column.id,
        accessorFn: (row: BaseRow) => row.values[column.id],
      })),
    [visible],
  );
  const editing = useCellEditing({
    table,
    rows: data.rows,
    columns: visible,
    revision: data.revision,
    writable,
    refresh: props.refresh,
    viewport: scroll,
  });
  const original = editing.active?.row;
  const originalIndex = editing.active?.index ?? 0;
  const shown = useMemo(() => {
    if (!original || data.rows.some(({ id }) => id === original.id)) return data.rows;
    // Keep the draft addressable when another writer deletes the row or moves it out of the view.
    const rows = [...data.rows];
    rows.splice(originalIndex, 0, original);
    return rows;
  }, [data.rows, original, originalIndex]);
  const groupField = view.config.groupBy
    ? table.columns.find(({ id }) => id === view.config.groupBy)
    : undefined;
  const layout = useMemo(
    () => (groupField && data.revision >= 0 ? groupRows(shown, groupField, data.more) : undefined),
    [groupField, shown, data.more, data.revision],
  );
  const pinned = useMemo(
    () => (original ? (layout ?? shown).findIndex(({ id }) => id === original.id) : -1),
    [original, layout, shown],
  );
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      return pinned >= 0 && !indexes.includes(pinned)
        ? [...indexes, pinned].sort((a, b) => a - b)
        : indexes;
    },
    [pinned],
  );
  // oxlint-disable-next-line react/incompatible-library -- The TanStack row model is consumed within this component.
  const grid = useReactTable({
    data: shown,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    autoResetAll: false,
  });
  const rows = grid.getRowModel().rows;
  const rowHeight: TableRowHeight = view.config.rowHeight ?? "compact";
  const activeRowHeight = tableRowHeight(mobile, rowHeight);
  const compactRowHeight = tableRowHeight(mobile, "compact");
  const textClampLines = tableTextClampLines[rowHeight];
  const richMediaLayout = isRichMediaTableLayout(rowHeight, visible);
  const [viewportWidth, setViewportWidth] = useState<number | undefined>(() =>
    typeof window === "undefined" ? undefined : window.innerWidth,
  );
  useEffect(() => {
    if (!mobile || !richMediaLayout) return;
    const viewport = scroll.current;
    if (!viewport) return;
    const updateWidth = () => {
      const width = Math.round(viewport.clientWidth);
      if (width > 0) setViewportWidth((current) => (current === width ? current : width));
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [mobile, richMediaLayout]);
  const virtual = useVirtualizer({
    count: layout?.length ?? rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: (index) => {
      const item = layout?.[index];
      return item && item.kind !== "row" ? compactRowHeight : activeRowHeight;
    },
    rangeExtractor,
    getItemKey: (index) => layout?.[index]?.id ?? rows[index]?.id ?? index,
    initialRect: { width: 320, height: 480 },
    overscan: 8,
    // This release of react-virtual may otherwise synchronously flush inside React's mounting effect.
    useFlushSync: false,
  });
  useEffect(() => {
    virtual.measure();
  }, [activeRowHeight, compactRowHeight, virtual]);
  const items = virtual.getVirtualItems();
  const padEnd = Math.max(0, virtual.getTotalSize() - (items.at(-1)?.end ?? 0));
  const separateSummaryBar = Boolean(props.footerRowCount);
  const colspan = Math.max(
    1,
    visible.length +
      (showSelectionColumn ? 1 : 0) +
      (writable ? 1 : 0) +
      (separateSummaryBar ? 1 : 0),
  );
  const widths = view.config.columnWidths;
  const widthOptions = richMediaLayout
    ? { richMedia: true, ...(mobile ? { viewportWidth } : {}) }
    : undefined;
  const widthFor = (column: BaseColumn) =>
    resolveTableColumnWidth(column, widths, preview, mobile, widthOptions);
  const first = visible[0];
  const firstWidth = first ? widthFor(first) : 0;
  const freezeFirst = shouldFreezeFirstColumn(firstWidth, mobile);
  const leadingWidth = showSelectionColumn ? selectionWidth : 0;
  const tableWidth = visible.reduce(
    (total, column) => total + widthFor(column),
    (showSelectionColumn ? selectionWidth : 0) + (writable ? actionsWidth : 0),
  );
  const sort = view.config.sort ?? [];
  const colgroup = (
    <colgroup>
      {showSelectionColumn ? <col style={{ inlineSize: selectionWidth }} /> : null}
      {visible.map((column) => (
        <col key={column.id} style={{ inlineSize: widthFor(column) }} />
      ))}
      {writable ? <col style={{ inlineSize: actionsWidth }} /> : null}
      {/* Extra viewport space belongs to this gutter so saved widths remain exact. */}
      <col />
    </colgroup>
  );

  const showSeparateSummary = separateSummaryBar && visible.length > 0;

  // Keep the pinned summary footer aligned with the table viewport's horizontal scroll and vertical scrollbar gutter.
  useEffect(() => {
    if (!showSeparateSummary) return;
    const viewport = scroll.current;
    const summary = summaryScroll.current;
    if (!viewport || !summary) return;
    const sync = () => {
      const gutter = Math.max(0, viewport.offsetWidth - viewport.clientWidth);
      summary.style.setProperty("--summary-scrollbar-end", `${gutter}px`);
      if (summary.scrollLeft !== viewport.scrollLeft) {
        summary.scrollLeft = viewport.scrollLeft;
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [showSeparateSummary, tableWidth, rows.length]);

  return (
    <>
      {editing.active?.error && editorKind(editing.active) !== "fields" ? (
        <div className="feedback error" role="alert" id={errorId}>
          <span>
            {editing.active.column.name} · {editing.active.error}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={editing.cancel}>
            {t("cancel")}
          </Button>
        </div>
      ) : null}
      {mediaError ? (
        <div className="feedback error" role="alert">
          <span>{mediaError}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMediaError(undefined)}>
            {t("close")}
          </Button>
        </div>
      ) : null}
      {(!mobile || !writable) && selectedRows.length ? (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          {writable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setConfirmDelete(true)}
            >
              {t("deleteSelected", { count: selectedRows.length })}
            </Button>
          ) : (
            <span>{t("selectedRowsCount", { count: selectedRows.length })}</span>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={clearSelection}>
            {t("clear")}
          </Button>
        </div>
      ) : null}
      <SlimScroller
        ref={scroll}
        className="table-viewport"
        style={{ scrollPaddingInlineStart: leadingWidth + (freezeFirst ? firstWidth : 0) }}
        role="region"
        aria-labelledby={caption}
        tabIndex={0}
        onScroll={(event) => {
          const viewport = event.currentTarget;
          if (summaryScroll.current) {
            const gutter = Math.max(0, viewport.offsetWidth - viewport.clientWidth);
            summaryScroll.current.style.setProperty("--summary-scrollbar-end", `${gutter}px`);
            if (summaryScroll.current.scrollLeft !== viewport.scrollLeft) {
              summaryScroll.current.scrollLeft = viewport.scrollLeft;
            }
          }
          const index = Math.floor(viewport.scrollTop / activeRowHeight);
          const item = layout?.[index];
          if (!layout || item?.kind === "row")
            setVisiblePage(Math.floor((item?.kind === "row" ? item.index : index) / rowsPerPage));
        }}
      >
        {data.error ? <ReadError error={data.error} /> : null}
        <div
          className="table-content"
          data-freeze-first={freezeFirst || undefined}
          data-row-height={rowHeight}
          style={
            {
              inlineSize: tableWidth,
              "--base-leading-width": `${leadingWidth}px`,
              "--base-row-height": `${activeRowHeight}px`,
              "--base-chrome-row-height": `${compactRowHeight}px`,
              "--base-text-lines": String(textClampLines),
            } as CSSProperties
          }
        >
          <table className="data-table">
            <caption id={caption} className="sr-only">
              {table.name}
            </caption>
            {colgroup}
            <thead>
              <tr>
                {showSelectionColumn ? (
                  <th scope="col" data-pin="selection">
                    <span className="sr-only">{t("selectRows")}</span>
                  </th>
                ) : null}
                {visible.map((column) => {
                  const { id, name } = column;
                  const priority = sort.findIndex((item) => item.column === id);
                  const direction = sort[priority]?.dir;
                  const TypeIcon = columnIcon(column.type);
                  const SortIcon = direction === "asc" ? ArrowUp : ArrowDown;
                  return (
                    <th
                      key={id}
                      data-column-type={column.type}
                      data-pin={column === first ? "first" : undefined}
                      scope="col"
                      aria-sort={
                        priority === 0
                          ? direction === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="sort-column"
                            aria-disabled={savingView || undefined}
                            onPointerDown={(event) => {
                              if (!event.shiftKey) return;
                              // Shift-click keeps adding a secondary sort without opening the menu.
                              event.preventDefault();
                              changeSort(id, true);
                            }}
                          >
                            <TypeIcon size={13} aria-hidden className="column-type" />
                            <span>{name}</span>
                            {direction ? <SortIcon size={13} aria-hidden /> : null}
                            {sort.length > 1 && priority >= 0 ? (
                              <small>{priority + 1}</small>
                            ) : null}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-auto min-w-44">
                          <ColumnMenuItems column={column} actions={columnActions} />
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <ColumnResizeHandle
                        label={t("resizeColumn", { column: name })}
                        width={widthFor(column)}
                        saving={savingView}
                        preview={(width) =>
                          setPreview(width === null ? null : { column: id, width })
                        }
                        commit={(width) => props.changeWidth(id, width)}
                      />
                    </th>
                  );
                })}
                {writable ? (
                  <th scope="col" className="add-column">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("addColumn")}
                      onClick={columnActions.addColumn}
                    >
                      <Plus size={14} />
                    </Button>
                  </th>
                ) : null}
                {separateSummaryBar ? <th aria-hidden className="table-gutter" /> : null}
              </tr>
            </thead>
            <tbody>
              {items.map(({ index: positionInGrid, start }, position) => {
                const item = layout?.[positionInGrid];
                const height = start - (items[position - 1]?.end ?? 0);
                const gap =
                  height > 0 ? (
                    <tr aria-hidden className="table-gap">
                      <td colSpan={colspan} style={{ height }} />
                    </tr>
                  ) : null;
                if (groupField && item && item.kind !== "row") {
                  const { group } = item;
                  const label =
                    group.option?.label ??
                    (group.value === null
                      ? t("unassigned")
                      : baseCellText(groupField, group.value) ||
                        String(group.value) ||
                        t("statEmpty"));
                  return (
                    <Fragment key={item.id}>
                      {gap}
                      {item.kind === "group" ? (
                        <tr className="table-group">
                          <th scope="row" colSpan={colspan}>
                            <span className="group-heading">
                              <span>{label}</span>
                              <small>{t("rows", { count: group.count })}</small>
                            </span>
                          </th>
                        </tr>
                      ) : (
                        <GroupSubtotal
                          table={table}
                          view={view}
                          revision={data.revision}
                          columns={visible}
                          rowActions={writable}
                          showSelectionColumn={showSelectionColumn}
                          trailingGutter={separateSummaryBar}
                          mobile={mobile}
                          saving={savingView}
                          onChange={props.changeCalculation}
                          group={{
                            column: groupField.id,
                            storage: group.storage,
                            value: group.value,
                          }}
                          label={label}
                        />
                      )}
                    </Fragment>
                  );
                }
                const index = item?.kind === "row" ? item.index : positionInGrid;
                const row = rows[index]?.original;
                if (!row) return null;
                const canEdit = writable && row.key !== null;
                return (
                  <Fragment key={row.id}>
                    {gap}
                    <tr
                      data-row-id={row.id}
                      data-selected={Object.hasOwn(selected, row.id) ? "" : undefined}
                      className="data-row"
                    >
                      {showSelectionColumn ? (
                        <td data-pin="selection">
                          <label className="row-selection">
                            <input
                              type="checkbox"
                              aria-label={t("selectRow", { count: index + 1 })}
                              checked={Object.hasOwn(selected, row.id)}
                              disabled={writable ? !canEdit || !row.tableVersion : !row.baseRecord}
                              onChange={(event) => {
                                const checked = event.target.checked;
                                if (selection) {
                                  selection.toggle(row, checked);
                                  return;
                                }
                                setLocalSelected((previous) => {
                                  if (checked) return { ...previous, [row.id]: row };
                                  const next = { ...previous };
                                  delete next[row.id];
                                  return next;
                                });
                              }}
                            />
                          </label>
                        </td>
                      ) : null}
                      {visible.map((column) => {
                        const cell = { row, column, index };
                        const isEditingCell = sameCell(editing.active, cell);
                        const richAttachment = isRichAttachmentCell(row, column);
                        return (
                          <td
                            key={column.id}
                            data-column-id={column.id}
                            data-column-type={column.type}
                            data-pin={column === first ? "first" : undefined}
                            data-editing={isEditingCell ? "true" : undefined}
                          >
                            {canEdit && !column.generated && !richAttachment ? (
                              <TableCell
                                cell={cell}
                                editing={editing}
                                coarse={coarse}
                                rowHeight={rowHeight}
                                openSheet={() => edit(row, column)}
                                errorId={errorId}
                              />
                            ) : (
                              <TableCellDisplay
                                table={table}
                                row={row}
                                column={column}
                                rowHeight={rowHeight}
                                writable={canEdit && !column.generated}
                                mobile={mobile}
                                columnWidth={widthFor(column)}
                                onOpenLightbox={lightbox.open}
                                onRefresh={props.refresh}
                                onError={setMediaError}
                              />
                            )}
                          </td>
                        );
                      })}
                      {writable ? (
                        <td className="row-actions-cell">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label={t("rowActions")}
                                disabled={!canEdit}
                              >
                                <Ellipsis size={16} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => edit(row)}>
                                <Pencil size={14} />
                                {t("editRow")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => remove(row)}>
                                <Trash2 size={14} />
                                {t("deleteRow")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      ) : null}
                    </tr>
                  </Fragment>
                );
              })}
              {padEnd > 0 ? (
                <tr aria-hidden className="table-gap">
                  <td colSpan={colspan} style={{ height: padEnd }} />
                </tr>
              ) : null}
            </tbody>
          </table>
          {!data.busy && !data.error && !rows.length ? (
            <p className="empty">{t("noRows")}</p>
          ) : null}
          {data.more ? <MoreRows loading={data.busy} onMore={data.loadMore} /> : null}
          {!separateSummaryBar && visible.length > 0 && data.revision >= 0 ? (
            <TableSummary
              table={table}
              view={view}
              revision={data.revision}
              columns={visible}
              colgroup={colgroup}
              rowActions={writable}
              showSelectionColumn={showSelectionColumn}
              freezeFirst={freezeFirst}
              mobile={mobile}
              saving={savingView}
              onChange={props.changeCalculation}
            />
          ) : null}
        </div>
      </SlimScroller>
      {mobile && visible.length > 0 ? <div className="table-scroll-fade" aria-hidden /> : null}
      {/* On desktop, keep column totals flush with the bottom edge so horizontal scrollbars sit above the footer instead of leaving a gap below it. */}
      {showSeparateSummary ? (
        <div
          ref={summaryScroll}
          className="table-summary-bar"
          data-merged-footer=""
          onScroll={(event) => {
            if (scroll.current && scroll.current.scrollLeft !== event.currentTarget.scrollLeft) {
              scroll.current.scrollLeft = event.currentTarget.scrollLeft;
            }
          }}
        >
          <div
            className="table-summary-content"
            data-freeze-first={freezeFirst || undefined}
            style={
              {
                inlineSize: tableWidth,
                "--base-leading-width": `${leadingWidth}px`,
              } as CSSProperties
            }
          >
            {/* Read the first page before sending a full-table calculation to the same SQLite worker. */}
            {data.revision >= 0 ? (
              <>
                <TableSummary
                  table={table}
                  view={view}
                  revision={data.revision}
                  columns={visible}
                  colgroup={colgroup}
                  rowActions={writable}
                  freezeFirst={freezeFirst}
                  saving={savingView}
                  onChange={props.changeCalculation}
                  footerRowCount={props.footerRowCount}
                />
                {props.footerRowCount && !freezeFirst ? (
                  <span
                    className="row-count summary-row-count-pin"
                    data-row-count={props.footerRowCount.value}
                  >
                    {props.footerRowCount.label}
                  </span>
                ) : null}
              </>
            ) : props.footerRowCount ? (
              <div className="table-summary table-summary-placeholder" data-merged-footer="">
                <span className="row-count" data-row-count={props.footerRowCount.value}>
                  {props.footerRowCount.label}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {writable && confirmDelete ? (
        <FormDialog
          title={t("deleteSelected", { count: selectedRows.length })}
          description={t("deleteRowsDescription")}
          submitLabel={t("deleteAction")}
          onClose={() => setConfirmDelete(false)}
          onSave={async () => {
            await deleteRows(table, selectedRows);
            clearSelection();
            await props.refresh();
          }}
        >
          <></>
        </FormDialog>
      ) : null}
      <MediaLightboxOverlay {...lightbox.overlayProps} />
    </>
  );
}
