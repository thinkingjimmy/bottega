/**
 * [INPUT]: AgentDevice snapshots and visible text from the isolated iOS ledger.
 * [OUTPUT]: Checks for an editable ledger entry, native controls, and safe table actions.
 * [POS]: Snapshot checks used by the manual M7 journey.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeAssert from "node:assert/strict";
import type { Snapshot, SnapshotNode } from "../../mobile-e2e/checks.ts";

export interface IosNode extends SnapshotNode {
  readonly enabled?: boolean;
  readonly focused?: boolean;
  readonly value?: string;
}

// Raw snapshots can omit the viewport. The application frame uses the same point units.
export function screenSize(screen: { viewport?: Snapshot["viewport"]; nodes: readonly IosNode[] }) {
  const app = screen.nodes.find((node) => node.type === "Application")?.rect;
  const bounds = screen.viewport ?? (app?.x === 0 && app.y === 0 ? app : undefined);
  NodeAssert.ok(bounds && bounds.width > 0 && bounds.height > 0, "Missing iOS screen bounds");
  return { width: bounds.width, height: bounds.height };
}

function entryField(nodes: readonly IosNode[]) {
  const fields = nodes.filter((node) => node.type === "TextField" && node.label === "Entry");
  return fields.length === 1 ? fields[0] : undefined;
}

export function entryMatches(nodes: readonly IosNode[], expected: string) {
  return entryField(nodes)?.value === expected;
}

export function canTypeEntry(nodes: readonly IosNode[]) {
  const field = entryField(nodes);
  // WebKit reports focus before the simulator can dispatch keyboard events.
  return (
    field?.focused === true &&
    field.hittable === true &&
    field.enabled !== false &&
    !field.value &&
    nodes.some((node) => node.type === "Keyboard") &&
    nodes.some((node) => node.type === "Key" && node.hittable)
  );
}

function inWebView(nodes: readonly IosNode[], child: IosNode) {
  const seen = new Set<number>();
  let node: IosNode | undefined = child;
  while (node) {
    NodeAssert.ok(!seen.has(node.index), "Invalid accessibility tree");
    seen.add(node.index);
    if (node.type === "WebView") return true;
    const parent: number | undefined = node.parentIndex;
    if (parent === undefined) break;
    node = nodes.find((n) => n.index === parent);
    NodeAssert.ok(node, "Missing accessibility ancestor");
  }
  return false;
}

export function checkBaseToolbar(nodes: readonly IosNode[]) {
  const position = (label: string, web: boolean) => {
    const button = nodes.find((n) => n.type === "Button" && n.label === label && n.hittable);
    NodeAssert.ok(button?.rect, "Missing visible button " + label);
    NodeAssert.equal(inWebView(nodes, button), web, "Unexpected parent for " + label);
    return button.rect.y;
  };
  const row = position("Amount: 35", true);
  NodeAssert.equal(position("ID: 1", true), row);
  NodeAssert.equal(position("Label: Lunch", true), row);
  for (const label of ["Find records", "More actions"]) NodeAssert.ok(position(label, false) < row);
  for (const label of ["Group", "Filter", "Fields", "Select rows", "Add row"]) {
    NodeAssert.ok(position(label, false) > row);
  }
}

export interface ScreenText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

export function exportedCsv(nodes: readonly IosNode[], text: readonly ScreenText[], bytes: number) {
  // After loading, the share sheet can replace the extension with a document size.
  const sheet = nodes.some((n) => n.identifier === "ShareSheet.RemoteContainerView" && n.hittable);
  const title = nodes.some(
    (n) =>
      n.label === "entries.csv" ||
      (n.identifier === "UIActivityContentView" && n.label === "entries"),
  );
  const size = nodes.find((n) => n.identifier === "LP.CaptionBar.BottomCaption")?.label;
  const file = text.find(
    (n) =>
      n.y > 0.58 &&
      (n.text === "entries.csv" ||
        (n.text === "entries" && size === `Text Document · ${bytes} bytes`)),
  );
  NodeAssert.ok(sheet && title && file, "The iOS share sheet must match the exported CSV");
  return file;
}

const tableActions = ["Add to navigation", "Remove from navigation", "Export CSV"] as const;
export type TableAction = (typeof tableActions)[number];

export function nativeTableControls(nodes: readonly IosNode[]) {
  const controls = new Map<TableAction | "Close", string>();
  for (const node of nodes) {
    if (!node.hittable) continue;
    const action =
      node.label === "Close entries" || node.identifier?.startsWith("app-sheet-close-")
        ? "Close"
        : tableActions.find((label) => label === node.label);
    if (!action) continue;
    // A visible WebView action is a regression, not a missing accessibility label.
    NodeAssert.ok(!inWebView(nodes, node), "Unexpected WebView control " + action);
    if (node.type === "Button" && node.ref) controls.set(action, node.ref);
  }
  return controls;
}

/** Vision sometimes includes the row's leading symbol in the same text box. */
export function tableLabel(text: readonly ScreenText[], label: string) {
  const hits = text.filter((line) => line.text === label || line.text.endsWith(" " + label));
  NodeAssert.equal(hits.length, 1, "Expected a single visible " + label);
  return hits[0]!;
}

export function tableActionPosition(text: readonly ScreenText[], action: TableAction) {
  const find = (label: string) => tableLabel(text, label);
  const description = find("Table description");
  const hit = find(action);
  const remove = find("Delete table");
  NodeAssert.ok(text.some((line) => line.text === "entries" && line.y < description.y));
  NodeAssert.ok(find("Switch table").y < find("Export CSV").y);
  NodeAssert.ok(hit.y > description.y && hit.y < remove.y - 0.029, "Unsafe table action");
  return hit;
}
