/**
 * [INPUT]: Base controls and one asynchronous form action.
 * [OUTPUT]: A shared form dialog that preserves its draft on a failed save.
 * [POS]: Used by the editors and the board's destination picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../components/controls/button";
import { Spinner } from "../../components/feedback/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/overlays/dialog";
import { useBaseText, useWriteErrorText } from "../i18n/translate";

export function FormDialog({
  title,
  description,
  canSave = true,
  submitLabel,
  restoreFocus,
  children,
  onClose,
  onSave,
}: {
  title: string;
  description?: string;
  canSave?: boolean;
  submitLabel?: string;
  restoreFocus?: () => void;
  children: ReactNode;
  onClose: () => void;
  onSave: () => Promise<unknown>;
}) {
  const t = useBaseText();
  const writeErrorText = useWriteErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const errorSummary = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        sheetOnNarrow
        className="base-dialog"
        data-base-form-dialog=""
        showCloseButton={!busy}
        onCloseAutoFocus={
          restoreFocus &&
          ((event) => {
            event.preventDefault();
            restoreFocus();
          })
        }
        {...(description ? {} : { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !canSave) return;
            setBusy(true);
            setError(undefined);
            void onSave().then(onClose, (cause: unknown) => {
              setError(writeErrorText(cause));
              setBusy(false);
            });
          }}
        >
          <fieldset disabled={busy} className="form-fields">
            {children}
          </fieldset>
          {error ? (
            <p ref={errorSummary} role="alert" tabIndex={-1} className="feedback error">
              {error}
            </p>
          ) : null}
          <DialogFooter className="form-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={busy || !canSave}>
              {busy ? <Spinner /> : null}
              {submitLabel ?? t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
