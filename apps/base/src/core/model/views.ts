/**
 * [INPUT]: View rows stored by Base or an agent.
 * [OUTPUT]: Validated view configurations, table row heights, gallery cover modes, column widths and calculations, reserved media/order keys, and record sort and filter options.
 * [POS]: Validates persisted data before it reaches a view or SQL builder.
 * [PROTOCOL]: Update this header when making changes.
 */

import { z } from "zod";
import type { ColumnKind } from "./base-values";

export const tableRowHeights = ["compact", "medium", "tall", "extraTall"] as const;
const tableRowHeight = z.enum(tableRowHeights);
export type TableRowHeight = z.infer<typeof tableRowHeight>;

export const galleryCoverModes = ["attachment", "text", "none"] as const;
const galleryCoverMode = z.enum(galleryCoverModes);
export type GalleryCoverMode = z.infer<typeof galleryCoverMode>;

const mediaAspects = ["auto", "16:9", "9:16", "4:3", "1:1"] as const;
const mediaAspect = z.enum(mediaAspects);

export const minColumnWidth = 80;
export const maxColumnWidth = 640;
export function clampColumnWidth(width: number) {
  return Math.min(maxColumnWidth, Math.max(minColumnWidth, Math.round(width)));
}

const columnWidths = z.unknown().transform((input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  return Object.fromEntries<number>(
    Object.entries(input).flatMap(([column, width]) =>
      typeof width === "number" && Number.isFinite(width)
        ? [[column, clampColumnWidth(width)]]
        : [],
    ),
  );
});

const commonCalculations = ["filled", "empty", "percentFilled", "percentEmpty", "unique"] as const;
const categoricalCalculations = [...commonCalculations, "mostCommon"] as const;
const dateCalculations = ["earliest", "latest", "dateRange", ...commonCalculations] as const;
const checkboxCalculations = [
  "checked",
  "unchecked",
  "percentChecked",
  "percentUnchecked",
  ...commonCalculations,
] as const;
const numberCalculations = [
  "sum",
  "avg",
  "median",
  "min",
  "max",
  "range",
  "stddev",
  ...commonCalculations,
] as const;
const allCalculations = [
  "sum",
  "avg",
  "median",
  "min",
  "max",
  "range",
  "stddev",
  "earliest",
  "latest",
  "dateRange",
  "checked",
  "unchecked",
  "percentChecked",
  "percentUnchecked",
  "filled",
  "empty",
  "percentFilled",
  "percentEmpty",
  "unique",
  "mostCommon",
] as const;
const calculation = z.enum(allCalculations);
export type TableCalculation = z.infer<typeof calculation>;
export function columnCalculations(type: ColumnKind): readonly TableCalculation[] {
  switch (type) {
    case "number":
      return numberCalculations;
    case "date":
      return dateCalculations;
    case "checkbox":
      return checkboxCalculations;
    case "text":
    case "select":
    case "url":
    case "file":
      return categoricalCalculations;
    case "multiselect":
    case "attachment":
    case "location":
      return commonCalculations;
  }
}

export const filterOperator = z.enum(["eq", "neq", "gt", "lt", "contains", "empty", "not_empty"]);
const filter = z.object({
  column: z.string(),
  op: filterOperator,
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
});
const sort = z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) });
const filters = {
  filter: z.array(filter).optional(),
  missingColumns: z.array(z.string()).optional(),
};
const fields = { fields: z.array(z.string()).optional() };
const sortable = { sort: z.array(sort).optional() };

export type Filter = z.infer<typeof filter>;
export type Sort = z.infer<typeof sort>;

const identity = { id: z.string(), name: z.string() };
const schema = z.discriminatedUnion("kind", [
  z.object({
    ...identity,
    kind: z.literal("table"),
    config: z.object({
      ...filters,
      ...sortable,
      groupBy: z.string().optional(),
      hiddenColumns: z.array(z.string()).optional(),
      columnWidths: columnWidths.optional(),
      columnAggregations: z
        .array(z.object({ column: z.string(), aggregate: calculation.nullable() }))
        .optional(),
      rowHeight: tableRowHeight.optional().catch(undefined),
      mediaAspect: mediaAspect.optional().catch(undefined),
      orderColumn: z.string().optional(),
    }),
  }),
  z.object({
    ...identity,
    kind: z.literal("list"),
    config: z.object({
      ...filters,
      ...sortable,
      ...fields,
      title: z.string(),
    }),
  }),
  z.object({
    ...identity,
    kind: z.literal("kanban"),
    config: z.object({
      ...filters,
      ...sortable,
      groupBy: z.string(),
      cardTitle: z.string(),
      cardFields: z.array(z.string()).optional(),
    }),
  }),
  z.object({
    ...identity,
    kind: z.literal("chart"),
    config: z.object({
      ...filters,
      chart: z.enum(["bar", "line", "pie"]),
      x: z.string(),
      y: z.object({ column: z.string(), aggregate: z.enum(["sum", "count", "avg"]) }),
    }),
  }),
  z.object({
    ...identity,
    kind: z.literal("gallery"),
    config: z.object({
      ...filters,
      ...sortable,
      ...fields,
      image: z.string().optional(),
      coverMode: galleryCoverMode.optional().catch(undefined),
      coverColumn: z.string().optional(),
      title: z.string(),
    }),
  }),
  z.object({
    ...identity,
    kind: z.literal("map"),
    config: z.object({
      ...filters,
      ...fields,
      location: z.string(),
      title: z.string(),
    }),
  }),
]);

export type View = z.infer<typeof schema>;
export type ViewKind = View["kind"];
export const viewKinds = [
  "table",
  "list",
  "kanban",
  "chart",
  "gallery",
  "map",
] satisfies ViewKind[];
export const defaultView: View = { id: "", name: "", kind: "table", config: {} };

export function readView(input: unknown) {
  return schema.safeParse(input).data;
}
