/**
 * [INPUT]: Host source registry, App and project services, user selections and calendar rules.
 * [OUTPUT]: Generation-bound catalogs, immutable selections and constrained worker plans.
 * [POS]: Every viewer, grant, query and write resolves the same physical source.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { encode, authenticate } from "./codec.ts";
import {
  BaseViewScope,
  isXBaseCatalog,
  type BaseClientCommand,
  type BaseSourceRef,
  type BaseTarget,
} from "@t3tools/contracts/bottega";
import { baseDigest } from "@t3tools/shared/bottega/baseEnvelope";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as AppData from "../appData/AppDataService.ts";
import * as Projects from "../../projectDb/ProjectDb.ts";
import type { SourceInput, SourcePlan } from "../../projectDb/worker/BaseSource.ts";
import { AccessError, BaseAccessStore, answerMs, dayMs } from "./BaseAccessStore.ts";
import { resolvePlan } from "./scope.ts";

export type Preview = Effect.Success<
  ReturnType<Effect.Success<ReturnType<typeof makeSources>>["preview"]>
>;
export type Command<Op extends BaseClientCommand["op"]> = Extract<BaseClientCommand, { op: Op }>;
export const digest = Effect.fn("BaseAccess.digest")((data: unknown) =>
  authenticate(() => baseDigest(data)),
);
const decodeScope = Schema.decodeUnknownEffect(Schema.fromJsonString(BaseViewScope));
export const makeSources = Effect.fn("BaseAccess.sources")(function* (environmentId: string) {
  const apps = yield* AppData.AppDataService;
  const projects = yield* Projects.ProjectDb;
  const store = yield* BaseAccessStore;
  const { sql } = store;
  const run = Effect.fn("BaseSource.run")(function* (
    target: BaseTarget,
    input: Omit<SourceInput, "app" | "x" | "now">,
  ) {
    const request = {
      ...input,
      now: yield* Clock.currentTimeMillis,
      app: target.kind === "appData",
      x: false,
    };
    return yield* target.kind === "appData"
      ? apps.accessBase(target.dataId, request)
      : projects.accessBase(target.projectId, request);
  });
  const describe = Effect.fn("BaseSource.describe")(function* (target: BaseTarget) {
    const result = yield* run(target, { action: "catalog" });
    const key = target.kind === "appData" ? target.dataId : target.projectId;
    const project = target.kind === "project" ? yield* store.project(target.projectId) : undefined;
    const instance = encode([environmentId, result.instance, project?.generation]);
    const source = yield* sql.withTransaction(
      Effect.gen(function* () {
        const [current] = yield* sql<{
          instance: string;
          source_id: string;
          generation: number;
        }>`SELECT instance,source_id,generation FROM bottega_base_sources WHERE kind=${target.kind} AND target=${key} ORDER BY generation DESC LIMIT 1`;
        if (current && current.instance === instance)
          return {
            environmentId,
            sourceId: current.source_id,
            generation: current.generation,
            target,
          };
        if (current)
          yield* sql`UPDATE bottega_base_sources SET retired=1 WHERE source_id=${current.source_id}`;
        const sourceId = SecureRandom.uuidV4Unsafe(),
          generation = (current?.generation ?? 0) + 1;
        yield* sql`INSERT INTO bottega_base_sources(source_id,kind,target,instance,generation) VALUES(${sourceId},${target.kind},${key},${instance},${generation})`;
        return { environmentId, sourceId, generation, target };
      }),
    );
    const label =
      project?.title ??
      (yield* sql<{
        name: string;
      }>`SELECT name FROM bottega_app_data WHERE data_id=${key} AND status='active'`)[0]?.name;
    if (!label) return yield* new AccessError({ code: "ended" });
    return {
      source,
      label,
      tables: result.tables,
      timeZone: result.timeZone,
      keepDays: result.keepDays,
      snapshot: result.snapshot,
    };
  });
  const verify = Effect.fn("BaseSource.verify")(function* (source: BaseSourceRef) {
    if (source.environmentId !== environmentId) return yield* new AccessError({ code: "invalid" });
    const meta = yield* describe(source.target);
    if (meta.source.sourceId !== source.sourceId || meta.source.generation !== source.generation)
      return yield* new AccessError({ code: "stale" });
    return meta;
  });
  const plan = Effect.fn("BaseSource.plan")(function* (
    scope: BaseViewScope,
    asked: number,
    viewer = false,
  ) {
    const meta = yield* verify(scope.source);
    const table = meta.tables.find((t) => t.id === scope.tableId);
    if (!table) return yield* new AccessError({ code: "stale" });
    const now = yield* Clock.currentTimeMillis;
    const resolved = yield* Effect.try({
      try: () => resolvePlan(meta, table, scope.query, asked, now, scope.records, viewer),
      catch: () => new AccessError({ code: "review" }),
    });
    return { plan: resolved, meta, table };
  });
  const selection = Effect.fn("BaseSource.selection")(function* (selectionId: string) {
    const now = yield* Clock.currentTimeMillis;
    const [row] = yield* sql<{
      scope: string;
    }>`UPDATE bottega_base_selections SET expires=max(expires,${now + dayMs + answerMs})
    WHERE selection_id=${selectionId} AND expires>${now} RETURNING scope`;
    if (!row) return yield* new AccessError({ code: "expired" });
    return yield* decodeScope(row.scope);
  });
  const save = Effect.fn("BaseSource.save")(function* (scope: BaseViewScope, session: string) {
    const now = yield* Clock.currentTimeMillis;
    const checked = yield* plan(scope, now, true);
    if (scope.records) {
      const page = yield* run(scope.source.target, {
        action: "query",
        plan: checked.plan,
        limit: 500,
      });
      if (page.keys.length !== scope.records.length)
        return yield* new AccessError({ code: "stale" });
    }
    const selectionId = SecureRandom.uuidV4Unsafe();
    yield* sql`DELETE FROM bottega_base_selections WHERE expires<=${now}`;
    yield* sql`INSERT INTO bottega_base_selections VALUES(${selectionId},${scope.source.sourceId},${session},${encode(scope)},${now + dayMs + answerMs})`;
    return { selectionId };
  });
  const preview = Effect.fn("BaseSource.preview")(function* (
    input: Pick<Command<"preview">, "scope" | "asked" | "longTerm" | "selectionId">,
  ) {
    const scope = input.selectionId ? yield* selection(input.selectionId) : input.scope;
    if (
      scope.tableId !== input.scope.tableId ||
      scope.source.sourceId !== input.scope.source.sourceId
    )
      return yield* new AccessError({ code: "invalid" });
    const { plan: current, table, meta } = yield* plan(scope, input.asked);
    if ((current.records || current.query.aggregate) && input.longTerm)
      return yield* new AccessError({ code: "denied" });
    const persistent = input.longTerm
      ? (yield* plan({ ...scope, query: input.longTerm }, input.asked)).plan
      : current;
    const details = {
      ...(input.selectionId ? { selectionId: input.selectionId } : {}),
      scope,
      current,
      persistent,
      label: meta.label,
      table: table.name,
      ...(isXBaseCatalog(meta) ? { xTable: true as const } : {}),
      timeZone: meta.timeZone,
      asked: input.asked,
    };
    return { ...details, digest: yield* digest(details) };
  });
  const query = Effect.fn("BaseSource.query")(function* (
    source: BaseSourceRef,
    p: SourcePlan,
    cursor?: SourceInput["cursor"],
    limit = 100,
  ) {
    const {
      rows,
      keys,
      more,
      snapshot,
      cursor: next,
    } = yield* run(source.target, {
      action: "query",
      plan: p,
      ...(cursor ? { cursor } : {}),
      limit: p.query.aggregate ? 500 : limit,
    });
    return {
      rows,
      keys,
      snapshot,
      complete: !more && !p.days?.some((d) => !d.available),
      ...(next ? { cursor: next } : {}),
    };
  });
  return { run, describe, verify, plan, preview, query, save, selection };
});
