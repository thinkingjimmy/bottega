/**
 * [INPUT]: Local and remote App catalogs containing published and built-in entries.
 * [OUTPUT]: Checks that both directories show entries for the correct project and host.
 * [POS]: Unit tests for the shared App and Base catalog rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it } from "vite-plus/test";
import { directoryCatalogGroups, directoryEnvironmentIds } from "./AppDirectory.logic";

function app(project: string, extra: Partial<AppSummary> = {}): AppSummary {
  return {
    projectId: ProjectId.make(project),
    projectName: "Workspace",
    appId: "ledger",
    name: "Ledger",
    description: "",
    icon: "notebook-pen",
    pinned: false,
    builtIn: false,
    ...extra,
  };
}

it("separates published Apps from nonempty Base projects and preserves their hosts", () => {
  const primary = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");
  const localApp = app("local-project");
  const remoteApp = app("remote-project");
  const emptyBase = app("local-project", { appId: BOTTEGA_BASE_APP_ID, builtIn: true });
  const table = { name: "Tasks", description: "", pinned: false };
  const populatedBase = app("remote-project", {
    appId: BOTTEGA_BASE_APP_ID,
    builtIn: true,
    baseTables: [table],
  });
  const otherBuiltIn = app("local-project", {
    appId: "builtin",
    builtIn: true,
    baseTables: [table],
  });
  const ids = directoryEnvironmentIds(primary, [remote, primary]);
  const catalog = directoryCatalogGroups(ids, [
    AsyncResult.success([localApp, emptyBase, otherBuiltIn]),
    AsyncResult.success([remoteApp, populatedBase]),
  ]);

  expect(
    catalog.groups.map(({ environmentId, publishedApps, baseProjects }) => ({
      environmentId,
      publishedApps,
      baseProjects,
    })),
  ).toEqual([
    { environmentId: primary, publishedApps: [localApp], baseProjects: [] },
    {
      environmentId: remote,
      publishedApps: [remoteApp],
      baseProjects: [{ app: populatedBase, tables: [table] }],
    },
  ]);
  expect(catalog.hasBaseTables).toBe(true);
  expect(
    directoryCatalogGroups([primary], [AsyncResult.success([emptyBase, otherBuiltIn])])
      .hasBaseTables,
  ).toBe(false);
});
