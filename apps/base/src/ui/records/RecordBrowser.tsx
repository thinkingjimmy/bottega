/**
 * [INPUT]: The current view, its live database revision, and record selection actions.
 * [OUTPUT]: A searchable, paginated source-record dialog for every Base view.
 * [POS]: Keeps query and page when a record is opened and the user returns to search.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useDeferredValue, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../../components/controls/button";
import { Input } from "../../components/controls/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/overlays/dialog";
import { baseCellText, type BaseRow } from "../../core/model/base-values";
import { columnDisplayName } from "../../core/model/column-labels";
import type { View } from "../../core/model/views";
import type { BaseTable } from "../../data/catalog";
import { useResource } from "../../data/live";
import { pageRows } from "../../data/queries";
import { useBaseText } from "../i18n/translate";
import { ReadError } from "../views/common";

const pageSize = 100;

export function RecordBrowser({
  table,
  view,
  revision,
  open,
  select,
  create,
  close,
}: {
  table: BaseTable;
  view: View;
  revision: number;
  open: boolean;
  select: (row: BaseRow) => void;
  create: (() => void) | undefined;
  close: () => void;
}) {
  const t = useBaseText();
  const [text, setText] = useState("");
  const [page, setPage] = useState(0);
  const search = useDeferredValue(text.trim());
  const options = {
    filter: view.config.filter,
    sort: "sort" in view.config ? view.config.sort : undefined,
    search,
  };
  const results = useResource(JSON.stringify([table.name, options, page]), revision, () =>
    pageRows(table, options, pageSize, page * pageSize),
  );
  const rows = results?.data?.rows;
  const pending = search !== text.trim() || !results;
  const title =
    table.columns.find((col) => !col.hidden && col.type === "text") ??
    table.columns.find((col) => !col.hidden);
  return (
    <Dialog
      open={open}
      onOpenChange={(shown) => {
        if (!shown) close();
      }}
    >
      <DialogContent
        sheetOnNarrow
        className="base-dialog record-browser"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{t("findRecords")}</DialogTitle>
        </DialogHeader>
        <Input
          type="search"
          size="lg"
          aria-label={t("searchRecords")}
          placeholder={t("searchRecords")}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setPage(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && rows?.[0] && !pending)
              select(rows[0]);
          }}
        />
        <div className="record-results" aria-busy={pending} key={page}>
          {results?.error ? (
            <ReadError error={results.error} />
          ) : pending ? (
            <p role="status">{t("loadingShort")}</p>
          ) : !rows?.length ? (
            <p role="status">{t("noMatchingRecords")}</p>
          ) : (
            rows.map((row, index) => {
              const key = row.key
                ?.map(({ column, value }) => `${columnDisplayName(table, column)}: ${value}`)
                .join(" · ");
              const label =
                (title && baseCellText(title, row.values[title.id])) ||
                key ||
                t("recordNumber", { number: page * pageSize + index + 1 });
              return (
                <button
                  type="button"
                  className="record-result"
                  key={row.id}
                  onClick={() => select(row)}
                >
                  <span>{label}</span>
                  {key && key !== label ? <small>{key}</small> : null}
                </button>
              );
            })
          )}
        </div>
        <div className="record-paging">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("previousRecords")}
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          <span>{t("recordPage", { number: page + 1 })}</span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("nextRecords")}
            disabled={pending || !results?.data?.more}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </Button>
          {create ? (
            <Button type="button" className="ms-auto" onClick={create}>
              {t("addRow")}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
