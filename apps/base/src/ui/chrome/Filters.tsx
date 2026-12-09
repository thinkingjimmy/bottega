/**
 * [INPUT]: The view's active filters, save state, and the table's column types.
 * [OUTPUT]: A filter popover, opened from an icon button with an active-filter dot, that applies bound SQLite parameters through the view.
 * [POS]: Shared toolbar control across all six Base views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { Funnel, Plus, X } from "lucide-react";
import { Button } from "../../components/controls/button";
import { Input } from "../../components/controls/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/overlays/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/overlays/tooltip";
import { filterOperator, type Filter } from "../../core/model/views";
import type { BaseColumn } from "../../core/model/base-values";
import { useBaseText } from "../i18n/translate";

export function Filters({
  columns,
  filters,
  disabled,
  onApply,
}: {
  columns: BaseColumn[];
  filters: Filter[];
  disabled: boolean;
  onApply: (filters: Filter[]) => void;
}) {
  const t = useBaseText();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative"
              disabled={disabled || !columns.length}
              aria-label={t("filterRows")}
              type="button"
            >
              <Funnel size={15} aria-hidden />
              {filters.length ? <span className="control-dot" aria-hidden /> : null}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {filters.length ? t("filtersApplied", { count: filters.length }) : t("filterRows")}
        </TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="filter-popover">
        {open ? (
          <FilterForm
            columns={columns}
            filters={filters}
            onApply={(next) => {
              onApply(next);
              setOpen(false);
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function FilterForm({
  columns,
  filters,
  onApply,
}: {
  columns: BaseColumn[];
  filters: Filter[];
  onApply: (filters: Filter[]) => void;
}) {
  const t = useBaseText();
  const [draft, setDraft] = useState(() =>
    (filters.length
      ? filters
      : [{ column: columns[0]?.id ?? "", op: "contains" } satisfies Filter]
    ).map((filter, id) => ({ filter, id })),
  );
  const [nextId, setNextId] = useState(draft.length);
  const [error, setError] = useState(false);
  const update = (id: number, patch: Partial<Filter>) =>
    setDraft((draft) =>
      draft.map((entry) =>
        entry.id === id ? { ...entry, filter: { ...entry.filter, ...patch } } : entry,
      ),
    );

  function submit() {
    const values: Filter[] = [];
    for (const { filter } of draft) {
      const field = columns.find(({ id }) => id === filter.column);
      if (!field) continue;
      if (filter.op === "empty" || filter.op === "not_empty") {
        values.push(filter);
        continue;
      }
      const text = String(filter.value ?? "").trim();
      if (!text) continue;
      if (field.type === "number" && filter.op !== "contains") {
        const value = Number(text);
        if (!Number.isFinite(value)) {
          setError(true);
          return;
        }
        values.push({
          ...filter,
          value: /^[-+]?\d+$/.test(text) && !Number.isSafeInteger(value) ? text : value,
        });
      } else if (field.type === "checkbox" && filter.op !== "contains") {
        if (!/^(true|false|0|1)$/i.test(text)) {
          setError(true);
          return;
        }
        values.push({ ...filter, value: /^(true|1)$/i.test(text) });
      } else values.push({ ...filter, value: text });
    }
    onApply(values);
  }

  return (
    <form
      className="filter-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {draft.map(({ filter, id }) => (
        <div className="filter-row" key={id}>
          <select
            aria-label={t("filterColumn")}
            value={filter.column}
            onChange={(event) => update(id, { column: event.target.value })}
          >
            {columns.map((column) => (
              <option value={column.id} key={column.id}>
                {column.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t("operator")}
            value={filter.op}
            onChange={(event) => update(id, { op: filterOperator.parse(event.target.value) })}
          >
            {filterOperator.options.map((operator) => (
              <option key={operator} value={operator}>
                {t(operator)}
              </option>
            ))}
          </select>
          {filter.op !== "empty" && filter.op !== "not_empty" ? (
            <Input
              aria-label={t("filterValue")}
              value={String(filter.value ?? "")}
              onChange={(event) => update(id, { value: event.target.value })}
            />
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("removeFilter")}
            onClick={() => setDraft((draft) => draft.filter((entry) => entry.id !== id))}
          >
            <X size={14} />
          </Button>
        </div>
      ))}
      {error ? (
        <p role="alert" className="feedback error">
          {t("invalidValue")}
        </p>
      ) : null}
      <div className="toolbar">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setDraft((draft) => [
              ...draft,
              { id: nextId, filter: { column: columns[0]?.id ?? "", op: "contains" } },
            ]);
            setNextId(nextId + 1);
          }}
        >
          <Plus size={14} />
          {t("addFilter")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => onApply([])}>
          {t("clear")}
        </Button>
        <Button type="submit" size="sm">
          {t("apply")}
        </Button>
      </div>
    </form>
  );
}
