/**
 * [INPUT]: The selected Base table and a record, field, or view action.
 * [OUTPUT]: Record details, editors with optional lane defaults, grouping setup, and write confirmations.
 * [POS]: Keeps workbench drafts mounted during database refreshes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { ConfirmationDialog } from "../../components/overlays/app-dialog";
import type { BaseColumn, BaseRow, SqlField, SqlRow } from "../../core/model/base-values";
import type { View, ViewKind } from "../../core/model/views";
import type { UpdateFieldKinds } from "../../data/attachments";
import type { BaseTable } from "../../data/catalog";
import { addColumn, deleteView, insertRow, saveField, saveView } from "../../data/mutations";
import { addBoardGroupColumn } from "../../data/schema/structure";
import { FieldEditor } from "./FieldEditor";
import { RowDetails, RowEditor } from "./RowEditor";
import { ViewEditor } from "./ViewEditor";
import { useBaseText, useWriteErrorText } from "../i18n/translate";

export type Editing =
  | { kind: "row"; row?: BaseRow; column?: BaseColumn | undefined; seed?: SqlField }
  | { kind: "field"; field?: BaseColumn; groupView?: Extract<View, { kind: "kanban" }> }
  | { kind: "view"; view?: View; viewKind?: ViewKind }
  | { kind: "delete-row"; row: BaseRow }
  | { kind: "delete-view"; view: View };

export function WorkspaceDialog({
  editing,
  table,
  refresh,
  close,
  update,
  remove,
  choose,
  writable,
  canWrite,
}: {
  editing: Editing;
  table: BaseTable;
  refresh: (metadata?: boolean) => Promise<number>;
  close: () => void;
  update: (row: BaseRow, patch: SqlRow, fieldKinds?: UpdateFieldKinds) => Promise<void>;
  remove: (row: BaseRow) => Promise<void>;
  choose: (id: string) => void;
  writable: boolean;
  canWrite: boolean;
}) {
  const t = useBaseText();
  const writeErrorText = useWriteErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const requireWrite = (allowed: boolean) => {
    if (!allowed) throw new Error(t("readOnly"));
  };
  switch (editing.kind) {
    case "row":
      if (editing.row && (!writable || !editing.row.key)) {
        return <RowDetails row={editing.row} columns={table.columns} onClose={close} />;
      }
      return (
        <RowEditor
          columns={table.columns}
          row={editing.row}
          single={editing.column}
          seed={editing.seed}
          onClose={close}
          onSave={async (values, fieldKinds) => {
            requireWrite(writable);
            if (editing.row) return update(editing.row, values, fieldKinds);
            const seed = editing.seed;
            const seeded = seed && !Object.hasOwn(values, seed.column);
            await insertRow(
              table,
              seeded ? { ...values, [seed.column]: seed.value } : values,
              seed && (seeded || seed.storage === "blob")
                ? { [seed.column]: seed.storage }
                : undefined,
              fieldKinds,
            );
            await refresh();
          }}
        />
      );
    case "field":
      return (
        <FieldEditor
          field={editing.field}
          initialKind={editing.groupView ? "select" : undefined}
          columns={table.columns}
          onClose={close}
          onSave={async (name, type, hidden, options, label) => {
            requireWrite(writable);
            if (editing.groupView)
              await addBoardGroupColumn(table.name, editing.groupView.id, name, options);
            else if (editing.field)
              await saveField(table, {
                id: editing.field.id,
                type,
                hidden,
                options,
                ...(label !== undefined ? { label } : {}),
              });
            else await addColumn(table, name, type, options);
            await refresh(true);
          }}
        />
      );
    case "view":
      return (
        <ViewEditor
          table={table}
          view={editing.view}
          initialKind={editing.viewKind}
          onClose={close}
          onSave={async (view) => {
            requireWrite(canWrite);
            const id = await saveView(table, view);
            await refresh(true);
            choose(id);
          }}
        />
      );
    case "delete-row":
    case "delete-view": {
      const row = editing.kind === "delete-row";
      return (
        <ConfirmationDialog
          title={t(row ? "deleteRowTitle" : "deleteViewTitle")}
          description={
            row
              ? t("deleteRowDescription")
              : t("deleteViewDescription", { view: editing.view.name })
          }
          confirmLabel={t(row ? "deleteRow" : "deleteView")}
          busy={busy}
          error={error}
          onCancel={close}
          onConfirm={() => {
            setBusy(true);
            setError(undefined);
            void (async () => {
              if (row) {
                requireWrite(writable);
                await remove(editing.row);
              } else {
                requireWrite(canWrite);
                await deleteView(table, editing.view);
                await refresh(true);
                choose("");
              }
            })().then(close, (cause: unknown) => {
              setError(writeErrorText(cause));
              setBusy(false);
            });
          }}
        />
      );
    }
  }
}
