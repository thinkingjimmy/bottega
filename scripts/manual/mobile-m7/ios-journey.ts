/**
 * [INPUT]: A paired iOS simulator and the isolated desktop ledger.
 * [OUTPUT]: The pinned Apps journey, keyboard readiness and independent write evidence.
 * [POS]: Native navigation before and after M7's shared timed write.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The M7 host is a standalone Node program.
import * as NodeAssert from "node:assert/strict";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import type { Page } from "playwright";
import { run } from "../../mobile-e2e/device.ts";
import { tableActions } from "./ios-base.ts";
import { canTypeEntry, entryMatches } from "./ios-controls.ts";
import type { IosSession } from "./ios-session.ts";
import type { Project } from "./setup.ts";
import { rpc } from "./support.ts";

const chatTitle = "Check project Base";
export async function seedBaseReply(root: string, home: string, project: Project) {
  await run(
    process.execPath,
    [
      NodePath.join(root, "apps/server/src/bin.ts"),
      "thread",
      "start",
      project.workspaceRoot,
      "[Use Base to record](t3-context://v1/bottega-skill/bottega-skill_use-base) Show my ledger",
      "--title",
      chatTitle,
      "--provider",
      "devReplay",
      "--model",
      "multi-turn",
      "--wait",
      "--json",
      "--base-dir",
      home,
    ],
    { cwd: root, timeoutMs: 90_000 },
  );
}

export async function iosJourney(session: IosSession, desktop: Page, project: Project) {
  const { phone, press, button, capture, snapshot, waitText, checks } = session;
  const { projectId } = project;
  const { environment } = await rpc<{ environment: { environmentId: string } }>(
    desktop,
    "server.getConfig",
  );
  const scope = environment.environmentId + ":" + projectId;
  const card = (key: string) => 'id="pinned-floor-card-' + key + '"';
  const ledger = card("app:" + scope + ":hello-app");
  const base = card("base-app:" + scope);
  const table = card("base:" + scope + ":entries");
  const header = 'id="pinned-floor-return-header"';
  const threads = 'id="workspace-tab-threads"';
  const wait = (target: string) => phone(["wait", target, "18000"]);
  const absent = (target: string) => phone(["wait", "absent", target, "12000"]);
  const showPins = async () => {
    await phone(["wait", "stable"]);
    const screen = await snapshot(undefined, "-i");
    if (!screen.nodes.some((n) => n.identifier === "pinned-floor-return-header" && n.hittable)) {
      await wait(threads);
      await wait('id="workspace-tab-space"');
      const { width, height } = screen.viewport;
      const x = String(Math.round(width / 2));
      await phone([
        "swipe",
        x,
        String(Math.round(height / 3)),
        x,
        String(Math.round(height * 0.82)),
        "--settle",
      ]);
    }
    await wait(header);
    await phone(["wait", "stable"]);
  };
  const openLedger = async () => {
    await wait(ledger);
    await press(ledger);
    await waitText("Lunch");
  };
  const ledgerPinned = async () => {
    const apps = await rpc<{ appId: string; projectId: string; pinned: boolean }[]>(
      desktop,
      "apps.list",
      { projectId },
    );
    const app = apps.find((a) => a.appId === "hello-app" && a.projectId === projectId);
    NodeAssert.ok(app, "The project must still contain Hello Ledger");
    return app.pinned;
  };

  return {
    async enterRecord(value: string) {
      const home = await snapshot("home-controls", "-i");
      NodeAssert.ok(home.nodes.some((n) => n.identifier === "workspace-tab-space"));
      NodeAssert.ok(!home.nodes.some((n) => n.type === "Button" && n.label === "Bottega, Threads"));
      await showPins();
      await wait(ledger);
      await absent(base);
      await capture("before-pinning-base");
      await snapshot("initial-pins", "-i");
      await openLedger();
      const entry = 'role=text-field label="Entry"';
      await phone(["wait", "stable"]);
      await wait(entry);
      const before = await snapshot("entry-available", "--raw", "--force-full");
      const fields = before.nodes.filter((n) => n.type === "TextField" && n.label === "Entry");
      NodeAssert.ok(fields.length === 1 && fields[0]?.hittable && !fields[0].value);
      NodeAssert.ok(
        before.nodes.some((n) => n.type === "Button" && n.label === "Add entry" && n.enabled),
      );
      await phone(["press", entry, "--settle"]);
      // In the raw tree this is the keyboard's delete key, not the table's Delete action.
      await phone(["wait", 'id="delete" hittable=true', "12000", "--raw"]);
      await phone(["wait", "stable"]);
      await capture("entry-ready");
      const ready = await snapshot("entry-ready", "--raw", "--force-full");
      NodeAssert.ok(
        canTypeEntry(ready.nodes),
        "The Entry field or its software keyboard is not ready",
      );
      await phone(["type", value]);
      const typed = await snapshot("entry-typed", "--raw", "--force-full");
      NodeAssert.ok(entryMatches(typed.nodes, value), "The Entry field lost input before submit");
    },
    async checkShortcuts(linkedThread: string, newEntry: string) {
      await button("Back");
      await phone(["wait", "stable"]);
      if (
        (await snapshot(undefined, "-i")).nodes.some(
          (n) => n.identifier === "pinned-floor-return-header" && n.hittable,
        )
      ) {
        await press(header);
        await absent(header);
      }
      await wait(threads);
      await waitText(chatTitle);
      const chat = (await snapshot(undefined, "-i")).nodes.find(
        (n) => n.type === "Cell" && n.label?.includes(chatTitle),
      );
      NodeAssert.ok(chat?.ref, "Missing the Base conversation");
      await press("@" + chat.ref);
      await wait('role=button label="Open Base"');
      await capture("base-reply-entry");
      await button("Open Base");
      await waitText("Records household expenses.");
      await button("Add to navigation");
      await wait('role=button label="Remove from navigation"');
      await capture("pinned-base-from-reply");
      await button("Back");
      await wait('role=button label="Open Base"');
      await phone(["back", "--in-app"]);
      await waitText(linkedThread);
      checks.push("Opened the unpinned Base from a chat reply and pinned it from the table list.");
      await showPins();
      await wait(base);
      await wait(ledger);
      await capture("projects-and-apps");
      await snapshot("project-apps-menu", "-i");
      checks.push(
        "The two-PR thread was visible and pulling down on Chats showed Base and Hello Ledger.",
      );
      await press(base);
      const actions = tableActions(session);
      await actions.exportAndPin(newEntry);
      await showPins();
      await wait(table);
      await snapshot("pinned-table", "-i");
      await press(table);
      await actions.unpin();
      await showPins();
      await absent(table);
      await wait(ledger);
      await snapshot("unpinned-table", "-i");
      checks.push("Added, reopened and removed the table shortcut without losing the App.");
      await openLedger();
      await wait('role=button label="Remove from navigation"');
      await button("Remove from navigation");
      await wait('role=button label="Add to navigation"');
      NodeAssert.equal(await ledgerPinned(), false);
      await button("Back");
      await showPins();
      await wait(base);
      await absent(ledger);
      await capture("unpinned-app");
      // iOS has no All Apps shortcut here. Restore it from the paired desktop.
      await rpc(desktop, "apps.pin", { projectId, appId: "hello-app", pinned: true });
      NodeAssert.equal(await ledgerPinned(), true);
      await openLedger();
      checks.push(
        "The phone removed Ledger from Pinned and reopened it after the desktop restored the shortcut.",
      );
    },
  };
}

export async function verifyWrite(
  session: IosSession,
  desktop: Page,
  project: Project,
  home: string,
  newEntry: string,
  syncDurationMs: number,
) {
  const projectId = project.projectId;
  const sql = "SELECT id, label, amount FROM entries ORDER BY id";
  const expected = [
    [1, "Lunch", 35],
    [2, newEntry, null],
  ];
  const { rows } = await rpc<{ rows: { id: number; label: string; amount: number | null }[] }>(
    desktop,
    "projectDb.query",
    { projectId, sql, params: [] },
  );
  NodeAssert.deepEqual(
    rows.map((r) => [r.id, r.label, r.amount]),
    expected,
  );
  await session.save("project-database-readback", {
    projectId,
    syncDurationMs,
    rows,
    readMethod: "projectDb.query",
    seenOnDesktop: true,
  });
  const dbFile = await NodeFSP.realpath(
    NodePath.join(project.workspaceRoot, ".bottega", "data.db"),
  );
  const fixture = await NodeFSP.realpath(home);
  NodeAssert.ok(
    dbFile.startsWith(fixture + NodePath.sep),
    "The ledger must belong to this isolated fixture",
  );
  using db = new NodeSqlite.DatabaseSync(dbFile, { readOnly: true });
  const persisted = db
    .prepare(sql)
    .all()
    .map((r) => [r.id, r.label, r.amount]);
  NodeAssert.deepEqual(persisted, expected);
  await session.save("database-readback", { projectId, mode: "SQLite read-only", rows: persisted });
}

export async function checkAttachments(session: IosSession) {
  await session.button("Add attachment");
  await session.waitText("Photo Library");
  await session.waitText("Choose Files");
  const controls = await session.snapshot("composer-attachments-tree", "-i");
  for (const label of ["Create App", "Design options first", "Use Base to record"]) {
    NodeAssert.ok(
      !controls.nodes.some((n) => n.label === label),
      "Unexpected iOS creation action " + label,
    );
  }
  await session.capture("composer-attachments");
  session.checks.push(
    "The iOS attachment menu offered Photo Library and Choose Files and omitted Android-only creation actions.",
  );
}
