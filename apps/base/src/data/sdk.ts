/**
 * [INPUT]: The Bottega SDK injected into the Base document.
 * [OUTPUT]: Base's typed SDK boundary for context, resource renewal, SQLite calls, attachments, and native exports.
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
import type { SqlRow, SqlValue } from "../core/model/base-values";

export type ColumnInfo = {
  name: string;
  type: string;
  notNull: boolean;
  primaryKey: boolean;
  rowIdAlias?: boolean;
  hasDefault?: boolean;
  generated?: boolean;
};
type TableInfo = { name: string; description: string; groupLabel?: string };
export type TableSchema = TableInfo & { columns: ColumnInfo[]; rowCount: number; strict?: boolean };
export type Change = { tables: string[]; schemaChanged: boolean };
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
    shareCsv?(name: string, text: string): Promise<void>;
    setHeader?(header: BaseHeader): Promise<void>;
    setDock?(dock: BaseDock): Promise<void>;
    setMenu?(menu: BaseMenu): Promise<void>;
    setSearch?(state: BaseSearchState): Promise<void>;
    togglePin?(): Promise<void>;
    openInNewWindow?(): Promise<void>;
  };
  db: {
    tables(): Promise<TableSchema[]>;
    query<Row extends SqlRow = SqlRow>(
      sql: string,
      params?: SqlValue[],
      page?: { limit: number; offset?: number; withTableVersion?: string },
    ): Promise<{ rows: Row[]; hasMore: boolean; tableVersion?: string }>;
    exec(
      sql: string,
      params?: SqlValue[],
      options?: { guard?: WriteGuard; expectedChanges?: number },
    ): Promise<{
      changes: number;
      lastInsertRowid: SqlValue;
      rejected?: "table_changed" | "missing_primary_key";
    }>;
    migrationWarnings(input: { table: string; column?: string }): Promise<string[]>;
    migrate(input: { name: string; sql: string; tables?: TableInfo[] }): Promise<{ id: number }>;
    subscribe(tables: string[], listener: (change: Change) => void): () => void;
  };
  files: {
    put(file: Blob, name: string): Promise<{ id: string; url: string }>;
    url(id: string): string;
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
