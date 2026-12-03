/**
 * [INPUT]: A table, current filters, and the shared SQLite column calculations.
 * [OUTPUT]: A dialog showing a non-null count and numeric totals for the selected column.
 * [POS]: Uses the same filtered values and number format as the table footer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { Button } from "../../../components/controls/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/overlays/dialog";
import type { Filter } from "../../../core/model/views";
import type { BaseTable } from "../../../data/catalog";
import { columnAggregations } from "../../../data/columnAggregations";
import { useResource } from "../../../data/live";
import { useBaseText, useFormatSummary } from "../../i18n/translate";
import { ReadError } from "../../views/common";

export function ColumnStats({
  table,
  filter,
  revision,
  close,
}: {
  table: BaseTable;
  filter: Filter[] | undefined;
  revision: number;
  close: () => void;
}) {
  const t = useBaseText();
  const format = useFormatSummary();
  const [selected, setSelected] = useState(table.columns[0]?.id ?? "");
  const column = table.columns.find((item) => item.id === selected);
  const metrics =
    column?.type === "number" ? (["count", "sum", "avg"] as const) : (["count"] as const);
  const result = useResource(
    JSON.stringify([table.name, selected, filter, metrics]),
    revision,
    () =>
      columnAggregations(
        table,
        filter,
        column ? metrics.map((aggregate) => ({ column: column.id, aggregate })) : [],
      ),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="base-dialog" sheetOnNarrow aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("columnStats")}</DialogTitle>
        </DialogHeader>
        <label>
          {t("columnName")}
          <select value={selected} onChange={(event) => setSelected(event.target.value)}>
            {table.columns.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {result?.error ? (
          <ReadError error={result.error} />
        ) : result?.data ? (
          <dl>
            {metrics.map((key, index) => (
              <div key={key} className="flex justify-between gap-3">
                <dt>{t(key)}</dt>
                <dd>{format(result.data?.[index])}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p role="status">{t("loadingShort")}</p>
        )}
        <DialogFooter>
          <Button type="button" onClick={close}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
