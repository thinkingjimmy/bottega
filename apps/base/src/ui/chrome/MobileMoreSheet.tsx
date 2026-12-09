/**
 * [INPUT]: The active Base table, native pin state, table action callbacks, and open state.
 * [OUTPUT]: A narrow bottom sheet consolidating table description, navigation pin, table switching, and table actions.
 * [POS]: Opened from the single mobile top bar's More button on both native mobile and mobile web.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Download, Pencil, Pin, PinOff, Sigma, Table2, Trash2, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/overlays/dialog";
import type { BaseTable } from "../../data/catalog";
import type { BasePinState } from "../../data/sdk";
import { useBaseText } from "../i18n/translate";
import type { TableActionMenuProps } from "./TableHeader";

export function MobileMoreSheet({
  open,
  onOpenChange,
  table,
  pin,
  onTogglePin,
  onSwitchTable,
  canWrite,
  writable,
  exporting,
  exportCsv,
  importCsv,
  showStats,
  changeStructure,
}: TableActionMenuProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: BaseTable;
  pin?: BasePinState | undefined;
  onTogglePin?: (() => void) | undefined;
  onSwitchTable?: (() => void) | undefined;
}) {
  const t = useBaseText();

  function run(action: () => void) {
    onOpenChange(false);
    action();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="base-dialog mobile-sheet"
        sheetOnNarrow
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{table.name}</DialogTitle>
        </DialogHeader>

        {table.description ? (
          <div className="mobile-sheet-note">
            <p className="mobile-sheet-note-title">{t("tableDescription")}</p>
            <p className="mobile-sheet-note-body">{table.description}</p>
          </div>
        ) : null}

        <div className="mobile-sheet-list">
          {pin?.canToggle && onTogglePin ? (
            <button type="button" className="mobile-sheet-row" onClick={() => run(onTogglePin)}>
              {pin.pinned ? <PinOff size={16} aria-hidden /> : <Pin size={16} aria-hidden />}
              <span>{pin.pinned ? t("removeFromNavigation") : t("addToNavigation")}</span>
            </button>
          ) : null}

          {onSwitchTable ? (
            <button type="button" className="mobile-sheet-row" onClick={() => run(onSwitchTable)}>
              <Table2 size={16} aria-hidden />
              <span>{t("switchTable")}</span>
            </button>
          ) : null}

          {(pin?.canToggle && onTogglePin) || onSwitchTable ? (
            <div className="mobile-sheet-sep" role="separator" />
          ) : null}

          <button type="button" className="mobile-sheet-row" onClick={() => run(showStats)}>
            <Sigma size={16} aria-hidden />
            <span>{t("columnStats")}</span>
          </button>

          {canWrite ? (
            <button
              type="button"
              className="mobile-sheet-row"
              disabled={!writable}
              onClick={() => run(() => changeStructure("renameTable"))}
            >
              <Pencil size={16} aria-hidden />
              <span>{t("renameTable")}</span>
            </button>
          ) : null}

          {canWrite ? (
            <button type="button" className="mobile-sheet-row" onClick={() => run(importCsv)}>
              <Upload size={16} aria-hidden />
              <span>{t("importCsv")}</span>
            </button>
          ) : null}

          <button
            type="button"
            className="mobile-sheet-row"
            disabled={exporting}
            onClick={() => run(exportCsv)}
          >
            <Download size={16} aria-hidden />
            <span>{t("exportCsv")}</span>
          </button>

          {canWrite ? (
            <>
              <div className="mobile-sheet-sep" role="separator" />
              <button
                type="button"
                className="mobile-sheet-row"
                data-destructive=""
                disabled={!writable}
                onClick={() => run(() => changeStructure("deleteTable"))}
              >
                <Trash2 size={16} aria-hidden />
                <span>{t("deleteTable")}</span>
              </button>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
