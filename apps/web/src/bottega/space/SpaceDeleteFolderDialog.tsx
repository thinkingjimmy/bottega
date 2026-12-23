/**
 * [INPUT]: Folder to delete, folder index, Space items, project label, and completion callback.
 * [OUTPUT]: Minimal native bare-footer AlertDialog (locked Option A) confirming non-destructive folder removal.
 * [POS]: Safety confirmation dialog invoked from subfolder cards and subfolder hero ••• menus.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import type { SpaceFolderDeleteResult } from "@t3tools/contracts/bottega";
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
import { runAppCommand } from "../apps/appRpc";
import type { SpaceItem } from "./spaceFeed.logic";
import { deleteSpaceFolder } from "./spaceFolderRpc";
import {
  countFolderDirectContents,
  getFolderById,
  type ScopedSpaceFolder,
  type SpaceFolderIndex,
} from "./spaceFolders.logic";

export function SpaceDeleteFolderDialog({
  folder,
  folderIndex,
  items,
  projectLabel,
  onClose,
  onDeleted,
}: {
  readonly folder: ScopedSpaceFolder;
  readonly folderIndex: SpaceFolderIndex;
  readonly items: ReadonlyArray<SpaceItem>;
  readonly projectLabel: string;
  readonly onClose: () => void;
  readonly onDeleted?: (result: SpaceFolderDeleteResult) => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { itemCount, subfolderCount } = countFolderDirectContents(
    folderIndex,
    items,
    folder.environmentId,
    folder.id,
  );
  const isEmpty = itemCount === 0 && subfolderCount === 0;
  const parentFolder = folder.parentId
    ? getFolderById(folderIndex, folder.environmentId, folder.parentId)
    : null;
  const targetLabel = parentFolder
    ? gt`"${{ name: parentFolder.name }}"`
    : gt`${{ project: projectLabel }} (Top level)`;

  const countSummaryParts: string[] = [];
  if (itemCount > 0) {
    countSummaryParts.push(
      gt`${plural(
        { count: itemCount },
        {
          one: part`${{ count: itemCount }} creation`,
          other: part`${{ count: itemCount }} creations`,
        },
      )}`,
    );
  }
  if (subfolderCount > 0) {
    countSummaryParts.push(
      gt`${plural(
        { count: subfolderCount },
        {
          one: part`${{ count: subfolderCount }} subfolder`,
          other: part`${{ count: subfolderCount }} subfolders`,
        },
      )}`,
    );
  }

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await runAppCommand(registry, deleteSpaceFolder, {
        environmentId: folder.environmentId,
        input: { id: folder.id },
      });
      toastManager.add({
        type: "info",
        title: isEmpty
          ? gt`Deleted folder "${{ name: folder.name }}".`
          : gt`Removed "${{ name: folder.name }}". Contents safely moved to ${{ target: targetLabel }}.`,
      });
      onDeleted?.(result);
      onClose();
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not delete folder "${{ name: folder.name }}".`,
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
          <AlertDialogTitle>
            {isEmpty
              ? gt`Delete empty folder "${{ name: folder.name }}"?`
              : gt`Delete folder "${{ name: folder.name }}"?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isEmpty ? (
              <T>This empty folder will be removed.</T>
            ) : (
              gt`Nothing inside will be deleted. Its contents will move back to ${{ target: targetLabel }}.`
            )}
          </AlertDialogDescription>
          {!isEmpty ? (
            <div className="space-y-1 text-xs text-muted-foreground">
              {countSummaryParts.length > 0 ? (
                <p className="tabular-nums">{countSummaryParts.join(" · ")}</p>
              ) : null}
              <p>
                <T>Only this folder group is removed.</T>
              </p>
            </div>
          ) : null}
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
            {isEmpty ? <T>Delete folder</T> : <T>Delete folder only</T>}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
