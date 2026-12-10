/**
 * [INPUT]: Visible table columns, their shared widths, view filters, and the live database revision.
 * [OUTPUT]: Interactive filtered group subtotals, a sticky totals row, and a picker with live calculation previews.
 * [POS]: Shares column order, widths, and frozen cells with the table header and records.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useMemo, useState, type ReactNode } from "react";
import { Binary, ChevronsUpDown, X } from "lucide-react";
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
import {
  columnAggregations,
  type ColumnAggregation,
  type SummaryValue,
} from "../../data/columnAggregations";
import { useResource } from "../../data/live";
import { calculationLabels, useBaseText, useFormatSummary } from "../i18n/translate";
import { ReadError } from "./common";

type ViewData = { table: BaseTable; view: Extract<View, { kind: "table" }>; revision: number };
type SummaryResult = { aggregate: TableCalculation; value: SummaryValue | undefined };

function useCalculations(
  { table, view, revision }: ViewData,
  requests: ColumnAggregation[],
  group?: SqlCell & { column: string },
) {
  const filter = view.config.filter;
  return useResource(JSON.stringify([table.name, filter, requests, group]), revision, () =>
    columnAggregations(table, filter, requests, group),
  );
}

function CalculationPicker({
  column,
  selected,
  choose,
  group,
  ...data
}: ViewData & {
  column: BaseColumn;
  selected: TableCalculation | null;
  choose: (value: TableCalculation | null) => void;
  group?: (SqlCell & { column: string }) | undefined;
}) {
  const t = useBaseText();
  const format = useFormatSummary();
  const options = columnCalculations(column.type);
  const previews = useCalculations(
    data,
    options.map((aggregate) => ({ column: column.id, aggregate })),
    group,
  );
  return (
    <Command>
      <CommandInput aria-label={t("findCalculation")} placeholder={t("findCalculation")} />
      {previews?.error ? <ReadError error={previews.error} /> : null}
      <CommandList className="max-h-[min(28rem,calc(var(--radix-popover-content-available-height)-3rem))]">
        <CommandEmpty>{t("noCalculations")}</CommandEmpty>
        <CommandGroup>
          {options.map((aggregate, index) => {
            const formatted = format(previews?.data?.[index], aggregate, column);
            return (
              <CommandItem
                key={aggregate}
                className="[&>svg:last-child]:ml-0"
                value={t(calculationLabels[aggregate])}
                data-calculation={aggregate}
                data-checked={aggregate === selected}
                onSelect={() => choose(aggregate)}
              >
                <Binary aria-hidden className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{t(calculationLabels[aggregate])}</span>
                <span
                  className="ms-auto max-w-2/5 shrink-0 truncate text-end text-muted-foreground tabular-nums group-data-[selected=true]/command-item:text-foreground"
                  data-calculation-preview={aggregate}
                >
                  {formatted}
                </span>
              </CommandItem>
            );
          })}
        </CommandGroup>
        {selected ? (
          <>
            <CommandSeparator />
            <CommandGroup>
              <CommandItem value={t("clearCalculation")} onSelect={() => choose(null)}>
                <X aria-hidden className="text-muted-foreground" />
                {t("clearCalculation")}
              </CommandItem>
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </Command>
  );
}

function SummaryCellPicker({
  column,
  result,
  open,
  setOpen,
  saving,
  mobile,
  onChange,
  group,
  subtotalLabel,
  ...data
}: ViewData & {
  column: BaseColumn;
  result: SummaryResult | undefined;
  open: boolean;
  setOpen: (shown: boolean) => void;
  saving: boolean;
  mobile: boolean;
  onChange: (column: string, value: TableCalculation | null) => void;
  group?: (SqlCell & { column: string }) | undefined;
  subtotalLabel?: string | undefined;
}) {
  const t = useBaseText();
  const format = useFormatSummary();
  const label = result ? t(calculationLabels[result.aggregate]) : t("calculate");
  const formatted = result ? format(result.value, result.aggregate, column) : undefined;
  const trigger = (
    <button
      type="button"
      className="summary-trigger"
      data-has-value={result ? "" : undefined}
      data-value-kind={result?.aggregate === "mostCommon" ? "text" : undefined}
      data-subtotal-label={subtotalLabel ? "" : undefined}
      aria-disabled={saving || undefined}
      aria-label={[column.name, label, formatted].filter(Boolean).join(", ")}
      onClick={
        mobile
          ? () => {
              if (!saving) setOpen(true);
            }
          : undefined
      }
    >
      {subtotalLabel ? (
        <span aria-hidden className="subtotal-label">
          {subtotalLabel}
        </span>
      ) : null}
      {result ? (
        <>
          {subtotalLabel ? null : (
            <ChevronsUpDown size={12} aria-hidden className="summary-chevron" />
          )}
          <span className="summary-label">{label}</span>
          <span className="summary-value">{formatted}</span>
        </>
      ) : (
        <span className="summary-prompt">{label}</span>
      )}
    </button>
  );
  if (mobile) return trigger;
  return (
    <Popover
      open={open}
      onOpenChange={(shown) => {
        if (!shown || !saving) setOpen(shown);
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={6}
        className="w-72 max-w-[calc(100vw-1rem)] p-0"
        aria-label={column.name}
      >
        <CalculationPicker
          {...data}
          group={group}
          column={column}
          selected={result?.aggregate ?? null}
          choose={(value) => {
            if (saving) return;
            setOpen(false);
            if (value !== (result?.aggregate ?? null)) onChange(column.id, value);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function CalculationSheet({
  title,
  column,
  selected,
  saving,
  onClose,
  onChange,
  group,
  ...data
}: ViewData & {
  title: string;
  column: BaseColumn;
  selected: TableCalculation | null;
  saving: boolean;
  onClose: () => void;
  onChange: (column: string, value: TableCalculation | null) => void;
  group?: (SqlCell & { column: string }) | undefined;
}) {
  return (
    <Dialog
      open
      onOpenChange={(shown) => {
        if (!shown) onClose();
      }}
    >
      <DialogContent
        className="base-dialog mobile-sheet"
        sheetOnNarrow
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <CalculationPicker
          {...data}
          group={group}
          column={column}
          selected={selected}
          choose={(value) => {
            if (saving) return;
            onClose();
            if (value !== selected) onChange(column.id, value);
          }}
        />
      </DialogContent>
    </Dialog>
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
  const results = new Map<string, SummaryResult>(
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
  trailingGutter = false,
  mobile = false,
  saving,
  onChange,
  group,
  label,
  ...data
}: ViewData & {
  columns: BaseColumn[];
  rowActions: boolean;
  showSelectionColumn?: boolean;
  trailingGutter?: boolean;
  mobile?: boolean;
  saving: boolean;
  onChange: (column: string, value: TableCalculation | null) => void;
  group: SqlCell & { column: string };
  label: string;
}) {
  const t = useBaseText();
  const [open, setOpen] = useState<string>();
  const { results, error } = useSummary(data, columns, group);
  return (
    <tr className="group-subtotal" aria-label={t("subtotalFor", { group: label })}>
      {error ? (
        <td
          colSpan={Math.max(
            1,
            columns.length +
              (showSelectionColumn ? 1 : 0) +
              (rowActions ? 1 : 0) +
              (trailingGutter ? 1 : 0),
          )}
        >
          <ReadError error={error} />
        </td>
      ) : (
        <>
          {showSelectionColumn ? <td aria-hidden data-pin="selection" /> : null}
          {columns.map((column, index) => {
            const result = results.get(column.id);
            const isOpen = open === column.id;
            return (
              <td
                key={column.id}
                data-subtotal-column={column.id}
                data-aggregation={result?.aggregate}
                data-pin={index === 0 ? "first" : undefined}
              >
                <SummaryCellPicker
                  {...data}
                  group={group}
                  column={column}
                  result={result}
                  open={isOpen}
                  setOpen={(shown) => setOpen(shown ? column.id : undefined)}
                  saving={saving}
                  mobile={mobile}
                  onChange={onChange}
                  subtotalLabel={index === 0 ? t("subtotal") : undefined}
                />
                {mobile && isOpen ? (
                  <CalculationSheet
                    {...data}
                    group={group}
                    title={`${t("subtotalFor", { group: label })} · ${column.name}`}
                    column={column}
                    selected={result?.aggregate ?? null}
                    saving={saving}
                    onClose={() => setOpen(undefined)}
                    onChange={onChange}
                  />
                ) : null}
              </td>
            );
          })}
          {rowActions ? <td aria-hidden /> : null}
          {trailingGutter ? <td aria-hidden className="table-gutter" /> : null}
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
              const picker = (
                <SummaryCellPicker
                  {...data}
                  column={column}
                  result={result}
                  open={open === column.id}
                  setOpen={(shown) => setOpen(shown ? column.id : undefined)}
                  saving={saving}
                  mobile={mobile}
                  onChange={onChange}
                />
              );
              if (index === 0 && footerRowCount && freezeFirst) {
                return (
                  <td
                    key={column.id}
                    colSpan={showSelectionColumn ? 2 : 1}
                    data-summary-column={column.id}
                    data-aggregation={result?.aggregate}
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
                  data-aggregation={result?.aggregate}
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
        <CalculationSheet
          {...data}
          title={`${t("columnTotals")} · ${openColumn.name}`}
          column={openColumn}
          selected={openResult?.aggregate ?? null}
          saving={saving}
          onClose={() => setOpen(undefined)}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}
