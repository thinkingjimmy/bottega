/**
 * [INPUT]: Paged records, record actions, mobile layout flag, gallery cover resolution, renewable attachment thumbnails, colored pills, and Lightbox.
 * [OUTPUT]: List rows and gallery cards supporting optional covers (attachment media, clamped text preview, or none) with empty-cover collapse, card-click record opening, Lightbox preview, and compact metadata.
 * [POS]: Shared projection for Base's list and gallery views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Calendar, Check, Ellipsis, Link2, MapPin, Paperclip, Pencil, Trash2 } from "lucide-react";
import { Button } from "../../components/controls/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/overlays/dropdown-menu";
import { Thumbnail } from "../../components/feedback/thumbnail";
import { Skeleton } from "../../components/feedback/skeleton";
import { SlimScroller } from "../../components/layout/slim-scroller";
import { attachmentValue, baseCellText, type BaseRow } from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { OptionPills } from "../editors/table/OptionPills";
import { ProjectFileChip } from "../fields/ProjectFileChip";
import { pickCoverAttachmentIndex } from "../media/coverAttachment";
import { MediaLightboxOverlay, useMediaLightbox } from "../media/Lightbox";
import {
  attachmentMetaSummary,
  compactUrlLabel,
  hasGalleryFieldValue,
  normalizeGalleryExcerpt,
  resolveGalleryCover,
} from "./galleryCover.logic";
import {
  MoreRows,
  ReadError,
  RecordFields,
  fieldText,
  useViewPages,
  type ViewProps,
} from "./common";
import { useBaseText } from "../i18n/translate";

function GalleryCardMeta({
  table,
  row,
  fields,
  excludeColumn,
}: {
  table: BaseTable;
  row: BaseRow;
  fields: string[] | undefined;
  excludeColumn?: string | undefined;
}) {
  if (!fields?.length) return null;
  const items = fields.flatMap((id) => {
    if (id === excludeColumn) return [];
    const field = table.columns.find((column) => column.id === id);
    if (!field || !hasGalleryFieldValue(field, row.values[id])) return [];
    return [field];
  });
  if (!items.length) return null;
  return (
    <div className="gallery-card-meta">
      {items.map((field) => {
        const raw = row.values[field.id];
        if (field.type === "select" || field.type === "multiselect") {
          return (
            <span key={field.id} className="gallery-meta-pills">
              <OptionPills column={field} value={raw} />
            </span>
          );
        }
        if (field.type === "file") {
          return (
            <span key={field.id} className="gallery-meta-file">
              <ProjectFileChip value={raw} compact />
            </span>
          );
        }
        const text = baseCellText(field, raw).trim();
        if (!text) return null;
        if (field.type === "text") {
          return (
            <p key={field.id} className="gallery-meta-text">
              <span className="gallery-meta-label">{field.name}</span>
              <span className="gallery-meta-text-value">{text}</span>
            </p>
          );
        }
        if (field.type === "checkbox") {
          return (
            <span key={field.id} className="gallery-meta-item" data-meta-kind="checkbox">
              <Check size={11} aria-hidden />
              <span>{field.name}</span>
            </span>
          );
        }
        if (field.type === "date") {
          return (
            <span key={field.id} className="gallery-meta-item" data-meta-kind="date">
              <Calendar size={11} aria-hidden />
              <span>{text}</span>
            </span>
          );
        }
        if (field.type === "url") {
          return (
            <span key={field.id} className="gallery-meta-item" data-meta-kind="url">
              <Link2 size={11} aria-hidden />
              <span>{compactUrlLabel(text)}</span>
            </span>
          );
        }
        if (field.type === "location") {
          return (
            <span key={field.id} className="gallery-meta-item" data-meta-kind="location">
              <MapPin size={11} aria-hidden />
              <span>{text}</span>
            </span>
          );
        }
        if (field.type === "attachment") {
          return (
            <span key={field.id} className="gallery-meta-item" data-meta-kind="attachment">
              <Paperclip size={11} aria-hidden />
              <span>{attachmentMetaSummary(raw, text)}</span>
            </span>
          );
        }
        return (
          <span key={field.id} className="gallery-meta-item" data-meta-kind="number">
            <span className="gallery-meta-label">{field.name}</span>
            <span className="gallery-meta-number">{text}</span>
          </span>
        );
      })}
    </div>
  );
}

export function RecordViews(props: ViewProps<"list" | "gallery"> & { mobile?: boolean }) {
  const { view, table, writable, edit, remove, refresh, mobile = false } = props;
  const gallery = view.kind === "gallery";
  const t = useBaseText();
  const data = useViewPages(props, gallery ? 50 : 100);
  const lightbox = useMediaLightbox({ refresh, mobile, writable });
  const sort = view.kind === "list" ? view.config.sort?.[0] : undefined;
  const sortColumn = sort ? table.columns.find(({ id }) => id === sort.column) : undefined;
  const titleColumn = table.columns.find(({ id }) => id === view.config.title);
  const galleryCover = view.kind === "gallery" ? resolveGalleryCover(view.config) : undefined;
  const coverColumn =
    galleryCover && galleryCover.mode !== "none"
      ? table.columns.find(({ id }) => id === galleryCover.column)
      : undefined;

  return (
    <>
      <SlimScroller
        className="record-viewport"
        data-mobile={mobile ? "" : undefined}
        tabIndex={0}
        role="region"
        aria-label={view.name}
      >
        {mobile && !gallery && (sortColumn || titleColumn) ? (
          <div className="mobile-list-meta">
            <span>
              {sortColumn
                ? `${t("sort")}: ${sortColumn.name} ${sort?.dir === "asc" ? "↑" : "↓"}`
                : t("noSort")}
            </span>
            {titleColumn ? <span>{`${t("titleColumn")}: ${titleColumn.name}`}</span> : null}
          </div>
        ) : null}
        {data.error ? <ReadError error={data.error} /> : null}
        {data.busy && data.rows.length === 0 ? (
          <div className="record-placeholder" aria-hidden>
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : null}
        <ul
          className={gallery ? "record-gallery" : "record-list"}
          data-cover-mode={galleryCover?.mode}
        >
          {data.rows.map((row) => {
            const title = fieldText(table, row, view.config.title) || t("unnamed");
            const actions = writable ? (
              mobile ? (
                <div className="record-actions">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("rowActions")}
                      >
                        <Ellipsis size={15} />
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
                </div>
              ) : (
                <div className="record-actions">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("editRow")}
                    onClick={() => edit(row)}
                  >
                    <Pencil size={14} />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("deleteRow")}
                    onClick={() => remove(row)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              )
            ) : null;

            if (!gallery) {
              return (
                <li key={row.id} className="record-card">
                  <div className="record-card-body">
                    {mobile && writable ? (
                      <button
                        type="button"
                        className="record-card-title-trigger"
                        onClick={() => edit(row)}
                      >
                        <h3>{title}</h3>
                      </button>
                    ) : (
                      <h3>{title}</h3>
                    )}
                    <RecordFields table={table} row={row} fields={view.config.fields} />
                    {actions}
                  </div>
                </li>
              );
            }

            const attachments =
              galleryCover?.mode === "attachment"
                ? attachmentValue(row.values[galleryCover.column])
                : [];
            const coverIndex =
              galleryCover?.mode === "attachment" ? pickCoverAttachmentIndex(attachments) : -1;
            const coverAttachment = coverIndex >= 0 ? attachments[coverIndex] : undefined;
            const canRemoveCover = Boolean(
              writable &&
              row.key &&
              coverColumn &&
              coverColumn.type === "attachment" &&
              !coverColumn.generated,
            );
            const coverText =
              galleryCover?.mode === "text"
                ? normalizeGalleryExcerpt(fieldText(table, row, galleryCover.column))
                : "";
            const hasAttachmentCover = Boolean(coverAttachment);
            const hasTextCover = Boolean(!hasAttachmentCover && coverText);
            const renderedCoverKind = hasAttachmentCover
              ? "attachment"
              : hasTextCover
                ? "text"
                : "none";
            const renderedCoverColumn =
              (hasAttachmentCover || hasTextCover) && galleryCover && galleryCover.mode !== "none"
                ? galleryCover.column
                : undefined;

            return (
              <li key={row.id} className="record-card" data-cover={renderedCoverKind}>
                {!hasAttachmentCover ? (
                  <button
                    type="button"
                    className="record-card-open"
                    aria-haspopup="dialog"
                    aria-label={title}
                    onClick={() => edit(row)}
                  />
                ) : null}
                {coverAttachment ? (
                  <button
                    type="button"
                    className="record-card-cover-trigger"
                    aria-label={t("previewAttachment", { name: coverAttachment.name })}
                    onClick={() =>
                      lightbox.open({
                        items: attachments,
                        index: coverIndex,
                        table,
                        row,
                        column: coverColumn,
                        canRemove: canRemoveCover,
                      })
                    }
                  >
                    <Thumbnail key={coverAttachment.id} image={coverAttachment} />
                  </button>
                ) : hasTextCover ? (
                  <div className="record-card-text-cover">
                    <p className="record-card-text-cover-body">{coverText}</p>
                  </div>
                ) : null}
                <div className="record-card-body">
                  {hasAttachmentCover ? (
                    <button
                      type="button"
                      className="record-card-open"
                      aria-haspopup="dialog"
                      aria-label={title}
                      onClick={() => edit(row)}
                    />
                  ) : null}
                  <div className="record-card-head">
                    <h3 className="record-card-title">{title}</h3>
                    {actions}
                  </div>
                  <GalleryCardMeta
                    table={table}
                    row={row}
                    fields={view.config.fields}
                    excludeColumn={renderedCoverColumn}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        {!data.busy && !data.error && !data.rows.length ? (
          <p className="empty">{t("noRows")}</p>
        ) : null}
        {data.more ? <MoreRows loading={data.busy} onMore={data.loadMore} /> : null}
      </SlimScroller>
      <MediaLightboxOverlay {...lightbox.overlayProps} />
    </>
  );
}
