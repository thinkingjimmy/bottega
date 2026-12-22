/**
 * [INPUT]: CSV text, a writable SQLite table or a new table name, and the sandbox SDK.
 * [OUTPUT]: Native shares and browser downloads with bounded CSV filenames, and atomic imports that preserve storage types.
 * [POS]: Converts CSV at the boundary and lets SQLite apply types and constraints.
 * [PROTOCOL]: Update this header when making changes.
 */

import { csvImportLimitMegabytes, RowWriteError } from "../../core/model/base-values";
import type { BaseTable } from "../catalog";
import { sdk } from "../sdk";
import { orderBy, quote } from "../sql";
import { tableNameValid, textLiteral } from "./structure";

// SQLite matches identifiers case-insensitively for ASCII letters only.
const sqliteIdentifierKey = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

type Cell = string | { kind: "integer" | "real" | "blob"; value: string } | null;
const blobLiteral = /^X'((?:[0-9a-f]{2})*)'$/i;
const integerLiteral = /^-?(?:0|[1-9]\d{0,18})$/;
const realLiteral = /^-?(?:0|[1-9]\d*)(?:\.\d+(?:e[+-]?\d+)?|e[+-]?\d+)$/i;

function unquotedCell(value: string): Cell {
  if (!value) return null;
  const hex = blobLiteral.exec(value)?.[1];
  if (hex !== undefined) return { kind: "blob", value: hex };
  if (integerLiteral.test(value)) {
    const integer = BigInt(value);
    if (integer >= -9_223_372_036_854_775_808n && integer <= 9_223_372_036_854_775_807n)
      return { kind: "integer", value };
  }
  if (realLiteral.test(value)) return { kind: "real", value };
  return value;
}

function parseCsv(text: string) {
  const input = text.replace(/^\uFEFF/, "");
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cell = "";
  let quoted = false;
  let inQuotes = false;
  const invalid = () => new RowWriteError("invalidCsv");
  function field() {
    row.push(rows.length === 0 || quoted ? cell : unquotedCell(cell));
    cell = "";
    quoted = false;
  }
  function record() {
    field();
    rows.push(row);
    row = [];
  }
  for (let index = 0; index < input.length; index++) {
    const character = input[index]!;
    if (character === "\0") throw invalid();
    if (inQuotes) {
      if (character !== '"') cell += character;
      else if (input[index + 1] === '"') {
        cell += '"';
        index++;
      } else inQuotes = false;
    } else if (character === ",") {
      field();
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && input[index + 1] === "\n") index++;
      record();
    } else if (character === '"' && !quoted && !cell) {
      inQuotes = true;
      quoted = true;
    } else if (character === '"' || quoted) {
      throw invalid();
    } else {
      cell += character;
    }
  }
  if (inQuotes) throw invalid();
  if (row.length || cell || quoted) record();
  const [rawHeaders, ...records] = rows;
  const headers = rawHeaders?.map((header) => (typeof header === "string" ? header : "")) ?? [];
  if (
    !headers.length ||
    headers.some((header) => !header.trim()) ||
    new Set(headers.map(sqliteIdentifierKey)).size !== headers.length ||
    records.some((record) => record.length !== headers.length)
  ) {
    throw invalid();
  }
  return { headers, records };
}

const csvText = (value: string) => '"' + value.replaceAll('"', '""') + '"';

export async function exportCsv(table: BaseTable) {
  const fields = table.columns.map(({ id }) => id);
  const source = quote(table.name);
  const parts = [fields.map(csvText).join(",") + "\r\n"];
  // SQLite formats types before BLOBs and large integers cross the SDK as strings.
  const projection = fields.map((field) => {
    const column = `${source}.${quote(field)}`;
    return `CASE typeof(${column})
      WHEN 'text' THEN '"' || replace(${column}, '"', '""') || '"'
      WHEN 'null' THEN ''
      ELSE quote(${column})
    END AS ${quote(field)}`;
  });
  const sql = `SELECT ${projection.join(", ")} FROM ${source}${orderBy(table, [], table.name)}`;
  const readVersion = async () =>
    (await sdk.db.query("SELECT 1", [], { limit: 1, withTableVersion: table.name })).tableVersion;
  let version: string | undefined;
  function checkVersion(read: string | undefined) {
    if (read === undefined || (version !== undefined && read !== version)) {
      throw new RowWriteError("csvExportChanged");
    }
    version = read;
  }
  let offset = 0;
  for (;;) {
    const result = await sdk.db
      .query(sql, [], { limit: 500, offset, withTableVersion: table.name })
      .catch(async (cause: unknown) => {
        if (version !== undefined) checkVersion(await readVersion());
        throw cause;
      });
    checkVersion(result.tableVersion);
    parts.push(
      result.rows.map((row) => fields.map((field) => row[field]).join(",") + "\r\n").join(""),
    );
    if (!result.hasMore) break;
    offset += result.rows.length;
  }
  // The page version comes from before its SELECT. Check for commits during the last read.
  checkVersion(await readVersion());
  const filename = csvFilename(table.name);
  if (sdk.ui.shareCsv) {
    await sdk.ui.shareCsv(filename, parts.join(""));
    return;
  }
  const url = URL.createObjectURL(new Blob(parts, { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function csvFilename(tableName: string): string {
  const extension = ".csv";
  const encoder = new TextEncoder();
  // Leave room for the extension on file systems that limit names by UTF-8 byte count.
  let remaining = 255 - extension.length;
  let prefix = "";
  for (const character of tableName) {
    remaining -= encoder.encode(character).byteLength;
    if (remaining < 0) break;
    prefix += character;
  }
  return prefix + extension;
}

export async function importCsv(
  file: File,
  destination: BaseTable | { name: string; description: string },
) {
  if (file.size > csvImportLimitMegabytes * 1024 * 1024) throw new RowWriteError("csvTooLarge");
  const { headers, records } = parseCsv(await file.text());
  const existing = "columns" in destination ? destination : undefined;
  const keys = existing?.columns.filter(({ primaryKey }) => primaryKey) ?? [];
  if (existing && !keys.length) throw new RowWriteError("noPrimaryKey");
  const tableColumns =
    existing && new Map(existing.columns.map((field) => [sqliteIdentifierKey(field.id), field]));
  const columns = headers.flatMap((header, index) => {
    const field = tableColumns?.get(sqliteIdentifierKey(header));
    if (tableColumns && !field) throw new RowWriteError("csvColumnsMissing");
    return field?.generated ? [] : [{ name: field?.id ?? header, index }];
  });
  if (!columns.length) throw new RowWriteError("csvColumnsMissing");

  const entries = JSON.stringify(records);
  const values = columns
    .map(({ index }) => {
      const path = `$[${index}]`;
      const literal = `json_extract(value, '${path}.value')`;
      return `CASE json_extract(value, '${path}.kind')
        WHEN 'integer' THEN CAST(${literal} AS INTEGER)
        WHEN 'real' THEN CAST(${literal} AS REAL)
        WHEN 'blob' THEN unhex(${literal})
        ELSE json_extract(value, '${path}')
      END`;
    })
    .join(", ");
  const insert =
    "INSERT INTO " +
    quote(destination.name) +
    " (" +
    columns.map(({ name }) => quote(name)).join(", ") +
    ") SELECT " +
    values +
    " FROM json_each(";
  if (existing) {
    if (records.length) {
      const result = await sdk.db.exec(insert + "?)", [entries], {
        expectedChanges: records.length,
        guard: { kind: "insertBatch", table: destination.name },
      });
      if (result.rejected === "missing_primary_key")
        throw new RowWriteError("primaryKeyRequired", keys.map(({ name }) => name).join(", "));
    }
    return;
  }

  if (!tableNameValid(destination.name) || !destination.description)
    throw new RowWriteError("invalidValue");
  const integerIds = headers.findIndex((header) => header.toLowerCase() === "id");
  const ids = records.map((record) => {
    const cell = record[integerIds];
    return typeof cell === "object" && cell?.kind === "integer" ? Number(cell.value) : undefined;
  });
  const useId =
    integerIds >= 0 &&
    ids.every((id) => id !== undefined && id > 0 && Number.isSafeInteger(id)) &&
    new Set(ids).size === ids.length;
  const used = new Set(headers.map((header) => header.toLowerCase()));
  let generated = "id";
  while (used.has(generated)) generated = "_" + generated;
  const schema = headers.map((header, index) => {
    if (useId && index === integerIds) return quote(header) + " INTEGER PRIMARY KEY AUTOINCREMENT";
    const types = new Set(
      records.flatMap((record) => {
        const cell = record[index];
        return cell == null ? [] : [typeof cell === "string" ? "TEXT" : cell.kind.toUpperCase()];
      }),
    );
    const [type] = types;
    return quote(header) + (types.size > 1 ? "" : " " + (type ?? "TEXT"));
  });
  if (!useId) schema.unshift(quote(generated) + " INTEGER PRIMARY KEY AUTOINCREMENT");
  await sdk.db.migrate({
    name: "base_import_csv",
    sql:
      "CREATE TABLE " +
      quote(destination.name) +
      " (" +
      schema.join(", ") +
      ");\n" +
      (records.length ? insert + textLiteral(entries) + ");" : ""),
    tables: [destination],
  });
}
