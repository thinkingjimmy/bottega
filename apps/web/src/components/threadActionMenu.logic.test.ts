import { describe, expect, it } from "vite-plus/test";

import { buildThreadActionMenuItems, type ThreadActionMenuState } from "./threadActionMenu.logic";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: null,
  projectFilter: null,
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

describe("buildThreadActionMenuItems", () => {
  it.each([false, true])(
    "disables both lifecycle directions without permission (reversed: %s)",
    (reversed) => {
      const items = buildThreadActionMenuItems({
        ...baseState,
        canOperate: false,
        isPinned: reversed,
        isSettled: reversed,
        isSnoozed: reversed,
      });
      const expected = reversed
        ? [
            "unpin",
            "unsettle",
            "unsnooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ]
        : [
            "pin",
            "settle",
            "snooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ];
      expect(items.filter((item) => item.disabled).map((item) => item.id)).toEqual(expected);
      expect(
        items.find((item) => item.id === "snooze")?.children?.every((child) => child.disabled) ??
          true,
      ).toBe(true);
    },
  );

  it("disables archive, moving and turning into a project while the thread is running", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      isRunning: true,
      canTurnIntoProject: true,
      canContinueElsewhere: true,
    });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "turn-into-project")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "continue-elsewhere")?.disabled).toBe(true);
  });

  it("attaches shortcut details only when shortcutLabel is provided", () => {
    const withoutShortcuts = buildThreadActionMenuItems({ ...baseState, canPopout: true });
    expect(withoutShortcuts.find((item) => item.id === "pin")?.detail).toBeUndefined();
    expect(withoutShortcuts.find((item) => item.id === "settle")?.detail).toBeUndefined();

    const withShortcuts = buildThreadActionMenuItems({
      ...baseState,
      canPopout: true,
      shortcutLabel: (command) =>
        command === "thread.pin"
          ? "⇧⌘P"
          : command === "thread.settle"
            ? "⇧⌘S"
            : command === "thread.regenerateTitle"
              ? "⇧⌘R"
              : null,
    });
    expect(withShortcuts.find((item) => item.id === "pin")?.detail).toBe("⇧⌘P");
    expect(withShortcuts.find((item) => item.id === "settle")?.detail).toBe("⇧⌘S");
    expect(withShortcuts.find((item) => item.id === "regenerate-title")?.detail).toBe("⇧⌘R");
    expect(withShortcuts.find((item) => item.id === "popout")?.detail).toBeUndefined();
    expect(withShortcuts.find((item) => item.id === "rename")?.detail).toBeUndefined();
  });
});
