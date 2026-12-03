/**
 * [INPUT]: Paged records, record actions, and the shared renewable attachment thumbnail.
 * [OUTPUT]: List rows and gallery cards with field values and images.
 * [POS]: Shared projection for Base's list and gallery views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Pencil, Trash2 } from "lucide-react";
import { Button } from "../../components/controls/button";
import { Thumbnail } from "../../components/feedback/thumbnail";
import { Skeleton } from "../../components/feedback/skeleton";
import { SlimScroller } from "../../components/layout/slim-scroller";
import { attachmentValue } from "../../core/model/base-values";
import {
  MoreRows,
  ReadError,
  RecordFields,
  fieldText,
  useViewPages,
  type ViewProps,
} from "./common";
import { useBaseText } from "../i18n/translate";

export function RecordViews(props: ViewProps<"list" | "gallery">) {
  const { view, table, writable, edit, remove } = props;
  const gallery = view.kind === "gallery";
  const t = useBaseText();
  const data = useViewPages(props, gallery ? 50 : 100);
  return (
    <SlimScroller className="record-viewport" tabIndex={0} role="region" aria-label={view.name}>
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
          const image =
            view.kind === "gallery"
              ? attachmentValue(row.values[view.config.image]).find(({ type }) =>
                  type.startsWith("image/"),
                )
              : undefined;
          return (
            <li key={row.id} className="record-card">
              {gallery ? <Thumbnail key={image?.id ?? ""} image={image} /> : null}
              <div className="record-card-body">
                <h3>{title}</h3>
                <RecordFields table={table} row={row} fields={view.config.fields} />
                {writable ? (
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
  );
}
