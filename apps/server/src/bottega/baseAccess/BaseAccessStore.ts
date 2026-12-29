/**
 * [INPUT]: Accepted provider turns, session identity and the Bottega host ledger.
 * [OUTPUT]: Task-scoped caller resolution, durable decision transitions and one-shot wake events.
 * [POS]: Neither a provider credential nor a client-provided request id establishes task ownership.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { parse, encode, authenticate } from "./codec.ts";
import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BaseTaskCaller, BaseIntent, BaseWriteDraft } from "@t3tools/contracts/bottega";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { baseDigest, type BaseIdentity } from "@t3tools/shared/bottega/baseEnvelope";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

// Leave envelope space for field mappings, defaults and previous values.
export const maxWriteBytes = 450_000;
// A preview can carry the original query and its current and persistent plans.
const maxReadBytes = 240_000;
export class AccessError extends Schema.TaggedError<AccessError>()("BaseAccessError", {
  code: Schema.Literals([
    "ended",
    "denied",
    "conflict",
    "unavailable",
    "offline",
    "invalid",
    "missing",
    "ambiguous",
    "review",
    "unsupported",
    "update_x",
    "expired",
    "read_only",
    "stale",
    "cursor_invalid",
    "unknown",
    "too_large",
  ]),
}) {
  override get message() {
    return `Base access: ${this.code}.`;
  }
}
export const dayMs = 86_400_000;
export const answerMs = 900_000;
export type Task = {
  task_id: string;
  thread_id: ThreadId;
  project_id: ProjectId;
  generation: string;
  origin: BaseTaskCaller["origin"];
  message_id: string;
  asked: number;
  scratch: number;
  run_id: string;
  session_id: string;
  provider: string;
  epoch: number;
  task_ref: string | null;
  state: string;
  selection_id: string | null;
  selection_binding: string | null;
};
export type RequestRow = {
  request_id: string;
  task_id: string;
  intent: string;
  digest: string;
  version: number;
  expires: number;
  attempt_id: string | null;
  attempt: string | null;
  binding_id: string | null;
  state: string;
  updated: number;
  locator: string | null;
};
export type Decision = {
  attemptId: string;
  requestId: string;
  caller: BaseTaskCaller;
  pro: BaseIdentity;
  mini: BaseIdentity;
  routes: readonly string[];
  returnRoutes?: readonly string[];
  miniProfile?: string;
  scopeDigest: string;
  expires: number;
  duration: "once" | "project";
  scheduled: boolean;
  challenge: string;
};
export type TaskInput = {
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly messageId: string;
  readonly runId: string;
  readonly provider: string;
  readonly sessionId: string;
  readonly origin: BaseTaskCaller["origin"];
  readonly asked: number;
  readonly wake: boolean;
  readonly selectionId?: string;
};
export const taskCaller = (task: Task, environmentId: string): BaseTaskCaller => ({
  environmentId,
  projectId: task.project_id,
  generation: task.generation,
  taskId: task.task_id,
  threadId: task.thread_id,
  origin: task.origin,
  asked: task.asked,
  scratch: !!task.scratch,
});

export const makeStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const project = Effect.fn("BaseAccess.project")(function* (projectId: ProjectId) {
    const [row] = yield* sql<{
      root: string;
      title: string;
    }>`SELECT json_array(workspace_root,created_at) AS root,title FROM projection_projects WHERE project_id=${projectId} AND deleted_at IS NULL`;
    if (!row) return yield* new AccessError({ code: "ended" });
    const [found] = yield* sql<{
      generation: string;
    }>`SELECT generation FROM bottega_base_projects WHERE project_id=${projectId} AND root=${row.root}`;
    if (found) return { ...row, ...found };
    const [saved] = yield* sql<{
      generation: string;
    }>`INSERT INTO bottega_base_projects VALUES(${projectId},${row.root},${SecureRandom.uuidV4Unsafe()})
    ON CONFLICT(project_id) DO UPDATE SET root=excluded.root,generation=CASE WHEN excluded.root=root THEN generation ELSE excluded.generation END RETURNING generation`;
    return { ...row, generation: saved!.generation };
  });
  const end = (threadId: ThreadId) =>
    sql`UPDATE bottega_base_tasks SET state='ended',task_ref=NULL,epoch=epoch+1 WHERE thread_id=${threadId} AND state<>'ended'`;
  const begin = Effect.fn("BaseAccess.begin")(function* (input: TaskInput) {
    const { generation } = yield* project(input.projectId);
    const ref = SecureRandom.uuidV4Unsafe();
    if (input.wake) {
      const [wake] =
        yield* sql<Task>`UPDATE bottega_base_tasks SET task_ref=${ref},run_id=${input.runId},
        provider=${input.provider},session_id=${input.sessionId},state='running',epoch=epoch+1
        WHERE thread_id=${input.threadId} AND generation=${generation} AND state<>'ended'
          AND task_id IN (SELECT ref FROM bottega_base_outbox WHERE event_id=${input.messageId} AND kind='resume')
        RETURNING *`;
      if (wake)
        yield* sql`UPDATE bottega_base_outbox SET kind='resumed',delivered=coalesce(delivered,${input.asked})
        WHERE event_id=${input.messageId} AND kind='resume' AND ref=${wake.task_id}`;
      return wake?.task_ref ?? null;
    }
    yield* end(input.threadId);
    const [original] = yield* sql<{
      body: string;
      created_at: string;
    }>`SELECT created_at,json_extract(payload_json,'$.text') AS body FROM orchestration_v2_projection_messages WHERE thread_id=${input.threadId} AND message_id=${input.messageId}`;
    // A queued message can cross midnight before its provider starts.
    const asked = original ? Date.parse(original.created_at) : input.asked;
    if (!Number.isFinite(asked)) return null;
    const refs = collectComposerContextReferences(original?.body ?? "").filter(
      (r) => r.kind === "base-selection",
    );
    if (refs.length > 1) return yield* new AccessError({ code: "stale" });
    const [link] = refs[0]
      ? yield* sql<{
          selection_id: string;
          binding_id: string | null;
        }>`SELECT selection_id,binding_id FROM bottega_base_references
      WHERE ref=${refs[0].contextId} AND thread_id=${input.threadId} AND expires>${input.asked}`
      : [];
    if (refs.length && !link) return yield* new AccessError({ code: "stale" });
    const [task] = yield* sql<Task>`INSERT OR IGNORE INTO bottega_base_tasks
      (task_id,thread_id,message_id,project_id,generation,origin,asked,scratch,session_id,provider,run_id,epoch,task_ref,state,selection_id,selection_binding)
      VALUES(${SecureRandom.uuidV4Unsafe()},${input.threadId},${input.messageId},${input.projectId},${generation},${input.origin},${asked},1,
      ${input.sessionId},${input.provider},${input.runId},1,${ref},'running',${link?.selection_id ?? input.selectionId ?? null},${link?.binding_id ?? null}) RETURNING *`;
    return task?.task_ref ?? null;
  }, sql.withTransaction);
  const resolve = Effect.fn("BaseAccess.resolve")(function* (
    identity: {
      threadId: ThreadId;
      sessionId: string;
      provider: string;
      runId: string;
      ref: string;
    },
    scratch: boolean,
  ) {
    const [task] =
      yield* sql<Task>`UPDATE bottega_base_tasks SET scratch=${+scratch} WHERE thread_id=${identity.threadId} AND task_ref=${identity.ref}
        AND provider=${identity.provider} AND session_id=${identity.sessionId} AND run_id=${identity.runId} AND state='running' RETURNING *`;
    if (!task || (yield* project(task.project_id)).generation !== task.generation)
      return yield* new AccessError({ code: "ended" });
    return task;
  });
  const active = Effect.fn("BaseAccess.active")(function* (taskId: string, epoch?: number) {
    const [task] =
      yield* sql<Task>`SELECT * FROM bottega_base_tasks WHERE task_id=${taskId} AND state<>'ended'`;
    if (
      !task ||
      (epoch !== undefined && (task.epoch !== epoch || task.state !== "running")) ||
      (yield* project(task.project_id)).generation !== task.generation
    )
      return yield* new AccessError({ code: "ended" });
    return task;
  });
  const request = Effect.fn("BaseAccess.request")(function* (requestId: string) {
    const [row] =
      yield* sql<RequestRow>`SELECT * FROM bottega_base_requests WHERE request_id=${requestId}`;
    if (!row) return yield* new AccessError({ code: "ended" });
    return row;
  });
  const create = Effect.fn("BaseAccess.create")(function* (
    task: Task,
    intent: BaseIntent | BaseWriteDraft,
    binding?: string,
  ) {
    const write = "operation" in intent;
    const payload = encode(intent);
    if (Buffer.byteLength(payload) > (write ? maxWriteBytes : maxReadBytes))
      return yield* new AccessError({ code: "too_large" });
    const digest = yield* authenticate(() =>
      baseDigest(
        write
          ? [intent.operation, intent.target, intent.requestId]
          : [intent.source, intent.query, intent.bindingId, task.selection_id],
      ),
    );
    const now = yield* Clock.currentTimeMillis;
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* active(task.task_id, task.epoch);
        const [prior] =
          yield* sql<RequestRow>`SELECT * FROM bottega_base_requests WHERE task_id=${task.task_id} AND digest=${digest}`;
        if (prior) {
          if (write && prior.state === "pending") {
            const rows = [...(parse(prior.intent) as BaseWriteDraft).rows, ...intent.rows];
            if (rows.length > 100 || Buffer.byteLength(encode({ ...intent, rows })) > maxWriteBytes)
              return yield* new AccessError({ code: "too_large" });
            yield* sql`UPDATE bottega_base_requests SET intent=${encode({ ...intent, rows })},version=version+1,updated=${now} WHERE request_id=${prior.request_id}`;
            return yield* request(prior.request_id);
          }
          return prior;
        }
        if (!binding) {
          if (task.origin === "scheduled") return yield* new AccessError({ code: "missing" });
          if (
            (yield* sql`SELECT 1 FROM bottega_base_requests WHERE task_id=${task.task_id} AND state='denied' LIMIT 1`)
              .length
          )
            return yield* new AccessError({ code: "denied" });
        }
        const requestId = SecureRandom.uuidV4Unsafe();
        yield* sql`INSERT INTO bottega_base_requests(request_id,task_id,intent,digest,state,version,expires,binding_id,updated)
          VALUES(${requestId},${task.task_id},${payload},${digest},${binding ? "approved" : "pending"},1,${now + dayMs},${binding ?? null},${now})`;
        return yield* request(requestId);
      }),
    );
  });
  // Management reservations have no provider, thread or task reference a tool could use.
  const setup = Effect.fn("BaseAccess.setup")(function* (
    projectId: ProjectId,
    query: BaseIntent["query"],
  ) {
    const now = yield* Clock.currentTimeMillis;
    const { generation } = yield* project(projectId);
    const id = SecureRandom.uuidV4Unsafe();
    const [task] = yield* sql<Task>`INSERT INTO bottega_base_tasks
      (task_id,thread_id,message_id,project_id,generation,origin,asked,scratch,epoch,state)
      VALUES(${id},${id},${id},${projectId},${generation},'setup',${now},0,1,'running') RETURNING *`;
    const row = yield* create(task!, { source: "Base", purpose: "Project access", query });
    return { row, task: task! };
  }, sql.withTransaction);
  const wake = (
    row: RequestRow,
    outcome: string,
  ) => sql`INSERT OR IGNORE INTO bottega_base_outbox(event_id,kind,ref)
    SELECT ${"base-resume:" + row.request_id + ":" + row.version + ":" + outcome},'resume',task_id FROM bottega_base_tasks
    WHERE task_id=${row.task_id} AND state<>'ended'`;
  const decide = Effect.fn("BaseAccess.decide")(function* (
    requestId: string,
    version: number,
    decision: Decision | null,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const row = yield* request(requestId);
    const task = yield* active(row.task_id);
    if (
      decision &&
      (decision.requestId !== requestId ||
        decision.caller.taskId !== task.task_id ||
        (task.origin === "setup" && decision.duration !== "project") ||
        (decision.duration === "project" && task.scratch) ||
        (decision.duration === "once" && decision.scheduled))
    )
      return yield* new AccessError({ code: "denied" });
    const [saved] =
      yield* sql<RequestRow>`UPDATE bottega_base_requests SET state=${decision ? "preparing" : "denied"},version=version+1,
      attempt_id=${decision?.attemptId ?? null},attempt=${decision ? encode(decision) : null},updated=${now}
      WHERE request_id=${requestId} AND version=${version} AND state='pending' AND expires>${now} RETURNING *`;
    if (!saved) return yield* new AccessError({ code: "conflict" });
    if (!decision) yield* wake(saved, "denied");
    return saved;
  }, sql.withTransaction);
  const confirm = Effect.fn("BaseAccess.confirm")(function* (id: string, attemptId: string) {
    const now = yield* Clock.currentTimeMillis;
    const row = yield* request(id);
    yield* active(row.task_id);
    const [locked] =
      yield* sql<RequestRow>`UPDATE bottega_base_requests SET state='confirming',version=version+1,updated=${now}
      WHERE request_id=${id} AND state='preparing' AND attempt_id=${attemptId} AND expires>${now} AND updated+60000>${now} RETURNING *`;
    if (!locked) return yield* new AccessError({ code: "conflict" });
    yield* sql`INSERT INTO bottega_base_outbox(event_id,kind,ref) VALUES(${attemptId},'activation',${id})`;
    return locked;
  }, sql.withTransaction);
  const release = Effect.fn("BaseAccess.release")(function* (
    id: string,
    attemptId: string,
    aborted: boolean,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const [row] =
      yield* sql`UPDATE bottega_base_requests SET state='pending',version=version+1,attempt_id=NULL,attempt=NULL,updated=${now}
      WHERE request_id=${id} AND attempt_id=${attemptId} AND state=${aborted ? "confirming" : "preparing"} RETURNING request_id`;
    if (!row) return yield* new AccessError({ code: "conflict" });
    yield* sql`UPDATE bottega_base_outbox SET delivered=${now} WHERE event_id=${attemptId}`;
  }, sql.withTransaction);
  return {
    sql,
    setup,
    begin,
    project,
    end,
    resolve,
    active,
    create,
    request,
    decide,
    confirm,
    release,
    wake,
  };
});
export class BaseAccessStore extends Context.Service<
  BaseAccessStore,
  Effect.Success<typeof makeStore>
>()("bottega/bottega/baseAccess/BaseAccessStore") {}
export const layer = Layer.effect(BaseAccessStore, makeStore);
