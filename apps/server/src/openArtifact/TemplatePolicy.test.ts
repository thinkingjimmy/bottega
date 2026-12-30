/**
 * [INPUT]: Official marketplace snapshot 2a5b87029fc2 fixtures, synthetic malicious packages, and TemplatePolicy functions.
 * [OUTPUT]: Deterministic unit tests for base normalization, single-source ref checks, snapshot screening, full-package static scanning, ZIP inspection, and host metadata sanitization.
 * [POS]: Unit test suite beside `TemplatePolicy.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import {
  ALLOWED_TEMPLATE_BASES,
  OFFICIAL_MARKETPLACE_NAME,
  isOfficialMarketplaceEntryKey,
  isSafeRelativeAssetPath,
  isSafeRelativeMarketplaceRef,
  normalizeBases,
  sanitizeTemplateMetadataForHost,
  scanTemplatePackage,
  scanTemplateZipBuffer,
  screenMarketplaceEntry,
  type RawMarketplaceEntryForScreening,
} from "./TemplatePolicy.ts";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: ReadonlyArray<readonly [string, string]>): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const dataBytes = Buffer.from(text, "utf8");
    const checksum = crc32(dataBytes);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(dataBytes.length, 18);
    localHeader.writeUInt32LE(dataBytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBytes, dataBytes);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(dataBytes.length, 20);
    centralHeader.writeUInt32LE(dataBytes.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + dataBytes.length;
  }
  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...localParts, centralDir, eocd]));
}

// Official marketplace snapshot 2a5b87029fc2 (5 real entries).
const SNAPSHOT_2A5B87029FC2_ENTRIES: ReadonlyArray<RawMarketplaceEntryForScreening> = [
  {
    slug: "podcast-digest",
    marketplace: OFFICIAL_MARKETPLACE_NAME,
    ref: { source: "./types/podcast-digest" },
    base: ["docs"],
    network: [],
    capabilities: [],
    files: [
      { path: "artifact-type.json" },
      { path: "SKILL.md" },
      { path: "icon.svg" },
      { path: "reference/visuals-and-media.md" },
      { path: "preview/01.webp" },
    ],
  },
  {
    slug: "explainer-video",
    marketplace: OFFICIAL_MARKETPLACE_NAME,
    ref: { source: "./types/explainer-video" },
    base: ["motion"],
    network: [],
    capabilities: [],
    files: [
      { path: "artifact-type.json" },
      { path: "SKILL.md" },
      { path: "icon.svg" },
      { path: "preview/01.webp" },
    ],
  },
  {
    slug: "slides-pitch",
    marketplace: OFFICIAL_MARKETPLACE_NAME,
    ref: { source: "./types/slides-pitch" },
    base: ["slides"],
    network: [],
    capabilities: [],
    files: [
      { path: "artifact-type.json" },
      { path: "SKILL.md" },
      { path: "icon.svg" },
      { path: "starter/project/deck.json" },
      { path: "starter/project/slides/01-cover.html" },
      { path: "starter/project/_blobs/bg.svg" },
    ],
  },
  {
    slug: "xhs-book-cards",
    marketplace: OFFICIAL_MARKETPLACE_NAME,
    ref: { source: "./types/xhs-book-cards" },
    base: ["design"],
    network: [],
    capabilities: [],
    files: [
      { path: "artifact-type.json" },
      { path: "SKILL.md" },
      { path: "icon.svg" },
      { path: "starter/project/canvas.json" },
      { path: "starter/project/01-cover.dc.html" },
    ],
  },
  {
    slug: "translate",
    marketplace: OFFICIAL_MARKETPLACE_NAME,
    ref: { source: "./types/translate" },
    base: ["docs", "page"],
    network: [],
    capabilities: [],
    files: [
      { path: "artifact-type.json" },
      { path: "SKILL.md" },
      { path: "starter/page/index.html" },
    ],
  },
  {
    slug: "architecture-diagram",
    marketplace: OFFICIAL_MARKETPLACE_NAME,
    ref: { source: "./types/architecture-diagram" },
    base: ["whiteboard", "design", "page"],
    network: [],
    capabilities: [],
    files: [
      { path: "artifact-type.json" },
      { path: "SKILL.md" },
      { path: "starter/design/01.dc.html" },
      { path: "starter/page/arch.js" },
    ],
  },
];

const CLEAN_SVG_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><rect width="20" height="20" x="2" y="2" rx="4" stroke="currentColor" stroke-width="2"/></svg>';

it("screens official marketplace entries deterministically", () => {
  expect(SNAPSHOT_2A5B87029FC2_ENTRIES.map((entry) => entry.slug)).toEqual([
    "podcast-digest",
    "explainer-video",
    "slides-pitch",
    "xhs-book-cards",
    "translate",
    "architecture-diagram",
  ]);
  expect(ALLOWED_TEMPLATE_BASES.size).toBe(8);
  expect(ALLOWED_TEMPLATE_BASES.has("page")).toBe(false);

  const decisions = Object.fromEntries(
    SNAPSHOT_2A5B87029FC2_ENTRIES.map((entry) => [entry.slug, screenMarketplaceEntry(entry)]),
  );

  expect(decisions["podcast-digest"]).toMatchObject({
    includeInCatalog: true,
    includeInQuickstart: true,
    base: "docs",
    compatibility: { status: "compatible" },
  });
  expect(decisions["explainer-video"]).toMatchObject({
    includeInCatalog: true,
    includeInQuickstart: true,
    base: "motion",
    compatibility: { status: "compatible" },
  });
  expect(decisions["slides-pitch"]).toMatchObject({
    includeInCatalog: true,
    includeInQuickstart: true,
    base: "slides",
    compatibility: { status: "compatible" },
  });
  expect(decisions["xhs-book-cards"]).toMatchObject({
    includeInCatalog: true,
    includeInQuickstart: false,
    base: "design",
    compatibility: {
      status: "incompatible",
      reasonCode: "starter_contains_script_or_external_resource",
    },
  });
  // `translate` declares ["docs", "page"] with starter/page/index.html; trimming to offered bases unlocks it on `docs`.
  expect(decisions["translate"]).toMatchObject({
    includeInCatalog: true,
    includeInQuickstart: true,
    base: "docs",
    compatibility: { status: "compatible" },
  });
  // `architecture-diagram` declares ["whiteboard", "design", "page"] -> 2 offered bases -> excluded as multi-base.
  expect(decisions["architecture-diagram"]).toMatchObject({
    includeInCatalog: false,
    includeInQuickstart: false,
    base: null,
    compatibility: { status: "incompatible", reasonCode: "multiple_bases" },
  });
});

it("normalizes base fields and enforces official single-source relative paths", () => {
  expect(normalizeBases("docs")).toEqual(["docs"]);
  expect(normalizeBases(["docs", " docs ", "motion"])).toEqual(["docs", "motion"]);
  expect(normalizeBases(null)).toEqual([]);

  expect(isOfficialMarketplaceEntryKey("podcast-digest@open-artifacts")).toBe(true);
  expect(isOfficialMarketplaceEntryKey("podcast-digest@third-party")).toBe(false);
  expect(isOfficialMarketplaceEntryKey("../escape@open-artifacts")).toBe(false);

  expect(isSafeRelativeMarketplaceRef({ source: "./types/podcast-digest" })).toBe(true);
  expect(isSafeRelativeMarketplaceRef({ kind: "folder", path: "types/explainer-video" })).toBe(
    true,
  );
  expect(isSafeRelativeMarketplaceRef({ source: "github:other/repo/types/foo" })).toBe(false);
  expect(isSafeRelativeMarketplaceRef({ package: "https://evil.example/pkg.zip" })).toBe(false);
  expect(isSafeRelativeMarketplaceRef({ source: "../outside" })).toBe(false);
  expect(isSafeRelativeAssetPath("preview/01.webp")).toBe(true);
  expect(isSafeRelativeAssetPath("https://evil.example/01.webp")).toBe(false);
  expect(isSafeRelativeAssetPath("../secret.png")).toBe(false);
});

it("passes podcast-digest and explainer-video packages with zero false positives on icon.svg and rejects xhs-book-cards and script/external payloads", () => {
  const podcastZip = buildStoredZip([
    [
      "podcast-digest/artifact-type.json",
      JSON.stringify({
        slug: "podcast-digest",
        uid: "ecf4de6f-0000-4000-8000-000000000001",
        name: "Podcast Digest",
        version: "2.7.0",
        description: "Turn podcast transcripts into structured docs.",
        base: "docs",
        network: [],
        capabilities: [],
      }),
    ],
    ["podcast-digest/SKILL.md", "# Podcast Digest\nSummarize transcript."],
    ["podcast-digest/icon.svg", CLEAN_SVG_ICON],
  ]);
  expect(scanTemplateZipBuffer(podcastZip)).toMatchObject({
    allowed: true,
    base: "docs",
    bases: ["docs"],
  });

  const explainerZip = buildStoredZip([
    [
      "explainer-video/artifact-type.json",
      JSON.stringify({
        slug: "explainer-video",
        uid: "06204dc1-0000-4000-8000-000000000002",
        name: "Explainer Video",
        version: "1.1.0",
        description: "Animated motion explainer.",
        base: ["motion"],
      }),
    ],
    ["explainer-video/SKILL.md", "# Explainer Video"],
    ["explainer-video/icon.svg", CLEAN_SVG_ICON],
  ]);
  expect(scanTemplateZipBuffer(explainerZip)).toMatchObject({
    allowed: true,
    base: "motion",
  });

  const slidesZip = buildStoredZip([
    [
      "slides-pitch/artifact-type.json",
      JSON.stringify({
        slug: "slides-pitch",
        uid: "06204dc1-0000-4000-8000-000000000010",
        name: "Pitch Deck",
        version: "1.0.0",
        description: "Official Slides pitch deck.",
        base: ["slides"],
      }),
    ],
    ["slides-pitch/SKILL.md", "# Pitch Deck"],
    ["slides-pitch/icon.svg", CLEAN_SVG_ICON],
    [
      "slides-pitch/starter/project/deck.json",
      JSON.stringify({
        fonts: ["https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap"],
      }),
    ],
    [
      "slides-pitch/starter/project/slides/01-cover.html",
      '<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap"><style>@font-face{font-family:Inter;src:url("https://fonts.gstatic.com/s/inter/v18/test.woff2")}</style></head><body><h1>Hello</h1></body></html>',
    ],
    ["slides-pitch/starter/project/_blobs/bg.svg", CLEAN_SVG_ICON],
  ]);
  expect(scanTemplateZipBuffer(slidesZip)).toMatchObject({
    allowed: true,
    base: "slides",
    bases: ["slides"],
  });

  // Multi-base template with unoffered `page` starter script is trimmed to `docs` and allowed.
  const translateZip = buildStoredZip([
    [
      "translate/artifact-type.json",
      JSON.stringify({
        slug: "translate",
        uid: "06204dc1-0000-4000-8000-000000000011",
        name: "Translate",
        version: "2.4.0",
        description: "Bilingual doc or page.",
        base: ["docs", "page"],
      }),
    ],
    ["translate/SKILL.md", "# Translate"],
    ["translate/icon.svg", CLEAN_SVG_ICON],
    ["translate/starter/docs/content.md", "# Draft\n"],
    ["translate/starter/page/index.html", "<html><body><script>alert(1)</script></body></html>"],
  ]);
  expect(scanTemplateZipBuffer(translateZip)).toMatchObject({
    allowed: true,
    base: "docs",
    bases: ["docs"],
    starterFiles: ["starter/docs/content.md"],
  });

  // Non-Google-Fonts external links, entity-encoded scripts, script payloads in starter JSON,
  // Slides deck.json non-Google font href, HTML srcset, CSS @import without whitespace,
  // Docs Markdown images, Google Fonts on non-Slides bases, and script-free .dc.html stay rejected.
  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/slides/01.html",
          content: '<link rel="stylesheet" href="https://evil.example/fonts.css">',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/deck.json",
          content: JSON.stringify({
            faces: { custom: { family: "Evil", href: "https://evil.example/font.css" } },
          }),
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/slides/01.html",
          content: '<img srcset="local.png 1x, https://evil.example/track.png 2x">',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/deck.css",
          content: '@import"https://evil.example/a.css";',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [
        {
          path: "starter/content.md",
          content: "# Doc\n\n![tracker](https://evil.example/pixel.png)\n",
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [
        {
          path: "starter/content.md",
          content: "# Doc\n\n![tracker][img1]\n\n[img1]: https://evil.example/pixel.png\n",
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  // Reversed meta refresh attributes, CSS image-set() strings, and nested-bracket Markdown images.
  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/slides/01.html",
          content: '<meta content="0;url=https://evil.example/pwn" http-equiv="refresh">',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/deck.css",
          content:
            '.hero { background-image: image-set(url("local.png") 1x, "https://evil.example/bg-2x.png" 2x); }',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [
        {
          path: "starter/content.md",
          content: "# Doc\n\n![chart [Q4]](https://evil.example/chart.png)\n",
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  // Google Fonts exception applies strictly to Slides, not other bases.
  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [
        {
          path: "starter/page.html",
          content: '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  // Script-free .dc.html starter files are still rejected by filename in package scans.
  expect(
    scanTemplatePackage({
      manifest: { base: ["design"] },
      files: [
        {
          path: "starter/project/01-plain.dc.html",
          content: "<!doctype html><html><body><div>Plain canvas card</div></body></html>",
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/slides/01.html",
          content: '<a href="&#106;avascript:alert(1)">click</a>',
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["slides"] },
      files: [
        {
          path: "starter/project/deck.json",
          content: JSON.stringify({ title: "<script>alert(1)</script>" }),
        },
      ],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  const xhsZip = buildStoredZip([
    [
      "xhs-book-cards/artifact-type.json",
      JSON.stringify({
        slug: "xhs-book-cards",
        uid: "06b397de-0000-4000-8000-000000000003",
        name: "XHS Book Cards",
        version: "2.6.0",
        description: "Book cards.",
        base: ["design"],
      }),
    ],
    [
      "xhs-book-cards/starter/project/01-cover.dc.html",
      '<html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans"></head><body><script>DCLogic.init()</script></body></html>',
    ],
  ]);
  expect(scanTemplateZipBuffer(xhsZip)).toMatchObject({
    allowed: false,
    reasonCode: "starter_contains_script_or_external_resource",
  });

  // Executable script file rejection
  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [{ path: "starter/run.js", content: "console.log(1)" }],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "package_contains_script_file" });

  // Inline event handler, javascript: URI, CSS @import/url external links, page base, custom entry
  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [{ path: "icon.svg", content: '<svg onload="alert(1)"></svg>' }],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"] },
      files: [{ path: "starter/style.css", content: '@import url("https://cdn.example/a.css");' }],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "starter_contains_script_or_external_resource" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["page"] },
      files: [{ path: "SKILL.md", content: "# Page" }],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "unsupported_base" });

  expect(
    scanTemplatePackage({
      manifest: { base: ["docs"], entry: { start: "node index.js" } },
      files: [{ path: "SKILL.md", content: "# Custom entry" }],
    }),
  ).toMatchObject({ allowed: false, reasonCode: "has_custom_entry" });
});

it("sanitizes explainer-video voiceover metadata when voiceoverCapability is none and filters gallery.related", () => {
  const explainerSanitized = sanitizeTemplateMetadataForHost({
    slug: "explainer-video",
    description: "Configure voice in Settings → Models before recording.",
    related: ["podcast-digest", "xhs-book-cards", "translate"],
    inputs: [
      { id: "topic", label: "Topic", type: "longtext", required: true },
      {
        id: "voice",
        label: "Voiceover",
        type: "select",
        options: ["auto", "voice", "captions"],
        default: "auto",
        help: "Set up speech in Settings → Models → Media → Speech.",
      },
    ],
    i18n: {
      "zh-CN": {
        description: "可在设置 → 模型中配置配音。",
        inputs: {
          voice: {
            label: "配音",
            help: "请在设置 → 模型 → 媒体 → 语音中添加语音来源。",
          },
        },
      },
    },
    voiceoverCapability: "none",
    compatibleSlugs: new Set(["podcast-digest", "explainer-video"]),
  });

  expect(explainerSanitized.description).not.toContain("Settings → Models");
  expect(explainerSanitized.related).toEqual(["podcast-digest"]);
  const voiceField = explainerSanitized.inputs.find((f) => f.id === "voice");
  expect(voiceField).toMatchObject({
    default: "captions",
    lockedValue: "captions",
  });
  expect(voiceField?.help).not.toContain("Settings → Models");
  expect(explainerSanitized.i18n?.["zh-CN"]?.description).not.toContain("设置 → 模型");
  expect(explainerSanitized.i18n?.["zh-CN"]?.inputs?.voice?.help).not.toContain("设置 → 模型");

  // podcast-digest related ["translate", "xhs-book-cards"] filters down to []
  const podcastSanitized = sanitizeTemplateMetadataForHost({
    slug: "podcast-digest",
    description: "Digest podcasts.",
    related: ["translate", "xhs-book-cards"],
    inputs: [],
    voiceoverCapability: "none",
    compatibleSlugs: new Set(["podcast-digest", "explainer-video"]),
  });
  expect(podcastSanitized.related).toEqual([]);
});
