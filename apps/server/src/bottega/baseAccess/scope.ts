/**
 * [INPUT]: An immutable selection, field identities and the source's calendar.
 * [OUTPUT]: A fully resolved worker plan and a conservative grant containment check.
 * [POS]: Shared by interactive views, approvals, unattended requests and write previews.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeUtil from "node:util";
import {
  BASE_X_SUMMARY_FIELDS,
  calendarDayKeyForInstant,
  calendarDayRangeUtc,
  shiftCalendarDayKey,
  type BaseQuery,
  type BaseRecordKey,
} from "@t3tools/contracts/bottega";
import type {
  SourcePlan,
  SourceResult,
  Table,
  DateBucket,
} from "../../projectDb/worker/BaseSource.ts";
import { AccessError } from "./BaseAccessStore.ts";

const xSummary: readonly string[] = BASE_X_SUMMARY_FIELDS;
const same = NodeUtil.isDeepStrictEqual;
const reject = (): never => {
  throw new AccessError({ code: "review" });
};

export function dateBuckets(
  date: BaseQuery["date"],
  asked: number,
  now: number,
  zone: string,
  keepDays: number | null,
) {
  if (!date || date === "all") return undefined;
  const today = calendarDayKeyForInstant(asked, zone);
  const last =
    typeof date === "object"
      ? date.end
      : date === "yesterday"
        ? shiftCalendarDayKey(today, -1)
        : today;
  const start =
    typeof date === "object"
      ? date.start
      : shiftCalendarDayKey(last, date === "last7" ? -6 : date === "last30" ? -29 : 0);
  const cutoff = keepDays
    ? shiftCalendarDayKey(calendarDayKeyForInstant(now, zone), 1 - keepDays)
    : null;
  if (
    start > last ||
    [start, last].some((d) => !/^\d{4}-\d\d-\d\d$/u.test(d) || shiftCalendarDayKey(d, 0) !== d)
  )
    return reject();
  const days: DateBucket[] = [];
  for (let day = start; day <= last; day = shiftCalendarDayKey(day, 1)) {
    if (days.length >= 366) return reject();
    const { startUtc, endUtc } = calendarDayRangeUtc(day, zone);
    days.push({ day, start: startUtc, end: endUtc, available: !cutoff || day >= cutoff });
  }
  return days;
}
export function supportsMeasure({ distinct, aggregate }: BaseQuery): boolean {
  if (!aggregate) return true;
  if (aggregate.fn !== "count") return !distinct && !!aggregate.field;
  return !distinct || !aggregate.field || distinct === aggregate.field;
}

// The recipient compares the same result shape the source approves and executes.
export function normalizeQuery(query: BaseQuery, events: boolean, defaults: readonly string[]) {
  if (!supportsMeasure(query)) return reject();
  // X already joins one row per post. This common intent never exposes the internal key.
  if (events && (query.distinct === "post" || query.distinct === "post_id")) {
    const { distinct: _, ...deduplicated } = query;
    query = deduplicated.aggregate?.field
      ? { ...deduplicated, aggregate: { group: deduplicated.aggregate.group, fn: "count" } }
      : deduplicated;
  }
  const fields = query.aggregate && !query.search ? [] : (query.fields ?? defaults);
  return { ...query, fields };
}

export function resolvePlan(
  catalog: Pick<SourceResult, "timeZone" | "keepDays">,
  table: Table,
  request: BaseQuery,
  asked: number,
  now: number,
  records?: readonly BaseRecordKey[],
  viewer = false,
): SourcePlan {
  const defaults = table.events && !viewer ? xSummary : table.fields.map((f) => f.name);
  const query = normalizeQuery(request, table.events, defaults);
  const { fields, aggregate } = query;
  const refs = new Set([
    ...fields,
    ...(query.sort ?? []).map((s) => s.field),
    ...(query.filters ?? []).map((f) => f.field),
  ]);
  if (query.dateField) refs.add(query.dateField);
  if (query.distinct) refs.add(query.distinct);
  if (aggregate) {
    if (aggregate.group !== "@viewed") refs.add(aggregate.group);
    if (aggregate.fn !== "count" || aggregate.field) refs.add(aggregate.field ?? "");
  }
  const versions = Object.fromEntries(
    [...refs].map((name) => {
      const column = table.fields.find((f) => f.name === name);
      if (!column || (!viewer && table.events && !xSummary.includes(name))) return reject();
      return [name, column.id];
    }),
  );
  if (records && (!records.length || !table.fields.some((f) => f.key))) return reject();
  if (!aggregate && !fields.length) return reject();
  const days = dateBuckets(
    query.date,
    asked,
    now,
    catalog.timeZone,
    table.events ? catalog.keepDays : null,
  );
  if (
    (aggregate?.group === "@viewed" && (!table.events || !days)) ||
    (days && !table.events && !query.dateField)
  )
    return reject();
  return {
    tableId: table.id,
    tableVersion: table.version,
    fields: versions,
    query,
    ...(records ? { records } : {}),
    ...(days ? { days } : {}),
  };
}

// Only syntactically provable refinements are accepted. Aggregates have exactly one result shape.
export function covers(grant: SourcePlan, requested: SourcePlan): boolean {
  if (
    grant.tableId !== requested.tableId ||
    grant.tableVersion !== requested.tableVersion ||
    Object.entries(requested.fields).some(
      ([name, id]) => !Object.hasOwn(grant.fields, name) || grant.fields[name] !== id,
    )
  )
    return false;
  if (
    (grant.query.aggregate || requested.query.aggregate) &&
    !same(grant.records, requested.records)
  )
    return false;
  if (
    grant.records &&
    (!requested.records || requested.records.some((k) => !grant.records!.some((v) => same(k, v))))
  )
    return false;
  return coversQuery(grant.query, requested.query, grant.days, requested.days);
}

export function coversQuery(
  g: BaseQuery,
  r: BaseQuery,
  grantedDays?: readonly DateBucket[],
  requestedDays?: readonly DateBucket[],
): boolean {
  if (g.aggregate || r.aggregate) return same(g, r);
  // Dependencies are approved only for the operation shown on the card.
  const returned = (name: string) => g.fields?.includes(name);
  if (r.filters?.some((f) => !returned(f.field) && !g.filters?.some((v) => same(v, f))))
    return false;
  if (
    (g.sort?.some((v) => !returned(v.field)) || r.sort?.some((v) => !returned(v.field))) &&
    !same(g.sort, r.sort)
  )
    return false;
  if (g.search && g.search !== r.search) return false;
  if (g.distinct !== r.distinct || g.dateField !== r.dateField) return false;
  if ((g.filters ?? []).some((f) => !r.filters?.some((candidate) => same(candidate, f))))
    return false;
  if (g.date && g.date !== "all" && !same(g.date, r.date)) {
    if (
      typeof g.date !== "object" ||
      !requestedDays ||
      !grantedDays ||
      requestedDays.some((d) => !grantedDays.some((a) => a.day === d.day))
    )
      return false;
  }
  return (r.fields ?? []).every((f) => g.fields?.includes(f));
}
