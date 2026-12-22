/**
 * [INPUT]: Parsed Base route target, loaded table catalog, and narrow-touch layout flag.
 * [OUTPUT]: Resolved target table, explicit table-list visibility, active table, view ID, and canonical route string.
 * [POS]: Pure table selection logic shared by BaseApp and unit tests so wide screens never auto-select a table when explicit table selection is requested.
 * [PROTOCOL]: Update this header when making changes.
 */

import { baseTargetRoute, type BaseTarget } from "@t3tools/contracts/baseRoutes";

export interface BaseSelectableTable {
  readonly name: string;
  readonly views: ReadonlyArray<{ readonly id: string }>;
}

export function resolveBaseAppSelection<T extends BaseSelectableTable>(input: {
  readonly target: BaseTarget;
  readonly tables: readonly T[] | undefined;
  readonly usesTablePages: boolean;
}): {
  readonly targetTable: string | undefined;
  readonly showsTableList: boolean;
  readonly active: T | undefined;
  readonly view: string | undefined;
  readonly route: string;
} {
  const { target, tables, usesTablePages } = input;
  // A saved view has a project-wide ID even when the chat did not receive its table name.
  const targetTable =
    target.table ??
    (target.view
      ? tables?.find((table) => table.views.some((view) => view.id === target.view))?.name
      : undefined);
  const showsTableList = (usesTablePages || target.tableList === true) && targetTable === undefined;
  const active =
    tables?.find(({ name }) => name === targetTable) ??
    tables?.find(({ name }) => name.toLowerCase() === targetTable?.toLowerCase()) ??
    (showsTableList || target.record ? undefined : tables?.[0]);

  const activeName = active?.name;
  const view = activeName?.toLowerCase() === targetTable?.toLowerCase() ? target.view : undefined;
  const route = activeName
    ? baseTargetRoute({
        table: activeName,
        ...(view ? { view } : {}),
        ...(target.record ? { record: target.record } : {}),
      })
    : target.record || target.tableList
      ? baseTargetRoute(target)
      : "";

  return { targetTable, showsTableList, active, view, route };
}
