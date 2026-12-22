/**
 * [INPUT]: SQL lane counts and pages, measured card heights, visible fields, cover preview callback, and board actions.
 * [OUTPUT]: A drop target with a fixed header, an independent scroll area, and virtualized cards.
 * [POS]: Keeps long groups responsive and small empty groups available for drops and card creation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import type { Attachment, BaseColumn, BaseRow } from "../../../core/model/base-values";
import { SlimScroller } from "../../../components/layout/slim-scroller";
import { usePages } from "../../../data/live";
import { pageRows, type Lane } from "../../../data/queries";
import { useBaseText } from "../../i18n/translate";
import { MoreRows, ReadError } from "../common";
import { KanbanCard } from "./Card";
import { LaneHeader } from "./LaneHeader";
import {
  labelFor,
  laneKey,
  optionTone,
  type Board,
  type cardFields,
  type RequestMove,
} from "./board";

export function KanbanLane({
  board,
  group,
  lane,
  fields,
  requestMove,
  laneRef,
  onPreviewCover,
}: {
  board: Board;
  group: BaseColumn;
  lane: Lane;
  fields: ReturnType<typeof cardFields>;
  requestMove?: RequestMove | undefined;
  laneRef?: ((node: HTMLElement | null) => void) | undefined;
  onPreviewCover?:
    | ((row: BaseRow, column: BaseColumn, items: readonly Attachment[], index: number) => void)
    | undefined;
}) {
  const t = useBaseText();
  const { table, view, revision } = board;
  const key = laneKey(lane);
  const canSet =
    board.writable &&
    !group.generated &&
    !(lane.storage === "null" && (group.notNull || group.primaryKey));
  const add = canSet
    ? () => board.addCard({ column: group.id, storage: lane.storage, value: lane.value })
    : undefined;
  const option = group.type === "select" ? lane.option : undefined;
  const { setNodeRef, isOver } = useDroppable({
    id: key,
    data: { lane },
    disabled: !requestMove || !canSet,
  });
  const data = usePages(
    JSON.stringify([
      table.name,
      view.id,
      view.config.filter,
      view.config.sort,
      group.id,
      group.options,
      key,
      lane.count > 0,
    ]),
    revision,
    50,
    (offset) =>
      lane.count
        ? pageRows(table, view.config, 50, offset, { column: group.id, ...lane })
        : Promise.resolve({ rows: [], more: false }),
  );
  const rows = board.overlay(data.rows, data.revision);
  const scroll = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line react/incompatible-library -- The lane consumes all virtualizer measurements within this component.
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => (fields.cover ? 180 : 84),
    getItemKey: (index) => rows[index]?.id ?? index,
    overscan: 5,
    initialRect: { width: 288, height: 480 },
    useFlushSync: false,
  });
  const label = labelFor(lane, t("unassigned"));
  return (
    <section
      ref={(node) => {
        setNodeRef(node);
        laneRef?.(node);
      }}
      className="kanban-lane"
      data-over={isOver || undefined}
      aria-label={label}
    >
      <LaneHeader
        label={label}
        count={lane.count}
        add={add}
        tone={optionTone(group, option?.value)}
        color={option?.color}
        change={
          board.writable && !group.generated && option
            ? (patch) => board.updateOption(group.id, option.value, patch)
            : undefined
        }
      />
      <SlimScroller ref={scroll} className="board-lane-scroll">
        {data.error ? <ReadError error={data.error} /> : null}
        <ul className="board-cards" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index]!;
            return (
              <li
                ref={virtual.measureElement}
                key={item.key}
                data-index={item.index}
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <KanbanCard
                  row={row}
                  group={key}
                  fields={fields}
                  open={() => board.edit(row)}
                  requestMove={row.key ? requestMove : undefined}
                  onPreviewCover={
                    fields.cover && onPreviewCover
                      ? (items, index) => onPreviewCover(row, fields.cover!, items, index)
                      : undefined
                  }
                />
              </li>
            );
          })}
        </ul>
        {data.more ? (
          <MoreRows loading={data.busy} onMore={data.loadMore} automatic={false} />
        ) : null}
        {!lane.count && !data.error ? (
          add ? (
            <button type="button" className="board-empty" onClick={add}>
              <Plus size={14} />
              {t("addCard")}
            </button>
          ) : (
            <p className="board-empty">{t("noCards")}</p>
          )
        ) : null}
      </SlimScroller>
    </section>
  );
}
