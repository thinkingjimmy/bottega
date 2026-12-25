/**
 * [INPUT]: Displayed snooze times, a selected action and a custom duration.
 * [OUTPUT]: Regression coverage for scheduling, editing a delivery and expired times.
 * [POS]: Tests the shared thread and group snooze flow.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveSnoozePresets } from "@t3tools/client-runtime/state/thread-settled";
import { expect, it } from "vite-plus/test";

import { chooseSnooze, previousSnoozeStep } from "./mobileSnooze.logic";

it("starts a duration at the tap, but leaves a letter unscheduled while changing its time", () => {
  const presets = [{ kind: "after", minutes: 30 }] as const;
  const shown = resolveSnoozePresets(new Date("2026-06-01T12:00:00Z"), { presets });
  const now = new Date("2026-06-01T12:05:00Z");
  const pick = { shown, presets, now, id: shown[0]!.id };
  const time = "2026-06-01T12:35:00.000Z";
  expect(chooseSnooze(pick, "time")).toEqual({ kind: "snooze", time });
  expect(chooseSnooze(pick, "letter")).toEqual({ kind: "letter", time });
  expect(chooseSnooze({ ...pick, id: "custom" }, "letter")).toEqual({
    kind: "custom",
    action: "letter",
  });
  const custom = { mode: "duration", amount: "2", unit: "hours" } as const;
  const back = previousSnoozeStep({ kind: "letter", time, custom });
  expect(back).toEqual({ kind: "custom", action: "letter", initial: custom });
  expect(previousSnoozeStep(back)).toEqual({ kind: "times" });
});

it("won't roll a passed time into a new day for either button", () => {
  const presets = [{ kind: "at", day: "today", time: "18:00" }] as const;
  const shown = resolveSnoozePresets(new Date(2026, 5, 1, 17), { presets });
  const now = new Date(2026, 5, 2, 9);
  for (const action of ["time", "letter"] as const) {
    expect(chooseSnooze({ shown, now, id: shown[0]!.id, presets }, action)).toEqual({
      kind: "expired",
    });
  }
});
