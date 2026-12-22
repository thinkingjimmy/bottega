/**
 * [INPUT]: The table schema and an optional existing column.
 * [OUTPUT]: Column creation, including a new board's select column, and field display settings with per-option Auto + 9-tone color selection.
 * [POS]: Keeps SQLite column types and presentation metadata distinct.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId, useState } from "react";
import { Input } from "../../components/controls/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/controls/select";
import {
  columnKind,
  type BaseColumn,
  type ColumnKind,
  type SelectOption,
} from "../../core/model/base-values";
import { defaultColumnLabel } from "../../core/model/column-labels";
import { FormDialog } from "./FormDialog";
import { useBaseText } from "../i18n/translate";
import { normalizeTone, optionTone, tones, type Tone } from "../views/kanban/board";
import "../../styles/tones.css";

function parseOptionLines(rawText: string): Array<{ value: string; label: string }> {
  const choices = new Map<string, { value: string; label: string }>();
  for (const line of rawText.split("\n")) {
    const splitAt = line.indexOf("|");
    const raw = splitAt === -1 ? line : line.slice(0, splitAt);
    const rawLabel = splitAt === -1 ? undefined : line.slice(splitAt + 1);
    const value = raw.trim();
    if (!value) continue;
    const label = rawLabel?.trim() || value;
    choices.set(value, { value, label });
  }
  return [...choices.values()];
}

export function FieldEditor({
  field,
  initialKind,
  columns,
  onClose,
  onSave,
}: {
  field?: BaseColumn | undefined;
  initialKind?: ColumnKind | undefined;
  columns: BaseColumn[];
  onClose: () => void;
  onSave: (
    name: string,
    type: ColumnKind,
    hidden: boolean,
    options: SelectOption[],
    label?: string | null,
  ) => Promise<void>;
}) {
  const t = useBaseText();
  const id = useId();
  const [name, setName] = useState(field?.id ?? "");
  const [label, setLabel] = useState(field?.label ?? "");
  const [kind, setKind] = useState<ColumnKind>(field?.type ?? initialKind ?? "text");
  const [hidden, setHidden] = useState(field?.hidden ?? false);
  const [options, setOptions] = useState(
    field?.options
      .map(({ label, value }) => (label === value ? value : `${value} | ${label}`))
      .join("\n") ?? "",
  );
  const [optionsEdited, setOptionsEdited] = useState(false);
  const [optionColors, setOptionColors] = useState<ReadonlyMap<string, Tone>>(() => {
    const initial = new Map<string, Tone>();
    for (const option of field?.options ?? []) {
      const tone = normalizeTone(option.color);
      if (tone) initial.set(option.value, tone);
    }
    return initial;
  });
  const withOptions = kind === "select" || kind === "multiselect";
  const preserveOriginalOptions =
    Boolean(field) &&
    !optionsEdited &&
    withOptions &&
    (field?.type === "select" || field?.type === "multiselect");
  const parsedOptions = withOptions ? parseOptionLines(options) : [];
  const previewOptions: SelectOption[] = parsedOptions.map(({ value, label }) => {
    const color = optionColors.get(value);
    return color ? { value, label, color } : { value, label };
  });
  const savedOptions: SelectOption[] = withOptions
    ? preserveOriginalOptions
      ? [...(field?.options ?? [])]
      : previewOptions
    : [];
  const placeholderLabel = field ? defaultColumnLabel(field.id, (key) => t(key)) : "";
  const previewColumn: BaseColumn = {
    id: field?.id ?? (name.trim() || "preview"),
    name: field ? label.trim() || placeholderLabel : name.trim() || "preview",
    type: kind,
    sqlType: field?.sqlType ?? "TEXT",
    notNull: field?.notNull ?? false,
    primaryKey: field?.primaryKey ?? false,
    hidden,
    options: previewOptions,
  };

  function setOptionColor(optionValue: string, tone: Tone | undefined) {
    setOptionsEdited(true);
    setOptionColors((current) => {
      const next = new Map(current);
      if (tone) next.set(optionValue, tone);
      else next.delete(optionValue);
      return next;
    });
  }

  return (
    <FormDialog
      title={field ? t("editField") : t("addColumn")}
      onClose={onClose}
      onSave={async () => {
        if (field) {
          if (label.includes("\0")) {
            throw new Error(t("invalidValue"));
          }
          await onSave(field.id, kind, hidden, savedOptions, label.trim() || null);
          return;
        }
        const columnName = name.trim();
        if (
          !columnName ||
          columnName.includes("\0") ||
          columns.some(({ id }) => id.toLowerCase() === columnName.toLowerCase())
        ) {
          throw new Error(t("invalidValue"));
        }
        await onSave(columnName, kind, hidden, savedOptions);
      }}
    >
      {field ? (
        <div className="form-field">
          <label htmlFor={id}>{t("displayName")}</label>
          <Input
            id={id}
            value={label}
            maxLength={120}
            placeholder={placeholderLabel}
            onChange={(event) => setLabel(event.target.value)}
          />
          <small className="field-key-hint">{t("fieldKeyHint", { column: field.id })}</small>
        </div>
      ) : (
        <div className="form-field">
          <label htmlFor={id}>{t("columnName")}</label>
          <Input id={id} value={name} required onChange={(event) => setName(event.target.value)} />
        </div>
      )}
      <div className="form-field">
        <label id={id + "-kind"}>{t("columnType")}</label>
        <Select value={kind} onValueChange={(value) => setKind(columnKind.parse(value))}>
          <SelectTrigger aria-labelledby={id + "-kind"} disabled={initialKind !== undefined}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {columnKind.options.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {t(kind)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {withOptions ? (
        <>
          <div className="form-field">
            <label htmlFor={id + "-options"}>{t("options")}</label>
            <textarea
              id={id + "-options"}
              rows={4}
              value={options}
              onChange={(event) => {
                setOptionsEdited(true);
                setOptions(event.target.value);
              }}
            />
          </div>
          {parsedOptions.length > 0 ? (
            <div className="form-field">
              <label>{t("optionColors")}</label>
              <div className="option-color-list">
                {parsedOptions.map((option) => {
                  const explicit = optionColors.get(option.value);
                  const resolved = optionTone(previewColumn, option.value);
                  return (
                    <div key={option.value} className="option-edit-row">
                      <div className="option-edit-top">
                        <span className="tone-chip" data-tone={resolved}>
                          <span className="tone-dot" aria-hidden />
                          <span className="tone-chip-label">{option.label}</span>
                        </span>
                        <span className="option-edit-tone-label">
                          {explicit ? t(`tone_${explicit}`) : t("automatic")}
                        </span>
                      </div>
                      <div className="swatch-row" role="group" aria-label={option.label}>
                        <button
                          type="button"
                          className="swatch-auto"
                          data-active={!explicit ? "true" : undefined}
                          aria-pressed={!explicit}
                          aria-label={`${option.label}: ${t("automatic")}`}
                          onClick={() => setOptionColor(option.value, undefined)}
                        >
                          {t("automatic")}
                        </button>
                        {tones.map((tone) => (
                          <button
                            key={tone}
                            type="button"
                            className="swatch-btn"
                            data-tone={tone}
                            data-active={explicit === tone ? "true" : undefined}
                            aria-pressed={explicit === tone}
                            aria-label={`${option.label}: ${t(`tone_${tone}`)}`}
                            onClick={() => setOptionColor(option.value, tone)}
                          >
                            <span className="swatch-circle" aria-hidden />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      {field ? (
        <label className="check-field">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(event) => setHidden(event.target.checked)}
          />
          {t("hidden")}
        </label>
      ) : null}
    </FormDialog>
  );
}
