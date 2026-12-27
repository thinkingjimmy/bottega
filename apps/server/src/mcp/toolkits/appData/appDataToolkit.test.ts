/**
 * [INPUT]: Real AppDataService (in-memory host SQLite + isolated temp SQLite dataset), production AppDataToolkit + AppDataHandlers.layer on layerInProcessMcpServer.
 * [OUTPUT]: End-to-end MCP tool tests proving authorized project agents can list and run read-only SQL over granted tables, cannot read hidden/ungranted tables or write, and are immediately rejected after grant revocation.
 * [POS]: Verifies F2 read-only cross-project Space App dataset queries through the real MCP server boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test isolates dataset SQLite files in a temporary directory.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_APP_DATA_TOOLS } from "@t3tools/contracts/bottega";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";

import {
  AppDataService,
  make as makeAppDataService,
} from "../../../bottega/appData/AppDataService.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import Migration0014 from "../../../persistence/bottega/014_AppData.ts";
import Migration0016 from "../../../persistence/bottega/016_AppDataSchemaFloor.ts";
import { layerInProcessMcpServer, toolkitRegistration } from "../../McpHttpServer.ts";
import { McpInvocationContext, type McpInvocationScope } from "../../McpInvocationContext.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as AppDataHandlers from "./handlers.ts";
import { AppDataToolkit } from "./tools.ts";

const ENV_ID = EnvironmentId.make("appdata-toolkit-env");
const SECOND_BRAIN_PROJECT = ProjectId.make("proj-second-brain");
const OTHER_PROJECT = ProjectId.make("proj-other");

const secondBrainThread = {
  ...liveThreadShell(ThreadId.make("appdata-mcp-second-brain")),
  projectId: SECOND_BRAIN_PROJECT,
};
const otherThread = {
  ...liveThreadShell(ThreadId.make("appdata-mcp-other")),
  projectId: OTHER_PROJECT,
};

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "appdata-toolkit-test", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "appdata-toolkit-test", version: "1" },
  },
  getClient: Effect.die("No transport is needed for an in-process MCP tool."),
});

const threadStore = {
  getThreadShell: (id: ThreadId) =>
    Effect.succeed([secondBrainThread, otherThread].find((t) => t.id === id) ?? null),
} as unknown as ThreadManagementService["Service"];

function makeThreadScope(thread: typeof secondBrainThread): McpInvocationScope {
  return {
    environmentId: ENV_ID,
    requestNamespace: "appdata-toolkit-test",
    thread: {
      threadId: thread.id,
      providerSessionId: "appdata-toolkit-test",
      providerInstanceId: thread.providerInstanceId,
    },
    client: undefined,
    issuedAt: 0,
    capabilities: new Set(),
  };
}

function callTool(
  server: McpServer.McpServer["Service"],
  thread: typeof secondBrainThread,
  args: Record<string, unknown>,
) {
  return server
    .callTool({
      name: BOTTEGA_APP_DATA_TOOLS.appData,
      arguments: args,
    })
    .pipe(
      Effect.provideService(McpSchema.McpServerClient, client),
      Effect.provideService(McpInvocationContext, makeThreadScope(thread)),
    );
}

function parseToolResult(result: McpSchema.CallToolResult) {
  const first = result.content[0];
  const text = first && first.type === "text" ? first.text : "";
  return {
    isError: result.isError === true,
    text,
    json: text.startsWith("{") ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

it.effect(
  "authorizes read-only MCP queries over granted tables and rejects ungranted tables, writes, and revoked grants",
  () =>
    Effect.gen(function* () {
      const tempRoot = yield* Effect.acquireRelease(
        Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-appdata-mcp-test-")),
        ),
        (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
      );

      const dbLayer = NodeSqliteClient.layer({ filename: ":memory:" });
      const appDataLayer = Layer.effect(
        AppDataService,
        Effect.gen(function* () {
          yield* Migration0014;
          yield* Migration0016;
          return yield* makeAppDataService({
            rootDir: tempRoot,
            retentionIntervalMs: 0,
          });
        }),
      ).pipe(Layer.provideMerge(dbLayer));

      const mcpLayer = toolkitRegistration(AppDataToolkit, AppDataHandlers.layer).pipe(
        Layer.provideMerge(layerInProcessMcpServer),
        Layer.provide(NodeCrypto.layer),
        Layer.provideMerge(appDataLayer),
        Layer.provide(Layer.succeed(ThreadManagementService, threadStore)),
      );

      yield* Effect.gen(function* () {
        const appData = yield* AppDataService;
        const server = yield* McpServer.McpServer;

        const dataset = yield* appData.create({
          appId: "x-reader",
          name: "X Reading History",
          description: "Saved reading history.",
          timeZone: "UTC",
        });
        yield* appData.migrate({
          dataId: dataset.dataId,
          name: "init_x",
          sql: `
            CREATE TABLE x_history (post_id TEXT PRIMARY KEY, handle TEXT NOT NULL, excerpt TEXT NOT NULL);
            CREATE TABLE x_views (event_id TEXT PRIMARY KEY, post_id TEXT NOT NULL);
            INSERT INTO x_history VALUES ('p1', '@karpathy', 'Local SQLite archive');
            INSERT INTO x_views VALUES ('e1', 'p1');
          `,
          tables: [
            { name: "x_history", description: "Visible reading history." },
            { name: "x_views", description: "Hidden view log." },
          ],
          source: "app:x-reader",
        });
        yield* appData.setTableVisibility({
          dataId: dataset.dataId,
          table: "x_views",
          hidden: true,
        });

        // Granting a hidden table is rejected.
        const hiddenGrant = yield* Effect.flip(
          appData.grantProject({
            dataId: dataset.dataId,
            projectId: SECOND_BRAIN_PROJECT,
            allowedTables: ["x_views"],
          }),
        );
        expect(hiddenGrant.code).toBe("invalid_request");

        // Before grant: project sees no datasets and query is rejected.
        const beforeList = parseToolResult(
          yield* callTool(server, secondBrainThread, { action: "list" }),
        );
        expect(beforeList.isError).toBe(false);
        expect(beforeList.json?.datasets).toEqual([]);

        const beforeQuery = parseToolResult(
          yield* callTool(server, secondBrainThread, {
            action: "query",
            data_id: dataset.dataId,
            sql: "SELECT post_id FROM x_history",
          }),
        );
        expect(beforeQuery.isError).toBe(true);

        // Grant read-only access on x_history to Second Brain project.
        const grant = yield* appData.grantProject({
          dataId: dataset.dataId,
          projectId: SECOND_BRAIN_PROJECT,
          allowedTables: ["x_history"],
        });
        expect(grant.allowedTables).toEqual(["x_history"]);

        // Second Brain lists and queries granted table cleanly.
        const afterList = parseToolResult(
          yield* callTool(server, secondBrainThread, { action: "list" }),
        );
        expect(afterList.isError).toBe(false);
        expect(afterList.json?.datasets).toHaveLength(1);

        const authorizedQuery = parseToolResult(
          yield* callTool(server, secondBrainThread, {
            action: "query",
            data_id: dataset.dataId,
            sql: "SELECT post_id, handle FROM x_history WHERE handle = ?",
            params: ["@karpathy"],
          }),
        );
        expect(authorizedQuery.isError).toBe(false);
        expect(authorizedQuery.json?.rows).toEqual([{ post_id: "p1", handle: "@karpathy" }]);

        // Hidden/ungranted table and write SQL are rejected even while granted.
        const hiddenRead = parseToolResult(
          yield* callTool(server, secondBrainThread, {
            action: "query",
            data_id: dataset.dataId,
            sql: "SELECT * FROM x_views",
          }),
        );
        expect(hiddenRead.isError).toBe(true);

        const writeAttempt = parseToolResult(
          yield* callTool(server, secondBrainThread, {
            action: "query",
            data_id: dataset.dataId,
            sql: "DELETE FROM x_history",
          }),
        );
        expect(writeAttempt.isError).toBe(true);

        // Other project remains unauthorized.
        const otherQuery = parseToolResult(
          yield* callTool(server, otherThread, {
            action: "query",
            data_id: dataset.dataId,
            sql: "SELECT * FROM x_history",
          }),
        );
        expect(otherQuery.isError).toBe(true);

        // Revoking the grant immediately blocks subsequent MCP queries.
        const revoked = yield* appData.revokeProject({
          dataId: dataset.dataId,
          projectId: SECOND_BRAIN_PROJECT,
        });
        expect(revoked.revoked).toBe(true);

        const afterRevoke = parseToolResult(
          yield* callTool(server, secondBrainThread, {
            action: "query",
            data_id: dataset.dataId,
            sql: "SELECT post_id FROM x_history",
          }),
        );
        expect(afterRevoke.isError).toBe(true);
      }).pipe(Effect.provide(mcpLayer));
    }),
);
