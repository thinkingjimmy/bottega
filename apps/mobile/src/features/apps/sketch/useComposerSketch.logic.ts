/**
 * [INPUT]: A sketch edit, its live draft owner, and the native draft and file operations.
 * [OUTPUT]: Saves one editable image to its owner or releases the new file if the save fails.
 * [POS]: Save transaction used by the mobile sketch composer.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  type ChatAttachment,
} from "@t3tools/contracts/chatAttachment";
import type { RefObject } from "react";
import {
  removePersistedComposerAttachmentFile,
  type DraftComposerImageAttachment,
} from "../../../lib/composerImages";
import { startComposerDraftOperation } from "../../../state/composerDraftOperations";
import {
  appendComposerDraftAttachments,
  getComposerDraftSnapshot,
  replaceComposerDraftAttachments,
} from "../../../state/use-composer-drafts";
import { writeSketchImage } from "./attachment";

export type SketchSession = {
  key: string;
  read: (() => Promise<string>) | null;
  original?: DraftComposerImageAttachment;
  queuedId?: string;
};
export type SketchComposer = {
  key: string;
  enabled: boolean;
  environmentId: EnvironmentId;
  queued: {
    existingAttachments: readonly ChatAttachment[];
    onRemoveExistingAttachment(id: string): void;
  } | null;
};

export async function saveSketch(
  session: SketchSession,
  active: RefObject<SketchComposer | null>,
  name: string,
  base64: string,
) {
  if (!active.current?.enabled || active.current.key !== session.key)
    throw new Error("SKETCH_OWNER_EXPIRED");
  const operation = startComposerDraftOperation(session.key);
  try {
    const image = await writeSketchImage(name, base64);
    try {
      const owner = active.current;
      if (operation.signal.aborted || !owner?.enabled || owner.key !== session.key)
        throw new Error("SKETCH_OWNER_EXPIRED");
      const files = getComposerDraftSnapshot(owner.key).attachments;
      const { original, queuedId } = session;
      if (original) {
        if (!files.some((item) => item.id === original.id)) throw new Error("SKETCH_OWNER_EXPIRED");
        replaceComposerDraftAttachments(
          owner.key,
          files.map((item) => (item.id === original.id ? image : item)),
        );
      } else {
        const queue = owner.queued?.existingAttachments ?? [];
        if (queuedId && !queue.some((item) => item.id === queuedId))
          throw new Error("SKETCH_OWNER_EXPIRED");
        const available = PROVIDER_SEND_TURN_MAX_ATTACHMENTS - queue.length + (queuedId ? 1 : 0);
        if (appendComposerDraftAttachments(owner.key, [image], { maxAttachments: available }))
          throw new Error("SKETCH_ATTACHMENT_LIMIT");
        if (queuedId) owner.queued?.onRemoveExistingAttachment(queuedId);
      }
    } catch (error) {
      if (image.fileUri) await removePersistedComposerAttachmentFile(image.fileUri);
      throw error;
    }
  } finally {
    operation.finish();
  }
}
