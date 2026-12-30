import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ENVIRONMENT_NAME_MAX_LENGTH } from "@t3tools/contracts/environment";
import type { ServerConfig } from "@t3tools/contracts/server";
import { sliceCodeUnits } from "@t3tools/shared/String";
import { useRef, useState } from "react";
import { T, useGT } from "gt-react";

import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { useEnvironmentScope } from "~/state/session";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

// bottega: Keep upstream's resolveEnvironmentNameEdit local while environmentIdentity.ts waits on mobile Environments.
function resolveEnvironmentNameEdit({
  text,
  proposedText,
  afterCaret,
}: {
  readonly text: string;
  readonly proposedText: string;
  readonly afterCaret?: number;
}): string {
  const proposedLength = proposedText.trim().length;
  if (proposedLength <= ENVIRONMENT_NAME_MAX_LENGTH || proposedLength <= text.trim().length) {
    return proposedText;
  }
  const added = proposedText.length - text.length;
  let end = text.length;
  while (end > 0 && text[end - 1] === proposedText[end - 1 + added]) end -= 1;
  if (afterCaret !== undefined) {
    end = Math.max(end, text.length - afterCaret);
  }
  while (sliceCodeUnits(text, end).length !== end) end += 1;
  let start = 0;
  while (start < end && text[start] === proposedText[start]) start += 1;
  start = sliceCodeUnits(text, start).length;

  const suffix = text.slice(end);
  const leadingSpace = proposedText.length - proposedText.trimStart().length;
  const kept = sliceCodeUnits(
    proposedText.slice(0, proposedText.length - suffix.length),
    leadingSpace + ENVIRONMENT_NAME_MAX_LENGTH - suffix.trimEnd().length,
  );
  return (kept.length > start ? kept : text.slice(0, start)) + suffix;
}

interface RenameEnvironmentTarget {
  readonly environmentId: EnvironmentId;
  /** The name the server reports, which every device shows. */
  readonly label: string;
  /** Null while this device is not connected to the environment. */
  readonly serverConfig: Pick<ServerConfig, "environment"> | null;
}

// The popup unmounts when closed, so each open starts from the current name.
function RenameEnvironmentForm({
  target,
  onSaveStart,
}: {
  readonly target: RenameEnvironmentTarget;
  readonly onSaveStart: () => () => void;
}) {
  const gt = useGT();
  const { environmentId, serverConfig } = target;
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const blocked =
    serverConfig === null
      ? gt`Connect to this environment to rename it.`
      : serverConfig.environment.capabilities.environmentName !== true
        ? gt`Update Bottega on this environment to rename it.`
        : !canWriteSettings
          ? gt`Your session on this environment cannot change its settings.`
          : null;
  // Follows the live name until edited, so a rename from another device is not undone here.
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? target.label;
  const [saving, setSaving] = useState(false);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const trimmed = name.trim();
  const canSave =
    !saving &&
    blocked === null &&
    trimmed !== target.label &&
    trimmed.length <= ENVIRONMENT_NAME_MAX_LENGTH;

  // An input method's text is provisional until its composition ends, so the limit waits for that.
  const textBeforeComposition = useRef<string | null>(null);
  const changeName = (next: string) => setDraft(next === target.label ? null : next);
  const acceptEdit = (input: HTMLInputElement, text: string) => {
    const proposedText = input.value;
    const afterCaret = proposedText.length - (input.selectionEnd ?? proposedText.length);
    const next = resolveEnvironmentNameEdit({ text, proposedText, afterCaret });
    if (next !== proposedText) {
      const caret = Math.max(0, next.length - afterCaret);
      // Written here because React moves the caret to the end when it corrects the value itself.
      input.value = next;
      input.setSelectionRange(caret, caret);
    }
    changeName(next);
  };

  const save = async () => {
    if (!canSave) return;
    const onDone = onSaveStart();
    setSaving(true);
    // An empty name gives the environment its machine's name. A failure shows its own toast.
    const saved = await new Promise<boolean>((resolve) =>
      updateSettings(
        { environmentName: trimmed },
        { onSaved: () => resolve(true), onFailed: () => resolve(false) },
      ),
    );
    setSaving(false);
    if (saved) onDone();
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Rename environment</T>
        </DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="grid gap-1.5">
          <Label htmlFor="environment-label">
            <T>Name</T>
          </Label>
          <Input
            id="environment-label"
            value={name}
            onChange={(event) => {
              if (textBeforeComposition.current === null) acceptEdit(event.currentTarget, name);
              else changeName(event.currentTarget.value);
            }}
            onCompositionStart={(event) => {
              textBeforeComposition.current = event.currentTarget.value;
            }}
            onCompositionEnd={(event) => {
              const text = textBeforeComposition.current ?? name;
              textBeforeComposition.current = null;
              acceptEdit(event.currentTarget, text);
            }}
            placeholder={gt`Machine name`}
            disabled={saving || blocked !== null}
            autoFocus
          />
          {blocked !== null ? <p className="text-sm text-muted-foreground">{blocked}</p> : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          <T>Cancel</T>
        </DialogClose>
        <Button type="submit" disabled={!canSave}>
          {saving ? gt`Saving…` : gt`Save`}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Renames an environment on its server, so every device shows the new name. */
export function RenameEnvironmentDialog({
  open,
  onOpenChange,
  target,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly target: RenameEnvironmentTarget;
}) {
  const openingRef = useRef(0);
  const handleOpenChange = (nextOpen: boolean) => {
    openingRef.current += 1;
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-md">
        <RenameEnvironmentForm
          target={target}
          onSaveStart={() => {
            const opening = openingRef.current;
            return () => {
              if (openingRef.current === opening) handleOpenChange(false);
            };
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}
