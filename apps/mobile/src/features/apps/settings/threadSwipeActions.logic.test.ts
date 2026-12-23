/**
 * [INPUT]: Swipe action preferences, slot updates, and representative thread states.
 * [OUTPUT]: Unit tests for schema validation, bidirectional conflict swap, menu choices, row resolution, and hint selection.
 * [POS]: Verifies pure swipe-action logic behind Appearance settings and thread rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadSwipeMenuChoices,
  DEFAULT_THREAD_SWIPES,
  hasDefaultThreadSwipes,
  resolveThreadSwipeButtons,
  ThreadSwipePreferences,
  updateThreadSwipe,
  usesDefaultThreadSwipeHint,
} from "./threadSwipeActions.logic";

const isThreadSwipePreferences = Schema.is(ThreadSwipePreferences);

const IDLE_COMPLETED_THREAD: Parameters<typeof resolveThreadSwipeButtons>[2] = {
  pinnedAt: null,
  latestRun: {
    runId: RunId.make("run-1"),
    status: "completed",
    requestedAt: "2026-06-02T00:00:00.000Z",
    startedAt: "2026-06-02T00:00:00.000Z",
    completedAt: "2026-06-02T00:01:00.000Z",
    assistantMessageId: null,
  },
  runtime: {
    status: "idle",
    activeRunId: null,
    providerInstanceId: ProviderInstanceId.make("codex"),
    providerName: "Codex",
    lastError: null,
    updatedAt: "2026-06-02T00:01:00.000Z",
  },
};

describe("threadSwipeActions.logic", () => {
  it("validates distinct full and secondary swipe slots", () => {
    expect(isThreadSwipePreferences(DEFAULT_THREAD_SWIPES)).toBe(true);
    expect(isThreadSwipePreferences({ full: "pin", secondary: "copy-thread" })).toBe(true);
    expect(isThreadSwipePreferences({ full: "pin", secondary: "pin" })).toBe(false);
    expect(isThreadSwipePreferences({ full: "unknown", secondary: "snooze" })).toBe(false);
    expect(hasDefaultThreadSwipes(DEFAULT_THREAD_SWIPES)).toBe(true);
    expect(hasDefaultThreadSwipes({ full: "snooze", secondary: "settle" })).toBe(false);
  });

  it("swaps bidirectionally when either slot picks the other slot's action", () => {
    const swapFromFull = updateThreadSwipe(DEFAULT_THREAD_SWIPES, "full", "snooze");
    expect(swapFromFull).toEqual({
      next: { full: "snooze", secondary: "settle" },
      swapped: true,
    });

    const swapFromSecondary = updateThreadSwipe(swapFromFull.next, "secondary", "snooze");
    expect(swapFromSecondary).toEqual({
      next: { full: "settle", secondary: "snooze" },
      swapped: true,
    });

    const normalChange = updateThreadSwipe(DEFAULT_THREAD_SWIPES, "secondary", "pin");
    expect(normalChange).toEqual({
      next: { full: "settle", secondary: "pin" },
      swapped: false,
    });

    expect(updateThreadSwipe(normalChange.next, "secondary", "pin")).toEqual({
      next: normalChange.next,
      swapped: false,
    });
    expect(updateThreadSwipe(normalChange.next, "full", "not-an-action")).toEqual({
      next: normalChange.next,
      swapped: false,
    });
  });

  it("exposes all five actions in both menus and marks which action swaps", () => {
    const custom = { full: "pin", secondary: "copy-thread" } as const;
    expect(buildThreadSwipeMenuChoices(custom, "full")).toEqual([
      { id: "settle", selected: false, swapsWith: null },
      { id: "pin", selected: true, swapsWith: null },
      { id: "copy-thread", selected: false, swapsWith: "secondary" },
      { id: "mark-unread", selected: false, swapsWith: null },
      { id: "snooze", selected: false, swapsWith: null },
    ]);
    expect(buildThreadSwipeMenuChoices(custom, "secondary")).toEqual([
      { id: "settle", selected: false, swapsWith: null },
      { id: "pin", selected: false, swapsWith: "full" },
      { id: "copy-thread", selected: true, swapsWith: null },
      { id: "mark-unread", selected: false, swapsWith: null },
      { id: "snooze", selected: false, swapsWith: null },
    ]);
  });

  it("resolves custom swipe buttons without promoting the second button when primary is gated", () => {
    const swapped = updateThreadSwipe(DEFAULT_THREAD_SWIPES, "full", "snooze").next;
    const defaults = { primary: "settle", secondary: "snooze" } as const;
    expect(resolveThreadSwipeButtons(defaults, swapped, IDLE_COMPLETED_THREAD, true, true)).toEqual(
      {
        primary: "snooze",
        secondary: "settle",
      },
    );

    // When Snooze is gated, primary becomes null and second button stays tap-only.
    const gated = { primary: "settle", secondary: null } as const;
    const gatedSettleSecondary = resolveThreadSwipeButtons(
      gated,
      swapped,
      IDLE_COMPLETED_THREAD,
      true,
      true,
    );
    expect(gatedSettleSecondary).toEqual({ primary: null, secondary: "settle" });
    expect(usesDefaultThreadSwipeHint(gatedSettleSecondary, "settle")).toBe(false);
    expect(usesDefaultThreadSwipeHint(defaults, "settle")).toBe(true);

    const copySecond = updateThreadSwipe(swapped, "secondary", "copy-thread").next;
    expect(resolveThreadSwipeButtons(gated, copySecond, IDLE_COMPLETED_THREAD, true, true)).toEqual(
      {
        primary: null,
        secondary: "copy-thread",
      },
    );
    expect(
      resolveThreadSwipeButtons(gated, copySecond, IDLE_COMPLETED_THREAD, false, true),
    ).toEqual({
      primary: null,
      secondary: null,
    });

    // Unsnooze rows keep their wake button regardless of customized swipe slots.
    const wake = { primary: "unsnooze", secondary: null } as const;
    expect(resolveThreadSwipeButtons(wake, swapped, IDLE_COMPLETED_THREAD, true, true)).toEqual(
      wake,
    );

    // Pin adapts to pinned state and server support; mark-unread requires a completed archivable run.
    const pinAndUnread = { full: "pin", secondary: "mark-unread" } as const;
    expect(
      resolveThreadSwipeButtons(
        defaults,
        pinAndUnread,
        { ...IDLE_COMPLETED_THREAD, pinnedAt: "2026-06-02T00:00:00.000Z" },
        true,
        true,
      ),
    ).toEqual({ primary: "unpin", secondary: "mark-unread" });
    expect(
      resolveThreadSwipeButtons(
        defaults,
        pinAndUnread,
        { ...IDLE_COMPLETED_THREAD, latestRun: null },
        true,
        false,
      ),
    ).toEqual({ primary: null, secondary: null });
    expect(
      resolveThreadSwipeButtons(
        defaults,
        pinAndUnread,
        { ...IDLE_COMPLETED_THREAD, source: { latestRunQuiet: true } },
        true,
        true,
      ),
    ).toEqual({ primary: "pin", secondary: null });
  });
});
