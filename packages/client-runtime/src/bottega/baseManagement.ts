/**
 * [INPUT]: Trusted source session, authenticated project endpoints and private client storage.
 * [OUTPUT]: Explicit project grants and persistent, account-scoped revocation retries.
 * [POS]: Shared management operations for native, browser and desktop Base clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as Schedule from "effect/Schedule";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Option from "effect/Option";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { BASE_X_SUMMARY_FIELDS } from "@t3tools/contracts/bottega";
import type {
  AppDataId,
  AppDataSummary,
  ProjectDbTablesResult,
  ProjectDbQueryResult,
  ProjectDbExecResult,
  ProjectDbPreviewRetentionResult,
  ProjectDbApplyRetentionResult,
  BaseClientCommand,
  BaseApprovalCard,
  BaseCatalog,
  BaseGrantInfo,
  BaseQuery,
  BaseScopePreview,
} from "@t3tools/contracts/bottega";
import {
  BaseProblem,
  isBaseProblem,
  editDeviceValue,
  decideAccess,
  type BaseEndpoint,
  type DeviceStore,
} from "./baseAccess.ts";
export type Destination = {
  mini: BaseEndpoint;
  projectId: ProjectId;
  title: string;
  label: string;
};
export function destinationKey({ mini, projectId }: Destination) {
  return JSON.stringify([mini.identity.id, mini.identity.fingerprint, mini.profile, projectId]);
}
export function needsGrantRefresh(error: unknown) {
  return isBaseProblem(error) && (error.code === "stale" || error.code === "review");
}
export async function destinations(
  endpoints: readonly { label: string; open: () => Promise<BaseEndpoint> }[],
) {
  const groups = await Promise.allSettled(
    endpoints.map(async ({ open, label }) => {
      const mini = await open();
      if (!mini.scopes.includes(AuthOrchestrationOperateScope)) return [];
      const projects = await mini.call<{ projectId: ProjectId; title: string }[]>({
        op: "destinations",
      });
      return projects.map((p) => ({ ...p, mini, label }));
    }),
  );
  return groups.flatMap((g) => (g.status === "fulfilled" ? g.value : [])) satisfies Destination[];
}
export async function authorizeProject(
  pro: BaseEndpoint,
  destination: Destination,
  catalog: BaseCatalog,
  tableId: string,
  range: Pick<BaseQuery, "date">,
  scheduled: boolean,
) {
  const { mini, projectId } = destination;
  const { target } = catalog.source;
  if (
    !pro.scopes.includes(AuthAccessWriteScope) ||
    !mini.scopes.includes(AuthOrchestrationOperateScope) ||
    (mini.identity.id === pro.identity.id &&
      target.kind === "project" &&
      target.projectId === projectId)
  )
    throw new BaseProblem({ code: "denied" });
  const table = catalog.tables.find((t) => t.id === tableId);
  if (!table || catalog.source.environmentId !== pro.identity.id)
    throw new BaseProblem({ code: "stale" });
  const columns = new Map(table.fields.map((f) => [f.name, f.id]));
  const fields = table.events ? BASE_X_SUMMARY_FIELDS : [...columns.keys()];
  if (!fields.length || fields.some((name) => !columns.has(name)))
    throw new BaseProblem({ code: "stale" });
  const period = table.events ? { date: range.date ?? "today" } : {};
  const query = { ...period, fields };
  const card = await mini.call<
    Pick<BaseApprovalCard, "requestId" | "caller" | "version" | "selectionId">
  >({ op: "setup", projectId, query });
  const preview = await pro.call<BaseScopePreview>({
    op: "preview",
    scope: { source: catalog.source, tableId, query },
    // Compare the source's current defaults with the displayed list. Only an exact
    // match may proceed to prepare, which sends both field lists explicitly.
    longTerm: period,
    asked: card.caller.asked,
  });
  for (const plan of [preview.current, preview.persistent]) {
    if (
      plan.tableId !== tableId ||
      plan.tableVersion !== table.version ||
      Object.keys(plan.fields).length !== fields.length ||
      plan.query.fields?.length !== fields.length ||
      fields.some(
        (name) => !plan.query.fields?.includes(name) || plan.fields[name] !== columns.get(name),
      )
    )
      throw new BaseProblem({ code: "stale" });
  }
  const receipt = await decideAccess(mini, pro, card, preview, "project", scheduled);
  if (receipt.state !== "approved") throw new BaseProblem({ code: "unavailable" });
}

type Revocation = {
  pro: string;
  profile: string;
  mini: string;
  miniProfile?: string;
  suspended?: boolean;
  grantId: string;
  version: number;
};
type Open = (id: string) => Promise<BaseEndpoint>;
const queueKey = "base-revocations";
const read = async (store: DeviceStore): Promise<Revocation[]> =>
  JSON.parse((await store.read(queueKey)) ?? "[]");
function edit(store: DeviceStore, update: (rows: Revocation[]) => Revocation[]) {
  return editDeviceValue(store, queueKey, async () =>
    store.write(queueKey, JSON.stringify(update(await read(store)))),
  );
}
async function suspend(store: DeviceStore, record: Revocation, open: Open) {
  if (record.suspended) return;
  const { mini, miniProfile, pro, grantId, version } = record;
  if (!miniProfile) throw new BaseProblem({ code: "offline" });
  const endpoint = await open(mini);
  if (endpoint.profile !== miniProfile || endpoint.identity.id !== mini)
    throw new BaseProblem({ code: "identity" });
  const receipt = await endpoint.call<{ suspended: boolean }>({
    op: "suspend",
    grantId,
    version,
    pro,
  });
  if (!receipt.suspended) throw new BaseProblem({ code: "denied" });
  await edit(store, (items) =>
    items.map((i) =>
      i.pro === pro &&
      i.profile === record.profile &&
      i.grantId === grantId &&
      i.version === version
        ? { ...i, suspended: true }
        : i,
    ),
  );
}
async function dispatch(store: DeviceStore, record: Revocation, open: Open) {
  const { pro, profile, grantId, version } = record;
  const [source, recipient] = await Promise.allSettled([
    (async () => {
      const endpoint = await open(pro);
      if (endpoint.profile !== profile || endpoint.identity.id !== pro)
        throw new BaseProblem({ code: "identity" });
      const receipt = await endpoint.call<{ revoked: boolean }>({ op: "revoke", grantId, version });
      if (!receipt.revoked) throw new BaseProblem({ code: "denied" });
      await edit(store, (items) =>
        items.filter(
          (i) =>
            i.pro !== pro ||
            i.grantId !== grantId ||
            i.version !== version ||
            i.profile !== profile,
        ),
      );
    })(),
    suspend(store, record, open),
  ]);
  return source.status === "fulfilled"
    ? "revoked"
    : recipient.status === "fulfilled"
      ? "pending"
      : "offline";
}
export async function revokeGrant(
  store: DeviceStore,
  endpoint: BaseEndpoint,
  g: BaseGrantInfo,
  miniProfile: string | undefined,
  open: Open,
) {
  const pro = endpoint.identity.id;
  miniProfile = g.miniProfile ?? miniProfile;
  const entry: Revocation = {
    pro,
    profile: endpoint.profile,
    grantId: g.grantId,
    version: g.version,
    mini: g.mini,
    ...(miniProfile ? { miniProfile } : {}),
  };
  await edit(store, (items) => [
    ...items.filter(
      (i) => i.pro !== pro || i.grantId !== g.grantId || i.profile !== endpoint.profile,
    ),
    entry,
  ]);
  return dispatch(store, entry, open);
}
export async function syncRevocations(store: DeviceStore, environmentId: string, open: Open) {
  const entries = (await read(store)).filter(
    (e) => e.pro === environmentId || (!e.suspended && e.mini === environmentId),
  );
  const endpoint = await open(environmentId).catch(() => undefined);
  if (endpoint?.identity.id !== environmentId) return;
  const connected: Open = (id) => (id === environmentId ? Promise.resolve(endpoint) : open(id));
  for (const entry of entries) {
    if (entry.pro === environmentId && entry.profile === endpoint.profile)
      await dispatch(store, entry, connected);
    else if (entry.mini === environmentId && entry.miniProfile === endpoint.profile)
      await suspend(store, entry, connected).catch(() => {});
  }
  if (endpoint.scopes.includes(AuthOrchestrationOperateScope)) {
    // Reconnect both endpoints through their existing authenticated sessions.
    // Only the two hosts can read and authenticate a route announcement.
    const offers = await endpoint
      .call<{ peer: string; packet: string }[]>({ op: "routeOffers" })
      .catch(() => []);
    await Promise.allSettled(
      offers.map(async ({ peer, packet }) => {
        const other = await connected(peer);
        if (other.identity.id === peer) await other.call({ op: "refreshRoutes", packet });
      }),
    );
  }
}
export async function pendingRevocations(store: DeviceStore, endpoint: BaseEndpoint) {
  return (await read(store))
    .filter((r) => r.pro === endpoint.identity.id && r.profile === endpoint.profile)
    .map((r) => r.grantId);
}

type ManagementInput<A extends "query" | "exec" | "preview" | "apply"> = Extract<
  BaseClientCommand,
  { action: A }
>["input"];
export function managementStatus(result: AsyncResult.AsyncResult<AppDataSummary | null, unknown>) {
  if (AsyncResult.isSuccess(result)) return result.value === null ? "retrying" : "ready";
  if (!AsyncResult.isFailure(result) || result.waiting) return "loading";
  const problem = Option.getOrUndefined(AsyncResult.error(result));
  return isBaseProblem(problem) && problem.code === "missing" ? "missing" : "failed";
}

export function appDataManagement(open: (environmentId: EnvironmentId) => Promise<BaseEndpoint>) {
  const send = async <T>(environmentId: EnvironmentId, cmd: BaseClientCommand) =>
    (await open(environmentId)).call<T>(cmd);
  type Read = Extract<BaseClientCommand, { op: "manageRead" }>;
  const transient = ({ code }: BaseProblem) => code === "offline" || code === "unavailable";
  const read = <T>(id: EnvironmentId, cmd: Read) =>
    Effect.tryPromise({
      try: () => send<T>(id, cmd),
      catch: (error) => (isBaseProblem(error) ? error : new BaseProblem({ code: "offline" })),
    });
  // An unchanged summary cannot trigger another table or row read.
  const load = <T>(id: EnvironmentId, cmd: Read, signal: AbortSignal) =>
    Effect.runPromise(
      read<T>(id, cmd).pipe(
        Effect.retry({ while: transient, times: 3, schedule: Schedule.spaced("5 seconds") }),
      ),
      { signal },
    );
  const summaries = Atom.family((environmentId: EnvironmentId) =>
    Atom.family((dataId: AppDataId) =>
      Atom.make(
        Stream.fromEffect(
          read<AppDataSummary>(environmentId, {
            op: "manageRead",
            action: "summary",
            input: { dataId },
          }).pipe(
            // Emit a gap so recovery is visible even if the data version has not changed.
            Effect.catchIf(transient, () => Effect.succeed(null)),
          ),
        ).pipe(
          Stream.repeat(Schedule.spaced("5 seconds")),
          Stream.changesWith(
            (a, b) =>
              a === b ||
              (a !== null &&
                b !== null &&
                a.dataVersion === b.dataVersion &&
                a.schemaVersion === b.schemaVersion &&
                a.sizeBytes === b.sizeBytes &&
                a.authorizedProjectCount === b.authorizedProjectCount),
          ),
        ),
      ),
    ),
  );
  return {
    summaryAtom: (environmentId: EnvironmentId, dataId: AppDataId) =>
      summaries(environmentId)(dataId),
    loadTables: (id: EnvironmentId, dataId: AppDataId, signal: AbortSignal) =>
      load<ProjectDbTablesResult>(
        id,
        { op: "manageRead", action: "tables", input: { dataId } },
        signal,
      ),
    queryRows: (id: EnvironmentId, input: ManagementInput<"query">, signal: AbortSignal) =>
      load<ProjectDbQueryResult>(id, { op: "manageRead", action: "query", input }, signal),
    execSql: (id: EnvironmentId, input: ManagementInput<"exec">) =>
      send<ProjectDbExecResult>(id, { op: "manageWrite", action: "exec", input }),
    previewRetentionPolicy: (id: EnvironmentId, input: ManagementInput<"preview">) =>
      send<ProjectDbPreviewRetentionResult>(id, { op: "manageRead", action: "preview", input }),
    applyRetentionPolicy: (id: EnvironmentId, input: ManagementInput<"apply">) =>
      send<ProjectDbApplyRetentionResult>(id, { op: "manageWrite", action: "apply", input }),
    deleteDataset: async (id: EnvironmentId, dataId: AppDataId) => {
      await send(id, { op: "manageWrite", action: "delete", input: { dataId } });
    },
  };
}
