/**
 * [INPUT]: SQLite values and Base field metadata.
 * [OUTPUT]: Base columns, records with typed group membership, SQLite cells, and display text.
 * [POS]: The migrated Base value model shared by all six views.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseRecordKey } from "@t3tools/contracts/bottega";
import { z } from "zod";

export const columnKind = z.enum([
  "text",
  "number",
  "checkbox",
  "date",
  "select",
  "multiselect",
  "url",
  "file",
  "attachment",
  "location",
]);
export type ColumnKind = z.infer<typeof columnKind>;
export type SqlValue = string | number | boolean | null;
export type SqlRow = Record<string, SqlValue>;

export const selectOptions = z.array(
  z.object({
    value: z.string(),
    label: z.string(),
    color: z.string().optional(),
  }),
);
export type SelectOption = z.infer<typeof selectOptions>[number];

const location = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  label: z.string().optional(),
});
export type BaseLocation = z.infer<typeof location>;
const attachments = z.array(
  z.object({
    id: z.string().regex(/^[0-9a-f]{64}\.[a-z0-9]{1,12}$/),
    name: z.string(),
    type: z.string(),
    size: z.number().nonnegative(),
  }),
);
export type Attachment = z.infer<typeof attachments>[number];
export type BaseCellValue = SqlValue | string[] | Attachment[] | BaseLocation;

export type BaseColumn = {
  id: string;
  name: string;
  label?: string | undefined;
  type: ColumnKind;
  sqlType: string;
  notNull: boolean;
  primaryKey: boolean;
  rowIdAlias?: boolean;
  hasDefault?: boolean;
  generated?: boolean;
  hidden: boolean;
  options: readonly SelectOption[];
};
export type SqlStorage = "blob" | "integer" | "real" | "text" | "null";
export type SqlCell = { value: SqlValue; storage: SqlStorage };
export type SqlField = SqlCell & { column: string };
export type RecordGroup = SqlCell & { count: number; option?: SelectOption };
export type BaseRow = {
  group?: RecordGroup;
  id: string;
  values: SqlRow;
  key: readonly SqlField[] | null;
  snapshot: readonly SqlField[];
  tableVersion?: string;
  tableId?: string;
  recordRevision?: string;
  baseRecord?: BaseRecordKey;
};

export function isBinaryCell(column: BaseColumn, storage: SqlStorage | undefined) {
  return (
    storage === "blob" ||
    ((storage === undefined || storage === "null") &&
      column.sqlType.trim().toUpperCase() === "BLOB")
  );
}

// A CSV of one-digit numbers grows 20 times in the import request. The host drops a request above
// 100 MiB and stops a write after 10 seconds. At this size the largest request is 41 MiB and the
// slowest write measured 2 seconds.
export const csvImportLimitMegabytes = 2;

type RowWriteMessage =
  | "invalidCsv"
  | "csvTooLarge"
  | "csvExportChanged"
  | "csvColumnsMissing"
  | "noPrimaryKey"
  | "recordDeleted"
  | "recordChanged"
  | "rowIdentityChanged"
  | "fieldTypeChanged"
  | "triggerConflict"
  | "invalidAttachmentCell"
  | "tableChanged"
  | "primaryKeyRequired"
  | "invalidValue"
  | "changeFailed";

// oxlint-disable-next-line effecttsgo/extends-native-error -- Base handles this error in browser promises.
export class RowWriteError extends Error {
  readonly messageKey: RowWriteMessage;
  readonly column: string | undefined;

  constructor(messageKey: RowWriteMessage, column?: string) {
    super(messageKey);
    this.messageKey = messageKey;
    this.column = column;
  }
}

export function parseJson(value: SqlValue | undefined): unknown {
  if (typeof value !== "string") return;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function attachmentValue(value: SqlValue | undefined): Attachment[] {
  return attachments.safeParse(parseJson(value)).data ?? [];
}

export function locationValue(value: SqlValue | undefined) {
  return location.safeParse(parseJson(value)).data;
}

export function multiselectValue(value: SqlValue | undefined): string[] {
  return z.array(z.string()).safeParse(parseJson(value)).data ?? [];
}

export function projectFilePathValue(value: SqlValue | undefined): string {
  if (typeof value !== "string") return "";
  return value.trim();
}

export function isCheckboxChecked(value: SqlValue | undefined): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function baseCellText(column: BaseColumn, value: SqlValue | undefined): string {
  if (value === undefined || value === null || value === "") return "";
  const optionLabel = (key: string) =>
    column.options.find((option) => option.value === key)?.label ?? key;
  switch (column.type) {
    case "select":
      return optionLabel(String(value));
    case "multiselect":
      return multiselectValue(value).map(optionLabel).join(", ") || String(value);
    case "checkbox":
      return isCheckboxChecked(value) ? "✓" : "";
    case "attachment":
      return (
        attachmentValue(value)
          .map(({ name }) => name)
          .join(", ") || String(value)
      );
    case "location": {
      const point = locationValue(value);
      return point ? point.label || `${point.lat}, ${point.lng}` : String(value);
    }
    case "file":
      return projectFilePathValue(value);
    default:
      return String(value);
  }
}

export function parseBaseDate(value: SqlValue | undefined): Date | undefined {
  if (typeof value !== "string") return;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(value);
  if (!match) return;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // oxlint-disable-next-line effecttsgo/global-date -- The calendar widget consumes local Date values.
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
    return date;
  }
}

export function formatBaseDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
