/**
 * [INPUT]: A host-built signed App attachment URL, filename/MIME metadata, and an AbortSignal.
 * [OUTPUT]: Mobile HEAD/GET status-preserving attachment download and native share-sheet status mapping.
 * [POS]: Adapts shared mobile attachment cache and sharing helpers for the sandboxed App bridge.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppAttachmentDownloadStatus } from "@t3tools/contracts/bottega";
import type {
  AttachmentPreviewFile,
  downloadAttachmentForPreview,
} from "../../lib/attachmentDownload";

function extractHttpStatus(cause: unknown): number | undefined {
  let current: unknown = cause;
  const seen = new Set<unknown>();
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      status?: unknown;
      statusCode?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (typeof record.status === "number") return record.status;
    if (typeof record.statusCode === "number") return record.statusCode;
    if (typeof record.message === "string") {
      // expo-file-system reports "response has status 401" (iOS) / "response has status: 401" (Android).
      const match = /response has status:?\s*(\d{3})\b/i.exec(record.message);
      if (match?.[1]) return Number.parseInt(match[1], 10);
    }
    current = record.cause;
  }
  return undefined;
}

export async function downloadAndShareAppAttachment(input: {
  readonly url: string;
  readonly attachment: { readonly name: string; readonly mimeType: string };
  readonly signal: AbortSignal;
  readonly fetch?: typeof globalThis.fetch | undefined;
  readonly isSharingAvailable?: (() => Promise<boolean>) | undefined;
  readonly downloadForPreview?: typeof downloadAttachmentForPreview | undefined;
}): Promise<AppAttachmentDownloadStatus> {
  if (input.signal.aborted) return "cancelled";

  const canShare = input.isSharingAvailable
    ? await input.isSharingAvailable()
    : await (await import("expo-sharing")).isAvailableAsync();
  if (input.signal.aborted) return "cancelled";
  if (!canShare) return "unavailable";

  const fetchImpl = input.fetch ?? globalThis.fetch;
  let headResponse: Response;
  try {
    headResponse = await fetchImpl(input.url, {
      method: "HEAD",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: input.signal,
    });
  } catch (cause) {
    if (input.signal.aborted || (cause instanceof Error && cause.name === "AbortError")) {
      return "cancelled";
    }
    return "failed";
  }

  if (input.signal.aborted) return "cancelled";
  if (headResponse.status === 401) return "unauthorized";
  if (headResponse.status === 404) return "not_found";
  if (!headResponse.ok) return "failed";

  const download =
    input.downloadForPreview ??
    (await import("../../lib/attachmentDownload")).downloadAttachmentForPreview;
  let file: AttachmentPreviewFile | null;
  try {
    file = await download({
      url: input.url,
      attachment: input.attachment,
      signal: input.signal,
    });
  } catch (cause) {
    if (input.signal.aborted) return "cancelled";
    const status = extractHttpStatus(cause);
    if (status === 401) return "unauthorized";
    if (status === 404) return "not_found";
    return "failed";
  }

  if (file === null || input.signal.aborted) {
    file?.dispose();
    return "cancelled";
  }

  try {
    await file.share(input.signal);
    return input.signal.aborted ? "cancelled" : "dismissed";
  } catch {
    return input.signal.aborted ? "cancelled" : "failed";
  } finally {
    file.dispose();
  }
}
