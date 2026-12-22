/**
 * [INPUT]: Base column projections, a record, shared OptionPills/Thumbnail/Lightbox primitives, and the host mutation callback.
 * [OUTPUT]: A persistent row draft with optional typed lane defaults and read-only record details preserving pre-wrap text, colored pills, and clickable media thumbnails.
 * [POS]: Shared among all Base views, including edits while the data refreshes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import {
  attachmentValue,
  isBinaryCell,
  type BaseColumn,
  type BaseRow,
  type SqlField,
  type SqlRow,
  baseCellText,
} from "../../core/model/base-values";
import { Button } from "../../components/controls/button";
import { Thumbnail } from "../../components/feedback/thumbnail";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/overlays/dialog";
import { FormDialog } from "./FormDialog";
import { CellField, encodeDraft, type Draft } from "./CellFields";
import { OptionPills } from "./table/OptionPills";
import { ProjectFileChip } from "../fields/ProjectFileChip";
import type { UpdateFieldKinds } from "../../data/attachments";
import { useBaseText } from "../i18n/translate";
import { MediaLightboxOverlay, useMediaLightbox } from "../media/Lightbox";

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
  const lightbox = useMediaLightbox({ writable: false });
  return (
    <>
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
          <dl className="record-fields record-details-fields">
            {columns
              .filter((column) => !column.hidden)
              .map((column) => {
                const raw = row.values[column.id];
                const storage = row.snapshot.find((part) => part.column === column.id)?.storage;
                const isAttachment = column.type === "attachment" && !isBinaryCell(column, storage);
                const items = isAttachment ? attachmentValue(raw) : [];
                return (
                  <div key={column.id}>
                    <dt>{column.name}</dt>
                    <dd>
                      {column.type === "select" || column.type === "multiselect" ? (
                        <OptionPills column={column} value={raw} emptyFallback="–" />
                      ) : column.type === "file" && !isBinaryCell(column, storage) ? (
                        <ProjectFileChip value={raw} showDirectory emptyFallback="–" />
                      ) : isAttachment ? (
                        items.length ? (
                          <div className="details-attachments">
                            {items.map((item, index) => (
                              <button
                                key={item.id}
                                type="button"
                                className="details-attachment-btn"
                                aria-label={t("previewAttachment", { name: item.name })}
                                onClick={() => lightbox.open({ items, index, canRemove: false })}
                              >
                                <Thumbnail image={item} />
                                <span className="details-attachment-name">{item.name}</span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          "–"
                        )
                      ) : (
                        baseCellText(column, raw) || "–"
                      )}
                    </dd>
                  </div>
                );
              })}
          </dl>
          <DialogFooter>
            <Button onClick={onClose}>{t("close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <MediaLightboxOverlay {...lightbox.overlayProps} />
    </>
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
  onSave: (values: SqlRow, fieldKinds?: UpdateFieldKinds) => Promise<void>;
  onClose: () => void;
}) {
  const t = useBaseText();
  const [values, setValues] = useState<Record<string, Draft>>({});
  // Freeze opening field definitions so a live metadata refresh cannot silently reclassify an open draft.
  const [openingFields] = useState(() => (single ? [single] : columns));
  const fields = openingFields
    .filter((column) => row || !column.generated)
    .map((column) => {
      const storage =
        seed?.column === column.id
          ? seed.storage
          : row?.snapshot.find(({ column: id }) => id === column.id)?.storage;
      const binary = isBinaryCell(column, storage);
      return {
        column: binary ? { ...column, type: "text" as const } : column,
        binary,
        openingKind: (column.type === "attachment" ? "attachment" : "non_attachment") as
          | "attachment"
          | "non_attachment",
      };
    });
  return (
    <FormDialog
      title={single ? t("editCell", { column: single.name }) : row ? t("editRow") : t("addRow")}
      onClose={onClose}
      onSave={async () => {
        const saved: Array<[string, SqlRow[string]]> = [];
        const savedKinds: Array<[string, "attachment" | "non_attachment"]> = [];
        for (const { column, openingKind } of fields) {
          const draft = values[column.id];
          if (draft && !column.generated) {
            saved.push([column.id, await encodeDraft(column, draft, t("invalidValue"))]);
            savedKinds.push([column.id, openingKind]);
          }
        }
        await onSave(Object.fromEntries(saved), Object.fromEntries(savedKinds));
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
