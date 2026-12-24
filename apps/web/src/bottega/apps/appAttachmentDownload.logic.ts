/**
 * [INPUT]: A host-built signed attachment download URL, attachment metadata, and parent document context.
 * [OUTPUT]: Safe parent-window attachment fetch and Blob download trigger for Web and Desktop.
 * [POS]: Preserves actual GET HTTP status for 401 renewal while preventing sandboxed App iframes from navigating.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppAttachmentDownloadStatus } from "@t3tools/contracts/bottega";

const OBJECT_URL_REVOKE_MS = 60_000;

function isAbortError(cause: unknown, signal: AbortSignal | undefined): boolean {
  return (
    Boolean(signal?.aborted) ||
    (cause instanceof Error && cause.name === "AbortError") ||
    (typeof DOMException !== "undefined" &&
      cause instanceof DOMException &&
      cause.name === "AbortError")
  );
}

function splitDispositionParams(header: string): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;
  for (const ch of header) {
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (inQuotes && ch === "\\") {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (ch === ";" && !inQuotes) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function parseContentDispositionFilename(header: string | null): string | undefined {
  if (!header) return undefined;
  let rfc5987Name: string | undefined;
  let plainName: string | undefined;

  for (const segment of splitDispositionParams(header).slice(1)) {
    const eq = segment.indexOf("=");
    if (eq === -1) continue;
    const key = segment.slice(0, eq).trim().toLowerCase();
    const rawValue = segment.slice(eq + 1).trim();

    if (key === "filename*") {
      const match = /^utf-8'[^']*'(.*)$/i.exec(rawValue);
      if (match?.[1]) {
        try {
          const decoded = decodeURIComponent(match[1]).trim();
          if (decoded) rfc5987Name = decoded;
        } catch {
          // Ignore malformed percent-encoding and fall back to plain filename.
        }
      }
    } else if (key === "filename" && plainName === undefined) {
      const unquoted =
        rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2
          ? rawValue.slice(1, -1).replace(/\\(.)/g, "$1")
          : rawValue;
      const trimmed = unquoted.trim();
      if (trimmed) plainName = trimmed;
    }
  }

  return rfc5987Name ?? plainName;
}

/**
 * Triggers a same-origin Blob download from the parent document so neither the host page nor the
 * sandboxed App iframe navigates, and Electron's `will-navigate` external-browser hook is avoided.
 */
function triggerBlobDownload(blob: Blob, filename: string, doc: Document | undefined): boolean {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc?.body) return false;
  const urlApi = targetDoc.defaultView?.URL ?? URL;

  const objectUrl = urlApi.createObjectURL(blob);
  const link = targetDoc.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.rel = "noopener noreferrer";
  link.style.display = "none";

  try {
    targetDoc.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => urlApi.revokeObjectURL(objectUrl), OBJECT_URL_REVOKE_MS);
    return true;
  } catch {
    link.remove();
    urlApi.revokeObjectURL(objectUrl);
    return false;
  }
}

export async function downloadAppAttachmentInBrowser(input: {
  readonly url: string;
  readonly name: string;
  readonly id?: string | undefined;
  readonly document?: Document | undefined;
  readonly fetch?: typeof globalThis.fetch | undefined;
  readonly triggerDownload?:
    | ((blob: Blob, filename: string) => boolean | void | Promise<boolean | void>)
    | undefined;
  readonly signal?: AbortSignal | undefined;
}): Promise<AppAttachmentDownloadStatus> {
  if (input.signal?.aborted) return "cancelled";

  const fetchImpl = input.fetch ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetchImpl(input.url, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      ...(input.signal ? { signal: input.signal } : {}),
    });
  } catch (cause) {
    return isAbortError(cause, input.signal) ? "cancelled" : "failed";
  }

  if (input.signal?.aborted) return "cancelled";
  if (response.status === 401) return "unauthorized";
  if (response.status === 404) return "not_found";
  if (!response.ok) return "failed";

  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (cause) {
    return isAbortError(cause, input.signal) ? "cancelled" : "failed";
  }

  if (input.signal?.aborted) return "cancelled";
  const filename =
    parseContentDispositionFilename(response.headers.get("content-disposition")) ??
    (input.name.trim() || input.id || "attachment");

  try {
    const started = input.triggerDownload
      ? await input.triggerDownload(blob, filename)
      : triggerBlobDownload(blob, filename, input.document);
    if (input.signal?.aborted) return "cancelled";
    return started === false ? "failed" : "started";
  } catch (cause) {
    return isAbortError(cause, input.signal) ? "cancelled" : "failed";
  }
}
