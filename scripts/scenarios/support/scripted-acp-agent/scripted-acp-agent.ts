/**
 * [INPUT]: A JSON turn script, optional local fixture bindings, ACP requests, and the HTTP MCP server.
 * [OUTPUT]: ACP replies with optional published links, session loading, prompt checks, and a transcript of tool results and errors.
 * [POS]: Deterministic test agent for workflows that need real MCP side effects.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- A standalone ACP agent process without an Effect runtime; it speaks raw MCP over HTTP.
import * as NodeAssert from "node:assert/strict";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeSqlite from "node:sqlite";
import * as NodeURL from "node:url";

interface McpServer {
  readonly type: "http";
  readonly name: string;
  readonly url: string;
  readonly headers: ReadonlyArray<{ readonly name: string; readonly value: string }>;
}

interface Call {
  readonly name: string;
  readonly arguments?: Record<string, unknown>;
  readonly reuseResultUrl?: boolean;
  readonly workspaceAsset?: string;
  readonly writeFiles?: Readonly<Record<string, string>>;
  readonly errorMessage?: string;
  readonly reportContentBlocks?: boolean;
}

interface Turn {
  readonly match: string;
  readonly contains?: string;
  readonly excludes?: string;
  readonly expectStoredMessagePrefix?: string;
  readonly holdUntilFile?: string;
  readonly calls: ReadonlyArray<Call>;
  readonly reply: string;
  readonly refuse?: boolean;
}

interface Script {
  readonly modelId?: string;
  readonly loadSession?: boolean;
  readonly fixtureModule?: string;
  readonly catalog: ReadonlyArray<string>;
  readonly turns: ReadonlyArray<Turn>;
}

interface PreparedTurn {
  readonly calls: ReadonlyArray<Call>;
  readonly evidence?: unknown;
  readonly args: (call: Call) => Record<string, unknown>;
  readonly observe: (call: Call, result: unknown) => void;
  readonly finish: () => Promise<void>;
}

interface FixtureModule {
  readonly matchTurn: (turn: Turn, prompt: string) => boolean;
  readonly prepareTurn: (
    scriptFile: string,
    sessionId: string,
    turn: Turn,
    prompt: string,
    cwd: string,
  ) => Promise<PreparedTurn>;
}

interface Message {
  readonly id?: number | string;
  readonly method: string;
  readonly params?: {
    readonly protocolVersion?: number;
    readonly sessionId?: string;
    readonly cwd?: string;
    readonly mcpServers?: ReadonlyArray<McpServer>;
    readonly prompt?: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
  };
}

interface ToolReply {
  readonly isError?: boolean;
  readonly structuredContent?: unknown;
  readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
}

const [scriptFile, transcriptFile] = process.argv.slice(2);
NodeAssert.ok(scriptFile && transcriptFile, "Pass a script and transcript file.");
const script = JSON.parse(await NodeFSP.readFile(scriptFile, "utf8")) as Script;
const fixture = script.fixtureModule
  ? ((await import(
      NodeURL.pathToFileURL(NodePath.resolve(NodePath.dirname(scriptFile), script.fixtureModule))
        .href
    )) as FixtureModule)
  : undefined;
const sessions = new Map<string, { mcp: McpServer; cwd: string }>();

function output(message: object) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
}

async function runTurn(
  sessionId: string,
  turn: Turn,
  prompt: string,
  storedMessageCopies?: number,
) {
  const session = sessions.get(sessionId);
  NodeAssert.ok(session, "The ACP session did not receive Bottega's HTTP MCP server.");
  const { mcp, cwd } = session;
  const headers = new Headers(mcp.headers.map(({ name, value }) => [name, value]));
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json, text/event-stream");
  // Exercise the same initial tool list used by provider sessions that defer optional tools.
  headers.set("T3-Tool-Exposure", "deferred");
  let id = 0;
  const request = async <Result>(
    method: string,
    params?: object,
    notification = false,
  ): Promise<Result> => {
    const response = await fetch(mcp.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(notification ? {} : { id: ++id }),
        method,
        params,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    NodeAssert.ok(response.ok, `MCP ${method} returned HTTP ${response.status}.`);
    const session = response.headers.get("Mcp-Session-Id");
    if (session !== null) headers.set("Mcp-Session-Id", session);
    const content = await response.text();
    if (notification) return undefined as Result;
    const payload = response.headers.get("Content-Type")?.startsWith("text/event-stream")
      ? content
          .split(/\r?\n/)
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : content;
    NodeAssert.ok(payload, `MCP ${method} sent no response.`);
    const envelope = JSON.parse(payload) as { result: Result; error?: { message?: string } };
    NodeAssert.ok(envelope.error === undefined, envelope.error?.message);
    return envelope.result;
  };

  const initialized = await request<{ protocolVersion: string; instructions?: string }>(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "bottega-scripted-acp", version: "1.0.0" },
    },
  );
  NodeAssert.match(initialized.instructions ?? "", /reuse a table when its description fits/);
  headers.set("Mcp-Protocol-Version", initialized.protocolVersion);
  await request("notifications/initialized", undefined, true);
  const { tools } = await request<{ tools: ReadonlyArray<{ name: string }> }>("tools/list", {});
  const listed = tools.map(({ name }) => name);
  for (const tool of script.catalog) {
    NodeAssert.ok(listed.includes(tool), `${tool} must be listed before tool search.`);
  }

  const results: unknown[] = [];
  let resultUrl: string | undefined;
  let replyText = turn.reply;
  const prepared = await fixture?.prepareTurn(scriptFile!, sessionId, turn, prompt, cwd);
  for (const call of prepared?.calls ?? turn.calls) {
    for (const [name, text] of Object.entries(call.writeFiles ?? {})) {
      const filename = NodePath.resolve(cwd, name);
      NodeAssert.ok(
        filename.startsWith(cwd + NodePath.sep),
        "Fixture files stay in the workspace.",
      );
      await NodeFSP.writeFile(filename, text);
    }
    if (call.reuseResultUrl)
      NodeAssert.ok(resultUrl, "An earlier tool must return an artifact URL.");
    const args = {
      ...(prepared?.args(call) ?? call.arguments),
      ...(call.reuseResultUrl ? { url: resultUrl } : {}),
      ...(call.workspaceAsset ? { args: { file: NodePath.join(cwd, call.workspaceAsset) } } : {}),
    };
    const toolCallId = NodeCrypto.randomUUID();
    output({
      method: "session/update",
      params: {
        sessionId,
        update: {
          sessionUpdate: "tool_call",
          toolCallId,
          title: `mcp__bottega__${call.name}`,
          kind: "other",
          status: "in_progress",
          rawInput: { ServerName: "bottega", ToolName: call.name, Arguments: args },
        },
      },
    });
    const reply = await request<ToolReply>("tools/call", { name: call.name, arguments: args });
    const errorMessage = call.errorMessage;
    NodeAssert.equal(
      reply.isError ?? false,
      errorMessage !== undefined,
      JSON.stringify({ call: call.name, content: reply.content, previousCalls: results }),
    );
    if (errorMessage !== undefined) {
      NodeAssert.ok(
        reply.content.some(({ text }) => text?.includes(errorMessage)),
        JSON.stringify(reply.content),
      );
    }
    const message = reply.content.find(({ type }) => type === "text")?.text;
    let result = reply.structuredContent;
    if (result === undefined || result === null) {
      try {
        result = JSON.parse(message ?? "null");
      } catch (cause) {
        if (errorMessage === undefined) throw cause;
        result = message;
      }
    }
    if (result && typeof result === "object" && "url" in result && typeof result.url === "string") {
      resultUrl = result.url;
      if ("view_url" in result && typeof result.view_url === "string") {
        replyText = replyText
          .replaceAll("{{view_url}}", result.view_url)
          .replaceAll("{{artifactId}}", resultUrl.slice(resultUrl.lastIndexOf("/") + 1));
      }
    }
    prepared?.observe(call, result);
    results.push({
      name: call.name,
      result,
      images: reply.content.filter(({ type }) => type === "image").length,
    });
    output({
      method: "session/update",
      params: {
        sessionId,
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId,
          status: reply.isError ? "failed" : "completed",
          rawOutput: call.reportContentBlocks ? reply.content : result,
        },
      },
    });
  }
  await prepared?.finish();
  await NodeFSP.appendFile(
    transcriptFile!,
    JSON.stringify({
      sessionId,
      match: turn.match,
      listed: script.catalog,
      calls: results,
      ...(storedMessageCopies === undefined ? {} : { storedMessageCopies }),
      ...(prepared?.evidence === undefined ? {} : { fixtureEvidence: prepared.evidence }),
    }) + "\n",
  );

  const serverSession = headers.get("Mcp-Session-Id");
  if (serverSession !== null) {
    await fetch(mcp.url, { method: "DELETE", headers, signal: AbortSignal.timeout(5_000) });
  }
  return replyText;
}

async function waitForRelease(file: string) {
  const directory = NodePath.dirname(file);
  const stop = new AbortController();
  const watch = NodeFSP.watch(directory, { signal: stop.signal });
  let next = watch.next();
  try {
    while (!(await NodeFSP.readdir(directory)).includes(NodePath.basename(file))) {
      NodeAssert.equal((await next).done, false);
      next = watch.next();
    }
  } finally {
    stop.abort();
    await next.catch(() => undefined);
    await watch.return?.();
  }
}

const lines = NodeReadline.createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  if (line.trim().length === 0) continue;
  const { id: requestId, method, params } = JSON.parse(line) as Message;
  if (requestId === undefined) continue;

  try {
    switch (method) {
      case "initialize":
        output({
          id: requestId,
          result: {
            protocolVersion: params?.protocolVersion ?? 1,
            agentCapabilities: {
              mcpCapabilities: { http: true },
              ...(script.loadSession ? { loadSession: true } : {}),
            },
            agentInfo: { name: "Scripted ACP", version: "1.0.0" },
            authMethods: [],
          },
        });
        break;
      case "session/new":
      case "session/load": {
        const loading = method === "session/load";
        if (loading && !script.loadSession) {
          output({ id: requestId, error: { code: -32601, message: "Unsupported ACP method." } });
          break;
        }
        const sessionId = loading ? params?.sessionId : NodeCrypto.randomUUID();
        NodeAssert.ok(sessionId);
        const endpoint = params?.mcpServers?.find(
          (server) => server.type === "http" && server.name === "bottega",
        );
        // Provider health probes open a session without any MCP servers.
        if (endpoint !== undefined && params?.cwd)
          sessions.set(sessionId, { mcp: endpoint, cwd: params.cwd });
        output({
          id: requestId,
          result: {
            ...(loading ? {} : { sessionId }),
            models: {
              currentModelId: script.modelId ?? "scripted",
              availableModels: [{ modelId: script.modelId ?? "scripted", name: "Scripted" }],
            },
          },
        });
        break;
      }
      case "session/prompt": {
        const sessionId = params?.sessionId;
        NodeAssert.ok(sessionId);
        const prompt = params?.prompt?.map(({ text }) => text ?? "").join("\n") ?? "";
        // Handoff text can contain prompts from the earlier scripted turns.
        const turn = script.turns.findLast(
          (turn) => fixture?.matchTurn(turn, prompt) ?? prompt.includes(turn.match),
        );
        NodeAssert.ok(turn, "The prompt did not match any scripted turn.");
        if (turn.contains)
          NodeAssert.ok(prompt.includes(turn.contains), "Expected injected context.");
        if (turn.excludes)
          NodeAssert.ok(!prompt.includes(turn.excludes), "Unexpected injected context.");
        let storedMessageCopies: number | undefined;
        if (turn.expectStoredMessagePrefix) {
          using database = new NodeSqlite.DatabaseSync(
            NodePath.join(NodePath.dirname(scriptFile!), "userdata/statev2.sqlite"),
            { readOnly: true },
          );
          const rows = database
            .prepare(`
              SELECT json_extract(payload_json, '$.text') AS text
              FROM orchestration_v2_projection_messages
              WHERE message_id LIKE ? AND instr(json_extract(payload_json, '$.text'), ?) > 0
            `)
            .all(`${turn.expectStoredMessagePrefix}%`, turn.match);
          NodeAssert.equal(rows.length, 1, "Expected one persisted user message.");
          const text = rows[0]?.text;
          NodeAssert.ok(typeof text === "string" && text.length > 0);
          storedMessageCopies = prompt.split(text).length - 1;
          NodeAssert.equal(storedMessageCopies, 1, "The agent must receive the stored text once.");
        }
        const replyText = await runTurn(sessionId, turn, prompt, storedMessageCopies);
        if (turn.holdUntilFile) await waitForRelease(turn.holdUntilFile);
        if (turn.refuse) {
          output({ id: requestId, result: { stopReason: "refusal" } });
          break;
        }
        output({
          method: "session/update",
          params: {
            sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: replyText },
            },
          },
        });
        output({ id: requestId, result: { stopReason: "end_turn" } });
        break;
      }
      default:
        output({ id: requestId, error: { code: -32601, message: "Unsupported ACP method." } });
    }
  } catch (error) {
    output({ id: requestId, error: { code: -32603, message: String(error) } });
  }
}
