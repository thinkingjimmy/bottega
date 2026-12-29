/**
 * [INPUT]: Versioned user drafts, approved record tokens and the target's authenticated session.
 * [OUTPUT]: Short-lived previews, single-use execution proofs and signed transaction receipts.
 * [POS]: No write execution path for providers or ordinary Base read channels.
 * [PROTOCOL]: Update this header when making changes.
 */
import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import { makeReturnPath } from "./ReturnPath.ts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import { parse, encode, authenticate } from "./codec.ts";
import type {
  BaseRecordKey,
  BaseTaskCaller,
  BaseSourceRef,
  BaseWriteDraft,
  BaseWritePreview,
} from "@t3tools/contracts/bottega";
import { verifyBaseIdentity, type BaseIdentity } from "@t3tools/shared/bottega/baseEnvelope";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type { AuthenticatedSession } from "../../auth/EnvironmentAuth.ts";
import * as Sessions from "../../auth/SessionStore.ts";
import * as Threads from "../../orchestration-v2/ThreadManagementService.ts";
import type { Batch, Cell, Change, SourcePlan, Table } from "../../projectDb/worker/BaseSource.ts";
import {
  AccessError,
  BaseAccessStore,
  answerMs,
  taskCaller,
  type Task,
} from "./BaseAccessStore.ts";
import type { makeTransport } from "./BaseAccessTransport.ts";
import { digest, type Command, type makeSources } from "./BaseSource.ts";
import type { makeGrants } from "./Grants.ts";

type Preview = {
  profile: string;
  batch: Batch;
  source: BaseSourceRef;
  plan: SourcePlan;
  caller: BaseTaskCaller;
  mini: BaseIdentity;
  requestId: string;
  version: number;
  draftHash: string;
  grantId?: string;
};
type Proof = {
  pro: BaseIdentity;
  grantId?: string;
  operationId: string;
  digest: string;
  taskId: string;
  requestId: string;
  draftHash: string;
  version: number;
  expires: number;
};
const refuse = (code: AccessError["code"] = "denied") => new AccessError({ code });
const mapChanges = (table: Table, input: Command<"writePreview">) => {
  const insert = input.draft.operation === "insert";
  const missing = new Set<string>();
  const changes = input.draft.rows.map((row) => {
    const values: Record<string, Cell> = Object.create(null);
    for (const [field, value] of Object.entries(row.values)) {
      const key = Object.hasOwn(input.mapping, field) ? input.mapping[field]! : field;
      const column = table.fields.find((f) => f.name === key);
      if (!column?.writable || (!insert && column.key) || Object.hasOwn(values, key))
        throw refuse("review");
      values[key] = value;
    }
    for (const field of table.fields) {
      if (
        !Object.hasOwn(values, field.name) &&
        Object.hasOwn(input.defaults, field.name) &&
        !field.key &&
        field.writable
      )
        values[field.name] = input.defaults[field.name]!;
      if (insert && field.required && values[field.name] == null) missing.add(field.name);
    }
    if (!Object.keys(values).length) throw refuse("invalid");
    return { values };
  });
  return { missing: [...missing], changes };
};
export const makeWrites = Effect.fn("BaseAccess.writes")(function* (
  transport: Effect.Success<ReturnType<typeof makeTransport>>,
  sources: Effect.Success<ReturnType<typeof makeSources>>,
  grants: Effect.Success<ReturnType<typeof makeGrants>>,
) {
  const store = yield* BaseAccessStore;
  const { sql } = store;
  const sessions = yield* Sessions.SessionStore;
  const threads = yield* Threads.ThreadManagementService;
  const self = transport.identity;
  const checks = makeReturnPath();
  const profile = Effect.fn("BaseAccess.profile")(function* (
    session: AuthenticatedSession,
    clientKey?: string,
  ) {
    const account =
      session.subject === CLOUD_CONNECT_SUBJECT
        ? (yield* (yield* sessions.connectChecks).window)?.evidence.account
        : undefined;
    if (session.subject === CLOUD_CONNECT_SUBJECT && !account) return yield* refuse();
    if (!clientKey && session.subject === "one-time-token" && !session.proofKeyThumbprint) {
      const [client] = yield* sql<{
        fingerprint: string;
      }>`SELECT fingerprint FROM bottega_base_clients WHERE session_id=${session.sessionId}`;
      clientKey = client?.fingerprint;
    }
    const owner =
      account ??
      session.proofKeyThumbprint ??
      (session.subject === "one-time-token" ? (clientKey ?? session.sessionId) : session.subject);
    return yield* digest([self.id, session.subject, owner]);
  });
  const writable = Effect.fn("BaseAccess.writable")(function* (task: Task) {
    const shell = yield* threads.getThreadShell(task.thread_id);
    if (
      !shell ||
      shell.projectId !== task.project_id ||
      shell.interactionMode === "plan" ||
      (shell.linkOrigin && !shell.linkOrigin.adopted) ||
      task.origin !== "user"
    )
      return yield* refuse("read_only");
  });
  const preview = Effect.fn("BaseAccess.writePreview")(function* (
    session: AuthenticatedSession,
    input: Command<"writePreview">,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const { mini, caller, requestId, version, draft, scope, grantId } = input;
    if (caller.origin !== "user" || caller.environmentId !== mini.id) return yield* refuse();
    yield* authenticate(() => verifyBaseIdentity(mini, mini.fingerprint));
    const resolved = yield* sources.plan({ ...scope, query: {} }, caller.asked);
    const { table } = resolved;
    if (!table.editable || table.events) return yield* refuse("read_only");
    const mapped = yield* Effect.try({
      try: () => mapChanges(table, input),
      catch: () => refuse("review"),
    });
    if (mapped.missing.length) {
      const result: BaseWritePreview = { missing: mapped.missing };
      return result;
    }
    let plan = resolved.plan;
    const labels = new Map<string, string>();
    let changes: Change[] = mapped.changes;
    let snapshot: string;
    if (draft.operation === "update") {
      if (!draft.requestId || !grantId) return yield* refuse();
      const { grant, preview } = yield* grants.grantFor(mini, caller, grantId, 1);
      if (
        preview.scope.source.sourceId !== scope.source.sourceId ||
        preview.scope.tableId !== scope.tableId ||
        grant.version !== 1
      )
        return yield* refuse();
      const records: BaseRecordKey[] = [];
      const tokens = new Set<string>();
      let encoded: string | undefined;
      for (const row of draft.rows) {
        if (!row.record || tokens.has(row.record)) return yield* refuse();
        tokens.add(row.record);
        const [saved] = yield* sql<{
          record: string;
          scope: string;
        }>`SELECT record,scope FROM bottega_base_read_records
          WHERE token=${row.record} AND request_id=${draft.requestId} AND task_id=${caller.taskId} AND grant_id=${grantId} AND expires>${now}`;
        if (!saved || (encoded && encoded !== saved.scope)) return yield* refuse();
        encoded = saved.scope;
        records.push(parse(saved.record));
      }
      plan = { ...parse<SourcePlan>(encoded!), records };
      if (plan.query.aggregate || plan.query.distinct) return yield* refuse();
      const page = yield* sources.run(scope.source.target, { action: "query", plan, limit: 100 });
      snapshot = page.snapshot;
      changes = [];
      for (const [i, record] of records.entries()) {
        const idx = page.keys.findIndex(
          (r) => r?.key === record.key && r.revision === record.revision,
        );
        const row = page.rows[idx];
        const { values } = mapped.changes[i]!;
        if (!row || Object.keys(values).some((k) => !Object.hasOwn(row, k)))
          return yield* refuse("stale");
        const label =
          row.title ??
          row.name ??
          Object.entries(row).find(
            ([field, v]) => typeof v === "string" && !Object.hasOwn(values, field),
          )?.[1];
        if (label != null) labels.set(record.key, String(label).slice(0, 100));
        changes.push({
          record,
          values,
          before: Object.fromEntries(Object.keys(values).map((k) => [k, row[k]!])),
        });
      }
    } else {
      if (draft.rows.some((r) => r.record) || draft.requestId) return yield* refuse();
      snapshot = (yield* sources.run(scope.source.target, { action: "catalog", plan })).snapshot;
    }
    const operationId = SecureRandom.uuidV4Unsafe();
    const expires = now + answerMs;
    const data = { operationId, expires, changes, snapshot, kind: draft.operation };
    const hash = yield* digest([input, plan, data]);
    const saved: Preview = {
      profile: yield* profile(session),
      batch: { ...data, digest: hash },
      source: scope.source,
      caller,
      mini,
      plan,
      requestId,
      version,
      draftHash: yield* digest(draft),
      ...(grantId ? { grantId } : {}),
    };
    const response = {
      operationId,
      expires,
      digest: hash,
      changes: changes.map(({ before, values, record }) => ({
        id: SecureRandom.uuidV4Unsafe(),
        before,
        values,
        ...(record && labels.has(record.key) ? { label: labels.get(record.key)! } : {}),
      })),
      missing: [],
    };
    if (Buffer.byteLength(encode(response)) > 1_000_000) return yield* refuse("too_large");
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`UPDATE bottega_base_previews SET state='replaced' WHERE state='preview' AND task_id=${caller.taskId}
        AND json_extract(preview,'$.requestId')=${requestId} AND json_extract(preview,'$.mini.fingerprint')=${mini.fingerprint}`;
        yield* sql`INSERT INTO bottega_base_previews VALUES(${operationId},${caller.taskId},${scope.source.sourceId},${session.sessionId},
        ${hash},${encode(saved)},${expires},'preview')`;
      }),
    );
    return response;
  }, grants.exclusive);
  const readGrant = Effect.fn("BaseAccess.writeReadGrant")(function* (
    task: Task,
    draft: BaseWriteDraft,
    pro: BaseIdentity,
  ) {
    if (draft.operation === "insert") return undefined;
    if (!draft.requestId) return yield* refuse();
    const read = yield* store.request(draft.requestId);
    if (read.task_id !== task.task_id || !read.binding_id) return yield* refuse();
    const binding = (yield* grants.bindings(task)).find(
      (b) => b.binding_id === read.binding_id && b.pro === pro.id && b.version === 1,
    );
    if (
      !binding ||
      (yield* grants.channel(pro.id, binding.channel_id, "out")).identity.fingerprint !==
        pro.fingerprint
    )
      return yield* refuse();
    return binding.grant_id;
  });
  const intent = Effect.fn("BaseAccess.writeIntent")(function* (input: Command<"writeIntent">) {
    const row = yield* store.request(input.requestId);
    const task = yield* store.active(row.task_id);
    yield* writable(task);
    const now = yield* Clock.currentTimeMillis;
    const draft = parse(row.intent) as BaseWriteDraft;
    if (!draft.operation || row.expires <= now) return yield* refuse();
    const pro = yield* authenticate(() => verifyBaseIdentity(input.pro, input.pro.fingerprint));
    const grantId = yield* readGrant(task, draft, pro);
    const proof: Proof = {
      pro,
      ...(grantId ? { grantId } : {}),
      operationId: input.operationId,
      digest: input.digest,
      taskId: task.task_id,
      requestId: row.request_id,
      version: input.version,
      draftHash: yield* digest(draft),
      expires: Math.min(row.expires, now + 60_000),
    };
    const [reserved] =
      yield* sql`UPDATE bottega_base_requests SET state='writing',attempt=${encode(proof)},attempt_id=${proof.operationId},
      updated=${now} WHERE request_id=${row.request_id} AND version=${input.version} AND state='pending'
      AND EXISTS(SELECT 1 FROM bottega_base_tasks WHERE task_id=${task.task_id} AND state<>'ended') RETURNING request_id`;
    if (!reserved) return yield* refuse("conflict");
    return {
      proof: yield* transport.send(pro, "writeIntent", "request", input.operationId, proof),
    };
  });
  const channel = (session: AuthenticatedSession, id: string) => encode([session.sessionId, id]);
  const collect = (session: AuthenticatedSession, id: string) => checks.wait(channel(session, id));
  const answer = (session: AuthenticatedSession, cmd: Command<"answerWrite">) =>
    checks.answer(channel(session, cmd.operationId), cmd.id, cmd.packet);
  const verify = Effect.fn("BaseAccess.checkWrite")(function* (cmd: Command<"verifyWrite">) {
    const row = yield* store.request(cmd.requestId);
    if (row.state !== "writing" || !row.attempt || row.attempt_id !== cmd.operationId)
      return yield* refuse();
    const proof = parse<Proof>(row.attempt);
    const challenge = yield* transport.receive(proof.pro, cmd.packet, {
      direction: "request",
      purposes: ["writeCheck"],
    });
    const valid = yield* Effect.isSuccess(
      Effect.gen(function* () {
        const task = yield* store.active(row.task_id);
        yield* writable(task);
        const now = yield* Clock.currentTimeMillis;
        if (
          proof.expires <= now ||
          row.expires <= now ||
          row.version !== proof.version ||
          proof.grantId !==
            (yield* readGrant(task, parse<BaseWriteDraft>(row.intent), proof.pro)) ||
          challenge.data !== (yield* digest([proof, taskCaller(task, self.id)]))
        )
          return yield* refuse();
      }),
    );
    return yield* transport.send(proof.pro, "writeCheck", "response", challenge.requestId, valid);
  });
  const apply = Effect.fn("BaseAccess.applyWrite")(function* (
    session: AuthenticatedSession,
    input: Command<"commit" | "cancel" | "writeStatus">,
  ) {
    let checked: Proof | undefined;
    if (input.op === "commit") {
      yield* sessions.verifyActive(session.sessionId);
      const [row] = yield* sql<{
        preview: string;
        state: string;
      }>`SELECT preview,state FROM bottega_base_previews WHERE operation_id=${input.operationId} AND session_id=${session.sessionId}`;
      if (!row) return yield* refuse();
      const { mini, caller, batch } = parse<Preview>(row.preview);
      if (row.state === "preview" && mini.fingerprint !== self.fingerprint) {
        const message = yield* transport.receive(mini, input.proof, {
          direction: "request",
          purposes: ["writeIntent"],
          requestId: input.operationId,
        });
        checked = message.data as Proof;
        if (
          checked.digest !== batch.digest ||
          checked.operationId !== input.operationId ||
          checked.expires <= (yield* Clock.currentTimeMillis)
        )
          return yield* refuse();
        // No network while holding the source/grant lock. Re-read state and all fences under the lock below.
        const accepted = yield* transport.throughSource(
          mini,
          "writeCheck",
          yield* digest([checked, caller]),
          (packet) => checks.rendezvous(channel(session, input.operationId), packet),
        );
        if (accepted !== true) return yield* refuse();
      }
    }
    return yield* execute(session, input, checked);
  });
  const execute = Effect.fn("BaseAccess.executeWrite")(function* (
    session: AuthenticatedSession,
    input: Command<"commit" | "cancel" | "writeStatus">,
    checked: Proof | undefined,
  ) {
    const { operationId } = input;
    const [row] = yield* sql<{
      preview: string;
      state: string;
      session_id: string;
    }>`SELECT preview,state,session_id FROM bottega_base_previews
      WHERE operation_id=${operationId}`;
    if (!row) return yield* refuse();
    const {
      batch,
      source,
      plan,
      mini,
      caller,
      requestId,
      version,
      draftHash,
      grantId,
      profile: owner,
    }: Preview = parse(row.preview);
    if (
      row.session_id !== session.sessionId &&
      (input.op === "commit" || !owner || owner !== (yield* profile(session)))
    )
      return yield* refuse();
    const now = yield* Clock.currentTimeMillis;
    yield* sessions.verifyActive(session.sessionId);
    yield* sources.verify(source);
    const run = (action: "commit" | "status" | "cancel") =>
      sources.run(source.target, { action, batch, plan });
    let result = (yield* run("status")).receipt!;
    if (result.status === "unknown" && input.op !== "writeStatus") {
      // An expired preview may be sealed only while its receipt would still be retained.
      if (batch.expires - answerMs + 7 * 86_400_000 <= now) return yield* refuse("unknown");
      if (input.op === "commit" && (row.state !== "preview" || batch.expires <= now))
        return yield* refuse("stale");
      if (input.op === "commit") {
        const proof =
          checked ??
          ((yield* transport.receive(mini, input.proof, {
            direction: "request",
            purposes: ["writeIntent"],
            requestId: operationId,
          })).data as Proof);
        if (
          proof.taskId !== caller.taskId ||
          proof.requestId !== requestId ||
          proof.version !== version ||
          proof.draftHash !== draftHash ||
          proof.grantId !== grantId ||
          proof.pro.fingerprint !== self.fingerprint ||
          proof.digest !== batch.digest ||
          proof.operationId !== operationId ||
          !Number.isSafeInteger(proof.expires) ||
          proof.expires <= now ||
          proof.expires > now + 60_000
        )
          return yield* refuse();
        if (batch.kind === "update") {
          if (!grantId) return yield* refuse();
          yield* grants.grantFor(mini, caller, grantId, 1);
        }
        if (mini.fingerprint === self.fingerprint) {
          const task = yield* store.active(caller.taskId);
          yield* writable(task);
          if ((yield* digest(taskCaller(task, self.id))) !== (yield* digest(caller)))
            return yield* refuse();
          if (batch.kind === "update") {
            const pending = yield* store.request(requestId);
            if (
              pending.state !== "writing" ||
              pending.attempt_id !== operationId ||
              (yield* readGrant(task, parse<BaseWriteDraft>(pending.intent), self)) !== grantId
            )
              return yield* refuse();
          }
        }
        yield* sessions.verifyActive(session.sessionId);
        result = (yield* sources.run(source.target, {
          action: "commit",
          plan,
          batch: { ...batch, expires: Math.min(proof.expires, batch.expires) },
        })).receipt!;
      } else result = (yield* run("cancel")).receipt!;
    }
    if (result.status === "unknown") return result;
    yield* sql`UPDATE bottega_base_previews SET state=${result.status} WHERE operation_id=${operationId}`;
    const receipt = yield* transport.send(mini, "writeReceipt", "response", operationId, {
      ...result,
      requestId,
      operationId,
      digest: batch.digest,
      taskId: caller.taskId,
    });
    return { ...result, receipt };
  }, grants.exclusive);
  const finish = Effect.fn("BaseAccess.finishWrite")(function* (input: Command<"finishWrite">) {
    const row = yield* store.request(input.requestId);
    if (row.attempt_id !== input.operationId || !row.attempt || row.state !== "writing")
      return yield* refuse("conflict");
    const proof = parse(row.attempt) as Proof;
    const message = yield* transport.receive(proof.pro, input.receipt, {
      direction: "response",
      purposes: ["writeReceipt"],
      requestId: input.operationId,
    });
    const r = message.data as {
      requestId: string;
      taskId: string;
      digest: string;
      status: string;
      count: number;
    };
    if (
      r.requestId !== row.request_id ||
      r.taskId !== row.task_id ||
      r.digest !== proof.digest ||
      !["committed", "cancelled"].includes(r.status) ||
      !Number.isSafeInteger(r.count)
    )
      return yield* refuse();
    yield* sql.withTransaction(
      Effect.gen(function* () {
        // The target fenced this operation. A new confirmation needs a fresh preview.
        const committed = r.status === "committed";
        const [updated] = yield* sql<typeof row>`UPDATE bottega_base_requests SET
          state=${committed ? "committed" : "pending"},version=version+1,attempt_id=NULL,attempt=NULL,
          updated=${yield* Clock.currentTimeMillis}
          WHERE request_id=${row.request_id} AND attempt_id=${input.operationId} AND state='writing' RETURNING *`;
        if (!updated) return yield* refuse("conflict");
        if (committed) yield* store.wake(updated, r.status);
      }),
    );
    return { status: r.status, count: r.count };
  });
  return { profile, collect, answer, verify, preview, apply, intent, finish };
});
