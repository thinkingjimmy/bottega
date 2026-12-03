/**
 * [INPUT]: The Base dialog, button, and loading indicator.
 * [OUTPUT]: A destructive confirmation that starts with focus on Cancel.
 * [POS]: Adapted from the legacy AppDialog confirmation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef } from "react";
import { Button } from "../controls/button";
import { Spinner } from "../feedback/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog";
import { useBaseText } from "../../ui/i18n/translate";

export function ConfirmationDialog({
  title,
  description,
  confirmLabel,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  error: string | undefined;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useBaseText();
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="feedback error">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button ref={cancel} type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy ? <Spinner /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
