/**
 * [INPUT]: Anchor href attribute, download attribute presence, document baseURI, frame location href, asset URLs, and bridge messages.
 * [OUTPUT]: resolveFilePreviewExternalLink, appendFilePreviewFrameParam, and file-preview link handshake protocol helpers.
 * [POS]: Shared URL filter and parent-handshake protocol for workspace and attachment HTML file previews.
 * [PROTOCOL]: Update this header when making changes.
 */

export const FILE_PREVIEW_FRAME_PARAM = "t3-file-preview";
export const FILE_PREVIEW_LINKS_READY_METHOD = "t3/notifications/file-preview-links-ready";
export const FILE_PREVIEW_ENABLE_LINKS_METHOD = "t3/file-preview/enable-links";

export function filePreviewEnableLinksMessage() {
  return { jsonrpc: "2.0", method: FILE_PREVIEW_ENABLE_LINKS_METHOD } as const;
}

export function isFilePreviewLinksReady(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>).jsonrpc === "2.0" &&
    (data as Record<string, unknown>).method === FILE_PREVIEW_LINKS_READY_METHOD
  );
}

/**
 * Marks signed `/api/assets/` URLs loaded by `FileDocument` so non-directory inline HTML assets
 * (draft absolute paths, outside-workspace media files, and uploaded HTML attachments) receive the
 * file-preview bridge without altering raw `fetch(url)` source reads or downloads.
 */
export function appendFilePreviewFrameParam(src: string): string {
  const hashIndex = src.indexOf("#");
  const withoutHash = hashIndex === -1 ? src : src.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : src.slice(hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const pathPart = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const isSignedAssetUrl =
    pathPart.startsWith("/api/assets/") || /^https?:\/\/[^/]+\/api\/assets\//i.test(pathPart);
  if (!isSignedAssetUrl) return src;
  const query = queryIndex === -1 ? "" : withoutHash.slice(queryIndex + 1);
  const params = new URLSearchParams(query);
  if (params.has(FILE_PREVIEW_FRAME_PARAM)) return src;
  params.set(FILE_PREVIEW_FRAME_PARAM, "1");
  return `${pathPart}?${params.toString()}${hash}`;
}

export interface FilePreviewLinkCandidate {
  readonly href: string | null;
  readonly download: boolean;
  readonly baseURI: string;
  readonly locationHref: string;
}

/**
 * Resolves a clicked anchor inside a workspace HTML file preview to an external `http(s)` URL.
 * Leaves downloads, `#anchor` fragments, non-`http(s)` schemes, and same-origin sibling document
 * navigations untouched so page interactions and relative workspace links keep working.
 */
export function resolveFilePreviewExternalLink(candidate: FilePreviewLinkCandidate): string | null {
  if (candidate.download || candidate.href === null) return null;
  const trimmedHref = candidate.href.trim();
  if (trimmedHref.length === 0 || trimmedHref.startsWith("#")) return null;

  let target: URL;
  try {
    target = new URL(trimmedHref, candidate.baseURI);
  } catch {
    return null;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return null;

  let current: URL | undefined;
  try {
    current = new URL(candidate.locationHref);
  } catch {
    current = undefined;
  }
  if (
    current !== undefined &&
    (current.protocol === "http:" || current.protocol === "https:") &&
    target.origin === current.origin
  ) {
    return null;
  }
  return target.href;
}
