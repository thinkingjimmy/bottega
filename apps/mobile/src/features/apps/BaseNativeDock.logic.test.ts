/**
 * [INPUT]: Base dock state fixtures across views, overlays, keyboards, and selection modes.
 * [OUTPUT]: Checks native dock visibility and suppression rules.
 * [POS]: Unit tests for BaseNativeDock.logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseDock } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import { resolveVisibleBaseDock } from "./BaseNativeDock.logic";

const actionsDock: BaseDock = {
  mode: "actions",
  items: [
    { id: "group" },
    { id: "find" },
    { id: "filter", active: true, count: 2 },
    { id: "fields", active: true },
    { id: "select" },
  ],
  canAdd: true,
};

it("hides the native Base dock when disabled, hidden, absent, or behind the keyboard", () => {
  expect(
    resolveVisibleBaseDock({ enabled: false, dock: actionsDock, keyboardVisible: false }),
  ).toBeNull();
  expect(resolveVisibleBaseDock({ enabled: true, dock: null, keyboardVisible: false })).toBeNull();
  expect(
    resolveVisibleBaseDock({ enabled: true, dock: { mode: "hidden" }, keyboardVisible: false }),
  ).toBeNull();
  expect(
    resolveVisibleBaseDock({ enabled: true, dock: actionsDock, keyboardVisible: true }),
  ).toBeNull();
  expect(
    resolveVisibleBaseDock({ enabled: true, dock: actionsDock, keyboardVisible: false }),
  ).toEqual({
    mode: "actions",
    items: [
      { id: "group" },
      { id: "filter", active: true, count: 2 },
      { id: "fields", active: true },
      { id: "select" },
    ],
    canAdd: true,
  });
  expect(
    resolveVisibleBaseDock({
      enabled: true,
      dock: { mode: "selection", count: 3 },
      keyboardVisible: false,
    }),
  ).toEqual({ mode: "selection", count: 3 });
});
