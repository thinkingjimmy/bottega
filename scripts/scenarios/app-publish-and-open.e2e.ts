// oxlint-disable effecttsgo/node-builtin-import -- The scenario stages the App fixture on disk.
// oxlint-disable effecttsgo/global-fetch -- Project discovery reads the server's own snapshot route.
// An agent writes an App into a project, publishes it, and the user opens it beside a chat:
// the frame shows the App, a row written through the App survives a reload of its document.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { makeState, rpcClient, runPromise, test, WEB } from "./t3.ts";

const appId = "hello-app";
const fixture = NodePath.join(
  import.meta.dirname,
  "..",
  "manual",
  "mobile-m7",
  "fixtures",
  "hello-app",
);

const publish = (origin: string, projectId: string) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, origin);
        return yield* client[WS_METHODS.appsPublish]({
          projectId: ProjectId.make(projectId),
          appId,
        });
      }),
    ),
  );

test(
  "An App is published and opened beside a chat, and its rows survive a reload",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const workspace = await t3.project("demo");
    const work = NodePath.join(workspace, ".bottega", "apps", appId);
    await NodeFSP.mkdir(work, { recursive: true });
    for (const file of ["app.json", "index.html", "app.js"])
      await NodeFSP.copyFile(NodePath.join(fixture, file), NodePath.join(work, file));
    const thread = await t3.thread({ project: workspace, title: "Ledger chat", messages: ["hi"] });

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

    const published = await publish(origin, project.id);
    expect(published.version).toBe(1);

    await t3.open(thread);
    await screen.getByRole("button", "Toggle right panel").tap();
    await screen.getByLabel("Open a surface").getByRole("button", "App").tap();
    await screen.getByRole("menuitem", "Hello Ledger").tap();

    const frame = browser.frameLocator('[data-app-surface="panel"] iframe');
    await expect(frame.getByRole("heading", "Hello Ledger")).toBeVisible();
    await frame.getByLabel("Entry").fill("First sale");
    await frame.getByRole("button", "Add entry").tap();
    await expect(frame.getByRole("listitem").getByText("First sale")).toBeVisible();
    await app.screenshot("app-open");

    await browser.evaluate(() => {
      location.reload();
      return null;
    });
    await expect(frame.getByRole("heading", "Hello Ledger")).toBeVisible();
    await expect(frame.getByRole("listitem").getByText("First sale")).toBeVisible();
    await app.screenshot("after-reload");
  },
);
