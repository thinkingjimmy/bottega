/**
 * [INPUT]: Gallery view configuration, table column schemas, and cell values.
 * [OUTPUT]: Normalized gallery cover resolution, smart defaults for new/edited gallery views, default card fields, and compact metadata formatting.
 * [POS]: Pure unit-tested logic shared by ViewEditor and RecordViews for Gallery's optional cover modes and compact card metadata.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  attachmentValue,
  isCheckboxChecked,
  multiselectValue,
  type BaseColumn,
  type SqlValue,
} from "../../core/model/base-values";
import type { GalleryCoverMode, View } from "../../core/model/views";

export type GalleryView = Extract<View, { kind: "gallery" }>;
export type GalleryConfig = GalleryView["config"];

export type ResolvedGalleryCover =
  | { mode: "none" }
  | { mode: "attachment"; column: string }
  | { mode: "text"; column: string };

export type GalleryCoverEditorState = {
  mode: GalleryCoverMode;
  attachmentColumn: string;
  textColumn: string;
};

const LONG_TEXT_NAME_RE =
  /(?:^|[\s_-])(?:content|body|summary|description|desc|notes?|memo|excerpt|abstract|details?|prompt|script|draft|article|copy|comments?|bio|overview|markdown|text)(?:$|[\s_-])|(?:正文|内容|摘要|简介|备注|说明|详情|笔记|文案|脚本|描述|概述)/i;

const COMPACT_META_PRIORITY: ReadonlyArray<BaseColumn["type"]> = [
  "select",
  "multiselect",
  "date",
  "url",
  "file",
  "checkbox",
  "number",
  "location",
];

/**
 * Resolves the effective cover configuration for a gallery view while remaining
 * backward-compatible with legacy `{ image: "col" }` configs and empty/missing fields.
 */
export function resolveGalleryCover(config: GalleryConfig): ResolvedGalleryCover {
  if (config.coverMode === "none") {
    return { mode: "none" };
  }
  if (config.coverMode === "text") {
    const column = config.coverColumn ?? "";
    return column ? { mode: "text", column } : { mode: "none" };
  }
  if (config.coverMode === "attachment") {
    const column = config.coverColumn || config.image || "";
    return column ? { mode: "attachment", column } : { mode: "none" };
  }
  const legacyImage = config.image ?? "";
  if (legacyImage) {
    return { mode: "attachment", column: legacyImage };
  }
  return { mode: "none" };
}

export function pickDefaultTextCoverColumn(
  columns: readonly BaseColumn[],
  titleId: string,
): string {
  const candidate = columns.find(
    (col) =>
      !col.hidden &&
      !col.primaryKey &&
      col.type === "text" &&
      col.id !== titleId &&
      (LONG_TEXT_NAME_RE.test(col.id) || LONG_TEXT_NAME_RE.test(col.name)),
  );
  return candidate?.id ?? "";
}

export function defaultGalleryCover(
  columns: readonly BaseColumn[],
  titleId: string,
): ResolvedGalleryCover {
  const attachments = columns.filter((col) => col.type === "attachment");
  const preferredAttachment = attachments.find((col) => !col.hidden) ?? attachments[0];
  if (preferredAttachment) {
    return { mode: "attachment", column: preferredAttachment.id };
  }
  const preferredText = pickDefaultTextCoverColumn(columns, titleId);
  if (preferredText) {
    return { mode: "text", column: preferredText };
  }
  return { mode: "none" };
}

export function initialGalleryCoverState(
  columns: readonly BaseColumn[],
  view: View | undefined,
  titleId: string,
): GalleryCoverEditorState {
  const attachments = columns.filter((col) => col.type === "attachment");
  const textColumns = columns.filter((col) => col.type === "text");
  const defaultAttachment = (attachments.find((col) => !col.hidden) ?? attachments[0])?.id ?? "";
  const preferredText = pickDefaultTextCoverColumn(columns, titleId);
  const defaultText =
    preferredText ||
    textColumns.find((col) => !col.hidden && !col.primaryKey && col.id !== titleId)?.id ||
    textColumns.find((col) => !col.hidden)?.id ||
    textColumns[0]?.id ||
    "";

  if (view?.kind === "gallery") {
    const resolved = resolveGalleryCover(view.config);
    if (resolved.mode === "attachment" && attachments.some((col) => col.id === resolved.column)) {
      return {
        mode: "attachment",
        attachmentColumn: resolved.column,
        textColumn: defaultText,
      };
    }
    if (resolved.mode === "text" && textColumns.some((col) => col.id === resolved.column)) {
      return {
        mode: "text",
        attachmentColumn: defaultAttachment,
        textColumn: resolved.column,
      };
    }
    return {
      mode: "none",
      attachmentColumn: defaultAttachment,
      textColumn: defaultText,
    };
  }

  const fallback = defaultGalleryCover(columns, titleId);
  return {
    mode: fallback.mode,
    attachmentColumn: fallback.mode === "attachment" ? fallback.column : defaultAttachment,
    textColumn: fallback.mode === "text" ? fallback.column : defaultText,
  };
}

export function defaultGalleryFields(
  columns: readonly BaseColumn[],
  titleId: string,
  coverMode: GalleryCoverMode,
  coverColumn: string,
  limit = 3,
): string[] {
  const excluded = new Set<string>([titleId]);
  if (coverMode !== "none" && coverColumn) excluded.add(coverColumn);
  const eligible = columns.filter(
    (col) => !col.hidden && !col.primaryKey && col.type !== "attachment" && !excluded.has(col.id),
  );
  const compact = eligible.filter((col) => COMPACT_META_PRIORITY.includes(col.type));
  const rest = eligible.filter((col) => !COMPACT_META_PRIORITY.includes(col.type));
  const picked = new Set([...compact, ...rest].slice(0, limit).map((col) => col.id));
  return eligible.filter((col) => picked.has(col.id)).map((col) => col.id);
}

export function hasGalleryFieldValue(column: BaseColumn, raw: SqlValue | undefined): boolean {
  if (raw === undefined || raw === null || raw === "") return false;
  switch (column.type) {
    case "checkbox":
      return isCheckboxChecked(raw);
    case "multiselect": {
      const parsed = multiselectValue(raw);
      if (parsed.length > 0) return true;
      const trimmed = String(raw).trim();
      return trimmed.length > 0 && trimmed !== "[]";
    }
    case "attachment": {
      const items = attachmentValue(raw);
      if (items.length > 0) return true;
      const trimmed = String(raw).trim();
      return trimmed.length > 0 && trimmed !== "[]";
    }
    default:
      return String(raw).trim().length > 0;
  }
}

export function normalizeGalleryExcerpt(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/\n[ \t]*\n+/g, "\n");
}

export function compactUrlLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const host = parsed.host.replace(/^www\./i, "");
    return host || trimmed;
  } catch {
    return trimmed;
  }
}

export function attachmentMetaSummary(raw: SqlValue | undefined, fallbackText: string): string {
  const items = attachmentValue(raw);
  if (items.length === 0) return fallbackText;
  if (items.length === 1) return items[0]!.name;
  return `${items[0]!.name} +${items.length - 1}`;
}
