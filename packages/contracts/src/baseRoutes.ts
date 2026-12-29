/**
 * [INPUT]: Base table names, view IDs, lossless SQLite primary-key fields, and project file path rules.
 * [OUTPUT]: Portable table, view, and record routes, Base chrome wire types, project file path validators, target parsing, and validated record identities.
 * [POS]: The dependency-free Base route and chrome wire contract shared by the Base document and its hosts.
 * [PROTOCOL]: Update this header when making changes.
 */
export * from "./projectFilePath.ts";
export type BaseTarget = {
  table?: string;
  tableId?: string;
  view?: string;
  record?: string;
  tableList?: boolean;
};
export type BasePinState = { canToggle: boolean; pinned: boolean };
export type BaseHeaderInsets = {
  readonly left: number;
  readonly right: number;
  readonly height?: number | undefined;
  readonly focused?: boolean | undefined;
  readonly headerHovered?: boolean | undefined;
};
export type BaseDockActionId = "group" | "sort" | "find" | "filter" | "fields" | "select";
export type BaseDockAction = BaseDockActionId | "add" | "selection-clear" | "selection-delete";
export type BaseDockItem = {
  readonly id: BaseDockActionId;
  readonly active?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly count?: number | undefined;
};
export type BaseDock =
  | { readonly mode: "hidden" }
  | {
      readonly mode: "actions";
      readonly items: readonly BaseDockItem[];
      readonly canAdd: boolean;
    }
  | {
      readonly mode: "selection";
      readonly count: number;
    };
export type BaseHeader = {
  title?: string | undefined;
  subtitle?: string | undefined;
  narrow?: boolean | undefined;
  hasOverlay?: boolean | undefined;
  supportsNativeSearch?: boolean | undefined;
  supportsNativeMenu?: boolean | undefined;
};
export type BaseMenuAction =
  | "switch-table"
  | "column-stats"
  | "rename-table"
  | "import-csv"
  | "export-csv"
  | "delete-table";
export type BaseMenu =
  | { readonly mode: "hidden" }
  | {
      readonly mode: "table";
      readonly tableName: string;
      readonly description?: string | undefined;
      readonly canSwitchTable?: boolean | undefined;
      readonly canWrite: boolean;
      readonly writable: boolean;
      readonly exporting?: boolean | undefined;
    };
export type BaseSearchResultItem = {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly meta?: string | undefined;
};
export type BaseSearchState = {
  readonly requestId: number;
  readonly tableName: string;
  readonly query: string;
  readonly offset: number;
  readonly items: readonly BaseSearchResultItem[];
  readonly hasMore: boolean;
  readonly filtered?: boolean | undefined;
  readonly canAdd?: boolean | undefined;
  readonly error?: string | undefined;
};
export type BaseSearchCommand =
  | {
      readonly kind: "query";
      readonly requestId: number;
      readonly query: string;
      readonly offset: number;
      readonly limit: number;
    }
  | {
      readonly kind: "select";
      readonly rowId: string;
    }
  | {
      readonly kind: "add";
    }
  | {
      readonly kind: "close";
    };
export type BaseChromeCapabilities = {
  setHeader?: true | undefined;
  togglePin?: true | undefined;
  openInNewWindow?: true | undefined;
  closeCard?: true | undefined;
  headerHover?: true | undefined;
  setDock?: true | undefined;
  setSearch?: true | undefined;
  setMenu?: true | undefined;
  askBase?: true | undefined;
  openProjectFile?: true | undefined;
  searchProjectFiles?: true | undefined;
};
type Cell = { column: string; storage: string; value: unknown };
export type BaseRecordField = {
  column: string;
  storage: "integer" | "real" | "text" | "blob";
  value: string | number;
};

export const BOTTEGA_BASE_APP_ID = "bottega.base";
export const BASE_TABLE_LIST_ROUTE = "tables";
export const maxBaseRouteLength = 2_000;
export const maxBaseHeaderTextLength = 200;
export const maxBaseMenuDescriptionLength = 2_000;
export const maxBaseTableNameLength = 512;
export const maxBaseSearchTextLength = 200;
export const maxBaseSearchItems = 100;
export const baseTableRoute = (table: string) => `table/${encodeURIComponent(table)}`;
export const baseTableIdRoute = (tableId: string) => `table-id/${encodeURIComponent(tableId)}`;
export const baseRecordToken = (key: readonly Cell[]) =>
  JSON.stringify(key.map(({ column, storage, value }) => [column, storage, value]));

export function baseTargetRoute({ table, tableId, view, record, tableList }: BaseTarget) {
  if (!table) {
    if (tableId) {
      return (
        baseTableIdRoute(tableId) +
        (view ? "/view/" + encodeURIComponent(view) : "") +
        (record ? "/record/" + encodeURIComponent(record) : "")
      );
    }
    if (view) return "view/" + encodeURIComponent(view);
    return tableList ? BASE_TABLE_LIST_ROUTE : "";
  }
  return (
    baseTableRoute(table) +
    (view ? "/view/" + encodeURIComponent(view) : "") +
    (record ? "/record/" + encodeURIComponent(record) : "")
  );
}

export function baseTargetFromRoute(route: string): BaseTarget {
  if (route === BASE_TABLE_LIST_ROUTE) return { tableList: true };
  try {
    const idMatch = /^table-id\/([^/]+)(?:\/view\/([^/]+))?(?:\/record\/([^/]+))?$/.exec(route);
    if (idMatch?.[1]) {
      return {
        tableId: decodeURIComponent(idMatch[1]),
        ...(idMatch[2] ? { view: decodeURIComponent(idMatch[2]) } : {}),
        ...(idMatch[3] ? { record: decodeURIComponent(idMatch[3]) } : {}),
      };
    }
    const match = /^table\/([^/]+)(?:\/view\/([^/]+))?(?:\/record\/([^/]+))?$/.exec(route);
    if (!match?.[1]) {
      const view = /^view\/([^/]+)$/.exec(route)?.[1];
      return view ? { view: decodeURIComponent(view) } : {};
    }
    return {
      table: decodeURIComponent(match[1]),
      ...(match[2] ? { view: decodeURIComponent(match[2]) } : {}),
      ...(match[3] ? { record: decodeURIComponent(match[3]) } : {}),
    };
  } catch {
    return {};
  }
}

export const baseTableFromRoute = (route: string) => baseTargetFromRoute(route).table;

export function parseBaseRecordToken(token: string): BaseRecordField[] | undefined {
  let parts: unknown;
  try {
    parts = JSON.parse(token);
  } catch {
    return;
  }
  if (!Array.isArray(parts) || !parts.length) return;
  const key: BaseRecordField[] = [];
  for (const part of parts) {
    if (!Array.isArray(part) || part.length !== 3) return;
    const [column, storage, value] = part;
    if (typeof column !== "string" || !column || key.some((field) => field.column === column))
      return;
    if (storage === "text" || storage === "blob") {
      if (typeof value !== "string") return;
    } else if (storage === "integer") {
      if (typeof value === "string") {
        if (
          !/^-?(?:0|[1-9]\d{0,18})$/.test(value) ||
          BigInt.asIntN(64, BigInt(value)) !== BigInt(value)
        )
          return;
      } else if (typeof value !== "number" || !Number.isSafeInteger(value)) return;
    } else if (storage === "real") {
      if (
        !(typeof value === "number" && Number.isFinite(value)) &&
        value !== "Infinity" &&
        value !== "-Infinity"
      )
        return;
    } else return;
    key.push({ column, storage, value });
  }
  return key;
}
