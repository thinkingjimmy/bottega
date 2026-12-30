/**
 * [INPUT]: DesktopPreviewAssetCache, DesktopAssetResponseTee, and the workspace's bundled `@openartifactsai/cli/vendor`.
 * [OUTPUT]: Unit tests for bundled zero-network asset resolution, SHA-256 verification, port-agnostic disk caching, header sanitization, and LRU pruning.
 * [POS]: Verifies Desktop's two-tier Open Artifact static asset cache safety and hit paths.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Uses temp dirs and real bundled vendor fixtures for deterministic asset cache verification.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  DesktopAssetResponseTee,
  DesktopPreviewAssetCache,
  contentHashedBottegaDigest,
  isArtifactHtmlEntryPath,
  isCacheableAssetPath,
  parseHttpRequestHead,
  resolveBundledOpenArtifactVendorDir,
  responseForClient,
  sha256Hex,
  withConnectionClose,
} from "./previewTunnelAssetCache.ts";

const repoRoot = NodePath.resolve(import.meta.dirname, "../../../..");

it("validates cacheable Open Artifact paths, HTML entry paths, and HTTP header rewriting", () => {
  const validDigest = "a".repeat(64);
  expect(
    isCacheableAssetPath(`/_open-artifacts/editors/docs/assets/bottega-docs-${validDigest}.js`),
  ).toBe(true);
  expect(isCacheableAssetPath("/_open-artifacts/shell/assets/index-CikQvBmh.css")).toBe(true);
  expect(isCacheableAssetPath("/_open-artifact/editors/docs/assets/index-DdMcLvUb.css")).toBe(true);
  expect(isCacheableAssetPath("/_open-artifacts/editors/docs/assets/../index.html")).toBe(false);
  expect(isCacheableAssetPath("/_open-artifacts/editors/docs/assets/index-DdMcLvUb.css?v=1")).toBe(
    false,
  );
  expect(isCacheableAssetPath("/_open-artifacts/editors/docs/assets/unhashed.js")).toBe(false);
  expect(isCacheableAssetPath("/_api/doc/read")).toBe(false);
  expect(
    contentHashedBottegaDigest(
      `/_open-artifacts/editors/docs/assets/bottega-docs-${validDigest}.js`,
    ),
  ).toBe(validDigest);
  expect(contentHashedBottegaDigest("/_open-artifacts/shell/assets/index-CikQvBmh.css")).toBeNull();

  expect(isArtifactHtmlEntryPath("/a/art_abc123")).toBe(true);
  expect(isArtifactHtmlEntryPath("/a/art_abc123?foo=bar")).toBe(true);
  expect(isArtifactHtmlEntryPath(`/docs/${"0".repeat(32)}/`)).toBe(true);
  expect(isArtifactHtmlEntryPath("/_api/session")).toBe(false);

  const rawReq = Buffer.from(
    "GET /_open-artifacts/shell/assets/index-CikQvBmh.css HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nConnection: keep-alive\r\n\r\n",
  );
  const head = parseHttpRequestHead(rawReq);
  expect(head).not.toBeNull();
  expect(head!.method).toBe("GET");
  expect(head!.hasRangeOrUpgrade).toBe(false);
  expect(withConnectionClose(rawReq, head!.headerEnd).toString("utf8")).toContain(
    "Connection: close\r\n\r\n",
  );
});

async function resolveBundledDerivedDocsFilename(vendorDir: string): Promise<string | undefined> {
  const prev = process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED;
  process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED = "1";
  try {
    const mod = (await import(NodePath.join(vendorDir, "bottega-personal-shell.mjs"))) as {
      personalEditor: (html: string, type: string, dir: string) => string;
    };
    const docsDir = NodePath.join(vendorDir, "type-server", "editors", "docs");
    const html = mod.personalEditor(
      NodeFS.readFileSync(NodePath.join(docsDir, "index.html"), "utf8"),
      "docs",
      docsDir,
    );
    return html.match(/bottega-docs-[a-f0-9]{64}\.js/)?.[0];
  } finally {
    if (prev === undefined) delete process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED;
    else process.env.OPEN_ARTIFACT_BOTTEGA_MANAGED = prev;
  }
}

it.effect(
  "serves bundled docs CSS and SHA-256-verified derived docs JS directly with zero network",
  () =>
    Effect.promise(async () => {
      const vendorDir = resolveBundledOpenArtifactVendorDir(repoRoot);
      expect(vendorDir).not.toBeNull();
      const cache = new DesktopPreviewAssetCache({ bundledVendorDir: vendorDir });

      const docsAssets = NodeFS.readdirSync(
        NodePath.join(vendorDir!, "type-server", "editors", "docs", "assets"),
      );
      const cssFile = docsAssets.find((name) => /^index-[A-Za-z0-9_-]{8}\.css$/.test(name));
      expect(cssFile).toBeTruthy();

      const cssResp = await cache.lookup(
        "remote-env",
        `/_open-artifacts/editors/docs/assets/${cssFile}`,
      );
      expect(cssResp).not.toBeNull();
      expect(cssResp!.toString("utf8", 0, 256)).toContain("HTTP/1.1 200 OK");
      expect(cssResp!.toString("utf8", 0, 256)).toContain(
        "Cache-Control: public, max-age=31536000, immutable",
      );
      expect(cssResp!.toString("utf8", 0, 256)).toContain("Content-Type: text/css; charset=utf-8");

      const derivedFilename = await resolveBundledDerivedDocsFilename(vendorDir!);
      expect(derivedFilename).toBeTruthy();

      const jsResp = await cache.lookup(
        "remote-env",
        `/_open-artifacts/editors/docs/assets/${derivedFilename}`,
      );
      expect(jsResp).not.toBeNull();
      const sep = jsResp!.indexOf("\r\n\r\n");
      const body = jsResp!.subarray(sep + 4);
      expect(sha256Hex(body)).toBe(
        contentHashedBottegaDigest(`/_open-artifacts/editors/docs/assets/${derivedFilename}`),
      );

      // Deduplicated shared assets recorded in vendor/type-server/files.json resolve locally too.
      const filesManifest = JSON.parse(
        NodeFS.readFileSync(NodePath.join(vendorDir!, "type-server", "files.json"), "utf8"),
      ) as { moved?: Record<string, string> };
      const movedEntries = Object.entries(filesManifest.moved ?? {});
      const movedFontKey = movedEntries.find(([key]) =>
        /^editors\/docs\/assets\/.*\.woff2$/.test(key),
      )?.[0];
      expect(movedFontKey).toBeTruthy();
      const fontResp = await cache.lookup("remote-env", `/_open-artifacts/${movedFontKey}`);
      expect(fontResp).not.toBeNull();
      expect(fontResp!.toString("utf8", 0, 256)).toContain("Content-Type: font/woff2");

      const movedWasmKey = movedEntries.find(([key]) =>
        /^editors\/sheets\/assets\/.*\.wasm$/.test(key),
      )?.[0];
      expect(movedWasmKey).toBeTruthy();
      const wasmResp = await cache.lookup("remote-env", `/_open-artifacts/${movedWasmKey}`);
      expect(wasmResp).not.toBeNull();
      expect(wasmResp!.toString("utf8", 0, 256)).toContain("Content-Type: application/wasm");

      // A mismatched digest must never serve from the local bundle.
      const wrongDigest = "0".repeat(64);
      expect(
        await cache.lookup(
          "remote-env",
          `/_open-artifacts/editors/docs/assets/bottega-docs-${wrongDigest}.js`,
        ),
      ).toBeNull();
    }),
);

it.effect(
  "tees valid responses to disk cache, strips unsafe headers, rejects tampered digests, and prunes LRU",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const cacheDir = yield* Effect.acquireRelease(
          Effect.promise(() =>
            NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-asset-cache-")),
          ),
          (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
        );
        const body = Buffer.from("console.log('bottega-derived-ok');".repeat(8));
        const digest = sha256Hex(body);
        const validPath = `/_open-artifacts/editors/docs/assets/bottega-docs-${digest}.js`;

        const cache1 = new DesktopPreviewAssetCache({ cacheDir, maxDiskBytes: 600 });
        const tee = new DesktopAssetResponseTee(cache1, "env-1", validPath);
        const raw = Buffer.concat([
          Buffer.from(
            [
              "HTTP/1.1 200 OK",
              "Content-Type: text/javascript; charset=utf-8",
              "Set-Cookie: secret=poison",
              "X-Evil: nope",
              "Cache-Control: no-store",
              `Content-Length: ${body.byteLength}`,
              "",
              "",
            ].join("\r\n"),
          ),
          body,
        ]);
        // Feed split across header and body chunks.
        tee.appendRaw(raw.subarray(0, 30));
        tee.appendRaw(raw.subarray(30));
        yield* Effect.promise(() => cache1.flushPendingWrites());

        // Fresh instance simulates app restart / port change: must hit disk with sanitized headers.
        const cache2 = new DesktopPreviewAssetCache({ cacheDir, maxDiskBytes: 600 });
        const hit = yield* Effect.promise(() => cache2.lookup("env-1", validPath));
        expect(hit).not.toBeNull();
        const wire = responseForClient(hit!, true).toString("utf8");
        expect(wire).not.toContain("Set-Cookie");
        expect(wire).not.toContain("X-Evil");
        expect(wire).toContain("Cache-Control: public, max-age=31536000, immutable");
        expect(wire).toContain("Connection: close");
        expect(wire.endsWith(body.toString("utf8"))).toBe(true);

        // Tampered digest must be rejected and never persisted.
        const badPath = `/_open-artifacts/editors/docs/assets/bottega-docs-${"f".repeat(64)}.js`;
        const badTee = new DesktopAssetResponseTee(cache2, "env-1", badPath);
        badTee.appendRaw(raw);
        yield* Effect.promise(() => cache2.flushPendingWrites());
        expect(yield* Effect.promise(() => cache2.lookup("env-1", badPath))).toBeNull();

        // Content-Encoding must be rejected by the tee.
        const gzPath = "/_open-artifacts/editors/docs/assets/chunk-AbCd1234.js";
        const gzTee = new DesktopAssetResponseTee(cache2, "env-1", gzPath);
        gzTee.appendRaw(
          Buffer.concat([
            Buffer.from(
              `HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nContent-Encoding: gzip\r\nCache-Control: public, max-age=31536000, immutable\r\nContent-Length: ${body.byteLength}\r\n\r\n`,
            ),
            body,
          ]),
        );
        yield* Effect.promise(() => cache2.flushPendingWrites());
        expect(yield* Effect.promise(() => cache2.lookup("env-1", gzPath))).toBeNull();

        // Exceed maxDiskBytes with a newer entry: LRU pruning must evict the older entry on disk.
        const firstDiskFile = NodePath.join(cacheDir, sha256Hex(`env-1\0${validPath}`));
        yield* Effect.promise(() => NodeFSP.utimes(firstDiskFile, 1_000, 1_000));

        const newerBody = Buffer.from("console.log('bottega-newer-entry');".repeat(8));
        const newerDigest = sha256Hex(newerBody);
        const newerPath = `/_open-artifacts/editors/docs/assets/bottega-docs-${newerDigest}.js`;
        const newerTee = new DesktopAssetResponseTee(cache2, "env-1", newerPath);
        newerTee.appendRaw(
          Buffer.concat([
            Buffer.from(
              `HTTP/1.1 200 OK\r\nContent-Type: text/javascript; charset=utf-8\r\nCache-Control: public, max-age=31536000, immutable\r\nContent-Length: ${newerBody.byteLength}\r\n\r\n`,
            ),
            newerBody,
          ]),
        );
        yield* Effect.promise(() => cache2.flushPendingWrites());

        const cache3 = new DesktopPreviewAssetCache({ cacheDir, maxDiskBytes: 600 });
        expect(yield* Effect.promise(() => cache3.lookup("env-1", validPath))).toBeNull();
        expect(yield* Effect.promise(() => cache3.lookup("env-1", newerPath))).not.toBeNull();
      }),
    ),
);
