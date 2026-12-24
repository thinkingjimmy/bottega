/**
 * [INPUT]: Base command chips, completed database calls, and saved table notices from a chat.
 * [OUTPUT]: Regression coverage for selecting the Base link for a reply.
 * [POS]: Tests the navigation shared by desktop and native chat.
 * [PROTOCOL]: Update this header when making changes.
 */
import { MessageId, ProjectId, RunId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_TOOLS } from "@t3tools/contracts/bottega";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { baseTargetFromRoute } from "@t3tools/contracts/baseRoutes";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import { expect, it } from "vite-plus/test";
import { v2Now, v2ThreadId } from "../state/orchestrationV2TestFixtures.ts";
import { baseRouteForTool } from "./baseToolRoute.ts";
import { deriveBaseReplies } from "./baseReply.ts";

const runId = RunId.make("ledger");
const item = {
  id: TurnItemId.make("item"),
  threadId: v2ThreadId,
  runId,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 0,
  status: "completed",
  title: null,
  startedAt: v2Now,
  completedAt: v2Now,
  updatedAt: v2Now,
} as const;

const user = {
  ...item,
  type: "user_message",
  messageId: MessageId.make("prompt"),
  createdBy: "user",
  creationSource: "web",
  inputIntent: "turn_start",
  text: "Set up my ledger",
  attachments: [],
  context: {
    version: 1,
    records: [
      {
        version: 1,
        kind: "bottega-skill",
        skillId: "use-base",
        contextId: toKindScopedComposerContextId("bottega-skill", "use-base"),
        label: "用 Base 记录",
      },
    ],
  },
} as const satisfies OrchestrationV2TurnItem;

const write = {
  ...item,
  type: "dynamic_tool",
  toolName: `mcp__bottega_direct__${BOTTEGA_BASE_TOOLS.exec}`,
  input: {},
} as const;

const replies = (...items: OrchestrationV2TurnItem[]) =>
  deriveBaseReplies(items.map((item) => ({ item })));

it("links a reused table even when the only write adds a view", () => {
  const record = {
    table: "_base_views",
    key: [{ column: "id", storage: "text", value: "流水/all" }],
  };
  expect(replies(user, { ...write, output: { record } }).get(runId)?.route).toBe(
    "view/%E6%B5%81%E6%B0%B4%2Fall",
  );
});

it("opens the confirmed saved view before or after other table reads and writes", () => {
  const tableRead = {
    ...write,
    toolName: BOTTEGA_BASE_TOOLS.query,
    input: { sql: "SELECT * FROM ledger" },
  };
  const tableWrite = { ...write, input: { sql: "UPDATE ledger SET amount = 12" } };
  const view = {
    ...write,
    toolName: BOTTEGA_BASE_TOOLS.query,
    output: {
      record: { table: "_base_views", key: [{ column: "id", storage: "text", value: "income" }] },
    },
  };
  for (const sequence of [
    [tableRead, view, tableWrite],
    [view, tableWrite, tableRead],
  ]) {
    expect(replies(user, ...sequence).get(runId)?.route).toBe("view/income");
  }
});

it("uses the confirmed table and ignores later failed writes and other turns", () => {
  const record = { table: "记账", key: [{ column: "id", storage: "integer", value: 1 }] };
  const recordRoute = baseRouteForTool({ ...write, output: { record } });
  expect(baseTargetFromRoute(recordRoute!)).toEqual({
    table: "记账",
    record: '[["id","integer",1]]',
  });
  const other = RunId.make("other");
  const links = replies(
    user,
    { ...write, output: { record } },
    { ...write, toolName: BOTTEGA_BASE_TOOLS.query, input: { sql: "SELECT * FROM unrelated" } },
    { ...write, input: { sql: "UPDATE wrong SET value = 0" }, output: { isError: true } },
    { ...write, runId: other, input: { sql: "UPDATE other SET value = 1" } },
  );
  expect(links.get(runId)?.route).toBe("table/%E8%AE%B0%E8%B4%A6");
  expect(links.has(other)).toBe(false);
});

it("keeps one project entry for a Base chip without visible tools and skips ordinary text", () => {
  const { context: _context, ...prompt } = user;
  const reference = "[用 Base 记录](t3-context://v1/bottega-skill/bottega-skill_use-base)";
  expect(replies({ ...prompt, text: reference }).get(runId)?.route).toBe("");
  expect(replies({ ...prompt, text: "Explain /base" }).size).toBe(0);
  expect(replies({ ...prompt, text: "`" + reference + "`" }).size).toBe(0);
});

it("identifies the existing card when an agent creates a table", () => {
  const table = { projectId: ProjectId.make("project"), name: "ledger" };
  const notice = { ...item, type: "system_notice", baseTable: table, message: "ledger" } as const;
  expect(replies(user, notice).get(runId)?.createdTable).toEqual(table);
});

it("generates direct record links for bottega_base_update_attachments and bottega_base_exec(rowUpdate)", () => {
  const record = {
    table: "shots",
    tableId: "tbl-shots",
    recordRevision: "0:1",
    key: [{ column: "id", storage: "integer", value: 2 }],
  };
  const attachmentWrite = {
    ...write,
    toolName: `mcp__bottega_direct__${BOTTEGA_BASE_TOOLS.updateAttachments}`,
    input: { table: "shots", tableId: "tbl-shots", column: "media" },
    output: { status: "updated", record },
  };
  const rowUpdateWrite = {
    ...write,
    toolName: `mcp__bottega_direct__${BOTTEGA_BASE_TOOLS.exec}`,
    input: { rowUpdate: { table: "shots", tableId: "tbl-shots" } },
    output: { status: "updated", record },
  };
  const attachFileCall = {
    ...write,
    toolName: `mcp__bottega_direct__${BOTTEGA_BASE_TOOLS.attachFile}`,
    input: { path: "renders/shot02.png" },
    output: { id: `${"a".repeat(64)}.png`, name: "shot02.png", type: "image/png", size: 128 },
  };

  for (const call of [attachmentWrite, rowUpdateWrite]) {
    expect(baseTargetFromRoute(baseRouteForTool(call)!)).toEqual({
      table: "shots",
      record: '[["id","integer",2]]',
    });
    expect(baseRouteForTool({ ...call, output: { status: "replayed" } })).toBe("table/shots");
  }
  for (const status of [
    "armed",
    "bound",
    "executing",
    "completed",
    "cancelled",
    "failed",
    "expired",
  ] as const) {
    const pendingWrite = {
      ...attachmentWrite,
      input: { table: "shots", tableId: "tbl-shots", column: "media", onGeneratedImage: {} },
      output: { status, jobId: "bpw-1", operationId: "op-1" },
    };
    expect(baseRouteForTool(pendingWrite)).toBeUndefined();
  }
  const generatedImage = {
    ...write,
    toolName: "image_gen.imagegen",
    title: "Image generated",
    input: { prompt: "Shot 2" },
    output: {
      status: "completed",
      threadAttachmentId: "thread-1-00000000-0000-4000-8000-000000000001",
    },
  };
  expect(baseRouteForTool(generatedImage)).toBeUndefined();
  expect(baseRouteForTool(attachFileCall)).toBe("");
});
