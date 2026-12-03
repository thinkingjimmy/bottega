/**
 * [INPUT]: Two projects on one host with different pins for the same Base table.
 * [OUTPUT]: Checks that only the active project's actionable shortcut is toggled.
 * [POS]: Unit tests for mobile App route shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_APP_ID, ProjectId, type AppSummary } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { resolveAppShortcutPin } from "./AppRouteScreen.logic";

it("reads Base pins from the active project in a host-wide catalog", () => {
  const app: AppSummary = {
    projectId: ProjectId.make("active"),
    appId: BOTTEGA_BASE_APP_ID,
    projectName: "Active",
    name: "Base",
    description: "",
    icon: "table",
    pinned: false,
    builtIn: true,
  };
  const table = "Open orders";
  const other = { ...app, projectId: ProjectId.make("other"), baseTablePins: [table] };
  const active = { ...app, baseTablePins: ["Invoices"] };
  const catalog = [other, active];

  expect(resolveAppShortcutPin(app, table, true, catalog)).toEqual({
    pinned: false,
    input: {
      projectId: app.projectId,
      appId: app.appId,
      pinned: true,
      route: "table/Open%20orders",
    },
  });
  expect(resolveAppShortcutPin(app, "Invoices", true, catalog)?.input.pinned).toBe(false);
  expect(resolveAppShortcutPin(app, table, false, catalog)).toBeNull();
  expect(resolveAppShortcutPin(app, table, true, null)).toBeNull();
  expect(resolveAppShortcutPin(app, undefined, true, catalog)).toBeNull();
});
