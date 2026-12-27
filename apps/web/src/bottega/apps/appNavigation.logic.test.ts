/**
 * [INPUT]: A Base App summary and its project catalog's current table pins.
 * [OUTPUT]: Checks that pinning and unpinning target the selected table.
 * [POS]: Unit tests for pins from the Base directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import { appSidebarPin, resolveEmbedOrigin } from "./appNavigation.logic";

it("omits custom desktop protocol origins from embedOrigin (F1)", () => {
  expect(resolveEmbedOrigin({ protocol: "bottega:", origin: "bottega://app" })).toBeUndefined();
  expect(
    resolveEmbedOrigin({ protocol: "bottega-dev:", origin: "bottega-dev://app" }),
  ).toBeUndefined();
  expect(resolveEmbedOrigin({ protocol: "https:", origin: "https://bottega.example" })).toBe(
    "https://bottega.example",
  );
  expect(resolveEmbedOrigin({ protocol: "http:", origin: "http://127.0.0.1:5173" })).toBe(
    "http://127.0.0.1:5173",
  );
});

it("uses live project pins and toggles only the selected Base table", () => {
  const selectedTable = "Open orders";
  const app: AppSummary = {
    projectId: ProjectId.make("workspace"),
    appId: BOTTEGA_BASE_APP_ID,
    projectName: "Workspace",
    name: "Base",
    description: "",
    icon: "table",
    builtIn: true,
    pinned: false,
    baseTablePins: [selectedTable],
  };
  const current = { ...app, baseTablePins: ["Invoices"] };

  expect(appSidebarPin(app, selectedTable, [current])).toEqual({
    added: false,
    input: {
      projectId: app.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      pinned: true,
      route: "table/Open%20orders",
    },
  });
  expect(appSidebarPin(app, "Invoices", [current])).toEqual({
    added: true,
    input: {
      projectId: app.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      pinned: false,
      route: "table/Invoices",
    },
  });
});
