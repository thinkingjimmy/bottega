/**
 * [INPUT]: Server-resolved table ids, verified column versions, ranges and typed parameters.
 * [OUTPUT]: Restricted catalog, record pages, aggregates and atomic write receipts.
 * [POS]: Runs inside the existing SQLite worker under the owning Base lock.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as NodeSqlite from "node:sqlite";
import type {
  BaseQuery,
  BaseRecordKey,
  BasePageCursor,
  ProjectDbRetentionPolicy,
} from "@t3tools/contracts/bottega";
import type { SqlPolicy } from "./SqlPolicy.ts";
import type { Failures } from "./Host.ts";
export type Cell = string | number | boolean | null;
export type Field = {
  name: string;
  id: string;
  label: string;
  type: string;
  key: number;
  required: boolean;
  writable: boolean;
  automatic: boolean;
};
export type Table = {
  name: string;
  id: string;
  version: string;
  fields: Field[];
  events: boolean;
  editable: boolean;
};
export type DateBucket = { day: string; start: string; end: string; available: boolean };
export type SourcePlan = {
  tableId: string;
  tableVersion: string;
  fields: Readonly<Record<string, string>>;
  query: BaseQuery;
  records?: readonly BaseRecordKey[];
  days?: readonly DateBucket[];
};
export type Change = {
  values: Readonly<Record<string, Cell>>;
  record?: BaseRecordKey;
  before?: Readonly<Record<string, Cell>>;
};
export type Batch = {
  operationId: string;
  digest: string;
  expires: number;
  kind: "insert" | "update";
  changes: readonly Change[];
  snapshot: string;
};
export type SourceInput = {
  now: number;
  app: boolean;
  permissions?: readonly { table: string; fields: readonly string[] }[];
  x: boolean;
  xPublicFields?: Readonly<Record<string, readonly string[]>>;
  action: "catalog" | "query" | "commit" | "cancel" | "status";
  plan?: SourcePlan;
  cursor?: BasePageCursor;
  limit?: number;
  batch?: Batch;
};
export type SourceResult = {
  instance: string;
  timeZone: string;
  keepDays: number | null;
  tables: Table[];
  snapshot: string;
  rows: Record<string, Cell>[];
  keys: (BaseRecordKey | null)[];
  more: boolean;
  cursor?: BasePageCursor;
  changed?: string;
  receipt?: { status: "committed" | "cancelled" | "unknown"; count: number };
};
type SourceParts = {
  db: NodeSqlite.DatabaseSync;
  policy: SqlPolicy;
  instance: string;
  generation: (id: string, epoch: number, zone?: string) => string;
  version: (name: string) => string;
  hash: (text: string) => string;
  fail: Failures["fail"];
  timeZone: string;
  retention: ProjectDbRetentionPolicy | null;
};

// Host serializes this function into the database process. Keep its runtime dependencies explicit.
export function accessBase(
  input: SourceInput,
  { db, policy, instance, generation, version, hash, fail, timeZone, retention }: SourceParts,
): SourceResult {
  const refuse = (message = "The Base scope changed. Review it again."): never => {
    throw fail("invalid_request", message);
  };
  const q = policy.quoteIdentifier;
  const x = input.x;
  const hasFields = !!db
    .prepare("SELECT 1 FROM main.sqlite_schema WHERE type='table' AND name='_base_fields'")
    .get();
  const hasOwner = !!db
    .prepare("SELECT 1 FROM pragma_table_info('_bottega_tables') WHERE name='owner_source'")
    .get();
  const catalog = db
    .prepare(`SELECT b.name,b.table_id,i.table_epoch,${hasOwner ? "b.owner_source" : "NULL"} AS owner
    FROM _bottega_tables b JOIN _bottega_table_identity i USING(table_id)
    JOIN pragma_table_list p ON p.schema='main' AND p.name=b.name AND p.type='table'
    WHERE NOT EXISTS(SELECT 1 FROM _bottega_table_visibility v WHERE v.table_name=b.name AND v.hidden=1) ORDER BY b.name`)
    .all();
  const summary = [
    "author_name",
    "handle",
    "body",
    "is_partial",
    "quote_handle",
    "quote_body",
    "quote_url",
    "repost_context",
    "url",
  ];
  const tables: Table[] = [];
  for (const row of catalog) {
    const name = String(row.name),
      id = String(row.table_id);
    if (
      /^(_bottega_|_base_|sqlite_)/iu.test(name) ||
      row.owner !== null ||
      /^app_[a-z][a-z0-9-]*__/iu.test(name) ||
      (x && !Object.hasOwn(input.xPublicFields ?? {}, name))
    )
      continue;
    if (input.plan && id !== input.plan.tableId) continue;
    const metadata = hasFields
      ? db.prepare("SELECT * FROM _base_fields WHERE table_name=?").all(name)
      : [];
    const tableVersion = generation(id, Number(row.table_epoch), x ? timeZone : undefined);
    const retired = new Map(
      db
        .prepare("SELECT column_name, generation FROM _bottega_field_identity WHERE table_id = ?")
        .all(id)
        .map((r) => [String(r.column_name), Number(r.generation)]),
    );
    const fields: Field[] = [];
    const permitted = input.permissions?.find((p) => p.table === name)?.fields;
    const columns = db
      .prepare("SELECT name,type,pk,[notnull],dflt_value,hidden FROM pragma_table_xinfo(?)")
      .all(name);
    for (const column of columns) {
      const field = String(column.name),
        meta = metadata.find((m) => m.column_name === field);
      if (column.hidden || meta?.hidden || (x && !input.xPublicFields?.[name]?.includes(field)))
        continue;
      const type = String(column.type).toUpperCase();
      const automatic =
        !!column.pk && type === "INTEGER" && columns.filter((c) => c.pk).length === 1;
      fields.push({
        name: field,
        type,
        key: Number(column.pk),
        label: String(meta?.label ?? field),
        automatic,
        writable: !x && (!input.app || !!permitted?.includes(field)),
        required: !!(column.notnull || column.pk) && column.dflt_value === null && !automatic,
        id: hash(
          JSON.stringify([
            tableVersion,
            field,
            type,
            meta?.kind,
            meta?.options,
            column.pk,
            ...(retired.has(field) ? [retired.get(field)] : []),
          ]),
        ),
      });
    }
    const history = x && name === "x_history";
    if (
      x &&
      !history &&
      !db.prepare("SELECT 1 FROM _bottega_migrations WHERE name='004_x_library'").get()
    )
      continue;
    if (history) {
      const events = db
        .prepare("SELECT name FROM pragma_table_info('x_views')")
        .all()
        .map((c) => c.name);
      // X 1.2 writes a retention policy only after the user configures cleanup.
      // An unconfigured history still has an authoritative calendar and event log.
      const calendarMatches = retention
        ? retention.table === name &&
          retention.eventsTable === "x_views" &&
          retention.keyColumn === "post_id" &&
          retention.eventsKeyColumn === "post_id" &&
          retention.eventsTimeColumn === "seen_at" &&
          retention.timeZone === timeZone
        : db
            .prepare(`SELECT 1 FROM pragma_table_list
              WHERE schema='main' AND type='table' AND name='x_history_state'
              AND (SELECT count(*) FROM pragma_table_info('x_history_state')
                   WHERE name IN ('id','time_zone','keep_days','max_posts'))=4`)
            .get() &&
          db
            .prepare(`SELECT 1 FROM main.x_history_state WHERE id=1 AND time_zone=?
                      AND keep_days IS NULL AND max_posts IS NULL`)
            .get(timeZone);
      if (
        !["post_id", "first_seen_at", "last_seen_at", "view_count", ...summary].every((k) =>
          fields.some((f) => f.name === k),
        ) ||
        !db
          .prepare(
            "SELECT 1 FROM pragma_table_list WHERE schema='main' AND type='table' AND name='x_views'",
          )
          .get() ||
        !["post_id", "seen_at", "event_id"].every((k) => events.includes(k)) ||
        !db.prepare("SELECT 1 FROM _bottega_migrations WHERE name='001_x_history_init'").get() ||
        !calendarMatches
      )
        throw fail("base_upgrade_required", "Update X to enable the viewing date filter.");
    }
    if (fields.length)
      tables.push({
        id,
        name,
        version: tableVersion,
        fields,
        events: history,
        editable: fields.some((f) => f.writable),
      });
  }
  const table = tables[0];
  const snapshot = hash(
    JSON.stringify([
      instance,
      table && version(table.name),
      table?.events && version("x_views"),
      db.prepare("SELECT data_version FROM _bottega_db_meta").get()?.data_version,
    ]),
  );
  const output: SourceResult = {
    instance,
    timeZone,
    keepDays: retention?.keepDays ?? null,
    tables,
    snapshot,
    rows: [],
    keys: [],
    more: false,
  };
  if (input.action === "catalog") return output;
  const batch = input.batch;
  if (batch) {
    const receipt = db
      .prepare("SELECT digest,state,affected FROM _bottega_base_write_ops WHERE operation_id=?")
      .get(batch.operationId);
    if (receipt) {
      if (receipt.digest !== batch.digest) refuse();
      output.receipt = {
        status: receipt.state === "committed" ? "committed" : "cancelled",
        count: Number(receipt.affected),
      };
      return output;
    }
    if (input.action === "status") {
      output.receipt = { status: "unknown", count: 0 };
      return output;
    }
    if (input.action === "cancel") {
      db.prepare("INSERT INTO _bottega_base_write_ops VALUES(?,?,'cancelled',0,?)").run(
        batch.operationId,
        batch.digest,
        input.now,
      );
      output.receipt = { status: "cancelled", count: 0 };
      return output;
    }
  }
  const plan = input.plan;
  if (!table || !plan || table.id !== plan.tableId || table.version !== plan.tableVersion)
    return refuse();
  const physical = "main." + q(table.name);
  const names = new Map(table.fields.map((f) => [f.name, f]));
  const allowed = new Set<string>();
  const field = (name: string) => {
    const f = names.get(name);
    if (!f || !Object.hasOwn(plan.fields, name) || plan.fields[name] !== f.id) return refuse();
    allowed.add(name);
    return "r." + q(name);
  };
  for (const name of Object.keys(plan.fields)) field(name);
  const keys = table.fields.filter((f) => f.key).sort((a, b) => a.key - b.key);
  const pkCount = Number(
    db.prepare("SELECT COUNT(*) AS n FROM pragma_table_info(?) WHERE pk>0").get(table.name)?.n,
  );
  const stable = keys.length > 0 && keys.length === pkCount;
  const keyNames = keys.map((k) => {
    allowed.add(k.name);
    return "r." + q(k.name);
  });
  const key = stable
    ? `json_array(${keyNames.map((k) => `typeof(${k}),CASE WHEN typeof(${k})='blob' THEN hex(${k}) ELSE ${k} END`).join(",")})`
    : "NULL";
  // The internal revision trigger uses the raw key. Qualify the public key by the table generation.
  const recordKey = stable ? `('${table.version}:' || ${key})` : key;
  const revision = stable
    ? `coalesce((SELECT revision FROM _bottega_row_revisions WHERE table_id=${"'" + table.id.replaceAll("'", "''") + "'"} AND key_json=${key}),0)`
    : "0";
  const query = plan.query;
  const args: NodeSqlite.SQLInputValue[] = [];
  const bind = (v: Cell) => {
    args.push(typeof v === "boolean" ? Number(v) : v);
    return "?";
  };
  const where: string[] = [];
  let join = "";
  const aggregate = query.aggregate;
  const daily = aggregate?.group === "@viewed";
  const days = plan.days;
  if (days) {
    if (!days.length || days.length > 366) return refuse();
    if (table.events) {
      allowed.add("post_id");
      if (daily) {
        const ranges = days
          .map(
            (d) => `SELECT ${bind(d.day)} AS day,${bind(d.start)} AS start,${bind(d.end)} AS stop`,
          )
          .join(" UNION ALL ");
        join = ` JOIN (SELECT d.day,e.post_id FROM (${ranges}) d JOIN main.x_views e ON e.seen_at>=d.start AND e.seen_at<d.stop GROUP BY d.day,e.post_id) v ON v.post_id=r.post_id`;
      } else {
        join = ` JOIN (SELECT post_id,max(seen_at) AS seen FROM main.x_views WHERE seen_at>=${bind(days[0]!.start)} AND seen_at<${bind(days[days.length - 1]!.end)} GROUP BY post_id) v ON v.post_id=r.post_id`;
      }
    } else {
      if (!query.dateField) return refuse();
      const date = field(query.dateField);
      const first = days[0]!;
      const last = days[days.length - 1]!;
      // The date editor stores a calendar day. Only timestamps use UTC boundaries.
      where.push(
        `((length(${date})=10 AND ${date} BETWEEN ${bind(first.day)} AND ${bind(last.day)}) OR ` +
          `(length(${date})>10 AND ${date}>=${bind(first.start)} AND ${date}<${bind(last.end)}))`,
      );
    }
  } else if (daily || (query.date && query.date !== "all")) return refuse();
  if (daily && (!table.events || aggregate.fn !== "count")) return refuse();
  if (plan.records) {
    if (!stable || !plan.records.length) return refuse();
    const selection = plan.records
      .map((r) => "(" + bind(r.key) + "," + bind(r.revision) + ")")
      .join(",");
    where.push(`(${recordKey},${revision}) IN (VALUES ${selection})`);
  }
  const operators = { eq: "IS", ne: "IS NOT", gt: ">", gte: ">=", lt: "<", lte: "<=" };
  for (const f of query.filters ?? []) {
    const col = field(f.field);
    if (f.op === "contains") where.push(`instr(lower(${col}),lower(${bind(f.value)}))>0`);
    else if (f.op === "empty") where.push(`(${col} IS NULL OR ${col} = '')`);
    else if (f.op === "notEmpty") where.push(`(${col} IS NOT NULL AND ${col} <> '')`);
    else if (f.op === "isNull") where.push(`${col} IS NULL`);
    else if (Object.hasOwn(operators, f.op))
      where.push(`${col} ${operators[f.op]} ${bind(f.value)}`);
    else return refuse();
  }
  const selected = query.fields ?? Object.keys(plan.fields);
  if (!selected.length && !aggregate) return refuse();
  if (query.search) {
    if (!selected.length) return refuse();
    for (const term of query.search.trim().split(/\s+/u).filter(Boolean)) {
      where.push(
        "(" +
          selected.map((n) => `instr(lower(${field(n)}),lower(${bind(term)}))>0`).join(" OR ") +
          ")",
      );
    }
  }
  const from = ` FROM ${physical} r${join}${where.length ? " WHERE " + where.join(" AND ") : ""}`;
  const sorting = (query.sort ?? []).map((s) => field(s.field) + (s.desc ? " DESC" : " ASC"));
  if (table.events && !sorting.length) {
    if (days) sorting.push("v.seen DESC");
    else {
      allowed.add("last_seen_at");
      sorting.push("r.last_seen_at DESC");
    }
  }
  sorting.push(...keyNames);
  const order = sorting.length ? " ORDER BY " + sorting.join(",") : "";
  const distinct = query.distinct ? field(query.distinct) : null;
  const digest = hash(JSON.stringify(plan));
  const offset = input.cursor?.offset ?? 0;
  if (input.cursor && (input.cursor.version !== snapshot || input.cursor.digest !== digest))
    throw fail("base_cursor_invalid", "Restart this query. The data changed.");
  const limit = Math.min(Math.max(1, input.limit ?? 100), 500);
  let statement: string;
  if (aggregate) {
    if (
      distinct &&
      (aggregate.fn !== "count" || (aggregate.field && aggregate.field !== query.distinct))
    )
      return refuse();
    const group = daily ? "v.day" : field(aggregate.group);
    const measure =
      aggregate.fn === "sum"
        ? `sum(${field(aggregate.field ?? "")})`
        : aggregate.fn === "avg"
          ? `avg(${field(aggregate.field ?? "")})`
          : distinct
            ? `count(DISTINCT ${distinct})`
            : aggregate.field
              ? `count(${field(aggregate.field)})`
              : "count(*)";
    statement = `SELECT ${group} AS category,${measure} AS amount${from} GROUP BY 1 ORDER BY ${daily ? "1" : "2 DESC,1"}`;
  } else {
    const projection = selected.map((n, i) => field(n) + " AS c" + i).join(",");
    const rank = distinct ? `,row_number() OVER(PARTITION BY ${distinct}${order}) AS rn` : "";
    statement = `SELECT ${projection},${recordKey} AS row_key,${revision} AS rev${rank}${from}${order}`;
    if (distinct) statement = "SELECT * FROM (" + statement + ") WHERE rn=1";
  }
  const read = () =>
    policy.baseRead(db, table.name, allowed, table.events && !!days, () => {
      const stmt = db.prepare(statement + " LIMIT ? OFFSET ?");
      stmt.setReadBigInts(true);
      return stmt.all(...args, limit + 1, offset);
    });
  const rows = batch?.kind === "insert" ? [] : read();
  output.more = rows.length > limit;
  if (output.more && !stable && !aggregate) refuse("A primary key is required for paging.");
  const cell = (value: NodeSqlite.SQLOutputValue | undefined): Cell => {
    if (value === undefined || value instanceof Uint8Array)
      return refuse("Binary fields cannot be shared.");
    if (typeof value === "bigint")
      return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
    return value;
  };
  for (const row of rows.slice(0, limit)) {
    if (aggregate) output.rows.push({ category: cell(row.category), amount: cell(row.amount) });
    else {
      output.rows.push(Object.fromEntries(selected.map((n, i) => [n, cell(row["c" + i])])));
      output.keys.push(
        typeof row.row_key === "string" && !row.row_key.includes('"null",null')
          ? { key: row.row_key, revision: Number(row.rev) }
          : null,
      );
    }
  }
  if (daily && days) {
    if (output.more || offset || days.length > limit) return refuse("Request the full date range.");
    const counts = new Map(output.rows.map((r) => [r.category, r.amount]));
    output.rows = days.map((d) => ({
      category: d.day,
      amount: d.available ? (counts.get(d.day) ?? 0) : null,
    }));
  }
  if (Buffer.byteLength(JSON.stringify([output.rows, output.keys])) > 800_000)
    return refuse("Reduce the page size.");
  if (output.more) output.cursor = { version: snapshot, digest, offset: offset + limit };
  if (input.action === "query") return output;
  if (
    input.action !== "commit" ||
    !batch ||
    !table.editable ||
    batch.expires <= input.now ||
    !batch.changes.length ||
    batch.changes.length > 100 ||
    batch.snapshot !== snapshot ||
    aggregate ||
    query.distinct
  )
    return refuse();
  if (
    db
      .prepare("SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name=?")
      .get(table.name) ||
    db.prepare("SELECT 1 FROM pragma_foreign_key_list(?)").get(table.name) ||
    db
      .prepare(
        "SELECT 1 FROM main.sqlite_schema s JOIN pragma_foreign_key_list(s.name) f WHERE s.type='table' AND f.[table]=? COLLATE NOCASE",
      )
      .get(table.name)
  )
    return refuse("This table has write side effects.");
  const touched = new Set<string>();
  for (const change of batch.changes) {
    const cols = Object.keys(change.values);
    if (!cols.length) return refuse();
    const values = cols.map((n) => {
      field(n);
      if (!names.get(n)?.writable) return refuse();
      const v = change.values[n]!;
      return typeof v === "boolean" ? Number(v) : v;
    });
    if (batch.kind === "insert") {
      if (change.record || change.before) return refuse();
      db.prepare(
        `INSERT OR ABORT INTO ${physical} (${cols.map(q).join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
      ).run(...values);
    } else {
      const record = change.record;
      if (
        !record ||
        !stable ||
        !change.before ||
        touched.has(record.key) ||
        cols.some((n) => names.get(n)?.key)
      )
        return refuse();
      const index = output.keys.findIndex(
        (k) => k?.key === record.key && k.revision === record.revision,
      );
      if (
        index < 0 ||
        cols.some(
          (n) => !Object.hasOwn(change.before!, n) || output.rows[index]?.[n] !== change.before![n],
        )
      )
        return refuse();
      touched.add(record.key);
      const result = db
        .prepare(
          `UPDATE OR ABORT ${physical} AS r SET ${cols.map((n) => q(n) + "=?").join(",")} WHERE ${recordKey}=? AND ${revision}=?`,
        )
        .run(...values, record.key, record.revision);
      if (result.changes !== 1) return refuse();
    }
  }
  db.prepare("DELETE FROM _bottega_base_write_ops WHERE applied_at<?").run(input.now - 604_800_000);
  db.prepare("INSERT INTO _bottega_base_write_ops VALUES(?,?,'committed',?,?)").run(
    batch.operationId,
    batch.digest,
    batch.changes.length,
    input.now,
  );
  output.receipt = { status: "committed", count: batch.changes.length };
  output.changed = table.name;
  output.rows = [];
  output.keys = [];
  return output;
}
