/**
 * [INPUT]: Canonical thread action menu states from buildThreadActionMenuItems.
 * [OUTPUT]: Coverage of quick-action availability, action icons, and menu grouping.
 * [POS]: Verifies formatBottegaThreadContextMenu across Settings pop-out states, permissions, and edge cases.
 * [PROTOCOL]: Update this header when making changes.
 */
import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadActionMenuItems,
  type ThreadActionMenuState,
} from "~/components/threadActionMenu.logic";
import { formatBottegaThreadContextMenu } from "./threadContextMenu";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: "main",
  projectFilter: { label: "bottega", isActive: false },
  grouped: false,
  groups: [],
  canMoveWorkspace: true,
  canPopout: true,
  isPoppedOut: false,
  isPinned: false,
  isSettled: false,
  autoSettleEnabled: true,
  isSnoozed: false,
  canSnoozeNow: true,
  isRegeneratingTitle: false,
  isRunning: false,
  hasCompletedRun: true,
  supports: {
    settlement: true,
    autoSettleOptOut: true,
    snooze: true,
    pinning: true,
    titleRegeneration: true,
  },
  snoozePresets: [
    { id: "hour", label: "In 1 hour", whenLabel: "3:00 PM", snoozedUntil: "2026-08-07T15:00:00Z" },
  ],
};

describe("formatBottegaThreadContextMenu", () => {
  it("adapts the top quick-action bar between 4, 3, 2, and 0 tiles based on pop-out setting and thread state", () => {
    const four = formatBottegaThreadContextMenu(buildThreadActionMenuItems(baseState), mSource);
    expect(four.filter((item) => item.quickAction).map((item) => item.id)).toEqual([
      "pin",
      "settle",
      "mark-unread",
      "popout",
    ]);
    expect(four.filter((item) => item.quickAction).map((item) => item.icon)).toEqual([
      "pin",
      "circle-check",
      "mail",
      "square-arrow-out-up-right",
    ]);
    expect(four.some((item) => item.quickAction && item.checked)).toBe(false);

    const active = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({
        ...baseState,
        isPinned: true,
        isSettled: true,
        isPoppedOut: true,
      }),
      mSource,
    );
    expect(active.filter((item) => item.quickAction).map((item) => item.icon)).toEqual([
      "pin-off",
      "undo-2",
      "mail",
      "square-arrow-down-left",
    ]);
    expect(active.some((item) => item.quickAction && item.checked)).toBe(false);

    const threeNoPopout = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({ ...baseState, canPopout: false }),
      mSource,
    );
    expect(threeNoPopout.filter((item) => item.quickAction).map((item) => item.id)).toEqual([
      "pin",
      "settle",
      "mark-unread",
    ]);

    const twoRunningNoPopout = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({ ...baseState, canPopout: false, isRunning: true }),
      mSource,
    );
    expect(twoRunningNoPopout.filter((item) => item.quickAction).map((item) => item.id)).toEqual([
      "pin",
      "settle",
    ]);

    // A single eligible quick action falls back to a regular list row instead of a 1-tile bar.
    const singleFallback = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({
        ...baseState,
        canPopout: false,
        hasCompletedRun: false,
        supports: { ...baseState.supports, pinning: false },
      }),
      mSource,
    );
    expect(singleFallback.filter((item) => item.quickAction)).toEqual([]);
    expect(singleFallback[0]?.id).toBe("settle");
  });

  it("places Project settings before More outside More, and keeps Organize/More compact", () => {
    const formatted = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems(baseState),
      mSource,
    );
    const topIds = formatted.map((item) => item.id);
    expect(topIds).toEqual([
      "pin",
      "settle",
      "mark-unread",
      "popout",
      "snooze",
      "rename",
      "organize",
      "copy-thread",
      "copy",
      "project-settings",
      "more",
      "archive",
      "delete",
    ]);

    const archive = formatted.find((item) => item.id === "archive");
    expect(archive?.separatorBefore).toBe(true);

    const copyThread = formatted.find((item) => item.id === "copy-thread");
    expect(copyThread?.separatorBefore).toBe(true);
    const copy = formatted.find((item) => item.id === "copy");
    expect(copy?.children?.map((child) => child.id)).toEqual([
      "copy-path",
      "copy-branch",
      "copy-thread-id",
    ]);

    const more = formatted.find((item) => item.id === "more");
    expect(more?.children?.map((child) => child.id)).toEqual([
      "regenerate-title",
      "auto-settle",
      "filter-by-project",
    ]);
    expect(
      more?.children
        ?.find((child) => child.id === "auto-settle")
        ?.children?.map((child) => ({ id: child.id, checked: child.checked })),
    ).toEqual([
      { id: "auto-settle:enabled", checked: true },
      { id: "auto-settle:disabled", checked: false },
    ]);

    const organize = formatted.find((item) => item.id === "organize");
    expect(organize?.children?.map((child) => child.id)).toEqual([
      "group",
      "move-workspace",
      "new-thread-on-branch",
    ]);
  });

  it("unwraps single-child More/Organize and preserves Auto-settle submenu choices", () => {
    const { grouped: _grouped, ...withoutGroup } = baseState;
    const formatted = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({
        ...withoutGroup,
        branch: null,
        canMoveWorkspace: false,
        projectFilter: null,
        autoSettleEnabled: false,
        supports: { ...baseState.supports, titleRegeneration: false },
      }),
      mSource,
    );
    expect(formatted.some((item) => item.id === "organize")).toBe(false);
    expect(formatted.some((item) => item.id === "more")).toBe(false);
    const autoSettle = formatted.find((item) => item.id === "auto-settle");
    expect(
      autoSettle?.children?.map((child) => ({ id: child.id, checked: child.checked })),
    ).toEqual([
      { id: "auto-settle:enabled", checked: false },
      { id: "auto-settle:disabled", checked: true },
    ]);
  });

  it("preserves keyboard shortcut details on quick-action tiles and submenu items only when shortcutLabel is provided", () => {
    const withoutShortcuts = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({ ...baseState, canPopout: true }),
      mSource,
    );
    expect(withoutShortcuts.find((item) => item.id === "pin")?.detail).toBeUndefined();
    expect(withoutShortcuts.find((item) => item.id === "settle")?.detail).toBeUndefined();

    const formatted = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({
        ...baseState,
        canPopout: true,
        shortcutLabel: (command) =>
          command === "thread.pin"
            ? "⇧⌘P"
            : command === "thread.settle"
              ? "⇧⌘S"
              : command === "thread.toggleRead"
                ? "⌃⇧U"
                : command === "thread.regenerateTitle"
                  ? "⇧⌘R"
                  : null,
      }),
      mSource,
    );
    expect(formatted.find((item) => item.id === "pin")?.detail).toBe("⇧⌘P");
    expect(formatted.find((item) => item.id === "settle")?.detail).toBe("⇧⌘S");
    // Mark unread is one-way while thread.toggleRead toggles, so it never advertises that shortcut.
    expect(formatted.find((item) => item.id === "mark-unread")?.detail).toBeUndefined();
    expect(formatted.find((item) => item.id === "rename")?.detail).toBeUndefined();
    const popout = formatted.find((item) => item.id === "popout");
    expect(popout).toBeDefined();
    expect(popout?.detail).toBeUndefined();
    const more = formatted.find((item) => item.id === "more");
    expect(more?.children?.find((child) => child.id === "regenerate-title")?.detail).toBe("⇧⌘R");
  });

  it("moves Settle to a separated bottom section above Archive/Delete and hides Snooze for grouped multi-column headers", () => {
    const formatted = formatBottegaThreadContextMenu(
      buildThreadActionMenuItems({ ...baseState, grouped: true }),
      mSource,
      { settleAtBottom: true, hideSnooze: true },
    );
    const ids = formatted.map((item) => item.id);
    expect(ids).not.toContain("snooze");
    expect(ids).not.toContain("unsnooze");
    const settleIndex = ids.indexOf("settle");
    const archiveIndex = ids.indexOf("archive");
    const deleteIndex = ids.indexOf("delete");
    expect(settleIndex).toBeGreaterThan(1);
    expect(settleIndex).toBeLessThan(archiveIndex);
    expect(archiveIndex).toBeLessThan(deleteIndex);
    expect(formatted[settleIndex]?.quickAction).toBeUndefined();
    expect(formatted[settleIndex]?.separatorBefore).toBe(true);
    expect(formatted[archiveIndex]?.separatorBefore).toBe(true);
  });
});
