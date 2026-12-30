/**
 * [INPUT]: Verified Open Artifact HTTP GET requests, Desktop's own bundled `@openartifactsai/cli/vendor` assets, and raw upstream HTTP/1.1 responses.
 * [OUTPUT]: Two-tier port-agnostic static asset server (Tier 1: zero-network local bundled asset serving with SHA-256 verification; Tier 2: bounded LRU disk+memory cache) plus HTTP head parsing and safe-header response teeing.
 * [POS]: Serves verified immutable Open Artifact Shell and Editor bundles locally (zero remote network on bundled hits, <1ms on warm memory hits) across remote Bottega Connect sessions, restarts, and ephemeral port changes.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Local disk cache and bundled static file lookup inside Electron main.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { OPEN_ARTIFACT_TYPE_IDS } from "@t3tools/contracts/bottega";

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_DISK_BYTES = 80 * 1024 * 1024;
const MAX_MEMORY_BYTES = 16 * 1024 * 1024;
const MAX_MEMORY_ENTRY_BYTES = 4 * 1024 * 1024;
const MAX_HEADER_BYTES = 16 * 1024;
const HEADER_SEPARATOR = Buffer.from("\r\n\r\n");

const ALLOWED_RESPONSE_HEADERS = new Set([
  "content-type",
  "x-content-type-options",
  "referrer-policy",
  "etag",
]);

const ARTIFACT_EDITOR_TYPES = new Set<string>(OPEN_ARTIFACT_TYPE_IDS);

const VITE_HASHED_NAME = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;
const BOTTEGA_DERIVED_NAME = new RegExp(
  `^bottega-(?:shell|(?:${[...ARTIFACT_EDITOR_TYPES].join("|")})(?:-[a-z0-9-]+)?)-([a-f0-9]{64})\\.js$`,
);

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".bcmap": "application/octet-stream",
};

interface PersonalShellModule {
  readonly personalShellAsset?: (
    dir: string,
    file: string,
    log?: (line: string) => void,
  ) => string | null;
  readonly personalEditorAsset?: (
    type: string,
    dir: string,
    name: string,
    log?: (line: string) => void,
  ) => string | null;
}

export interface ParsedHttpRequestHead {
  readonly method: string;
  readonly path: string;
  readonly headerEnd: number;
  readonly wantsClose: boolean;
  readonly hasRangeOrUpgrade: boolean;
}

export function sha256Hex(data: Uint8Array | string): string {
  return NodeCrypto.createHash("sha256").update(data).digest("hex");
}

/** Only content-addressed immutable static assets under `/_open-artifacts/` or `/_open-artifact/` are eligible. */
export function isCacheableAssetPath(path: string): boolean {
  if (
    (!path.startsWith("/_open-artifacts/") && !path.startsWith("/_open-artifact/")) ||
    path.includes("..") ||
    path.includes("?") ||
    path.includes("\\") ||
    path.includes("\0") ||
    !path.includes("/assets/")
  ) {
    return false;
  }
  const filename = path.slice(path.lastIndexOf("/") + 1);
  return VITE_HASHED_NAME.test(filename) || BOTTEGA_DERIVED_NAME.test(filename);
}

/** Extracts the expected 64-hex lowercase SHA-256 digest from Bottega's derived shell/editor bundle names. */
export function contentHashedBottegaDigest(path: string): string | null {
  if (!isCacheableAssetPath(path)) return null;
  const filename = path.slice(path.lastIndexOf("/") + 1);
  return BOTTEGA_DERIVED_NAME.exec(filename)?.[1] ?? null;
}

/** Open Artifact Shell and Editor HTML entry pages get `Connection: close` so subresources open clean sockets. */
export function isArtifactHtmlEntryPath(path: string): boolean {
  const clean = path.split("?", 1)[0] ?? path;
  if (clean.startsWith("/a/art_") && !clean.slice("/a/".length).includes("/")) {
    return true;
  }
  const parts = clean.split("/").filter(Boolean);
  if (
    parts.length === 2 &&
    ARTIFACT_EDITOR_TYPES.has(parts[0]!) &&
    /^[a-f0-9]{32}$/i.test(parts[1]!)
  ) {
    return true;
  }
  return false;
}

export function parseHttpRequestHead(data: Buffer): ParsedHttpRequestHead | null {
  const separatorIndex = data.indexOf(HEADER_SEPARATOR);
  if (separatorIndex === -1) return null;
  const headerEnd = separatorIndex + HEADER_SEPARATOR.byteLength;
  const lines = data.subarray(0, separatorIndex).toString("utf8").split("\r\n");
  const requestLine = lines[0];
  if (!requestLine) return null;
  const tokens = requestLine.split(" ");
  if (tokens.length < 3) return null;
  const method = tokens[0]!;
  const path = tokens[1]!;
  let wantsClose = tokens[2] === "HTTP/1.0";
  let hasRangeOrUpgrade = false;
  for (let i = 1; i < lines.length; i++) {
    const lower = lines[i]!.toLowerCase();
    if (lower.startsWith("connection:")) {
      if (lower.includes("close")) wantsClose = true;
      if (lower.includes("upgrade")) hasRangeOrUpgrade = true;
    } else if (lower.startsWith("range:") || lower.startsWith("upgrade:")) {
      hasRangeOrUpgrade = true;
    }
  }
  return { method, path, headerEnd, wantsClose, hasRangeOrUpgrade };
}

export function withConnectionClose(requestData: Buffer, headerEnd: number): Buffer {
  const head = requestData.subarray(0, headerEnd - HEADER_SEPARATOR.byteLength).toString("utf8");
  const lines = head.split("\r\n");
  let replaced = false;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]!.toLowerCase().startsWith("connection:")) {
      lines[i] = "Connection: close";
      replaced = true;
    }
  }
  if (!replaced) {
    lines.push("Connection: close");
  }
  const rewritten = Buffer.from(`${lines.join("\r\n")}\r\n\r\n`, "utf8");
  return headerEnd < requestData.byteLength
    ? Buffer.concat([rewritten, requestData.subarray(headerEnd)])
    : rewritten;
}

export function responseForClient(cached: Buffer, closeAfter: boolean): Buffer {
  const separatorIndex = cached.indexOf(HEADER_SEPARATOR);
  if (separatorIndex === -1) return cached;
  const desiredConnection = closeAfter ? "Connection: close" : "Connection: keep-alive";
  const lines = cached.subarray(0, separatorIndex).toString("utf8").split("\r\n");
  let replaced = false;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]!.toLowerCase().startsWith("connection:")) {
      lines[i] = desiredConnection;
      replaced = true;
    }
  }
  if (!replaced) {
    lines.push(desiredConnection);
  }
  return Buffer.concat([
    Buffer.from(`${lines.join("\r\n")}\r\n\r\n`, "utf8"),
    cached.subarray(separatorIndex + HEADER_SEPARATOR.byteLength),
  ]);
}

function buildSanitizedAssetResponse(
  body: Buffer,
  contentType: string,
  extraHeaders: ReadonlyArray<string> = [],
): Buffer {
  const lines = [
    "HTTP/1.1 200 OK",
    `Content-Type: ${contentType}`,
    "X-Content-Type-Options: nosniff",
    "Referrer-Policy: no-referrer",
    ...extraHeaders,
    "Cache-Control: public, max-age=31536000, immutable",
    `Content-Length: ${body.byteLength}`,
  ];
  return Buffer.concat([Buffer.from(`${lines.join("\r\n")}\r\n\r\n`, "utf8"), body]);
}

function mimeForFilename(filename: string): string {
  const ext = NodePath.extname(filename).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function parseBundledAssetTarget(path: string):
  | { readonly kind: "shell"; readonly filename: string }
  | {
      readonly kind: "editor";
      readonly editorType: string;
      readonly filename: string;
    }
  | null {
  const normalized = path.startsWith("/_open-artifact/")
    ? `/_open-artifacts/${path.slice("/_open-artifact/".length)}`
    : path;
  const shellMatch = /^\/_open-artifacts\/shell\/assets\/([a-zA-Z0-9_.-]+)$/.exec(normalized);
  if (shellMatch) {
    return { kind: "shell", filename: shellMatch[1]! };
  }
  const editorMatch = /^\/_open-artifacts\/editors\/([a-z-]+)\/assets\/([a-zA-Z0-9_.-]+)$/.exec(
    normalized,
  );
  if (editorMatch && ARTIFACT_EDITOR_TYPES.has(editorMatch[1]!)) {
    return { kind: "editor", editorType: editorMatch[1]!, filename: editorMatch[2]! };
  }
  return null;
}

export function resolveBundledOpenArtifactVendorDir(serverRoot: string | undefined): string | null {
  if (!serverRoot) return null;
  const candidates: Array<string> = [];
  if (serverRoot.endsWith(".asar")) {
    candidates.push(
      NodePath.join(`${serverRoot}.unpacked`, "node_modules/@openartifactsai/cli/vendor"),
    );
  }
  candidates.push(
    NodePath.join(serverRoot, "node_modules/@openartifactsai/cli/vendor"),
    NodePath.join(serverRoot, "apps/server/node_modules/@openartifactsai/cli/vendor"),
  );
  for (const candidate of candidates) {
    if (NodeFS.existsSync(NodePath.join(candidate, "bottega-personal-shell.mjs"))) {
      return candidate;
    }
  }
  return null;
}

export interface DesktopPreviewAssetCacheOptions {
  readonly cacheDir?: string | undefined;
  readonly bundledVendorDir?: string | null | undefined;
  readonly maxDiskBytes?: number;
  readonly maxMemoryBytes?: number;
}

export class DesktopPreviewAssetCache {
  private readonly cacheDir: string | null;
  private readonly bundledVendorDir: string | null;
  private readonly maxDiskBytes: number;
  private readonly maxMemoryBytes: number;
  private readonly memoryHits = new Map<string, Buffer>();
  private memoryBytes = 0;
  private personalShellPromise: Promise<PersonalShellModule | null> | null = null;
  private typeServerMovedFilesPromise: Promise<Readonly<Record<string, string>>> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(options?: DesktopPreviewAssetCacheOptions) {
    this.cacheDir = options?.cacheDir ?? null;
    this.bundledVendorDir = options?.bundledVendorDir ?? null;
    this.maxDiskBytes = options?.maxDiskBytes ?? MAX_DISK_BYTES;
    this.maxMemoryBytes = options?.maxMemoryBytes ?? MAX_MEMORY_BYTES;
  }

  /**
   * Looks up a verified immutable Open Artifact static asset:
   * 1) In-memory LRU cache (<1ms)
   * 2) Local bundled `@openartifactsai/cli/vendor` files (zero remote network; cold derived bundles are cached in memory after first derivation)
   * 3) Port-agnostic persistent disk cache (`<stateDir>/preview-asset-cache`)
   */
  async lookup(environmentId: string, path: string): Promise<Buffer | null> {
    if (!isCacheableAssetPath(path)) return null;

    const bundledKey = `bundled\0${path}`;
    const memBundled = this.getMemory(bundledKey);
    if (memBundled) return memBundled;

    const envKey = this.diskKey(environmentId, path);
    const memEnv = this.getMemory(envKey);
    if (memEnv) return memEnv;

    const fromBundle = await this.lookupBundled(path);
    if (fromBundle) {
      this.rememberInMemory(bundledKey, fromBundle);
      return fromBundle;
    }

    if (this.cacheDir !== null) {
      const filePath = NodePath.join(this.cacheDir, envKey);
      try {
        const data = await NodeFSP.readFile(filePath);
        if (data.byteLength > 0) {
          this.rememberInMemory(envKey, data);
          const now = new Date();
          void NodeFSP.utimes(filePath, now, now).catch(() => undefined);
          return data;
        }
      } catch {
        // Cache miss on disk.
      }
    }
    return null;
  }

  store(environmentId: string, path: string, responseData: Buffer): void {
    if (responseData.byteLength === 0 || responseData.byteLength > MAX_ENTRY_BYTES) return;
    if (!isCacheableAssetPath(path)) return;
    const key = this.diskKey(environmentId, path);
    this.rememberInMemory(key, responseData);
    const cacheDir = this.cacheDir;
    if (cacheDir === null) return;
    const target = NodePath.join(cacheDir, key);
    this.writeChain = this.writeChain
      .then(async () => {
        await NodeFSP.mkdir(cacheDir, { recursive: true });
        const tmp = NodePath.join(cacheDir, `${key}.${NodeCrypto.randomUUID()}.tmp`);
        try {
          await NodeFSP.writeFile(tmp, responseData);
          await NodeFSP.rename(tmp, target);
        } catch {
          await NodeFSP.rm(tmp, { force: true }).catch(() => undefined);
        }
        await this.pruneDiskIfNeeded(cacheDir);
      })
      .catch(() => undefined);
  }

  flushPendingWrites(): Promise<void> {
    return this.writeChain;
  }

  private async lookupBundled(path: string): Promise<Buffer | null> {
    const vendorDir = this.bundledVendorDir;
    if (vendorDir === null) return null;
    const target = parseBundledAssetTarget(path);
    if (target === null) return null;

    const expectedDigest = contentHashedBottegaDigest(path);
    if (expectedDigest !== null) {
      const mod = await this.loadPersonalShellModule(vendorDir);
      if (!mod) return null;
      const bodyText = this.readDerivedAssetSync(mod, vendorDir, target);
      if (bodyText === null) return null;
      const body = Buffer.from(bodyText, "utf8");
      if (sha256Hex(body) !== expectedDigest) return null;
      return buildSanitizedAssetResponse(body, mimeForFilename(target.filename));
    }

    const baseDir =
      target.kind === "shell"
        ? NodePath.join(vendorDir, "shell", "assets")
        : NodePath.join(vendorDir, "type-server", "editors", target.editorType, "assets");
    const candidate = NodePath.resolve(baseDir, target.filename);
    const basePrefix = baseDir.endsWith(NodePath.sep) ? baseDir : `${baseDir}${NodePath.sep}`;
    if (!candidate.startsWith(basePrefix)) return null;
    const direct = await this.readBundledFileUnder(baseDir, candidate, target.filename);
    if (direct !== null) return direct;

    if (target.kind === "editor") {
      const moved = await this.loadTypeServerMovedFiles(vendorDir);
      const movedRel = moved[`editors/${target.editorType}/assets/${target.filename}`];
      if (typeof movedRel === "string" && movedRel.length > 0) {
        const typeServerDir = NodePath.join(vendorDir, "type-server");
        const movedCandidate = NodePath.resolve(typeServerDir, movedRel);
        const vendorPrefix = vendorDir.endsWith(NodePath.sep)
          ? vendorDir
          : `${vendorDir}${NodePath.sep}`;
        if (movedCandidate.startsWith(vendorPrefix)) {
          return this.readBundledFileUnder(vendorDir, movedCandidate, target.filename);
        }
      }
    }
    return null;
  }

  private async readBundledFileUnder(
    allowedRoot: string,
    candidate: string,
    filename: string,
  ): Promise<Buffer | null> {
    try {
      const realRoot = await NodeFSP.realpath(allowedRoot);
      const realCandidate = await NodeFSP.realpath(candidate);
      const realPrefix = realRoot.endsWith(NodePath.sep) ? realRoot : `${realRoot}${NodePath.sep}`;
      if (!realCandidate.startsWith(realPrefix)) return null;
      const body = await NodeFSP.readFile(realCandidate);
      if (body.byteLength === 0 || body.byteLength > MAX_ENTRY_BYTES) return null;
      return buildSanitizedAssetResponse(body, mimeForFilename(filename));
    } catch {
      return null;
    }
  }

  private loadTypeServerMovedFiles(vendorDir: string): Promise<Readonly<Record<string, string>>> {
    if (this.typeServerMovedFilesPromise !== null) return this.typeServerMovedFilesPromise;
    this.typeServerMovedFilesPromise = NodeFSP.readFile(
      NodePath.join(vendorDir, "type-server", "files.json"),
      "utf8",
    )
      .then((raw) => {
        const parsed = JSON.parse(raw) as { moved?: unknown };
        if (!parsed.moved || typeof parsed.moved !== "object" || Array.isArray(parsed.moved)) {
          return {};
        }
        return Object.fromEntries(
          Object.entries(parsed.moved as Record<string, unknown>).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        );
      })
      .catch(() => ({}));
    return this.typeServerMovedFilesPromise;
  }

  private loadPersonalShellModule(vendorDir: string): Promise<PersonalShellModule | null> {
    if (this.personalShellPromise !== null) return this.personalShellPromise;
    const href = NodeURL.pathToFileURL(NodePath.join(vendorDir, "bottega-personal-shell.mjs")).href;
    this.personalShellPromise = import(/* @vite-ignore */ href)
      .then((mod) => mod as PersonalShellModule)
      .catch(() => null);
    return this.personalShellPromise;
  }

  private readDerivedAssetSync(
    mod: PersonalShellModule,
    vendorDir: string,
    target:
      | { readonly kind: "shell"; readonly filename: string }
      | { readonly kind: "editor"; readonly editorType: string; readonly filename: string },
  ): string | null {
    // bottega-personal-shell.mjs gates derived asset generation synchronously on OPEN_ARTIFACT_BOTTEGA_MANAGED.
    const previous = process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED;
    process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED = "1";
    try {
      if (target.kind === "shell") {
        return mod.personalShellAsset?.(NodePath.join(vendorDir, "shell"), target.filename) ?? null;
      }
      return (
        mod.personalEditorAsset?.(
          target.editorType,
          NodePath.join(vendorDir, "type-server", "editors", target.editorType),
          target.filename,
        ) ?? null
      );
    } catch {
      return null;
    } finally {
      if (previous === undefined) {
        delete process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED;
      } else {
        process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED = previous;
      }
    }
  }

  private getMemory(key: string): Buffer | null {
    const hit = this.memoryHits.get(key);
    if (!hit) return null;
    // Refresh LRU order.
    this.memoryHits.delete(key);
    this.memoryHits.set(key, hit);
    return hit;
  }

  private rememberInMemory(key: string, data: Buffer): void {
    if (data.byteLength > MAX_MEMORY_ENTRY_BYTES) return;
    if (this.memoryHits.has(key)) return;
    while (this.memoryBytes + data.byteLength > this.maxMemoryBytes) {
      const oldestKey = this.memoryHits.keys().next().value;
      if (oldestKey === undefined) break;
      const removed = this.memoryHits.get(oldestKey);
      this.memoryHits.delete(oldestKey);
      if (removed) this.memoryBytes -= removed.byteLength;
    }
    this.memoryHits.set(key, data);
    this.memoryBytes += data.byteLength;
  }

  private diskKey(environmentId: string, path: string): string {
    return sha256Hex(`${environmentId}\0${path}`);
  }

  private async pruneDiskIfNeeded(cacheDir: string): Promise<void> {
    let entries: Array<NodeFS.Dirent>;
    try {
      entries = await NodeFSP.readdir(cacheDir, { withFileTypes: true });
    } catch {
      return;
    }
    const files: Array<{
      readonly filePath: string;
      readonly size: number;
      readonly mtimeMs: number;
    }> = [];
    let total = 0;
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith(".tmp") || entry.name.startsWith(".")) continue;
      const filePath = NodePath.join(cacheDir, entry.name);
      try {
        const stat = await NodeFSP.stat(filePath);
        files.push({ filePath, size: stat.size, mtimeMs: stat.mtimeMs });
        total += stat.size;
      } catch {
        // Ignore vanished entries.
      }
    }
    if (total <= this.maxDiskBytes) return;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const targetBytes = Math.floor((this.maxDiskBytes * 3) / 4);
    for (const file of files) {
      if (total <= targetBytes) break;
      await NodeFSP.rm(file.filePath, { force: true }).catch(() => undefined);
      total -= file.size;
    }
  }
}

interface ParsedResponseHeaders {
  readonly bodyOffset: number;
  readonly contentLength: number;
  readonly safeHeaders: ReadonlyArray<string>;
}

/**
 * Tees raw HTTP/1.1 response bytes on a cache-miss Open Artifact asset stream, verifies SHA-256 on
 * content-hashed Bottega bundles, strips non-allowlisted headers, and stores sanitized bytes once complete.
 */
export class DesktopAssetResponseTee {
  private readonly cache: DesktopPreviewAssetCache;
  private readonly environmentId: string;
  private readonly path: string;
  private readonly chunks: Array<Buffer> = [];
  private totalBytes = 0;
  private parsed: ParsedResponseHeaders | null = null;
  private finished = false;

  constructor(cache: DesktopPreviewAssetCache, environmentId: string, path: string) {
    this.cache = cache;
    this.environmentId = environmentId;
    this.path = path;
  }

  appendRaw(chunk: Buffer): void {
    if (this.finished || chunk.byteLength === 0) return;
    this.chunks.push(chunk);
    this.totalBytes += chunk.byteLength;

    if (this.parsed === null) {
      const combined = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
      const separatorIndex = combined.indexOf(HEADER_SEPARATOR);
      if (separatorIndex !== -1) {
        const expectedDigest = contentHashedBottegaDigest(this.path);
        const headers = validateAndExtractSafeHeaders(
          combined.subarray(0, separatorIndex),
          separatorIndex + HEADER_SEPARATOR.byteLength,
          expectedDigest !== null,
        );
        if (
          headers === null ||
          headers.bodyOffset > MAX_ENTRY_BYTES ||
          headers.contentLength > MAX_ENTRY_BYTES - headers.bodyOffset
        ) {
          this.abort();
          return;
        }
        this.parsed = headers;
      } else if (this.totalBytes > MAX_HEADER_BYTES) {
        this.abort();
        return;
      }
    }

    if (this.parsed !== null) {
      const expectedTotal = this.parsed.bodyOffset + this.parsed.contentLength;
      if (this.totalBytes >= expectedTotal) {
        const combined = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
        const rawBody = combined.subarray(this.parsed.bodyOffset, expectedTotal);
        const expectedDigest = contentHashedBottegaDigest(this.path);
        if (expectedDigest !== null && sha256Hex(rawBody) !== expectedDigest) {
          this.abort();
          return;
        }
        const lines = [
          "HTTP/1.1 200 OK",
          ...this.parsed.safeHeaders,
          "Cache-Control: public, max-age=31536000, immutable",
          `Content-Length: ${rawBody.byteLength}`,
        ];
        const sanitized = Buffer.concat([
          Buffer.from(`${lines.join("\r\n")}\r\n\r\n`, "utf8"),
          rawBody,
        ]);
        this.cache.store(this.environmentId, this.path, sanitized);
        this.abort();
      }
    }
  }

  private abort(): void {
    this.finished = true;
    this.chunks.length = 0;
    this.totalBytes = 0;
  }
}

function validateAndExtractSafeHeaders(
  headerData: Buffer,
  bodyOffset: number,
  allowWithoutImmutableHeader: boolean,
): ParsedResponseHeaders | null {
  const lines = headerData.toString("utf8").split("\r\n");
  const statusLine = lines[0];
  if (
    !statusLine ||
    (!statusLine.startsWith("HTTP/1.1 200") && !statusLine.startsWith("HTTP/1.0 200"))
  ) {
    return null;
  }
  let immutable = allowWithoutImmutableHeader;
  let contentLength: number | null = null;
  const safeHeaders: Array<string> = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const rawName = line.slice(0, colon);
    const name = rawName.trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (name === "cache-control" && value.toLowerCase().includes("immutable")) {
      immutable = true;
    } else if (name === "content-length") {
      const parsed = Number.parseInt(value, 10);
      if (Number.isFinite(parsed) && String(parsed) === value) {
        contentLength = parsed;
      }
    } else if (name === "transfer-encoding" || name === "content-encoding") {
      return null;
    } else if (ALLOWED_RESPONSE_HEADERS.has(name)) {
      safeHeaders.push(`${rawName}: ${value}`);
    }
  }
  if (!immutable || contentLength === null || contentLength <= 0) {
    return null;
  }
  return { bodyOffset, contentLength, safeHeaders };
}
