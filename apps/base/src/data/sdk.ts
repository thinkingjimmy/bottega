/**
 * [INPUT]: The Bottega SDK injected into the Base document.
 * [OUTPUT]: Base's typed SDK boundary for context, resource renewal, SQLite queries, guarded single-row updates, attachments, downloads, and native exports.
 * [POS]: The only connection from Base to the host.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BaseDock,
  BaseDockAction,
  BaseHeader,
  BaseHeaderInsets,
  BaseMenu,
  BaseMenuAction,
  BasePinState,
  BaseSearchCommand,
  BaseSearchResultItem,
  BaseSearchState,
} from "@t3tools/contracts/baseRoutes";
import type { BaseRecordKey, ProjectBaseSelection } from "@t3tools/contracts/bottega";
import type { SqlRow, SqlStorage, SqlValue } from "../core/model/base-values";

export type ColumnInfo = {
  name: string;
  type: string;
  notNull: boolean;
  primaryKey: boolean;
  rowIdAlias?: boolean;
  hasDefault?: boolean;
  generated?: boolean;
};
type TableInfo = { name: string; tableId?: string; description: string; groupLabel?: string };
export type TableSchema = TableInfo & { columns: ColumnInfo[]; rowCount: number; strict?: boolean };
export type Change = { tables: string[]; schemaChanged: boolean };
export type RecordIdentity = {
  tableId: string;
  tableEpoch: number;
  rowRevisions: string[];
  records?: readonly BaseRecordKey[];
};
export type TypedKeyPart = {
  column: string;
  storage: "integer" | "real" | "text" | "blob";
  value: string | number;
};
export type BaseRecordRef = {
  table: string;
  tableId?: string;
  key: readonly TypedKeyPart[];
  recordRevision?: string;
};
export type UpdateRowColumnInput = {
  column: string;
  expected: {
    storage: SqlStorage;
    value: SqlValue;
  };
  next: {
    storage?: SqlStorage;
    value: SqlValue;
  };
  kind?: "attachment" | "non_attachment";
};
export type UpdateRowInput = {
  table: string;
  tableId: string;
  key: readonly TypedKeyPart[];
  recordRevision: string;
  columns: readonly UpdateRowColumnInput[];
};
export type CommittedRow = {
  key: readonly TypedKeyPart[];
  recordRevision: string;
  cells: Record<string, { storage: SqlStorage; value: SqlValue }>;
};
export type UpdateRowResult = {
  status:
    | "updated"
    | "conflict"
    | "row_not_found"
    | "row_identity_changed"
    | "field_type_changed"
    | "trigger_conflict";
  record?: BaseRecordRef;
  committed?: CommittedRow;
};
export type AttachmentDownloadStatus =
  | "started"
  | "dismissed"
  | "cancelled"
  | "unauthorized"
  | "not_found"
  | "unavailable"
  | "failed";
export type OpenProjectFileStatus =
  | "opened"
  | "invalid_path"
  | "outside_workspace"
  | "not_found"
  | "not_a_file"
  | "unauthorized"
  | "unavailable"
  | "failed";
export type ProjectFileSearchEntry = {
  readonly path: string;
  readonly parentPath?: string | undefined;
};
export type ProjectFileSearchResult = {
  readonly entries: readonly ProjectFileSearchEntry[];
  readonly truncated: boolean;
};
export type {
  BaseDock,
  BaseDockAction,
  BaseHeader,
  BaseHeaderInsets,
  BaseMenu,
  BaseMenuAction,
  BasePinState,
  BaseSearchCommand,
  BaseSearchResultItem,
  BaseSearchState,
};
type Context = {
  locale: string;
  theme: "dark" | "light";
  route: string;
  canWrite: boolean;
  pin?: BasePinState;
  bottomInset?: number;
  headerInsets?: BaseHeaderInsets;
};
type Events = {
  localechange: Context["locale"];
  themechange: Context["theme"];
  navigate: Context["route"];
  permissionschange: Context["canWrite"];
  fileaccesschange: undefined;
  openmenu: undefined;
  back: undefined;
  pinchange: BasePinState;
  dockaction: BaseDockAction;
  menuaction: BaseMenuAction;
  searchcommand: BaseSearchCommand;
  bottominsetchange: number;
  headerinsetschange: BaseHeaderInsets;
  capabilitieschange: {
    readonly openProjectFile?: boolean | undefined;
    readonly searchProjectFiles?: boolean | undefined;
  };
};
type WriteGuard =
  | { kind: "delete"; table: string; version: string }
  | { kind: "insert" | "insertBatch"; table: string };
type Sdk = {
  context: Context;
  init(): Promise<Context>;
  assets: { renew(): Promise<void> };
  ui: {
    routeChanged(route: string): Promise<void>;
    downloadAttachment?(input: {
      id: string;
      name?: string;
      mimeType?: string;
    }): Promise<{ status: AttachmentDownloadStatus }>;
    shareCsv?(name: string, text: string): Promise<void>;
    setHeader?(header: BaseHeader): Promise<void>;
    setDock?(dock: BaseDock): Promise<void>;
    askBase?(selection: ProjectBaseSelection): Promise<void>;
    setMenu?(menu: BaseMenu): Promise<void>;
    setSearch?(state: BaseSearchState): Promise<void>;
    togglePin?(): Promise<void>;
    openInNewWindow?(): Promise<void>;
    closeCard?(): Promise<void>;
    setHeaderHover?(hovered: boolean): Promise<void>;
    openProjectFile?(input: { path: string }): Promise<{ status: OpenProjectFileStatus }>;
    searchProjectFiles?(input?: {
      query: string;
      limit?: number;
    }): Promise<ProjectFileSearchResult>;
  };
  db: {
    tables(): Promise<TableSchema[]>;
    query<Row extends SqlRow = SqlRow>(
      sql: string,
      params?: SqlValue[],
      page?: {
        limit: number;
        offset?: number;
        withTableVersion?: string;
        withRecordIdentity?: string;
      },
    ): Promise<{
      rows: Row[];
      hasMore: boolean;
      tableVersion?: string;
      recordIdentity?: RecordIdentity;
    }>;
    exec(
      sql: string,
      params?: SqlValue[],
      options?: { guard?: WriteGuard; expectedChanges?: number },
    ): Promise<{
      changes: number;
      lastInsertRowid: SqlValue;
      rejected?: "table_changed" | "missing_primary_key";
    }>;
    updateRow(input: UpdateRowInput): Promise<UpdateRowResult>;
    migrationWarnings(input: { table: string; column?: string }): Promise<string[]>;
    migrate(input: { name: string; sql: string; tables?: TableInfo[] }): Promise<{ id: number }>;
    subscribe(tables: string[], listener: (change: Change) => void): () => void;
  };
  files: {
    put(
      file: Blob,
      name: string,
    ): Promise<{ id: string; url: string; type?: string; size?: number }>;
    url(id: string): string;
    readonly accessExpiresAt?: number;
  };
  on<Event extends keyof Events>(
    event: Event,
    listener: (value: Events[Event]) => void,
  ): () => void;
};

declare global {
  interface Window {
    readonly bottega: Sdk;
  }
}

export const sdk = window.bottega;

/** Reads the live injected SDK UI object, supporting tests that stub `window.bottega` dynamically. */
export function liveSdkUi(): Sdk["ui"] | undefined {
  return (globalThis as { bottega?: Sdk }).bottega?.ui ?? sdk?.ui;
}
