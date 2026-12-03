/**
 * [INPUT]: Base column projections, a record, and the host mutation callback.
 * [OUTPUT]: A persistent row draft with optional typed lane defaults and read-only record details.
 * [POS]: Shared among all Base views, including edits while the data refreshes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import {
  isBinaryCell,
  type BaseColumn,
  type BaseRow,
  type SqlField,
  type SqlRow,
  baseCellText,
} from "../../core/model/base-values";
import { Button } from "../../components/controls/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/overlays/dialog";
import { FormDialog } from "./FormDialog";
import { CellField, encodeDraft, type Draft } from "./CellFields";
import { useBaseText } from "../i18n/translate";

export function RowDetails({
  row,
  columns,
  onClose,
}: {
  row: BaseRow;
  columns: BaseColumn[];
  onClose: () => void;
}) {
  const t = useBaseText();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="base-dialog" sheetOnNarrow aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("recordDetails")}</DialogTitle>
        </DialogHeader>
        <dl className="record-fields">
          {columns
            .filter((column) => !column.hidden)
            .map((column) => (
              <div key={column.id}>
                <dt>{column.name}</dt>
                <dd>{baseCellText(column, row.values[column.id]) || "–"}</dd>
              </div>
            ))}
        </dl>
        <DialogFooter>
          <Button onClick={onClose}>{t("close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RowEditor({
  row,
  columns,
  single,
  seed,
  onSave,
  onClose,
}: {
  row?: BaseRow | undefined;
  columns: BaseColumn[];
  single?: BaseColumn | undefined;
  seed?: SqlField | undefined;
  onSave: (values: SqlRow) => Promise<void>;
  onClose: () => void;
}) {
  const t = useBaseText();
  const [values, setValues] = useState<Record<string, Draft>>({});
  const fields = (single ? [single] : columns)
    .filter((column) => row || !column.generated)
    .map((column) => {
      const storage =
        seed?.column === column.id
          ? seed.storage
          : row?.snapshot.find(({ column: id }) => id === column.id)?.storage;
      const binary = isBinaryCell(column, storage);
      return { column: binary ? { ...column, type: "text" as const } : column, binary };
    });
  return (
    <FormDialog
      title={single ? t("editCell", { column: single.name }) : row ? t("editRow") : t("addRow")}
      onClose={onClose}
      onSave={async () => {
        const saved: Array<[string, SqlRow[string]]> = [];
        for (const { column } of fields) {
          const draft = values[column.id];
          if (draft && !column.generated)
            saved.push([column.id, await encodeDraft(column, draft, t("invalidValue"))]);
        }
        await onSave(Object.fromEntries(saved));
      }}
    >
      {fields.map(({ column, binary }) => (
        <CellField
          key={column.id}
          column={column}
          binary={binary}
          value={
            Object.hasOwn(values, column.id)
              ? values[column.id]!
              : {
                  value: seed?.column === column.id ? seed.value : (row?.values[column.id] ?? null),
                }
          }
          onChange={(draft) => setValues((current) => ({ ...current, [column.id]: draft }))}
        />
      ))}
    </FormDialog>
  );
}
