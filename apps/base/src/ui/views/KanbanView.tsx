/**
 * [INPUT]: Filtered SQLite groups, card presentation, typed writes, Lightbox overlay, and view configuration.
 * [OUTPUT]: A responsive board with whole-card dragging, independent cover Lightbox preview, a cross-page move picker, and grouping setup.
 * [POS]: Retains the old Base mouse-distance and touch-hold drag behavior.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId, useMemo, useRef, useState, type UIEvent } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Columns3, Plus } from "lucide-react";
import { createPortal } from "react-dom";
import type { BaseRow } from "../../core/model/base-values";
import { Button } from "../../components/controls/button";
import { SlimScroller } from "../../components/layout/slim-scroller";
import { useResource } from "../../data/live";
import { laneGroups, type Lane } from "../../data/queries";
import { ReadError } from "./common";
import { FormDialog } from "../editors/FormDialog";
import { useBaseText, useWriteErrorText } from "../i18n/translate";
import { MediaLightboxOverlay, useMediaLightbox } from "../media/Lightbox";
import { KanbanLane } from "./kanban/Lane";
import { CardFace } from "./kanban/Card";
import { cardFields, laneKey, labelFor, optionTone, type Board, type Item } from "./kanban/board";
import "./kanban/board.css";

type MoveRequest = Item & { trigger: HTMLButtonElement; query: string };

function useGroupPage({ table, view, revision }: Board, initialPage = 1) {
  const query = JSON.stringify([table.name, view.id, view.config.groupBy, view.config.filter]);
  const [selection, setSelection] = useState({ query, page: initialPage });
  const requestedPage = selection.query === query ? selection.page : 1;
  const result = useResource(
    query,
    revision,
    (page) => laneGroups(table, view.config, Number(page)),
    String(requestedPage),
  );
  return {
    query,
    result,
    requestedPage,
    selectPage: (page: number) => setSelection({ query, page }),
  };
}

function GroupPageSelect({
  page,
  pages,
  selectPage,
  id,
}: {
  page: number;
  pages: number;
  selectPage: (page: number) => void;
  id: string;
}) {
  return (
    <select id={id} value={page} onChange={(event) => selectPage(Number(event.target.value))}>
      {Array.from({ length: pages }, (_, index) => index + 1).map((number) => (
        <option key={number} value={number}>
          {number}
        </option>
      ))}
    </select>
  );
}

function MoveDialog({
  board,
  item,
  initial,
  onClose,
  restoreFocus,
}: {
  board: Board;
  item: Item;
  initial: Awaited<ReturnType<typeof laneGroups>>;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const t = useBaseText();
  const pageId = useId();
  const groupId = useId();
  const [target, selectTarget] = useState("");
  const { result, requestedPage, selectPage } = useGroupPage(board, initial.page);
  const groups = result?.data ?? initial;
  const page = Math.min(requestedPage, groups.pages);
  const field = board.table.columns.find((column) => column.id === board.view.config.groupBy);
  const options =
    groups.page === page
      ? groups.lanes.filter(
          (lane) =>
            laneKey(lane) !== item.group &&
            !(lane.storage === "null" && (field?.notNull || field?.primaryKey)),
        )
      : [];
  const destination = options.find((lane) => laneKey(lane) === target);
  return (
    <FormDialog
      title={t("moveTo")}
      canSave={Boolean(destination) && board.writable && !result?.error}
      onClose={onClose}
      restoreFocus={restoreFocus}
      onSave={async () => {
        if (destination) await board.move(item.row, board.view.config.groupBy, destination);
      }}
    >
      {groups.pages > 1 ? (
        <div className="form-field">
          <label htmlFor={pageId}>{t("groupPage")}</label>
          <GroupPageSelect
            id={pageId}
            page={page}
            pages={groups.pages}
            selectPage={(next) => {
              selectTarget("");
              selectPage(next);
            }}
          />
        </div>
      ) : null}
      <div className="form-field">
        <label htmlFor={groupId}>{t("moveTo")}</label>
        <select
          id={groupId}
          value={destination ? target : ""}
          onChange={(event) => selectTarget(event.target.value)}
          disabled={groups.page !== page}
          required
        >
          <option value="">{t("chooseGroup")}</option>
          {options.map((lane) => (
            <option key={laneKey(lane)} value={laneKey(lane)}>
              {labelFor(lane, t("unassigned"))}
            </option>
          ))}
        </select>
      </div>
      {result?.error ? <ReadError error={result.error} /> : null}
    </FormDialog>
  );
}

export function KanbanView(props: Board & { mobile?: boolean }) {
  const { table, view, move, refresh, writable, mobile = false } = props;
  const t = useBaseText();
  const writeErrorText = useWriteErrorText();
  const lightbox = useMediaLightbox({ refresh, mobile, writable });
  const { query, result, requestedPage, selectPage } = useGroupPage(props);
  const groups = result?.data;
  const lanes = groups?.lanes;
  const pages = groups?.pages ?? 1;
  const page = Math.min(requestedPage, pages);
  const pageId = useId();
  const mouse = useSensor(MouseSensor, { activationConstraint: { distance: 5 } });
  const touch = useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } });
  const sensors = useSensors(mouse, touch);
  const scroller = useRef<HTMLDivElement>(null);
  const laneNodes = useRef(new Map<string, HTMLElement>());
  const [active, setActive] = useState<BaseRow>();
  const currentPage = groups?.page ?? 1;
  const [selectedLane, setSelectedLane] = useState<{ page: number; key: string }>();
  if (selectedLane && selectedLane.page !== currentPage) {
    setSelectedLane(undefined);
  }
  const [error, setError] = useState<string>();
  const [moving, setMoving] = useState<MoveRequest>();
  const group = table.columns.find(({ id }) => id === view.config.groupBy);
  const fields = useMemo(
    () =>
      cardFields(table.columns, view.config.cardTitle, view.config.groupBy, view.config.cardFields),
    [table.columns, view.config.cardTitle, view.config.groupBy, view.config.cardFields],
  );
  if (!group)
    return (
      <div className="board-setup">
        <Columns3 size={30} aria-hidden />
        <p>{t(props.writable || props.configure ? "boardGroupHint" : "noBoardGroup")}</p>
        <div>
          {props.writable ? (
            <Button variant="outline" size="sm" onClick={props.addGroupColumn}>
              <Plus size={14} />
              {t("addSelectColumn")}
            </Button>
          ) : null}
          {props.configure ? (
            <Button variant="ghost" size="sm" onClick={props.configure}>
              {t("chooseGroup")}
            </Button>
          ) : null}
        </div>
      </div>
    );
  const canMove = props.writable && !group.generated && (pages > 1 || (lanes?.length ?? 0) > 1);
  const visibleLaneKey =
    lanes &&
    selectedLane?.page === currentPage &&
    lanes.some((lane) => laneKey(lane) === selectedLane.key)
      ? selectedLane.key
      : lanes?.[0]
        ? laneKey(lanes[0])
        : undefined;
  function syncActiveLane(event: UIEvent<HTMLDivElement>) {
    if (!lanes?.length) return;
    const boardLeft = event.currentTarget.getBoundingClientRect().left;
    let closestKey = laneKey(lanes[0]!);
    let closestDistance = Number.POSITIVE_INFINITY;
    for (const lane of lanes) {
      const key = laneKey(lane);
      const node = laneNodes.current.get(key);
      if (!node) continue;
      const distance = Math.abs(node.getBoundingClientRect().left - boardLeft);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestKey = key;
      }
    }
    setSelectedLane((current) =>
      current?.page === currentPage && current.key === closestKey
        ? current
        : { page: currentPage, key: closestKey },
    );
  }
  return (
    <DndContext
      sensors={sensors}
      onDragStart={({ active }) => setActive((active.data.current as Item | undefined)?.row)}
      onDragCancel={() => setActive(undefined)}
      onDragEnd={({ active, over }) => {
        setActive(undefined);
        const item = active.data.current as Item | undefined;
        const lane = over?.data.current?.lane as Lane | undefined;
        if (item && lane && item.group !== laneKey(lane)) {
          setError(undefined);
          void move(item.row, view.config.groupBy, lane).catch((cause: unknown) =>
            setError(writeErrorText(cause)),
          );
        }
      }}
    >
      {result?.error ? <ReadError error={result.error} /> : null}
      {error ? (
        <p role="alert" className="feedback error">
          {error}
        </p>
      ) : null}
      {lanes?.length === 0 ? <p className="empty">{t("noRows")}</p> : null}
      {pages > 1 ? (
        <div className="kanban-pager">
          <label htmlFor={pageId}>{t("groupPage")}</label>
          <GroupPageSelect id={pageId} page={page} pages={pages} selectPage={selectPage} />
        </div>
      ) : null}
      {mobile && lanes && lanes.length > 1 ? (
        <div className="kanban-lane-pills" role="navigation" aria-label={group.name}>
          {lanes.map((lane) => {
            const key = laneKey(lane);
            const isCurrent = visibleLaneKey === key;
            const tone = optionTone(
              group,
              group.type === "select" ? lane.option?.value : undefined,
            );
            return (
              <button
                key={key}
                type="button"
                className="kanban-lane-pill"
                data-active={isCurrent || undefined}
                onClick={() => {
                  setSelectedLane({ page: currentPage, key });
                  laneNodes.current
                    .get(key)
                    ?.scrollIntoView({ inline: "start", block: "nearest", behavior: "smooth" });
                }}
              >
                <span className="board-dot" data-tone={tone} aria-hidden />
                <span>{labelFor(lane, t("unassigned"))}</span>
                <span className="kanban-lane-pill-count">{lane.count}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <SlimScroller
        key={groups?.page ?? 1}
        ref={scroller}
        className="kanban-board"
        data-mobile={mobile ? "" : undefined}
        data-dragging={active ? true : undefined}
        tabIndex={0}
        role="region"
        aria-label={view.name}
        onScroll={mobile ? syncActiveLane : undefined}
      >
        {lanes?.map((lane) => {
          const key = laneKey(lane);
          return (
            <KanbanLane
              key={key}
              board={props}
              lane={lane}
              group={group}
              fields={fields}
              onPreviewCover={(row, column, items, index) =>
                lightbox.open({
                  items,
                  index,
                  table,
                  row,
                  column,
                  canRemove: Boolean(props.writable && row.key && !column.generated),
                })
              }
              laneRef={(node) => {
                if (node) laneNodes.current.set(key, node);
                else laneNodes.current.delete(key);
              }}
              requestMove={
                canMove
                  ? (item, trigger) => {
                      setError(undefined);
                      setMoving({ ...item, trigger, query });
                    }
                  : undefined
              }
            />
          );
        })}
      </SlimScroller>
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {active ? (
            <article className="kanban-card board-drag-preview">
              <CardFace row={active} fields={fields} preview />
            </article>
          ) : null}
        </DragOverlay>,
        document.body,
      )}
      {moving?.query === query && groups ? (
        <MoveDialog
          board={props}
          item={moving}
          initial={groups}
          onClose={() => setMoving(undefined)}
          restoreFocus={() => {
            (moving.trigger.isConnected ? moving.trigger : scroller.current)?.focus();
          }}
        />
      ) : null}
      <MediaLightboxOverlay {...lightbox.overlayProps} />
    </DndContext>
  );
}
