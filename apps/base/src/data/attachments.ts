/**
 * [INPUT]: Base table/row identity snapshots, attachment deltas or edited cell values, and sdk.db.updateRow.
 * [OUTPUT]: Strict attachment cell parsing, delta merging, and atomic single-statement row updates with attachment-only conflict retries.
 * [POS]: Shared write guard for Base forms, inline cell edits, record targets, and board moves.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isBinaryCell,
  RowWriteError,
  type Attachment,
  type BaseColumn,
  type BaseRow,
  type SqlRow,
  type SqlStorage,
  type SqlValue,
} from "../core/model/base-values";
import type { BaseTable } from "./catalog";
import { sdk, type CommittedRow, type TypedKeyPart, type UpdateRowColumnInput } from "./sdk";
import { quote, rowIdentity, rowProjection } from "./sql";

const attachmentIdPattern = /^[0-9a-f]{64}\.[a-z0-9]{1,12}$/;
const maxAttachmentConflictRetries = 3;

export type AttachmentDelta = {
  readonly add?: readonly Attachment[] | undefined;
  readonly remove?: readonly string[] | undefined;
  readonly position?: "append" | "prepend" | undefined;
};

export type UpdateFieldKind = "attachment" | "non_attachment";
export type UpdateFieldKinds = Readonly<Record<string, UpdateFieldKind>>;

export type SaveRowChangesInput = {
  readonly table: BaseTable;
  readonly row: BaseRow;
  readonly values?: SqlRow | undefined;
  readonly storage?: Record<string, SqlStorage> | undefined;
  readonly fieldKinds?: UpdateFieldKinds | undefined;
  readonly attachmentDeltas?: Record<string, AttachmentDelta> | undefined;
};

export type SaveRowChangesResult = {
  readonly committed?: CommittedRow | undefined;
};

export function parseAttachmentCellStrict(
  raw: SqlValue | undefined,
  column?: string,
): Attachment[] {
  if (raw === null || raw === undefined || raw === "") return [];
  if (typeof raw !== "string") {
    throw new RowWriteError("invalidAttachmentCell", column);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RowWriteError("invalidAttachmentCell", column);
  }
  if (!Array.isArray(parsed)) {
    throw new RowWriteError("invalidAttachmentCell", column);
  }
  const items: Attachment[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new RowWriteError("invalidAttachmentCell", column);
    }
    const candidate = entry as Record<string, unknown>;
    if (
      typeof candidate.id !== "string" ||
      !attachmentIdPattern.test(candidate.id) ||
      typeof candidate.name !== "string" ||
      typeof candidate.type !== "string" ||
      typeof candidate.size !== "number" ||
      !Number.isSafeInteger(candidate.size) ||
      candidate.size < 0
    ) {
      throw new RowWriteError("invalidAttachmentCell", column);
    }
    const name = candidate.name.trim().slice(0, 255) || candidate.id;
    const type = candidate.type.trim().slice(0, 255) || "application/octet-stream";
    items.push({ id: candidate.id, name, type, size: candidate.size });
  }
  return items;
}

export function mergeAttachmentDelta(
  current: readonly Attachment[],
  delta: AttachmentDelta,
): Attachment[] {
  const removeSet = new Set(delta.remove ?? []);
  const kept = current.filter((item) => !removeSet.has(item.id));
  const seen = new Set(kept.map((item) => item.id));
  const additions: Attachment[] = [];
  for (const item of delta.add ?? []) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    additions.push({
      id: item.id,
      name: item.name,
      type: item.type,
      size: item.size,
    });
  }
  return (delta.position ?? "append") === "prepend"
    ? [...additions, ...kept]
    : [...kept, ...additions];
}

function sameAttachments(a: readonly Attachment[], b: readonly Attachment[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, index) =>
        item.id === b[index]?.id &&
        item.name === b[index]?.name &&
        item.type === b[index]?.type &&
        item.size === b[index]?.size,
    )
  );
}

function diffAttachmentDelta(
  opening: readonly Attachment[],
  next: readonly Attachment[],
): AttachmentDelta | undefined {
  const openingIds = new Set(opening.map((item) => item.id));
  const nextIds = new Set(next.map((item) => item.id));
  const delta: AttachmentDelta = {
    add: next.filter((item) => !openingIds.has(item.id)),
    remove: opening.filter((item) => !nextIds.has(item.id)).map((item) => item.id),
    position: "append",
  };
  // Only retry with an ID-based delta when applying it to opening reproduces next verbatim
  // (e.g. duplicate IDs or metadata/order edits cannot be represented by ID diff alone).
  return sameAttachments(mergeAttachmentDelta(opening, delta), next) ? delta : undefined;
}

const missingKey = (value: SqlValue | undefined) => value == null || value === "";

function canonicalBase64Blob(value: string): string {
  try {
    return btoa(atob(value));
  } catch {
    throw new RowWriteError("invalidValue");
  }
}

function typedOpeningKey(table: BaseTable, row: BaseRow): TypedKeyPart[] {
  // Validates primary key presence and column coverage consistently with rowIdentity.
  rowIdentity(table, row);
  const parts: TypedKeyPart[] = [];
  for (const part of row.key ?? []) {
    if (part.storage === "null" || part.value === null || typeof part.value === "boolean") {
      throw new RowWriteError("recordChanged");
    }
    parts.push({ column: part.column, storage: part.storage, value: part.value });
  }
  return parts;
}

type PreparedColumn = {
  readonly column: BaseColumn;
  expected: { storage: SqlStorage; value: SqlValue };
  next: { storage?: SqlStorage; value: SqlValue };
  readonly kind: "attachment" | "non_attachment";
  readonly delta?: AttachmentDelta | undefined;
};

async function readLiveRow(table: BaseTable, row: BaseRow): Promise<BaseRow | undefined> {
  const match = rowIdentity(table, row);
  const projection = rowProjection(table);
  const result = await sdk.db.query(
    `SELECT ${projection.columns} FROM main.${quote(table.name)} WHERE ${match.text}`,
    match.params,
    { limit: 1, withRecordIdentity: table.name },
  );
  return projection.rows(result.rows, 0, result.tableVersion, result.recordIdentity)[0];
}

export async function saveRowChanges({
  table,
  row,
  values = {},
  storage,
  fieldKinds,
  attachmentDeltas,
}: SaveRowChangesInput): Promise<SaveRowChangesResult> {
  const openingKey = typedOpeningKey(table, row);
  const tableId = row.tableId ?? table.tableId;
  const openingRevision = row.recordRevision;
  if (!tableId || openingRevision === undefined) {
    throw new RowWriteError("rowIdentityChanged");
  }

  const prepared: PreparedColumn[] = [];

  for (const column of table.columns) {
    if (column.generated) continue;
    const hasDelta = Boolean(attachmentDeltas && Object.hasOwn(attachmentDeltas, column.id));
    const hasValue = Object.hasOwn(values, column.id);
    if (!hasDelta && !hasValue) continue;

    const snapshotCell = row.snapshot.find((part) => part.column === column.id);
    if (!snapshotCell) throw new RowWriteError("recordChanged");

    const liveKind: UpdateFieldKind =
      column.type === "attachment" ? "attachment" : "non_attachment";
    const openingKind: UpdateFieldKind = hasDelta
      ? "attachment"
      : (fieldKinds?.[column.id] ?? liveKind);
    if (openingKind !== liveKind) {
      throw new RowWriteError("fieldTypeChanged", column.name);
    }

    const expected = { storage: snapshotCell.storage, value: snapshotCell.value };
    if (openingKind === "attachment") {
      const openingItems = parseAttachmentCellStrict(snapshotCell.value, column.name);
      let delta: AttachmentDelta | undefined;
      let nextValue: SqlValue;
      if (hasDelta) {
        delta = attachmentDeltas![column.id]!;
        nextValue = JSON.stringify(mergeAttachmentDelta(openingItems, delta));
      } else {
        const rawNext = values[column.id] ?? null;
        const nextItems = parseAttachmentCellStrict(rawNext, column.name);
        delta = diffAttachmentDelta(openingItems, nextItems);
        nextValue = rawNext === null && nextItems.length === 0 ? null : JSON.stringify(nextItems);
      }
      if (column.primaryKey && missingKey(nextValue)) {
        throw new RowWriteError("primaryKeyRequired", column.name);
      }
      prepared.push({
        column,
        expected,
        next: { value: nextValue },
        kind: "attachment",
        delta,
      });
      continue;
    }

    let nextValue = values[column.id] ?? null;
    if (column.primaryKey && missingKey(nextValue)) {
      throw new RowWriteError("primaryKeyRequired", column.name);
    }
    const explicitStorage =
      storage?.[column.id] ??
      (isBinaryCell(column, snapshotCell.storage) && typeof nextValue === "string"
        ? "blob"
        : undefined);
    if (explicitStorage === "blob" && typeof nextValue === "string") {
      nextValue = canonicalBase64Blob(nextValue);
    }
    prepared.push({
      column,
      expected,
      next: explicitStorage ? { storage: explicitStorage, value: nextValue } : { value: nextValue },
      kind: "non_attachment",
    });
  }

  if (!prepared.length) {
    const liveRow = await readLiveRow(table, row);
    if (!liveRow) throw new RowWriteError("recordDeleted");
    if (liveRow.tableId !== tableId || liveRow.recordRevision !== openingRevision) {
      throw new RowWriteError("rowIdentityChanged");
    }
    return {};
  }

  const hasAttachmentColumn = prepared.some((entry) => entry.kind === "attachment");

  for (let attempt = 0; attempt <= maxAttachmentConflictRetries; attempt += 1) {
    const columnsInput: UpdateRowColumnInput[] = prepared.map((entry) => ({
      column: entry.column.id,
      expected: entry.expected,
      next: entry.next,
      kind: entry.kind,
    }));
    const result = await sdk.db.updateRow({
      table: table.name,
      tableId,
      key: openingKey,
      recordRevision: openingRevision,
      columns: columnsInput,
    });

    switch (result.status) {
      case "updated":
        return { committed: result.committed };
      case "row_not_found":
        throw new RowWriteError("recordDeleted");
      case "row_identity_changed":
        throw new RowWriteError("rowIdentityChanged");
      case "field_type_changed":
        throw new RowWriteError("fieldTypeChanged");
      case "trigger_conflict":
        throw new RowWriteError("triggerConflict");
      case "conflict": {
        if (!hasAttachmentColumn || attempt >= maxAttachmentConflictRetries) {
          throw new RowWriteError("recordChanged");
        }
        const liveRow = await readLiveRow(table, row);
        if (!liveRow) throw new RowWriteError("recordDeleted");
        if (liveRow.tableId !== tableId || liveRow.recordRevision !== openingRevision) {
          throw new RowWriteError("rowIdentityChanged");
        }
        let attachmentChanged = false;
        for (const entry of prepared) {
          const liveCell = liveRow.snapshot.find((part) => part.column === entry.column.id);
          if (!liveCell) throw new RowWriteError("recordChanged");
          const sameAsExpected =
            liveCell.storage === entry.expected.storage && liveCell.value === entry.expected.value;
          if (entry.kind === "non_attachment") {
            if (!sameAsExpected) throw new RowWriteError("recordChanged");
            continue;
          }
          if (sameAsExpected) continue;
          attachmentChanged = true;
          const delta = entry.delta;
          if (!delta || ((delta.add?.length ?? 0) === 0 && (delta.remove?.length ?? 0) === 0)) {
            throw new RowWriteError("recordChanged");
          }
          const liveItems = parseAttachmentCellStrict(liveCell.value, entry.column.name);
          const merged = mergeAttachmentDelta(liveItems, delta);
          const mergedJson = JSON.stringify(merged);
          entry.expected = { storage: liveCell.storage, value: liveCell.value };
          entry.next = { value: mergedJson };
        }
        if (!attachmentChanged) {
          throw new RowWriteError("recordChanged");
        }
        break;
      }
    }
  }

  throw new RowWriteError("recordChanged");
}
