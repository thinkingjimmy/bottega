/**
 * [INPUT]: Isolated App dataset identity, storage/row/grant counts, and completion callbacks.
 * [OUTPUT]: Confirmation AlertDialog that permanently deletes an entire appData database container via appData.delete.
 * [POS]: Whole-dataset deletion dialog shared by Space cards/list rows and SpaceAppDataPage (distinct from Base trashTable).
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppDataId } from "@t3tools/contracts/bottega";
import { T, part, plural, useGT } from "gt-react";
import { useContext, useState } from "react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { appDataDelete, runAppCommand } from "../apps/appRpc";
import { formatAppDataBytes } from "./appDataFormatting.logic";

export function AppDataDeleteDialog({
  environmentId,
  dataId,
  name,
  visibleRowCount,
  sizeBytes,
  authorizedProjectCount,
  onDeleteDataset,
  onClose,
  onDeleted,
}: {
  readonly environmentId: EnvironmentId;
  readonly dataId: AppDataId;
  readonly name: string;
  readonly visibleRowCount: number;
  readonly sizeBytes: number;
  readonly authorizedProjectCount: number;
  readonly onDeleteDataset?:
    | ((environmentId: EnvironmentId, dataId: AppDataId) => Promise<void>)
    | undefined;
  readonly onClose: () => void;
  readonly onDeleted?: () => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rowSummary = gt`${plural(
    { count: visibleRowCount },
    {
      one: part`${{ count: visibleRowCount }} row`,
      other: part`${{ count: visibleRowCount }} rows`,
    },
  )}`;
  const statsSummary = `${rowSummary} · ${formatAppDataBytes(sizeBytes)}`;

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (onDeleteDataset) {
        await onDeleteDataset(environmentId, dataId);
      } else {
        await runAppCommand(registry, appDataDelete, {
          environmentId,
          input: { dataId },
        });
      }
      toastManager.add({
        type: "info",
        title: gt`Deleted dataset "${{ name }}".`,
      });
      onDeleted?.();
      onClose();
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not delete dataset "${{ name }}".`,
      );
    }
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{gt`Delete "${{ name }}"?`}</AlertDialogTitle>
          <AlertDialogDescription>
            <T>
              This permanently deletes this isolated App dataset and all its tables. This cannot be
              undone.
            </T>
          </AlertDialogDescription>
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="tabular-nums">{statsSummary}</p>
            {authorizedProjectCount > 0 ? (
              <p>
                {gt`${plural(
                  { count: authorizedProjectCount },
                  {
                    one: part`Read access for ${{ count: authorizedProjectCount }} authorized project will be revoked immediately.`,
                    other: part`Read access for ${{ count: authorizedProjectCount }} authorized projects will be revoked immediately.`,
                  },
                )}`}
              </p>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-xs text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose
            disabled={submitting}
            render={<Button variant="outline" disabled={submitting} />}
          >
            <T>Cancel</T>
          </AlertDialogClose>
          <Button variant="destructive" disabled={submitting} onClick={() => void handleConfirm()}>
            {submitting ? <Spinner size="sm" /> : null}
            <T>Delete dataset</T>
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
