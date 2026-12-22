/**
 * [INPUT]: Attachment metadata arrays, durations, and byte sizes.
 * [OUTPUT]: Cover selection helpers (image/video before leading audio, audio fallback) and media display formatters.
 * [POS]: Shared across Table, Gallery, Kanban, RowDetails, and Lightbox.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Attachment } from "../../core/model/base-values";

export function isImageAttachment(attachment: Pick<Attachment, "type">): boolean {
  return attachment.type.trim().toLowerCase().startsWith("image/");
}

export function isVideoAttachment(attachment: Pick<Attachment, "type">): boolean {
  return attachment.type.trim().toLowerCase().startsWith("video/");
}

export function isAudioAttachment(attachment: Pick<Attachment, "type">): boolean {
  return attachment.type.trim().toLowerCase().startsWith("audio/");
}

export function pickCoverAttachmentIndex(attachments: readonly Attachment[]): number {
  const visualIndex = attachments.findIndex(
    (item) => isImageAttachment(item) || isVideoAttachment(item),
  );
  if (visualIndex >= 0) return visualIndex;
  return attachments.findIndex((item) => isAudioAttachment(item));
}

export function formatDuration(seconds: number | undefined): string | undefined {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;
  const paddedSeconds = String(remainingSeconds).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
  }
  return `${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
