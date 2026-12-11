/**
 * [INPUT]: Current item title, kind label, and async rename handler.
 * [OUTPUT]: Minimal modal dialog for renaming a Base table or Open Artifact.
 * [POS]: Shared by Space cards, Space list rows, sidebar pinned items, and full-page Open Artifact header.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";

export function RenameItemDialog({
  open,
  initialTitle,
  maxLength = 200,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  initialTitle: string;
  maxLength?: number;
  onOpenChange: (open: boolean) => void;
  onConfirm: (nextTitle: string) => Promise<void>;
}) {
  const gt = useGT();
  const [title, setTitle] = useState(initialTitle);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || submitting) return;
    if (trimmed === initialTitle.trim()) {
      onOpenChange(false);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(trimmed);
      setSubmitting(false);
      onOpenChange(false);
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not rename this item.`,
      );
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setTitle(initialTitle);
          setError(null);
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogPopup className="max-w-sm">
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>
              <T>Rename</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-2">
              <Label htmlFor="space-rename-input">
                <T>Name</T>
              </Label>
              <Input
                id="space-rename-input"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={maxLength}
                autoFocus
                disabled={submitting}
              />
              {error ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {error}
                </p>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={title.trim().length === 0 || submitting}>
              <T>Save</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
