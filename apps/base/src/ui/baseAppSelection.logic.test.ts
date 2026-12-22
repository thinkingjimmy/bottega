/**
 * [INPUT]: Base route strings (including explicit table-list and table-id routes) and catalog fixtures with renamed or replaced tables.
 * [OUTPUT]: Verifies explicit table selection stays on TableList on wide screens (>640px) and tableId routes match strictly by tableId without opening same-named replacements.
 * [POS]: Unit test for BaseApp table selection and fallback safety across narrow phones, landscape phones, and tablets.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BASE_TABLE_LIST_ROUTE,
  baseTableIdRoute,
  baseTargetFromRoute,
  baseTargetRoute,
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

it("resolves table-id routes strictly by tableId even when the table is renamed or deleted and a same-named replacement is first in the catalog", () => {
  const renamedCatalog = [
    { name: "Expenses", tableId: "tbl-replacement", views: [] },
    { name: "Archive", tableId: "tbl-orig", views: [{ id: "v-1" }] },
  ];

  const idRouteWithView = baseTargetRoute({ tableId: "tbl-orig", view: "v-1" });
  expect(idRouteWithView).toBe(`${baseTableIdRoute("tbl-orig")}/view/v-1`);
  const parsed = baseTargetFromRoute(idRouteWithView);
  expect(parsed).toEqual({ tableId: "tbl-orig", view: "v-1" });

  const renamedMatch = resolveBaseAppSelection({
    target: parsed,
    tables: renamedCatalog,
    usesTablePages: false,
  });
  expect(renamedMatch.showsTableList).toBe(false);
  expect(renamedMatch.active?.name).toBe("Archive");
  expect(renamedMatch.view).toBe("v-1");
  expect(renamedMatch.route).toBe("table/Archive/view/v-1");

  // Original table deleted after confirmation while a same-named replacement sits first -> TableList, never replacement.
  const deletedCatalog = [
    { name: "Expenses", tableId: "tbl-replacement", views: [] },
    { name: "Income", tableId: "tbl-income", views: [] },
  ];
  const deletedResult = resolveBaseAppSelection({
    target: baseTargetFromRoute(baseTableIdRoute("tbl-orig")),
    tables: deletedCatalog,
    usesTablePages: false,
  });
  expect(deletedResult.showsTableList).toBe(true);
  expect(deletedResult.active).toBeUndefined();
  expect(deletedResult.route).toBe(BASE_TABLE_LIST_ROUTE);
});
