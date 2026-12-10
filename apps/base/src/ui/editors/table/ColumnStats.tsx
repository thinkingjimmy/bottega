/**
 * [INPUT]: A table, current filters, and the shared SQLite column calculations.
 * [OUTPUT]: A dialog showing the full type-aware calculation set for the selected column.
 * [POS]: Uses the same filtered values, labels, and summary formatter as the table footer.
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
import { columnCalculations, type Filter } from "../../../core/model/views";
import type { BaseTable } from "../../../data/catalog";
import { columnAggregations } from "../../../data/columnAggregations";
import { useResource } from "../../../data/live";
import { calculationLabels, useBaseText, useFormatSummary } from "../../i18n/translate";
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
  const column = table.columns.find((item) => item.id === selected) ?? table.columns[0];
  const metrics = column ? columnCalculations(column.type) : [];
  const result = useResource(
    JSON.stringify([table.name, column?.id ?? "", filter, metrics]),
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
          <select value={column?.id ?? ""} onChange={(event) => setSelected(event.target.value)}>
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
          <dl className="column-stats-list">
            {metrics.map((aggregate, index) => {
              const formatted = format(result.data?.[index], aggregate, column);
              return (
                <div key={aggregate} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">{t(calculationLabels[aggregate])}</dt>
                  <dd className="min-w-0 truncate text-end font-medium tabular-nums">
                    {formatted}
                  </dd>
                </div>
              );
            })}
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
