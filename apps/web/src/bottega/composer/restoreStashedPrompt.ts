/**
 * [INPUT]: A stashed prompt, its source files, and the destination composer's environment.
 * [OUTPUT]: A claimed prompt with verified file IDs that the destination can persist.
 * [POS]: Transfers a stash between computers before handing it to the web composer.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PersistedComposerFileAttachment } from "@t3tools/contracts/bottega";
import { type M, msg, useMessages } from "gt-react";
import { toastManager } from "~/components/ui/toast";
import {
  awaitAttachmentUploads,
  clearUploadState,
  readAttachmentUpload,
  releaseAttachmentUpload,
  releasePersistedAttachmentUpload,
  startAttachmentUpload,
  verifyStashedAttachmentUpload,
} from "~/lib/attachmentUploadQueue";
import { randomUUID } from "~/lib/utils";
import { readVoiceRecording } from "~/lib/voiceRecordingStore";
import type { PromptStashEntry } from "~/promptStashStore";
import { takeConnectedStashEntry } from "./connectedPromptStash";
import { useDownloadComposerAttachment } from "./downloadComposerAttachment";

type PreparedFile =
  | { status: "verified"; copy?: PersistedComposerFileAttachment }
  | { status: "missing" }
  | { status: "failed"; reason: string };

export function useTakeStashedPrompt(environmentId: EnvironmentId) {
  const m = useMessages();
  const download = useDownloadComposerAttachment();
  return (entry: PromptStashEntry, canRestore: () => boolean) =>
    takeStashedPrompt(entry, environmentId, download, canRestore, m);
}

async function takeStashedPrompt(
  entry: PromptStashEntry,
  environmentId: EnvironmentId,
  download: ReturnType<typeof useDownloadComposerAttachment>,
  canRestore: () => boolean,
  m: M,
) {
  async function prepare(file: PersistedComposerFileAttachment): Promise<PreparedFile> {
    if (file.environmentId === environmentId) {
      const verification = await verifyStashedAttachmentUpload(file);
      return verification.status === "failed"
        ? {
            status: "failed",
            reason: m(
              msg("Uploaded file could not be verified. Retry when the server reconnects."),
            ),
          }
        : verification;
    }
    const result = await download(file.environmentId, file);
    if (result.status !== "verified") return result;
    // The source file may still own a ready upload in this browser's queue.
    const id = randomUUID();
    startAttachmentUpload({
      environmentId,
      image: {
        type: "file",
        id,
        file: result.file,
        name: file.name,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      },
    });
    await awaitAttachmentUploads([id]);
    const receipt = readAttachmentUpload(id);
    if (receipt?.status !== "ready") {
      releaseAttachmentUpload(id);
      return {
        status: "failed",
        reason:
          receipt?.status === "failed"
            ? receipt.reason
            : m(msg("This connection cannot upload attachments.")),
      };
    }
    clearUploadState(id);
    return {
      status: "verified",
      copy: { ...file, environmentId, attachmentId: receipt.attachmentId },
    };
  }

  const files = entry.files ?? [];
  if (
    files.some(
      (file) => file.environmentId !== environmentId && file.environmentId !== entry.sharingWith,
    )
  ) {
    toastManager.add({
      type: "error",
      title: m(msg("Stashed files belong to another environment")),
      description: m(msg("Restore this prompt in the environment that received its files.")),
    });
    return null;
  }
  const prepared = await Promise.all(files.map(prepare));
  const copies = new Map(
    prepared.flatMap((result) =>
      result.status === "verified" && result.copy ? [[result.copy.id, result.copy] as const] : [],
    ),
  );
  try {
    const missingFiles: PersistedComposerFileAttachment[] = [];
    for (const [index, result] of prepared.entries()) {
      const file = files[index]!;
      if (result.status === "failed") {
        toastManager.add({
          type: "error",
          title: m(msg`Couldn't bring ${{ name: file.name }} into this message`),
          description: result.reason,
        });
        return null;
      }
      if (result.status === "missing") missingFiles.push(file);
    }
    // A voice recording outlives its pending upload; it restores as bytes that upload again.
    const recoveredRecordings = await Promise.all(missingFiles.map(readVoiceRecording));
    const recoveredFiles = new Map(
      missingFiles.flatMap((file, index) => {
        const recording = recoveredRecordings[index];
        return recording ? [[file.attachmentId, recording] as const] : [];
      }),
    );
    const expiredAttachmentIds = new Set(
      missingFiles
        .filter((file) => !recoveredFiles.has(file.attachmentId))
        .map((file) => file.attachmentId),
    );
    if (!canRestore()) return null;
    const taken = await takeConnectedStashEntry(entry, canRestore);
    if (!taken.entry) return null;
    const restored = taken.entry.files?.map((file) => {
      const copy = copies.get(file.id);
      if (!copy) return file;
      copies.delete(file.id);
      if (taken.durable) releasePersistedAttachmentUpload(file);
      return copy;
    });
    return {
      entry: restored ? { ...taken.entry, files: restored } : taken.entry,
      durable: taken.durable,
      expiredAttachmentIds,
      recoveredFiles,
    };
  } finally {
    // A failed take or thread switch leaves the original stash intact.
    for (const file of copies.values()) releasePersistedAttachmentUpload(file);
  }
}
