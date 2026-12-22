/**
 * [INPUT]: A Base attachment and the host App SDK downloadAttachment capability.
 * [OUTPUT]: Unified attachment download invocation and explicit feedback mapping for every host status.
 * [POS]: Shared by Lightbox and media views so Web, Desktop, and Mobile never navigate the sandbox iframe or use cross-origin anchor downloads.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Attachment } from "../../core/model/base-values";
import type { AttachmentDownloadStatus } from "../../data/sdk";
import { hostSdk } from "./hostMedia";

export type DownloadFeedbackKey =
  | "downloadStarted"
  | "downloadDismissed"
  | "downloadCancelled"
  | "downloadUnauthorized"
  | "downloadNotFound"
  | "downloadUnavailable"
  | "downloadFailed";

export type AttachmentDownloadFeedback = {
  readonly status: AttachmentDownloadStatus;
  readonly kind: "info" | "error";
  readonly messageKey: DownloadFeedbackKey;
};

const statusFeedback: Readonly<Record<AttachmentDownloadStatus, AttachmentDownloadFeedback>> = {
  started: { status: "started", kind: "info", messageKey: "downloadStarted" },
  dismissed: { status: "dismissed", kind: "info", messageKey: "downloadDismissed" },
  cancelled: { status: "cancelled", kind: "info", messageKey: "downloadCancelled" },
  unauthorized: { status: "unauthorized", kind: "error", messageKey: "downloadUnauthorized" },
  not_found: { status: "not_found", kind: "error", messageKey: "downloadNotFound" },
  unavailable: { status: "unavailable", kind: "error", messageKey: "downloadUnavailable" },
  failed: { status: "failed", kind: "error", messageKey: "downloadFailed" },
};

function isDownloadStatus(value: unknown): value is AttachmentDownloadStatus {
  return typeof value === "string" && Object.hasOwn(statusFeedback, value);
}

function statusFromError(cause: unknown): AttachmentDownloadStatus {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    const code = (cause as { code?: unknown }).code;
    if (code === "unauthorized") return "unauthorized";
    if (code === "not_found") return "not_found";
    if (code === "host_unavailable" || code === "unavailable") return "unavailable";
  }
  return "failed";
}

export async function downloadAttachment(
  attachment: Pick<Attachment, "id" | "name" | "type">,
): Promise<AttachmentDownloadFeedback> {
  const downloader = hostSdk()?.ui?.downloadAttachment;
  if (!downloader) {
    return statusFeedback.unavailable;
  }
  try {
    const result = await downloader({
      id: attachment.id,
      name: attachment.name,
      mimeType: attachment.type,
    });
    const status = isDownloadStatus(result?.status) ? result.status : "failed";
    return statusFeedback[status];
  } catch (cause) {
    return statusFeedback[statusFromError(cause)];
  }
}
