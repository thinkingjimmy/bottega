/**
 * [INPUT]: The current Base table and a new or existing view.
 * [OUTPUT]: View configuration, including optional gallery covers (attachment, text preview, or none), automatic board previews, grouping, and saved table widths and calculations.
 * [POS]: Used to create views, starting from the kind chosen in New view, and to change their name and presentation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId, useState } from "react";
import { Input } from "../../components/controls/input";
import {
  galleryCoverModes,
  viewKinds,
  type GalleryCoverMode,
  type View,
  type ViewKind,
} from "../../core/model/views";
import type { BaseColumn } from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { useBaseText } from "../i18n/translate";
import { defaultGalleryFields, initialGalleryCoverState } from "../views/galleryCover.logic";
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
  const textColumns = columns.filter(({ type }) => type === "text");
  const points = columns.filter(({ type }) => type === "location");
  const resolvedInitialKind: ViewKind = view?.kind ?? initialKind ?? "table";
  const initialTitle =
    config && "title" in config
      ? config.title
      : config && "cardTitle" in config
        ? config.cardTitle
        : resolvedInitialKind === "kanban" || resolvedInitialKind === "gallery"
          ? (columns.find((col) => !col.hidden && col.type === "text" && !col.primaryKey)?.id ??
            first)
          : first;
  const initialCover = initialGalleryCoverState(columns, view, initialTitle);
  const [kind, setKind] = useState<ViewKind>(resolvedInitialKind);
  const [name, setName] = useState(view?.name ?? "");
  const [title, setTitle] = useState(initialTitle);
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
  const [coverMode, setCoverMode] = useState<GalleryCoverMode>(initialCover.mode);
  const [attachmentCover, setAttachmentCover] = useState(initialCover.attachmentColumn);
  const [textCover, setTextCover] = useState(initialCover.textColumn);
  const [coverTouched, setCoverTouched] = useState(false);
  const [location, setLocation] = useState(
    view?.kind === "map" ? view.config.location : (points[0]?.id ?? ""),
  );
  const [fields, setFields] = useState(() => {
    if (config && "fields" in config) return config.fields ?? [];
    if (view?.kind === "kanban") return view.config.cardFields ?? [];
    if (!view && resolvedInitialKind === "gallery") {
      const activeCover =
        initialCover.mode === "attachment"
          ? initialCover.attachmentColumn
          : initialCover.mode === "text"
            ? initialCover.textColumn
            : "";
      return defaultGalleryFields(columns, initialTitle, initialCover.mode, activeCover);
    }
    return [];
  });
  const [fieldsTouched, setFieldsTouched] = useState(false);
  const [hidden, setHidden] = useState(
    view?.kind === "table" ? (view.config.hiddenColumns ?? []) : [],
  );

  function syncDefaultGalleryFields(
    nextTitle: string,
    nextMode: GalleryCoverMode,
    nextAttachment: string,
    nextText: string,
  ) {
    if (view || fieldsTouched) return;
    const activeCover =
      nextMode === "attachment" ? nextAttachment : nextMode === "text" ? nextText : "";
    setFields(defaultGalleryFields(columns, nextTitle, nextMode, activeCover));
  }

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
      case "gallery": {
        if (!valid(title)) break;
        const coverColumn =
          coverMode === "attachment"
            ? attachmentCover
            : coverMode === "text"
              ? textCover
              : undefined;
        if (coverMode === "attachment" && !images.some(({ id }) => id === coverColumn)) {
          throw new Error(t("noAttachmentColumn"));
        }
        if (coverMode === "text" && !textColumns.some(({ id }) => id === coverColumn)) {
          throw new Error(t("noTextColumn"));
        }
        return onSave({
          ...record,
          kind,
          config: {
            ...common,
            sort,
            title,
            fields,
            coverMode,
            ...(coverColumn !== undefined ? { coverColumn } : {}),
          },
        });
      }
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
              const selected = viewKinds.find((entry) => entry === event.target.value);
              if (!selected) return;
              setKind(selected);
              if (!view && !fieldsTouched) {
                if (selected === "gallery") {
                  syncDefaultGalleryFields(title, coverMode, attachmentCover, textCover);
                } else {
                  setFields([]);
                }
              }
            }}
          >
            {viewKinds.map((entry) => (
              <option key={entry} value={entry}>
                {t(entry)}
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
          onChange={(nextTitle) => {
            setTitle(nextTitle);
            let nextMode = coverMode;
            let nextAttachment = attachmentCover;
            let nextText = textCover;
            if (!view && !coverTouched) {
              const nextCover = initialGalleryCoverState(columns, undefined, nextTitle);
              nextMode = nextCover.mode;
              nextAttachment = nextCover.attachmentColumn;
              nextText = nextCover.textColumn;
              setCoverMode(nextCover.mode);
              setAttachmentCover(nextCover.attachmentColumn);
              setTextCover(nextCover.textColumn);
            }
            if (kind === "gallery") {
              syncDefaultGalleryFields(nextTitle, nextMode, nextAttachment, nextText);
            }
          }}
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
        <div className={coverMode === "none" ? undefined : "form-grid"}>
          <div className="form-field">
            <label htmlFor={id + "-cover-mode"}>{t("cardCover")}</label>
            <select
              id={id + "-cover-mode"}
              value={coverMode}
              onChange={(event) => {
                const selected = galleryCoverModes.find((mode) => mode === event.target.value);
                if (!selected) return;
                setCoverTouched(true);
                setCoverMode(selected);
                syncDefaultGalleryFields(title, selected, attachmentCover, textCover);
              }}
            >
              <option value="attachment" disabled={images.length === 0}>
                {t("coverAttachment")}
              </option>
              <option value="text" disabled={textColumns.length === 0}>
                {t("coverText")}
              </option>
              <option value="none">{t("coverNone")}</option>
            </select>
          </div>
          {coverMode === "attachment" ? (
            <ColumnPicker
              label={t("coverColumn")}
              columns={images}
              value={attachmentCover}
              onChange={(nextCover) => {
                setCoverTouched(true);
                setAttachmentCover(nextCover);
                syncDefaultGalleryFields(title, "attachment", nextCover, textCover);
              }}
            />
          ) : coverMode === "text" ? (
            <ColumnPicker
              label={t("coverColumn")}
              columns={textColumns}
              value={textCover}
              onChange={(nextCover) => {
                setCoverTouched(true);
                setTextCover(nextCover);
                syncDefaultGalleryFields(title, "text", attachmentCover, nextCover);
              }}
            />
          ) : null}
        </div>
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
                    else {
                      setFieldsTouched(true);
                      setFields((current) =>
                        checked ? [...current, id] : current.filter((column) => column !== id),
                      );
                    }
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
