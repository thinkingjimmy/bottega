/**
 * [INPUT]: The current Base table and a new or existing view.
 * [OUTPUT]: View configuration, including automatic board previews, grouping, and saved table widths and calculations.
 * [POS]: Used to create views, starting from the kind chosen in New view, and to change their name and presentation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId, useState } from "react";
import { Input } from "../../components/controls/input";
import { viewKinds, type View, type ViewKind } from "../../core/model/views";
import type { BaseColumn } from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { useBaseText } from "../i18n/translate";
import { FormDialog } from "./FormDialog";

type Chart = Extract<View, { kind: "chart" }>["config"];
const chartTypes = ["bar", "line", "pie"] as const;
const aggregates = ["sum", "count", "avg"] as const;

function ColumnPicker({
  label,
  columns,
  value,
  onChange,
  emptyLabel,
}: {
  label: string;
  emptyLabel?: string;
  columns: BaseColumn[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        required={!emptyLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="" disabled={!emptyLabel}>
          {emptyLabel ?? "…"}
        </option>
        {columns.map((column) => (
          <option key={column.id} value={column.id}>
            {column.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ViewEditor({
  table,
  view,
  initialKind,
  onClose,
  onSave,
}: {
  table: BaseTable;
  view?: View | undefined;
  initialKind?: ViewKind | undefined;
  onClose: () => void;
  onSave: (view: View) => Promise<void>;
}) {
  const t = useBaseText();
  const id = useId();
  const config = view?.config;
  const columns = table.columns;
  const first =
    columns.find(({ primaryKey, hidden }) => !primaryKey && !hidden)?.id ?? columns[0]?.id ?? "";
  const images = columns.filter(({ type }) => type === "attachment");
  const points = columns.filter(({ type }) => type === "location");
  const [kind, setKind] = useState<ViewKind>(view?.kind ?? initialKind ?? "table");
  const [name, setName] = useState(view?.name ?? "");
  const [title, setTitle] = useState(
    config && "title" in config
      ? config.title
      : config && "cardTitle" in config
        ? config.cardTitle
        : initialKind === "kanban"
          ? (columns.find((col) => !col.hidden && col.type === "text" && !col.primaryKey)?.id ??
            first)
          : first,
  );
  const [group, setGroup] = useState(
    view?.kind === "kanban"
      ? view.config.groupBy
      : (columns.find(({ type }) => type === "select")?.id ?? ""),
  );
  const [x, setX] = useState(view?.kind === "chart" ? view.config.x : first);
  const [y, setY] = useState(
    view?.kind === "chart"
      ? view.config.y.column
      : (columns.find(({ type }) => type === "number")?.id ?? first),
  );
  const [aggregate, setAggregate] = useState<Chart["y"]["aggregate"]>(
    view?.kind === "chart" ? view.config.y.aggregate : "sum",
  );
  const [chart, setChart] = useState<Chart["chart"]>(
    view?.kind === "chart" ? view.config.chart : "bar",
  );
  const [image, setImage] = useState(
    view?.kind === "gallery" ? view.config.image : (images[0]?.id ?? ""),
  );
  const [location, setLocation] = useState(
    view?.kind === "map" ? view.config.location : (points[0]?.id ?? ""),
  );
  const [fields, setFields] = useState(
    config && "fields" in config
      ? (config.fields ?? [])
      : view?.kind === "kanban"
        ? (view.config.cardFields ?? [])
        : [],
  );
  const [hidden, setHidden] = useState(
    view?.kind === "table" ? (view.config.hiddenColumns ?? []) : [],
  );

  async function save() {
    const record = { id: view?.id ?? "", name: name.trim() || t(kind) };
    const common = { filter: config?.filter };
    const sort = config && "sort" in config ? config.sort : undefined;
    const valid = (key: string) => columns.some(({ id }) => id === key);
    switch (kind) {
      case "table": {
        const settings = view?.kind === "table" ? view.config : undefined;
        return onSave({
          ...record,
          kind,
          config: {
            ...common,
            sort,
            hiddenColumns: hidden,
            groupBy: settings?.groupBy,
            columnAggregations: settings?.columnAggregations,
            columnWidths: settings?.columnWidths,
            ...(settings?.rowHeight ? { rowHeight: settings.rowHeight } : {}),
            ...(settings?.mediaAspect ? { mediaAspect: settings.mediaAspect } : {}),
            ...(settings?.orderColumn ? { orderColumn: settings.orderColumn } : {}),
          },
        });
      }
      case "list":
        if (valid(title))
          return onSave({ ...record, kind, config: { ...common, sort, title, fields } });
        break;
      case "kanban":
        if ((!group || valid(group)) && valid(title))
          return onSave({
            ...record,
            kind,
            config: { ...common, sort, groupBy: group, cardTitle: title, cardFields: fields },
          });
        break;
      case "chart":
        if (valid(x) && valid(y))
          return onSave({
            ...record,
            kind,
            config: { ...common, x, y: { column: y, aggregate }, chart },
          });
        break;
      case "gallery":
        if (valid(title) && images.some(({ id }) => id === image))
          return onSave({ ...record, kind, config: { ...common, sort, image, title, fields } });
        throw new Error(t("noAttachmentColumn"));
      case "map":
        if (valid(title) && points.some(({ id }) => id === location))
          return onSave({ ...record, kind, config: { ...common, location, title, fields } });
        throw new Error(t("noLocationColumn"));
    }
    throw new Error(t("invalidValue"));
  }

  return (
    <FormDialog title={view?.id ? t("editView") : t("newView")} onClose={onClose} onSave={save}>
      <div className="form-grid">
        <div className="form-field">
          <label htmlFor={id}>{t("viewType")}</label>
          <select
            id={id}
            value={kind}
            onChange={(event) => {
              const selected = viewKinds.find((kind) => kind === event.target.value);
              if (selected) setKind(selected);
            }}
          >
            {viewKinds.map((kind) => (
              <option key={kind} value={kind}>
                {t(kind)}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor={id + "-name"}>{t("viewName")}</label>
          <Input
            id={id + "-name"}
            placeholder={t(kind)}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      </div>
      {kind !== "table" && kind !== "chart" ? (
        <ColumnPicker
          label={t("titleColumn")}
          columns={columns}
          value={title}
          onChange={setTitle}
        />
      ) : null}
      {kind === "kanban" ? (
        <ColumnPicker
          label={t("groupColumn")}
          emptyLabel={t("chooseGroup")}
          columns={columns}
          value={group}
          onChange={setGroup}
        />
      ) : null}
      {kind === "gallery" ? (
        <ColumnPicker label={t("imageColumn")} columns={images} value={image} onChange={setImage} />
      ) : null}
      {kind === "map" ? (
        <ColumnPicker
          label={t("locationColumn")}
          columns={points}
          value={location}
          onChange={setLocation}
        />
      ) : null}
      {kind === "chart" ? (
        <>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor={id + "-chart"}>{t("chartType")}</label>
              <select
                id={id + "-chart"}
                value={chart}
                onChange={(event) =>
                  setChart(chartTypes.find((value) => value === event.target.value) ?? chart)
                }
              >
                {chartTypes.map((type) => (
                  <option key={type} value={type}>
                    {t(type)}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor={id + "-aggregate"}>{t("aggregation")}</label>
              <select
                id={id + "-aggregate"}
                value={aggregate}
                onChange={(event) =>
                  setAggregate(
                    aggregates.find((value) => value === event.target.value) ?? aggregate,
                  )
                }
              >
                {aggregates.map((value) => (
                  <option key={value} value={value}>
                    {t(value)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ColumnPicker label={t("horizontal")} columns={columns} value={x} onChange={setX} />
          <ColumnPicker label={t("vertical")} columns={columns} value={y} onChange={setY} />
        </>
      ) : (
        <fieldset className="field-group">
          <legend>{t("fields")}</legend>
          {kind === "kanban" ? <p className="board-fields-help">{t("boardFieldsHint")}</p> : null}
          <div className="field-list">
            {columns.map(({ id, name }) => (
              <label key={id} className="check-field">
                <input
                  type="checkbox"
                  checked={kind === "table" ? !hidden.includes(id) : fields.includes(id)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    if (kind === "table")
                      setHidden((current) =>
                        checked ? current.filter((column) => column !== id) : [...current, id],
                      );
                    else
                      setFields((current) =>
                        checked ? [...current, id] : current.filter((column) => column !== id),
                      );
                  }}
                />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </FormDialog>
  );
}
