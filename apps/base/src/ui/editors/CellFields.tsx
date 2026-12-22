/**
 * [INPUT]: A Base column, its SQLite value, and a controlled cell draft.
 * [OUTPUT]: Typed fields, a date picker, select options, computed values, and encoded drafts.
 * [POS]: Shares typed inputs and validation between table cells and record forms.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseProjectFilePath } from "@t3tools/contracts/baseRoutes";
import { useId, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { es, fr, ja, zhCN } from "react-day-picker/locale";
import { CalendarDays, Paperclip, X } from "lucide-react";
import { Button } from "../../components/controls/button";
import { Calendar } from "../../components/controls/calendar";
import { Input } from "../../components/controls/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/overlays/popover";
import {
  attachmentValue,
  baseCellText,
  formatBaseDate,
  isCheckboxChecked,
  locationValue,
  multiselectValue,
  parseBaseDate,
  type Attachment,
  type BaseColumn,
  type SqlValue,
} from "../../core/model/base-values";
import { mergeAttachmentDelta, parseAttachmentCellStrict } from "../../data/attachments";
import { sdk } from "../../data/sdk";
import { ProjectFileInput } from "../fields/ProjectFileInput";
import { useBaseText } from "../i18n/translate";

// Preserves server-verified attachment metadata across form retries when a row write fails.
const uploadedFiles = new WeakMap<File, Attachment>();

type LocationDraft = { lat: string; lng: string; label: string };
export type Draft = {
  value: SqlValue;
  location?: LocationDraft;
  files?: File[];
};
const dateLocales = { es, fr, ja, zh: zhCN };

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

export function SelectOptions({ column, value }: { column: BaseColumn; value: string }) {
  const t = useBaseText();
  return (
    <>
      <option value="">{t("unassigned")}</option>
      {value && !column.options.some((option) => option.value === value) ? (
        <option>{value}</option>
      ) : null}
      {column.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </>
  );
}

export function DatePicker({
  value,
  onSelect,
  contentRef,
  inline,
}: {
  value: SqlValue;
  onSelect: (value: string | null) => void;
  contentRef?: Ref<HTMLDivElement>;
  inline?: boolean;
}) {
  const t = useBaseText();
  const { i18n } = useTranslation();
  const locale = dateLocales[i18n.language as keyof typeof dateLocales];
  const selected = parseBaseDate(value);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={inline ? "ghost" : "outline"}
          size="icon-sm"
          aria-label={t("selectDate")}
        >
          <CalendarDays size={16} />
        </Button>
      </PopoverTrigger>
      <PopoverContent ref={contentRef} align="end" className="w-auto max-w-[calc(100vw-1rem)] p-0">
        <Calendar
          mode="single"
          selected={selected}
          {...(selected ? { defaultMonth: selected } : {})}
          {...(locale ? { locale } : {})}
          onSelect={(date) => onSelect(date ? formatBaseDate(date) : null)}
        />
      </PopoverContent>
    </Popover>
  );
}

export function CellField({
  column,
  value,
  binary,
  onChange,
}: {
  column: BaseColumn;
  value: Draft;
  binary: boolean;
  onChange: (value: Draft) => void;
}) {
  const id = useId();
  const t = useBaseText();
  const text = value.value == null ? "" : String(value.value);
  const put = (next: SqlValue) => onChange({ value: next });
  const info = column.name;

  if (column.generated) {
    return (
      <Field label={info} id={id}>
        <Input id={id} readOnly value={baseCellText(column, value.value)} />
      </Field>
    );
  }
  if (binary) {
    return (
      <Field label={info} id={id}>
        <Input
          id={id}
          value={text}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-describedby={`${id}-format`}
          onChange={(event) => put(event.target.value)}
        />
        <small id={`${id}-format`}>{t("base64Format")}</small>
      </Field>
    );
  }

  if (column.type === "checkbox") {
    return (
      <label className="check-field">
        <input
          type="checkbox"
          checked={isCheckboxChecked(value.value)}
          onChange={(event) => put(event.target.checked)}
        />
        {info}
      </label>
    );
  }
  if (column.type === "select") {
    return (
      <Field label={info} id={id}>
        <select id={id} value={text} onChange={(event) => put(event.target.value || null)}>
          <SelectOptions column={column} value={text} />
        </select>
      </Field>
    );
  }
  if (column.type === "multiselect") {
    const selected = multiselectValue(value.value);
    const options = new Map([
      ...selected.map((key) => [key, key] as const),
      ...column.options.map(({ value, label }) => [value, label] as const),
    ]);
    return (
      <fieldset className="field-group">
        <legend>{info}</legend>
        {Array.from(options, ([key, label]) => (
          <label key={key} className="check-field">
            <input
              type="checkbox"
              checked={selected.includes(key)}
              onChange={(event) => {
                const next = event.target.checked
                  ? [...selected, key]
                  : selected.filter((entry) => entry !== key);
                put(JSON.stringify(next));
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
    );
  }
  if (column.type === "location") {
    const existing = locationValue(value.value);
    const draft = value.location ?? {
      lat: existing ? String(existing.lat) : "",
      lng: existing ? String(existing.lng) : "",
      label: existing?.label ?? "",
    };
    return (
      <fieldset className="field-group">
        <legend>{info}</legend>
        <div className="form-grid">
          <Field id={id + "-lat"} label={t("latitude")}>
            <Input
              id={id + "-lat"}
              inputMode="decimal"
              value={draft.lat}
              onChange={(event) =>
                onChange({ ...value, location: { ...draft, lat: event.target.value } })
              }
            />
          </Field>
          <Field id={id + "-lng"} label={t("longitude")}>
            <Input
              id={id + "-lng"}
              inputMode="decimal"
              value={draft.lng}
              onChange={(event) =>
                onChange({ ...value, location: { ...draft, lng: event.target.value } })
              }
            />
          </Field>
        </div>
        <Field id={id + "-label"} label={t("locationLabel")}>
          <Input
            id={id + "-label"}
            value={draft.label}
            onChange={(event) =>
              onChange({ ...value, location: { ...draft, label: event.target.value } })
            }
          />
        </Field>
      </fieldset>
    );
  }
  if (column.type === "attachment") {
    const existing = attachmentValue(value.value);
    const incoming = value.files ?? [];
    return (
      <fieldset className="field-group">
        <legend>{info}</legend>
        {[...existing, ...incoming].map((file, index) => (
          <div
            className="file-chip"
            key={JSON.stringify(
              "id" in file ? [file.id, file.name] : [file.name, file.lastModified, file.size],
            )}
          >
            <Paperclip size={14} />
            <span>{file.name}</span>
            <Button
              size="icon-sm"
              variant="ghost"
              type="button"
              aria-label={t("removeFile", { name: file.name })}
              onClick={() => {
                if (index < existing.length) {
                  onChange({
                    ...value,
                    value: JSON.stringify(existing.filter((_, i) => i !== index)),
                  });
                } else {
                  onChange({
                    ...value,
                    files: incoming.filter((_, i) => i !== index - existing.length),
                  });
                }
              }}
            >
              <X size={14} />
            </Button>
          </div>
        ))}
        <Field id={id} label={t("attachFiles")}>
          <Input
            id={id}
            type="file"
            multiple
            onChange={(event) => {
              const unique = new Map(
                [...incoming, ...Array.from(event.target.files ?? [])].map((file) => [
                  JSON.stringify([file.name, file.lastModified, file.size]),
                  file,
                ]),
              );
              onChange({ ...value, files: [...unique.values()] });
              event.target.value = "";
            }}
          />
        </Field>
      </fieldset>
    );
  }

  if (column.type === "file") {
    return (
      <Field label={info} id={id}>
        <ProjectFileInput id={id} value={text} onChange={put} />
      </Field>
    );
  }

  if (column.type === "text" && !binary) {
    return (
      <Field label={info} id={id}>
        <textarea
          id={id}
          className="base-field-textarea"
          rows={2}
          value={text}
          onChange={(event) => put(event.target.value)}
        />
      </Field>
    );
  }

  const input = (
    <Input
      id={id}
      inputMode={column.type === "number" ? "decimal" : column.type === "url" ? "url" : "text"}
      value={text}
      onChange={(event) => put(event.target.value)}
    />
  );
  if (column.type !== "date")
    return (
      <Field label={info} id={id}>
        {input}
      </Field>
    );
  return (
    <Field label={info} id={id}>
      <div className="date-field">
        {input}
        <DatePicker value={value.value} onSelect={put} />
      </div>
    </Field>
  );
}

export async function encodeDraft(
  column: BaseColumn,
  draft: Draft,
  invalid: string,
): Promise<SqlValue> {
  const value = draft.value;
  if (column.type === "attachment") {
    const existing = parseAttachmentCellStrict(value, column.name);
    if (!draft.files?.length) {
      return value === null && existing.length === 0 ? null : JSON.stringify(existing);
    }
    const added: Attachment[] = [];
    for (const file of draft.files) {
      let uploaded = uploadedFiles.get(file);
      if (!uploaded) {
        const result = await sdk.files.put(file, file.name);
        uploaded = {
          id: result.id,
          name: file.name,
          type: result.type?.trim() || "application/octet-stream",
          size: result.size ?? file.size,
        };
        uploadedFiles.set(file, uploaded);
      }
      added.push(uploaded);
    }
    return JSON.stringify(mergeAttachmentDelta(existing, { add: added, position: "append" }));
  }
  if (column.type === "location" && draft.location) {
    const { lat, lng, label } = draft.location;
    if (!lat.trim() && !lng.trim() && !label.trim()) return null;
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (
      !lat.trim() ||
      !lng.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      throw new Error(invalid);
    return JSON.stringify({
      lat: latitude,
      lng: longitude,
      ...(label.trim() && { label: label.trim() }),
    });
  }
  if (column.type === "number" && typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    const numeric = Number(text);
    if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(text) || !Number.isFinite(numeric))
      throw new Error(invalid);
    return /^[-+]?\d+$/.test(text) && !Number.isSafeInteger(numeric) ? text : numeric;
  }
  if (column.type === "file") {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value !== "string") throw new Error(invalid);
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = parseProjectFilePath(trimmed);
    if (!parsed.ok) throw new Error(invalid);
    return parsed.path;
  }
  if (column.type === "date" && (value === "" || value === null)) return null;
  if (column.type === "date" && !parseBaseDate(value)) throw new Error(invalid);
  return value;
}
