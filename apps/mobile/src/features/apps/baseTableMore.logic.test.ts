/**
 * [INPUT]: Base table menu payloads, route contexts, and navigation pin states.
 * [OUTPUT]: Verifies active-sheet guards, permission-aware row grouping, and initial detent sizing.
 * [POS]: Unit tests for native mobile BaseTableMoreSheet logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  resolveActiveBaseTableMenu,
  resolveBaseTableMoreInitialDetent,
  resolveBaseTableMoreModel,
  type BaseTableMenu,
} from "./baseTableMore.logic";

const fullMenu: BaseTableMenu = {
  mode: "table",
  tableName: "Ledger",
  description: "Tracks income and expenses.",
  canSwitchTable: true,
  canWrite: true,
  writable: true,
};

it("resolves the active native Base table menu only for the matching open table", () => {
  expect(
    resolveActiveBaseTableMenu({
      isBase: true,
      settingsOpen: false,
      moreOpen: true,
      useMergedBar: true,
      activeTable: "ledger",
      menu: fullMenu,
    }),
  ).toEqual(fullMenu);

  expect(
    resolveActiveBaseTableMenu({
      isBase: true,
      settingsOpen: false,
      moreOpen: true,
      useMergedBar: true,
      activeTable: "Invoices",
      menu: fullMenu,
    }),
  ).toBeNull();

  expect(
    resolveActiveBaseTableMenu({
      isBase: true,
      settingsOpen: true,
      moreOpen: true,
      useMergedBar: true,
      activeTable: "Ledger",
      menu: fullMenu,
    }),
  ).toBeNull();

  expect(
    resolveActiveBaseTableMenu({
      isBase: true,
      settingsOpen: false,
      moreOpen: true,
      useMergedBar: true,
      activeTable: "Ledger",
      menu: { mode: "hidden" },
    }),
  ).toBeNull();
});

it("builds grouped table actions according to write, primary-key, pin, and export state", () => {
  const full = resolveBaseTableMoreModel(fullMenu, {
    canShow: true,
    pinned: true,
    canToggle: true,
    saving: false,
  });
  expect(full).toEqual({
    title: "Ledger",
    description: "Tracks income and expenses.",
    navigationRows: [
      { kind: "pin", pinned: true, disabled: false, loading: false },
      { kind: "action", action: "switch-table" },
    ],
    tableRows: [
      { action: "column-stats", disabled: false, loading: false },
      { action: "rename-table", disabled: false, loading: false },
      { action: "import-csv", disabled: false, loading: false },
      { action: "export-csv", disabled: false, loading: false },
    ],
    destructiveRow: { action: "delete-table", disabled: false },
  });

  // Keyless writable table: import CSV stays enabled while rename/delete disable; exporting disables Export CSV.
  const keyless = resolveBaseTableMoreModel(
    {
      mode: "table",
      tableName: "Audit",
      description: "   ",
      canSwitchTable: false,
      canWrite: true,
      writable: false,
      exporting: true,
    },
    { canShow: true, pinned: false, canToggle: false, saving: true },
  );
  expect(keyless).toEqual({
    title: "Audit",
    description: null,
    navigationRows: [{ kind: "pin", pinned: false, disabled: true, loading: true }],
    tableRows: [
      { action: "column-stats", disabled: false, loading: false },
      { action: "rename-table", disabled: true, loading: false },
      { action: "import-csv", disabled: false, loading: false },
      { action: "export-csv", disabled: true, loading: true },
    ],
    destructiveRow: { action: "delete-table", disabled: true },
  });

  // Read-only session hides write and destructive actions.
  const readOnly = resolveBaseTableMoreModel(
    {
      mode: "table",
      tableName: "Summary",
      canSwitchTable: true,
      canWrite: false,
      writable: false,
    },
    { canShow: false, pinned: false, canToggle: false, saving: false },
  );
  expect(readOnly).toEqual({
    title: "Summary",
    description: null,
    navigationRows: [{ kind: "action", action: "switch-table" }],
    tableRows: [
      { action: "column-stats", disabled: false, loading: false },
      { action: "export-csv", disabled: false, loading: false },
    ],
    destructiveRow: null,
  });

  const withMove = resolveBaseTableMoreModel(
    fullMenu,
    { canShow: true, pinned: false, canToggle: true, saving: false },
    { canMoveToFolder: true },
  );
  expect(withMove.navigationRows).toEqual([
    { kind: "pin", pinned: false, disabled: false, loading: false },
    { kind: "move-to-folder" },
    { kind: "action", action: "switch-table" },
  ]);

  const fullDetent = resolveBaseTableMoreInitialDetent(full);
  const readOnlyDetent = resolveBaseTableMoreInitialDetent(readOnly);
  expect(fullDetent).toBeGreaterThan(readOnlyDetent);
  expect(fullDetent).toBeLessThanOrEqual(0.78);
  expect(readOnlyDetent).toBeGreaterThanOrEqual(0.42);
});
