/**
 * [INPUT]: A project App grant, attachment storage, and environment RPC scopes.
 * [OUTPUT]: Checks that App resources stay in scope and read-only clients cannot change them.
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
