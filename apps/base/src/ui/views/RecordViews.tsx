/**
 * [INPUT]: Paged records, record actions, mobile layout flag, cover selection, renewable attachment thumbnails, and Lightbox.
 * [OUTPUT]: List rows and gallery cards with colored option pills, direct cover-click Lightbox preview across desktop/mobile/read-only states, and touch-friendly actions.
 * [POS]: Shared projection for Base's list and gallery views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Ellipsis, Pencil, Trash2 } from "lucide-react";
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
import { attachmentValue } from "../../core/model/base-values";
import { pickCoverAttachmentIndex } from "../media/coverAttachment";
import { MediaLightboxOverlay, useMediaLightbox } from "../media/Lightbox";
import {
  MoreRows,
  ReadError,
  RecordFields,
  fieldText,
  useViewPages,
  type ViewProps,
} from "./common";
import { useBaseText } from "../i18n/translate";

export function RecordViews(props: ViewProps<"list" | "gallery"> & { mobile?: boolean }) {
  const { view, table, writable, edit, remove, refresh, mobile = false } = props;
  const gallery = view.kind === "gallery";
  const t = useBaseText();
  const data = useViewPages(props, gallery ? 50 : 100);
  const lightbox = useMediaLightbox({ refresh, mobile, writable });
  const sort = view.kind === "list" ? view.config.sort?.[0] : undefined;
  const sortColumn = sort ? table.columns.find(({ id }) => id === sort.column) : undefined;
  const titleColumn = table.columns.find(({ id }) => id === view.config.title);
  const imageColumn =
    view.kind === "gallery" ? table.columns.find(({ id }) => id === view.config.image) : undefined;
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
        <ul className={gallery ? "record-gallery" : "record-list"}>
          {data.rows.map((row) => {
            const title = fieldText(table, row, view.config.title) || t("unnamed");
            const attachments =
              view.kind === "gallery" ? attachmentValue(row.values[view.config.image]) : [];
            const coverIndex = gallery ? pickCoverAttachmentIndex(attachments) : -1;
            const cover = coverIndex >= 0 ? attachments[coverIndex] : undefined;
            const canRemoveCover = Boolean(
              writable && row.key && imageColumn && !imageColumn.generated,
            );
            return (
              <li key={row.id} className="record-card">
                {gallery ? (
                  cover ? (
                    <button
                      type="button"
                      className="record-card-cover-trigger"
                      aria-label={t("previewAttachment", { name: cover.name })}
                      onClick={() =>
                        lightbox.open({
                          items: attachments,
                          index: coverIndex,
                          table,
                          row,
                          column: imageColumn,
                          canRemove: canRemoveCover,
                        })
                      }
                    >
                      <Thumbnail key={cover.id} image={cover} />
                    </button>
                  ) : (
                    <Thumbnail key="" image={undefined} />
                  )
                ) : null}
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
                  {writable ? (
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
                  ) : null}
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
