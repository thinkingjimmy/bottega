/**
 * [INPUT]: Raw release ZIP bytes, SHA-256 expectation, and OfficialAppAllowlistEntry bounds.
 * [OUTPUT]: Verified in-memory static file bundle, validated AppManifest, minClientVersion, schemaVersion, and observeFingerprint; rejects traversal, symlinks, zip bombs, duplicates, unknown capabilities, and external CDN/script/style URLs.
 * [POS]: Hard static verification gate before any installed App file is activated or served.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Verifies release archive bytes and hashes in memory on the host server.
import * as NodeCrypto from "node:crypto";
import * as NodeUtil from "node:util";
import * as NodePath from "node:path";
import {
  APP_RUNTIME_VERSION,
  AppManifest,
  normalizeProjectManifest,
  AppRelativePath,
  InstalledAppError,
  appBrowserObserveFingerprint,
} from "@t3tools/contracts/bottega";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as parse5 from "parse5";
import * as yauzl from "yauzl";
import { compileFunctionSchema } from "../../apps/AppVersions.ts";
import {
  htmlScriptType,
  inspectHtmlExternalResources,
  inspectHtmlNavigation,
  installedScriptIssue,
  scriptHasExternalResources,
} from "../../apps/check/navigation.ts";
import type { OfficialAppAllowlistEntry } from "./OfficialAppAllowlist.ts";

const isRelativePath = Schema.is(AppRelativePath);
const isInstalledAppError = Schema.is(InstalledAppError);
const decodeAppManifest = Schema.decodeUnknownOption(AppManifest);

const ALLOWED_MANIFEST_TOP_KEYS = new Set([
  "version",
  "id",
  "name",
  "description",
  "icon",
  "entry",
  "tables",
  "sdk",
  "supportedClients",
  "panel",
  "minClientVersion",
  "schemaVersion",
]);

const ALLOWED_STATIC_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".txt",
  ".md",
]);

const EXTERNAL_URL_PREFIX_RE = /^(?:https?:|\/\/)/i;
const FORBIDDEN_CDN_HOST_RE =
  /\b(?:esm\.sh|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|cdn\.skypack\.dev|ga\.jspm\.io)\b/i;
const JS_EXTERNAL_IMPORT_RE =
  /(?:(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?|import\s*\(\s*|importScripts\s*\(\s*)["'`](?:https?:|\/\/)[^"'`]+["'`]/i;
const CSS_EXTERNAL_URL_RE =
  /@import\s+(?:url\(\s*)?["']?(?:https?:|\/\/)|url\(\s*["']?(?:https?:|\/\/)/i;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]{1,32})?$/;

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;

export interface VerifiedAppBundle {
  readonly sha256: string;
  readonly manifest: AppManifest;
  readonly minClientVersion: string;
  readonly schemaVersion: number;
  readonly observeFingerprint: string | null;
  readonly files: ReadonlyMap<string, Buffer>;
  readonly totalUncompressedBytes: number;
}

function failBundle(message: string): InstalledAppError {
  return new InstalledAppError({ code: "bundle_invalid", message });
}

export function sha256Hex(bytes: Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(bytes).digest("hex");
}

function validateZipEntryPath(rawNameBuffer: Buffer): {
  readonly isDirectory: boolean;
  readonly normalizedPath: string;
} {
  // Reject NUL bytes before decoding UTF-8.
  if (rawNameBuffer.includes(0)) {
    throw failBundle("App archive contains an invalid NUL byte in a file path.");
  }
  const rawName = rawNameBuffer.toString("utf8");
  if (rawName.length === 0 || rawName.length > 512) {
    throw failBundle("App archive contains an empty or overly long file path.");
  }
  if (rawName.includes("\\") || rawName.startsWith("/") || /^[A-Za-z]:/.test(rawName)) {
    throw failBundle(`App archive contains a disallowed path: ${rawName}`);
  }
  const isDirectory = rawName.endsWith("/");
  const trimmed = isDirectory ? rawName.slice(0, -1) : rawName;
  if (trimmed.length === 0) {
    return { isDirectory: true, normalizedPath: "" };
  }
  const segments = trimmed.split("/");
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment === "." ||
      segment === ".." ||
      segment.startsWith(".") ||
      /[\u0000-\u001f\u007f]/.test(segment)
    ) {
      throw failBundle(`App archive contains a disallowed path segment: ${rawName}`);
    }
  }
  if (!isDirectory && !isRelativePath(trimmed)) {
    throw failBundle(`App archive contains an unsupported file path: ${trimmed}`);
  }
  return { isDirectory, normalizedPath: trimmed };
}

function isExternalReference(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return EXTERNAL_URL_PREFIX_RE.test(trimmed) || FORBIDDEN_CDN_HOST_RE.test(trimmed);
}

function inspectHtmlNode(node: parse5.DefaultTreeAdapterTypes.Node, relativePath: string): void {
  if ("tagName" in node) {
    const tag = node.tagName.toLowerCase();
    const attrs = new Map<string, string>();
    for (const attr of node.attrs ?? []) {
      attrs.set(attr.name.toLowerCase(), attr.value);
    }

    if (tag === "base") {
      throw failBundle(`Disallowed <base> tag in ${relativePath}.`);
    }
    if (tag === "object" || tag === "embed") {
      throw failBundle(`Disallowed <${tag}> tag in ${relativePath}.`);
    }
    if (tag === "meta") {
      const httpEquiv = (attrs.get("http-equiv") ?? "").trim().toLowerCase();
      if (httpEquiv === "refresh") {
        throw failBundle(`Disallowed <meta http-equiv="refresh"> in ${relativePath}.`);
      }
    }
    if (tag === "script") {
      const src = attrs.get("src");
      if (src !== undefined && isExternalReference(src)) {
        throw failBundle(`External script reference (${src}) is forbidden in ${relativePath}.`);
      }
    }
    if (tag === "link") {
      const href = attrs.get("href");
      if (href !== undefined && isExternalReference(href)) {
        throw failBundle(`External link reference (${href}) is forbidden in ${relativePath}.`);
      }
    }
    if (
      tag === "iframe" ||
      tag === "img" ||
      tag === "audio" ||
      tag === "video" ||
      tag === "source"
    ) {
      const src = attrs.get("src");
      if (src !== undefined && isExternalReference(src)) {
        throw failBundle(`External <${tag}> source (${src}) is forbidden in ${relativePath}.`);
      }
    }
    if (tag === "style") {
      const text = (node.childNodes ?? [])
        .map((child) => ("value" in child ? child.value : ""))
        .join("\n");
      if (CSS_EXTERNAL_URL_RE.test(text) || FORBIDDEN_CDN_HOST_RE.test(text)) {
        throw failBundle(
          `External stylesheet URL is forbidden in inline <style> of ${relativePath}.`,
        );
      }
    }
    if (tag === "script" && !attrs.has("src")) {
      const text = (node.childNodes ?? [])
        .map((child) => ("value" in child ? child.value : ""))
        .join("\n");
      if (JS_EXTERNAL_IMPORT_RE.test(text) || FORBIDDEN_CDN_HOST_RE.test(text)) {
        throw failBundle(
          `External script or CDN import is forbidden in inline <script> of ${relativePath}.`,
        );
      }
    }
  }

  if ("childNodes" in node && Array.isArray(node.childNodes)) {
    for (const child of node.childNodes) {
      inspectHtmlNode(child, relativePath);
    }
  }
  if ("content" in node && node.content) {
    inspectHtmlNode(node.content, relativePath);
  }
}

function verifyStaticAssetContent(relativePath: string, bytes: Buffer): void {
  const ext = NodePath.posix.extname(relativePath).toLowerCase();
  if (!ALLOWED_STATIC_EXTENSIONS.has(ext)) {
    throw failBundle(`Disallowed file extension in App archive: ${relativePath}`);
  }
  if (ext === ".html" || ext === ".htm") {
    const html = bytes.toString("utf8");
    const doc = parse5.parse(html);
    inspectHtmlNode(doc, relativePath);
    return;
  }
  if (ext === ".js" || ext === ".mjs") {
    const source = bytes.toString("utf8");
    if (FORBIDDEN_CDN_HOST_RE.test(source)) {
      throw failBundle(`External script CDN reference is forbidden in ${relativePath}.`);
    }
    if (JS_EXTERNAL_IMPORT_RE.test(source)) {
      throw failBundle(`External module import URL is forbidden in ${relativePath}.`);
    }
    return;
  }
  if (ext === ".css") {
    const css = bytes.toString("utf8");
    if (CSS_EXTERNAL_URL_RE.test(css) || FORBIDDEN_CDN_HOST_RE.test(css)) {
      throw failBundle(`External CSS @import or url() is forbidden in ${relativePath}.`);
    }
    return;
  }
  if (ext === ".svg") {
    const svg = bytes.toString("utf8");
    if (/<script\b/i.test(svg) || /https?:\/\//i.test(svg)) {
      throw failBundle(`Unsafe script or external reference inside SVG asset: ${relativePath}`);
    }
  }
}

function readZipArchive(
  archiveBytes: Buffer,
  entry: OfficialAppAllowlistEntry,
): Promise<{ readonly files: Map<string, Buffer>; readonly totalUncompressedBytes: number }> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      archiveBytes,
      { lazyEntries: true, decodeStrings: false, validateEntrySizes: true },
      (openErr, zipfile) => {
        if (openErr || !zipfile) {
          reject(failBundle("App archive is corrupted or not a valid ZIP file."));
          return;
        }
        const files = new Map<string, Buffer>();
        const seenLowerPaths = new Set<string>();
        let totalUncompressedBytes = 0;
        let settled = false;

        const abortWith = (error: InstalledAppError) => {
          if (settled) return;
          settled = true;
          try {
            zipfile.close();
          } catch {}
          reject(error);
        };

        zipfile.on("error", () => {
          abortWith(failBundle("App archive failed integrity verification while reading."));
        });

        zipfile.on("entry", (zipEntry: yauzl.Entry) => {
          if (settled) return;
          // Reject Unix symlinks and special filesystem entries via externalFileAttributes.
          const unixMode = (zipEntry.externalFileAttributes >>> 16) & S_IFMT;
          if (unixMode === S_IFLNK) {
            abortWith(failBundle("Symbolic links are not allowed in App packages."));
            return;
          }
          if (unixMode !== 0 && unixMode !== S_IFREG && unixMode !== S_IFDIR) {
            abortWith(failBundle("Special filesystem entries are not allowed in App packages."));
            return;
          }

          let parsedPath: { readonly isDirectory: boolean; readonly normalizedPath: string };
          try {
            const rawName = zipEntry.fileName as unknown as Buffer;
            parsedPath = validateZipEntryPath(
              Buffer.isBuffer(rawName) ? rawName : Buffer.from(String(rawName), "utf8"),
            );
          } catch (error) {
            abortWith(
              isInstalledAppError(error) ? error : failBundle("Invalid entry path in App archive."),
            );
            return;
          }

          if (parsedPath.isDirectory) {
            zipfile.readEntry();
            return;
          }

          const lowerKey = parsedPath.normalizedPath.toLowerCase();
          if (seenLowerPaths.has(lowerKey)) {
            abortWith(
              failBundle(`Duplicate file path in App archive: ${parsedPath.normalizedPath}`),
            );
            return;
          }
          seenLowerPaths.add(lowerKey);

          if (files.size + 1 > entry.maxFiles) {
            abortWith(failBundle(`App archive exceeds maximum file count (${entry.maxFiles}).`));
            return;
          }

          if (totalUncompressedBytes + zipEntry.uncompressedSize > entry.maxUncompressedBytes) {
            abortWith(
              failBundle(
                `App archive exceeds maximum uncompressed size (${entry.maxUncompressedBytes} bytes).`,
              ),
            );
            return;
          }

          zipfile.openReadStream(zipEntry, (streamErr, stream) => {
            if (streamErr || !stream) {
              abortWith(failBundle(`Could not extract ${parsedPath.normalizedPath} from archive.`));
              return;
            }
            const chunks: Buffer[] = [];
            let entryBytes = 0;

            stream.on("data", (chunk: Buffer) => {
              if (settled) return;
              entryBytes += chunk.byteLength;
              totalUncompressedBytes += chunk.byteLength;
              if (totalUncompressedBytes > entry.maxUncompressedBytes) {
                stream.destroy();
                abortWith(
                  failBundle(
                    `App archive exceeded uncompressed size cap (${entry.maxUncompressedBytes} bytes).`,
                  ),
                );
                return;
              }
              chunks.push(chunk);
            });

            stream.on("error", () => {
              abortWith(failBundle(`Failed reading ${parsedPath.normalizedPath} from archive.`));
            });

            stream.on("end", () => {
              if (settled) return;
              const content = Buffer.concat(chunks, entryBytes);
              try {
                verifyStaticAssetContent(parsedPath.normalizedPath, content);
              } catch (error) {
                abortWith(
                  isInstalledAppError(error)
                    ? error
                    : failBundle(`Static content check failed for ${parsedPath.normalizedPath}.`),
                );
                return;
              }
              files.set(parsedPath.normalizedPath, content);
              zipfile.readEntry();
            });
          });
        });

        zipfile.on("end", () => {
          if (settled) return;
          settled = true;
          resolve({ files, totalUncompressedBytes });
        });

        zipfile.readEntry();
      },
    );
  });
}

function checkProjectBundle(
  manifest: AppManifest,
  entry: OfficialAppAllowlistEntry,
  files: ReadonlyMap<string, Buffer>,
) {
  const policy = entry.project!;
  const schema = files.get("base-schema.json");
  if (
    !manifest.supportedClients?.includes("desktop") ||
    !manifest.projectFiles ||
    !schema ||
    schema.length > 65536 ||
    policy.tables.length > 4 ||
    policy.tables.some((t) => t.columns.length > 32) ||
    new Set(manifest.tables).size !== manifest.tables.length ||
    manifest.tables.length !== policy.tables.length ||
    policy.tables.some((t) => !manifest.tables.includes(t.name))
  ) {
    throw failBundle("Invalid project App capabilities or missing table definitions.");
  }
  try {
    if (
      !NodeUtil.isDeepStrictEqual(JSON.parse(schema.toString("utf8")), {
        version: 1,
        tables: policy.tables,
      })
    ) {
      throw failBundle("Unexpected project table structure.");
    }
    const functions = manifest.ai?.functions ?? [];
    if (functions.length > 4) throw failBundle("Too many App functions.");
    for (const fn of functions) {
      if (fn.access !== "none" || !policy.functions.includes(fn.name))
        throw failBundle("Unsupported App function or access.");
      compileFunctionSchema(fn.input);
      compileFunctionSchema(fn.output);
    }
    for (const [path, bytes] of files) {
      if (!/\.(?:m?js|html?)$/iu.test(path)) continue;
      const source = bytes.toString("utf8");
      const check = (issue: string | undefined) => {
        if (issue) throw failBundle(`${path}: ${issue}`);
      };
      if (/\.m?js$/iu.test(path)) {
        check(installedScriptIssue(source, /\.mjs$/iu.test(path) ? "module" : undefined));
        if (scriptHasExternalResources(source, path, undefined))
          throw failBundle(`${path}: external resource`);
        continue;
      }
      const nav = inspectHtmlNavigation(source, path);
      if (nav.navigates || inspectHtmlExternalResources(source))
        throw failBundle(`${path}: external navigation or resource`);
      const nodes: parse5.DefaultTreeAdapterTypes.Node[] = [parse5.parse(source)];
      while (nodes.length) {
        const item = nodes.pop()!;
        if ("childNodes" in item) nodes.push(...item.childNodes);
        if ("content" in item) nodes.push(item.content);
        if (!parse5.defaultTreeAdapter.isElementNode(item)) continue;
        for (const attr of item.attrs)
          if (/^on[a-z]+$/iu.test(attr.name))
            check(installedScriptIssue(attr.value, "script", true));
        if (item.tagName !== "script") continue;
        const attr = (key: string) => item.attrs.find((a) => a.name === key)?.value;
        const mode = htmlScriptType(attr("type"), attr("language"));
        if (mode && !attr("src"))
          check(
            installedScriptIssue(
              item.childNodes.find(parse5.defaultTreeAdapter.isTextNode)?.value ?? "",
              mode,
            ),
          );
      }
      for (const script of nav.scripts) {
        const content = files.get(script.path);
        if (!content || !/\.m?js$/iu.test(script.path)) throw failBundle(`${path}: missing script`);
        check(installedScriptIssue(content.toString("utf8"), script.sourceType));
      }
    }
  } catch (cause) {
    throw isInstalledAppError(cause)
      ? cause
      : failBundle("Invalid project App script, function or table schema.");
  }
}

function parseAndValidateManifest(
  rawJson: Buffer,
  entry: OfficialAppAllowlistEntry,
  files: ReadonlyMap<string, Buffer>,
): {
  readonly manifest: AppManifest;
  readonly minClientVersion: string;
  readonly schemaVersion: number;
  readonly observeFingerprint: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.toString("utf8"));
  } catch {
    throw failBundle("app.json is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw failBundle("app.json must be a JSON object.");
  }
  const record = parsed as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (
      !ALLOWED_MANIFEST_TOP_KEYS.has(key) &&
      !(entry.project
        ? key === "ai" || key === "projectFiles"
        : key === "browser" || key === "baseWrites")
    ) {
      throw failBundle(`Unsupported or disallowed manifest capability in app.json: "${key}".`);
    }
  }
  if (record.version !== 1) {
    throw failBundle(`Unsupported app.json manifest version: ${String(record.version)}.`);
  }
  if (record.sdk !== APP_RUNTIME_VERSION) {
    throw failBundle(`Unsupported App SDK version: ${String(record.sdk)}.`);
  }

  let minClientVersion = entry.minClientVersionFallback;
  if (record.minClientVersion !== undefined) {
    if (typeof record.minClientVersion !== "string" || !SEMVER_RE.test(record.minClientVersion)) {
      throw failBundle("app.json minClientVersion must be a valid semver string.");
    }
    minClientVersion = record.minClientVersion;
  }

  let schemaVersion = 1;
  if (record.schemaVersion !== undefined) {
    if (
      typeof record.schemaVersion !== "number" ||
      !Number.isInteger(record.schemaVersion) ||
      record.schemaVersion < 1 ||
      record.schemaVersion > 1000
    ) {
      throw failBundle("app.json schemaVersion must be a positive integer.");
    }
    schemaVersion = record.schemaVersion;
  }

  const manifestCandidate: Record<string, unknown> = { ...record };
  delete manifestCandidate.minClientVersion;
  delete manifestCandidate.schemaVersion;

  const decoded = decodeAppManifest(manifestCandidate);
  if (Option.isNone(decoded)) {
    throw failBundle("app.json failed manifest schema validation.");
  }
  const manifest = normalizeProjectManifest(decoded.value);

  if (manifest.id !== entry.packageId) {
    throw failBundle(
      `Manifest id "${manifest.id}" does not match official package "${entry.packageId}".`,
    );
  }
  if (!files.has(manifest.entry)) {
    throw failBundle(`Manifest entry file "${manifest.entry}" is missing from the package.`);
  }
  if (manifest.network && manifest.network.length > 0) {
    throw failBundle("Installed external Apps may not declare external network origins.");
  }
  if (entry.project) {
    if (record.schemaVersion !== 1 || !/\.html?$/iu.test(manifest.entry))
      throw failBundle("Unsupported project App schema or entry.");
    checkProjectBundle(manifest, entry, files);
  }
  if ((!entry.project && manifest.ai) || manifest.agent) {
    throw failBundle("Installed external Apps may not declare AI or Agent capabilities.");
  }

  if (manifest.browser) {
    if (entry.allowedBrowserOrigin === null) {
      throw failBundle(`Package "${entry.packageId}" is not allowed to declare browser access.`);
    }
    if (manifest.browser.origin !== entry.allowedBrowserOrigin) {
      throw failBundle(
        `Manifest browser origin "${manifest.browser.origin}" does not match allowlisted origin "${entry.allowedBrowserOrigin}".`,
      );
    }
    if (manifest.browser.observe) {
      const { thumbnails } = manifest.browser.observe;
      if (thumbnails && thumbnails.origin !== entry.allowedThumbnailOrigin) {
        throw failBundle(`Thumbnail origin is not allowed for "${entry.packageId}".`);
      }
      const allowedPaths = new Set(entry.allowedObservePaths);
      for (const path of manifest.browser.observe.paths) {
        if (!allowedPaths.has(path)) {
          throw failBundle(
            `Manifest observe path "${path}" is outside the allowlisted scope for "${entry.packageId}".`,
          );
        }
      }
    }
  }

  const observeFingerprint = manifest.browser
    ? appBrowserObserveFingerprint(manifest.browser)
    : null;

  return { manifest, minClientVersion, schemaVersion, observeFingerprint };
}

/**
 * Verify a downloaded release archive against SHA-256, archive safety rules, static zero-CDN checks,
 * and official allowlist manifest capability bounds.
 */
export async function verifyInstalledAppArchive(input: {
  readonly archiveBytes: Buffer;
  readonly allowlistEntry: OfficialAppAllowlistEntry;
  readonly expectedSha256?: string | undefined;
}): Promise<VerifiedAppBundle> {
  const { archiveBytes, allowlistEntry, expectedSha256 } = input;
  if (archiveBytes.byteLength === 0) {
    throw failBundle("Downloaded App archive is empty.");
  }
  if (archiveBytes.byteLength > allowlistEntry.maxArchiveBytes) {
    throw failBundle(
      `App archive exceeds maximum compressed size (${allowlistEntry.maxArchiveBytes} bytes).`,
    );
  }
  const actualSha256 = sha256Hex(archiveBytes);
  if (expectedSha256 && actualSha256 !== expectedSha256.toLowerCase()) {
    throw new InstalledAppError({
      code: "checksum_mismatch",
      message: "The downloaded App package did not match the expected SHA-256 checksum.",
    });
  }

  const { files, totalUncompressedBytes } = await readZipArchive(archiveBytes, allowlistEntry);
  const rawManifest = files.get("app.json");
  if (!rawManifest) {
    throw failBundle("App archive is missing app.json at the archive root.");
  }

  const { manifest, minClientVersion, schemaVersion, observeFingerprint } =
    parseAndValidateManifest(rawManifest, allowlistEntry, files);

  return {
    sha256: actualSha256,
    manifest,
    minClientVersion,
    schemaVersion,
    observeFingerprint,
    files,
    totalUncompressedBytes,
  };
}
