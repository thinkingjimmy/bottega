/**
 * [INPUT]: Authenticated client sessions, provider-bound callers and verified Base envelopes.
 * [OUTPUT]: User decisions, protected queries and durable conversation continuation.
 * [POS]: Shared orchestration for local and remote Base access. No raw SQL or agent approvals.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { parse, encode, authenticate } from "./codec.ts";
import {
  AuthAccessWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
} from "@t3tools/contracts/auth";
import {
  CommandId,
  MessageId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  BASE_ACCESS_PROTOCOL,
  ProjectDbError,
  BaseClientCommand,
  BasePeerCommand,
  BaseRouteControl,
  BasePublicIdentity,
  type BaseAccessPacket,
  type BaseIntent,
  type BasePageCursor,
  type BaseWriteDraft,
} from "@t3tools/contracts/bottega";
import {
  parseBaseEnvelope,
  verifyBaseIdentity,
  type BaseIdentity,
} from "@t3tools/shared/bottega/baseEnvelope";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Schedule from "effect/Schedule";
import type { AuthenticatedSession } from "../../auth/EnvironmentAuth.ts";
import * as Sessions from "../../auth/SessionStore.ts";
import * as Threads from "../../orchestration-v2/ThreadManagementService.ts";
import { CloudManagedEndpointRuntime } from "../../cloud/ManagedEndpointRuntime.ts";
import { DirectEndpoints } from "../../environment/DirectEndpoints.ts";
import * as Folders from "../../project/ManagedProjectFolders.ts";
import * as Store from "./BaseAccessStore.ts";
import {
  AccessError,
  maxWriteBytes,
  taskCaller,
  type Decision,
  type RequestRow,
  type Task,
} from "./BaseAccessStore.ts";
import { coversQuery, dateBuckets, supportsMeasure } from "./scope.ts";
import type { Binding, Summary } from "./Grants.ts";
import { baseOrigins, basePrincipal, baseRoute, makeTransport } from "./BaseAccessTransport.ts";
import { makeSources, digest } from "./BaseSource.ts";
import { makeWrites } from "./BaseWrites.ts";
import { makeReturnPath } from "./ReturnPath.ts";
import { AppDataService } from "../appData/AppDataService.ts";
import { makeRouteUpdates } from "./BaseRoutes.ts";
import { makeGrants } from "./Grants.ts";

const decodeControl = Schema.decodeUnknownEffect(BaseRouteControl);
const decodePeer = Schema.decodeUnknownEffect(BasePeerCommand);
const decodeClient = Schema.decodeUnknownEffect(BaseClientCommand);
const decodeIdentity = Schema.decodeUnknownEffect(BasePublicIdentity);
const decodeJob = Schema.decodeUnknownEffect(
  Schema.Struct({ id: Schema.String, packet: Schema.String }),
);
const decodePacket = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ peer: Schema.Unknown, body: Schema.String })),
);
const isAccessError = Schema.is(AccessError);
const fail = (code: AccessError["code"]) => new AccessError({ code });
const isProjectError = Schema.is(ProjectDbError);
const errorCode = (e: unknown): AccessError["code"] => {
  if (isAccessError(e)) return e.code;
  if (isProjectError(e)) {
    if (e.code === "data_deleted") return "missing";
    if (e.code === "base_upgrade_required") return "update_x";
    if (e.code === "base_cursor_invalid") return "cursor_invalid";
  }
  return "unavailable";
};

export function baseAnswer(
  result: Effect.Success<ReturnType<Effect.Success<ReturnType<typeof makeGrants>>["query"]>>,
) {
  return {
    status: result.complete ? "complete" : "partial",
    externalMaterial: true,
    rows: result.rows,
    records: result.records,
    source: {
      label: result.source.label,
      table: result.source.table,
      timeZone: result.source.timeZone,
      ...(result.source.start ? { start: result.source.start } : {}),
      ...(result.source.end ? { end: result.source.end } : {}),
    },
    ...(result.cursor ? { cursor: result.cursor } : {}),
  };
}
const permissions = (session: AuthenticatedSession, op: BaseClientCommand["op"]) => {
  const has = (scope: (typeof session.scopes)[number]) => session.scopes.includes(scope);
  if (session.subject === "mcp-client" || !has(AuthOrchestrationReadScope)) return false;
  switch (op) {
    case "connect":
    case "manageRead":
    case "openBaseView":
    case "describe":
    case "view":
    case "selection":
    case "resolveSelection":
    case "preview":
    case "requests":
      return true;
    case "deviceCode":
    case "prepare":
    case "grants":
    case "revoke":
    case "suspend":
      return has(AuthAccessWriteScope);
    case "collectWrite":
    case "answerWrite":
    case "commit":
    case "writePreview":
    case "cancel":
    case "writeStatus":
      return has(AuthAccessWriteScope) && has(AuthOrchestrationOperateScope);
    default:
      return has(AuthOrchestrationOperateScope);
  }
};
const make = Effect.gen(function* () {
  const appData = yield* AppDataService;
  const store = yield* Store.BaseAccessStore;
  const { sql } = store;
  const threads = yield* Threads.ThreadManagementService;
  const folders = yield* Folders.ManagedProjectFolders;
  const sessions = yield* Sessions.SessionStore;
  const transport = yield* makeTransport(yield* basePrincipal);
  const self = transport.identity;
  const sources = yield* makeSources(self.id);
  const grants = yield* makeGrants(self, sources);
  const writes = yield* makeWrites(transport, sources, grants);
  const routes = yield* makeRouteUpdates(transport, grants);
  const endpoints = yield* DirectEndpoints;
  const tunnels = yield* CloudManagedEndpointRuntime;
  const localRoutes = Effect.gen(function* () {
    const direct = yield* endpoints.resolveAvailable();
    const tunnel = yield* tunnels.inspectConnector.pipe(
      Effect.timeout("1 second"),
      Effect.orElseSucceed(() => null),
    );
    return baseOrigins(
      direct.map((e) => e.httpBaseUrl),
      tunnel?.hostname,
    );
  });
  const returnPath = makeReturnPath();
  const lifetime = yield* Effect.scope;
  const collecting = new Set<string>();
  const mounts = new Map<
    string,
    { expiresAt: number; session: AuthenticatedSession; sourceId: string; embedOrigin?: string }
  >();
  let pairing: { expires: number; code: string } | undefined;
  const mount = Effect.fn("BaseAccess.mount")(
    function* (token: string) {
      const current = mounts.get(token);
      if (!current || current.expiresAt <= (yield* Clock.currentTimeMillis)) return undefined;
      yield* sessions.verifyActive(current.session.sessionId);
      if (
        !(yield* sql`SELECT 1 FROM bottega_base_sources WHERE source_id=${current.sourceId} AND retired=0`)
          .length
      )
        return undefined;
      return { expiresAt: current.expiresAt, embedOrigin: current.embedOrigin };
    },
    Effect.orElseSucceed(() => undefined),
  );
  const activeSession = (session: AuthenticatedSession) => sessions.verifyActive(session.sessionId);
  const resolve = Effect.fn("BaseAccess.caller")(function* (
    identity: Parameters<typeof store.resolve>[0],
  ) {
    const shell = yield* threads.getThreadShell(identity.threadId);
    if (
      !shell ||
      !shell.activeRunId ||
      shell.activeRunId !== identity.runId ||
      (shell.linkOrigin && !shell.linkOrigin.adopted)
    )
      return yield* fail("ended");
    const task = yield* store.resolve(identity, yield* folders.isScratchProject(shell.projectId));
    if (task.project_id !== shell.projectId) return yield* fail("ended");
    return task;
  });
  const receive = Effect.fn("BaseAccess.dispatch")(function* (
    peer: BaseIdentity,
    cmd: BasePeerCommand,
  ) {
    switch (cmd.op) {
      case "activate":
      case "resolveAttempt":
        return yield* grants.settle(peer, cmd);
      case "query":
        return yield* grants.query(peer, cmd);
      case "close":
        return yield* grants.close(peer, cmd);
      case "status": {
        yield* grants.grantFor(peer, cmd.caller, cmd.grantId, cmd.version);
        return { active: true };
      }
    }
  });
  const peerPacket = Effect.fn("BaseAccess.packet")(function* (raw: string, via?: string) {
    const { kid } = yield* Effect.try({
      try: () => parseBaseEnvelope(raw),
      catch: () => fail("invalid"),
    });
    const [row] = yield* sql<{
      identity: string;
    }>`SELECT identity FROM bottega_base_channels WHERE state IN ('prepared','active','receipt')
      AND json_extract(identity,'$.fingerprint')=${kid} LIMIT 1`;
    if (!row) return yield* fail("denied");
    const peer = parse<BaseIdentity>(row.identity);
    if (via && via !== peer.fingerprint) return yield* fail("denied");
    const msg = yield* transport.receive(peer, raw, {
      direction: "request",
      purposes: via
        ? ["activate", "resolveAttempt", "query", "close", "status"]
        : [
            "activate",
            "resolveAttempt",
            "query",
            "close",
            "status",
            "collect",
            "deliver",
            "retire",
          ],
    });
    if (msg.purpose === "collect" || msg.purpose === "deliver" || msg.purpose === "retire") {
      const control = yield* decodeControl(msg.data, {
        onExcessProperty: "error",
      });
      if (control.op !== msg.purpose) return yield* fail("invalid");
      const pin = yield* grants.channel(peer.id, control.channel, "out", true);
      if (pin.identity.fingerprint !== peer.fingerprint) return yield* fail("denied");
      let result: unknown;
      if (control.op === "retire") {
        yield* grants.retire(peer.id, control.channel, control.grantId, control.version);
        result = { retired: true };
      } else if (control.op === "collect") result = yield* returnPath.wait(control.channel);
      else result = yield* returnPath.answer(control.channel, control.id, control.packet);
      return yield* transport.send(peer, control.op, "response", msg.requestId, result);
    }
    if (
      !via &&
      !(yield* sql`SELECT 1 FROM bottega_base_channels WHERE peer_id=${peer.id} AND direction='in'
      AND state IN ('prepared','active','receipt') AND json_extract(identity,'$.fingerprint')=${kid} LIMIT 1`)
        .length
    )
      return yield* fail("denied");
    const cmd = yield* decodePeer(msg.data, {
      onExcessProperty: "error",
    });
    if (cmd.op !== msg.purpose) return yield* fail("invalid");
    const response = yield* receive(peer, cmd).pipe(
      Effect.match({
        onSuccess: (value) => ({ ok: true, value }),
        onFailure: (e) => ({ ok: false, error: errorCode(e) }),
      }),
    );
    return yield* transport.send(peer, cmd.op, "response", msg.requestId, response);
  });
  // A router may block inbound connections on the source. Only that source can
  // collect work for this channel. The inner packet still goes through normal verification.
  const collect = Effect.fn("BaseAccess.collectSource")(function* (mini: string, channel: string) {
    if (mini === self.id || collecting.has(channel)) return;
    collecting.add(channel);
    const service = Effect.gen(function* () {
      const pin = yield* grants.channel(mini, channel, "in", true);
      for (const route of pin.routes) {
        const result = yield* transport
          .exchange(pin.identity, route, "collect", { op: "collect", channel })
          .pipe(Effect.option);
        if (result._tag === "None") continue;
        if (result.value === null) return;
        const job = yield* decodeJob(result.value);
        const packet = yield* peerPacket(job.packet, pin.identity.fingerprint);
        yield* transport.exchange(pin.identity, route, "deliver", {
          op: "deliver",
          channel,
          id: job.id,
          packet,
        });
        return true;
      }
    });
    yield* service.pipe(
      Effect.repeat({ while: (again) => !!again }),
      Effect.ignore,
      Effect.ensuring(Effect.sync(() => collecting.delete(channel))),
      Effect.forkIn(lifetime),
    );
  });
  const send = Effect.fn("BaseAccess.sendToSource")(function* (
    peer: BaseIdentity,
    routes: readonly string[],
    channel: string,
    cmd: BasePeerCommand,
  ) {
    if (peer.id === self.id) {
      if (peer.fingerprint !== self.fingerprint) return yield* fail("denied");
      return yield* receive(self, cmd);
    }
    const check = (response: unknown) => {
      const reply = response as {
        ok: boolean;
        value: Effect.Success<ReturnType<typeof receive>>;
        error: AccessError["code"];
      };
      return reply.ok ? Effect.succeed(reply.value) : Effect.fail(fail(reply.error));
    };
    const useReturnPath = transport
      .throughSource(peer, cmd.op, cmd, (packet) => returnPath.send(channel, packet))
      .pipe(
        Effect.mapError(() => fail("offline")),
        Effect.flatMap(check),
      );
    // Give a freshly opened reverse route a chance to arrive before committing the activation.
    if (!returnPath.listening(channel)) yield* Effect.sleep("180 millis");
    if (returnPath.listening(channel)) return yield* useReturnPath;
    for (const route of routes) {
      const outcome = yield* transport.exchange(peer, route, cmd.op, cmd).pipe(Effect.option);
      if (outcome._tag === "Some") return yield* check(outcome.value);
      // Keep the same attempt and challenge on every route. Pro settles it only once.
      if (returnPath.listening(channel)) return yield* useReturnPath;
    }
    return yield* fail("offline");
  });
  const resume = Effect.fn("BaseAccess.resume")(function* (taskId: string) {
    const pending = yield* sql<{
      event_id: string;
    }>`SELECT event_id FROM bottega_base_outbox WHERE ref=${taskId} AND kind='resume' AND delivered IS NULL`;
    for (const { event_id: id } of pending) {
      const task = yield* store.active(taskId);
      const requestId = id.split(":")[1]!;
      const row = yield* store.request(requestId);
      const approved = row.state === "approved";
      // A provider can finish reading while the original notification is still queued.
      if (
        row.version !== Number(id.split(":")[2]) ||
        !["approved", "committed", "denied", "cancelled"].includes(row.state)
      ) {
        yield* sql`UPDATE bottega_base_outbox SET delivered=${yield* Clock.currentTimeMillis} WHERE event_id=${id}`;
        continue;
      }
      if (approved && !(yield* grants.bindings(task)).some((b) => b.binding_id === row.binding_id))
        continue;
      const commandId = CommandId.make(id);
      if (!(yield* threads.hasAcceptedReceipt(commandId))) {
        const shell = yield* threads.getThreadShell(task.thread_id);
        if (
          !shell ||
          shell.projectId !== task.project_id ||
          (shell.linkOrigin && !shell.linkOrigin.adopted)
        )
          continue;
        if (shell.activeRunId) continue;
        yield* store.active(taskId);
        yield* threads.sendToThread({
          projectId: task.project_id,
          threadId: task.thread_id,
          commandId,
          messageId: MessageId.make(id),
          text:
            row.state === "committed"
              ? "Base changes saved."
              : approved
                ? "Base access approved."
                : row.state === "cancelled"
                  ? "Base changes cancelled."
                  : "Base access declined.",
          attachments: [],
          mode: "queue",
          createdBy: "system",
          creationSource: "server",
        });
      }
      const now = yield* Clock.currentTimeMillis;
      yield* sql`UPDATE bottega_base_outbox SET delivered=${now} WHERE event_id=${id}`;
    }
  });
  const activate = Effect.fn("BaseAccess.activate")(function* (row: RequestRow, recover: boolean) {
    if (row.state !== "confirming" || !row.attempt) return yield* fail("conflict");
    const d = parse<Decision>(row.attempt);
    const pin = yield* grants.channel(d.pro.id, d.attemptId, "out", true);
    if (!recover) yield* store.active(row.task_id);
    const receipt = yield* send(pin.identity, pin.routes, d.attemptId, {
      op: recover ? "resolveAttempt" : "activate",
      requestId: d.requestId,
      attemptId: d.attemptId,
      challenge: d.challenge,
      scopeDigest: yield* digest(d),
    });
    if (!("state" in receipt)) return yield* fail("invalid");
    const result = yield* grants.accept(d, receipt);
    yield* resume(row.task_id).pipe(Effect.ignore);
    return result;
  });
  const sourceKey = (binding: Binding, meta = parse<Summary>(binding.summary)) =>
    encode([binding.pro, meta.source.sourceId, meta.source.generation, meta.tableId]);
  const match = Effect.fn("BaseAccess.match")(function* (
    task: Task,
    intent: BaseIntent,
    available: readonly Binding[],
  ) {
    const selected = task.selection_id ? task.selection_binding : intent.bindingId;
    if (task.selection_id && !selected) return [];
    // A grant fixes the source of a selection. Other scopes on that same table
    // can cover it, but grants on different sources must never compete on scope.
    const groups = Map.groupBy(
      available.map((binding) => ({ binding, meta: parse<Summary>(binding.summary) })),
      ({ binding, meta }) => sourceKey(binding, meta),
    );
    const matches = [];
    for (const group of groups.values()) {
      const original = selected
        ? group.find(({ binding }) => binding.binding_id === selected)
        : group.find(
            ({ meta }) =>
              !meta.selected &&
              // Older bindings assigned the X alias by table name alone.
              [meta.label, meta.table, ...(meta.xTable ? [meta.name] : [])].some(
                (s) => s.toLowerCase() === intent.source.toLowerCase(),
              ),
          );
      if (!original) continue;
      let choice = original;
      let covered = false;
      for (const entry of group) {
        const { meta, binding } = entry;
        if (meta.selected || binding.expires !== null) continue;
        const ceiling = meta.question?.taskId === task.task_id ? meta.question.query : meta.query;
        const query = {
          ...intent.query,
          fields:
            intent.query.fields ??
            (intent.query.aggregate && !intent.query.search ? [] : (ceiling.fields ?? [])),
        };
        const days = (q: typeof ceiling) =>
          dateBuckets(q.date, task.asked, task.asked, meta.timeZone, null);
        if (
          yield* Effect.try({
            try: () => coversQuery(ceiling, query, days(ceiling), days(query)),
            catch: () => new AccessError({ code: "review" }),
          })
        ) {
          choice = entry;
          covered = true;
          break;
        }
      }
      const { binding, meta } = choice;
      matches.push({
        bindingId: binding.binding_id,
        pro: binding.pro,
        label: meta.label,
        table: meta.table,
        ...(meta.xTable ? { xTable: true as const } : {}),
        // Only the source can resolve an opaque selection and check its exact scope.
        covered: covered || (!!task.selection_id && binding.expires === null),
      });
    }
    return matches;
  });
  const request = Effect.fn("BaseAccess.requestRead")(function* (task: Task, intent: BaseIntent) {
    if (!supportsMeasure(intent.query)) return yield* fail("invalid");
    const candidates = yield* match(task, intent, yield* grants.bindings(task));
    if (task.origin === "scheduled" && (candidates.length !== 1 || !candidates[0]?.covered))
      return yield* fail(candidates.length > 1 ? "ambiguous" : "missing");
    if (task.selection_id && intent.bindingId && task.selection_binding !== intent.bindingId)
      return yield* fail("denied");
    if (intent.bindingId && !candidates.length) return yield* fail("denied");
    const row = yield* store.create(
      task,
      intent,
      candidates.length === 1 ? candidates[0] : undefined,
    );
    return { requestId: row.request_id, status: row.state };
  });
  const querySource = Effect.fn("BaseAccess.querySource")(function* (
    task: Task,
    row: RequestRow,
    primary: Binding,
    available: readonly Binding[],
    cursor?: BasePageCursor,
  ) {
    const intent = parse<BaseIntent>(row.intent);
    const candidates = [primary];
    // Only a coverage refusal on the initial opaque selection can try another
    // grant. Never combine results, cross a source boundary or move a cursor.
    if (task.selection_id && !row.attempt_id && !cursor && row.state === "approved") {
      const key = sourceKey(primary);
      candidates.push(
        ...available.filter(
          (b) => b.binding_id !== primary.binding_id && b.expires === null && sourceKey(b) === key,
        ),
      );
    }
    for (const b of candidates) {
      const peer = yield* grants.channel(b.pro, b.channel_id, "out");
      const claim = { caller: taskCaller(task, self.id), grantId: b.grant_id, version: b.version };
      yield* store.active(task.task_id, task.epoch);
      const response = yield* Effect.result(
        send(peer.identity, peer.routes, b.channel_id, {
          op: "query",
          ...claim,
          requestId: row.request_id,
          query: intent.query,
          ...(task.selection_id ? { selectionId: task.selection_id } : {}),
          ...(cursor ? { cursor } : {}),
        }),
      );
      if (response._tag === "Success") return { b, peer, claim, result: response.success };
      if (errorCode(response.failure) !== "review") return yield* response.failure;
    }
    return yield* fail("review");
  });
  const read = Effect.fn("BaseAccess.read")(function* (
    task: Task,
    requestId: string,
    cursor?: BasePageCursor,
  ) {
    const row = yield* store.request(requestId);
    if (row.task_id !== task.task_id) return yield* fail("denied");
    if (["pending", "preparing", "confirming"].includes(row.state))
      return { status: "pending", requestId, waitForApproval: true };
    if (!["approved", "partial", "complete"].includes(row.state)) return yield* fail("denied");
    const available = yield* grants.bindings(task);
    const primary = available.find((v) => v.binding_id === row.binding_id);
    if (!primary) {
      if (task.origin !== "scheduled")
        yield* sql`UPDATE bottega_base_requests SET state='retry',version=version+1 WHERE request_id=${requestId} AND version=${row.version}`;
      const [expired] =
        yield* sql`SELECT 1 FROM bottega_base_bindings WHERE binding_id=${row.binding_id}
        AND expires<=${yield* Clock.currentTimeMillis}`;
      return yield* fail(expired ? "expired" : "ended");
    }
    const response = yield* querySource(task, row, primary, available, cursor).pipe(
      Effect.catch((e) =>
        Effect.gen(function* () {
          if (task.origin === "scheduled") return yield* fail("missing");
          const code = errorCode(e);
          const state =
            code === "review"
              ? "pending"
              : code === "update_x" || code === "unsupported"
                ? code
                : "retry";
          yield* sql`UPDATE bottega_base_requests SET state=${state},version=version+1 WHERE request_id=${requestId} AND version=${row.version}`;
          if (state === "pending")
            return { status: "pending" as const, requestId, waitForApproval: true };
          return yield* fail(errorCode(e));
        }),
      ),
    );
    if ("waitForApproval" in response) return response;
    const { b, peer, claim, result } = response;
    if (!("rows" in result)) return yield* fail("invalid");
    // A response can spend time in transit. Ask the authority again before releasing any rows.
    if (peer.identity.id !== self.id) {
      yield* store.active(task.task_id, task.epoch);
      const verified = yield* send(peer.identity, peer.routes, b.channel_id, {
        op: "status",
        ...claim,
      }).pipe(Effect.option);
      if (verified._tag === "None" || !("active" in verified.value) || !verified.value.active) {
        if (task.origin !== "scheduled")
          yield* sql`UPDATE bottega_base_requests SET state='retry',version=version+1 WHERE request_id=${requestId} AND version=${row.version}`;
        return yield* fail("unavailable");
      }
    }
    yield* store.active(task.task_id, task.epoch);
    yield* grants.channel(b.pro, b.channel_id, "out");
    if (
      !(yield* grants.bindings(task)).some(
        (v) => v.binding_id === b.binding_id && v.version === b.version,
      )
    )
      return yield* fail("denied");
    const [delivered] =
      yield* sql`UPDATE bottega_base_requests SET binding_id=${b.binding_id},locator=${encode(result.source)},state=${result.complete ? "complete" : "partial"},updated=${yield* Clock.currentTimeMillis}
      WHERE request_id=${requestId} AND version=${row.version} AND binding_id=${primary.binding_id} AND EXISTS(SELECT 1 FROM bottega_base_bindings WHERE binding_id=${b.binding_id} AND suspended=0 AND version=${b.version} AND (expires IS NULL OR expires>${yield* Clock.currentTimeMillis}))
      AND EXISTS(SELECT 1 FROM bottega_base_tasks t WHERE t.task_id=${task.task_id} AND t.epoch=${task.epoch} AND t.state='running')
      RETURNING request_id`;
    if (!delivered) return yield* fail("ended");
    return baseAnswer(result);
  });
  const propose = Effect.fn("BaseAccess.propose")(function* (task: Task, draft: BaseWriteDraft) {
    const shell = yield* threads.getThreadShell(task.thread_id);
    if (!shell || shell.interactionMode === "plan" || task.origin !== "user")
      return yield* fail("read_only");
    if (draft.operation === "insert" && (draft.requestId || draft.rows.some((r) => r.record)))
      return yield* fail("invalid");
    if (draft.operation === "update") {
      const read = draft.requestId ? yield* store.request(draft.requestId) : null;
      if (
        !read ||
        read.task_id !== task.task_id ||
        !read.binding_id ||
        !["partial", "complete"].includes(read.state) ||
        !draft.rows.every((r) => r.record) ||
        parse<BaseIntent>(read.intent).query.aggregate
      )
        return yield* fail("denied");
    }
    const row = yield* store.create(task, draft);
    return { status: row.state, requestId: row.request_id };
  });
  const cardPage = Effect.fn("BaseAccess.cardPage")(function* (threadId: ThreadId, after?: string) {
    const now = yield* Clock.currentTimeMillis;
    const rows = yield* sql<
      RequestRow & Task & { projectTitle: string }
    >`SELECT (SELECT title FROM projection_projects p WHERE p.project_id=t.project_id) AS projectTitle,t.thread_id,t.project_id,t.generation,t.origin,t.asked,t.scratch,t.message_id,t.selection_id,r.* FROM bottega_base_requests r JOIN bottega_base_tasks t USING(task_id) WHERE thread_id=${threadId}
      AND (${after ?? null} IS NULL OR (r.updated,r.request_id)<(SELECT updated,request_id FROM bottega_base_requests WHERE request_id=${after ?? null}))
      ORDER BY r.updated DESC,r.request_id DESC LIMIT 41`;
    const cards = yield* Effect.forEach(rows.slice(0, 40), (r) =>
      Effect.gen(function* () {
        const task = yield* store.active(r.task_id).pipe(Effect.option);
        const available = task._tag === "Some" ? yield* grants.bindings(task.value) : [];
        const intent = parse<BaseIntent | BaseWriteDraft>(r.intent);
        const reference =
          "operation" in intent && intent.requestId
            ? (yield* store.request(intent.requestId)).binding_id
            : r.binding_id;
        const bound = available.find((b) => b.binding_id === reference);
        const [previous] = reference
          ? yield* sql<{
              pro: string;
              summary: string;
              suspended: number;
              expires: number | null;
            }>`SELECT pro,summary,suspended,expires FROM bottega_base_bindings WHERE binding_id=${reference}`
          : [];
        const choices =
          !reference && r.state === "pending" && task._tag === "Some" && "query" in intent
            ? yield* match(task.value, intent, available)
            : [];
        return {
          projectTitle: r.projectTitle,
          targetPro:
            r.state === "writing" && r.attempt
              ? parse<{ pro?: BaseIdentity }>(r.attempt).pro?.id
              : undefined,
          requestId: r.request_id,
          messageId: r.message_id,
          version: r.version,
          expires: r.expires,
          intent:
            "query" in intent
              ? intent
              : {
                  operation: intent.operation,
                  target: intent.target,
                  ...(intent.requestId ? { requestId: intent.requestId } : {}),
                },
          selectionId: "query" in intent ? r.selection_id : null,
          caller: taskCaller(r, self.id),
          state:
            !["complete", "committed", "cancelled"].includes(r.state) &&
            (task._tag === "None" || r.expires <= now)
              ? "ended"
              : previous?.suspended &&
                  (!previous.expires || previous.expires > now) &&
                  ["approved", "retry", "partial", "pending"].includes(r.state)
                ? "suspended"
                : r.state,
          attemptId: r.attempt_id,
          binding: previous
            ? {
                pro: previous.pro,
                ...parse<object>(r.locator ?? previous.summary),
                grantId: bound?.grant_id,
              }
            : null,
          choices,
        };
      }),
    );
    // A historical card may be larger than an entire response. Never truncate
    // its scope or present an approval with missing fields.
    const page = [];
    let bytes = 0;
    let more = rows.length > 40;
    for (const card of cards) {
      const size = Buffer.byteLength(encode(card)) + 1;
      if (size > 1_000_000) continue;
      if (bytes + size > 1_000_000) {
        more = true;
        break;
      }
      bytes += size;
      page.push(card);
    }
    if (more && page.length) Object.assign(page.at(-1)!, { more: true });
    return { page, skipTo: more && !page.length ? rows[39]?.request_id : undefined };
  });
  const client = Effect.fn("BaseAccess.client")(function* (
    session: AuthenticatedSession,
    cmd: BaseClientCommand,
  ) {
    if (!permissions(session, cmd.op)) return yield* fail("denied");
    yield* activeSession(session);
    const now = yield* Clock.currentTimeMillis;
    switch (cmd.op) {
      case "manageRead":
        switch (cmd.action) {
          case "summary":
            return yield* appData.get(cmd.input);
          case "tables":
            return yield* appData.tables(cmd.input);
          case "query":
            return yield* appData.query(cmd.input);
          case "preview":
            return yield* appData.previewRetentionPolicy(cmd.input);
        }
        return yield* fail("unsupported");
      case "manageWrite":
        switch (cmd.action) {
          case "exec":
            return yield* appData.exec(cmd.input);
          case "delete":
            return yield* appData.delete(cmd.input);
          case "apply":
            return yield* appData.applyRetentionPolicy(cmd.input);
        }
        return yield* fail("unsupported");
      case "destinations": {
        const all = yield* sql<{
          projectId: ProjectId;
          title: string;
        }>`SELECT project_id AS projectId,title FROM projection_projects WHERE deleted_at IS NULL ORDER BY title`;
        return yield* Effect.filter(all, (p) =>
          folders.isScratchProject(p.projectId).pipe(Effect.map((v) => !v)),
        );
      }
      case "setup": {
        if (yield* folders.isScratchProject(cmd.projectId)) return yield* fail("denied");
        const { task, row } = yield* store.setup(cmd.projectId, cmd.query);
        return {
          requestId: row.request_id,
          version: row.version,
          caller: taskCaller(task, self.id),
          selectionId: null,
        };
      }
      case "renewReference": {
        const [saved] =
          yield* sql`UPDATE bottega_base_references SET expires=max(expires,${now + 86_400_000})
          WHERE ref=${cmd.ref} AND thread_id=${cmd.threadId} AND selection_id=${cmd.selectionId} AND expires>${now} RETURNING ref`;
        if (!saved) return yield* fail("stale");
        return { renewed: true };
      }
      case "attach":
      case "bindings": {
        const shell = yield* threads.getThreadShell(cmd.threadId);
        // A draft can carry an opaque selection before its first message creates the thread.
        if (!shell) {
          if (cmd.op === "bindings") return [];
          if (cmd.bindingId) return yield* fail("denied");
          const ref = "base_" + SecureRandom.uuidV4Unsafe();
          yield* sql`INSERT INTO bottega_base_references VALUES(${ref},${cmd.threadId},${cmd.selectionId},NULL,${now + 86_400_000})`;
          return { ref };
        }
        if (shell.linkOrigin && !shell.linkOrigin.adopted) return yield* fail("denied");
        const project = yield* store.project(shell.projectId);
        const available = yield* sql<{
          binding_id: string;
          summary: string;
        }>`SELECT binding_id,summary FROM bottega_base_bindings
          WHERE project_id=${shell.projectId} AND generation=${project.generation} AND suspended=0 AND task_id IS NULL`;
        if (cmd.op === "bindings")
          return available.map((b) => ({ bindingId: b.binding_id, ...parse<object>(b.summary) }));
        if (cmd.bindingId && !available.some((b) => b.binding_id === cmd.bindingId))
          return yield* fail("denied");
        const ref = "base_" + SecureRandom.uuidV4Unsafe();
        yield* sql`INSERT INTO bottega_base_references VALUES(${ref},${cmd.threadId},${cmd.selectionId},${cmd.bindingId ?? null},${now + 86_400_000})`;
        return { ref };
      }
      case "connect": {
        return {
          identity: self,
          protocol: BASE_ACCESS_PROTOCOL,
          profile: yield* writes.profile(session),
          scopes: session.scopes,
          routes: yield* localRoutes,
        };
      }
      case "routeOffers":
        return yield* routes.offer(yield* localRoutes);
      case "refreshRoutes":
        return yield* routes.refresh(cmd.packet);
      case "deviceCode": {
        pairing = {
          expires: now + 120_000,
          code: SecureRandom.uuidV4Unsafe().replaceAll("-", "").slice(0, 16),
        };
        return { code: self.fingerprint.slice(0, 12) + " " + pairing.code };
      }
      case "openBaseView": {
        const meta = yield* sources.verify(cmd.source);
        if (!meta.tables.some((t) => t.id === cmd.tableId)) return yield* fail("stale");
        if (cmd.embedOrigin) {
          const url = URL.parse(cmd.embedOrigin);
          if (!url || url.origin !== cmd.embedOrigin || !["http:", "https:"].includes(url.protocol))
            return yield* fail("invalid");
        }
        const token = "~base-" + SecureRandom.uuidV4Unsafe();
        const expiresAt = now + 300_000;
        mounts.set(token, {
          session,
          sourceId: cmd.source.sourceId,
          expiresAt,
          ...(cmd.embedOrigin ? { embedOrigin: cmd.embedOrigin } : {}),
        });
        return { entryUrl: "/api/bottega/base-view/" + token + "/index.html", expiresAt };
      }
      case "writeDetails": {
        const row = yield* store.request(cmd.requestId);
        if (row.version !== cmd.version || row.state !== "pending" || row.expires <= now)
          return yield* fail("stale");
        yield* store.active(row.task_id);
        const draft = parse<BaseIntent | BaseWriteDraft>(row.intent);
        if (!("operation" in draft)) return yield* fail("invalid");
        if (Buffer.byteLength(row.intent) > maxWriteBytes) return yield* fail("too_large");
        return draft;
      }
      case "writePreview":
        return yield* writes.preview(session, cmd);
      case "collectWrite":
        return yield* writes.collect(session, cmd.operationId);
      case "answerWrite":
        return yield* writes.answer(session, cmd);
      case "verifyWrite":
        return yield* writes.verify(cmd);
      case "writeIntent":
        return yield* writes.intent(cmd);
      case "finishWrite":
        return yield* writes.finish(cmd);
      case "writeStatus":
      case "cancel":
      case "commit":
        return yield* writes.apply(session, cmd);
      case "describe":
        return yield* sources.describe(cmd.target);
      case "view": {
        const { plan } = yield* sources.plan(cmd.scope, now, true);
        return yield* sources.query(cmd.scope.source, plan, cmd.cursor, cmd.limit);
      }
      case "selection":
        return yield* sources.save(cmd.scope, session.sessionId);
      case "resolveSelection":
        return yield* sources.selection(cmd.selectionId);
      case "preview":
        return yield* sources.preview(cmd);
      case "requests": {
        let result = yield* cardPage(cmd.threadId, cmd.after);
        while (result.skipTo) result = yield* cardPage(cmd.threadId, result.skipTo);
        return result.page;
      }
      case "reject": {
        const row = yield* store.decide(cmd.requestId, cmd.version, null);
        yield* resume(row.task_id).pipe(Effect.ignore);
        return { state: row.state };
      }
      case "start": {
        const row = yield* store.request(cmd.requestId);
        const intent = parse<BaseIntent | BaseWriteDraft>(row.intent);
        if (!("query" in intent)) return yield* fail("invalid");
        const task = yield* store.active(row.task_id);
        const peer = yield* authenticate(() => verifyBaseIdentity(cmd.pro, cmd.pro.fingerprint));
        let bound: Decision["bound"];
        if (row.binding_id) {
          const [original] = yield* sql<Binding>`SELECT * FROM bottega_base_bindings
            WHERE binding_id=${row.binding_id} AND pro=${peer.id}`;
          if (!original) return yield* fail("denied");
          const { source, tableId } = parse<Summary>(original.summary);
          bound = { sourceId: source.sourceId, generation: source.generation, tableId };
        } else if (
          task.origin !== "setup" &&
          (yield* match(task, intent, yield* grants.bindings(task))).length
        ) {
          return yield* fail("denied");
        }
        if (peer.id !== self.id) {
          if (!cmd.routes.length || cmd.routes.some((v) => !baseRoute(v)))
            return yield* fail("invalid");
          const known =
            yield* sql`SELECT 1 FROM bottega_base_channels WHERE direction='out' AND peer_id=${peer.id} AND state='active' AND json_extract(identity,'$.fingerprint')=${peer.fingerprint}
            AND channel_id IN (SELECT channel_id FROM bottega_base_bindings WHERE suspended=0 AND (expires IS NULL OR expires>${now}))`;
          if (!known.length && !session.scopes.includes(AuthAccessWriteScope))
            return yield* fail("denied");
        } else if (peer.fingerprint !== self.fingerprint) return yield* fail("denied");
        const decision: Decision = {
          requestId: row.request_id,
          attemptId: SecureRandom.uuidV4Unsafe(),
          caller: taskCaller(task, self.id),
          mini: self,
          pro: peer,
          returnRoutes: peer.id === self.id ? [] : yield* localRoutes,
          miniProfile: yield* writes.profile(session),
          ...(bound ? { bound } : {}),
          routes: cmd.routes,
          scopeDigest: cmd.scopeDigest,
          expires: Math.min(now + 60_000, row.expires),
          duration: cmd.duration,
          scheduled: cmd.scheduled,
          challenge: SecureRandom.uuidV4Unsafe(),
        };
        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* store.decide(cmd.requestId, cmd.version, decision);
            yield* grants.saveChannel(session, peer, cmd.routes, "out", decision.attemptId);
          }),
        );
        return decision;
      }
      case "prepare": {
        const prepared = yield* grants.prepare(session, cmd);
        yield* collect(cmd.decision.mini.id, cmd.decision.attemptId);
        return prepared;
      }
      case "abort":
        yield* grants.verifyOperator(session.sessionId, cmd.attemptId);
        yield* store.release(cmd.requestId, cmd.attemptId, false);
        return { state: "pending" };
      case "confirm":
        yield* grants.verifyOperator(session.sessionId, cmd.attemptId);
        return yield* activate(yield* store.confirm(cmd.requestId, cmd.attemptId), false);
      case "retry": {
        const row = yield* store.request(cmd.requestId);
        if (row.version !== cmd.version) return yield* fail("conflict");
        if (row.state === "confirming") return yield* activate(row, true);
        const task = yield* store.active(row.task_id);
        if (
          !["retry", "denied", "partial", "update_x", "unsupported"].includes(row.state) ||
          row.expires <= now
        )
          return yield* fail("ended");
        const approved = (yield* grants.bindings(task)).some(
          (b) => b.binding_id === row.binding_id,
        );
        if (!approved && row.binding_id) {
          // A committed request id can never activate again, even after the one-shot expires.
          const [prior] = yield* sql<{
            expires: number | null;
          }>`SELECT expires FROM bottega_base_bindings WHERE binding_id=${row.binding_id}`;
          if (!prior?.expires || prior.expires > now) return yield* fail("ended");
          const [renewed] =
            yield* sql`UPDATE bottega_base_requests SET request_id=${SecureRandom.uuidV4Unsafe()},state='pending',
            attempt_id=NULL,attempt=NULL,version=version+1,updated=${now} WHERE request_id=${row.request_id} AND version=${row.version} RETURNING request_id`;
          if (!renewed) return yield* fail("conflict");
          return { state: "pending" };
        }
        const [next] =
          yield* sql<RequestRow>`UPDATE bottega_base_requests SET state=${approved ? "approved" : "pending"},version=version+1
          WHERE request_id=${row.request_id} AND version=${row.version} RETURNING *`;
        if (!next) return yield* fail("conflict");
        if (approved) yield* store.wake(next, "retry");
        return { state: next.state };
      }
      case "choose": {
        return yield* sql.withTransaction(
          Effect.gen(function* () {
            const row = yield* store.request(cmd.requestId);
            const task = yield* store.active(row.task_id);
            const intent = parse<BaseIntent | BaseWriteDraft>(row.intent);
            if (row.binding_id || task.selection_id || !("query" in intent))
              return yield* fail("denied");
            const choice = (yield* match(task, intent, yield* grants.bindings(task))).find(
              (b) => b.bindingId === cmd.bindingId,
            );
            if (!choice) return yield* fail("denied");
            const [next] =
              yield* sql<RequestRow>`UPDATE bottega_base_requests SET state=${choice.covered ? "approved" : "pending"},version=version+1,binding_id=${cmd.bindingId}
            WHERE request_id=${row.request_id} AND version=${cmd.version} AND state='pending' AND expires>${now} RETURNING *`;
            if (!next) return yield* fail("conflict");
            if (choice.covered) yield* store.wake(next, "approved");
            return { state: next.state };
          }),
        );
      }
      case "grants": {
        const catalog = yield* sources.verify(cmd.source);
        const rows = yield* sql<{
          scope: string;
          grantId: string;
          version: number;
          mini: string;
          projectId: string;
          expires: number | null;
          scheduled: number;
        }>`SELECT grant_id AS grantId,version,mini,project_id AS projectId,scope,expires,scheduled,task_id AS taskId,table_id AS tableId FROM bottega_base_grants
          WHERE source_id=${cmd.source.sourceId} AND revoked IS NULL AND (expires IS NULL OR expires>${now}) AND (${cmd.tableId ?? null} IS NULL OR table_id=${cmd.tableId ?? null})`;
        const active = rows.map(({ scope: savedScope, ...r }) => {
          const { preview, miniProfile } = parse<{
            preview: import("./BaseSource.ts").Preview;
            miniProfile?: string;
          }>(savedScope);
          const days = r.expires ? preview.current.days : undefined;
          const scope = r.expires ? preview.current.query : preview.persistent.query;
          return {
            ...r,
            miniProfile,
            table: preview.table,
            scope: days?.length
              ? { ...scope, date: { start: days[0]!.day, end: days.at(-1)!.day } }
              : scope,
            ...(preview.scope.records ? { selectionCount: preview.scope.records.length } : {}),
          };
        });
        if (!cmd.review) return active;
        const legacy: import("@t3tools/contracts/bottega").BasePermissions["legacy"] = [];
        if (cmd.source.target.kind === "appData") {
          // Old names are suggestions for a fresh review, never proof of table identity.
          const saved = yield* sql<{ projectId: ProjectId; title: string; name: string }>`
            SELECT DISTINCT p.project_id AS projectId,p.title,t.value AS name
            FROM bottega_base_legacy_grants l JOIN projection_projects p USING(project_id)
            JOIN json_each(CASE WHEN json_valid(l.allowed_tables_json) THEN l.allowed_tables_json ELSE '[]' END) t
            WHERE p.deleted_at IS NULL AND l.data_id=${cmd.source.target.dataId} AND t.type='text' ORDER BY title,name`;
          for (const entry of saved) {
            const table = catalog.tables.find(
              (t) => t.name === entry.name && (!cmd.tableId || cmd.tableId === t.id),
            );
            if (!table) continue;
            const [reviewed] =
              yield* sql`SELECT 1 FROM bottega_base_grants WHERE source_id=${cmd.source.sourceId} AND table_id=${table.id}
              AND mini=${self.id} AND project_id=${entry.projectId} AND task_id IS NULL LIMIT 1`;
            if (reviewed) continue;
            const scratch = yield* folders.isScratchProject(entry.projectId);
            legacy.push({
              projectId: entry.projectId,
              title: entry.title,
              tableId: table.id,
              table: table.name,
              scratch,
            });
          }
        }
        return { rows: active, legacy };
      }
      case "revoke":
        return yield* grants.revoke(cmd.grantId, cmd.version);
      case "suspend":
        return yield* grants.suspend(
          session,
          yield* writes.profile(session),
          cmd.pro,
          cmd.grantId,
          cmd.version,
        );
      default:
        return yield* fail("unsupported");
    }
  });
  const packet = Effect.fn("BaseAccess.rpc")(function* (
    session: AuthenticatedSession,
    input: BaseAccessPacket,
  ) {
    yield* activeSession(session);
    if (input.packet === "identity") return { version: 1 as const, packet: encode(self) };
    const parsed = yield* decodePacket(input.packet, { onExcessProperty: "error" });
    const identity = yield* decodeIdentity(parsed.peer, {
      onExcessProperty: "error",
    });
    const peer = yield* authenticate(() => verifyBaseIdentity(identity, identity.fingerprint));
    const msg = yield* transport.receive(peer, parsed.body, {
      direction: "request",
      purposes: ["client"],
    });
    const cmd = yield* decodeClient(msg.data, {
      onExcessProperty: "error",
    });
    const [pin] = yield* sql<{
      fingerprint: string;
    }>`SELECT fingerprint FROM bottega_base_clients WHERE session_id=${session.sessionId}`;
    if (pin && pin.fingerprint !== peer.fingerprint) return yield* fail("denied");
    if (!pin && cmd.op !== "connect") return yield* fail("denied");
    if (cmd.op === "connect") {
      if (!permissions(session, "connect")) return yield* fail("denied");
      const profile = yield* writes.profile(session, peer.fingerprint);
      const [known] =
        yield* sql`SELECT 1 FROM bottega_base_enrollments WHERE fingerprint=${peer.fingerprint} AND profile=${profile}`;
      const now = yield* Clock.currentTimeMillis;
      if (cmd.code !== undefined) {
        if (!pairing || pairing.expires <= now || pairing.code !== cmd.code)
          return yield* fail("denied");
        pairing = undefined;
      } else if (!pin && !known && !session.trustedBaseTransport) {
        return {
          version: 1 as const,
          packet: yield* transport.send(peer, "client", "response", msg.requestId, {
            ok: false,
            error: "verify",
          }),
        };
      }
      yield* sql.withTransaction(
        Effect.gen(function* () {
          const [saved] =
            yield* sql`INSERT INTO bottega_base_clients VALUES(${session.sessionId},${peer.fingerprint},${now})
          ON CONFLICT(session_id) DO UPDATE SET registered=excluded.registered WHERE fingerprint=excluded.fingerprint RETURNING fingerprint`;
          if (!saved) return yield* fail("denied");
          yield* sql`INSERT OR IGNORE INTO bottega_base_enrollments VALUES(${peer.fingerprint},${profile})`;
        }),
      );
    }
    const response = yield* client(session, cmd).pipe(
      Effect.match({
        onSuccess: (value) => ({ ok: true, value }),
        onFailure: (e) => ({ ok: false, error: errorCode(e) }),
      }),
    );
    yield* activeSession(session);
    return {
      version: 1 as const,
      packet: yield* transport.send(peer, "client", "response", msg.requestId, response),
    };
  });
  const recovering = new Set<string>();
  const recoverInBackground = Effect.fn("BaseAccess.recover")(function* <A, E>(
    key: string,
    work: Effect.Effect<A, E>,
  ) {
    if (recovering.has(key)) return;
    recovering.add(key);
    yield* work.pipe(
      Effect.ignore,
      Effect.ensuring(Effect.sync(() => recovering.delete(key))),
      Effect.forkIn(lifetime),
    );
  });
  const drain = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    for (const [id, value] of mounts) if (value.expiresAt <= now) mounts.delete(id);
    yield* sql`DELETE FROM bottega_base_previews WHERE expires<${now - 7 * 86_400_000}`;
    yield* sql`DELETE FROM bottega_base_references WHERE expires<=${now}`;
    yield* sql`DELETE FROM bottega_base_selections WHERE expires<=${now}`;
    yield* sql`DELETE FROM bottega_base_read_records WHERE expires<=${now}`;
    yield* sql`DELETE FROM bottega_base_pages WHERE expires<=${now}`;
    const links = yield* sql<{
      peer_id: string;
      channel_id: string;
    }>`SELECT c.peer_id,c.channel_id FROM bottega_base_channels c
      JOIN bottega_base_decisions d ON d.attempt_id=c.channel_id AND d.mini=c.peer_id
      WHERE c.direction='in' AND c.routes<>'[]' AND (c.state='active' OR (c.state='prepared' AND d.expires>${now - 86_400_000}))`;
    for (const link of links) yield* collect(link.peer_id, link.channel_id);
    const revoked = yield* sql<{
      event_id: string;
      grant_id: string;
      version: number;
      mini: string;
      channel_id: string;
    }>`SELECT event_id,grant_id,g.version,g.mini,g.channel_id
      FROM bottega_base_outbox o JOIN bottega_base_grants g ON o.ref=g.grant_id WHERE o.kind='revoke' AND o.delivered IS NULL LIMIT 64`;
    for (const event of revoked) {
      const key = "revoke:" + event.channel_id;
      if (collecting.has(key)) continue;
      collecting.add(key);
      yield* Effect.gen(function* () {
        const pin = yield* grants.channel(event.mini, event.channel_id, "in", true);
        const body = {
          op: "retire",
          grantId: event.grant_id,
          version: event.version - 1,
          channel: event.channel_id,
        };
        if (pin.identity.id === self.id) {
          yield* grants.retire(event.mini, body.channel, body.grantId, body.version);
        } else {
          let receipt: unknown;
          for (const route of pin.routes) {
            const ack = yield* transport
              .exchange(pin.identity, route, "retire", body)
              .pipe(Effect.option);
            if (ack._tag === "Some") {
              receipt = ack.value;
              break;
            }
          }
          if (
            !receipt ||
            typeof receipt !== "object" ||
            !("retired" in receipt) ||
            !receipt.retired
          )
            return;
        }
        yield* sql`UPDATE bottega_base_outbox SET delivered=${now} WHERE event_id=${event.event_id}`;
      }).pipe(
        Effect.ignore,
        Effect.ensuring(Effect.sync(() => collecting.delete(key))),
        Effect.forkIn(lifetime),
      );
    }
    const attempts =
      yield* sql<RequestRow>`SELECT r.* FROM bottega_base_requests r JOIN bottega_base_outbox o ON r.attempt_id=o.event_id
      WHERE o.kind='activation' AND o.delivered IS NULL AND r.state='confirming' AND r.updated+60000<=${now} AND r.expires>${now} LIMIT 32`;
    for (const row of attempts) yield* recoverInBackground(row.attempt_id!, activate(row, true));
    const ended = yield* sql<{
      event_id: string;
      pro: string;
      task_id: string;
      grant_id: string;
      version: number;
      channel_id: string;
      expires: number;
    }>`SELECT o.event_id,b.* FROM bottega_base_outbox o
      JOIN bottega_base_bindings b ON b.binding_id=o.ref WHERE kind='close' AND delivered IS NULL LIMIT 32`;
    for (const b of ended)
      yield* recoverInBackground(
        b.event_id,
        Effect.gen(function* () {
          if (b.expires > now) {
            const pin = yield* grants.channel(b.pro, b.channel_id, "out", true);
            yield* send(pin.identity, pin.routes, b.channel_id, {
              op: "close",
              grantId: b.grant_id,
              version: b.version,
              taskId: b.task_id,
            });
          }
          yield* sql`UPDATE bottega_base_outbox SET delivered=${now} WHERE event_id=${b.event_id}`;
        }),
      );
    yield* sql`UPDATE bottega_base_tasks SET state='ended',task_ref=NULL,epoch=epoch+1
      WHERE (state='waiting' OR (origin='setup' AND state='running')) AND NOT EXISTS(
        SELECT 1 FROM bottega_base_requests r WHERE r.task_id=bottega_base_tasks.task_id AND r.expires>${now}
      )`;
    const tasks = yield* sql<{
      ref: string;
    }>`SELECT DISTINCT ref FROM bottega_base_outbox JOIN bottega_base_tasks ON task_id=ref
      WHERE delivered IS NULL AND kind='resume' AND state='waiting' LIMIT 32`;
    for (const task of tasks) yield* resume(task.ref).pipe(Effect.ignore);
    yield* sql`UPDATE bottega_base_requests SET state='pending',attempt_id=NULL,attempt=NULL,version=version+1 WHERE state='preparing' AND updated+60000<=${now}`;
    yield* sql`UPDATE bottega_base_bindings SET suspended=1 WHERE suspended=0 AND expires<=${now}`;
    yield* sql`UPDATE bottega_base_channels SET state='receipt' WHERE direction='in' AND state='active' AND channel_id IN
      (SELECT channel_id FROM bottega_base_grants WHERE revoked IS NOT NULL OR expires<=${now})`;
  });
  yield* drain.pipe(Effect.ignore, Effect.repeat(Schedule.spaced("3 seconds")), Effect.forkScoped);
  return { resolve, request, read, propose, client, packet, peerPacket, mount, identity: self };
});
export class BaseAccessService extends Context.Service<
  BaseAccessService,
  Effect.Success<typeof make>
>()("bottega/bottega/baseAccess/BaseAccessService") {}
export const layer = Layer.effect(BaseAccessService, make).pipe(Layer.provide(Store.layer));
