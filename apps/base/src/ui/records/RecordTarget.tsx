/**
 * [INPUT]: A record token from the host, table permissions, and a guarded record update.
 * [OUTPUT]: A stable editing snapshot, read-only detail, or an explicit missing-record dialog.
 * [POS]: Resolves incoming links through the same row editors used by the workbench.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Button } from "../../components/controls/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/overlays/dialog";
import type { BaseRow, SqlRow } from "../../core/model/base-values";
import type { UpdateFieldKinds } from "../../data/attachments";
import type { BaseTable } from "../../data/catalog";
import { useResource } from "../../data/live";
import { findRecord } from "../../data/records/search";
import { RowDetails, RowEditor } from "../editors/RowEditor";
import { useBaseText } from "../i18n/translate";
import { ReadError } from "../views/common";

export function RecordTarget({
  table,
  token,
  writable,
  close,
  update,
}: {
  table: BaseTable | undefined;
  token: string;
  writable: boolean;
  close: () => void;
  update?: (row: BaseRow, patch: SqlRow, fieldKinds?: UpdateFieldKinds) => Promise<void>;
}) {
  const t = useBaseText();
  // Keep the opening snapshot so writes can detect a concurrent edit.
  const result = useResource(JSON.stringify([table?.name, token]), 0, () =>
    table ? findRecord(table, token) : Promise.resolve(null),
  );
  const row = result?.data;
  if (table && row)
    return writable && update ? (
      <RowEditor
        key={row.id}
        columns={table.columns}
        row={row}
        onClose={close}
        onSave={(values, fieldKinds) => update(row, values, fieldKinds)}
      />
    ) : (
      <RowDetails columns={table.columns} row={row} onClose={close} />
    );
  return (
    <Dialog
      open
      onOpenChange={(shown) => {
        if (!shown) close();
      }}
    >
      <DialogContent sheetOnNarrow className="base-dialog" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("recordDetails")}</DialogTitle>
        </DialogHeader>
        {result?.error ? (
          <ReadError error={result.error} />
        ) : (
          <p role="status">{t(result ? "recordNotFound" : "loadingShort")}</p>
        )}
        <DialogFooter>
          <Button type="button" onClick={close}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
