/**
 * [INPUT]: Focus, keyboard and WebView states observed in the iOS release check.
 * [OUTPUT]: Regression checks for the M7 control selection and evidence.
 * [POS]: CI checks for the manual iOS journey. They do not need a simulator.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeAssert from "node:assert/strict";
import { expect, it } from "vite-plus/test";
import {
  canTypeEntry,
  entryMatches,
  exportedCsv,
  screenSize,
  checkBaseToolbar,
  nativeTableControls,
  tableActionPosition,
  type IosNode,
  type ScreenText,
} from "./manual/mobile-m7/ios-controls.ts";

it("uses the app bounds when a raw sheet snapshot omits its viewport", () => {
  const viewport = { width: 402, height: 874 };
  const app = { index: 0, type: "Application", rect: { ...viewport, x: 0, y: 0 } };
  expect(screenSize({ nodes: [app] })).toEqual(viewport);
  expect(screenSize({ viewport, nodes: [] })).toEqual(viewport);
  expect(() => screenSize({ nodes: [{ ...app, type: "Button" }] })).toThrow(/bounds/);
});

it("checks the exported byte count when iOS hides the filename extension", () => {
  const panel = { index: 0, identifier: "ShareSheet.RemoteContainerView", hittable: true };
  const title = { index: 1, identifier: "UIActivityContentView", label: "entries" };
  const file = { text: "entries.csv", x: 0.35, y: 0.64 };
  const size = {
    index: 2,
    identifier: "LP.CaptionBar.BottomCaption",
    label: "Text Document · 105 bytes",
  };
  const short = { ...file, text: "entries" };
  expect(exportedCsv([panel, title], [file], 105)).toEqual(file);
  expect(exportedCsv([panel, { ...title, label: file.text }], [file], 105)).toEqual(file);
  expect(exportedCsv([panel, title, size], [short], 105)).toEqual(short);
  expect(() => exportedCsv([panel, title, size], [short], 104)).toThrow();
  expect(() => exportedCsv([panel, title], [short], 105)).toThrow();
  expect(() => exportedCsv([title], [file], 105)).toThrow();
  expect(() => exportedCsv([panel, title], [{ ...file, text: "entries.txt" }], 105)).toThrow();
});

it("a focused WebView text field can still lack keyboard focus", () => {
  const entry: IosNode = {
    index: 0,
    type: "TextField",
    label: "Entry",
    focused: true,
    hittable: true,
    enabled: true,
  };
  const keyboard: IosNode[] = [
    { index: 1, type: "Keyboard" },
    { index: 2, type: "Key", label: "C", parentIndex: 1, hittable: true },
  ];
  NodeAssert.equal(canTypeEntry([entry]), false);
  NodeAssert.equal(canTypeEntry([entry, ...keyboard]), true);
  NodeAssert.equal(canTypeEntry([{ ...entry, value: "unfinished" }, ...keyboard]), false);
  NodeAssert.equal(canTypeEntry([{ ...entry, focused: false }, ...keyboard]), false);
  const filled = { ...entry, value: "Coffee" };
  NodeAssert.equal(entryMatches([filled], "Coffee"), true);
  NodeAssert.equal(entryMatches([entry], "Coffee"), false);
  NodeAssert.equal(entryMatches([{ ...filled, value: "Coff" }], "Coffee"), false);
  NodeAssert.equal(entryMatches([filled, filled], "Coffee"), false);
});

it("Base keeps its toolbar and sheet actions outside the table WebView", () => {
  const nodes: IosNode[] = [
    { index: 0, type: "Application" },
    { index: 1, type: "WebView", parentIndex: 0 },
    { index: 2, type: "Other", parentIndex: 1 },
  ];
  const buttons = (parentIndex: number, y: number, labels: string[]) =>
    labels.forEach((label) =>
      nodes.push({
        index: nodes.length,
        ref: "e" + nodes.length,
        parentIndex,
        type: "Button",
        hittable: true,
        label,
        rect: { x: 0, y, width: 70, height: 40 },
      }),
    );
  buttons(0, 20, ["Find records", "More actions"]);
  buttons(2, 90, ["ID: 1", "Label: Lunch", "Amount: 35"]);
  buttons(0, 180, ["Group", "Filter", "Fields", "Select rows", "Add row"]);
  checkBaseToolbar(nodes);
  const move = (label: string, parentIndex: number) =>
    nodes.map((node) => (node.label === label ? { ...node, parentIndex } : node));
  NodeAssert.throws(() => checkBaseToolbar(move("Amount: 35", 0)), /Unexpected parent/);
  NodeAssert.throws(() => checkBaseToolbar(move("Add row", 2)), /Unexpected parent/);
  buttons(2, 140, ["Export CSV"]);
  NodeAssert.throws(() => nativeTableControls(nodes), /WebView/);
  NodeAssert.equal(nativeTableControls(move("Export CSV", 0)).get("Export CSV"), nodes.at(-1)?.ref);
});

it("a table sheet only allows unambiguous actions clear of Delete table", () => {
  const line = (text: string, y: number): ScreenText => ({ text, x: 0.3, y });
  const sheet = [
    line("entries", 0.32),
    line("Table description", 0.4),
    line("• Add to navigation", 0.49),
    line("& Switch table", 0.54),
    line("* Export CSV", 0.82),
  ];
  const valid = [...sheet, line("Delete table", 0.91)];
  NodeAssert.equal(tableActionPosition(valid, "Export CSV").y, 0.82);
  NodeAssert.throws(
    () => tableActionPosition([...sheet, line("Delete table", 0.83)], "Export CSV"),
    /Unsafe/,
  );
  NodeAssert.throws(
    () => tableActionPosition([...valid, line("Export CSV", 0.61)], "Export CSV"),
    /single/,
  );
});
