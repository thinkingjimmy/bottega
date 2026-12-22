/**
 * [INPUT]: View definitions, project rows, write actions, and shared colored option pills.
 * [OUTPUT]: View props, grouped or flat record paging, localized errors, and record field presentation with colored pills.
 * [POS]: Shared by all views and their accessibility fallbacks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import { Button } from "../../components/controls/button";
import { baseCellText, type BaseColumn, type BaseRow } from "../../core/model/base-values";
import type { View } from "../../core/model/views";
import type { BaseTable } from "../../data/catalog";
import { usePages } from "../../data/live";
import { pageRows, type PageOptions } from "../../data/queries";
import { OptionPills } from "../editors/table/OptionPills";
import { ProjectFileChip } from "../fields/ProjectFileChip";
import { useBaseText, useWriteErrorText } from "../i18n/translate";

export type ViewProps<Kind extends View["kind"]> = {
  table: BaseTable;
  revision: number;
  view: Extract<View, { kind: Kind }>;
  writable: boolean;
  overlay: (rows: BaseRow[], revision: number) => BaseRow[];
  edit: (row: BaseRow, column?: BaseColumn) => void;
  remove: (row: BaseRow) => void;
  changeSort: (column: string, append?: boolean) => void;
  refresh?: (() => Promise<number>) | undefined;
};

export function useViewPages(
  input: Pick<ViewProps<View["kind"]>, "table" | "revision" | "overlay"> & {
    view: Extract<View, { kind: "table" | "list" | "gallery" }>;
  },
  limit: number,
  visiblePage?: number,
) {
  const { table, view, revision, overlay } = input;
  const { config } = view;
  const options: PageOptions = {
    filter: config.filter,
    groupBy: view.kind === "table" ? view.config.groupBy : undefined,
    sort: "sort" in config ? config.sort : undefined,
  };
  const pages = usePages(
    JSON.stringify([table.name, view.id, options]),
    revision,
    limit,
    (offset) => pageRows(table, options, limit, offset),
    visiblePage,
  );
  const rows = useMemo(
    () => overlay(pages.rows, pages.revision),
    [overlay, pages.rows, pages.revision],
  );
  return { ...pages, rows };
}

export function MoreRows({
  loading,
  onMore,
  automatic = true,
}: {
  loading: boolean;
  onMore: () => void;
  automatic?: boolean;
}) {
  const t = useBaseText();
  const ref = useRef<HTMLButtonElement>(null);
  const load = useEffectEvent(onMore);
  useEffect(() => {
    const anchor = ref.current;
    if (!anchor || loading || !automatic) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load();
      },
      { rootMargin: "80px" },
    );
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [automatic, loading]);
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      className="load-more"
      disabled={loading}
      onClick={onMore}
    >
      {t("loadMore")}
    </Button>
  );
}

export function ReadError({ error }: { error: unknown }) {
  const errorText = useWriteErrorText();
  return (
    <p role="alert" className="feedback error">
      {errorText(error)}
    </p>
  );
}

export function fieldText(table: BaseTable, row: BaseRow, id: string) {
  const field = table.columns.find((column) => column.id === id);
  return field ? baseCellText(field, row.values[id]) : "";
}

export function RecordFields({
  table,
  row,
  fields,
}: {
  table: BaseTable;
  row: BaseRow;
  fields: string[] | undefined;
}) {
  return fields?.length ? (
    <dl className="record-fields">
      {fields.flatMap((id) => {
        const field = table.columns.find((column) => column.id === id);
        if (!field) return [];
        const isChoice = field.type === "select" || field.type === "multiselect";
        return [
          <div key={id}>
            <dt>{field.name}</dt>
            <dd>
              {isChoice ? (
                <OptionPills column={field} value={row.values[id]} />
              ) : field.type === "file" ? (
                <ProjectFileChip value={row.values[id]} />
              ) : (
                baseCellText(field, row.values[id])
              )}
            </dd>
          </div>,
        ];
      })}
    </dl>
  ) : null;
}
