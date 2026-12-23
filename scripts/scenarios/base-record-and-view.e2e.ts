// oxlint-disable effecttsgo/global-fetch -- Project discovery reads the server's own snapshot route.
// A reply to a Base command opens an existing ledger beside the chat, including after a reload.
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { makeState, rpcClient, runPromise, test, WEB } from "./t3.ts";

const seed = (origin: string, projectId: string) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, origin);
        const id = ProjectId.make(projectId);
        yield* client[WS_METHODS.projectDbMigrate]({
          projectId: id,
          name: "create_entries",
          sql: "CREATE TABLE entries (id INTEGER PRIMARY KEY, item TEXT NOT NULL, amount REAL NOT NULL)",
          source: "agent",
          tables: [{ name: "entries", description: "Shared list of expenses." }],
        });
        yield* client[WS_METHODS.projectDbExec]({
          projectId: id,
          sql: "INSERT INTO entries (item, amount) VALUES ('Lunch', 35)",
          source: "agent",
        });
      }),
    ),
  );

test(
  "A Base table is created, opened, and survives a reload in another view",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const workspace = await t3.project("demo");
    const origin = app.baseUrl ?? "";
    const { cli } = makeState(T3_HOME);
    const token = (
      await runPromise(cli(["auth", "session", "issue", "--token-only"]))
    ).stdout.trim();
    const snapshot = (await (
      await fetch(`${origin}/api/projects`, { headers: { authorization: `Bearer ${token}` } })
    ).json()) as { projects: Array<{ id: string; workspaceRoot: string }> };
    const project = snapshot.projects.find((entry) => entry.workspaceRoot === workspace);
    if (!project) throw new Error("The seeded project is missing from the snapshot.");
    await seed(origin, project.id);

    const thread = await t3.thread({
      project: workspace,
      title: "Ledger chat",
      messages: [
        "[Use Base to record](t3-context://v1/bottega-skill/bottega-skill_use-base) Show my ledger",
      ],
    });

    await t3.open(thread);
    const openBase = screen.getByRole("button", "Open Base", { exact: true });
    await expect(openBase).toBeVisible();
    await app.screenshot("base-reply");
    await openBase.tap();

    const frame = browser.frameLocator('[data-app-surface="panel"] iframe');
    await expect(frame.getByRole("table", "entries")).toBeVisible();
    await expect(frame.getByText("Lunch")).toBeVisible();
    await app.screenshot("base-table");

    await frame.getByRole("button", "New view").tap();
    await frame.getByRole("menuitem", "Gallery").tap();
    await expect(frame.getByText("Lunch")).toBeVisible();
    await app.screenshot("base-gallery");

    await browser.evaluate(() => {
      location.reload();
      return null;
    });
    await expect(frame.getByRole("table", "entries")).toBeVisible();
  },
);
