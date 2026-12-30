/**
 * [INPUT]: An authenticated environment RPC, pinned Base identities and private device storage.
 * [OUTPUT]: A protected Base client and a capability-limited built-in view bridge.
 * [POS]: Shared by web, desktop and native hosts. The frame never receives keys or RPC access.
 * [PROTOCOL]: Update this header when making changes.
 */
import { msg } from "gt-i18n";
import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ComposerContextId } from "@t3tools/contracts/composerContext";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import {
  BASE_REFERENCE_LABEL,
  BASE_X_SUMMARY_FIELDS,
  isXBaseCatalog,
  BaseFrameCommand,
  PersonalBaseView,
  type BaseAccessPacket,
  type BaseApprovalCard,
  type BaseCatalog,
  type BaseClientCommand,
  type BaseDecision,
  type BaseFrameInit,
  type BasePage,
  type BasePublicIdentity,
  type BaseQuery,
  type ProjectBaseSelection,
  type BaseScopePreview,
  type BaseViewScope,
  type BaseWriteDraft,
  type BaseWritePreview,
} from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { scopedProjectKey } from "../environment/scoped.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "../state/models.ts";
import { sortThreads, type ThreadSortInput } from "../state/threadSort.ts";
import { rememberBaseDraft } from "./baseDrafts.ts";
export { baseSelectionLabel, baseDraftWarning, inspectBaseDraft } from "./baseDrafts.ts";

type Conversation = Pick<
  EnvironmentThreadShell,
  "id" | "title" | "environmentId" | "projectId" | "archivedAt"
> &
  ThreadSortInput;

export function baseConversationChoices(
  threads: readonly Conversation[],
  projects: readonly Pick<EnvironmentProject, "id" | "environmentId" | "title" | "isScratch">[],
  environments: readonly { environmentId: string; label: string }[],
  search: string,
  labels: { noProject: string; newThread: string },
) {
  const names = new Map(
    projects.map((p) => [
      scopedProjectKey({ environmentId: p.environmentId, projectId: p.id }),
      p.isScratch ? labels.noProject : p.title,
    ]),
  );
  const hosts = new Map(environments.map((e) => [e.environmentId, e.label]));
  const term = search.trim().toLocaleLowerCase();
  const choices = [];
  for (const thread of threads) {
    if (thread.archivedAt) continue;
    const project = names.get(scopedProjectKey(thread));
    const host = hosts.get(thread.environmentId);
    const title = thread.title || labels.newThread;
    if (term && ![title, project, host].some((s) => s?.toLocaleLowerCase().includes(term)))
      continue;
    choices.push({ ...thread, title, project, host });
  }
  return sortThreads(choices, "updated_at");
}

export function baseTableLabel(
  catalog: BaseCatalog,
  table: string,
  resolve: (message: string) => string,
) {
  return isXBaseCatalog(catalog) ? xTableLabel(table, resolve) : table;
}

// Only the X app can keep removal keys in sync with these lists during deletes and clears.
export function canManageAppRows(appId: string | undefined, table: string | null) {
  return appId !== "x-reader" || (table !== "x_likes" && table !== "x_bookmarks");
}

export function xTableLabel(table: string, resolve: (message: string) => string) {
  switch (table) {
    case "x_history":
      return resolve(msg("Posts"));
    case "x_opened":
      return resolve(msg("Opened posts"));
    case "x_bookmarks":
      return resolve(msg("Bookmarks"));
    case "x_likes":
      return resolve(msg("Likes"));
    default:
      return table;
  }
}

function isPostSummary(query: BaseQuery) {
  return (
    query.fields?.length === BASE_X_SUMMARY_FIELDS.length &&
    BASE_X_SUMMARY_FIELDS.every((name) => query.fields?.includes(name))
  );
}

export function describeBasePeriod({
  timeZone,
  current,
}: {
  timeZone: string;
  current: Pick<BaseScopePreview["current"], "days" | "query">;
}) {
  // The query description already contains fixed dates.
  const { days, query } = current;
  if (!days?.length || typeof query.date === "object") return timeZone;
  const first = days[0]!.day,
    last = days.at(-1)!.day;
  return timeZone + " · " + (first === last ? first : first + " – " + last);
}

export function describeBaseQuery(
  query: BaseQuery,
  labels: Record<
    | "today"
    | "yesterday"
    | "last7"
    | "last30"
    | "all"
    | "day"
    | "posts"
    | "count"
    | "sum"
    | "avg"
    | "empty"
    | "notEmpty",
    string
  > & {
    searchIn: (term: string, fields: string) => string;
    countDistinct: (field: string) => string;
    distinctRows: (field: string) => string;
  },
) {
  const { date, aggregate } = query;
  const interval =
    typeof date !== "object"
      ? labels[date ?? "all"]
      : date.start === date.end
        ? date.start
        : date.start + " – " + date.end;
  return [
    interval,
    query.dateField,
    aggregate && query.search && query.fields?.length
      ? labels.searchIn(query.search, query.fields.join(", "))
      : query.search,
    query.filters
      ?.map((f) =>
        f.op === "empty" || f.op === "notEmpty"
          ? [f.field, labels[f.op]].join(" ")
          : [f.field, f.op, String(f.value)].join(" "),
      )
      .join(", "),
    query.sort?.map(({ field, desc }) => field + (desc ? " ↓" : " ↑")).join(", "),
    ...(aggregate
      ? [
          aggregate.group === "@viewed" ? labels.day : aggregate.group,
          ...(aggregate.fn === "count" && query.distinct
            ? [labels.countDistinct(query.distinct)]
            : [labels[aggregate.fn], aggregate.field]),
        ]
      : [
          query.distinct && labels.distinctRows(query.distinct),
          isPostSummary(query) ? labels.posts : query.fields?.join(", "),
        ]),
  ]
    .filter(Boolean)
    .join(" · ");
}

export type BaseEndpoint = {
  identity: BasePublicIdentity;
  profile: string;
  scopes: readonly string[];
  routes: readonly string[];
  call: <T>(command: BaseClientCommand) => Promise<T>;
};
export class BaseProblem extends Schema.TaggedError<BaseProblem>()("BaseProblem", {
  code: Schema.String,
}) {
  override get message() {
    return "Base access failed (" + this.code + ").";
  }
}
export const isBaseProblem = Schema.is(BaseProblem);
export type DeviceStore = {
  exclusive?: <T>(key: string, work: () => Promise<T>) => Promise<T>;
  read: (key: string) => Promise<string | null>;
  write: (key: string, value: string) => Promise<void>;
};
// Native screens share one JS runtime. Browser tabs also acquire an origin-wide lock.
let pendingWrite: Promise<unknown> = Promise.resolve();
export function editDeviceValue<T>(
  store: DeviceStore,
  key: string,
  work: () => Promise<T>,
): Promise<T> {
  if (store.exclusive) return store.exclusive(key, work);
  const edit = pendingWrite.then(work, work);
  pendingWrite = edit.catch(() => {});
  return edit;
}
export type BaseRpc = (input: BaseAccessPacket) => Promise<BaseAccessPacket>;
type Decision = typeof BaseDecision.Type;
type Receipt = { status: "committed" | "cancelled" | "unknown"; count: number; receipt?: string };
export type Binding = { requestId: string; version: number };
export async function decideAccess(
  mini: BaseEndpoint,
  pro: BaseEndpoint,
  card: Pick<BaseApprovalCard, "requestId" | "caller" | "version" | "selectionId">,
  preview: BaseScopePreview,
  duration: "once" | "project",
  scheduled: boolean,
) {
  const d = await mini.call<Decision>({
    op: "start",
    requestId: card.requestId,
    version: card.version,
    pro: pro.identity,
    routes: pro.routes,
    scopeDigest: preview.digest,
    duration,
    scheduled: duration === "project" && scheduled,
  });
  const attempt = { requestId: card.requestId, attemptId: d.attemptId };
  try {
    if (
      d.mini.fingerprint !== mini.identity.fingerprint ||
      d.pro.fingerprint !== pro.identity.fingerprint
    )
      throw new BaseProblem({ code: "invalid" });
    await pro.call({
      op: "prepare",
      decision: d,
      scope: preview.scope,
      asked: card.caller.asked,
      ...(card.selectionId ? { selectionId: card.selectionId } : {}),
      ...(preview.scope.records || preview.scope.query.aggregate
        ? {}
        : { longTerm: preview.persistent.query }),
    });
  } catch (e) {
    await mini.call({ op: "abort", ...attempt }).catch(() => undefined);
    throw e;
  }
  return mini.call<{ state: string }>({ op: "confirm", ...attempt });
}
// The target asks the recipient live. The client carries only opaque, signed packets.
async function relayWriteCheck(
  mini: BaseEndpoint,
  pro: BaseEndpoint,
  operationId: string,
  requestId: string,
) {
  const job = await pro.call<{ id: string; packet: string } | null>({
    op: "collectWrite",
    operationId,
  });
  if (!job) return;
  const packet = await mini.call<string>({
    op: "verifyWrite",
    operationId,
    requestId,
    packet: job.packet,
  });
  await pro.call({ op: "answerWrite", operationId, id: job.id, packet });
}
export async function commitWrite(
  mini: BaseEndpoint,
  pro: BaseEndpoint,
  card: BaseApprovalCard,
  preview: BaseWritePreview,
) {
  const { operationId, digest } = preview;
  if (!operationId || !digest || preview.missing.length) throw new BaseProblem({ code: "review" });
  const { proof } = await mini.call<{ proof: string }>({
    op: "writeIntent",
    requestId: card.requestId,
    version: card.version,
    operationId,
    digest,
    pro: pro.identity,
  });
  let result: Receipt;
  try {
    if (pro.identity.fingerprint !== mini.identity.fingerprint)
      void relayWriteCheck(mini, pro, operationId, card.requestId).catch(() => undefined);
    result = await pro.call<Receipt>({ op: "commit", operationId, proof });
  } catch {
    // Check the original operation and seal it before allowing any new confirmation.
    return reconcileWrite(mini, pro, { ...card, attemptId: operationId });
  }
  return finishWrite(mini, card, operationId, result);
}
async function finishWrite(
  mini: BaseEndpoint,
  card: BaseApprovalCard,
  operationId: string,
  result: Receipt,
) {
  if (!result.receipt) throw new BaseProblem({ code: "unknown" });
  return mini.call<Receipt>({
    op: "finishWrite",
    requestId: card.requestId,
    operationId,
    receipt: result.receipt,
  });
}
export async function reconcileWrite(
  mini: BaseEndpoint,
  pro: BaseEndpoint,
  card: BaseApprovalCard,
) {
  const operationId = card.attemptId;
  if (!operationId) throw new BaseProblem({ code: "invalid" });
  const result = await pro.call<Receipt>({ op: "writeStatus", operationId });
  return finishWrite(
    mini,
    card,
    operationId,
    result.status === "unknown" ? await pro.call<Receipt>({ op: "cancel", operationId }) : result,
  );
}
function personalKey(profile: string, scope: Pick<BaseViewScope, "source" | "tableId">) {
  const { source, tableId } = scope;
  return JSON.stringify([
    "personal-base",
    profile,
    source.environmentId,
    source.sourceId,
    source.generation,
    tableId,
  ]);
}
// A renewed asset URL or a row change does not replace the document. A different
// reader, source, or table definition must start a new, isolated view.
export function baseDocumentKey(endpoint: BaseEndpoint, catalog: BaseCatalog, tableId: string) {
  const table = catalog.tables.find((t) => t.id === tableId);
  if (!table) throw new BaseProblem({ code: "stale" });
  return JSON.stringify([
    endpoint.profile,
    endpoint.identity.fingerprint,
    catalog.source,
    catalog.timeZone,
    table,
  ]);
}

const decodePersonalViews = Schema.decodeUnknownSync(Schema.Array(PersonalBaseView));
const decodeFrame = Schema.decodeUnknownSync(BaseFrameCommand);
export async function saveProjectSelection(
  endpoint: BaseEndpoint,
  projectId: ProjectId,
  selection: ProjectBaseSelection,
) {
  const catalog = await endpoint.call<BaseCatalog>({
    op: "describe",
    target: { kind: "project", projectId },
  });
  const { tableId, records } = selection;
  if (!catalog.tables.some((table) => table.id === tableId))
    throw new BaseProblem({ code: "stale" });
  const { selectionId } = await endpoint.call<{ selectionId: string }>({
    op: "selection",
    scope: { ...selection, source: catalog.source },
  });
  return { endpoint, catalog, tableId, selectionId, count: records?.length ?? 0 };
}
export type SavedBaseSelection = Awaited<ReturnType<typeof saveProjectSelection>>;

export function makeBaseBridge(options: {
  endpoint: BaseEndpoint;
  catalog: BaseCatalog;
  tableId: string;
  store: DeviceStore;
  theme: BaseFrameInit["theme"];
  locale: string;
  query?: BaseQuery | undefined;
  records?: BaseViewScope["records"];
  ask: (selectionId: string, count: number) => Promise<void>;
}) {
  const { endpoint, catalog, tableId, store } = options;
  const table = catalog.tables.find((t) => t.id === tableId);
  if (!table) throw new BaseProblem({ code: "stale" });
  const scope = { source: catalog.source, tableId };
  const key = personalKey(endpoint.profile, scope);
  const list = async () =>
    decodePersonalViews(JSON.parse((await store.read(key)) ?? "[]"), { onExcessProperty: "error" });
  return async (value: unknown) => {
    const cmd = decodeFrame(value, { onExcessProperty: "error" });
    switch (cmd.op) {
      case "init":
        return {
          locale: options.locale,
          theme: options.theme,
          table,
          views: await list(),
          timeZone: catalog.timeZone,
          query: options.query,
        };
      case "page":
        return endpoint.call<BasePage>({
          op: "view",
          scope: {
            ...scope,
            query: cmd.query,
            ...(options.records ? { records: options.records } : {}),
          },
          ...(cmd.cursor ? { cursor: cmd.cursor } : {}),
        });
      case "ask": {
        const { selectionId } = await endpoint.call<{ selectionId: string }>({
          op: "selection",
          scope: {
            ...scope,
            query: cmd.query,
            ...(cmd.records || options.records
              ? { records: (cmd.records ?? options.records)! }
              : {}),
          },
        });
        await options.ask(selectionId, cmd.records?.length ?? options.records?.length ?? 0);
        return { selectionId };
      }
      case "save":
      case "delete": {
        return editDeviceValue(store, key, async () => {
          const views = (await list()).filter(
            (v) => v.id !== (cmd.op === "delete" ? cmd.id : cmd.view.id),
          );
          if (cmd.op === "save") views.push(cmd.view);
          if (views.length > 100 || JSON.stringify(views).length > 500_000)
            throw new BaseProblem({ code: "too_large" });
          await store.write(key, JSON.stringify(views));
          return views;
        });
      }
    }
  };
}
export function frameReply(
  bridge: ReturnType<typeof makeBaseBridge>,
  data: unknown,
  reply: (response: unknown) => void,
) {
  const envelope = data as { type?: unknown; id?: unknown; command?: unknown } | null;
  if (!envelope || envelope.type !== "base-view:request" || !Number.isSafeInteger(envelope.id))
    return;
  const ref = { type: "base-view:reply", id: envelope.id };
  void bridge(envelope.command).then(
    (value) => reply({ ...ref, ok: true, value }),
    (error) =>
      reply({ ...ref, ok: false, code: isBaseProblem(error) ? error.code : "unavailable" }),
  );
}

export type BaseCandidate = {
  id: string;
  environmentId: string;
  label: string;
  target: BaseCatalog["source"]["target"];
  tableId?: string;
  name: string;
};

type NamedSource = Pick<BaseCandidate, "label" | "target"> &
  ({ environmentId: string } | { pro: string });

export function distinguishBaseSources<T extends NamedSource>(
  sources: readonly T[],
  kinds: Record<NamedSource["target"]["kind"], string>,
): readonly T[] {
  if (sources.length < 2) return sources;
  const names = new Map<string, Set<string>>();
  const choices = sources.map((item) => {
    const { label, target } = item;
    const device = "pro" in item ? item.pro : item.environmentId;
    const id = target.kind === "project" ? target.projectId : target.dataId;
    const typed = `${kinds[target.kind]} · ${label}`;
    const short = `${typed} · #${id.slice(-6)}`;
    // Different tables in one dataset already show their own table names.
    const key = JSON.stringify([device, target.kind, id]);
    for (const name of [label, typed, short]) {
      const targets = names.get(name) ?? new Set<string>();
      targets.add(key);
      names.set(name, targets);
    }
    return { item, typed, short, id, device };
  });
  return choices.map(({ item, typed, short, id, device }) => {
    if (names.get(item.label)?.size === 1) return item;
    const label =
      names.get(typed)?.size === 1
        ? typed
        : names.get(short)?.size === 1
          ? short
          : `${typed} · #${device}/${id}`;
    return { ...item, label };
  });
}

export function completedBaseSources<T extends Pick<BaseApprovalCard, "state" | "messageId">>(
  cards: readonly T[],
  messageId: string,
) {
  return cards.filter((c) => c.messageId === messageId && c.state === "complete");
}

export async function listBaseCards(mini: BaseEndpoint, threadId: ThreadId) {
  const cards = new Map<string, BaseApprovalCard>();
  let after: string | undefined;
  for (;;) {
    const page = await mini.call<BaseApprovalCard[]>({
      op: "requests",
      threadId,
      ...(after ? { after } : {}),
    });
    const last = page.at(-1);
    if (last && cards.has(last.requestId)) throw new BaseProblem({ code: "stale" });
    for (const card of page) cards.set(card.requestId, card);
    if (!last?.more) return [...cards.values()];
    after = last.requestId;
  }
}

export type BaseReview = {
  pro: BaseEndpoint;
  catalog: BaseCatalog;
  tableId: string;
  scope: BaseViewScope;
  draft?: BaseWriteDraft;
  preview?: BaseScopePreview;
};
export async function resolveReview(
  card: BaseApprovalCard,
  candidate: BaseCandidate,
  pro: BaseEndpoint,
  mini: BaseEndpoint,
  longTerm?: BaseQuery,
): Promise<BaseReview> {
  const catalog = await pro.call<BaseCatalog>({ op: "describe", target: candidate.target });
  const table = catalog.tables.find((t) =>
    candidate.tableId ? t.id === candidate.tableId : t.name === candidate.name,
  );
  if (
    !table ||
    (card.binding &&
      (card.binding.pro !== pro.identity.id ||
        card.binding.source.sourceId !== catalog.source.sourceId ||
        card.binding.source.generation !== catalog.source.generation ||
        card.binding.tableId !== table.id))
  )
    throw new BaseProblem({ code: "stale" });
  const scope: BaseViewScope =
    card.selectionId && "query" in card.intent
      ? await pro.call({ op: "resolveSelection", selectionId: card.selectionId })
      : {
          source: catalog.source,
          tableId: table.id,
          query: "query" in card.intent ? card.intent.query : {},
        };
  if (
    scope.source.environmentId !== pro.identity.id ||
    scope.source.sourceId !== catalog.source.sourceId ||
    scope.source.generation !== catalog.source.generation ||
    scope.tableId !== table.id
  )
    throw new BaseProblem({ code: "stale" });
  if ("operation" in card.intent) {
    if (card.intent.operation === "update" && !card.binding?.grantId)
      throw new BaseProblem({ code: "stale" });
    if (!mini.scopes.includes("orchestration:operate"))
      return { pro, catalog, tableId: table.id, scope };
    const draft = await mini.call<BaseWriteDraft>({
      op: "writeDetails",
      requestId: card.requestId,
      version: card.version,
    });
    return { pro, catalog, tableId: table.id, scope, draft };
  }
  const preview = await pro.call<BaseScopePreview>({
    op: "preview",
    scope,
    asked: card.caller.asked,
    ...(card.selectionId ? { selectionId: card.selectionId } : {}),
    ...(longTerm ? { longTerm } : {}),
  });
  return { pro, catalog, tableId: table.id, scope, preview };
}
export async function identifySelection(
  card: BaseApprovalCard,
  clients: readonly (() => Promise<BaseEndpoint>)[],
) {
  if (!card.selectionId || "operation" in card.intent) return;
  const id = card.selectionId;
  const matches = await Promise.allSettled(
    clients.map(async (get) =>
      (await get()).call<BaseViewScope>({ op: "resolveSelection", selectionId: id }),
    ),
  );
  const found = matches.flatMap((m) => (m.status === "fulfilled" ? [m.value] : []));
  return found.length === 1 ? found[0] : undefined;
}
export function matchingSources(
  card: BaseApprovalCard,
  choices: readonly BaseCandidate[],
  selection?: BaseViewScope,
) {
  const source = "query" in card.intent ? card.intent.source : card.intent.target;
  if (card.choices.length && !card.binding) return [];
  if (card.selectionId && !selection && "query" in card.intent) return [];
  const pinned = "query" in card.intent && selection ? selection : card.binding;
  return choices.filter((c) => {
    if (pinned) {
      const { target } = pinned.source;
      return (
        pinned.source.environmentId === c.environmentId &&
        pinned.tableId === c.tableId &&
        (target.kind === "appData"
          ? c.target.kind === "appData" && target.dataId === c.target.dataId
          : c.target.kind === "project" && target.projectId === c.target.projectId)
      );
    }
    return (
      c.name.toLowerCase() === source.toLowerCase() ||
      c.label.split(" · ").some((part) => part.toLowerCase() === source.toLowerCase())
    );
  });
}

export async function pickBaseTable(
  mini: BaseEndpoint,
  threadId: ThreadId,
  pro: BaseEndpoint,
  item: BaseCandidate,
) {
  const catalog = await pro.call<BaseCatalog>({ op: "describe", target: item.target });
  const table = catalog.tables.find((t) => t.id === item.tableId);
  if (!table) throw new BaseProblem({ code: "stale" });
  const { selectionId } = await pro.call<{ selectionId: string }>({
    op: "selection",
    scope: { source: catalog.source, tableId: table.id, query: {} },
  });
  return attachBaseSelection(
    mini,
    threadId,
    catalog.source,
    table.id,
    selectionId,
    item.label,
    pro,
  );
}
export async function attachBaseSelection(
  mini: BaseEndpoint,
  threadId: ThreadId,
  source: BaseViewScope["source"],
  tableId: string,
  selectionId: string,
  label: string,
  pro: BaseEndpoint,
  chip?: string,
) {
  const bindings = await mini.call<
    { bindingId: string; source: BaseViewScope["source"]; tableId: string }[]
  >({ op: "bindings", threadId });
  const matching = bindings.find(
    (b) =>
      b.source.environmentId === source.environmentId &&
      b.source.sourceId === source.sourceId &&
      b.source.generation === source.generation &&
      b.tableId === tableId,
  );
  const { ref } = await mini.call<{ ref: string }>({
    op: "attach",
    selectionId,
    threadId,
    ...(matching ? { bindingId: matching.bindingId } : {}),
  });
  rememberBaseDraft(ref, label, { threadId, selectionId, pro, mini }, chip);
  return {
    kind: "base-selection" as const,
    contextId: ComposerContextId.make(ref),
    label: BASE_REFERENCE_LABEL,
  };
}
export async function referenceSelection(...args: Parameters<typeof attachBaseSelection>) {
  return formatComposerContextReference(await attachBaseSelection(...args));
}
