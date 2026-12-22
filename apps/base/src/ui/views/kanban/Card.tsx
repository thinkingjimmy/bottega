/**
 * [INPUT]: Visible card fields, typed row values, cover selection, signed thumbnails, OptionPills, and board actions.
 * [OUTPUT]: A draggable record card and drag preview with an independent focusable cover preview button opening Lightbox, colored chips, and overflow.
 * [POS]: Presents the same card on desktop and touch while keeping cover preview and record actions keyboard-accessible.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useDraggable } from "@dnd-kit/core";
import { Calendar, Check, Image as ImageIcon, Link2, MapPin, MoveHorizontal } from "lucide-react";
import {
  attachmentValue,
  baseCellText,
  type Attachment,
  type BaseColumn,
  type BaseRow,
} from "../../../core/model/base-values";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/overlays/popover";
import { Thumbnail } from "../../../components/feedback/thumbnail";
import { OptionPills } from "../../editors/table/OptionPills";
import { ProjectFileChip } from "../../fields/ProjectFileChip";
import { useBaseText } from "../../i18n/translate";
import { pickCoverAttachmentIndex } from "../../media/coverAttachment";
import { optionTone, type cardFields, type RequestMove } from "./board";

type Fields = ReturnType<typeof cardFields>;
export const cardTitle = (row: BaseRow, fields: Fields) =>
  fields.title ? baseCellText(fields.title, row.values[fields.title.id]) : "";

const icons = {
  date: Calendar,
  checkbox: Check,
  url: Link2,
  location: MapPin,
  attachment: ImageIcon,
} as const;
function chipValue(col: BaseColumn, row: BaseRow) {
  const text = baseCellText(col, row.values[col.id]);
  if (!text) return;
  if (col.type === "url") {
    try {
      return new URL(text).host || text;
    } catch {
      return text;
    }
  }
  return col.type === "checkbox" ? col.name : text;
}

export function CardFace({
  row,
  fields,
  preview = false,
  onPreviewCover,
}: {
  row: BaseRow;
  fields: Fields;
  preview?: boolean;
  onPreviewCover?: ((items: readonly Attachment[], index: number) => void) | undefined;
}) {
  const t = useBaseText();
  const attachments = fields.cover ? attachmentValue(row.values[fields.cover.id]) : [];
  const coverIndex = fields.cover ? pickCoverAttachmentIndex(attachments) : -1;
  const cover = coverIndex >= 0 ? attachments[coverIndex] : undefined;
  const chips = fields.extra.flatMap((col) => {
    if (cover && col === fields.cover) return [];
    const text = chipValue(col, row);
    return text ? [{ col, text }] : [];
  });
  const overflow = chips.slice(fields.limit);
  return (
    <>
      {cover ? (
        !preview && onPreviewCover ? (
          <button
            type="button"
            className="board-card-cover-preview"
            aria-label={t("previewAttachment", { name: cover.name })}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onPreviewCover(attachments, coverIndex);
            }}
          >
            <Thumbnail key={cover.id} image={cover} />
          </button>
        ) : (
          <Thumbnail key={cover.id} image={cover} />
        )
      ) : null}
      <p className="board-card-title">{cardTitle(row, fields) || t("unnamed")}</p>
      {chips.length ? (
        <div className="board-chips">
          {chips.slice(0, fields.limit).map(({ col, text }) => {
            if (col.type === "multiselect") {
              return <OptionPills key={col.id} column={col} value={row.values[col.id]} />;
            }
            if (col.type === "file") {
              return (
                <ProjectFileChip
                  key={col.id}
                  value={row.values[col.id]}
                  compact
                  interactive={!preview}
                />
              );
            }
            const Icon = Object.hasOwn(icons, col.type)
              ? icons[col.type as keyof typeof icons]
              : undefined;
            return (
              <span
                key={col.id}
                className="board-chip"
                data-tone={
                  col.type === "select" ? optionTone(col, String(row.values[col.id])) : "gray"
                }
              >
                {Icon ? <Icon size={12} aria-hidden /> : null}
                {col.type === "number" || col.generated ? (
                  <span className="board-chip-label">{col.name}</span>
                ) : null}
                <span>{text}</span>
              </span>
            );
          })}
          {overflow.length ? (
            preview ? (
              <span className="board-chip">+{overflow.length}</span>
            ) : (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="board-more"
                    aria-label={t("moreCardFields", { count: overflow.length })}
                  >
                    +{overflow.length}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-56" aria-label={t("fields")}>
                  <dl className="record-fields">
                    {overflow.map(({ col }) => (
                      <div key={col.id}>
                        <dt>{col.name}</dt>
                        <dd>
                          {col.type === "select" || col.type === "multiselect" ? (
                            <OptionPills column={col} value={row.values[col.id]} />
                          ) : col.type === "file" ? (
                            <ProjectFileChip value={row.values[col.id]} compact />
                          ) : (
                            baseCellText(col, row.values[col.id])
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </PopoverContent>
              </Popover>
            )
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function KanbanCard({
  row,
  group,
  fields,
  open,
  requestMove,
  onPreviewCover,
}: {
  row: BaseRow;
  group: string;
  fields: Fields;
  open: () => void;
  requestMove?: RequestMove | undefined;
  onPreviewCover?: ((items: readonly Attachment[], index: number) => void) | undefined;
}) {
  const t = useBaseText();
  const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    id: row.id,
    disabled: !requestMove,
    data: { row, group },
  });
  return (
    <article ref={setNodeRef} className="kanban-card" data-dragging={isDragging || undefined}>
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="board-card-open"
        aria-haspopup="dialog"
        data-movable={Boolean(requestMove) || undefined}
        aria-label={cardTitle(row, fields) || t("unnamed")}
        {...listeners}
        onClick={open}
      />
      <CardFace row={row} fields={fields} onPreviewCover={onPreviewCover} />
      {requestMove ? (
        <button
          type="button"
          className="board-card-move"
          aria-label={t("moveTo")}
          aria-haspopup="dialog"
          onClick={(event) => requestMove({ row, group }, event.currentTarget)}
        >
          <MoveHorizontal size={14} />
        </button>
      ) : null}
    </article>
  );
}
