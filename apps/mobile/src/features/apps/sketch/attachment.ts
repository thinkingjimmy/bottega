/**
 * [INPUT]: Expo file storage, the active composer draft and an exported drawing.
 * [OUTPUT]: Reads and writes owned sketch PNGs and publishes them to one native draft.
 * [POS]: Preserves editable bytes through the existing image upload and cleanup paths.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Directory, File, Paths } from "expo-file-system";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts/chatAttachment";
import { isSketchName } from "@t3tools/shared/bottega/sketch";
import { estimateBase64ByteSize } from "../../../lib/base64";
import {
  COMPOSER_ATTACHMENT_DIRECTORY,
  resolveOwnedComposerAttachmentFileUri,
} from "../../../lib/composerAttachmentFiles";
import type { DraftComposerImageAttachment } from "../../../lib/composerImages";
import { uuidv4 } from "../../../lib/uuid";

export async function readSketchImage(attachment: DraftComposerImageAttachment) {
  if (attachment.fileUri)
    return new File(
      resolveOwnedComposerAttachmentFileUri(attachment.fileUri, Paths.document.uri) ??
        attachment.fileUri,
    ).base64();
  if (attachment.dataUrl?.startsWith("data:image/png;base64,")) return attachment.dataUrl.slice(22);
  throw new Error("SKETCH_SOURCE_MISSING");
}

export async function readQueuedSketch(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("SKETCH_SOURCE_MISSING");
  const blob = await response.blob();
  if (blob.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) throw new Error("SKETCH_IMAGE_TOO_LARGE");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]!);
    reader.onerror = () => reject(new Error("SKETCH_SOURCE_MISSING"));
    reader.readAsDataURL(blob);
  });
}

export async function writeSketchImage(
  name: string,
  base64: string,
): Promise<DraftComposerImageAttachment> {
  const sizeBytes = estimateBase64ByteSize(base64);
  if (!isSketchName(name) || sizeBytes <= 0 || sizeBytes > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES)
    throw new Error("SKETCH_IMAGE_TOO_LARGE");
  const directory = new Directory(Paths.document, COMPOSER_ATTACHMENT_DIRECTORY);
  directory.create({ idempotent: true, intermediates: true });
  const id = uuidv4();
  const file = new File(directory, id + "-" + name);
  try {
    file.create();
    await file.write(base64, { encoding: "base64" });
    return {
      id,
      name,
      type: "image",
      mimeType: "image/png",
      sizeBytes,
      previewUri: file.uri,
      fileUri: file.uri,
      editableSketch: true,
    };
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
}
