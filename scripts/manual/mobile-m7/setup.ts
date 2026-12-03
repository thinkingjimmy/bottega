// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalFetch:off cryptoRandomUUID:off processEnv:off childProcess:off -- standalone manual node:test script, no Effect runtime
/**
 * [INPUT]: An isolated Bottega home, browser page and test-owned paths.
 * [OUTPUT]: Projects, seeded tables, and repeatable M6 acceptance artifacts.
 * [POS]: Project and App setup for the manual mobile acceptance check.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { FrameLocator, Page } from "playwright";
import { baseColumnAction, baseTableAction, rpc } from "./support.ts";

export type Project = { projectId: string; workspaceRoot: string };
export const baseId = "bottega.base";
export const createProject = (page: Page, name: string) =>
  rpc<Project>(page, "projects.createNew", { name });

/** Runs a table action, or a column action on `column` from the Fields menu. */
export async function tableAction(base: FrameLocator, name: string, column?: string) {
  if (column) await baseColumnAction(base, name, column);
  else await baseTableAction(base, name);
}

export const createEntries = (page: Page, projectId: string, name = "entries") =>
  rpc(page, "projectDb.migrate", {
    projectId,
    name: "create_entries",
    source: "agent",
    sql:
      'CREATE TABLE "' + name + '" (id INTEGER PRIMARY KEY, label TEXT NOT NULL, amount INTEGER);',
    tables: [{ name, description: "Records a label and amount." }],
  });

export const publishLedger = async (page: Page, project: Project, appId = "hello-app") => {
  const source = NodePath.resolve(import.meta.dirname, "fixtures/hello-app");
  const directory = NodePath.join(project.workspaceRoot, ".bottega", "apps", appId);
  await NodeFSP.cp(source, directory, { recursive: true });
  await rpc(page, "apps.publish", { projectId: project.projectId, appId });
};

export function report(scenario: string) {
  const directory = NodePath.resolve(import.meta.dirname, "reports", scenario);
  const checks: string[] = [];
  return {
    directory,
    checks,
    capture: async (page: Page, name: string) => {
      await NodeFSP.mkdir(directory, { recursive: true });
      await page.screenshot({
        path: NodePath.join(directory, name + ".png"),
        animations: "disabled",
      });
    },
    write: async (passed: boolean, failure?: unknown) => {
      await NodeFSP.mkdir(directory, { recursive: true });
      await NodeFSP.writeFile(
        NodePath.join(directory, "report.json"),
        JSON.stringify(
          {
            scenario,
            passed,
            checks,
            ...(failure === undefined
              ? {}
              : { error: failure instanceof Error ? failure.message : String(failure) }),
          },
          null,
          2,
        ) + "\n",
      );
    },
  };
}
