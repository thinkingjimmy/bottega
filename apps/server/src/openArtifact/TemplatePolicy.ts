/**
 * [INPUT]: Raw marketplace cache entries, unpacked template packages or ZIP archives, installed template directories, and the 8 allowed built-in Open Artifact type IDs.
 * [OUTPUT]: Normalized `base` parsing, single-source relative path guards, raw catalog screening, deterministic full-package static scanner, and host metadata sanitization (voiceover fallback & compatible `related` filtering).
 * [POS]: Authoritative Phase 1 policy engine shared by `Templates.ts`, `TemplateSubmissionStore.ts`, `TemplateInstallRequests.ts`, and `Adapter.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Deterministic local ZIP inspection and installed-template directory verification use Node built-ins.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeZlib from "node:zlib";
import {
  OPEN_ARTIFACT_TYPE_IDS,
  isOpenArtifactTypeId,
  type OpenArtifactTemplateCompatibility,
  type OpenArtifactTemplateI18n,
  type OpenArtifactTemplateIncompatibilityReasonCode,
  type OpenArtifactTemplateInputField,
  type OpenArtifactTemplateVoiceoverCapability,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";

export const OFFICIAL_MARKETPLACE_NAME = "open-artifacts";
export const OFFICIAL_MARKETPLACE_REPO = "openartifactsai/open-artifacts-templates";
export const OFFICIAL_MARKETPLACE_SOURCE_LABEL = "Official Open Artifacts Templates";

/** Phase 1 strictly allows only the 8 built-in editors (never `page`). */
export const ALLOWED_TEMPLATE_BASES: ReadonlySet<string> = new Set<string>(OPEN_ARTIFACT_TYPE_IDS);

const OFFICIAL_ENTRY_KEY_RE = /^[a-z0-9][a-z0-9-]{0,63}@open-artifacts$/;
const TEMPLATE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const FORBIDDEN_SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".sh",
  ".bash",
  ".zsh",
  ".ps1",
  ".bat",
  ".cmd",
  ".py",
  ".rb",
  ".wasm",
]);

const MARKUP_OR_STYLE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".html",
  ".htm",
  ".svg",
  ".xhtml",
  ".xml",
  ".css",
  ".scss",
  ".less",
]);

const EMBEDDED_SCRIPT_OR_EXTERNAL_PATTERNS: ReadonlyArray<{
  readonly label: string;
  readonly pattern: RegExp;
}> = [
  { label: "<script> tag", pattern: /<script\b/i },
  { label: "</script> tag", pattern: /<\/script>/i },
  { label: "DCLogic canvas script", pattern: /\bDCLogic\b/ },
  { label: "javascript: URI", pattern: /javascript\s*:/i },
  { label: "inline event handler", pattern: /\bon[a-z]+\s*=/i },
  {
    label: "external HTML/SVG resource link",
    pattern:
      /<(?:link|img|iframe|audio|video|source|object|embed|script|use)\b[^>]*\b(?:href|xlink:href|src)\s*=\s*["']?\s*(?:https?:|\/\/)/i,
  },
  {
    label: "external CSS @import",
    pattern: /@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:|\/\/)/i,
  },
  {
    label: "external CSS url()",
    pattern: /url\(\s*["']?\s*(?:https?:|\/\/)/i,
  },
];

const MAX_PACKAGE_FILES = 2_000;
const MAX_PACKAGE_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_PACKAGE_FILE_BYTES = 16 * 1024 * 1024;

export function normalizeBases(raw: unknown): readonly string[] {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? [trimmed] : [];
  }
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed.length > 0 && !out.includes(trimmed)) {
      out.push(trimmed);
    }
  }
  return out;
}

export function isOfficialMarketplaceEntryKey(entryKey: string): boolean {
  return OFFICIAL_ENTRY_KEY_RE.test(entryKey);
}

export function isValidTemplateSlug(slug: string): boolean {
  return TEMPLATE_SLUG_RE.test(slug);
}

function isSafeRelativePath(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return false;
  if (trimmed.includes("\0") || trimmed.includes("\\")) return false;
  if (trimmed.includes("://") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("//")) return false;
  if (trimmed.includes("?") || trimmed.includes("#")) return false;
  const normalized = trimmed.replace(/^\.\//, "");
  if (normalized.length === 0) return false;
  const segments = normalized.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

/**
 * Phase 1 only accepts relative folder paths inside the official marketplace repository.
 * Rejects `github:` cross-repo refs, external `package` URLs, and path traversals.
 */
export function isSafeRelativeMarketplaceRef(ref: unknown): boolean {
  if (typeof ref === "string") {
    return isSafeRelativePath(ref);
  }
  if (!ref || typeof ref !== "object" || Array.isArray(ref)) return false;
  const record = ref as Record<string, unknown>;
  if ("package" in record || "url" in record || "repo" in record || "github" in record) {
    return false;
  }
  if ("kind" in record) {
    return (
      record.kind === "folder" && typeof record.path === "string" && isSafeRelativePath(record.path)
    );
  }
  if ("source" in record && typeof record.source === "string") {
    return isSafeRelativePath(record.source);
  }
  if ("path" in record && typeof record.path === "string") {
    return isSafeRelativePath(record.path);
  }
  return false;
}

export function isSafeRelativeAssetPath(assetPath: string): boolean {
  return isSafeRelativePath(assetPath);
}

function hasForbiddenScriptExtension(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const baseName = lower.slice(lower.lastIndexOf("/") + 1);
  const dot = baseName.lastIndexOf(".");
  if (dot <= 0) return false;
  return FORBIDDEN_SCRIPT_EXTENSIONS.has(baseName.slice(dot));
}

function isStarterHtmlPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith(".dc.html") ||
    (lower.startsWith("starter/") && (lower.endsWith(".html") || lower.endsWith(".htm")))
  );
}

function shouldScanFileContent(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".dc.html") || lower.startsWith("starter/")) return true;
  const baseName = lower.slice(lower.lastIndexOf("/") + 1);
  const dot = baseName.lastIndexOf(".");
  if (dot <= 0) return false;
  return MARKUP_OR_STYLE_EXTENSIONS.has(baseName.slice(dot));
}

function extractNetworkOrigins(manifest: Readonly<Record<string, unknown>>): readonly string[] {
  const raw =
    manifest.network ??
    (manifest.openArtifacts &&
    typeof manifest.openArtifacts === "object" &&
    !Array.isArray(manifest.openArtifacts)
      ? (manifest.openArtifacts as Record<string, unknown>).network
      : undefined);
  return normalizeBases(raw);
}

function extractCapabilities(manifest: Readonly<Record<string, unknown>>): readonly string[] {
  const raw =
    manifest.capabilities ??
    (manifest.openArtifacts &&
    typeof manifest.openArtifacts === "object" &&
    !Array.isArray(manifest.openArtifacts)
      ? (manifest.openArtifacts as Record<string, unknown>).capabilities
      : undefined);
  return normalizeBases(raw);
}

function hasCustomEntry(manifest: Readonly<Record<string, unknown>>): boolean {
  const entry = manifest.entry;
  if (entry === undefined || entry === null) return false;
  if (typeof entry === "string") return entry.trim().length > 0;
  if (typeof entry === "object" && !Array.isArray(entry)) {
    const record = entry as Record<string, unknown>;
    return Object.values(record).some((value) => {
      if (typeof value === "string") return value.trim().length > 0;
      return value !== undefined && value !== null && value !== false;
    });
  }
  return true;
}

export interface RawMarketplaceEntryForScreening {
  readonly slug: string;
  readonly marketplace?: string | undefined;
  readonly ref?: unknown;
  readonly base?: unknown;
  readonly network?: unknown;
  readonly capabilities?: unknown;
  readonly files?: ReadonlyArray<{ readonly path: string }> | undefined;
}

export type MarketplaceScreeningDecision =
  | {
      readonly includeInCatalog: true;
      readonly includeInQuickstart: true;
      readonly base: OpenArtifactTypeId;
      readonly compatibility: { readonly status: "compatible" };
    }
  | {
      readonly includeInCatalog: true;
      readonly includeInQuickstart: false;
      readonly base: OpenArtifactTypeId;
      readonly compatibility: {
        readonly status: "incompatible";
        readonly reasonCode: OpenArtifactTemplateIncompatibilityReasonCode;
        readonly reasonMessage: string;
      };
    }
  | {
      readonly includeInCatalog: false;
      readonly includeInQuickstart: false;
      readonly base: null;
      readonly compatibility: {
        readonly status: "incompatible";
        readonly reasonCode: OpenArtifactTemplateIncompatibilityReasonCode;
        readonly reasonMessage: string;
      };
    };

/**
 * Screens a raw marketplace cache entry (which still carries `ref` and lockfile `files[].path`).
 * - Entries outside official relative refs, declaring network/capabilities, multi-base, or non-allowed base (e.g. `page`) are excluded from catalog & quickstart.
 * - Single-base entries whose lockfile exposes script files or `.dc.html` starter canvases stay visible in the catalog marked incompatible (install disabled) and are excluded from `quickstart.available`.
 */
export function screenMarketplaceEntry(
  entry: RawMarketplaceEntryForScreening,
): MarketplaceScreeningDecision {
  if (entry.marketplace !== undefined && entry.marketplace !== OFFICIAL_MARKETPLACE_NAME) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "non_official_source",
        reasonMessage: "Only the official Open Artifacts template repository is supported.",
      },
    };
  }
  if (!isValidTemplateSlug(entry.slug)) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "invalid_manifest",
        reasonMessage: "Invalid template slug.",
      },
    };
  }
  if (entry.ref !== undefined && !isSafeRelativeMarketplaceRef(entry.ref)) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "non_relative_ref",
        reasonMessage:
          "Template source must be a relative folder inside the official template repository.",
      },
    };
  }
  if (normalizeBases(entry.network).length > 0) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "declares_network",
        reasonMessage: "Templates declaring external network origins are not allowed.",
      },
    };
  }
  if (normalizeBases(entry.capabilities).length > 0) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "declares_capabilities",
        reasonMessage: "Templates declaring custom runtime capabilities are not allowed.",
      },
    };
  }

  const bases = normalizeBases(entry.base);
  if (bases.length === 0) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "not_a_template",
        reasonMessage: "Package does not declare a built-in template base type.",
      },
    };
  }
  if (bases.length > 1) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "multiple_bases",
        reasonMessage: `Multi-base templates (${bases.join(", ")}) are not supported in Phase 1.`,
      },
    };
  }
  const singleBase = bases[0]!;
  if (!ALLOWED_TEMPLATE_BASES.has(singleBase) || !isOpenArtifactTypeId(singleBase)) {
    return {
      includeInCatalog: false,
      includeInQuickstart: false,
      base: null,
      compatibility: {
        status: "incompatible",
        reasonCode: "unsupported_base",
        reasonMessage: `Base type "${singleBase}" is not one of Bottega's 8 built-in editors.`,
      },
    };
  }

  for (const file of entry.files ?? []) {
    const normalizedPath = file.path.replace(/^\.\//, "");
    if (hasForbiddenScriptExtension(normalizedPath)) {
      return {
        includeInCatalog: true,
        includeInQuickstart: false,
        base: singleBase,
        compatibility: {
          status: "incompatible",
          reasonCode: "package_contains_script_file",
          reasonMessage: `Template package contains an executable script file (${normalizedPath}).`,
        },
      };
    }
    if (isStarterHtmlPath(normalizedPath)) {
      return {
        includeInCatalog: true,
        includeInQuickstart: false,
        base: singleBase,
        compatibility: {
          status: "incompatible",
          reasonCode: "starter_contains_script_or_external_resource",
          reasonMessage: `Template starter includes HTML/canvas files (${normalizedPath}) that may contain embedded scripts or external stylesheets.`,
        },
      };
    }
  }

  return {
    includeInCatalog: true,
    includeInQuickstart: true,
    base: singleBase,
    compatibility: { status: "compatible" },
  };
}

export interface TemplatePackageFile {
  readonly path: string;
  readonly content: Uint8Array | string;
}

export type TemplatePackageScanResult =
  | {
      readonly allowed: true;
      readonly base: OpenArtifactTypeId;
      readonly bases: readonly [OpenArtifactTypeId];
      readonly starterFiles: readonly string[];
      readonly compatibility: { readonly status: "compatible" };
    }
  | {
      readonly allowed: false;
      readonly base: OpenArtifactTypeId | null;
      readonly bases: readonly string[];
      readonly starterFiles: readonly string[];
      readonly reasonCode: OpenArtifactTemplateIncompatibilityReasonCode;
      readonly reasonMessage: string;
      readonly offendingFiles: readonly string[];
      readonly compatibility: Extract<
        OpenArtifactTemplateCompatibility,
        { status: "incompatible" }
      >;
    };

function rejectScan(input: {
  readonly base: OpenArtifactTypeId | null;
  readonly bases: readonly string[];
  readonly starterFiles: readonly string[];
  readonly reasonCode: OpenArtifactTemplateIncompatibilityReasonCode;
  readonly reasonMessage: string;
  readonly offendingFiles?: readonly string[];
}): Extract<TemplatePackageScanResult, { allowed: false }> {
  return {
    allowed: false,
    base: input.base,
    bases: input.bases,
    starterFiles: input.starterFiles,
    reasonCode: input.reasonCode,
    reasonMessage: input.reasonMessage,
    offendingFiles: input.offendingFiles ?? [],
    compatibility: {
      status: "incompatible",
      reasonCode: input.reasonCode,
      reasonMessage: input.reasonMessage,
    },
  };
}

/**
 * Deterministic full-package static audit over an unpacked template manifest and every file in the archive.
 */
export function scanTemplatePackage(input: {
  readonly manifest: unknown;
  readonly files: ReadonlyArray<TemplatePackageFile>;
}): TemplatePackageScanResult {
  const normalizedFiles = input.files.map((file) => ({
    path: file.path.replace(/^\.\//, ""),
    content: file.content,
  }));
  const starterFiles = normalizedFiles
    .map((file) => file.path)
    .filter((filePath) => filePath.startsWith("starter/"))
    .toSorted();

  if (!input.manifest || typeof input.manifest !== "object" || Array.isArray(input.manifest)) {
    return rejectScan({
      base: null,
      bases: [],
      starterFiles,
      reasonCode: "invalid_manifest",
      reasonMessage: "artifact-type.json is missing or not a valid JSON object.",
    });
  }
  const manifest = input.manifest as Record<string, unknown>;
  const bases = normalizeBases(manifest.base);

  if (hasCustomEntry(manifest)) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "has_custom_entry",
      reasonMessage: "Templates declaring custom entry points or start scripts are not allowed.",
    });
  }

  if (
    normalizedFiles.some((file) => {
      const lower = file.path.toLowerCase();
      return lower === "index.html" || lower === "index.htm";
    })
  ) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "not_a_template",
      reasonMessage: "Custom page packages with a root index.html are not allowed as templates.",
      offendingFiles: ["index.html"],
    });
  }

  if (extractNetworkOrigins(manifest).length > 0) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "declares_network",
      reasonMessage: "Templates declaring network origins are not allowed.",
    });
  }

  if (extractCapabilities(manifest).length > 0) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "declares_capabilities",
      reasonMessage: "Templates declaring custom runtime capabilities are not allowed.",
    });
  }

  if (bases.length === 0) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "not_a_template",
      reasonMessage: "Package does not declare a pure template base type.",
    });
  }

  if (bases.length > 1) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "multiple_bases",
      reasonMessage: `Multi-base templates (${bases.join(", ")}) are not supported in Phase 1.`,
    });
  }

  const singleBase = bases[0]!;
  if (!ALLOWED_TEMPLATE_BASES.has(singleBase) || !isOpenArtifactTypeId(singleBase)) {
    return rejectScan({
      base: null,
      bases,
      starterFiles,
      reasonCode: "unsupported_base",
      reasonMessage: `Base type "${singleBase}" is not one of Bottega's 8 built-in editors.`,
    });
  }

  const scriptFiles: string[] = [];
  for (const file of normalizedFiles) {
    if (!isSafeRelativePath(file.path)) {
      return rejectScan({
        base: singleBase,
        bases,
        starterFiles,
        reasonCode: "invalid_manifest",
        reasonMessage: `Package contains an unsafe file path (${file.path}).`,
        offendingFiles: [file.path],
      });
    }
    if (hasForbiddenScriptExtension(file.path)) {
      scriptFiles.push(file.path);
    }
  }
  if (scriptFiles.length > 0) {
    return rejectScan({
      base: singleBase,
      bases,
      starterFiles,
      reasonCode: "package_contains_script_file",
      reasonMessage: `Template package contains executable script file(s): ${scriptFiles.slice(0, 3).join(", ")}.`,
      offendingFiles: scriptFiles,
    });
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const offendingContentFiles: string[] = [];
  const hitReasons: string[] = [];

  for (const file of normalizedFiles) {
    if (!shouldScanFileContent(file.path)) continue;
    const text = typeof file.content === "string" ? file.content : decoder.decode(file.content);
    for (const rule of EMBEDDED_SCRIPT_OR_EXTERNAL_PATTERNS) {
      if (rule.pattern.test(text)) {
        if (!offendingContentFiles.includes(file.path)) {
          offendingContentFiles.push(file.path);
        }
        if (!hitReasons.includes(rule.label)) {
          hitReasons.push(rule.label);
        }
      }
    }
  }

  if (offendingContentFiles.length > 0) {
    return rejectScan({
      base: singleBase,
      bases,
      starterFiles,
      reasonCode: "starter_contains_script_or_external_resource",
      reasonMessage: `Template contains disallowed embedded script or external resource (${hitReasons.join(", ")}) in ${offendingContentFiles.slice(0, 3).join(", ")}.`,
      offendingFiles: offendingContentFiles,
    });
  }

  return {
    allowed: true,
    base: singleBase,
    bases: [singleBase],
    starterFiles,
    compatibility: { status: "compatible" },
  };
}

function shouldSkipArchivePath(rawPath: string): boolean {
  const parts = rawPath.split("/");
  return parts.some(
    (segment) =>
      segment === "__MACOSX" ||
      segment === ".DS_Store" ||
      segment.startsWith("._") ||
      segment === ".git",
  );
}

/**
 * Unpacks a standard ZIP archive (stored or deflate) into normalized relative paths,
 * stripping a single shared top-level package folder when present.
 */
function unpackTypePackageZip(zipBytes: Uint8Array): {
  readonly manifest: unknown;
  readonly files: ReadonlyArray<TemplatePackageFile>;
} {
  const buf = Buffer.from(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  if (buf.length < 22) {
    throw new Error("Package archive is truncated.");
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Package archive is missing end-of-central-directory record.");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_PACKAGE_FILES) {
    throw new Error("Package archive exceeds file count limit.");
  }
  if (centralDirOffset + centralDirSize > buf.length) {
    throw new Error("Package archive central directory is out of bounds.");
  }

  const rawEntries: Array<{ readonly path: string; readonly content: Uint8Array }> = [];
  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("Invalid ZIP central directory entry.");
    }
    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const fileNameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const rawName = buf.subarray(cursor + 46, cursor + 46 + fileNameLen).toString("utf8");
    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (rawName.endsWith("/") || shouldSkipArchivePath(rawName)) continue;
    if (uncompressedSize > MAX_PACKAGE_FILE_BYTES) {
      throw new Error(`Archive entry ${rawName} exceeds single-file size limit.`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_PACKAGE_TOTAL_BYTES) {
      throw new Error("Archive exceeds total uncompressed size limit.");
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header for ${rawName}.`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`Compressed payload out of bounds for ${rawName}.`);
    }
    const compressed = buf.subarray(dataStart, dataEnd);
    let content: Uint8Array;
    if (compressionMethod === 0) {
      content = new Uint8Array(compressed);
    } else if (compressionMethod === 8) {
      content = new Uint8Array(
        NodeZlib.inflateRawSync(compressed, { maxOutputLength: MAX_PACKAGE_FILE_BYTES }),
      );
    } else {
      throw new Error(`Unsupported ZIP compression method ${compressionMethod} for ${rawName}.`);
    }
    rawEntries.push({ path: rawName, content });
  }

  const topSegments = new Set(
    rawEntries.map((entry) => {
      const slash = entry.path.indexOf("/");
      return slash === -1 ? "" : entry.path.slice(0, slash);
    }),
  );
  const stripPrefix =
    topSegments.size === 1 && !topSegments.has("") ? `${[...topSegments][0]}/` : "";

  const files: TemplatePackageFile[] = rawEntries.map((entry) => ({
    path:
      stripPrefix && entry.path.startsWith(stripPrefix)
        ? entry.path.slice(stripPrefix.length)
        : entry.path,
    content: entry.content,
  }));

  const manifestFile = files.find((file) => file.path === "artifact-type.json");
  let manifest: unknown = null;
  if (manifestFile) {
    const text =
      typeof manifestFile.content === "string"
        ? manifestFile.content
        : new TextDecoder("utf-8").decode(manifestFile.content);
    manifest = JSON.parse(text);
  }

  return { manifest, files };
}

export function scanTemplateZipBuffer(zipBytes: Uint8Array): TemplatePackageScanResult {
  try {
    const unpacked = unpackTypePackageZip(zipBytes);
    return scanTemplatePackage(unpacked);
  } catch (error) {
    return rejectScan({
      base: null,
      bases: [],
      starterFiles: [],
      reasonCode: "invalid_manifest",
      reasonMessage:
        error instanceof Error ? error.message : "Could not inspect staged template package.",
    });
  }
}

export async function scanTemplateDirectory(dirPath: string): Promise<TemplatePackageScanResult> {
  try {
    const realRoot = await NodeFSP.realpath(dirPath);
    const files: TemplatePackageFile[] = [];
    let totalBytes = 0;

    async function walk(currentDir: string, relPrefix: string): Promise<void> {
      const entries = await NodeFSP.readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (shouldSkipArchivePath(entry.name)) continue;
        const fullPath = NodePath.join(currentDir, entry.name);
        const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isSymbolicLink()) {
          throw new Error(`Installed template directory must not contain symlinks (${relPath}).`);
        }
        if (entry.isDirectory()) {
          await walk(fullPath, relPath);
          continue;
        }
        if (!entry.isFile()) continue;
        if (files.length >= MAX_PACKAGE_FILES) {
          throw new Error("Installed template directory exceeds file count limit.");
        }
        const stat = await NodeFSP.stat(fullPath);
        if (stat.size > MAX_PACKAGE_FILE_BYTES) {
          throw new Error(`Installed template file ${relPath} exceeds size limit.`);
        }
        totalBytes += stat.size;
        if (totalBytes > MAX_PACKAGE_TOTAL_BYTES) {
          throw new Error("Installed template directory exceeds total size limit.");
        }
        const realFile = await NodeFSP.realpath(fullPath);
        if (!realFile.startsWith(`${realRoot}${NodePath.sep}`)) {
          throw new Error(`Installed template file escapes root (${relPath}).`);
        }
        const content =
          relPath === "artifact-type.json" || shouldScanFileContent(relPath)
            ? new Uint8Array(await NodeFSP.readFile(fullPath))
            : new Uint8Array();
        files.push({ path: relPath, content });
      }
    }

    await walk(realRoot, "");
    const manifestEntry = files.find((file) => file.path === "artifact-type.json");
    const manifest =
      manifestEntry !== undefined
        ? JSON.parse(
            typeof manifestEntry.content === "string"
              ? manifestEntry.content
              : new TextDecoder("utf-8").decode(manifestEntry.content),
          )
        : null;
    return scanTemplatePackage({ manifest, files });
  } catch (error) {
    return rejectScan({
      base: null,
      bases: [],
      starterFiles: [],
      reasonCode: "invalid_manifest",
      reasonMessage:
        error instanceof Error ? error.message : "Could not verify installed template folder.",
    });
  }
}

const SETTINGS_MODELS_EN_RE =
  /Settings\s*(?:→|->|>)\s*Models(?:\s*(?:→|->|>)\s*Media(?:\s*(?:→|->|>)\s*Speech)?)?/gi;
const SETTINGS_MODELS_ZH_RE =
  /设置\s*(?:→|->|>)\s*模型(?:\s*(?:→|->|>)\s*媒体(?:\s*(?:→|->|>)\s*语音)?)?/g;

const VOICE_CAPTIONS_HELP_EN =
  "Voiceover generation is unavailable in this environment; captions-only mode is selected automatically.";
const VOICE_CAPTIONS_HELP_ZH = "当前环境暂无可用语音生成能力，已自动切换为「仅生成字幕」。";

function stripSettingsModelsReference(text: string, zh: boolean): string {
  if (zh) {
    if (!SETTINGS_MODELS_ZH_RE.test(text) && !SETTINGS_MODELS_EN_RE.test(text)) {
      return text;
    }
    return text
      .replace(SETTINGS_MODELS_ZH_RE, "当前环境语音能力")
      .replace(SETTINGS_MODELS_EN_RE, "当前环境语音能力");
  }
  if (!SETTINGS_MODELS_EN_RE.test(text)) return text;
  return text.replace(SETTINGS_MODELS_EN_RE, "an available voiceover source");
}

function isVoiceoverTemplate(
  slug: string,
  inputs: ReadonlyArray<OpenArtifactTemplateInputField>,
): boolean {
  if (slug === "explainer-video") return true;
  return inputs.some(
    (field) =>
      field.id === "voice" &&
      field.type === "select" &&
      Array.isArray(field.options) &&
      field.options.includes("captions"),
  );
}

/**
 * Applies Phase 1 host adjustments to template metadata:
 * 1) Filters `related` to Phase 1 compatible slugs only.
 * 2) When `voiceoverCapability === "none"`, cleans EN/ZH `Settings → Models` references and locks `inputs.voice` to `"captions"`.
 */
export function sanitizeTemplateMetadataForHost(input: {
  readonly slug: string;
  readonly description: string;
  readonly related: ReadonlyArray<string>;
  readonly inputs: ReadonlyArray<OpenArtifactTemplateInputField>;
  readonly i18n?: OpenArtifactTemplateI18n | undefined;
  readonly voiceoverCapability: OpenArtifactTemplateVoiceoverCapability;
  readonly compatibleSlugs?: ReadonlySet<string> | undefined;
}): {
  readonly description: string;
  readonly related: readonly string[];
  readonly inputs: readonly OpenArtifactTemplateInputField[];
  readonly i18n?: OpenArtifactTemplateI18n | undefined;
} {
  const related =
    input.compatibleSlugs !== undefined
      ? input.related.filter((slug) => slug !== input.slug && input.compatibleSlugs!.has(slug))
      : [];

  if (input.voiceoverCapability !== "none" || !isVoiceoverTemplate(input.slug, input.inputs)) {
    return {
      description: input.description,
      related,
      inputs: input.inputs,
      ...(input.i18n !== undefined ? { i18n: input.i18n } : {}),
    };
  }

  const description = stripSettingsModelsReference(input.description, false);
  const inputs: OpenArtifactTemplateInputField[] = input.inputs.map((field) => {
    if (field.id !== "voice") {
      return field.help !== undefined
        ? { ...field, help: stripSettingsModelsReference(field.help, false) }
        : field;
    }
    return {
      ...field,
      default: "captions",
      help: VOICE_CAPTIONS_HELP_EN,
      lockedValue: "captions",
      lockedReason: VOICE_CAPTIONS_HELP_EN,
    };
  });

  let i18n: OpenArtifactTemplateI18n | undefined;
  if (input.i18n !== undefined) {
    const nextI18n: Record<string, OpenArtifactTemplateI18n[string]> = {};
    for (const [locale, entry] of Object.entries(input.i18n)) {
      const isZh = locale.toLowerCase().startsWith("zh");
      const nextInputs =
        entry.inputs === undefined
          ? undefined
          : Object.fromEntries(
              Object.entries(entry.inputs).map(([fieldId, translated]) => {
                if (fieldId === "voice") {
                  return [
                    fieldId,
                    {
                      ...translated,
                      help: isZh ? VOICE_CAPTIONS_HELP_ZH : VOICE_CAPTIONS_HELP_EN,
                    },
                  ];
                }
                return [
                  fieldId,
                  translated.help !== undefined
                    ? { ...translated, help: stripSettingsModelsReference(translated.help, isZh) }
                    : translated,
                ];
              }),
            );
      nextI18n[locale] = {
        ...entry,
        ...(entry.description !== undefined
          ? { description: stripSettingsModelsReference(entry.description, isZh) }
          : {}),
        ...(nextInputs !== undefined ? { inputs: nextInputs } : {}),
      };
    }
    i18n = nextI18n;
  }

  return {
    description,
    related,
    inputs,
    ...(i18n !== undefined ? { i18n } : {}),
  };
}
