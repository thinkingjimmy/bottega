/**
 * [INPUT]: The table schema and an optional existing column.
 * [OUTPUT]: Column creation, including a new board's select column, and field display settings.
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
import { FormDialog } from "./FormDialog";
import { useBaseText } from "../i18n/translate";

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
  ) => Promise<void>;
}) {
  const t = useBaseText();
  const id = useId();
  const [name, setName] = useState(field?.name ?? "");
  const [kind, setKind] = useState<ColumnKind>(field?.type ?? initialKind ?? "text");
  const [hidden, setHidden] = useState(field?.hidden ?? false);
  const [options, setOptions] = useState(
    field?.options
      .map(({ label, value }) => (label === value ? value : `${value} | ${label}`))
      .join("\n") ?? "",
  );
  const withOptions = kind === "select" || kind === "multiselect";
  return (
    <FormDialog
      title={field ? t("editField") : t("addColumn")}
      onClose={onClose}
      onSave={async () => {
        const columnName = name.trim();
        if (
          !columnName ||
          columnName.includes("\0") ||
          (!field && columns.some(({ name }) => name.toLowerCase() === columnName.toLowerCase()))
        ) {
          throw new Error(t("invalidValue"));
        }
        const choices = new Map<string, SelectOption>();
        if (withOptions) {
          for (const line of options.split("\n")) {
            const [raw, rawLabel] = line.split("|", 2);
            const value = raw?.trim();
            if (!value) continue;
            const label = rawLabel?.trim() || value;
            const color = field?.options.find((option) => option.value === value)?.color;
            choices.set(value, { value, label, ...(color ? { color } : {}) });
          }
        }
        await onSave(columnName, kind, hidden, [...choices.values()]);
      }}
    >
      {field ? (
        <p className="field-name">{field.name}</p>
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
        <div className="form-field">
          <label htmlFor={id + "-options"}>{t("options")}</label>
          <textarea
            id={id + "-options"}
            rows={4}
            value={options}
            onChange={(event) => setOptions(event.target.value)}
          />
        </div>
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
