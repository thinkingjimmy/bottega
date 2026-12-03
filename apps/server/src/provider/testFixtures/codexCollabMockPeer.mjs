/**
 * [INPUT]: A scripted app-server exchange and the recorded collaboration wire fixture.
 * [OUTPUT]: Codex JSON-RPC replies, paginated terminal listings, and observable test service shutdown.
 * [POS]: Scripted provider for orchestration and Web acceptance scenarios.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeReadline from "node:readline";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  NodeFS.readFileSync(NodePath.join(here, "codexMultiAgentWire.json"), "utf8"),
);
const script = JSON.parse(NodeFS.readFileSync(process.env.T3_CODEX_COLLAB_SCRIPT, "utf8"));

const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
let turnStartCount = 0;
let activeTurn;
let activeTurnScript = script;
const activeTerminals = new Map();
let failNextTerminalList = script.failFirstTerminalList;
const openServerRequests = new Map();
const rl = NodeReadline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method } = message;
  if (openServerRequests.has(id)) {
    // Match real Codex's resolved item ID so the runtime closes the corresponding approval card.
    const request = openServerRequests.get(id);
    openServerRequests.delete(id);
    NodeFS.appendFileSync(
      `${process.env.T3_CODEX_COLLAB_SCRIPT}.approvalResponses`,
      `${JSON.stringify({ id, label: request.label, result: message.result ?? null })}\n`,
    );
    write({
      jsonrpc: "2.0",
      method: "serverRequest/resolved",
      params: {
        threadId: script.rootThreadId,
        requestId: request.itemId ?? request.label,
      },
    });
    return;
  }
  if (
    method === undefined &&
    activeTurnScript.serverRequests?.some((request) => request.id === id)
  ) {
    NodeFS.appendFileSync(
      `${process.env.T3_CODEX_COLLAB_SCRIPT}.responses`,
      `${JSON.stringify({ id, result: message.result, error: message.error })}\n`,
    );
    if (activeTurnScript.completeTurnOnServerResponse && activeTurn) {
      write({
        jsonrpc: "2.0",
        method: "turn/completed",
        params: {
          threadId: script.rootThreadId,
          turn: { ...activeTurn, status: "completed" },
        },
      });
    }
    return;
  }
  if (method === "initialize") {
    write({
      id,
      result: {
        userAgent: `t3-collab-mock/${script.version ?? "0.0.0"}`,
        codexHome: "/tmp",
        platformFamily: "unix",
        platformOs: "linux",
      },
    });
    return;
  }
  if (method === "account/read") {
    write({
      id,
      result: { account: script.account ?? { type: "apiKey" }, requiresOpenaiAuth: false },
    });
    return;
  }
  if (method === "account/rateLimits/read" && script.failRateLimitsRead) {
    write({ id, error: { code: -32000, message: "usage unavailable" } });
    return;
  }
  if (method === "account/rateLimitResetCredit/consume" && script.resetCreditOutcome) {
    write({ id, result: { outcome: script.resetCreditOutcome } });
    return;
  }
  if (method === "skills/list" || method === "model/list") {
    write({ id, result: { data: [] } });
    return;
  }
  if (method === "thread/start") {
    write({ id, result: fixture.responses.threadStart });
    return;
  }
  if (method === "mcpServer/oauth/login" && script.mcpAuthorizationUrl !== undefined) {
    write({ id, result: { authorizationUrl: script.mcpAuthorizationUrl } });
    return;
  }
  if (
    script.recordRequests &&
    [
      "thread/inject_items",
      "thread/resume",
      "thread/backgroundTerminals/list",
      "thread/backgroundTerminals/terminate",
    ].includes(method)
  ) {
    NodeFS.appendFileSync(
      `${process.env.T3_CODEX_COLLAB_SCRIPT}.requests`,
      `${JSON.stringify({ method, params: message.params })}\n`,
    );
  }
  if (method === "thread/inject_items" && script.recordRequests) {
    write({ id, result: {} });
    return;
  }
  if (method === "thread/resume") {
    const threadId = message.params?.threadId;
    const childSnapshot = script.childResumeSnapshots?.[threadId];
    if (script.resumeRequestMarker) {
      write({
        jsonrpc: "2.0",
        method: "serverRequest/resolved",
        params: {
          threadId: script.rootThreadId,
          requestId: script.resumeRequestMarker,
        },
      });
    }
    if (childSnapshot?.hang) {
      return;
    }
    if (childSnapshot?.error) {
      write({ id, error: { code: -32000, message: childSnapshot.error } });
      return;
    }
    if (childSnapshot) {
      write({
        id,
        result: {
          ...fixture.responses.threadStart,
          model: childSnapshot.model,
          reasoningEffort: childSnapshot.reasoningEffort,
          thread: {
            ...fixture.responses.threadStart.thread,
            id: threadId,
            sessionId: threadId,
          },
        },
      });
      for (const notification of childSnapshot.notifications ?? []) {
        write({ jsonrpc: "2.0", method: notification.method, params: notification.params });
      }
      return;
    }
    write({ id, result: fixture.responses.threadStart });
    return;
  }
  if (method === "turn/start") {
    const turnId = script.turnIds?.[turnStartCount];
    const turn = turnId
      ? { ...fixture.responses.turnStart.turn, id: turnId }
      : fixture.responses.turnStart.turn;
    activeTurn = turn;
    activeTurnScript = script.turns?.[turn.id] ?? script;
    turnStartCount += 1;
    write({ id, result: { ...fixture.responses.turnStart, turn } });
    const rootThreadId = script.rootThreadId;
    if (script.onlyFirstTurnStarts !== true || turnStartCount === 1) {
      write({
        jsonrpc: "2.0",
        method: "turn/started",
        params: { threadId: rootThreadId, turn },
      });
    }
    for (const notification of activeTurnScript.notifications ?? []) {
      const { item, threadId } = notification.params ?? {};
      const processId = item?.processId ?? script.terminalProcessIds?.[item?.id];
      if (item?.type === "commandExecution" && typeof processId === "string") {
        const key = JSON.stringify([threadId, processId]);
        if (notification.method === "item/started" && !activeTerminals.has(key)) {
          const terminal = { itemId: item.id, processId, command: item.command, cwd: item.cwd };
          const service = script.terminalProcessIds?.[item.id]
            ? NodeHttp.createServer((_req, res) => res.end(item.id))
            : undefined;
          service?.listen(0, "127.0.0.1", () => {
            NodeFS.writeFileSync(
              `${process.env.T3_CODEX_COLLAB_SCRIPT}.${processId}.port`,
              String(service.address().port),
            );
          });
          activeTerminals.set(key, { threadId, terminal, service });
        }
        if (notification.method === "item/completed") {
          activeTerminals.get(key)?.service?.close();
          activeTerminals.delete(key);
        }
      }
      write({ jsonrpc: "2.0", method: notification.method, params: notification.params });
    }
    for (const [index, request] of (activeTurnScript.serverRequests ?? []).entries()) {
      if (request.id !== undefined) {
        write({ jsonrpc: "2.0", id: request.id, method: request.method, params: request.params });
        continue;
      }
      const requestId = 9000 + index;
      const label = request.label ?? `approval-${requestId}`;
      openServerRequests.set(requestId, { label, itemId: request.params?.itemId });
      const params = JSON.parse(
        JSON.stringify(request.params)
          .replaceAll("${threadId}", String(rootThreadId))
          .replaceAll("${turnId}", String(turn.id)),
      );
      write({ jsonrpc: "2.0", id: requestId, method: request.method, params });
    }
    if (activeTurnScript.holdTurnOpen !== true) {
      write({
        jsonrpc: "2.0",
        method: "turn/completed",
        params: {
          threadId: rootThreadId,
          turn: { ...turn, status: "completed" },
        },
      });
    }
    return;
  }
  if (method === "thread/backgroundTerminals/list") {
    if (failNextTerminalList) {
      failNextTerminalList = false;
      write({ id, error: { code: -32000, message: "Terminal list unavailable" } });
      return;
    }
    const terminals = [...activeTerminals.values()].filter(
      (entry) => entry.threadId === message.params.threadId,
    );
    const offset = Number(message.params.cursor ?? 0);
    const data = terminals.slice(offset, offset + 1).map((entry) => entry.terminal);
    write({
      id,
      result: { data, nextCursor: offset + 1 < terminals.length ? String(offset + 1) : null },
    });
    return;
  }
  // bottega: A successful Stop must close the selected service before acknowledging the RPC.
  if (method === "thread/backgroundTerminals/terminate") {
    const key = JSON.stringify([message.params.threadId, message.params.processId]);
    const service = activeTerminals.get(key)?.service;
    const terminated = activeTerminals.delete(key);
    const reply = () => write({ id, result: { terminated } });
    if (service) {
      service.close(reply);
      service.closeAllConnections();
    } else {
      reply();
    }
    return;
  }
  if (method === "turn/interrupt") {
    const target = message.params?.threadId;
    NodeFS.appendFileSync(
      `${process.env.T3_CODEX_COLLAB_SCRIPT}.interrupts`,
      `${JSON.stringify({ threadId: target, turnId: message.params?.turnId })}\n`,
    );
    if (
      script.expectedActiveTurnId &&
      message.params?.threadId === script.rootThreadId &&
      message.params?.turnId !== script.expectedActiveTurnId
    ) {
      write({
        id,
        error: {
          code: -32000,
          message: `expected active turn id ${message.params?.turnId} but found ${script.expectedActiveTurnId}`,
        },
      });
      return;
    }
    if (script.failInterruptFor && script.failInterruptFor === target) {
      write({ id, error: { code: -32000, message: "thread already closed" } });
      return;
    }
    if (script.hangInterruptFor && script.hangInterruptFor === target) {
      return;
    }
    write({ id, result: {} });
    return;
  }
  if (id !== undefined) {
    write({ id, result: {} });
  }
});
