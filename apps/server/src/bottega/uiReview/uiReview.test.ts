/**
 * [INPUT]: Synthetic PNG/JPEG/WebP screenshots, concise specs, v2 journeys, UiReviewService, and UiReviewAssets.
 * [OUTPUT]: Unit and HTTP integration tests for single/dual-theme validation, layout, build, CSP, and security boundaries.
 * [POS]: Regression suite for Bottega's embedded ui-journey-review engine and signed local Browser panel route.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test fixtures create real temp directories, PNG/JPEG/WebP files, and symlinks.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeZlib from "node:zlib";
import * as EffectNodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { UI_REVIEW_GRANT_TTL_MS, UI_REVIEW_ROUTE_PREFIX } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpRouter from "effect/http/HttpRouter";
import * as TestClock from "effect/testing/TestClock";
import * as AssetSigner from "../../assets/AssetSigner.ts";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../config.ts";
import { buildJourney, buildOrLayoutJourney, validateJourney } from "./builder.ts";
import { computePngLqip, readImageDimensions } from "./image.ts";
import { layoutJourney } from "./layout.ts";
import type { JourneySpec } from "./types.ts";
import * as UiReviewAssets from "./UiReviewAssets.ts";
import { UiReviewService, layer as uiReviewServiceLayer } from "./UiReviewService.ts";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function makeSolidPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      raw[px] = rgb[0];
      raw[px + 1] = rgb[1];
      raw[px + 2] = rgb[2];
    }
  }
  const idat = NodeZlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function makeMinimalJpeg(width: number, height: number): Buffer {
  // SOI + SOF0 (length 11, precision 8, height, width, 1 component) + EOI
  const buf = Buffer.alloc(17);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0;
  buf.writeUInt16BE(11, 4);
  buf[6] = 8;
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[11] = 1;
  buf[12] = 1;
  buf[13] = 0x11;
  buf[14] = 0;
  buf[15] = 0xff;
  buf[16] = 0xd9;
  return buf;
}

function makeMinimalWebp(width: number, height: number): Buffer {
  // RIFF....WEBPVP8X (chunk size 10) + flags(4) + width-1(3 LE) + height-1(3 LE)
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

const defaultProvenance = {
  sourceRevision: "abc1234",
  device: "Desktop Browser 1440x900",
  runtime: "Bottega Browser panel",
  locale: "en-US",
  captureDate: "2026-04-01",
  fixture: true,
  capture: "preview_snapshot",
} as const;

function makeInMemorySecretStoreLayer() {
  const secrets = new Map<string, Uint8Array>();
  return Layer.succeed(
    ServerSecretStore.ServerSecretStore,
    ServerSecretStore.ServerSecretStore.of({
      get: (name) => Effect.succeed(Option.fromNullishOr(secrets.get(name))),
      set: (name, value) =>
        Effect.sync(() => {
          secrets.set(name, new Uint8Array(value));
        }),
      create: (name, value) =>
        Effect.sync(() => {
          secrets.set(name, new Uint8Array(value));
        }),
      remove: (name) =>
        Effect.sync(() => {
          secrets.delete(name);
        }),
      getOrCreateRandom: (name, byteLength) =>
        Effect.sync(() => {
          const existing = secrets.get(name);
          if (existing) return existing;
          const created = new Uint8Array(byteLength);
          for (let i = 0; i < byteLength; i++) created[i] = (i * 17 + 23) & 0xff;
          secrets.set(name, created);
          return created;
        }),
    }),
  );
}

async function withTempDir<A>(prefix: string, fn: (dir: string) => Promise<A>): Promise<A> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
}

it("reads PNG, JPEG, and WebP dimensions and computes a bounded Oklab LQIP for PNGs", () => {
  const png = makeSolidPng(32, 18, [220, 224, 232]);
  expect(readImageDimensions(png)).toEqual({ width: 32, height: 18, format: "png" });
  const lqip = computePngLqip(png);
  expect(Number.isInteger(lqip)).toBe(true);
  expect(lqip!).toBeGreaterThanOrEqual(-524288);
  expect(lqip!).toBeLessThanOrEqual(524287);

  expect(readImageDimensions(makeMinimalJpeg(640, 360))).toEqual({
    width: 640,
    height: 360,
    format: "jpeg",
  });
  expect(readImageDimensions(makeMinimalWebp(390, 844))).toEqual({
    width: 390,
    height: 844,
    format: "webp",
  });
  expect(() => readImageDimensions(Buffer.from("not an image"))).toThrow(
    /Unrecognized raster image format/,
  );
});

it("lays out, validates, and builds single-theme light-only journeys with zero remote URLs", async () => {
  await withTempDir("bottega-ui-review-light-", async (tempPath) => {
    const assetsDir = NodePath.join(tempPath, "assets");
    await NodeFSP.mkdir(assetsDir, { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "home-light.png"),
      makeSolidPng(48, 30, [245, 245, 245]),
    );
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "detail-light.png"),
      makeSolidPng(48, 30, [235, 238, 242]),
    );
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "error-light.png"),
      makeSolidPng(48, 30, [252, 235, 235]),
    );

    const spec: JourneySpec = {
      id: "single-light",
      title: "Single Theme Light Flow",
      subtitle: "Web · Light only",
      platform: "desktop-web",
      evidence: {
        scope: "Primary checkout flow on commit abc1234",
        verified: ["Home navigates to Detail", "Empty form renders validation error"],
        unverified: ["Dark mode not implemented"],
        limitations: ["Uses local seeded fixture"],
      },
      defaultProvenance,
      screens: {
        home: { title: "Home", variants: { light: { src: "assets/home-light.png" } } },
        detail: { title: "Detail", variants: { light: { src: "assets/detail-light.png" } } },
        error: { title: "Error", variants: { light: { src: "assets/error-light.png" } } },
      },
      nodes: [
        { id: "home", kind: "screen", title: "Home", state: "Loaded", screen: "home" },
        { id: "check", kind: "decision", title: "Valid input?" },
        { id: "detail", kind: "screen", title: "Detail", state: "Submitted", screen: "detail" },
        { id: "done", kind: "text", title: "Complete", state: "Confirmation sent" },
      ],
      edges: [
        { from: "home", to: "check", label: "Submit" },
        { from: "check", to: "detail", label: "Yes" },
        { from: "detail", to: "done" },
      ],
      branches: [
        {
          id: "validation-error",
          from: "home",
          title: "Validation error",
          action: "Invalid input",
          hotspot: [10, 20, 30, 15],
          nodes: [
            {
              id: "errScreen",
              kind: "screen",
              title: "Error",
              state: "Inline banner",
              screen: "error",
            },
          ],
          edges: [{ from: "home", to: "errScreen", label: "Missing field", tone: "error" }],
        },
      ],
    };

    const specPath = NodePath.join(tempPath, "spec.json");
    const outDir = NodePath.join(tempPath, "site");
    await NodeFSP.writeFile(specPath, JSON.stringify(spec, null, 2), "utf8");

    const built = await buildOrLayoutJourney({ inputPath: specPath, outputDir: outDir });
    expect(built.themes).toEqual(["light"]);
    expect(built.defaultTheme).toBe("light");
    expect(built.screenshots).toBe(3);
    expect(built.journeyPath).toBe(NodePath.join(tempPath, "journey.json"));

    const [html, themeInit, css, js, dataJs] = await Promise.all([
      NodeFSP.readFile(NodePath.join(outDir, "index.html"), "utf8"),
      NodeFSP.readFile(NodePath.join(outDir, "theme-init.js"), "utf8"),
      NodeFSP.readFile(NodePath.join(outDir, "journey.css"), "utf8"),
      NodeFSP.readFile(NodePath.join(outDir, "journey.js"), "utf8"),
      NodeFSP.readFile(NodePath.join(outDir, "journey-data.js"), "utf8"),
    ]);

    // Single-theme locks dataset.theme without touching localStorage.
    expect(themeInit).toContain('dataset.theme="light"');
    expect(themeInit).not.toContain("localStorage");
    // External script tags only (no inline script blocks).
    expect(html).not.toMatch(/<script[^>]*>[^<]+<\/script>/i);
    // Zero external HTTP(S) URLs anywhere in the offline bundle (other than the W3C SVG namespace URI in runtime.js).
    for (const text of [html, themeInit, css, dataJs]) {
      expect(text).not.toMatch(/https?:\/\//i);
    }
    const jsWithoutSvgNs = js
      .replaceAll("http://www.w3.org/2000/svg", "")
      .replaceAll("/^https:\\/\\/\\S+$/", "");
    expect(jsWithoutSvgNs).not.toMatch(/https?:\/\//i);
    // Runtime payload carries themes, provenance, short sha256, and evidence.
    const payload = JSON.parse(dataJs.replace(/^window\.JOURNEY = /, "").replace(/;\n$/, "")) as {
      themes: string[];
      defaultTheme: string;
      evidence: { verified: string[]; unverified: string[] };
      screens: Record<
        string,
        { variants: Record<string, { sha256: string; provenance: { theme: string } }> }
      >;
    };
    expect(payload.themes).toEqual(["light"]);
    expect(payload.defaultTheme).toBe("light");
    expect(payload.evidence.verified).toContain("Home navigates to Detail");
    expect(payload.evidence.unverified).toContain("Dark mode not implemented");
    expect(payload.screens.home?.variants.light?.provenance.theme).toBe("light");
    expect(payload.screens.home?.variants.dark).toBeUndefined();
  });
});

it("lays out and builds single-theme dark-only mobile journeys and dual-theme paired journeys without overlap", async () => {
  await withTempDir("bottega-ui-review-themes-", async (tempPath) => {
    const assetsDir = NodePath.join(tempPath, "assets");
    await NodeFSP.mkdir(assetsDir, { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "m1-dark.png"),
      makeSolidPng(20, 40, [24, 24, 28]),
    );
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "m2-dark.png"),
      makeSolidPng(20, 40, [30, 30, 36]),
    );
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "m1-light.png"),
      makeSolidPng(20, 40, [248, 248, 250]),
    );
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "m2-light.png"),
      makeSolidPng(20, 40, [240, 242, 246]),
    );

    // 1) Dark-only single theme
    const darkSpec: JourneySpec = {
      id: "dark-only",
      title: "Dark Only Mobile",
      platform: "mobile",
      defaultProvenance,
      screens: {
        s1: { title: "Launch", variants: { dark: { src: "assets/m1-dark.png" } } },
        s2: { title: "Feed", variants: { dark: { src: "assets/m2-dark.png" } } },
      },
      nodes: [
        { id: "launch", kind: "screen", title: "Launch", screen: "s1" },
        { id: "feed", kind: "screen", title: "Feed", screen: "s2" },
      ],
      edges: [{ from: "launch", to: "feed" }],
    };
    const darkJourney = await layoutJourney(darkSpec, { baseDir: tempPath });
    const darkOut = NodePath.join(tempPath, "site-dark");
    const darkBuilt = await buildJourney({
      input: darkJourney,
      output: darkOut,
      baseDir: tempPath,
    });
    expect(darkBuilt.themes).toEqual(["dark"]);
    expect(darkBuilt.defaultTheme).toBe("dark");
    const darkThemeInit = await NodeFSP.readFile(NodePath.join(darkOut, "theme-init.js"), "utf8");
    expect(darkThemeInit).toContain('dataset.theme="dark"');
    expect(darkThemeInit).not.toContain("localStorage");

    // 2) Dual-theme light + dark with two sibling branches
    const dualSpec: JourneySpec = {
      id: "dual-theme",
      title: "Dual Theme Flow",
      platform: "mobile",
      defaultProvenance,
      screens: {
        s1: {
          title: "Launch",
          variants: {
            light: { src: "assets/m1-light.png" },
            dark: { src: "assets/m1-dark.png" },
          },
        },
        s2: {
          title: "Feed",
          variants: {
            light: { src: "assets/m2-light.png" },
            dark: { src: "assets/m2-dark.png" },
          },
        },
      },
      nodes: [
        { id: "launch", kind: "screen", title: "Launch", screen: "s1" },
        { id: "feed", kind: "screen", title: "Feed", screen: "s2" },
      ],
      edges: [{ from: "launch", to: "feed" }],
      branches: [
        {
          id: "branch-a",
          from: "launch",
          title: "Empty state",
          action: "See empty",
          nodes: [{ id: "empty", kind: "screen", title: "Empty", screen: "s2" }],
          edges: [{ from: "launch", to: "empty" }],
        },
        {
          id: "branch-b",
          from: "launch",
          title: "Retry state",
          action: "See retry",
          nodes: [{ id: "retry", kind: "screen", title: "Retry", screen: "s2" }],
          edges: [{ from: "launch", to: "retry", tone: "error" }],
        },
      ],
    };
    const dualJourney = await layoutJourney(dualSpec, { baseDir: tempPath });
    const [branchA, branchB] = dualJourney.branches ?? [];
    expect(branchA && branchB).toBeTruthy();
    // Sibling branch bounding boxes must not overlap vertically or horizontally.
    const separated =
      branchA!.bounds.x + branchA!.bounds.width <= branchB!.bounds.x ||
      branchB!.bounds.x + branchB!.bounds.width <= branchA!.bounds.x ||
      branchA!.bounds.y + branchA!.bounds.height <= branchB!.bounds.y ||
      branchB!.bounds.y + branchB!.bounds.height <= branchA!.bounds.y;
    expect(separated).toBe(true);

    const dualOut = NodePath.join(tempPath, "site-dual");
    const dualBuilt = await buildJourney({
      input: dualJourney,
      output: dualOut,
      baseDir: tempPath,
    });
    expect(dualBuilt.themes).toEqual(["light", "dark"]);
    expect(dualBuilt.defaultTheme).toBe("light");
    expect(dualBuilt.screenshots).toBe(4);
    const dualThemeInit = await NodeFSP.readFile(NodePath.join(dualOut, "theme-init.js"), "utf8");
    expect(dualThemeInit).toContain("localStorage.getItem('journey-theme')");
  });
});

it("rejects missing images, path traversal, symlinks escaping baseDir, checksum mismatch, and disjoint themes", async () => {
  await withTempDir("bottega-ui-review-reject-", async (tempPath) => {
    const reviewDir = NodePath.join(tempPath, "review");
    const assetsDir = NodePath.join(reviewDir, "assets");
    await NodeFSP.mkdir(assetsDir, { recursive: true });
    const outsideFile = NodePath.join(tempPath, "secret.png");
    await NodeFSP.writeFile(outsideFile, makeSolidPng(16, 16, [10, 20, 30]));
    await NodeFSP.writeFile(
      NodePath.join(assetsDir, "ok.png"),
      makeSolidPng(16, 16, [200, 200, 200]),
    );
    await NodeFSP.symlink(outsideFile, NodePath.join(assetsDir, "escape.png"));

    // Missing file
    await expect(
      layoutJourney(
        {
          id: "missing",
          title: "Missing",
          defaultProvenance,
          screens: { a: { title: "A", variants: { light: { src: "assets/nope.png" } } } },
          nodes: [{ id: "a", kind: "screen", title: "A", screen: "a" }],
          edges: [],
        },
        { baseDir: reviewDir },
      ),
    ).rejects.toThrow(/missing or external capture/);

    // Path traversal
    await expect(
      layoutJourney(
        {
          id: "traverse",
          title: "Traverse",
          defaultProvenance,
          screens: { a: { title: "A", variants: { light: { src: "assets/../../secret.png" } } } },
          nodes: [{ id: "a", kind: "screen", title: "A", screen: "a" }],
          edges: [],
        },
        { baseDir: reviewDir },
      ),
    ).rejects.toThrow(/capture path must be inside assets/);

    // Symlink escaping reviewDir
    await expect(
      layoutJourney(
        {
          id: "symlink",
          title: "Symlink",
          defaultProvenance,
          screens: { a: { title: "A", variants: { light: { src: "assets/escape.png" } } } },
          nodes: [{ id: "a", kind: "screen", title: "A", screen: "a" }],
          edges: [],
        },
        { baseDir: reviewDir },
      ),
    ).rejects.toThrow(/missing or external capture/);

    // Disjoint single themes (screen A light-only, screen B dark-only)
    const disjointJourney = await layoutJourney(
      {
        id: "disjoint",
        title: "Disjoint",
        defaultProvenance,
        screens: {
          a: { title: "A", variants: { light: { src: "assets/ok.png" } } },
          b: { title: "B", variants: { dark: { src: "assets/ok.png" } } },
        },
        nodes: [
          { id: "a", kind: "screen", title: "A", screen: "a" },
          { id: "b", kind: "screen", title: "B", screen: "b" },
        ],
        edges: [{ from: "a", to: "b" }],
      },
      { baseDir: reviewDir },
    );
    await expect(validateJourney(disjointJourney, { baseDir: reviewDir })).rejects.toThrow(
      /Inconsistent screen themes/,
    );

    // Checksum mismatch
    const validJourney = await layoutJourney(
      {
        id: "tampered",
        title: "Tampered",
        defaultProvenance,
        screens: { a: { title: "A", variants: { light: { src: "assets/ok.png" } } } },
        nodes: [{ id: "a", kind: "screen", title: "A", screen: "a" }],
        edges: [],
      },
      { baseDir: reviewDir },
    );
    const tampered = {
      ...validJourney,
      screens: {
        a: {
          ...validJourney.screens.a!,
          variants: {
            light: {
              ...validJourney.screens.a!.variants.light!,
              sha256: "0".repeat(64),
            },
          },
        },
      },
    };
    await expect(validateJourney(tampered, { baseDir: reviewDir })).rejects.toThrow(
      /screenshot checksum mismatch/,
    );

    // Plain text masquerading as a PNG with matching sha256 and declared dimensions
    const fakePngBytes = Buffer.from("not a real png image", "utf8");
    const fakePngPath = NodePath.join(assetsDir, "fake.png");
    await NodeFSP.writeFile(fakePngPath, fakePngBytes);
    const fakePngSha = NodeCrypto.createHash("sha256").update(fakePngBytes).digest("hex");
    const fakePngDoc = {
      ...validJourney,
      screens: {
        a: {
          ...validJourney.screens.a!,
          variants: {
            light: {
              ...validJourney.screens.a!.variants.light!,
              src: "assets/fake.png",
              sha256: fakePngSha,
            },
          },
        },
      },
    };
    await expect(validateJourney(fakePngDoc, { baseDir: reviewDir })).rejects.toThrow(
      /invalid raster image/,
    );

    // Whitespace-only provenance fields must fail validation
    const blankProvDoc = {
      ...validJourney,
      screens: {
        a: {
          ...validJourney.screens.a!,
          variants: {
            light: {
              ...validJourney.screens.a!.variants.light!,
              provenance: {
                ...validJourney.screens.a!.variants.light!.provenance,
                sourceRevision: "   ",
              },
            },
          },
        },
      },
    };
    await expect(validateJourney(blankProvDoc, { baseDir: reviewDir })).rejects.toThrow(
      /missing capture provenance/,
    );

    // Failed rebuild must preserve previously valid journey.json
    const validSpecPath = NodePath.join(reviewDir, "spec.json");
    const siteOut = NodePath.join(reviewDir, "site");
    await NodeFSP.writeFile(
      validSpecPath,
      JSON.stringify({
        id: "preserve-valid",
        title: "Preserve Valid",
        defaultProvenance,
        screens: { a: { title: "A", variants: { light: { src: "assets/ok.png" } } } },
        nodes: [{ id: "a", kind: "screen", title: "A", screen: "a" }],
        edges: [],
      }),
    );
    const firstBuild = await buildOrLayoutJourney({
      inputPath: validSpecPath,
      outputDir: siteOut,
    });
    const savedJourneyBefore = await NodeFSP.readFile(firstBuild.journeyPath, "utf8");
    await NodeFSP.writeFile(
      validSpecPath,
      JSON.stringify({
        id: "broken-rebuild",
        title: "Broken Rebuild",
        screens: { a: { title: "A", variants: { light: { src: "assets/ok.png" } } } },
        nodes: [{ id: "a", kind: "screen", title: "A", screen: "a" }],
        edges: [],
      }),
    );
    await expect(
      buildOrLayoutJourney({ inputPath: validSpecPath, outputDir: siteOut }),
    ).rejects.toThrow(/missing capture provenance/);
    expect(await NodeFSP.readFile(firstBuild.journeyPath, "utf8")).toBe(savedJourneyBefore);
  });
});

it.live(
  "UiReviewService and UiReviewAssets serve manifest-bound bundles with strict offline CSP and enforce workspace/symlink/Git boundaries",
  () =>
    Effect.gen(function* () {
      const tempRoot = yield* Effect.acquireRelease(
        Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-ui-srv-"))),
        (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
      );
      const workspaceDir = NodePath.join(tempRoot, "workspace");
      const reviewDir = NodePath.join(workspaceDir, ".bottega/ui-reviews/demo");
      const assetsDir = NodePath.join(reviewDir, "assets");
      const outsideDir = NodePath.join(tempRoot, "outside-target");
      yield* Effect.promise(async () => {
        await NodeFSP.mkdir(assetsDir, { recursive: true });
        await NodeFSP.mkdir(outsideDir, { recursive: true });
        await NodeFSP.mkdir(NodePath.join(workspaceDir, ".git"), { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(assetsDir, "Home #1.png"),
          makeSolidPng(32, 20, [242, 242, 242]),
        );
        await NodeFSP.writeFile(
          NodePath.join(assetsDir, "secondary.png"),
          makeSolidPng(32, 20, [210, 210, 210]),
        );
        await NodeFSP.writeFile(
          NodePath.join(reviewDir, "spec.json"),
          JSON.stringify({
            id: "demo",
            title: "Demo Review",
            defaultProvenance,
            screens: {
              home: { title: "Home", variants: { light: { src: "assets/Home #1.png" } } },
              secondary: {
                title: "Secondary",
                variants: { light: { src: "assets/secondary.png" } },
              },
            },
            nodes: [
              { id: "home", kind: "screen", title: "Home", screen: "home" },
              { id: "secondary", kind: "screen", title: "Secondary", screen: "secondary" },
            ],
            edges: [{ from: "home", to: "secondary" }],
          }),
        );
        await NodeFSP.writeFile(NodePath.join(tempRoot, "outside.json"), "{}");
      });

      const baseLayer = ServerConfig.layerTest(tempRoot, { prefix: "ui-review-test-" }).pipe(
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)),
      );
      const serviceLayer = uiReviewServiceLayer.pipe(
        Layer.provide(AssetSigner.layer.pipe(Layer.provide(makeInMemorySecretStoreLayer()))),
        Layer.provide(baseLayer),
      );

      const service = yield* Effect.service(UiReviewService).pipe(Effect.provide(serviceLayer));

      // Rejects inputPath outside workspace, outputDir === workspaceRoot, .git targets, and symlinked destinations
      const outsideErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: "../outside.json",
        })
        .pipe(Effect.flip);
      expect(outsideErr.code).toBe("invalid_request");

      const rootOutErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
          outputDir: ".",
        })
        .pipe(Effect.flip);
      expect(rootOutErr.code).toBe("invalid_request");

      const gitOutErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
          outputDir: ".git/ui-review",
        })
        .pipe(Effect.flip);
      expect(gitOutErr.code).toBe("invalid_request");

      // Bare Git repository directly targeted as outputDir must be rejected and preserved
      const bareRepoDir = NodePath.join(workspaceDir, "bare-repo");
      yield* Effect.promise(async () => {
        await NodeFSP.mkdir(NodePath.join(bareRepoDir, "objects"), { recursive: true });
        await NodeFSP.mkdir(NodePath.join(bareRepoDir, "refs"), { recursive: true });
        await NodeFSP.writeFile(NodePath.join(bareRepoDir, "HEAD"), "ref: refs/heads/main\n");
      });
      const bareRepoErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
          outputDir: "bare-repo",
        })
        .pipe(Effect.flip);
      expect(bareRepoErr.code).toBe("invalid_request");
      expect(
        yield* Effect.promise(() => NodeFSP.readFile(NodePath.join(bareRepoDir, "HEAD"), "utf8")),
      ).toContain("refs/heads/main");

      // Targeting assets/ directly as outputDir must be rejected without deleting screenshots
      const assetsOutErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
          outputDir: ".bottega/ui-reviews/demo/assets",
        })
        .pipe(Effect.flip);
      expect(assetsOutErr.code).toBe("build_failed");
      expect(
        yield* Effect.promise(() =>
          NodeFSP.stat(NodePath.join(assetsDir, "Home #1.png")).then((info) => info.isFile()),
        ),
      ).toBe(true);

      // Output directory containing a nested symlink escaping workspace must be rejected
      const linkedOutDir = NodePath.join(workspaceDir, ".bottega/ui-reviews/symlinked-site");
      yield* Effect.promise(async () => {
        await NodeFSP.mkdir(linkedOutDir, { recursive: true });
        await NodeFSP.symlink(outsideDir, NodePath.join(linkedOutDir, "assets"));
      });
      const nestedSymlinkErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
          outputDir: ".bottega/ui-reviews/symlinked-site",
        })
        .pipe(Effect.flip);
      expect(nestedSymlinkErr.message).toMatch(/symbolic link/);

      // Default journey.json symlink escaping workspace must be rejected
      const outsideJourney = NodePath.join(outsideDir, "journey.json");
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(outsideJourney, "{}");
        await NodeFSP.symlink(outsideJourney, NodePath.join(reviewDir, "journey.json"));
      });
      const journeySymlinkErr = yield* service
        .buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
        })
        .pipe(Effect.flip);
      expect(journeySymlinkErr.code).toBe("invalid_request");
      yield* Effect.promise(() => NodeFSP.unlink(NodePath.join(reviewDir, "journey.json")));

      // Valid build returns signed previewUrl (and recognizes review URLs for panel reveal)
      const origin = "http://127.0.0.1:4123";
      const built = yield* service.buildForWorkspace({
        workspaceRoot: workspaceDir,
        inputPath: ".bottega/ui-reviews/demo/spec.json",
        origin,
      });
      expect(built.relativeUrl.startsWith(`${UI_REVIEW_ROUTE_PREFIX}/~`)).toBe(true);
      expect(built.previewUrl).toBe(`${origin}${built.relativeUrl}`);
      expect(UiReviewAssets.isUiReviewPreviewUrl(built.previewUrl, { port: 4123 })).toBe(true);
      expect(UiReviewAssets.isUiReviewPreviewUrl(built.previewUrl, { port: 9999 })).toBe(false);
      expect(
        UiReviewAssets.isUiReviewPreviewUrl(`http://[fd00::1]:4123${built.relativeUrl}`, {
          port: 4123,
          host: "fd00::1",
        }),
      ).toBe(true);
      expect(
        UiReviewAssets.isUiReviewPreviewUrl(`http://[fd00::2]:4123${built.relativeUrl}`, {
          port: 4123,
          host: "fd00::1",
        }),
      ).toBe(false);
      expect(
        UiReviewAssets.isUiReviewPreviewUrl(`https://evil.example${built.relativeUrl}`, {
          port: 4123,
        }),
      ).toBe(false);
      expect(
        UiReviewAssets.isUiReviewPreviewUrl("http://127.0.0.1:4123/index.html", { port: 4123 }),
      ).toBe(false);

      // Generated bundle includes canonical third-party notices and percent-encoded screenshot URLs
      const [noticesText, dataJs] = yield* Effect.promise(() =>
        Promise.all([
          NodeFSP.readFile(NodePath.join(built.outputDir, "THIRD_PARTY_NOTICES.md"), "utf8"),
          NodeFSP.readFile(NodePath.join(built.outputDir, "journey-data.js"), "utf8"),
        ]),
      );
      expect(noticesText).toContain("SIL OPEN FONT LICENSE");
      expect(noticesText).toContain("Copyright (c) 2026 BIAsia");
      expect(dataJs).toContain("assets/Home%20%231.png?v=");

      // Drop a dotfile, non-allowlisted file, and unrelated JSON file into built output to verify manifest binding refuses them.
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(NodePath.join(built.outputDir, ".env"), "SECRET=1");
        await NodeFSP.writeFile(NodePath.join(built.outputDir, "notes.txt"), "private");
        await NodeFSP.writeFile(NodePath.join(built.outputDir, "extra.json"), '{"secret":true}');
      });

      const { handler, dispose } = HttpRouter.toWebHandler(
        UiReviewAssets.layer.pipe(
          Layer.provide(Layer.succeed(UiReviewService, service)),
          Layer.provideMerge(NodeHttpServer.layerHttpServices),
        ),
        { disableLogger: true },
      );

      try {
        const htmlRes = yield* Effect.promise(() =>
          handler(new Request(built.previewUrl!, { headers: { host: "127.0.0.1:4123" } })),
        );
        expect(htmlRes.status).toBe(200);
        expect(htmlRes.headers.get("content-type")).toContain("text/html");
        expect(htmlRes.headers.get("access-control-allow-origin")).toBe("*");
        expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
        expect(htmlRes.headers.get("referrer-policy")).toBe("no-referrer");
        expect(htmlRes.headers.get("cache-control")).toBe("no-store, no-transform");
        const csp = htmlRes.headers.get("content-security-policy") ?? "";
        expect(csp).toContain("sandbox allow-scripts");
        expect(csp).toContain("default-src 'none'");
        expect(csp).toContain("connect-src 'none'");
        expect(csp).toContain(`script-src ${origin}${UI_REVIEW_ROUTE_PREFIX}/`);
        expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);

        const tokenBase = built.previewUrl!.slice(0, built.previewUrl!.lastIndexOf("/"));
        const fontRes = yield* Effect.promise(() =>
          handler(new Request(`${tokenBase}/mona-sans.woff2`)),
        );
        expect(fontRes.status).toBe(200);
        expect(fontRes.headers.get("content-type")).toBe("font/woff2");
        expect(fontRes.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");

        // Encoded screenshot path with # serves cleanly
        const imgRes = yield* Effect.promise(() =>
          handler(new Request(`${tokenBase}/assets/Home%20%231.png`)),
        );
        expect(imgRes.status).toBe(200);
        expect(imgRes.headers.get("content-type")).toBe("image/png");

        // Refuses dotfiles, disallowed extensions, unrelated JSON, build-manifest, path traversal, and tampered tokens
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/.env`)))).status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/notes.txt`)))).status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/extra.json`)))).status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/build-manifest.json`))))
            .status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/..%2Fspec.json`)))).status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() =>
            handler(new Request(`${origin}${UI_REVIEW_ROUTE_PREFIX}/~bad.sig/index.html`)),
          )).status,
        ).toBe(404);

        // Tampering build-manifest.json to add extra.json with a real sha256 while preserving buildId must be refused
        const manifestPath = NodePath.join(built.outputDir, "build-manifest.json");
        const originalManifest = yield* Effect.promise(() =>
          NodeFSP.readFile(manifestPath, "utf8"),
        );
        const extraSha = NodeCrypto.createHash("sha256")
          .update('{"secret":true}', "utf8")
          .digest("hex");
        const tamperedManifest = JSON.parse(originalManifest) as {
          files: Record<string, string>;
        };
        tamperedManifest.files["extra.json"] = extraSha;
        yield* Effect.promise(() =>
          NodeFSP.writeFile(manifestPath, JSON.stringify(tamperedManifest, null, 2)),
        );
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/extra.json`)))).status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() =>
            handler(new Request(built.previewUrl!, { headers: { host: "127.0.0.1:4123" } })),
          )).status,
        ).toBe(404);
        yield* Effect.promise(() => NodeFSP.writeFile(manifestPath, originalManifest));

        // Rebuilding over a destination that contains unrelated files must fail and preserve them
        const unownedRebuildErr = yield* service
          .buildForWorkspace({
            workspaceRoot: workspaceDir,
            inputPath: ".bottega/ui-reviews/demo/spec.json",
            origin,
          })
          .pipe(Effect.flip);
        expect(unownedRebuildErr.message).toMatch(/unrelated file/);
        expect(
          yield* Effect.promise(() =>
            NodeFSP.readFile(NodePath.join(built.outputDir, "extra.json"), "utf8"),
          ),
        ).toBe('{"secret":true}');

        // Remove the unrelated test files, then verify modifying a tracked file also blocks rebuild
        yield* Effect.promise(async () => {
          await NodeFSP.rm(NodePath.join(built.outputDir, ".env"));
          await NodeFSP.rm(NodePath.join(built.outputDir, "notes.txt"));
          await NodeFSP.rm(NodePath.join(built.outputDir, "extra.json"));
        });
        const originalHtml = yield* Effect.promise(() =>
          NodeFSP.readFile(NodePath.join(built.outputDir, "index.html"), "utf8"),
        );
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(built.outputDir, "index.html"), "user customized html"),
        );
        const modifiedFileErr = yield* service
          .buildForWorkspace({
            workspaceRoot: workspaceDir,
            inputPath: ".bottega/ui-reviews/demo/spec.json",
            origin,
          })
          .pipe(Effect.flip);
        expect(modifiedFileErr.message).toMatch(/modified file/);
        expect(
          yield* Effect.promise(() =>
            NodeFSP.readFile(NodePath.join(built.outputDir, "index.html"), "utf8"),
          ),
        ).toBe("user customized html");
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(built.outputDir, "index.html"), originalHtml),
        );

        // Rebuild into the same outputDir removing secondary.png:
        // 1) Old grant is invalidated for every file.
        // 2) New grant serves the updated review and refuses the removed screenshot.
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            NodePath.join(reviewDir, "spec.json"),
            JSON.stringify({
              id: "demo",
              title: "Demo Review (Updated)",
              defaultProvenance,
              screens: {
                home: { title: "Home", variants: { light: { src: "assets/Home #1.png" } } },
              },
              nodes: [{ id: "home", kind: "screen", title: "Home", screen: "home" }],
              edges: [],
            }),
          ),
        );
        const rebuilt = yield* service.buildForWorkspace({
          workspaceRoot: workspaceDir,
          inputPath: ".bottega/ui-reviews/demo/spec.json",
          origin,
        });
        const rebuiltTokenBase = rebuilt.previewUrl!.slice(0, rebuilt.previewUrl!.lastIndexOf("/"));
        expect(
          (yield* Effect.promise(() =>
            handler(new Request(built.previewUrl!, { headers: { host: "127.0.0.1:4123" } })),
          )).status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() => handler(new Request(`${tokenBase}/assets/secondary.png`))))
            .status,
        ).toBe(404);
        expect(
          (yield* Effect.promise(() =>
            handler(new Request(rebuilt.previewUrl!, { headers: { host: "127.0.0.1:4123" } })),
          )).status,
        ).toBe(200);
        expect(
          (yield* Effect.promise(() =>
            handler(new Request(`${rebuiltTokenBase}/assets/secondary.png`)),
          )).status,
        ).toBe(404);
      } finally {
        yield* Effect.promise(() => dispose());
      }
    }),
);

it.effect("UiReviewService rejects expired grants deterministically via TestClock", () =>
  Effect.gen(function* () {
    const tempRoot = yield* Effect.acquireRelease(
      Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-ui-ttl-"))),
      (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
    );
    const workspaceDir = NodePath.join(tempRoot, "workspace");
    const reviewDir = NodePath.join(workspaceDir, ".bottega/ui-reviews/ttl");
    const assetsDir = NodePath.join(reviewDir, "assets");
    yield* Effect.promise(async () => {
      await NodeFSP.mkdir(assetsDir, { recursive: true });
      await NodeFSP.writeFile(
        NodePath.join(assetsDir, "s.png"),
        makeSolidPng(24, 16, [240, 240, 240]),
      );
      await NodeFSP.writeFile(
        NodePath.join(reviewDir, "spec.json"),
        JSON.stringify({
          id: "ttl-demo",
          title: "TTL Demo",
          defaultProvenance,
          screens: {
            s: { title: "S", variants: { light: { src: "assets/s.png" } } },
          },
          nodes: [{ id: "s", kind: "screen", title: "S", screen: "s" }],
          edges: [],
        }),
      );
    });

    const baseLayer = ServerConfig.layerTest(tempRoot, { prefix: "ui-review-ttl-" }).pipe(
      Layer.provideMerge(Layer.mergeAll(NodeServices.layer, EffectNodeCrypto.layer)),
    );
    const serviceLayer = uiReviewServiceLayer.pipe(
      Layer.provide(AssetSigner.layer.pipe(Layer.provide(makeInMemorySecretStoreLayer()))),
      Layer.provide(baseLayer),
    );
    const service = yield* Effect.service(UiReviewService).pipe(Effect.provide(serviceLayer));

    const built = yield* service.buildForWorkspace({
      workspaceRoot: workspaceDir,
      inputPath: ".bottega/ui-reviews/ttl/spec.json",
    });
    const token = built.relativeUrl.slice(`${UI_REVIEW_ROUTE_PREFIX}/`.length).split("/")[0]!;
    expect(yield* service.resolveAsset(token, "index.html")).not.toBeNull();

    yield* TestClock.adjust(UI_REVIEW_GRANT_TTL_MS + 1);
    expect(yield* service.resolveAsset(token, "index.html")).toBeNull();
  }),
);
