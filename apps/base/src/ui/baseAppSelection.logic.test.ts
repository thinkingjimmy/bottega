/**
 * [INPUT]: Base route strings (including explicit table-list routes) and catalog fixtures with same-named replacement tables.
 * [OUTPUT]: Verifies explicit table selection stays on TableList on wide screens (>640px) without auto-opening tables[0].
 * [POS]: Unit test for BaseApp table selection and fallback safety across narrow phones, landscape phones, and tablets.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BASE_TABLE_LIST_ROUTE,
  baseTargetFromRoute,
  baseTableRoute,
} from "@t3tools/contracts/baseRoutes";
import { expect, it } from "vite-plus/test";

import { resolveBaseAppSelection } from "./baseAppSelection.logic.ts";

it("keeps explicit table-list routes on TableList on wide screens even when a same-named replacement is first in the catalog", () => {
  const tables = [
    { name: "Expenses", views: [] },
    { name: "Income", views: [] },
  ];

  const fallbackTarget = baseTargetFromRoute(BASE_TABLE_LIST_ROUTE);
  expect(fallbackTarget).toEqual({ tableList: true });

  const wideFallback = resolveBaseAppSelection({
    target: fallbackTarget,
    tables,
    usesTablePages: false,
  });
  expect(wideFallback.showsTableList).toBe(true);
  expect(wideFallback.active).toBeUndefined();
  expect(wideFallback.route).toBe(BASE_TABLE_LIST_ROUTE);

  // Explicit user selection exits TableList and opens the chosen table.
  const chosen = resolveBaseAppSelection({
    target: { table: "Income" },
    tables,
    usesTablePages: false,
  });
  expect(chosen.showsTableList).toBe(false);
  expect(chosen.active?.name).toBe("Income");
  expect(chosen.route).toBe(baseTableRoute("Income"));

  // Ordinary empty routes preserve existing wide-screen default selection and narrow-screen list.
  expect(
    resolveBaseAppSelection({ target: baseTargetFromRoute(""), tables, usesTablePages: false })
      .active?.name,
  ).toBe("Expenses");
  expect(
    resolveBaseAppSelection({ target: baseTargetFromRoute(""), tables, usesTablePages: true })
      .showsTableList,
  ).toBe(true);
});
