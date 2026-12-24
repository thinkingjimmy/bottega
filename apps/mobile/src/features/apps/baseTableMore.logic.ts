/**
 * [INPUT]: Base table menu wire state, active route context, and navigation pin state.
 * [OUTPUT]: Pure active-sheet resolution, grouped section/row models, and initial sheet detent sizing.
 * [POS]: Logic behind BaseTableMoreSheet shared with unit tests outside React Native.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseMenu, BaseMenuAction } from "@t3tools/contracts/bottega";
import { maxBaseHeaderTextLength, maxBaseTableNameLength } from "@t3tools/contracts/baseRoutes";

export type BaseTableMenu = Extract<BaseMenu, { readonly mode: "table" }>;

export interface BaseTableMorePinState {
  readonly canShow: boolean;
  readonly pinned: boolean;
  readonly canToggle: boolean;
  readonly saving: boolean;
}

export type BaseTableMoreNavigationRow =
  | {
      readonly kind: "pin";
      readonly pinned: boolean;
      readonly disabled: boolean;
      readonly loading: boolean;
    }
  | {
      readonly kind: "move-to-folder";
    }
  | {
      readonly kind: "action";
      readonly action: "switch-table";
    };

export interface BaseTableMoreActionRow {
  readonly action: Exclude<BaseMenuAction, "switch-table" | "delete-table">;
  readonly disabled: boolean;
  readonly loading: boolean;
}

export interface BaseTableMoreDestructiveRow {
  readonly action: "delete-table";
  readonly disabled: boolean;
}

export interface BaseTableMoreModel {
  readonly title: string;
  readonly description: string | null;
  readonly navigationRows: readonly BaseTableMoreNavigationRow[];
  readonly tableRows: readonly BaseTableMoreActionRow[];
  readonly destructiveRow: BaseTableMoreDestructiveRow | null;
}

export function resolveActiveBaseTableMenu(input: {
  readonly isBase: boolean;
  readonly settingsOpen: boolean;
  readonly moreOpen: boolean;
  readonly useMergedBar: boolean;
  readonly activeTable: string | undefined;
  readonly menu: BaseMenu | null;
}): BaseTableMenu | null {
  if (!input.isBase || input.settingsOpen || !input.moreOpen || !input.useMergedBar) {
    return null;
  }
  if (!input.menu || input.menu.mode !== "table") return null;
  if (
    input.activeTable &&
    input.menu.tableName.toLowerCase() !==
      input.activeTable.slice(0, maxBaseTableNameLength).toLowerCase()
  ) {
    return null;
  }
  return input.menu;
}

export function resolveBaseTableMoreModel(
  menu: BaseTableMenu,
  pin: BaseTableMorePinState,
  options?: { readonly canMoveToFolder?: boolean | undefined },
): BaseTableMoreModel {
  const description = menu.description?.trim() || null;
  const navigationRows: BaseTableMoreNavigationRow[] = [];
  if (pin.canShow) {
    navigationRows.push({
      kind: "pin",
      pinned: pin.pinned,
      disabled: !pin.canToggle,
      loading: pin.saving,
    });
  }
  if (options?.canMoveToFolder) {
    navigationRows.push({ kind: "move-to-folder" });
  }
  if (menu.canSwitchTable) {
    navigationRows.push({ kind: "action", action: "switch-table" });
  }

  const tableRows: BaseTableMoreActionRow[] = [
    { action: "column-stats", disabled: false, loading: false },
  ];
  if (menu.canWrite) {
    tableRows.push({ action: "rename-table", disabled: !menu.writable, loading: false });
    tableRows.push({ action: "import-csv", disabled: false, loading: false });
  }
  tableRows.push({
    action: "export-csv",
    disabled: Boolean(menu.exporting),
    loading: Boolean(menu.exporting),
  });

  const destructiveRow: BaseTableMoreDestructiveRow | null = menu.canWrite
    ? { action: "delete-table", disabled: !menu.writable }
    : null;

  return {
    title: menu.tableName.slice(0, maxBaseHeaderTextLength),
    description,
    navigationRows,
    tableRows,
    destructiveRow,
  };
}

export function resolveBaseTableMoreInitialDetent(model: BaseTableMoreModel): number {
  const rowCount =
    model.navigationRows.length + model.tableRows.length + (model.destructiveRow ? 1 : 0);
  const sectionCount =
    (model.description ? 1 : 0) +
    (model.navigationRows.length > 0 ? 1 : 0) +
    (model.tableRows.length > 0 ? 1 : 0) +
    (model.destructiveRow ? 1 : 0);
  const estimate =
    0.14 +
    (model.description ? 0.14 : 0) +
    rowCount * 0.062 +
    Math.max(0, sectionCount - 1) * 0.022;
  return Math.min(0.78, Math.max(0.42, Math.round(estimate * 100) / 100));
}
