/**
 * [INPUT]: Raw project-relative file path strings from Base cells, App SDK requests, or server resolvers.
 * [OUTPUT]: Strict workspace-relative POSIX path validation, normalization, and display filename/directory helpers.
 * [POS]: Dependency-free lexical security boundary shared by Base, contracts, client bridge, and server.
 * [PROTOCOL]: Update this header when making changes.
 */

export const PROJECT_FILE_PATH_MAX_LENGTH = 4096;

export type ProjectFilePathError = "invalid_path" | "outside_workspace";

export type ProjectFilePathResult =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly reason: ProjectFilePathError };

// Reject ASCII control chars (including NUL, CR, LF, TAB) and DEL.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]+:/i;
const WINDOWS_DRIVE_PATTERN = /^[a-zA-Z]:/;
const TRAVERSAL_SEGMENT_PATTERN = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

/**
 * Validates and normalizes a project-relative file path into canonical POSIX form.
 * Rejects absolute paths, drive letters, UNC/network paths, `~` home expansion,
 * `..` traversal segments, URL schemes, NUL/control characters, backslashes,
 * empty or trailing-slash directory paths, and overly long paths.
 */
export function parseProjectFilePath(raw: unknown): ProjectFilePathResult {
  if (typeof raw !== "string") {
    return { ok: false, reason: "invalid_path" };
  }
  if (CONTROL_CHAR_PATTERN.test(raw)) {
    return { ok: false, reason: "invalid_path" };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > PROJECT_FILE_PATH_MAX_LENGTH) {
    return { ok: false, reason: "invalid_path" };
  }
  if (TRAVERSAL_SEGMENT_PATTERN.test(trimmed)) {
    return { ok: false, reason: "outside_workspace" };
  }
  if (
    WINDOWS_DRIVE_PATTERN.test(trimmed) ||
    trimmed.startsWith("\\") ||
    trimmed.startsWith("~\\")
  ) {
    return { ok: false, reason: "outside_workspace" };
  }
  if (trimmed.includes("\\")) {
    return { ok: false, reason: "invalid_path" };
  }

  let normalized = trimmed;
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  if (normalized.length === 0 || normalized === ".") {
    return { ok: false, reason: "invalid_path" };
  }
  if (
    WINDOWS_DRIVE_PATTERN.test(normalized) ||
    normalized.startsWith("/") ||
    normalized === "~" ||
    normalized.startsWith("~/")
  ) {
    return { ok: false, reason: "outside_workspace" };
  }
  if (URL_SCHEME_PATTERN.test(normalized)) {
    return { ok: false, reason: "invalid_path" };
  }
  if (normalized.endsWith("/")) {
    return { ok: false, reason: "invalid_path" };
  }

  const segments = normalized.split("/");
  for (const segment of segments) {
    if (segment === "..") {
      return { ok: false, reason: "outside_workspace" };
    }
    if (segment.length === 0 || segment === ".") {
      return { ok: false, reason: "invalid_path" };
    }
  }

  return { ok: true, path: segments.join("/") };
}

/** Splits a display path into its basename and optional parent directory path. */
export function splitProjectFilePath(raw: string): {
  readonly name: string;
  readonly directory: string;
} {
  const parsed = parseProjectFilePath(raw);
  const path = parsed.ok ? parsed.path : raw.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  const slash = path.lastIndexOf("/");
  if (slash < 0) {
    return { name: path, directory: "" };
  }
  return {
    name: path.slice(slash + 1),
    directory: path.slice(0, slash),
  };
}
