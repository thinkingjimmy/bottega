/**
 * [INPUT]: Physical SQLite column identifiers, optional explicit _base_fields.label values, and a Base i18n translator.
 * [OUTPUT]: Default column kind inference, human-readable column label normalization, common-column localization, programmatic name humanization, and live table column localization.
 * [POS]: Shared display-label resolution between Base's data catalog, views, editors, and mobile search.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseColumn, ColumnKind } from "./base-values";

export function defaultColumnKind({
  name,
  type,
}: {
  readonly name: string;
  readonly type: string;
}): ColumnKind {
  const affinity = type.trim().toUpperCase();
  if (/\bBOOL(?:EAN)?\b/.test(affinity)) return "checkbox";
  if (affinity.includes("INT") && (/^(?:is|has)_/i.test(name) || /^(?:is|has)[A-Z]/.test(name))) {
    return "checkbox";
  }
  if (/INT|REAL|FLOA|DOUB|NUMERIC|DECIMAL/.test(affinity)) return "number";
  if (/^(?:DATE|DATETIME|TIMESTAMP)$/.test(affinity)) return "date";
  if (/TEXT|CHAR|CLOB/.test(affinity)) {
    if (/^(?:date|day)$|_(?:at|date)$/i.test(name) || /[a-z](?:At|Date)$/.test(name)) {
      return "date";
    }
    if (
      /^(?:url|uri|link|website|homepage)$|_(?:url|uri|link)$/i.test(name) ||
      /[a-z](?:Url|URL|Uri|URI|Link)$/.test(name)
    ) {
      return "url";
    }
    if (
      /(?:^|_)(?:file|skill|script|doc|source|note|prompt)_path$|^(?:filepath|project_file)$/i.test(
        name,
      ) ||
      /^(?:file|skill|script|doc|source|note|prompt)Path$|[a-z](?:File|Skill|Script|Doc|Source|Note|Prompt)Path$|^projectFile$/.test(
        name,
      )
    ) {
      return "file";
    }
  }
  return "text";
}

const commonColumnKeys = {
  id: "col_id",
  created_at: "col_created_at",
  updated_at: "col_updated_at",
  deleted_at: "col_deleted_at",
  name: "col_name",
  title: "col_title",
  status: "col_status",
  image: "col_image",
  url: "col_url",
  link: "col_link",
  description: "col_description",
  notes: "col_notes",
  note: "col_note",
  content: "col_content",
  summary: "col_summary",
  category: "col_category",
  type: "col_type",
  tags: "col_tags",
  tag: "col_tag",
  date: "col_date",
  due_date: "col_due_date",
  priority: "col_priority",
  author: "col_author",
  source: "col_source",
  email: "col_email",
  phone: "col_phone",
  location: "col_location",
  attachment: "col_attachment",
  attachments: "col_attachments",
} as const;

export type CommonColumnLabelKey = (typeof commonColumnKeys)[keyof typeof commonColumnKeys];

const acronyms = new Set([
  "ID",
  "URL",
  "URI",
  "API",
  "HTML",
  "JSON",
  "CSV",
  "PDF",
  "SQL",
  "UUID",
  "IP",
  "UI",
  "UX",
  "AI",
  "CTA",
  "FAQ",
  "SKU",
  "VAT",
  "UTC",
  "HTTP",
  "HTTPS",
]);

const asciiIdentifierPattern = /^[A-Za-z0-9_]+$/;
const lowerCamelPattern = /^[a-z][a-z0-9]+[A-Z]/;
const allLowerWordPattern = /^[a-z][a-z0-9]*$/;

export function normalizeColumnLabel(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function commonColumnI18nKey(columnId: string): CommonColumnLabelKey | undefined {
  if (!asciiIdentifierPattern.test(columnId)) return undefined;
  const normalized = columnId
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
  if (!normalized || !Object.hasOwn(commonColumnKeys, normalized)) return undefined;
  return commonColumnKeys[normalized as keyof typeof commonColumnKeys];
}

function splitCamelTokens(segment: string): string[] {
  return segment
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(" ")
    .filter(Boolean);
}

function formatHumanTokens(tokens: readonly string[]): string {
  return tokens
    .map((token, index) => {
      const upper = token.toUpperCase();
      if (acronyms.has(upper)) return upper;
      const lower = token.toLowerCase();
      if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1);
      return lower;
    })
    .join(" ");
}

export function humanizeColumnName(columnId: string): string {
  if (!asciiIdentifierPattern.test(columnId)) return columnId;
  if (columnId.includes("_")) {
    const trimmed = columnId.replace(/^_+|_+$/g, "");
    if (!trimmed) return columnId;
    const tokens = trimmed.split(/_+/).flatMap(splitCamelTokens);
    return tokens.length > 0 ? formatHumanTokens(tokens) : columnId;
  }
  if (lowerCamelPattern.test(columnId)) {
    return formatHumanTokens(splitCamelTokens(columnId));
  }
  if (allLowerWordPattern.test(columnId)) {
    const upper = columnId.toUpperCase();
    if (acronyms.has(upper)) return upper;
    return columnId.charAt(0).toUpperCase() + columnId.slice(1);
  }
  // Keep mixed-case brands, short uppercase acronyms, and digits intact (e.g. GitHub, iPhone, BGM).
  return columnId;
}

export function defaultColumnLabel(
  columnId: string,
  translate: (key: CommonColumnLabelKey) => string,
): string {
  const key = commonColumnI18nKey(columnId);
  if (key !== undefined) return translate(key);
  return humanizeColumnName(columnId);
}

export function resolveColumnLabel(
  columnId: string,
  explicitLabel: string | null | undefined,
  translate: (key: CommonColumnLabelKey) => string,
): string {
  return normalizeColumnLabel(explicitLabel) ?? defaultColumnLabel(columnId, translate);
}

export function columnDisplayName(
  table: { columns: ReadonlyArray<Pick<BaseColumn, "id" | "name">> },
  columnId: string,
): string {
  return table.columns.find((column) => column.id === columnId)?.name ?? columnId;
}

export function localizeTableColumns<T extends { columns: BaseColumn[] }>(
  tables: T[],
  translate: (key: CommonColumnLabelKey) => string,
): T[] {
  return tables.map((table) => {
    let changed = false;
    const columns = table.columns.map((column) => {
      const nextName = resolveColumnLabel(column.id, column.label, translate);
      if (nextName === column.name) return column;
      changed = true;
      return { ...column, name: nextName };
    });
    return changed ? { ...table, columns } : table;
  });
}
