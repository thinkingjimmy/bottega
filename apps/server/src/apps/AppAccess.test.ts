/**
 * [INPUT]: A project App grant, attachment storage, media/download HTTP requests, and environment RPC scopes.
 * [OUTPUT]: Checks App resource scoping, media-src CSP isolation, HTTP Range/HEAD/?download=1 delivery, browser CORS integration, and read-only permissions.
 * [POS]: Tests for App asset routes and authoring permissions.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Attachment reads use the native HTTP file response.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { expect, it } from "@effect/vitest";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  APP_ASSET_ROUTE_PREFIX,
  APP_FILE_ROUTE_PREFIX,
  APP_RUNTIME_VERSION,
  BOTTEGA_BASE_APP_ID,
} from "@t3tools/contracts/bottega";
import { WS_METHODS, WsRpcGroup } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import * as RpcTest from "effect/rpc/RpcTest";
import * as TestClock from "effect/testing/TestClock";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import * as ServerConfig from "../config.ts";
import { layerBrowserApiCors, layerHttpCompression } from "../http.ts";
import { isGrantMountedAppAssetPath } from "./appAssetCors.ts";
import * as AppAssets from "./AppAssets.ts";
import { putAttachment, readAttachment } from "./AppFiles.ts";
import { AppRegistry } from "./AppRegistry.ts";
import { runtimeAssetVersion } from "./runtimeAssets.ts";

const projectId = ProjectId.make("expenses-project");
const appId = "expenses";

it("serves a granted attachment only under its original project and App mount", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-files-"));
  const put = { projectId, bytes: "AQI=", name: "receipt.bin" };
  const { id } = await putAttachment(temp.path, put);
  const grant = { projectId, appId, snapshotId: "original", expiresAt: 1, assetsOnly: false };
  const mount = "~app-grant.signature";
  const { handler, dispose } = HttpRouter.toWebHandler(
    Layer.mergeAll(AppAssets.layer, layerBrowserApiCors).pipe(
      Layer.provide(
        Layer.mock(AppRegistry)({
          resolveAssetGrant: (candidate) => Effect.succeed(candidate === mount ? grant : undefined),
          attachment: (_projectId, id) => Effect.promise(() => readAttachment(temp.path, id)),
        }),
      ),
      Layer.provide(Layer.mock(EnvironmentAuth.EnvironmentAuth)({})),
      Layer.provideMerge(ServerConfig.layerTest(temp.path, { prefix: "app-asset-route-" })),
      Layer.provideMerge(NodeHttpServer.layerHttpServices),
    ),
    { disableLogger: true },
  );
  try {
    const get = (path: string) => handler(new Request(`https://host.example${path}`));
    const file = await get(`${APP_FILE_ROUTE_PREFIX}/${projectId}/${mount}/${id}`);
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(Uint8Array.of(1, 2));
    expect((await get(`${APP_FILE_ROUTE_PREFIX}/other-project/${mount}/${id}`)).status).toBe(401);
    expect(
      (await get(`${APP_ASSET_ROUTE_PREFIX}/${projectId}/other-app/${mount}/index.html`)).status,
    ).toBe(401);
  } finally {
    await dispose();
  }
});

it("applies media-src CSP isolation and serves attachments with Range, HEAD, .flac MIME, and sanitized ?download=1", async () => {
  const builtInPolicy = AppAssets.appPolicy(
    "https://host.example",
    undefined,
    true,
    ["https://tiles.openfreemap.org"],
    true,
  );
  const builtInDirectives = new Map(
    builtInPolicy.split("; ").map((entry) => {
      const space = entry.indexOf(" ");
      return [entry.slice(0, space), entry.slice(space + 1)];
    }),
  );
  expect(builtInDirectives.get("media-src")).toBe("blob: https://host.example/api/");
  expect(builtInDirectives.get("media-src")).not.toContain("openfreemap");
  expect(builtInDirectives.get("connect-src")).toBe("blob: https://tiles.openfreemap.org");
  expect(builtInDirectives.get("sandbox")).toBe("allow-scripts allow-forms allow-downloads");
  expect(builtInDirectives.get("sandbox")).not.toContain("allow-same-origin");
  expect(AppAssets.appPolicy("https://host.example", undefined, false)).toContain(
    "media-src blob: https://host.example/api/; ",
  );

  const strictPolicy = AppAssets.appPolicy("https://host.example", undefined, false, [], false, {
    strictNoExternalScripts: true,
    assetPrefix: "/api/apps/proj-1/reader/",
  });
  const strictDirectives = new Map(
    strictPolicy.split("; ").map((entry) => {
      const space = entry.indexOf(" ");
      return [entry.slice(0, space), entry.slice(space + 1)];
    }),
  );
  expect(strictDirectives.get("script-src")).toBe(
    "'unsafe-inline' https://host.example/api/app-runtime/ https://host.example/api/apps/proj-1/reader/",
  );
  expect(strictDirectives.get("script-src")).not.toContain("esm.sh");
  expect(strictDirectives.get("script-src")).not.toContain("jsdelivr");
  expect(strictDirectives.get("style-src")).toBe(
    "'unsafe-inline' https://host.example/api/app-runtime/ https://host.example/api/apps/proj-1/reader/",
  );
  expect(strictDirectives.get("connect-src")).toBe("'none'");
  expect(strictDirectives.get("img-src")).toBe("data: blob: https://host.example/api/");
  expect(strictDirectives.get("form-action")).toBe("'none'");
  expect(strictDirectives.get("base-uri")).toBe("'none'");

  await using temp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-media-"));
  const payload = new TextEncoder().encode("0123456789");
  const { id: flacId } = await putAttachment(temp.path, {
    projectId,
    name: "soundtrack.flac",
    bytes: Buffer.from(payload).toString("base64"),
  });
  const grant = { projectId, appId, snapshotId: "original", expiresAt: 1, assetsOnly: false };
  const mount = "~app-grant.signature";
  const { handler, dispose } = HttpRouter.toWebHandler(
    Layer.mergeAll(AppAssets.layer, layerBrowserApiCors).pipe(
      Layer.provide(
        Layer.mock(AppRegistry)({
          resolveAssetGrant: (candidate) => Effect.succeed(candidate === mount ? grant : undefined),
          attachment: (_projectId, id) => Effect.promise(() => readAttachment(temp.path, id)),
        }),
      ),
      Layer.provide(
        Layer.mock(EnvironmentAuth.EnvironmentAuth)({
          authenticateHttpRequest: (request) => {
            const auth = request.headers.authorization;
            if (auth === "Bearer read-token") {
              return Effect.succeed({
                scopes: [AuthOrchestrationReadScope],
              } as never);
            }
            if (auth === "Bearer write-token") {
              return Effect.succeed({
                scopes: [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
              } as never);
            }
            return Effect.fail(new Error("Unauthorized") as never);
          },
        }),
      ),
      Layer.provideMerge(ServerConfig.layerTest(temp.path, { prefix: "app-media-route-" })),
      Layer.provideMerge(NodeHttpServer.layerHttpServices),
    ),
    { disableLogger: true },
  );
  const signedUrl = `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${mount}/${flacId}`;
  const directUrl = `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${flacId}`;
  try {
    // Full inline .flac response.
    const full = await handler(new Request(signedUrl));
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/flac");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-disposition")).toBe("inline");
    expect(
      (full.headers.get("access-control-expose-headers") ?? "")
        .split(",")
        .map((header) => header.trim().toLowerCase()),
    ).toContain("content-disposition");
    expect(full.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(payload);

    // Representative single Range 206, invalid Range 200 fallback, and unsatisfiable 416.
    const partial = await handler(new Request(signedUrl, { headers: { range: "bytes=0-3" } }));
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe("bytes 0-3/10");
    expect(partial.headers.get("content-length")).toBe("4");
    expect(new TextDecoder().decode(await partial.arrayBuffer())).toBe("0123");

    const degraded = await handler(new Request(signedUrl, { headers: { range: "bytes=5-2" } }));
    expect(degraded.status).toBe(200);
    expect(new Uint8Array(await degraded.arrayBuffer())).toEqual(payload);

    const unsatisfiable = await handler(
      new Request(signedUrl, { headers: { range: "bytes=10-" } }),
    );
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get("content-range")).toBe("bytes */10");

    // HEAD ignores Range per RFC 9110 §14.2 and returns full headers with an empty body.
    const head = await handler(
      new Request(signedUrl, { method: "HEAD", headers: { range: "bytes=0-3" } }),
    );
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("audio/flac");
    expect(head.headers.get("content-length")).toBe("10");
    expect(head.headers.get("content-range")).toBeNull();
    expect((await head.arrayBuffer()).byteLength).toBe(0);

    // ?download=1 sanitizes filenames, enforces octet-stream + RFC 5987, and works for read-only & writable tokens.
    const chineseName = "镜头03-4K成片-31MB.flac";
    const readOnlyDownload = await handler(
      new Request(`${directUrl}?download=1&name=${encodeURIComponent(chineseName)}`, {
        headers: { authorization: "Bearer read-token" },
      }),
    );
    expect(readOnlyDownload.status).toBe(200);
    expect(readOnlyDownload.headers.get("content-type")).toBe("application/octet-stream");
    expect(readOnlyDownload.headers.get("content-disposition")).toContain(
      encodeURIComponent(chineseName),
    );
    expect(new Uint8Array(await readOnlyDownload.arrayBuffer())).toEqual(payload);

    const writableHead = await handler(
      new Request(directUrl, {
        method: "HEAD",
        headers: { authorization: "Bearer write-token" },
      }),
    );
    expect(writableHead.status).toBe(200);

    const traversal = await handler(
      new Request(
        `${signedUrl}?download=1&name=${encodeURIComponent("../../dir\\sub/bad\r\n\x00clip.flac")}`,
      ),
    );
    expect(traversal.headers.get("content-disposition")).toBe(
      `attachment; filename="badclip.flac"; filename*=UTF-8''badclip.flac`,
    );

    for (const degenerate of [".", "..", "   ", ""]) {
      const res = await handler(
        new Request(`${signedUrl}?download=1&name=${encodeURIComponent(degenerate)}`),
      );
      expect(res.headers.get("content-disposition")).toBe(
        `attachment; filename="${flacId}"; filename*=UTF-8''${flacId}`,
      );
    }

    const longRes = await handler(
      new Request(`${signedUrl}?download=1&name=${encodeURIComponent(`${"镜".repeat(100)}.flac`)}`),
    );
    const encoded = /filename\*=UTF-8''([^;]+)$/.exec(
      longRes.headers.get("content-disposition") ?? "",
    );
    const decoded = decodeURIComponent(encoded![1]!);
    expect(decoded.endsWith(".flac")).toBe(true);
    expect(Buffer.byteLength(decoded, "utf8")).toBeLessThanOrEqual(255);

    // Unauthenticated, expired grant, and missing file HEAD responses return CORS-enabled 401/404.
    const unauth = await handler(new Request(directUrl, { method: "HEAD" }));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("access-control-allow-origin")).toBe("*");

    const expired = await handler(
      new Request(
        `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/~expired.sig/${flacId}`,
        {
          method: "HEAD",
        },
      ),
    );
    expect(expired.status).toBe(401);
    expect(expired.headers.get("access-control-allow-origin")).toBe("*");

    const missing = await handler(
      new Request(
        `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${mount}/${"f".repeat(64)}.flac`,
        { method: "HEAD" },
      ),
    );
    expect(missing.status).toBe(404);
    expect(missing.headers.get("access-control-allow-origin")).toBe("*");
  } finally {
    await dispose();
  }
});

it.effect("allows project database reads but requires operate access for App writes", () =>
  Effect.gen(function* () {
    const tested = [
      WS_METHODS.projectDbQuery,
      WS_METHODS.projectDbExec,
      WS_METHODS.projectDbMigrate,
      WS_METHODS.appsPublish,
      WS_METHODS.filesPut,
    ] as const;
    const group = WsRpcGroup.omit(
      ...[...WsRpcGroup.requests.keys()].filter(
        (
          tag,
        ): tag is Exclude<
          keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES,
          (typeof tested)[number]
        > => !(tested as ReadonlyArray<string>).includes(tag),
      ),
    );
    let balance = 35;
    const handlers = group.toLayer({
      [WS_METHODS.projectDbQuery]: () =>
        Effect.sync(() => ({ rows: [{ balance }], hasMore: false })),
      [WS_METHODS.projectDbExec]: () =>
        Effect.sync(() => {
          balance = 40;
          return { changes: 1, lastInsertRowid: 1 };
        }),
      [WS_METHODS.projectDbMigrate]: () => Effect.die("Unauthorized migration reached the handler"),
      [WS_METHODS.appsPublish]: () => Effect.die("Unauthorized publication reached the handler"),
      [WS_METHODS.filesPut]: () => Effect.die("Unauthorized upload reached the handler"),
    });
    const client = (mayWrite: boolean) =>
      RpcTest.makeClient(group).pipe(
        Effect.provide(
          Layer.merge(
            handlers,
            RpcAuthorization.layer(
              mayWrite
                ? [AuthOrchestrationReadScope, AuthOrchestrationOperateScope]
                : [AuthOrchestrationReadScope],
            ),
          ),
        ),
      );
    const reader = yield* client(false);
    const select = { projectId, sql: "SELECT balance FROM expenses" };
    const update = {
      projectId,
      sql: "UPDATE expenses SET balance = 40",
      source: "app",
    } as const;
    for (const denied of [
      reader[WS_METHODS.projectDbExec](update).pipe(Effect.flip),
      reader[WS_METHODS.projectDbMigrate]({
        projectId,
        source: "app:expenses",
        name: "new_note",
        sql: "ALTER TABLE expenses ADD COLUMN note TEXT",
      }).pipe(Effect.flip),
      reader[WS_METHODS.appsPublish]({ projectId, appId }).pipe(Effect.flip),
      reader[WS_METHODS.filesPut]({ projectId, name: "receipt.bin", bytes: "AQI=" }).pipe(
        Effect.flip,
      ),
    ]) {
      expect(yield* denied).toMatchObject({
        _tag: "EnvironmentAuthorizationError",
        requiredPermission: AuthOrchestrationOperateScope,
      });
    }
    expect((yield* reader[WS_METHODS.projectDbQuery](select)).rows).toEqual([{ balance: 35 }]);
    const writer = yield* client(true);
    yield* writer[WS_METHODS.projectDbExec](update);
    expect((yield* reader[WS_METHODS.projectDbQuery](select)).rows).toEqual([{ balance: 40 }]);
  }).pipe(Effect.scoped),
);

it("caches and compresses non-entry App/runtime/inline assets while keeping HTML responses no-store no-transform and omitting ui/web.js for Base", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-cache-"));
  const entryHtml = NodePath.join(temp.path, "index.html");
  const secondaryHtml = NodePath.join(temp.path, "help.html");
  const bundleJs = NodePath.join(temp.path, "index-AbCd1234.js");
  const staticDir = NodePath.join(temp.path, "static");
  const packagedRuntimeDir = NodePath.join(staticDir, "app-runtime", APP_RUNTIME_VERSION);
  await NodeFSP.mkdir(packagedRuntimeDir, { recursive: true });
  await NodeFSP.writeFile(entryHtml, "<!doctype html><html><head></head><body>ok</body></html>");
  await NodeFSP.writeFile(
    secondaryHtml,
    "<!doctype html><html><head></head><body>help</body></html>",
  );
  await NodeFSP.writeFile(
    bundleJs,
    `export const payload = ${JSON.stringify("bottega-base-bundle ".repeat(200))};\n`,
  );
  await NodeFSP.writeFile(
    NodePath.join(packagedRuntimeDir, "sdk.js"),
    `window.bottega = ${JSON.stringify("sdk-payload ".repeat(200))};\n`,
  );
  const { id: imageId } = await putAttachment(temp.path, {
    projectId,
    name: "photo.png",
    bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64"),
  });
  const { id: pdfId } = await putAttachment(temp.path, {
    projectId,
    name: "invoice.pdf",
    bytes: Buffer.from("%PDF-1.7\n").toString("base64"),
  });

  // TestClock starts at epoch 0, giving an exact 45-minute (2700s) grant TTL without reading wall-clock time.
  const futureExpiry = 45 * 60_000;
  const baseMount = "~base-grant.sig";
  const customMount = "~custom-grant.sig";
  const manifest = (id: string) => ({
    id,
    name: id,
    description: "",
    version: 1 as const,
    entry: "index.html",
    tables: [],
    sdk: "1" as const,
  });

  const configWithStaticDir = Layer.effect(
    ServerConfig.ServerConfig,
    Effect.map(ServerConfig.ServerConfig, (config) => ({ ...config, staticDir })),
  ).pipe(Layer.provide(ServerConfig.layerTest(temp.path, { prefix: "app-cache-route-" })));

  const { handler, dispose } = HttpRouter.toWebHandler(
    AppAssets.layer.pipe(
      Layer.provide(
        Layer.mock(AppRegistry)({
          resolveAssetGrant: (candidate) => {
            if (candidate === baseMount) {
              return Effect.succeed({
                projectId,
                appId: BOTTEGA_BASE_APP_ID,
                snapshotId: "base-snap",
                expiresAt: futureExpiry,
                assetsOnly: false,
              });
            }
            if (candidate === customMount) {
              return Effect.succeed({
                projectId,
                appId,
                snapshotId: "custom-snap",
                expiresAt: futureExpiry,
                assetsOnly: false,
              });
            }
            return Effect.undefined;
          },
          file: (ref, path) => {
            if (path === "index.html") {
              return Effect.succeed({
                filename: entryHtml,
                builtIn: ref.appId === BOTTEGA_BASE_APP_ID,
                isEntry: true,
                manifest: manifest(ref.appId),
              });
            }
            if (path === "help.html") {
              return Effect.succeed({
                filename: secondaryHtml,
                builtIn: ref.appId === BOTTEGA_BASE_APP_ID,
                isEntry: false,
                manifest: manifest(ref.appId),
              });
            }
            if (path === "assets/index-AbCd1234.js") {
              return Effect.succeed({
                filename: bundleJs,
                builtIn: ref.appId === BOTTEGA_BASE_APP_ID,
                isEntry: false,
                manifest: manifest(ref.appId),
              });
            }
            return Effect.undefined;
          },
          attachment: (_projectId, id) => Effect.promise(() => readAttachment(temp.path, id)),
        }),
      ),
      Layer.provide(
        Layer.mock(EnvironmentAuth.EnvironmentAuth)({
          authenticateHttpRequest: (request) =>
            request.headers.authorization === "Bearer read-token"
              ? Effect.succeed({ scopes: [AuthOrchestrationReadScope] } as never)
              : Effect.fail(new Error("Unauthorized") as never),
        }),
      ),
      Layer.provideMerge(layerHttpCompression),
      Layer.provideMerge(TestClock.layer()),
      Layer.provideMerge(configWithStaticDir),
      Layer.provideMerge(NodeHttpServer.layerHttpServices),
    ),
    { disableLogger: true },
  );

  try {
    // Base HTML entry keeps no-store, no-transform and omits ui/web.js.
    const baseEntry = await handler(
      new Request(
        `https://host.example${APP_ASSET_ROUTE_PREFIX}/${projectId}/${BOTTEGA_BASE_APP_ID}/${baseMount}/index.html`,
        { headers: { "accept-encoding": "gzip" } },
      ),
    );
    expect(baseEntry.status).toBe(200);
    expect(baseEntry.headers.get("cache-control")).toBe("no-store, no-transform");
    const baseHtml = await baseEntry.text();
    expect(baseHtml).toContain(`/api/app-runtime/${APP_RUNTIME_VERSION}/${baseMount}/tokens.css`);
    expect(baseHtml).toContain(`/api/app-runtime/${APP_RUNTIME_VERSION}/${baseMount}/sdk.js`);
    expect(baseHtml).not.toContain("ui/web.js");

    // Non-Base HTML entry still injects ui/web.js and keeps no-store, no-transform.
    const customEntry = await handler(
      new Request(
        `https://host.example${APP_ASSET_ROUTE_PREFIX}/${projectId}/${appId}/${customMount}/index.html`,
      ),
    );
    expect(customEntry.status).toBe(200);
    expect(customEntry.headers.get("cache-control")).toBe("no-store, no-transform");
    expect(await customEntry.text()).toContain("ui/web.js");

    // Secondary HTML documents keep no-store, no-transform and do NOT receive runtime script injection.
    const secondary = await handler(
      new Request(
        `https://host.example${APP_ASSET_ROUTE_PREFIX}/${projectId}/${appId}/${customMount}/help.html`,
      ),
    );
    expect(secondary.status).toBe(200);
    expect(secondary.headers.get("cache-control")).toBe("no-store, no-transform");
    const secondaryBody = await secondary.text();
    expect(secondaryBody).toContain("help");
    expect(secondaryBody).not.toContain("/api/app-runtime/");

    // Signed hashed non-entry asset omits no-transform, gets compressed, carries grant-bounded immutable cache-control, and answers 304.
    const assetUrl = `https://host.example${APP_ASSET_ROUTE_PREFIX}/${projectId}/${BOTTEGA_BASE_APP_ID}/${baseMount}/assets/index-AbCd1234.js`;
    const asset = await handler(new Request(assetUrl, { headers: { "accept-encoding": "gzip" } }));
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cache-control")).toBe("private, max-age=2700, immutable");
    expect(asset.headers.get("content-encoding")).toBe("gzip");
    const etag = asset.headers.get("etag");
    expect(etag).toBeTruthy();

    const notModifiedRes = await handler(
      new Request(assetUrl, { headers: { "if-none-match": etag! } }),
    );
    expect(notModifiedRes.status).toBe(304);

    // Direct bearer non-entry asset is private, no-cache (not immutable) and still compressible.
    const directAsset = await handler(
      new Request(
        `https://host.example${APP_ASSET_ROUTE_PREFIX}/${projectId}/${BOTTEGA_BASE_APP_ID}/assets/index-AbCd1234.js`,
        { headers: { authorization: "Bearer read-token", "accept-encoding": "gzip" } },
      ),
    );
    expect(directAsset.status).toBe(200);
    expect(directAsset.headers.get("cache-control")).toBe("private, no-cache");
    expect(directAsset.headers.get("content-encoding")).toBe("gzip");

    // Packaged, versioned signed runtime sdk.js caps immutable max-age to grant expiry (not 1 year) and gets compressed.
    const sdkVersion = await runtimeAssetVersion(staticDir, "sdk.js");
    expect(sdkVersion).toBeTruthy();
    const runtimeSdk = await handler(
      new Request(
        `https://host.example/api/app-runtime/${APP_RUNTIME_VERSION}/${baseMount}/sdk.js?v=${encodeURIComponent(sdkVersion!)}`,
        { headers: { "accept-encoding": "gzip" } },
      ),
    );
    expect(runtimeSdk.status).toBe(200);
    expect(runtimeSdk.headers.get("cache-control")).toBe("private, max-age=2700, immutable");
    expect(runtimeSdk.headers.get("content-encoding")).toBe("gzip");

    // Signed inline image gets grant-bounded immutable caching and answers 304; signed non-inline PDF, ?download=1, and direct bearer stay no-store.
    const inlineImageUrl = `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${baseMount}/${imageId}`;
    const inlineFile = await handler(new Request(inlineImageUrl));
    expect(inlineFile.status).toBe(200);
    expect(inlineFile.headers.get("cache-control")).toBe("private, max-age=2700, immutable");
    const inlineEtag = inlineFile.headers.get("etag");
    expect(inlineEtag).toBeTruthy();
    expect(
      (await handler(new Request(inlineImageUrl, { headers: { "if-none-match": inlineEtag! } })))
        .status,
    ).toBe(304);

    const signedPdf = await handler(
      new Request(
        `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${baseMount}/${pdfId}`,
      ),
    );
    expect(signedPdf.status).toBe(200);
    expect(signedPdf.headers.get("cache-control")).toBe("no-store");

    const downloadFile = await handler(
      new Request(
        `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${baseMount}/${imageId}?download=1`,
      ),
    );
    expect(downloadFile.status).toBe(200);
    expect(downloadFile.headers.get("cache-control")).toBe("no-store");

    const bearerFile = await handler(
      new Request(`https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${imageId}`, {
        headers: { authorization: "Bearer read-token" },
      }),
    );
    expect(bearerFile.status).toBe(200);
    expect(bearerFile.headers.get("cache-control")).toBe("no-store");
    const bearerEtag = bearerFile.headers.get("etag");
    expect(bearerEtag).toBeTruthy();
    expect(
      (
        await handler(
          new Request(`https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${imageId}`, {
            headers: { authorization: "Bearer read-token", "if-none-match": bearerEtag! },
          }),
        )
      ).status,
    ).toBe(200);
  } finally {
    await dispose();
  }
});

it("preserves Content-Disposition exposure, HEAD/Range preflights, and dev-mode CORS boundaries across AppAssets routes", async () => {
  expect(isGrantMountedAppAssetPath("/api/app-files/project-1/~grant.sig/clip.mp4")).toBe(true);
  expect(isGrantMountedAppAssetPath("/api/app-files/project-1/%7Egrant.sig/clip.mp4")).toBe(true);
  expect(isGrantMountedAppAssetPath("/api/apps/project-1/bottega.base/~grant.sig/index.html")).toBe(
    true,
  );
  expect(
    isGrantMountedAppAssetPath(`/api/app-runtime/${APP_RUNTIME_VERSION}/~grant.sig/sdk.js`),
  ).toBe(true);
  expect(
    isGrantMountedAppAssetPath("/api/apps/project-1/bottega.base/~grant.sig/../index.html"),
  ).toBe(false);
  expect(isGrantMountedAppAssetPath("/api/app-files/project-1/~grant.sig/../clip.mp4")).toBe(false);
  expect(
    isGrantMountedAppAssetPath("//evil.example/api/app-files/project-1/~grant.sig/clip.mp4"),
  ).toBe(false);
  expect(isGrantMountedAppAssetPath("/api/app-files/project-1/clip.mp4")).toBe(false);

  await using temp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-cors-"));
  const payload = new TextEncoder().encode("0123456789");
  const { id } = await putAttachment(temp.path, {
    projectId,
    name: "clip.mp4",
    bytes: Buffer.from(payload).toString("base64"),
  });
  const entryHtml = NodePath.join(temp.path, "index.html");
  await NodeFSP.writeFile(entryHtml, "<!doctype html><html><head></head><body>ok</body></html>");
  const grant = { projectId, appId, snapshotId: "original", expiresAt: 1, assetsOnly: false };
  const mount = "~app-grant.signature";
  const encodedMount = "%7Eapp-grant.signature";

  const makeHandler = (devUrl?: URL) => {
    const baseConfig = ServerConfig.layerTest(temp.path, { prefix: "app-cors-route-" });
    const configLayer = devUrl
      ? Layer.effect(
          ServerConfig.ServerConfig,
          Effect.map(ServerConfig.ServerConfig, (config) => ({ ...config, devUrl })),
        ).pipe(Layer.provide(baseConfig))
      : baseConfig;
    return HttpRouter.toWebHandler(
      Layer.mergeAll(AppAssets.layer, layerBrowserApiCors).pipe(
        Layer.provide(
          Layer.mock(AppRegistry)({
            resolveAssetGrant: (candidate) =>
              Effect.succeed(candidate === mount ? grant : undefined),
            attachment: (_projectId, fileId) =>
              Effect.promise(() => readAttachment(temp.path, fileId)),
            file: (_ref, path) =>
              Effect.succeed(
                path === "index.html"
                  ? {
                      filename: entryHtml,
                      isEntry: true,
                      builtIn: false,
                      manifest: {
                        version: 1,
                        id: appId,
                        name: "Expenses",
                        description: "Expenses app",
                        entry: "index.html",
                        tables: [],
                        sdk: APP_RUNTIME_VERSION,
                        network: [],
                      },
                    }
                  : undefined,
              ),
            get: () =>
              Effect.succeed({
                entryUrl: `${APP_ASSET_ROUTE_PREFIX}/${projectId}/${appId}/${mount}/index.html`,
              } as never),
          }),
        ),
        Layer.provide(
          Layer.mock(EnvironmentAuth.EnvironmentAuth)({
            authenticateHttpRequest: (request) =>
              request.headers.authorization === "Bearer read-token"
                ? Effect.succeed({ scopes: [AuthOrchestrationReadScope] } as never)
                : Effect.fail(new Error("Unauthorized") as never),
          }),
        ),
        Layer.provideMerge(configLayer),
        Layer.provideMerge(NodeHttpServer.layerHttpServices),
      ),
      { disableLogger: true },
    );
  };

  // Production mode: wildcard CORS exposes Content-Disposition and allows HEAD + Range preflights.
  const prod = makeHandler();
  const signedUrl = `https://host.example${APP_FILE_ROUTE_PREFIX}/${projectId}/${mount}/${id}`;
  try {
    const preflight = await prod.handler(
      new Request(signedUrl, {
        method: "OPTIONS",
        headers: {
          origin: "null",
          "access-control-request-method": "HEAD",
          "access-control-request-headers": "range",
        },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-methods")).toContain("HEAD");
    expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("range");

    const download = await prod.handler(
      new Request(`${signedUrl}?download=1&name=${encodeURIComponent("镜头01.mp4")}`, {
        method: "GET",
        headers: { origin: "https://app.getbottega.app" },
      }),
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("access-control-allow-origin")).toBe("*");
    expect(download.headers.get("content-disposition")).toContain(
      `filename*=UTF-8''${encodeURIComponent("镜头01.mp4")}`,
    );
    const exposedHeaders = new Set(
      (download.headers.get("access-control-expose-headers") ?? "")
        .split(",")
        .map((header) => header.trim().toLowerCase()),
    );
    expect(exposedHeaders.has("content-disposition")).toBe(true);
    expect(exposedHeaders.has("etag")).toBe(true);
  } finally {
    await prod.dispose();
  }

  // Dev mode: grant-mounted App routes use non-credentialed wildcard CORS for sandboxed iframes
  // (Origin: null) and cross-origin downloads; unsigned routes stay restricted to dev origins
  // without leaking Access-Control-Allow-Origin: * alongside Allow-Credentials: true.
  const dev = makeHandler(new URL("http://127.0.0.1:5733"));
  try {
    for (const grantPath of [
      `${APP_FILE_ROUTE_PREFIX}/${projectId}/${mount}/${id}`,
      `${APP_FILE_ROUTE_PREFIX}/${projectId}/${encodedMount}/${id}`,
      `${APP_ASSET_ROUTE_PREFIX}/${projectId}/${appId}/${mount}/index.html`,
      `/api/app-runtime/${APP_RUNTIME_VERSION}/${mount}/sdk.js`,
    ]) {
      const preflight = await dev.handler(
        new Request(`https://dev.example${grantPath}`, {
          method: "OPTIONS",
          headers: {
            origin: "null",
            "access-control-request-method": "HEAD",
            "access-control-request-headers": "range",
          },
        }),
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
      expect(preflight.headers.get("access-control-allow-credentials")).toBeNull();
      expect(preflight.headers.get("access-control-allow-methods")).toContain("HEAD");
      expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
        "range",
      );

      const getRes = await dev.handler(
        new Request(`https://dev.example${grantPath}`, {
          method: "GET",
          headers: { origin: "http://127.0.0.1:5733" },
        }),
      );
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("access-control-allow-origin")).toBe("*");
      expect(getRes.headers.get("access-control-allow-credentials")).toBeNull();
      expect(getRes.headers.get("access-control-expose-headers")?.toLowerCase()).toContain(
        "content-disposition",
      );
    }

    for (const unsignedPath of [
      `${APP_FILE_ROUTE_PREFIX}/${projectId}/${id}`,
      `${APP_ASSET_ROUTE_PREFIX}/${projectId}/${appId}/index.html`,
      `/api/app-runtime/${APP_RUNTIME_VERSION}/sdk.js`,
    ]) {
      const opaquePreflight = await dev.handler(
        new Request(`https://dev.example${unsignedPath}`, {
          method: "OPTIONS",
          headers: { origin: "null", "access-control-request-method": "GET" },
        }),
      );
      expect(opaquePreflight.headers.get("access-control-allow-origin")).toBeNull();

      for (const method of ["GET", "HEAD"] as const) {
        const evilUnauth = await dev.handler(
          new Request(`https://dev.example${unsignedPath}`, {
            method,
            headers: { origin: "https://evil.example" },
          }),
        );
        expect(evilUnauth.status).toBe(401);
        expect(evilUnauth.headers.get("access-control-allow-origin")).toBeNull();

        const evilAuth = await dev.handler(
          new Request(`https://dev.example${unsignedPath}`, {
            method,
            headers: {
              origin: "https://evil.example",
              authorization: "Bearer read-token",
            },
          }),
        );
        expect(evilAuth.status).toBe(200);
        expect(evilAuth.headers.get("access-control-allow-origin")).toBeNull();
      }

      const devAllowed = await dev.handler(
        new Request(`https://dev.example${unsignedPath}`, {
          method: "GET",
          headers: {
            origin: "http://127.0.0.1:5733",
            authorization: "Bearer read-token",
          },
        }),
      );
      expect(devAllowed.status).toBe(200);
      expect(devAllowed.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:5733");
      expect(devAllowed.headers.get("access-control-allow-credentials")).toBe("true");
    }
  } finally {
    await dev.dispose();
  }
});
