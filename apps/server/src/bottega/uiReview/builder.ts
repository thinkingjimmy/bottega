/**
 * [INPUT]: Journey v2 documents or concise specs, local screenshot files, and bundled viewer assets.
 * [OUTPUT]: Strict single-theme and dual-theme validation plus completely offline static UI Journey bundles.
 * [POS]: Pure-Node static builder embedded from BIAsia/ui-journey-review (MIT), adapted for Bottega's offline CSP and single-theme journeys.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Pure Node zero-dependency static site builder.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { computePngLqip, readImageDimensions } from "./image.ts";
import { layoutJourney } from "./layout.ts";
import type {
  JourneyBuildResult,
  JourneyDocument,
  JourneyEvidence,
  JourneyProvenance,
  JourneySpec,
  JourneyTheme,
  JourneyValidationResult,
} from "./types.ts";
import { resolveViewerDir, sourceViewerDir } from "./viewerAssets.ts";

const FONT_FILE = "mona-sans.woff2";
const NOTICES_FILE = "THIRD_PARTY_NOTICES.md";
const PLATFORMS = new Set(["desktop-web", "mobile"]);
const RASTER_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const ALLOWED_THEMES = new Set<JourneyTheme>(["light", "dark"]);
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

function expectedFormatForExt(ext: string): "png" | "jpeg" | "webp" | null {
  if (ext === ".png") return "png";
  if (ext === ".jpg" || ext === ".jpeg") return "jpeg";
  if (ext === ".webp") return "webp";
  return null;
}

function encodeRelativeUrlPath(relPath: string): string {
  return relPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export function computeBuildId(files: Readonly<Record<string, string>>): string {
  const sortedEntries = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
  return sha256(Buffer.from(JSON.stringify(sortedEntries), "utf-8"));
}

async function collectDirectoryRelativeFiles(dirPath: string, prefix = ""): Promise<string[]> {
  const entries = await NodeFSP.readdir(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    requireCond(!entry.isSymbolicLink(), "Output directory cannot contain symbolic links");
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await collectDirectoryRelativeFiles(NodePath.join(dirPath, entry.name), rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    } else {
      throw new Error("Output directory contains unsupported entry");
    }
  }
  return files;
}

const destinationPublishQueues = new Map<string, Promise<void>>();

async function withDestinationLock<T>(
  rawKeys: ReadonlyArray<string>,
  fn: () => Promise<T>,
): Promise<T> {
  const keys = [...new Set(rawKeys.map((key) => NodePath.resolve(key)))].sort((a, b) =>
    a.localeCompare(b),
  );
  const acquireNext = async (index: number): Promise<T> => {
    if (index >= keys.length) return fn();
    const key = keys[index]!;
    const prev = destinationPublishQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => next);
    destinationPublishQueues.set(key, tail);
    await prev;
    try {
      return await acquireNext(index + 1);
    } finally {
      release();
      if (destinationPublishQueues.get(key) === tail) {
        destinationPublishQueues.delete(key);
      }
    }
  };
  return acquireNext(0);
}

async function assertSafeOutputTarget(outputDir: string): Promise<boolean> {
  let info;
  try {
    info = await NodeFSP.lstat(outputDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  requireCond(!info.isSymbolicLink(), "Output directory cannot be a symbolic link");
  requireCond(info.isDirectory(), "Output path must be a directory");
  const existingFiles = await collectDirectoryRelativeFiles(outputDir);
  if (existingFiles.length === 0) return true;

  const manifestPath = NodePath.join(outputDir, "build-manifest.json");
  let manifestRaw: string;
  try {
    const manifestStat = await NodeFSP.lstat(manifestPath);
    requireCond(!manifestStat.isSymbolicLink() && manifestStat.isFile(), "invalid manifest");
    manifestRaw = await NodeFSP.readFile(manifestPath, "utf-8");
  } catch {
    throw new Error("Refusing to overwrite non-empty outputDir that is not a UI review bundle");
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(manifestRaw);
  } catch {
    throw new Error("Refusing to overwrite non-empty outputDir that is not a UI review bundle");
  }
  const parsed = manifest as { readonly buildId?: unknown; readonly files?: unknown };
  if (
    typeof parsed?.buildId !== "string" ||
    !parsed.files ||
    typeof parsed.files !== "object" ||
    Array.isArray(parsed.files)
  ) {
    throw new Error("Refusing to overwrite non-empty outputDir that is not a UI review bundle");
  }
  const fileMap = parsed.files as Record<string, unknown>;
  const validStrings = Object.entries(fileMap).every(
    ([k, v]) => typeof k === "string" && typeof v === "string" && SHA256_HEX_RE.test(v),
  );
  if (
    !validStrings ||
    computeBuildId(fileMap as Readonly<Record<string, string>>) !== parsed.buildId
  ) {
    throw new Error("Refusing to overwrite non-empty outputDir with an unverified manifest");
  }
  for (const rel of existingFiles) {
    if (rel === "build-manifest.json") continue;
    if (!Object.hasOwn(fileMap, rel)) {
      throw new Error(
        `Refusing to overwrite non-empty outputDir containing unrelated file: ${rel}`,
      );
    }
    const existingBytes = await NodeFSP.readFile(NodePath.join(outputDir, rel));
    if (sha256(existingBytes) !== fileMap[rel]) {
      throw new Error(`Refusing to overwrite modified file in outputDir: ${rel}`);
    }
  }
  return true;
}

async function assertNotSymlinkFile(filePath: string): Promise<void> {
  let info;
  try {
    info = await NodeFSP.lstat(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  requireCond(!info.isSymbolicLink() && info.isFile(), "journey.json cannot be a symbolic link");
}

function requireCond(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPoint(value: unknown): value is readonly [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isFiniteNumber(value[0]) &&
    isFiniteNumber(value[1])
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isStringArray(value: unknown): value is ReadonlyArray<string> {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isSubPath(child: string, parent: string): boolean {
  const rel = NodePath.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !NodePath.isAbsolute(rel));
}

function sha256(buf: Buffer | Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(buf).digest("hex");
}

function escapeHtml(text: string): string {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function minifyCss(source: string): string {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return (
    stripped
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n") + "\n"
  );
}

function isConciseJourneySpec(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const record = data as Record<string, unknown>;
  if ("nodes" in record || "defaultProvenance" in record) return true;
  if (!record.graph || record.schemaVersion !== 2) return true;
  const screens = record.screens;
  if (screens && typeof screens === "object" && !Array.isArray(screens)) {
    for (const screen of Object.values(screens as Record<string, unknown>)) {
      const variants = (screen as { variants?: Record<string, unknown> } | undefined)?.variants;
      if (!variants || typeof variants !== "object") continue;
      for (const variant of Object.values(variants)) {
        if (!variant || typeof variant !== "object") continue;
        const v = variant as Record<string, unknown>;
        if (!isFiniteNumber(v.width) || !isFiniteNumber(v.height) || typeof v.sha256 !== "string") {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Validate a Journey v2 object (supporting single-theme light, single-theme dark, or paired light+dark)
 * and optionally verify every local screenshot file, containment, and SHA-256 digest.
 */
export async function validateJourney(
  data: unknown,
  options: {
    readonly baseDir?: string | undefined;
    readonly checkFiles?: boolean | undefined;
  } = {},
): Promise<JourneyValidationResult> {
  const checkFiles = options.checkFiles ?? Boolean(options.baseDir);
  const baseDir = options.baseDir ? NodePath.resolve(options.baseDir) : null;
  const realBaseDir = baseDir ? await NodeFSP.realpath(baseDir).catch(() => baseDir) : null;

  requireCond(
    data && typeof data === "object" && !Array.isArray(data),
    "Journey document must be an object",
  );
  const doc = data as Record<string, unknown>;
  const looksLikeSpec =
    ("nodes" in doc || "defaultProvenance" in doc) && (!doc.graph || doc.schemaVersion !== 2);
  if (looksLikeSpec) {
    throw new Error(
      "Input looks like a concise layout spec; run layoutJourney() first to produce a v2 journey.json",
    );
  }
  requireCond(doc.schemaVersion === 2, "schemaVersion must be 2");
  for (const key of ["id", "title"] as const) {
    requireCond(isNonEmptyString(doc[key]), `${key} is required`);
  }
  requireCond(
    doc.subtitle === undefined || typeof doc.subtitle === "string",
    "subtitle must be text",
  );
  if ("install" in doc && doc.install !== undefined) {
    requireCond(isNonEmptyString(doc.install), "install must be nonempty text");
  }
  if ("repo" in doc && doc.repo !== undefined) {
    requireCond(
      typeof doc.repo === "string" && /^https:\/\/\S+$/.test(doc.repo),
      "repo must be an https:// URL",
    );
  }
  if ("evidence" in doc && doc.evidence !== undefined) {
    requireCond(
      doc.evidence !== null && typeof doc.evidence === "object" && !Array.isArray(doc.evidence),
      "evidence must be an object",
    );
    const ev = doc.evidence as Record<string, unknown>;
    requireCond(
      ev.scope === undefined || typeof ev.scope === "string",
      "evidence.scope must be text",
    );
    requireCond(
      ev.verified === undefined || isStringArray(ev.verified),
      "evidence.verified must be a string array",
    );
    requireCond(
      ev.unverified === undefined || isStringArray(ev.unverified),
      "evidence.unverified must be a string array",
    );
    requireCond(
      ev.limitations === undefined || isStringArray(ev.limitations),
      "evidence.limitations must be a string array",
    );
  }
  requireCond(
    PLATFORMS.has(typeof doc.platform === "string" ? doc.platform : "desktop-web"),
    "platform must be desktop-web or mobile",
  );

  const graph = doc.graph as Record<string, unknown> | undefined;
  requireCond(graph && typeof graph === "object", "graph is required");
  requireCond(
    isFiniteNumber(graph.width) &&
      graph.width > 0 &&
      isFiniteNumber(graph.height) &&
      graph.height > 0,
    "Invalid canvas size",
  );
  requireCond(Array.isArray(graph.nodes) && graph.nodes.length > 0, "A journey needs nodes");
  requireCond(Array.isArray(graph.edges), "graph.edges must be an array");

  const screens = doc.screens as Record<string, Record<string, unknown>> | undefined;
  requireCond(
    screens && typeof screens === "object" && !Array.isArray(screens),
    "screens must be an object",
  );

  const branches = (doc.branches ?? []) as Array<Record<string, unknown>>;
  requireCond(Array.isArray(branches), "branches must be an array");

  const graphNodes = graph.nodes as Array<Record<string, unknown>>;
  const allNodes = [
    ...graphNodes,
    ...branches.flatMap((b) =>
      Array.isArray(b?.nodes) ? (b.nodes as Array<Record<string, unknown>>) : [],
    ),
  ];
  const ids = allNodes.map((n) => n?.id);
  requireCond(
    ids.every((id): id is string => typeof id === "string" && /^[A-Za-z][A-Za-z0-9_-]*$/.test(id)),
    "Use CSS-safe node IDs",
  );
  const idSet = new Set(ids);
  requireCond(ids.length === idSet.size, "Duplicate node ID");

  const mainIds = new Set(graphNodes.map((n) => n.id as string));
  const screenIds = new Set(
    graphNodes.filter((n) => n.kind === "screen").map((n) => n.id as string),
  );
  const branchIds = branches.map((b) => b?.id);
  requireCond(
    branchIds.every((id): id is string => typeof id === "string" && id.length > 0) &&
      branchIds.length === new Set(branchIds).size,
    "Invalid branch IDs",
  );

  for (const n of allNodes) {
    requireCond(
      typeof n.kind === "string" && ["screen", "decision", "text"].includes(n.kind),
      `${String(n.id)}: invalid kind`,
    );
    requireCond(isNonEmptyString(n.title), `${String(n.id)}: missing title`);
    requireCond(
      isFiniteNumber(n.x) && n.x >= 0 && isFiniteNumber(n.y) && n.y >= 0,
      `${String(n.id)}: invalid position`,
    );
    const width = n.width ?? 160;
    requireCond(isFiniteNumber(width) && width > 0, `${String(n.id)}: invalid width`);
    requireCond(
      n.kind !== "screen" || (typeof n.screen === "string" && Object.hasOwn(screens, n.screen)),
      `${String(n.id)}: unknown screenshot`,
    );
  }

  const edgeGroups: Array<[Array<Record<string, unknown>>, Set<string>]> = [
    [graph.edges as Array<Record<string, unknown>>, mainIds],
  ];
  for (const b of branches) {
    const bNodes = b.nodes as Array<Record<string, unknown>> | undefined;
    requireCond(
      typeof b.from === "string" &&
        screenIds.has(b.from) &&
        Array.isArray(bNodes) &&
        bNodes.length > 0,
      `${String(b.id)}: branch must start on a main screen`,
    );
    requireCond(isNonEmptyString(b.title) && isNonEmptyString(b.action), "Missing branch labels");
    const bounds = b.bounds as Record<string, unknown> | undefined;
    requireCond(
      bounds &&
        isFiniteNumber(bounds.x) &&
        bounds.x >= 0 &&
        isFiniteNumber(bounds.y) &&
        bounds.y >= 0 &&
        isFiniteNumber(bounds.width) &&
        bounds.width > 0 &&
        isFiniteNumber(bounds.height) &&
        bounds.height > 0,
      "Invalid branch bounds",
    );
    if ("hotspot" in b && b.hotspot !== undefined) {
      const h = b.hotspot;
      requireCond(
        Array.isArray(h) &&
          h.length === 4 &&
          h.every((v) => isFiniteNumber(v) && v >= 0 && v <= 100) &&
          h[2]! > 0 &&
          h[3]! > 0 &&
          h[0]! + h[2]! <= 100 &&
          h[1]! + h[3]! <= 100,
        "Invalid hotspot percentages",
      );
    }
    requireCond(Array.isArray(b.edges), `${String(b.id)}: edges must be an array`);
    edgeGroups.push([
      b.edges as Array<Record<string, unknown>>,
      new Set([...mainIds, ...bNodes.map((n) => n.id as string)]),
    ]);
  }

  for (const [edges, visibleIds] of edgeGroups) {
    for (const e of edges) {
      requireCond(
        typeof e.from === "string" &&
          typeof e.to === "string" &&
          visibleIds.has(e.from) &&
          visibleIds.has(e.to),
        "Edge references a missing or collapsed node",
      );
      requireCond(
        Array.isArray(e.points) && e.points.length >= 2 && e.points.every(isPoint),
        "Invalid edge points",
      );
      requireCond(
        ["neutral", "error"].includes(typeof e.tone === "string" ? e.tone : "neutral"),
        "Only failures use semantic edge colors",
      );
      requireCond(
        !e.label || (typeof e.label === "string" && isPoint(e.labelAt)),
        "A labeled edge needs labelAt",
      );
    }
  }

  if (doc.nodeAliases !== undefined) {
    requireCond(
      doc.nodeAliases !== null &&
        typeof doc.nodeAliases === "object" &&
        !Array.isArray(doc.nodeAliases) &&
        Object.values(doc.nodeAliases as Record<string, unknown>).every(
          (target) => typeof target === "string" && idSet.has(target),
        ),
      "Unknown alias target",
    );
  }

  const files = new Map<string, string>();
  const screenEntries = Object.entries(screens);
  let allHaveLight = true;
  let allHaveDark = true;

  for (const [key, screen] of screenEntries) {
    const variants = screen?.variants as Record<string, Record<string, unknown>> | undefined;
    requireCond(
      variants && typeof variants === "object" && !Array.isArray(variants),
      `${key}: variants must be an object`,
    );
    const themeKeys = Object.keys(variants).filter((k) => variants[k] !== undefined);
    requireCond(
      themeKeys.length >= 1 && themeKeys.every((k) => ALLOWED_THEMES.has(k as JourneyTheme)),
      `${key}: at least one light or dark capture is required (unknown theme variants are not allowed)`,
    );
    requireCond(
      PLATFORMS.has(typeof screen.platform === "string" ? screen.platform : "desktop-web"),
      `${key}: platform must be desktop-web or mobile`,
    );

    if (!variants.light) allHaveLight = false;
    if (!variants.dark) allHaveDark = false;

    for (const theme of themeKeys as JourneyTheme[]) {
      const v = variants[theme]!;
      requireCond(
        typeof v?.src === "string" && v.src.length > 0 && !v.src.includes("\\"),
        `${key}: capture path must be inside assets/`,
      );
      const parts = v.src.split("/").filter(Boolean);
      requireCond(
        !NodePath.isAbsolute(v.src) &&
          parts[0] === "assets" &&
          parts.every((segment) => !segment.startsWith(".") && segment !== ".."),
        `${key}: capture path must be inside assets/`,
      );
      requireCond(
        isFiniteNumber(v.width) && v.width > 0 && isFiniteNumber(v.height) && v.height > 0,
        `${key}: invalid image dimensions`,
      );
      const ext = NodePath.extname(v.src).toLowerCase();
      const expectedFormat = expectedFormatForExt(ext);
      requireCond(
        RASTER_EXTS.has(ext) && expectedFormat !== null,
        `${key}: use raster screenshots`,
      );
      requireCond(
        typeof v.sha256 === "string" && SHA256_HEX_RE.test(v.sha256),
        `${key}/${theme}: invalid sha256 checksum`,
      );

      const provenance = (v.provenance ?? {}) as Record<string, unknown>;
      requireCond(
        (["sourceRevision", "device", "runtime", "locale", "captureDate"] as const).every((k) =>
          isNonEmptyString(provenance[k]),
        ),
        `${key}/${theme}: missing capture provenance`,
      );
      requireCond(
        provenance.capture === undefined || isNonEmptyString(provenance.capture),
        `${key}/${theme}: capture method must be a non-empty string`,
      );
      requireCond(
        typeof provenance.fixture === "boolean" && provenance.theme === theme,
        `${key}/${theme}: declare fixture and theme`,
      );

      if (checkFiles) {
        requireCond(
          Boolean(baseDir && realBaseDir),
          `${key}: baseDir is required to verify capture files`,
        );
        const normalizedSrc = parts.join("/");
        const imagePath = NodePath.resolve(baseDir!, normalizedSrc);
        requireCond(isSubPath(imagePath, baseDir!), `${key}: missing or external capture`);
        let realImagePath: string;
        let info;
        try {
          realImagePath = await NodeFSP.realpath(imagePath);
          info = await NodeFSP.stat(realImagePath);
        } catch {
          throw new Error(`${key}: missing or external capture`);
        }
        requireCond(isSubPath(realImagePath, realBaseDir!), `${key}: missing or external capture`);
        requireCond(info.isFile(), `${key}: missing or external capture`);
        const bytes = await NodeFSP.readFile(realImagePath);
        requireCond(sha256(bytes) === v.sha256, `${key}/${theme}: screenshot checksum mismatch`);
        let measured;
        try {
          measured = readImageDimensions(bytes);
        } catch {
          throw new Error(`${key}/${theme}: invalid raster image`);
        }
        requireCond(
          measured.format === expectedFormat,
          `${key}/${theme}: screenshot format (${measured.format}) does not match file extension (${ext})`,
        );
        requireCond(
          measured.width === v.width && measured.height === v.height,
          `${key}/${theme}: declared dimensions (${v.width}x${v.height}) do not match actual image (${measured.width}x${measured.height})`,
        );
        files.set(normalizedSrc, realImagePath);
      }
    }
  }

  let themes: JourneyTheme[];
  if (screenEntries.length === 0) {
    themes = ["light", "dark"];
  } else {
    requireCond(
      allHaveLight || allHaveDark,
      "Inconsistent screen themes: provide at least one shared theme across every screen, or pair light and dark on every screen",
    );
    themes = [
      ...(allHaveLight ? (["light"] as const) : []),
      ...(allHaveDark ? (["dark"] as const) : []),
    ];
  }

  return {
    files,
    themes,
    defaultTheme: themes[0]!,
  };
}

function sanitizeProvenance(provenance: JourneyProvenance) {
  return {
    sourceRevision: provenance.sourceRevision,
    device: provenance.device,
    runtime: provenance.runtime,
    locale: provenance.locale,
    captureDate: provenance.captureDate,
    fixture: provenance.fixture,
    theme: provenance.theme,
    ...(provenance.capture !== undefined ? { capture: provenance.capture } : {}),
  };
}

function runtimeData(
  data: JourneyDocument,
  themes: ReadonlyArray<JourneyTheme>,
  defaultTheme: JourneyTheme,
  lqipBySrc = new Map<string, number>(),
) {
  const screens: Record<string, unknown> = {};
  for (const [key, screen] of Object.entries(data.screens)) {
    const variants: Record<string, unknown> = {};
    for (const theme of themes) {
      const v = screen.variants[theme];
      if (!v) continue;
      const version = String(v.sha256).slice(0, 10);
      const normalizedSrc = v.src.split("/").filter(Boolean).join("/");
      const entry: Record<string, unknown> = {
        src: `${encodeRelativeUrlPath(normalizedSrc)}?v=${version}`,
        width: v.width,
        height: v.height,
        sha256: String(v.sha256).slice(0, 12),
        provenance: sanitizeProvenance(v.provenance),
      };
      const lqip = Number.isInteger(v.lqip) ? v.lqip : lqipBySrc.get(normalizedSrc);
      if (lqip !== undefined && Number.isInteger(lqip) && lqip >= -524288 && lqip <= 524287) {
        entry.lqip = lqip;
      }
      variants[theme] = entry;
    }
    const { variants: _ignored, ...rest } = screen;
    screens[key] = { ...rest, variants };
  }
  const evidence: JourneyEvidence | undefined = data.evidence;
  return {
    ...data,
    themes,
    defaultTheme,
    ...(evidence !== undefined ? { evidence } : {}),
    screens,
  };
}

function openingPreloads(
  data: {
    readonly graph: JourneyDocument["graph"];
    readonly screens: Record<
      string,
      { readonly variants?: Record<string, { readonly src?: string }> }
    >;
  },
  theme: JourneyTheme,
  limit = 3,
): string[] {
  const candidates: Array<[number, string]> = [];
  for (const node of data.graph.nodes) {
    if (node.kind !== "screen" || !node.screen) continue;
    if (node.x < 1400 && node.y < 900) {
      const src = data.screens[node.screen]?.variants?.[theme]?.src;
      if (src) candidates.push([node.x + node.y, src]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0]);
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const [, src] of candidates) {
    if (!seen.has(src)) {
      seen.add(src);
      urls.push(src);
    }
    if (urls.length >= limit) break;
  }
  return urls;
}

function renderThemeInitScript(
  themes: ReadonlyArray<JourneyTheme>,
  defaultTheme: JourneyTheme,
  darkPreloads: ReadonlyArray<string>,
): string {
  if (themes.length <= 1) {
    return `(function(){document.documentElement.dataset.theme=${JSON.stringify(defaultTheme)};})();\n`;
  }
  const safeDark = JSON.stringify(darkPreloads).replaceAll("<", "\\u003c");
  return (
    `(function(){try{var t=localStorage.getItem('journey-theme')==='dark'?'dark':'light';document.documentElement.dataset.theme=t;` +
    `if(t==='dark'){for(var h of ${safeDark}){var l=document.createElement('link');l.rel='preload';l.as='image';l.fetchPriority='high';l.href=h;document.head.appendChild(l);}}` +
    `}catch(e){document.documentElement.dataset.theme=${JSON.stringify(defaultTheme)};}})();\n`
  );
}

function renderHtml(options: {
  readonly title: string;
  readonly themeInitHref: string;
  readonly cssHref: string;
  readonly fontHref: string;
  readonly dataHref: string;
  readonly jsHref: string;
  readonly preloads: ReadonlyArray<string>;
}): string {
  const preloadTags = options.preloads
    .map(
      (href) => `<link rel="preload" href="${escapeHtml(href)}" as="image" fetchpriority="high"/>`,
    )
    .join("");
  return (
    "<!DOCTYPE html>" +
    '<html lang="en">' +
    "<head>" +
    '<meta charset="utf-8"/>' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"/>' +
    `<title>${escapeHtml(options.title)}</title>` +
    '<link rel="icon" href="data:,"/>' +
    `<script src="${escapeHtml(options.themeInitHref)}"></script>` +
    `<link rel="preload" href="${escapeHtml(options.fontHref)}" as="font" type="font/woff2" crossorigin=""/>` +
    `<link rel="stylesheet" href="${escapeHtml(options.cssHref)}"/>` +
    `<link rel="preload" href="${escapeHtml(options.dataHref)}" as="script"/>` +
    `<link rel="preload" href="${escapeHtml(options.jsHref)}" as="script"/>` +
    preloadTags +
    "</head>" +
    "<body>" +
    '<main id="journey" class="is-loading">' +
    '<div class="journey-loader" role="status" aria-live="polite">' +
    '<header class="journey-header"><div class="journey-title">' +
    '<p class="loader-label">Loading journey...</p>' +
    '<span class="loader-progress">0%</span>' +
    "</div></header></div>" +
    "</main>" +
    "<noscript>Enable JavaScript to view this journey</noscript>" +
    `<script src="${escapeHtml(options.dataHref)}" defer=""></script>` +
    `<script src="${escapeHtml(options.jsHref)}" defer=""></script>` +
    "</body>" +
    "</html>"
  );
}

export interface BuildJourneyOptions {
  readonly input: string | JourneyDocument;
  readonly output: string;
  readonly baseDir?: string | undefined;
  readonly staticDir?: string | undefined;
}

/**
 * Build a portable, zero-dependency, offline static review site from a Journey v2 JSON file or object.
 */
interface StagedJourneyPublish {
  readonly targetPath: string;
  readonly content: string;
}

async function buildJourneyInternal(
  options: BuildJourneyOptions,
  stagedJourney?: StagedJourneyPublish,
): Promise<JourneyBuildResult> {
  requireCond(options && options.output, "output directory is required");
  const outputDir = NodePath.resolve(options.output);
  const viewerDir = await resolveViewerDir(options.staticDir);
  requireCond(
    !isSubPath(outputDir, sourceViewerDir()),
    "Export outside the viewer asset directory",
  );
  requireCond(!isSubPath(outputDir, viewerDir), "Export outside the viewer asset directory");

  let data: JourneyDocument;
  let baseDir: string;
  let inputBytes: Buffer;
  if (typeof options.input === "string") {
    const sourcePath = NodePath.resolve(options.input);
    requireCond(
      !isSubPath(sourcePath, outputDir),
      "Output directory must be separate from the source journey file",
    );
    inputBytes = await NodeFSP.readFile(sourcePath);
    data = JSON.parse(inputBytes.toString("utf-8")) as JourneyDocument;
    baseDir = options.baseDir ? NodePath.resolve(options.baseDir) : NodePath.dirname(sourcePath);
  } else {
    data = options.input;
    inputBytes = Buffer.from(JSON.stringify(data, null, 2) + "\n", "utf-8");
    baseDir = options.baseDir ? NodePath.resolve(options.baseDir) : process.cwd();
  }
  requireCond(
    !isSubPath(baseDir, outputDir),
    "Output directory must be separate from the source journey directory",
  );

  // Validate everything before creating or modifying any destination files.
  const { files, themes, defaultTheme } = await validateJourney(data, {
    baseDir,
    checkFiles: true,
  });
  for (const imagePath of files.values()) {
    requireCond(
      !isSubPath(imagePath, outputDir),
      "Output directory cannot overlap source screenshot assets",
    );
  }
  await assertSafeOutputTarget(outputDir);
  if (stagedJourney) {
    requireCond(
      !isSubPath(stagedJourney.targetPath, outputDir),
      "Output directory cannot contain journey.json",
    );
    await assertNotSymlinkFile(stagedJourney.targetPath);
  }

  const outputParent = NodePath.dirname(outputDir);
  await NodeFSP.mkdir(outputParent, { recursive: true });
  const stageDir = await NodeFSP.mkdtemp(NodePath.join(outputParent, ".ui-review-stage-"));
  let stagedMoved = false;
  let tmpJourney: string | null = null;
  let journeyMoved = false;

  try {
    const generatedFiles: Record<string, string> = {};
    const recordFile = async (relativePosixPath: string, bytes?: Buffer) => {
      const content = bytes ?? (await NodeFSP.readFile(NodePath.join(stageDir, relativePosixPath)));
      const digest = sha256(content);
      generatedFiles[relativePosixPath] = digest;
      return digest;
    };

    const lqipBySrc = new Map<string, number>();
    for (const [src, imagePath] of files.entries()) {
      const target = NodePath.resolve(stageDir, src);
      requireCond(isSubPath(target, stageDir), "Output asset escapes export directory");
      await NodeFSP.mkdir(NodePath.dirname(target), { recursive: true });
      const imageBytes = await NodeFSP.readFile(imagePath);
      await NodeFSP.writeFile(target, imageBytes);
      await recordFile(src, imageBytes);
      if (NodePath.extname(src).toLowerCase() === ".png") {
        const lqip = computePngLqip(imageBytes);
        if (lqip !== null) lqipBySrc.set(src, lqip);
      }
    }

    const fontSrcPath = NodePath.join(viewerDir, FONT_FILE);
    const noticesSrcPath = NodePath.join(viewerDir, NOTICES_FILE);
    const cssSrcPath = NodePath.join(viewerDir, "viewer.css");
    const jsSrcPath = NodePath.join(viewerDir, "runtime.js");

    const [fontBytes, noticesBytes, cssSrcBytes, jsSrcBytes] = await Promise.all([
      NodeFSP.readFile(fontSrcPath),
      NodeFSP.readFile(noticesSrcPath),
      NodeFSP.readFile(cssSrcPath),
      NodeFSP.readFile(jsSrcPath),
    ]);

    await NodeFSP.writeFile(NodePath.join(stageDir, FONT_FILE), fontBytes);
    const fontDigest = await recordFile(FONT_FILE, fontBytes);
    const fontHref = `${FONT_FILE}?v=${fontDigest.slice(0, 12)}`;

    await NodeFSP.writeFile(NodePath.join(stageDir, NOTICES_FILE), noticesBytes);
    await recordFile(NOTICES_FILE, noticesBytes);

    const rawCss = cssSrcBytes
      .toString("utf-8")
      .replace(/\/\* @standalone-(?:start|end) \*\/\r?\n?/g, "");
    const cssOut = Buffer.from(
      minifyCss(rawCss.replaceAll(`url("${FONT_FILE}")`, `url("${fontHref}")`)),
      "utf-8",
    );
    await NodeFSP.writeFile(NodePath.join(stageDir, "journey.css"), cssOut);
    const cssHref = `journey.css?v=${(await recordFile("journey.css", cssOut)).slice(0, 12)}`;

    const rawJs =
      "(() => {\n" +
      jsSrcBytes
        .toString("utf-8")
        .replace("export function mountJourney(", "function mountJourney(") +
      "\n  mountJourney(document.getElementById('journey'), window.JOURNEY, { standalone: true });\n" +
      "})();\n";
    const jsOut = Buffer.from(rawJs, "utf-8");
    await NodeFSP.writeFile(NodePath.join(stageDir, "journey.js"), jsOut);
    const jsHref = `journey.js?v=${(await recordFile("journey.js", jsOut)).slice(0, 12)}`;

    const lean = runtimeData(data, themes, defaultTheme, lqipBySrc);
    const dataScript = "journey-data.js";
    const safeJson = JSON.stringify(lean).replaceAll("<", "\\u003c");
    const dataOut = Buffer.from(`window.JOURNEY = ${safeJson};\n`, "utf-8");
    await NodeFSP.writeFile(NodePath.join(stageDir, dataScript), dataOut);
    const dataHref = `${dataScript}?v=${(await recordFile(dataScript, dataOut)).slice(0, 12)}`;

    const leanForPreloads = lean as {
      readonly graph: JourneyDocument["graph"];
      readonly screens: Record<
        string,
        { readonly variants?: Record<string, { readonly src?: string }> }
      >;
    };
    const primaryPreloads = openingPreloads(leanForPreloads, defaultTheme);
    const darkPreloads =
      themes.includes("dark") && defaultTheme !== "dark"
        ? openingPreloads(leanForPreloads, "dark")
        : [];
    const themeInitScript = "theme-init.js";
    const themeInitOut = Buffer.from(
      renderThemeInitScript(themes, defaultTheme, darkPreloads),
      "utf-8",
    );
    await NodeFSP.writeFile(NodePath.join(stageDir, themeInitScript), themeInitOut);
    const themeInitHref = `${themeInitScript}?v=${(await recordFile(themeInitScript, themeInitOut)).slice(0, 12)}`;

    const htmlOut = Buffer.from(
      renderHtml({
        title: data.title,
        themeInitHref,
        cssHref,
        fontHref,
        dataHref,
        jsHref,
        preloads: primaryPreloads,
      }),
      "utf-8",
    );
    await NodeFSP.writeFile(NodePath.join(stageDir, "index.html"), htmlOut);
    await recordFile("index.html", htmlOut);

    const sortedEntries = Object.entries(generatedFiles).sort(([a], [b]) => a.localeCompare(b));
    const orderedFiles = Object.fromEntries(sortedEntries);
    const buildId = computeBuildId(orderedFiles);
    const manifest = {
      journey: data.id,
      buildId,
      inputSHA256: sha256(inputBytes),
      frameworkSHA256: {
        "runtime.js": sha256(jsSrcBytes),
        "viewer.css": sha256(cssSrcBytes),
        [FONT_FILE]: sha256(fontBytes),
        [NOTICES_FILE]: sha256(noticesBytes),
      },
      screenshots: files.size,
      themes,
      files: orderedFiles,
    };
    await NodeFSP.writeFile(
      NodePath.join(stageDir, "build-manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
      "utf-8",
    );

    // Stage journey.json beside its final path before publishing either output.
    if (stagedJourney) {
      tmpJourney = NodePath.join(
        NodePath.dirname(stagedJourney.targetPath),
        `.journey-${NodeCrypto.randomBytes(6).toString("hex")}.tmp`,
      );
      await NodeFSP.writeFile(tmpJourney, stagedJourney.content, "utf-8");
    }

    // Serialize publication and rollback for shared destinations so concurrent builds cannot race.
    const lockKeys = [outputDir, ...(stagedJourney ? [stagedJourney.targetPath] : [])];
    await withDestinationLock(lockKeys, async () => {
      const hadExistingOutput = await assertSafeOutputTarget(outputDir);
      if (stagedJourney) {
        await assertNotSymlinkFile(stagedJourney.targetPath);
      }

      let backupDir: string | null = null;
      if (hadExistingOutput) {
        backupDir = NodePath.join(
          outputParent,
          `.ui-review-prev-${NodeCrypto.randomBytes(6).toString("hex")}`,
        );
        await NodeFSP.rename(outputDir, backupDir);
      }

      try {
        await NodeFSP.rename(stageDir, outputDir);
        stagedMoved = true;
        if (stagedJourney && tmpJourney) {
          await NodeFSP.rename(tmpJourney, stagedJourney.targetPath);
          journeyMoved = true;
        }
      } catch (error) {
        if (stagedMoved) {
          await NodeFSP.rename(outputDir, stageDir).catch(() => undefined);
          stagedMoved = false;
        }
        if (backupDir) {
          await NodeFSP.rename(backupDir, outputDir).catch(() => undefined);
        }
        throw error;
      }

      if (backupDir) {
        await NodeFSP.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
      }
    });

    return {
      id: data.id,
      outputDir,
      indexPath: NodePath.join(outputDir, "index.html"),
      screenshots: files.size,
      themes,
      defaultTheme,
      manifest,
    };
  } finally {
    if (!stagedMoved) {
      await NodeFSP.rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
    }
    if (tmpJourney && !journeyMoved) {
      await NodeFSP.rm(tmpJourney, { force: true }).catch(() => undefined);
    }
  }
}

/**
 * Build a portable, zero-dependency, offline static review site from a Journey v2 JSON file or object.
 */
export async function buildJourney(options: BuildJourneyOptions): Promise<JourneyBuildResult> {
  return buildJourneyInternal(options);
}

export async function buildOrLayoutJourney(options: {
  readonly inputPath: string;
  readonly outputDir: string;
  readonly spineGap?: number | undefined;
  readonly maxBranchCols?: number | undefined;
  readonly staticDir?: string | undefined;
}): Promise<JourneyBuildResult & { readonly journeyPath: string }> {
  const resolvedInput = NodePath.resolve(options.inputPath);
  const baseDir = NodePath.dirname(resolvedInput);
  const raw = JSON.parse(await NodeFSP.readFile(resolvedInput, "utf-8")) as unknown;
  const concise = isConciseJourneySpec(raw);
  const journeyPath = concise ? NodePath.join(baseDir, "journey.json") : resolvedInput;

  const document = concise
    ? await layoutJourney(raw as JourneySpec, {
        baseDir,
        spineGap: options.spineGap,
        maxBranchCols: options.maxBranchCols,
      })
    : (raw as JourneyDocument);

  const built = await buildJourneyInternal(
    {
      input: document,
      output: options.outputDir,
      baseDir,
      staticDir: options.staticDir,
    },
    concise
      ? {
          targetPath: journeyPath,
          content: JSON.stringify(document, null, 2) + "\n",
        }
      : undefined,
  );

  return {
    ...built,
    journeyPath,
  };
}
