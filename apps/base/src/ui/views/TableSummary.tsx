/**
 * [INPUT]: Visible table columns, their shared widths, view filters, and the live database revision.
 * [OUTPUT]: Filtered group subtotals, a sticky totals row, and a picker with live calculation previews.
 * [POS]: Shares column order, widths, and frozen cells with the table header and records.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useMemo, useState, type ReactNode } from "react";
import type { BaseColumn, SqlCell } from "../../core/model/base-values";
import { columnCalculations, type TableCalculation, type View } from "../../core/model/views";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../../components/controls/command";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/overlays/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/overlays/popover";
import type { BaseTable } from "../../data/catalog";
import { columnAggregations, type ColumnAggregation } from "../../data/columnAggregations";
import { useResource } from "../../data/live";
import { useBaseText, useFormatSummary } from "../i18n/translate";
import { ReadError } from "./common";

type ViewData = { table: BaseTable; view: Extract<View, { kind: "table" }>; revision: number };
const labels = {
  sum: "sum",
  avg: "avg",
  median: "statMedian",
  min: "statMin",
  max: "statMax",
  range: "statRange",
  stddev: "statStddev",
  filled: "statFilled",
  empty: "statEmpty",
  unique: "statUnique",
} as const satisfies Record<TableCalculation, string>;

function useCalculations({ table, view, revision }: ViewData, requests: ColumnAggregation[]) {
  const filter = view.config.filter;
  return useResource(JSON.stringify([table.name, filter, requests]), revision, () =>
    columnAggregations(table, filter, requests),
  );
}

function CalculationPicker({
  column,
  selected,
  choose,
  ...data
}: ViewData & {
  column: BaseColumn;
  selected: TableCalculation | null;
  choose: (value: TableCalculation | null) => void;
}) {
  const t = useBaseText();
  const format = useFormatSummary();
  const options = columnCalculations(column.type);
  const previews = useCalculations(
    data,
    options.map((aggregate) => ({ column: column.id, aggregate })),
  );
  return (
    <Command>
      <CommandInput aria-label={t("findCalculation")} placeholder={t("findCalculation")} />
      {previews?.error ? <ReadError error={previews.error} /> : null}
      <CommandList className="max-h-[min(28rem,calc(var(--radix-popover-content-available-height)-3rem))]">
        <CommandEmpty>{t("noCalculations")}</CommandEmpty>
        <CommandGroup>
          {options.map((aggregate, index) => (
            <CommandItem
              key={aggregate}
              className="[&>svg:last-child]:ml-0"
              value={t(labels[aggregate])}
              data-calculation={aggregate}
              data-checked={aggregate === selected}
              onSelect={() => choose(aggregate)}
            >
              <span>{t(labels[aggregate])}</span>
              <span className="ms-auto max-w-3/5 text-end text-muted-foreground tabular-nums wrap-anywhere">
                {format(previews?.data?.[index])}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        {selected ? (
          <>
            <CommandSeparator />
            <CommandGroup>
              <CommandItem value={t("clearCalculation")} onSelect={() => choose(null)}>
                {t("clearCalculation")}
              </CommandItem>
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </Command>
  );
}

function useSummary(data: ViewData, columns: BaseColumn[], group?: SqlCell & { column: string }) {
  const choices = data.view.config.columnAggregations;
  const filter = data.view.config.filter;
  const requests = useMemo(() => {
    const saved = new Map(choices?.map(({ column, aggregate }) => [column, aggregate]));
    return columns.flatMap(({ id, type }) => {
      const stored = saved.get(id);
      const aggregate =
        stored === null || (stored && columnCalculations(type).includes(stored))
          ? stored
          : type === "number"
            ? "sum"
            : null;
      return aggregate ? [{ column: id, aggregate }] : [];
    });
  }, [columns, choices]);
  const totals = useResource(
    JSON.stringify([data.table.name, filter, requests, group]),
    data.revision,
    () => columnAggregations(data.table, filter, requests, group),
  );
  const results = new Map(
    requests.map(({ column, aggregate }, index) => [
      column,
      { aggregate, value: totals?.data?.[index] },
    ]),
  );
  return { results, error: totals?.error };
}

export function GroupSubtotal({
  columns,
  rowActions,
  showSelectionColumn = rowActions,
  group,
  label,
  ...data
}: ViewData & {
  columns: BaseColumn[];
  rowActions: boolean;
  showSelectionColumn?: boolean;
  group: SqlCell & { column: string };
  label: string;
}) {
  const t = useBaseText();
  const format = useFormatSummary();
  const { results, error } = useSummary(data, columns, group);
  return (
    <tr className="group-subtotal" aria-label={t("subtotalFor", { group: label })}>
      {error ? (
        <td
          colSpan={Math.max(
            1,
            columns.length + (showSelectionColumn ? 1 : 0) + (rowActions ? 1 : 0),
          )}
        >
          <ReadError error={error} />
        </td>
      ) : (
        <>
          {showSelectionColumn ? <td data-pin="selection" /> : null}
          {columns.map((column, index) => {
            const result = results.get(column.id);
            return (
              <td
                key={column.id}
                data-subtotal-column={column.id}
                data-pin={index === 0 ? "first" : undefined}
              >
                {index === 0 ? <span className="subtotal-label">{t("subtotal")}</span> : null}
                {result ? (
                  <>
                    <span className="sr-only">{t(labels[result.aggregate])} </span>
                    <span className="summary-value">{format(result.value)}</span>
                  </>
                ) : null}
              </td>
            );
          })}
          {rowActions ? <td /> : null}
        </>
      )}
    </tr>
  );
}

export function TableSummary({
  columns,
  colgroup,
  rowActions,
  showSelectionColumn = rowActions,
  freezeFirst = false,
  mobile = false,
  saving,
  onChange,
  footerRowCount,
  ...data
}: ViewData & {
  columns: BaseColumn[];
  colgroup: ReactNode;
  rowActions: boolean;
  showSelectionColumn?: boolean;
  freezeFirst?: boolean;
  mobile?: boolean;
  saving: boolean;
  onChange: (column: string, value: TableCalculation | null) => void;
  footerRowCount?: { value: number; label: string } | undefined;
}) {
  const t = useBaseText();
  const [open, setOpen] = useState<string>();
  const format = useFormatSummary();
  const { results, error } = useSummary(data, columns);
  const mergeLeading = Boolean(footerRowCount && freezeFirst);
  const openColumn = mobile ? columns.find(({ id }) => id === open) : undefined;
  const openResult = openColumn ? results.get(openColumn.id) : undefined;
  return (
    <>
      <table
        className="data-table table-summary"
        data-merged-footer={footerRowCount ? "" : undefined}
        data-mobile-attached={mobile ? "" : undefined}
        aria-label={t("columnTotals")}
      >
        {colgroup}
        <tbody>
          {error ? (
            <tr>
              <td
                colSpan={Math.max(
                  1,
                  columns.length +
                    (showSelectionColumn ? 1 : 0) +
                    (rowActions ? 1 : 0) +
                    (footerRowCount ? 1 : 0),
                )}
              >
                <ReadError error={error} />
              </td>
            </tr>
          ) : null}
          <tr>
            {showSelectionColumn && !mergeLeading ? <td aria-hidden data-pin="selection" /> : null}
            {columns.map((column, index) => {
              const result = results.get(column.id);
              const label = result ? t(labels[result.aggregate]) : t("calculate");
              const trigger = (
                <button
                  type="button"
                  className="summary-trigger"
                  data-has-value={result ? "" : undefined}
                  aria-disabled={saving || undefined}
                  aria-label={[column.name, label, result && format(result.value)]
                    .filter(Boolean)
                    .join(", ")}
                  onClick={mobile ? () => setOpen(column.id) : undefined}
                >
                  <span className={result ? "summary-label" : "summary-prompt"}>{label}</span>
                  {result ? <span className="summary-value">{format(result.value)}</span> : null}
                </button>
              );
              const picker = mobile ? (
                trigger
              ) : (
                <Popover
                  open={open === column.id}
                  onOpenChange={(shown) => {
                    if (!shown || !saving) setOpen(shown ? column.id : undefined);
                  }}
                >
                  <PopoverTrigger asChild>{trigger}</PopoverTrigger>
                  <PopoverContent
                    side="top"
                    align="start"
                    sideOffset={4}
                    className="w-60 p-0"
                    aria-label={column.name}
                  >
                    <CalculationPicker
                      {...data}
                      column={column}
                      selected={result?.aggregate ?? null}
                      choose={(value) => {
                        setOpen(undefined);
                        if (value !== (result?.aggregate ?? null)) onChange(column.id, value);
                      }}
                    />
                  </PopoverContent>
                </Popover>
              );
              if (index === 0 && footerRowCount && freezeFirst) {
                return (
                  <td
                    key={column.id}
                    colSpan={showSelectionColumn ? 2 : 1}
                    data-summary-column={column.id}
                    data-pin="selection"
                    className="summary-leading-cell"
                  >
                    <div className="summary-leading">
                      <span className="row-count" data-row-count={footerRowCount.value}>
                        {footerRowCount.label}
                      </span>
                      {picker}
                    </div>
                  </td>
                );
              }
              return (
                <td
                  key={column.id}
                  data-summary-column={column.id}
                  data-pin={index === 0 ? "first" : undefined}
                >
                  {picker}
                </td>
              );
            })}
            {rowActions ? <td aria-hidden /> : null}
            {footerRowCount ? <td aria-hidden className="table-gutter" /> : null}
          </tr>
        </tbody>
      </table>
      {openColumn ? (
        <Dialog
          open
          onOpenChange={(shown) => {
            if (!shown && !saving) setOpen(undefined);
          }}
        >
          <DialogContent
            className="base-dialog mobile-sheet"
            sheetOnNarrow
            aria-describedby={undefined}
          >
            <DialogHeader>
              <DialogTitle>
                {t("columnTotals")} · {openColumn.name}
              </DialogTitle>
            </DialogHeader>
            <CalculationPicker
              {...data}
              column={openColumn}
              selected={openResult?.aggregate ?? null}
              choose={(value) => {
                setOpen(undefined);
                if (value !== (openResult?.aggregate ?? null)) onChange(openColumn.id, value);
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
