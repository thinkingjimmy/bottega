/**
 * [INPUT]: The M7 simulator session and a saved row in Hello Ledger.
 * [OUTPUT]: Native Base controls, real CSV export and table shortcut evidence.
 * [POS]: Base portion of the manual iOS M7 journey.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The iOS release check reads the simulator's own export.
import * as NodeAssert from "node:assert/strict";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { BUNDLE_ID, run } from "../../mobile-e2e/device.ts";
import {
  checkBaseToolbar,
  exportedCsv,
  nativeTableControls,
  tableActionPosition,
  tableLabel,
  type TableAction,
} from "./ios-controls.ts";
import type { IosSession } from "./ios-session.ts";

async function verifyExport(session: IosSession, newEntry: string) {
  const { device, directory, phone, capture, snapshot, save, readText, tap } = session;
  const panel = 'id="ShareSheet.RemoteContainerView"';
  await phone(["wait", panel, "20000"]);
  await session.waitText("Save to Files");
  await phone(["wait", "stable"]);
  await capture("base-csv-share");
  const share = await snapshot("csv-share-sheet");
  const text = await readText("base-csv-share");
  await save("base-csv-text", text);
  NodeAssert.ok(
    share.nodes.some(
      (n) =>
        n.label === "dismiss popup" &&
        n.hittable &&
        n.rect?.x === 0 &&
        n.rect.y === 0 &&
        n.rect.width === share.viewport.width &&
        n.rect.height === share.viewport.height,
    ),
  );

  const { stdout } = await run("xcrun", ["simctl", "get_app_container", device, BUNDLE_ID, "data"]);
  const container = await NodeFSP.realpath(stdout.trim());
  NodeAssert.ok(container.split(NodePath.sep).includes(device));
  const cache = NodePath.join(container, "Library", "Caches", "t3-attachment-downloads");
  const files = await Array.fromAsync(NodeFSP.glob("*/entries.csv", { cwd: cache }));
  NodeAssert.equal(files.length, 1, "Run M7 on a fresh isolated simulator");
  const source = NodePath.join(cache, files[0]!);
  NodeAssert.equal(await NodeFSP.realpath(source), source);
  const csv = await NodeFSP.readFile(source);
  await NodeFSP.writeFile(NodePath.join(directory, "entries.csv"), csv);
  NodeAssert.equal(
    csv.toString("utf8"),
    [
      '"id","label","amount","category","receipt","notes"',
      '1,"Lunch",35,,,',
      '2,"' + newEntry + '",,,,',
      "",
    ].join("\r\n"),
  );
  const file = exportedCsv(share.nodes, text, csv.byteLength);
  await tap(share, { x: 0.5, y: file.y * 0.7 });
  await phone(["wait", "absent", panel, "12000"]);
  session.checks.push(
    "Native Base exported the original six fields and both records to entries.csv through the iOS share sheet.",
  );
}

export function tableActions(session: IosSession) {
  const { phone, capture, button, snapshot, readText, tap, save, checks, waitText } = session;
  let count = 0;
  async function show(pin: Exclude<TableAction, "Export CSV">, action?: TableAction) {
    await phone(["wait", "stable"]);
    await phone(["wait", 'role=button label="More actions"', "12000"]);
    await button("More actions");
    await waitText("Export CSV");
    await phone(["wait", "stable"]);
    const name = "base-sheet-" + String(++count);
    await capture(name);
    const sheet = await snapshot(name + "-raw", "--raw", "--force-full");
    const native = nativeTableControls(sheet.nodes);
    const control = native.get(action ?? "Close");
    async function sheetText() {
      const text = await readText(name);
      await save(name + "-text", text);
      return text;
    }
    if (control) {
      if (!action && !native.has(pin)) tableLabel(await sheetText(), pin);
      await session.press("@" + control);
    } else {
      // Some iOS sheet hosts expose only the underlying table to accessibility.
      const text = await sheetText();
      const pinPosition = tableActionPosition(text, pin);
      if (action) {
        await tap(sheet, action === pin ? pinPosition : tableActionPosition(text, action));
      } else {
        const header = text.filter((n) => n.text === "entries").sort((a, b) => b.y - a.y)[0];
        NodeAssert.ok(header && header.y < pinPosition.y);
        // Dismiss via the exposed backdrop above the title, never near Delete table.
        await tap(sheet, { x: header.x, y: header.y / 2 });
      }
    }
    if (action) return;
    await phone(["wait", "stable"]);
    await phone(["wait", "absent", 'role=button label="Export CSV"', "10000"]);
    await phone(["wait", 'role=button label="More actions"', "12000"]);
  }
  return {
    async exportAndPin(newEntry: string) {
      await waitText("Records household expenses.");
      await phone(["wait", "stable"]);
      await capture("base-tables");
      await phone(["find", "text", "Records household expenses.", "click", "--first"]);
      await waitText("Lunch");
      await capture("base-rows");
      checks.push("Native Base opened the project table and read the seeded row.");
      await phone(["wait", 'role=button label="Add row"', "12000"]);
      checkBaseToolbar((await snapshot("base-toolbar")).nodes);
      await capture("native-base-dock");
      checks.push("The native Base toolbar surrounds the table WebView and includes Add row.");
      await show("Add to navigation", "Export CSV");
      await verifyExport(session, newEntry);
      await show("Add to navigation", "Add to navigation");
      await show("Remove from navigation");
      await button("Back");
      await waitText("Records household expenses.");
      await button("Back");
    },
    async unpin() {
      await waitText("Lunch");
      await show("Remove from navigation", "Remove from navigation");
      await show("Add to navigation");
      await button("Back");
    },
  };
}
