/**
 * [INPUT]: A project App grant, attachment storage, media/download HTTP requests, and environment RPC scopes.
 * [OUTPUT]: Checks App resource scoping, media-src CSP isolation, HTTP Range/HEAD/?download=1 delivery, and read-only permissions.
 * [POS]: Tests for App asset routes and authoring permissions.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Attachment reads use the native HTTP file response.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { expect, it } from "@effect/vitest";
import {
  APP_ASSET_ROUTE_PREFIX,
  APP_FILE_ROUTE_PREFIX,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  ProjectId,
  WS_METHODS,
  WsRpcGroup,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";
import * as RpcTest from "effect/rpc/RpcTest";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import * as ServerConfig from "../config.ts";
import * as AppAssets from "./AppAssets.ts";
import { putAttachment, readAttachment } from "./AppFiles.ts";
import { AppRegistry } from "./AppRegistry.ts";

const projectId = ProjectId.make("expenses-project");
const appId = "expenses";

it("serves a granted attachment only under its original project and App mount", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-files-"));
  const put = { projectId, bytes: "AQI=", name: "receipt.bin" };
  const { id } = await putAttachment(temp.path, put);
  const grant = { projectId, appId, snapshotId: "original", expiresAt: 1, assetsOnly: false };
  const mount = "~app-grant.signature";
  const { handler, dispose } = HttpRouter.toWebHandler(
    AppAssets.layer.pipe(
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
    AppAssets.layer.pipe(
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
    expect(full.headers.get("access-control-expose-headers")).toBe("content-disposition");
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
