/**
 * [INPUT]: Verified sessions, pinned channel identities, request attempts and resolved source plans.
 * [OUTPUT]: Atomic grant decisions, scoped reads, revocations and recipient bindings.
 * [POS]: The source controls disclosure. A recipient binding is only a discovery hint.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { parse, encode } from "./codec.ts";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import type {
  BasePeerCommand,
  BaseTaskCaller,
  BaseQuery,
  BaseSourceRef,
} from "@t3tools/contracts/bottega";
import type { BaseIdentity } from "@t3tools/shared/bottega/baseEnvelope";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { AuthenticatedSession } from "../../auth/EnvironmentAuth.ts";
import * as Sessions from "../../auth/SessionStore.ts";
import {
  AccessError,
  BaseAccessStore,
  answerMs,
  dayMs,
  type Decision,
  type Task,
} from "./BaseAccessStore.ts";
import { digest, type Command, type Preview, type makeSources } from "./BaseSource.ts";
import { covers } from "./scope.ts";

const maxAnswerBytes = 8 * 1024 * 1024;

type Sources = Effect.Success<ReturnType<typeof makeSources>>;
type Trust =
  | { kind: "direct" | "local"; device?: string }
  | { kind: "connect"; account: string; device: string; login: string; binding: string };
type Channel = {
  identity: string;
  state: string;
  routes: string;
  trust: string;
  peer_id: string;
  channel_id: string;
};
type Grant = {
  grant_id: string;
  revoked: number | null;
  scope: string;
  version: number;
  project_id: string;
  generation: string;
  task_id: string | null;
  mini: string;
  expires: number | null;
  scheduled: number;
  channel_id: string;
};
export type Binding = {
  binding_id: string;
  pro: string;
  grant_id: string;
  version: number;
  summary: string;
  channel_id: string;
  expires: number | null;
};
type Prepared = { decision: Decision; preview: Preview; session: string };
export type Summary = {
  question?: { taskId: string; query: BaseQuery };
  selected?: boolean;
  source: BaseSourceRef;
  tableId: string;
  table: string;
  xTable?: true;
  label: string;
  timeZone: string;
  query: BaseQuery;
  name: string;
};
type Receipt =
  | { state: "retired"; grantId: string }
  | { state: "aborted" }
  | { state: "committed"; grantId: string; expires: number | null; summary: Summary };
const denied = () => new AccessError({ code: "denied" });
export const makeGrants = Effect.fn("BaseAccess.grants")(function* (
  self: BaseIdentity,
  sources: Sources,
) {
  const store = yield* BaseAccessStore;
  const { sql } = store;
  const sessions = yield* Sessions.SessionStore;
  const checks = yield* sessions.connectChecks;
  const connect = yield* sessions.connectStore;
  const lock = yield* Semaphore.make(1);
  const exclusive = lock.withPermits(1);
  const trustFor = Effect.fn("BaseAccess.trust")(function* (
    session: AuthenticatedSession,
    local: boolean,
  ) {
    if (local) return { kind: "local" as const };
    if (session.subject !== CLOUD_CONNECT_SUBJECT)
      return {
        kind: "direct" as const,
        ...(session.proofKeyThumbprint ? { device: session.proofKeyThumbprint } : {}),
      };
    const [row] = yield* sql<{
      login: string;
    }>`SELECT client_sign_in_id AS login FROM auth_sessions WHERE session_id=${session.sessionId} AND revoked_at IS NULL`;
    const state = yield* checks.window;
    if (!state || !row?.login || !session.proofKeyThumbprint) return yield* denied();
    return {
      kind: "connect" as const,
      login: row.login,
      account: state.evidence.account,
      binding: state.evidence.binding,
      device: session.proofKeyThumbprint,
    };
  });
  const channel = Effect.fn("BaseAccess.channel")(function* (
    peer: string,
    id: string,
    direction: "in" | "out",
    pending = false,
  ) {
    const [found] =
      yield* sql<Channel>`SELECT * FROM bottega_base_channels WHERE peer_id=${peer} AND channel_id=${id} AND direction=${direction}`;
    if (!found || (!pending && found.state !== "active") || found.state === "retired")
      return yield* denied();
    const trust: Trust = parse(found.trust);
    if (trust.kind === "connect") {
      const state = yield* checks.window;
      if (
        !state ||
        state.evidence.binding !== trust.binding ||
        state.evidence.account !== trust.account ||
        (yield* connect.deniedVersion(trust.account, trust.device, trust.login)) !== undefined
      )
        return yield* denied();
    }
    return {
      state: found.state,
      identity: parse(found.identity) as BaseIdentity,
      routes: parse(found.routes) as string[],
    };
  });
  // Recheck the pin and trust under the activation transaction. Both the source
  // preflight and the round trip to the source can outlive a device removal.
  const checkPrepared = Effect.fn("BaseAccess.checkPrepared")(function* (
    peer: BaseIdentity,
    id: string,
    direction: "in" | "out",
  ) {
    const pin = yield* channel(peer.id, id, direction, true);
    if (
      pin.state !== "prepared" ||
      pin.identity.id !== peer.id ||
      pin.identity.fingerprint !== peer.fingerprint
    )
      return yield* denied();
  });
  const saveChannel = Effect.fn("BaseAccess.saveChannel")(function* (
    session: AuthenticatedSession,
    peer: BaseIdentity,
    routes: readonly string[],
    direction: "in" | "out",
    attemptId: string,
  ) {
    const trust = {
      ...(yield* trustFor(session, peer.id === self.id)),
      ...(direction === "out" ? { operator: session.sessionId } : {}),
    };
    const pins = yield* sql<{
      fingerprint: string;
    }>`SELECT json_extract(identity,'$.fingerprint') AS fingerprint FROM bottega_base_channels
      WHERE peer_id=${peer.id} AND state='active'`;
    if (pins.some((p) => p.fingerprint !== peer.fingerprint)) return yield* denied();
    yield* sql`INSERT INTO bottega_base_channels VALUES(${peer.id},${attemptId},${direction},${encode(peer)},${encode(trust)},${encode(routes)},'prepared')`;
  });
  const verifyOperator = Effect.fn("BaseAccess.verifyOperator")(function* (
    sessionId: AuthSessionId,
    attemptId: string,
  ) {
    const [attempt] =
      yield* sql`SELECT 1 FROM bottega_base_channels WHERE channel_id=${attemptId} AND direction='out'
       AND state='prepared' AND json_extract(trust,'$.operator')=${sessionId}`;
    if (!attempt) return yield* denied();
  });
  const prepare = Effect.fn("BaseAccess.prepare")(function* (
    session: AuthenticatedSession,
    input: Command<"prepare">,
  ) {
    const d = input.decision;
    const now = yield* Clock.currentTimeMillis;
    if (
      d.pro.fingerprint !== self.fingerprint ||
      d.pro.id !== self.id ||
      d.caller.environmentId !== d.mini.id ||
      (d.bound &&
        (d.bound.sourceId !== input.scope.source.sourceId ||
          d.bound.generation !== input.scope.source.generation ||
          d.bound.tableId !== input.scope.tableId)) ||
      d.expires <= now ||
      d.expires > now + 65_000 ||
      d.caller.asked !== input.asked ||
      d.caller.origin === "scheduled" ||
      (d.duration === "project" && d.caller.scratch) ||
      (d.duration === "once" && d.scheduled)
    )
      return yield* denied();
    const preview = yield* sources.preview(input);
    if (preview.digest !== d.scopeDigest) return yield* new AccessError({ code: "stale" });
    const prepared: Prepared = { decision: d, preview, session: session.sessionId };
    const hash = yield* digest(d);
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* saveChannel(session, d.mini, d.returnRoutes ?? [], "in", d.attemptId);
        yield* sql`INSERT INTO bottega_base_decisions VALUES(${d.mini.id},${d.requestId},${d.attemptId},'prepared',
        ${hash},${encode(prepared)},${session.sessionId},${d.expires},NULL)`;
      }),
    );
    return { attemptId: d.attemptId };
  });
  const settle = Effect.fn("BaseAccess.settle")(function* (
    peer: BaseIdentity,
    cmd: Extract<BasePeerCommand, { attemptId: string }>,
  ) {
    const { attemptId, requestId } = cmd;
    const pin = yield* channel(peer.id, attemptId, "in", true);
    if (pin.identity.fingerprint !== peer.fingerprint) return yield* denied();
    const [row] = yield* sql<{
      state: string;
      prepared: string;
      grant_id: string | null;
      expires: number;
      digest: string;
    }>`SELECT * FROM bottega_base_decisions
      WHERE mini=${peer.id} AND request_id=${requestId} AND attempt_id=${attemptId}`;
    if (!row || row.digest !== cmd.scopeDigest) return yield* denied();
    const { decision: d, preview, session }: Prepared = parse(row.prepared);
    if (cmd.challenge !== d.challenge) return yield* denied();
    if (row.state === "aborted") return { state: "aborted" as const };
    const once = d.duration === "once";
    const summary: Summary = {
      source: preview.scope.source,
      tableId: preview.scope.tableId,
      table: preview.table,
      ...(preview.xTable ? { xTable: true as const } : {}),
      label: preview.label,
      timeZone: preview.timeZone,
      ...(preview.current.records ? { selected: true } : {}),
      ...(!once ? { question: { taskId: d.caller.taskId, query: preview.current.query } } : {}),
      query: (once ? preview.current : preview.persistent).query,
      name: preview.xTable && preview.table === "x_history" ? "X" : preview.table,
    };
    if (row.grant_id) {
      const [grant] =
        yield* sql<Grant>`SELECT * FROM bottega_base_grants WHERE grant_id=${row.grant_id}`;
      if (!grant) return yield* denied();
      if (
        grant.revoked !== null ||
        grant.version !== 1 ||
        (grant.expires !== null && grant.expires <= (yield* Clock.currentTimeMillis))
      )
        return { state: "retired" as const, grantId: grant.grant_id };
      return {
        state: "committed" as const,
        grantId: grant.grant_id,
        expires: grant.expires,
        summary,
      };
    }
    const valid =
      cmd.op === "activate" &&
      (yield* Effect.isSuccess(
        Effect.gen(function* () {
          yield* sessions.verifyActive(AuthSessionId.make(session));
          const checked = yield* sources.plan(preview.scope, d.caller.asked);
          if ((yield* digest(checked.plan)) !== (yield* digest(preview.current)))
            return yield* denied();
        }),
      ));
    const now = yield* Clock.currentTimeMillis;
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* checkPrepared(peer, attemptId, "in");
        const [other] =
          yield* sql`SELECT 1 FROM bottega_base_decisions WHERE mini=${peer.id} AND request_id=${requestId} AND state='committed'`;
        const [live] =
          yield* sql`SELECT 1 FROM bottega_base_sources WHERE source_id=${summary.source.sourceId} AND retired=0`;
        if (!valid || now >= row.expires || other || !live) {
          yield* sql`UPDATE bottega_base_decisions SET state='aborted' WHERE mini=${peer.id} AND attempt_id=${attemptId} AND state='prepared'`;
          yield* sql`UPDATE bottega_base_channels SET state='receipt' WHERE peer_id=${peer.id} AND channel_id=${attemptId} AND direction='in' AND state='prepared'`;
          return { state: "aborted" as const };
        }
        const grantId = SecureRandom.uuidV4Unsafe(),
          expires = once ? now + answerMs : null;
        // An unverified file change invalidates the old table generation, not other scopes on the new one.
        yield* sql`UPDATE bottega_base_grants SET revoked=${now},version=version+1
          WHERE source_id=${summary.source.sourceId} AND table_id=${summary.tableId}
          AND mini=${peer.id} AND project_id=${d.caller.projectId} AND generation=${d.caller.generation}
          AND revoked IS NULL AND json_extract(scope,'$.preview.current.tableVersion')<>${preview.current.tableVersion}`;
        yield* sql`INSERT INTO bottega_base_grants VALUES(${grantId},${summary.source.sourceId},${summary.tableId},${peer.id},
        ${d.caller.projectId},${d.caller.generation},${once ? d.caller.taskId : null},${encode({ preview, original: d.caller, requestId, miniProfile: d.miniProfile })},
        ${+d.scheduled},1,${expires},NULL,${now},${attemptId})`;
        yield* sql`UPDATE bottega_base_decisions SET state='committed',grant_id=${grantId} WHERE mini=${peer.id} AND attempt_id=${attemptId}`;
        yield* sql`UPDATE bottega_base_channels SET state='active' WHERE peer_id=${peer.id} AND channel_id=${attemptId} AND direction='in' AND state='prepared'`;
        yield* sql`INSERT INTO bottega_base_outbox(event_id,kind,ref) VALUES(${attemptId},'decision',${grantId}) ON CONFLICT DO NOTHING`;
        return { state: "committed" as const, grantId, expires, summary };
      }),
    );
  }, exclusive);
  const grantFor = Effect.fn("BaseAccess.grantFor")(function* (
    peer: BaseIdentity,
    caller: BaseTaskCaller,
    grantId: string,
    version: number,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const [g] =
      yield* sql<Grant>`SELECT g.* FROM bottega_base_grants g JOIN bottega_base_sources s USING(source_id)
      WHERE g.grant_id=${grantId} AND g.version=${version} AND s.retired=0 AND g.revoked IS NULL AND (g.expires IS NULL OR g.expires>${now})`;
    if (
      !g ||
      g.mini !== peer.id ||
      caller.environmentId !== peer.id ||
      g.project_id !== caller.projectId ||
      g.generation !== caller.generation ||
      (g.task_id ? g.task_id !== caller.taskId : caller.scratch) ||
      (caller.origin === "scheduled" && !g.scheduled)
    )
      return yield* denied();
    const pinned = yield* channel(peer.id, g.channel_id, "in");
    if (pinned.identity.fingerprint !== peer.fingerprint) return yield* denied();
    const scope = parse(g.scope) as {
      preview: Preview;
      original: BaseTaskCaller;
      requestId: string;
    };
    if (
      g.task_id &&
      (caller.asked !== scope.original.asked ||
        caller.threadId !== scope.original.threadId ||
        caller.origin !== scope.original.origin)
    )
      return yield* denied();
    return { grant: g, ...scope };
  });
  const query = Effect.fn("BaseAccess.query")(function* (
    peer: BaseIdentity,
    cmd: Extract<BasePeerCommand, { op: "query" }>,
  ) {
    const { caller, grantId, version } = cmd;
    const { grant, preview, original, requestId } = yield* grantFor(peer, caller, grantId, version);
    const sameTask = caller.taskId === original.taskId;
    const ceiling = sameTask ? preview.current : preview.persistent;
    const originalQuestion = sameTask && cmd.requestId === requestId;
    if (grant.task_id && !originalQuestion) return yield* denied();
    // The approval fixes the original selection even after the temporary reference is gone.
    if (originalQuestion && cmd.selectionId !== preview.selectionId) return yield* denied();
    const scope = originalQuestion
      ? preview.scope
      : cmd.selectionId
        ? yield* sources.selection(cmd.selectionId)
        : {
            source: preview.scope.source,
            tableId: preview.scope.tableId,
            query:
              cmd.query.fields || cmd.query.aggregate
                ? cmd.query
                : { ...cmd.query, fields: ceiling.query.fields ?? [] },
          };
    if (
      scope.source.sourceId !== preview.scope.source.sourceId ||
      scope.tableId !== preview.scope.tableId
    )
      return yield* denied();
    const { plan, table } = yield* sources.plan(scope, caller.asked);
    if (!covers(ceiling, plan)) return yield* new AccessError({ code: "review" });
    // The worker verifies its snapshot. Only the source knows which cursor it issued to this caller.
    const stream = yield* digest([grantId, version, cmd.requestId, caller, plan]);
    if (cmd.cursor) {
      const boundary = yield* digest([stream, cmd.cursor]);
      const [issued] = yield* sql`SELECT 1 FROM bottega_base_pages
        WHERE next_page=${boundary} AND expires>${yield* Clock.currentTimeMillis}`;
      if (!issued) return yield* denied();
    }
    const result = yield* sources.query(scope.source, plan, cmd.cursor);
    const token = yield* digest([cmd.grantId, cmd.requestId, caller.taskId]);
    const records = yield* Effect.forEach(result.keys, (key) =>
      key ? digest([token, key]) : Effect.succeed(null),
    );
    const page = yield* digest([stream, cmd.cursor ?? null, result.snapshot]);
    const next = result.cursor ? yield* digest([stream, result.cursor]) : null;
    const bytes = Buffer.byteLength(encode([result.rows, records]));
    yield* exclusive(
      Effect.gen(function* () {
        const current = yield* sources.run(scope.source.target, { action: "catalog", plan });
        if (current.snapshot !== result.snapshot) return yield* new AccessError({ code: "stale" });
        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* grantFor(peer, caller, grantId, version);
            const now = yield* Clock.currentTimeMillis;
            yield* sql`INSERT OR IGNORE INTO bottega_base_pages(page_id,mini,task_id,next_page,bytes,expires)
            VALUES(${page},${peer.id},${caller.taskId},${next},${bytes},${now + dayMs + answerMs})`;
            const [total] = yield* sql<{
              bytes: number;
            }>`SELECT sum(bytes) AS bytes FROM bottega_base_pages
            WHERE mini=${peer.id} AND task_id=${caller.taskId}`;
            if (!total || total.bytes > maxAnswerBytes)
              return yield* new AccessError({ code: "too_large" });
            if (plan.query.aggregate || plan.query.distinct || !table.editable) return;
            for (const [i, id] of records.entries()) {
              if (id)
                yield* sql`INSERT OR IGNORE INTO bottega_base_read_records VALUES(${id},${grantId},${cmd.requestId},${caller.taskId},
            ${encode(result.keys[i])},${encode(plan)},${Math.min(now + answerMs, grant.expires ?? Infinity)})`;
            }
          }),
        );
      }),
    );
    return {
      rows: result.rows,
      records,
      complete: result.complete,
      cursor: result.cursor,
      source: {
        source: scope.source,
        tableId: scope.tableId,
        label: preview.label,
        table: preview.table,
        ...(preview.xTable ? { xTable: true as const } : {}),
        timeZone: preview.timeZone,
        query: plan.days?.length
          ? { ...scope.query, date: { start: plan.days[0]!.day, end: plan.days.at(-1)!.day } }
          : scope.query,
        ...(scope.records ? { records: scope.records } : {}),
        ...(plan.days ? { start: plan.days[0]?.day, end: plan.days.at(-1)?.day } : {}),
      },
    };
  });
  const revoke = Effect.fn("BaseAccess.revoke")(
    function* (grantId: string, version: number) {
      const now = yield* Clock.currentTimeMillis;
      const [current] = yield* sql<{
        revoked: number | null;
        version: number;
      }>`SELECT revoked,version FROM bottega_base_grants WHERE grant_id=${grantId}`;
      if (!current || current.version !== version + (current.revoked === null ? 0 : 1))
        return yield* denied();
      if (current.revoked === null)
        yield* sql`UPDATE bottega_base_grants SET revoked=${now},version=version+1 WHERE grant_id=${grantId} AND version=${version} AND revoked IS NULL`;
      return { revoked: true };
    },
    sql.withTransaction,
    exclusive,
  );
  const close = Effect.fn("BaseAccess.close")(function* (
    peer: BaseIdentity,
    cmd: Extract<BasePeerCommand, { op: "close" }>,
  ) {
    const [g] =
      yield* sql<Grant>`SELECT * FROM bottega_base_grants WHERE mini=${peer.id} AND grant_id=${cmd.grantId} AND task_id=${cmd.taskId}`;
    if (
      !g ||
      (yield* channel(peer.id, g.channel_id, "in", true)).identity.fingerprint !== peer.fingerprint
    )
      return yield* denied();
    return yield* revoke(g.grant_id, cmd.version);
  });
  const bindings = Effect.fn("BaseAccess.bindings")(function* (task: Task) {
    const now = yield* Clock.currentTimeMillis;
    return yield* sql<Binding>`SELECT * FROM bottega_base_bindings WHERE project_id=${task.project_id} AND generation=${task.generation} AND suspended=0
      AND (expires IS NULL OR expires>${now}) AND (task_id=${task.task_id} OR (task_id IS NULL AND ${task.scratch}=0))
      AND (${task.origin}<>'scheduled' OR scheduled=1)`;
  });
  // One activation channel belongs to exactly one grant. Keep retirement on the
  // channel even if the activation response has not created the binding yet.
  const retire = Effect.fn("BaseAccess.retire")(function* (
    pro: string,
    channelId: string,
    grantId: string,
    version: number,
  ) {
    yield* sql`UPDATE bottega_base_channels SET trust=json_set(trust,'$.retired',json_object('grant',${grantId},'version',${version})),state='receipt'
      WHERE peer_id=${pro} AND direction='out' AND channel_id=${channelId} AND state <> 'retired'`;
    yield* sql`UPDATE bottega_base_bindings SET suspended=1 WHERE pro=${pro} AND grant_id=${grantId}
          AND version=${version} AND channel_id=${channelId}`;
  }, sql.withTransaction);
  const suspend = Effect.fn("BaseAccess.suspend")(function* (
    session: AuthenticatedSession,
    profile: string,
    pro: string,
    grantId: string,
    version: number,
  ) {
    // Each approval issues a new grant at version 1. Only revocation increments it.
    if (version !== 1) return { suspended: false };
    const [bound] = yield* sql<{
      channel_id: string;
      owner: string | null;
      operator: string | null;
    }>`
      SELECT b.channel_id,json_extract(r.attempt,'$.miniProfile') AS owner,json_extract(c.trust,'$.operator') AS operator
      FROM bottega_base_bindings b JOIN bottega_base_channels c ON c.channel_id=b.channel_id AND c.peer_id=b.pro AND c.direction='out'
      LEFT JOIN bottega_base_requests r ON r.attempt_id=b.channel_id
      WHERE b.pro=${pro} AND b.grant_id=${grantId} AND b.version=${version}`;
    if (bound) {
      // A decision without a profile can only be paused by the original operator or signed source.
      if (bound.owner ? bound.owner !== profile : bound.operator !== session.sessionId)
        return { suspended: false };
      yield* retire(pro, bound.channel_id, grantId, version);
      return { suspended: true };
    }
    // The source assigns the grant ID. Until its receipt arrives, the recipient
    // knows only the pending decision and must not retire an unrelated channel.
    const [pending] = yield* sql<{ owner: string | null; retired: number }>`
      SELECT json_extract(r.attempt,'$.miniProfile') AS owner,
        coalesce(json_extract(c.trust,'$.retired.grant')=${grantId} AND json_extract(c.trust,'$.retired.version')=${version},0) AS retired
      FROM bottega_base_channels c JOIN bottega_base_requests r ON r.attempt_id=c.channel_id
      WHERE c.peer_id=${pro} AND c.direction='out'
        AND (owner=${profile} OR (owner IS NULL AND json_extract(c.trust,'$.operator')=${session.sessionId}))
        AND ((r.state='confirming' AND c.state='prepared') OR retired)
      ORDER BY retired DESC, owner IS NOT NULL DESC LIMIT 1`;
    if (!pending) return { suspended: false };
    if (pending.retired) return { suspended: true };
    yield* sql`INSERT OR IGNORE INTO bottega_base_suspensions VALUES(${pro},${grantId},${version},${pending.owner ?? ""})`;
    return { suspended: true };
  }, sql.withTransaction);
  const accept = Effect.fn("BaseAccess.accept")(function* (d: Decision, result: Receipt) {
    if (result.state === "aborted") {
      yield* store.release(d.requestId, d.attemptId, true);
      return { state: "pending" };
    }
    const now = yield* Clock.currentTimeMillis;
    const [retirement] =
      yield* sql`SELECT 1 FROM bottega_base_channels WHERE peer_id=${d.pro.id} AND direction='out' AND channel_id=${d.attemptId}
      AND (state='retired' OR (json_extract(trust,'$.retired.grant')=${result.grantId} AND json_extract(trust,'$.retired.version')=1))`;
    const [suspension] = yield* sql`DELETE FROM bottega_base_suspensions
      WHERE pro=${d.pro.id} AND grant_id=${result.grantId} AND version=1 AND profile=${d.miniProfile ?? ""}
      RETURNING grant_id`;
    if (result.state === "retired" || retirement || suspension) {
      yield* retire(d.pro.id, d.attemptId, result.grantId, 1);
      yield* sql`UPDATE bottega_base_requests SET state='denied',version=version+1,updated=${now}
        WHERE request_id=${d.requestId} AND attempt_id=${d.attemptId} AND state='confirming'`;
      yield* sql`UPDATE bottega_base_outbox SET delivered=${now} WHERE event_id=${d.attemptId}`;
      return { state: "denied" };
    }
    const bindingId = SecureRandom.uuidV4Unsafe();
    const [saved] = yield* sql<
      import("./BaseAccessStore.ts").RequestRow
    >`UPDATE bottega_base_requests SET state='approved',version=version+1,
       binding_id=${bindingId},updated=${now} WHERE request_id=${d.requestId} AND attempt_id=${d.attemptId} AND state='confirming' RETURNING *`;
    if (!saved) return { state: (yield* store.request(d.requestId)).state };
    yield* checkPrepared(d.pro, d.attemptId, "out");
    yield* sql`INSERT INTO bottega_base_bindings(binding_id,pro,grant_id,project_id,generation,task_id,scheduled,version,summary,expires,channel_id)
      VALUES(${bindingId},${d.pro.id},${result.grantId},${d.caller.projectId},${d.caller.generation},${d.duration === "once" ? d.caller.taskId : null},
        ${+d.scheduled},1,${encode(result.summary)},${result.expires},${d.attemptId})`;
    yield* sql`UPDATE bottega_base_channels SET state='active',trust=CASE WHEN ${d.miniProfile ?? null} IS NULL THEN trust ELSE json_remove(trust,'$.operator') END WHERE peer_id=${d.pro.id} AND channel_id=${d.attemptId} AND direction='out' AND state='prepared'`;
    yield* sql`UPDATE bottega_base_outbox SET delivered=${now} WHERE event_id=${d.attemptId}`;
    const [task] =
      yield* sql<Task>`SELECT * FROM bottega_base_tasks WHERE task_id=${saved.task_id}`;
    if (task?.origin === "setup") yield* store.end(task.thread_id);
    else if (task?.state === "ended" && result.expires) {
      yield* sql`UPDATE bottega_base_bindings SET suspended=1 WHERE binding_id=${bindingId}`;
      yield* sql`INSERT OR IGNORE INTO bottega_base_outbox(event_id,kind,ref) VALUES(${"close:" + bindingId},'close',${bindingId})`;
    } else if (!result.expires || result.expires > now) yield* store.wake(saved, "approved");
    return { state: "approved" };
  }, sql.withTransaction);
  return {
    exclusive,
    channel,
    saveChannel,
    verifyOperator,
    prepare,
    settle,
    grantFor,
    query,
    revoke,
    suspend,
    retire,
    close,
    bindings,
    accept,
  };
});
