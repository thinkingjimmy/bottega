/**
 * [INPUT]: The production Base, Apps, and Open Artifact MCP registrations with isolated services.
 * [OUTPUT]: Tests valid and rejected requests, caller scope, and structured tool results.
 * [POS]: Tests for the Bottega MCP toolkits at the registration boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_APP_TOOLS as app,
  BOTTEGA_BASE_TOOLS as base,
  BOTTEGA_OPEN_ARTIFACT_TOOLS as artifact,
  BOTTEGA_SPACE_FOLDERS_TOOLS as spaceFoldersTools,
  BOTTEGA_UI_REVIEW_TOOLS as uiReview,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import { AppRegistry } from "../../apps/AppRegistry.ts";
import { AppCheck } from "../../apps/check/AppCheck.ts";
import { SpaceFolderService } from "../../bottega/spaceFolders/SpaceFolderService.ts";
import { ThreadGeneratedMedia } from "../../bottega/threadGeneratedMedia.ts";
import { UiReviewService } from "../../bottega/uiReview/UiReviewService.ts";
import { OpenArtifact } from "../../openArtifact/Adapter.ts";
import { TemplateInstallRequests } from "../../openArtifact/TemplateInstallRequests.ts";
import { ThreadManagementService } from "../../orchestration-v2/ThreadManagementService.ts";
import { ProjectService } from "../../project/ProjectService.ts";
import { ProjectDb } from "../../projectDb/ProjectDb.ts";
import { ProviderInstanceRegistry } from "../../provider/ProviderInstanceRegistry.ts";
import { layerInProcessMcpServer, toolkitRegistration } from "../McpHttpServer.ts";
import { McpInvocationContext } from "../McpInvocationContext.ts";
import { liveThreadShell } from "../McpToolAccess.testkit.ts";
import * as AppHandlers from "./app/handlers.ts";
import { AppToolkit } from "./app/tools.ts";
import * as BaseHandlers from "./base/handlers.ts";
import { BaseToolkit } from "./base/tools.ts";
import * as ArtifactHandlers from "./openArtifact/handlers.ts";
import { OpenArtifactToolkit } from "./openArtifact/tools.ts";
import * as SpaceFoldersHandlers from "./spaceFolders/handlers.ts";
import { SpaceFoldersToolkit } from "./spaceFolders/tools.ts";
import * as UiReviewHandlers from "./uiReview/handlers.ts";
import { UiReviewToolkit } from "./uiReview/tools.ts";

const thread = liveThreadShell(ThreadId.make("bottega-tool-caller"));
const plan = liveThreadShell(ThreadId.make("bottega-tool-plan"), { interactionMode: "plan" });
const missing = liveThreadShell(ThreadId.make("bottega-tool-missing"));
const claudeInstanceId = ProviderInstanceId.make("claudeAgent");
const claudeThread: OrchestrationV2ThreadShell = {
  ...liveThreadShell(ThreadId.make("bottega-tool-claude")),
  providerInstanceId: claudeInstanceId,
  modelSelection: { instanceId: claudeInstanceId, model: "claude-sonnet-4-5" },
};
const backgroundSubagentThread: OrchestrationV2ThreadShell = {
  ...liveThreadShell(ThreadId.make("bottega-tool-bg-subagent"), { activeRunId: null }),
  latestRunId: RunId.make("run:previous"),
  pendingBackgroundTasks: [
    {
      kind: "subagent",
      taskId: "bg-sub-1",
      providerInstanceId: thread.providerInstanceId,
    },
  ],
};
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "bottega-tool-test", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "bottega-tool-test", version: "1" },
  },
  getClient: Effect.die("No transport is needed for an in-process MCP tool."),
});

const layer = Layer.mergeAll(
  toolkitRegistration(BaseToolkit, BaseHandlers.layer),
  toolkitRegistration(AppToolkit, AppHandlers.layer),
  toolkitRegistration(OpenArtifactToolkit, ArtifactHandlers.layer),
  toolkitRegistration(UiReviewToolkit, UiReviewHandlers.layer),
  toolkitRegistration(SpaceFoldersToolkit, SpaceFoldersHandlers.layer),
).pipe(
  Layer.provideMerge(layerInProcessMcpServer),
  Layer.provide(NodeCrypto.layer),
  Layer.provide(
    Layer.mergeAll(
      Layer.mock(ThreadManagementService)({
        getThreadShell: (id) =>
          Effect.succeed(
            [thread, plan, claudeThread, backgroundSubagentThread].find(
              (caller) => caller.id === id,
            ) ?? null,
          ),
      }),
      Layer.mock(ProviderInstanceRegistry)({
        getInstance: (instanceId) =>
          Effect.succeed(
            instanceId === claudeInstanceId
              ? ({ driverKind: "claudeAgent" } as never)
              : ({ driverKind: "codex" } as never),
          ),
      }),
      Layer.mock(ProjectService)({
        getById: (projectId) =>
          Effect.succeedSome({
            id: projectId,
            workspaceRoot: "/workspace",
          } as never),
      }),
      Layer.mock(UiReviewService)({
        buildForWorkspace: (input) =>
          Effect.succeed({
            id: "checkout-review",
            outputDir: `${input.workspaceRoot}/.bottega/ui-reviews/demo/site`,
            indexPath: `${input.workspaceRoot}/.bottega/ui-reviews/demo/site/index.html`,
            relativeUrl: "/api/ui-reviews/~grant.sig/index.html",
            ...(input.origin
              ? { previewUrl: `${input.origin}/api/ui-reviews/~grant.sig/index.html` }
              : {}),
            screenshots: 2,
            themes: ["light"],
            defaultTheme: "light",
            expiresAt: 100_000,
          }),
      }),
      Layer.mock(ProjectDb)({
        tables: () => Effect.succeed([]),
        query: ({ projectId }) => Effect.succeed({ rows: [{ projectId }], hasMore: false }),
        exec: () => Effect.succeed({ changes: 1, lastInsertRowid: 12 }),
        updateRow: (input) =>
          Effect.succeed({
            status: "updated" as const,
            record: {
              table: input.table,
              tableId: input.tableId,
              recordRevision: input.recordRevision,
              key: input.key,
            },
            committed: {
              key: input.key,
              recordRevision: input.recordRevision,
              cells: { note: { storage: "text" as const, value: "updated" } },
            },
          }),
        updateAttachments: (input) =>
          Effect.succeed({
            status: "updated" as const,
            appliedAt: "2026-12-21T00:00:00.000Z",
            attachments: input.add ?? [],
            record: {
              table: input.table,
              tableId: input.tableId,
              recordRevision: input.recordRevision,
              key: input.key,
            },
          }),
        createTable: () => Effect.succeed({ id: 4 }),
        migrate: () => Effect.succeed({ id: 5, destructive: [{ table: "expenses" }] }),
      }),
      Layer.mock(AppRegistry)({
        create: (projectId, input) => Effect.succeed({ path: `/${projectId}/${input.id}` }),
        attachProjectFile: (input) =>
          Effect.succeed({
            id: `${"a".repeat(64)}.png`,
            name: input.name ?? "frame.png",
            type: "image/png",
            size: 128,
          }),
        errors: () => Effect.succeed({ errors: [], recentCalls: [] }),
        migrationWarnings: (_projectId, changes) =>
          Effect.succeed(changes.map(({ table }) => `App uses ${table}`)),
      }),
      Layer.mock(ThreadGeneratedMedia)({
        resolveRegisteredGeneratedImageId: () => Effect.undefined,
        attachThreadAttachmentToProject: (input) =>
          Effect.succeed({
            id: `${"b".repeat(64)}.png`,
            name: input.name ?? "generated.png",
            type: "image/png",
            size: 256,
          }),
        armPendingWriteback: (input) =>
          Effect.succeed({
            status: "armed" as const,
            jobId: "job-armed-1",
            operationId: input.operationId,
            ...(input.onGeneratedImage.requestId === undefined
              ? {}
              : { requestId: input.onGeneratedImage.requestId }),
          }),
      }),
      Layer.mock(AppCheck)({
        check: () => Effect.succeed({ ok: true, findings: [], shots: [] }),
        publish: (ref) =>
          Effect.succeed({ ...ref, version: 2, url: "/apps/expenses", previousSnapshotId: null }),
      }),
      Layer.mock(OpenArtifact)({
        call: (owner, tool) => Effect.succeed({ owner, tool }),
        listAuthorizedArtifactsForThread: () => Effect.succeed([]),
        listReadablePersonalDraftDesignSystems: () => Effect.succeed([]),
        isArtifactAuthorizedForThread: () => Effect.succeed(true),
        isDesignSystemInfoAuthorizedForThread: () => Effect.succeed(true),
      }),
      Layer.mock(TemplateInstallRequests)({
        requestInstall: ({ entryKey }) =>
          Effect.succeed({
            status: "installed" as const,
            id: entryKey.split("@")[0]!,
            version: "2.7.0",
            base: "docs" as const,
            type_url: `open-artifact://type/${entryKey.split("@")[0]!}`,
          }),
      }),
      Layer.mock(SpaceFolderService)({
        list: () =>
          Effect.succeed({
            folders: [],
            memberships: [],
          }),
        listProjectBaseTables: () => Effect.succeed([]),
        getFolder: (id) =>
          Effect.succeed({
            id,
            projectId: thread.projectId,
            name: "Brand Assets",
            description: null,
            parentId: null,
            defaultDesignSystemId: null,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
          }),
        resolveDefaultDesignSystemDetailed: () => Effect.succeed(null),
      }),
    ),
  ),
);

const appRef = { id: "expenses" };
const url = "open-artifact://artifact/art_0123456789";
const cases = [
  { name: base.listTables, valid: {}, result: { tables: [] }, invalid: {}, caller: missing },
  {
    name: base.query,
    valid: { sql: "SELECT * FROM expenses" },
    result: { rows: [{ projectId: thread.projectId }], hasMore: false },
    invalid: { sql: "SELECT * FROM expenses", projectId: "other-project" },
  },
  {
    name: base.exec,
    valid: { sql: "INSERT INTO expenses (amount) VALUES (?)", params: [35] },
    result: { changes: 1, lastInsertRowid: 12 },
    invalid: { sql: "INSERT INTO expenses (amount) VALUES (35)" },
    caller: plan,
  },
  {
    name: base.exec,
    valid: {
      rowUpdate: {
        table: "expenses",
        tableId: "tbl-expenses",
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: "0:1",
        columns: [
          {
            column: "note",
            expected: { storage: "text", value: "draft" },
            next: { storage: "text", value: "updated" },
            kind: "non_attachment",
          },
        ],
      },
    },
    result: {
      status: "updated",
      record: {
        table: "expenses",
        tableId: "tbl-expenses",
        recordRevision: "0:1",
        key: [{ column: "id", storage: "integer", value: 1 }],
      },
    },
    invalid: {
      sql: "UPDATE expenses SET note = 'x'",
      rowUpdate: {
        table: "expenses",
        tableId: "tbl-expenses",
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: "0:1",
        columns: [
          {
            column: "note",
            expected: { storage: "text", value: "draft" },
            next: { storage: "text", value: "updated" },
          },
        ],
      },
    },
    caller: thread,
  },
  {
    name: base.attachFile,
    valid: { path: "renders/frame.png", name: "镜头01.png" },
    result: {
      id: `${"a".repeat(64)}.png`,
      name: "镜头01.png",
      type: "image/png",
      size: 128,
    },
    invalid: { path: "renders/frame.png" },
    caller: plan,
  },
  {
    name: base.attachFile,
    valid: {
      threadAttachmentId: "bottega-tool-caller-00000000-0000-4000-8000-000000000001",
      name: "镜头02.png",
    },
    result: {
      id: `${"b".repeat(64)}.png`,
      name: "镜头02.png",
      type: "image/png",
      size: 256,
    },
    invalid: {
      path: "renders/frame.png",
      threadAttachmentId: "bottega-tool-caller-00000000-0000-4000-8000-000000000001",
    },
    caller: thread,
  },
  {
    name: base.updateAttachments,
    valid: {
      table: "shots",
      tableId: "tbl-shots",
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: "0:1",
      column: "media",
      add: [
        {
          id: `${"a".repeat(64)}.png`,
          name: "镜头01.png",
          type: "image/png",
          size: 128,
        },
      ],
      position: "append",
      operationId: "op-shot-2-img-1",
    },
    result: {
      status: "updated",
      record: {
        table: "shots",
        tableId: "tbl-shots",
        recordRevision: "0:1",
        key: [{ column: "id", storage: "integer", value: 2 }],
      },
    },
    invalid: {
      table: "shots",
      tableId: "tbl-shots",
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: "0:1",
      column: "media",
      operationId: "",
    },
  },
  {
    name: base.updateAttachments,
    valid: {
      table: "shots",
      tableId: "tbl-shots",
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: "0:1",
      column: "media",
      position: "prepend",
      operationId: "op-shot-2-armed",
      onGeneratedImage: { name: "镜头02.png" },
    },
    result: {
      status: "armed",
      jobId: "job-armed-1",
      operationId: "op-shot-2-armed",
    },
    invalid: {
      table: "shots",
      tableId: "tbl-shots",
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: "0:1",
      column: "media",
      add: [
        {
          id: `${"a".repeat(64)}.png`,
          name: "镜头01.png",
          type: "image/png",
          size: 128,
        },
      ],
      onGeneratedImage: { name: "镜头02.png" },
      operationId: "op-shot-2-both",
    },
    caller: thread,
  },
  {
    name: base.createTable,
    valid: {
      name: "expenses",
      description: "Expenses",
      sql: "CREATE TABLE expenses (id INTEGER PRIMARY KEY, amount INT, url TEXT)",
      fields: [
        { column: "amount", label: "金额", kind: "number" },
        { column: "url", label: "凭证链接", kind: "url" },
      ],
    },
    result: { migrationId: 4 },
    invalid: {
      name: "expenses",
      description: "Expenses",
      sql: "CREATE TABLE expenses (amount INT)",
      fields: [{ column: "amount", kind: "invalid_kind" }],
    },
  },
  {
    name: base.migrate,
    valid: { name: "remove_expenses", sql: "DROP TABLE expenses" },
    result: { migrationId: 5, warnings: ["App uses expenses"] },
    invalid: { name: "Remove Expenses", sql: "DROP TABLE expenses" },
  },
  {
    name: app.create,
    valid: { ...appRef, name: "Expenses", description: "Track spending" },
    result: { path: `/${thread.projectId}/expenses` },
    invalid: { ...appRef, name: "Expenses" },
  },
  {
    name: app.check,
    valid: { ...appRef, steps: [{ do: "expect", selector: "h1" }] },
    result: { ok: true, findings: [], shots: [] },
    invalid: { ...appRef, steps: [{ do: "fill", selector: "input" }] },
  },
  {
    name: app.publish,
    valid: appRef,
    result: { projectId: thread.projectId, appId: "expenses", version: 2, url: "/apps/expenses" },
    invalid: appRef,
    caller: plan,
  },
  {
    name: app.errors,
    valid: appRef,
    result: { errors: [], recentCalls: [] },
    invalid: { id: "not an app id" },
  },
  {
    name: artifact.artifact,
    valid: { action: "quickstart", type_url: "open-artifact://type/design" },
    result: { owner: thread.id, tool: "Artifact" },
    invalid: { action: "quickstart", type_url: "open-artifact://type/INVALID_UPPER!" },
  },
  {
    name: artifact.artifact,
    valid: { action: "quickstart", type_url: "open-artifact://type/podcast-digest" },
    result: { owner: thread.id, tool: "Artifact" },
    invalid: { action: "install_template" },
  },
  {
    name: artifact.artifact,
    valid: {
      action: "install_template",
      entry: "podcast-digest@open-artifacts",
      reason: "Install official podcast digest template",
    },
    result: {
      status: "installed",
      id: "podcast-digest",
      version: "2.7.0",
      base: "docs",
      type_url: "open-artifact://type/podcast-digest",
    },
    invalid: { action: "uninstall", id: "podcast-digest" },
  },
  {
    name: artifact.artifact,
    valid: { action: "import", source: "/tmp/demo-reel.zip", open: "never" },
    result: { owner: thread.id, tool: "Artifact" },
    invalid: { action: "import", source: "/tmp/demo-reel.zip", open: "after_first_write" },
  },
  {
    name: artifact.artifact,
    valid: {
      action: "publish",
      type_url: "open-artifact://type/design",
      open: "after_first_write",
    },
    result: { owner: thread.id, tool: "Artifact" },
    invalid: { action: "publish", type_url: "open-artifact://type/design", open: "never" },
  },
  {
    name: artifact.data,
    valid: { action: "get", url, path: "table/record" },
    result: { owner: thread.id, tool: "ArtifactData" },
    invalid: { action: "get" },
  },
  {
    name: artifact.comments,
    valid: { action: "read", url },
    result: { owner: thread.id, tool: "ArtifactComments" },
    invalid: { action: "delete", url },
  },
  {
    name: uiReview.build,
    valid: { inputPath: ".bottega/ui-reviews/demo/spec.json" },
    result: {
      id: "checkout-review",
      relativeUrl: "/api/ui-reviews/~grant.sig/index.html",
      themes: ["light"],
      defaultTheme: "light",
    },
    invalid: { inputPath: ".bottega/ui-reviews/demo/spec.json" },
    caller: plan,
  },
  {
    name: uiReview.build,
    valid: { inputPath: ".bottega/ui-reviews/demo/spec.json" },
    result: { id: "checkout-review", screenshots: 2 },
    invalid: { inputPath: "" },
  },
  {
    name: spaceFoldersTools.folders,
    valid: { action: "list" },
    result: { folders: [], memberships: [], baseTables: [], availableDesignSystems: [] },
    invalid: { action: "unknown_action" },
  },
  {
    name: spaceFoldersTools.folders,
    valid: { action: "resolve_default_design_system", folder_id: "sfld_brand001" },
    result: { default_design_system: null },
    invalid: { action: "resolve_default_design_system", folder_id: "not-a-folder-id" },
  },
];

it.effect.each(cases)("$name validates input and returns a result for the calling thread", (test) =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const call = (args: Record<string, unknown>, caller = thread) =>
      server.callTool({ name: test.name, arguments: args }).pipe(
        Effect.provideService(McpSchema.McpServerClient, client),
        Effect.provideService(McpInvocationContext, {
          environmentId: EnvironmentId.make("bottega-tool-test"),
          requestNamespace: "bottega-tool-test",
          thread: {
            threadId: caller.id,
            providerSessionId: "bottega-tool-test",
            providerInstanceId: caller.providerInstanceId,
          },
          client: undefined,
          issuedAt: 0,
          capabilities: new Set<never>(),
        }),
      );

    const accepted = yield* call(test.valid);
    expect(accepted.isError).not.toBe(true);
    expect(accepted.structuredContent).toMatchObject(test.result);
    if (test.caller) {
      const rejected = yield* call(test.invalid, test.caller);
      expect(rejected.isError).toBe(true);
      expect(rejected.structuredContent).toBeUndefined();
    } else {
      expect(yield* call(test.invalid).pipe(Effect.flip)).toMatchObject({ _tag: "InvalidParams" });
    }
  }).pipe(Effect.provide(layer)),
);

it.effect(
  "bottega_base_update_attachments rejects onGeneratedImage without an active run, on unsupported providers, or with unsupported requestId on Codex",
  () =>
    Effect.gen(function* () {
      const server = yield* McpServer.McpServer;
      const callAs = (caller: typeof thread, args: Record<string, unknown>) =>
        server.callTool({ name: base.updateAttachments, arguments: args }).pipe(
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.provideService(McpInvocationContext, {
            environmentId: EnvironmentId.make("bottega-tool-test"),
            requestNamespace: "bottega-tool-test",
            thread: {
              threadId: caller.id,
              providerSessionId: "bottega-tool-test",
              providerInstanceId: caller.providerInstanceId,
            },
            client: undefined,
            issuedAt: 0,
            capabilities: new Set<never>(),
          }),
        );

      const baseArgs = {
        table: "shots",
        tableId: "tbl-shots",
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: "0:1",
        column: "media",
        operationId: "op-guard-1",
        onGeneratedImage: { name: "shot2.png" },
      };

      // Background subagent with activeRunId: null must NOT fall back to latestRunId.
      const bgRejected = yield* callAs(backgroundSubagentThread, baseArgs);
      expect(bgRejected.isError).toBe(true);

      // Non-Codex provider (no generation/expiration hooks) must be rejected with explicit-attach fallback.
      const claudeRejected = yield* callAs(claudeThread, {
        ...baseArgs,
        operationId: "op-guard-2",
      });
      expect(claudeRejected.isError).toBe(true);

      // Codex built-in image generation does not supply requestId -> reject requestId arming.
      const reqIdRejected = yield* callAs(thread, {
        ...baseArgs,
        operationId: "op-guard-3",
        onGeneratedImage: { name: "shot2.png", requestId: "req-unsupported" },
      });
      expect(reqIdRejected.isError).toBe(true);
    }).pipe(Effect.provide(layer)),
);
