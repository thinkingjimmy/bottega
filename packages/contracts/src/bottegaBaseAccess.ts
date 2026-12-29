/**
 * [INPUT]: Host-resolved identities, constrained table queries, cards and client commands.
 * [OUTPUT]: Base access v1 wire vocabulary. Only authenticated client management commands can carry SQL.
 * [POS]: Common contract for Space, built-in Base and the cross-source MCP tools.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import {
  AppDataId,
  ProjectDbPreviewRetentionOptions,
  ProjectDbApplyRetentionOptions,
} from "./bottegaAppData.ts";

const id = TrimmedNonEmptyString.check(Schema.isMaxLength(256));
const text = Schema.String.check(Schema.isMaxLength(16_384));
export const BaseCell = Schema.Union([
  Schema.Null,
  Schema.Number.check(Schema.isFinite()),
  Schema.Boolean,
  text,
]);
const list = <S extends Schema.Top>(item: S, n: number) =>
  Schema.Array(item).check(Schema.isMaxLength(n));
export const BaseTarget = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("appData"), dataId: AppDataId }),
  Schema.Struct({ kind: Schema.Literal("project"), projectId: ProjectId }),
]);
export type BaseTarget = typeof BaseTarget.Type;
export const BaseSourceRef = Schema.Struct({
  environmentId: id,
  sourceId: id,
  generation: Schema.Int,
  target: BaseTarget,
});
export type BaseSourceRef = typeof BaseSourceRef.Type;
const range = Schema.Union([
  Schema.Literals(["today", "yesterday", "last7", "last30", "all"]),
  Schema.Struct({ start: id, end: id }),
]);
const filter = Schema.Struct({
  field: id,
  op: Schema.Literals([
    "eq",
    "ne",
    "gt",
    "gte",
    "lt",
    "lte",
    "contains",
    "isNull",
    "empty",
    "notEmpty",
  ]),
  value: BaseCell,
});
const aggregate = Schema.Struct({
  group: id,
  fn: Schema.Literals(["count", "sum", "avg"]),
  field: Schema.optionalKey(id),
});
export const BaseQuery = Schema.Struct({
  fields: Schema.optionalKey(list(id, 96)),
  filters: Schema.optionalKey(list(filter, 24)),
  date: Schema.optionalKey(range),
  dateField: Schema.optionalKey(id),
  search: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  sort: Schema.optionalKey(list(Schema.Struct({ field: id, desc: Schema.Boolean }), 8)),
  distinct: Schema.optionalKey(id),
  aggregate: Schema.optionalKey(aggregate),
});
export type BaseQuery = typeof BaseQuery.Type;
export const BaseIntent = Schema.Struct({
  source: id,
  purpose: TrimmedNonEmptyString.check(Schema.isMaxLength(640)),
  bindingId: Schema.optionalKey(id),
  query: BaseQuery,
});
export type BaseIntent = typeof BaseIntent.Type;
export const BaseWriteDraft = Schema.Struct({
  operation: Schema.Literals(["insert", "update"]),
  target: id,
  requestId: Schema.optionalKey(id),
  rows: list(
    Schema.Struct({ record: Schema.optionalKey(id), values: Schema.Record(id, BaseCell) }),
    100,
  ).check(Schema.isMinLength(1)),
});
export type BaseWriteDraft = typeof BaseWriteDraft.Type;
export const BaseAccessTools = {
  request: "bottega_base_request",
  read: "bottega_base_read",
  propose: "bottega_base_propose_write",
} as const;
export const BaseTaskRef = id;
export const BaseRecordKey = Schema.Struct({
  key: Schema.String.check(Schema.isMaxLength(4096)),
  revision: Schema.Int,
});
export type BaseRecordKey = typeof BaseRecordKey.Type;
export const BaseViewScope = Schema.Struct({
  source: BaseSourceRef,
  tableId: id,
  query: BaseQuery,
  records: Schema.optionalKey(list(BaseRecordKey, 500).check(Schema.isMinLength(1))),
});
export type BaseViewScope = typeof BaseViewScope.Type;
export const BasePageCursor = Schema.Struct({
  version: id,
  offset: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000 })),
  digest: id,
});
export type BasePageCursor = typeof BasePageCursor.Type;
export const BaseTaskCaller = Schema.Struct({
  environmentId: id,
  projectId: ProjectId,
  generation: id,
  threadId: ThreadId,
  taskId: id,
  origin: Schema.Literals(["user", "scheduled", "derived", "setup"]),
  asked: Schema.Int,
  scratch: Schema.Boolean,
});
export type BaseTaskCaller = typeof BaseTaskCaller.Type;
export const BaseWireEnvelope = Schema.String.check(Schema.isMaxLength(2_000_000));
export const BASE_X_SUMMARY_FIELDS = [
  "author_name",
  "handle",
  "body",
  "is_partial",
  "quote_handle",
  "quote_body",
  "quote_url",
  "repost_context",
  "url",
] as const;
export const BASE_ACCESS_PROTOCOL = "baseAccess.v1";
export const BaseAccessPacket = Schema.Struct({
  version: Schema.Literal(1),
  packet: BaseWireEnvelope,
});
export type BaseAccessPacket = typeof BaseAccessPacket.Type;

const point = Schema.Struct({
  kty: Schema.Literal("EC"),
  crv: Schema.Literal("P-256"),
  x: id,
  y: id,
});
export const BASE_REFERENCE_LABEL = "Base";
export const BasePublicIdentity = Schema.Struct({
  id,
  fingerprint: id,
  keys: Schema.Struct({ signing: point, encryption: point }),
});
export type BasePublicIdentity = typeof BasePublicIdentity.Type;
export const BaseDecision = Schema.Struct({
  requestId: id,
  attemptId: id,
  caller: BaseTaskCaller,
  mini: BasePublicIdentity,
  pro: BasePublicIdentity,
  routes: list(id, 8),
  returnRoutes: Schema.optionalKey(list(id, 8)),
  miniProfile: Schema.optionalKey(id),
  bound: Schema.optionalKey(Schema.Struct({ sourceId: id, generation: Schema.Int, tableId: id })),
  scopeDigest: id,
  expires: Schema.Int,
  duration: Schema.Literals(["once", "project"]),
  scheduled: Schema.Boolean,
  challenge: id,
});
const requestVersion = { requestId: id, version: Schema.Int };
const approval = {
  scope: BaseViewScope,
  asked: Schema.Int,
  longTerm: Schema.optionalKey(BaseQuery),
  selectionId: Schema.optionalKey(id),
};
const grant = { grantId: id, version: Schema.Int };
const managementSql = {
  dataId: AppDataId,
  sql: Schema.String,
  params: Schema.Array(Schema.Union([Schema.String, Schema.Number, Schema.Boolean, Schema.Null])),
};
export const BaseClientCommand = Schema.Union([
  Schema.Struct({
    op: Schema.Literal("manageRead"),
    action: Schema.Literals(["summary", "tables"]),
    input: Schema.Struct({ dataId: AppDataId }),
  }),
  Schema.Struct({
    op: Schema.Literal("manageRead"),
    action: Schema.Literal("query"),
    input: Schema.Struct({
      ...managementSql,
      limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
      offset: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    }),
  }),
  Schema.Struct({
    op: Schema.Literal("manageRead"),
    action: Schema.Literal("preview"),
    input: Schema.Struct({ dataId: AppDataId, ...ProjectDbPreviewRetentionOptions.fields }),
  }),
  Schema.Struct({
    op: Schema.Literal("manageWrite"),
    action: Schema.Literal("exec"),
    input: Schema.Struct({
      ...managementSql,
      source: Schema.Literal("user"),
      expectedChanges: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
    }),
  }),
  Schema.Struct({
    op: Schema.Literal("manageWrite"),
    action: Schema.Literal("apply"),
    input: Schema.Struct({
      dataId: AppDataId,
      ...ProjectDbApplyRetentionOptions.fields,
      source: Schema.Literal("user"),
    }),
  }),
  Schema.Struct({
    op: Schema.Literal("manageWrite"),
    action: Schema.Literal("delete"),
    input: Schema.Struct({ dataId: AppDataId }),
  }),
  Schema.Struct({
    op: Schema.Literal("attach"),
    threadId: ThreadId,
    selectionId: id,
    bindingId: Schema.optionalKey(id),
  }),
  Schema.Struct({ op: Schema.Literal("destinations") }),
  Schema.Struct({ op: Schema.Literal("setup"), projectId: ProjectId, query: BaseQuery }),
  Schema.Struct({
    op: Schema.Literal("renewReference"),
    ref: id,
    threadId: ThreadId,
    selectionId: id,
  }),
  Schema.Struct({ op: Schema.Literal("bindings"), threadId: ThreadId }),
  Schema.Struct({ op: Schema.Literal("connect"), code: Schema.optionalKey(id) }),
  Schema.Struct({ op: Schema.Literal("deviceCode") }),
  Schema.Struct({ op: Schema.Literal("routeOffers") }),
  Schema.Struct({ op: Schema.Literal("refreshRoutes"), packet: BaseWireEnvelope }),
  Schema.Struct({
    op: Schema.Literal("openBaseView"),
    source: BaseSourceRef,
    tableId: id,
    embedOrigin: Schema.optionalKey(id),
  }),
  Schema.Struct({ op: Schema.Literal("describe"), target: BaseTarget }),
  Schema.Struct({
    op: Schema.Literal("view"),
    scope: BaseViewScope,
    cursor: Schema.optionalKey(BasePageCursor),
    limit: Schema.optionalKey(Schema.Int),
  }),
  Schema.Struct({ op: Schema.Literal("selection"), scope: BaseViewScope }),
  Schema.Struct({ op: Schema.Literal("resolveSelection"), selectionId: id }),
  Schema.Struct({ op: Schema.Literal("writeDetails"), ...requestVersion }),
  Schema.Struct({
    op: Schema.Literal("requests"),
    threadId: ThreadId,
    after: Schema.optionalKey(id),
  }),
  Schema.Struct({ op: Schema.Literal("reject"), ...requestVersion }),
  Schema.Struct({ op: Schema.Literal("retry"), ...requestVersion }),
  Schema.Struct({ op: Schema.Literal("preview"), ...approval }),
  Schema.Struct({
    op: Schema.Literal("start"),
    ...requestVersion,
    pro: BasePublicIdentity,
    routes: list(id, 8),
    scopeDigest: id,
    duration: Schema.Literals(["once", "project"]),
    scheduled: Schema.Boolean,
  }),
  Schema.Struct({ op: Schema.Literal("prepare"), decision: BaseDecision, ...approval }),
  Schema.Struct({ op: Schema.Literal("confirm"), requestId: id, attemptId: id }),
  Schema.Struct({ op: Schema.Literal("abort"), requestId: id, attemptId: id }),
  Schema.Struct({
    op: Schema.Literal("grants"),
    review: Schema.optionalKey(Schema.Literal(true)),
    source: BaseSourceRef,
    tableId: Schema.optionalKey(id),
  }),
  Schema.Struct({ op: Schema.Literal("revoke"), ...grant }),
  Schema.Struct({ op: Schema.Literal("suspend"), ...grant, pro: id }),
  Schema.Struct({ op: Schema.Literal("choose"), ...requestVersion, bindingId: id }),
  Schema.Struct({
    op: Schema.Literal("writePreview"),
    scope: BaseViewScope,
    draft: BaseWriteDraft,
    caller: BaseTaskCaller,
    mini: BasePublicIdentity,
    ...requestVersion,
    grantId: Schema.optionalKey(id),
    mapping: Schema.Record(id, id),
    defaults: Schema.Record(id, BaseCell),
  }),
  Schema.Struct({
    op: Schema.Literal("writeIntent"),
    ...requestVersion,
    operationId: id,
    digest: id,
    pro: BasePublicIdentity,
  }),
  Schema.Struct({
    op: Schema.Literal("finishWrite"),
    requestId: id,
    operationId: id,
    receipt: BaseWireEnvelope,
  }),
  Schema.Struct({ op: Schema.Literal("collectWrite"), operationId: id }),
  Schema.Struct({
    op: Schema.Literal("verifyWrite"),
    operationId: id,
    requestId: id,
    packet: BaseWireEnvelope,
  }),
  Schema.Struct({
    op: Schema.Literal("answerWrite"),
    operationId: id,
    id,
    packet: BaseWireEnvelope,
  }),
  Schema.Struct({ op: Schema.Literal("commit"), operationId: id, proof: BaseWireEnvelope }),
  Schema.Struct({ op: Schema.Literal("cancel"), operationId: id }),
  Schema.Struct({ op: Schema.Literal("writeStatus"), operationId: id }),
]);
export type BaseClientCommand = typeof BaseClientCommand.Type;
export const BaseRouteControl = Schema.Union([
  Schema.Struct({ op: Schema.Literal("collect"), channel: id }),
  Schema.Struct({ op: Schema.Literal("deliver"), channel: id, id, packet: BaseWireEnvelope }),
  Schema.Struct({ op: Schema.Literal("retire"), channel: id, ...grant }),
]);
export const BasePeerCommand = Schema.Union([
  Schema.Struct({
    op: Schema.Literals(["activate", "resolveAttempt"]),
    attemptId: id,
    requestId: id,
    challenge: id,
    scopeDigest: id,
  }),
  Schema.Struct({ op: Schema.Literal("close"), ...grant, taskId: id }),
  Schema.Struct({ op: Schema.Literal("status"), ...grant, caller: BaseTaskCaller }),
  Schema.Struct({
    op: Schema.Literal("query"),
    ...grant,
    caller: BaseTaskCaller,
    requestId: id,
    query: BaseQuery,
    selectionId: Schema.optionalKey(id),
    cursor: Schema.optionalKey(BasePageCursor),
  }),
]);
export type BasePeerCommand = typeof BasePeerCommand.Type;

export type BaseColumn = {
  readonly name: string;
  readonly label: string;
  readonly id: string;
  readonly key: number;
  readonly type: string;
  readonly required: boolean;
  readonly writable: boolean;
  readonly automatic: boolean;
};
export type BaseCatalogTable = {
  readonly id: string;
  readonly version: string;
  readonly events: boolean;
  readonly name: string;
  readonly editable: boolean;
  readonly fields: readonly BaseColumn[];
};
export type BaseCatalog = {
  readonly source: BaseSourceRef;
  readonly label: string;
  readonly timeZone: string;
  readonly tables: readonly BaseCatalogTable[];
  readonly snapshot: string;
  readonly keepDays: number | null;
};
// Only the source can mark a verified X history table as event-backed.
export function isXBaseCatalog(catalog: BaseCatalog) {
  return (
    catalog.source.target.kind === "appData" &&
    catalog.tables.some((t) => t.events && t.name === "x_history")
  );
}
export type BaseValues = Readonly<Record<string, typeof BaseCell.Type>>;
export type BasePage = {
  snapshot: string;
  rows: readonly BaseValues[];
  keys: readonly (BaseRecordKey | null)[];
  complete: boolean;
  cursor?: BasePageCursor;
};
export const PersonalBaseView = Schema.Struct({
  version: Schema.Literal(1),
  id,
  name: id,
  query: BaseQuery,
  columns: Schema.Record(id, id),
  widths: Schema.Record(id, Schema.Int.check(Schema.isBetween({ minimum: 60, maximum: 1000 }))),
  chart: Schema.Literals(["table", "bar", "line", "pie"]),
  group: Schema.optionalKey(id),
});
export type PersonalBaseView = typeof PersonalBaseView.Type;
export const BaseFrameCommand = Schema.Union([
  Schema.Struct({ op: Schema.Literal("init") }),
  Schema.Struct({
    op: Schema.Literal("page"),
    query: BaseQuery,
    cursor: Schema.optionalKey(BasePageCursor),
  }),
  Schema.Struct({
    op: Schema.Literal("ask"),
    query: BaseQuery,
    records: Schema.optionalKey(list(BaseRecordKey, 500).check(Schema.isMinLength(1))),
  }),
  Schema.Struct({ op: Schema.Literal("save"), view: PersonalBaseView }),
  Schema.Struct({ op: Schema.Literal("delete"), id }),
]);
export type BaseFrameCommand = typeof BaseFrameCommand.Type;
export type BaseFrameInit = {
  locale: string;
  theme: "dark" | "light";
  table: BaseCatalogTable;
  views: PersonalBaseView[];
  timeZone: string;
  query?: BaseQuery;
};
export type BaseApprovalCard = {
  more?: boolean;
  targetPro?: string;
  projectTitle?: string;
  requestId: string;
  version: number;
  messageId: string;
  expires: number;
  state: string;
  intent: BaseIntent | Omit<BaseWriteDraft, "rows">;
  caller: BaseTaskCaller;
  selectionId: string | null;
  attemptId: string | null;
  binding: {
    pro: string;
    timeZone?: string;
    source: BaseSourceRef;
    tableId: string;
    label: string;
    table: string;
    xTable?: true;
    grantId?: string;
    query: BaseQuery;
    records?: readonly BaseRecordKey[];
  } | null;
  choices: readonly {
    bindingId: string;
    pro: string;
    target: BaseTarget;
    label: string;
    table: string;
    xTable?: true;
    covered: boolean;
  }[];
};
export type BasePermissions = {
  rows: BaseGrantInfo[];
  legacy: {
    projectId: ProjectId;
    title: string;
    tableId: string;
    table: string;
    scratch: boolean;
  }[];
};
export type BaseGrantInfo = {
  miniProfile?: string;
  table: string;
  tableId: string;
  taskId: string | null;
  selectionCount?: number;
  grantId: string;
  version: number;
  mini: string;
  projectId: ProjectId;
  expires: number | null;
  scope: BaseQuery;
  scheduled: number;
};
type BasePreviewPlan = {
  tableId: string;
  tableVersion: string;
  fields: Readonly<Record<string, string>>;
  query: BaseQuery;
  days?: readonly { day: string; available: boolean }[];
};
export type BaseScopePreview = {
  scope: BaseViewScope;
  current: BasePreviewPlan;
  persistent: BasePreviewPlan;
  timeZone: string;
  digest: string;
};
export type BaseWritePreview = {
  missing: readonly string[];
  operationId?: string;
  digest?: string;
  changes?: readonly { id: string; label?: string; before?: BaseValues; values: BaseValues }[];
};
