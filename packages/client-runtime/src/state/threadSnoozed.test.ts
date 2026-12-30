// oxlint-disable effecttsgo/global-date -- Tests exercise local calendar snooze boundaries.
import * as DateTime from "effect/DateTime";
// bottega: A sender's message anchors its private receipt across reloads.
import {
  MessageId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnId,
} from "@t3tools/contracts/baseSchemas";
import { letterVisit, receiptPositions } from "../bottega/snoozeTimeline.ts";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  canSnooze,
  effectiveSnoozed,
  hasUnseenRunFailure,
  resolveSnoozePresets,
  threadWokeAt,
  isThreadWokeUnseen,
  type ThreadSnoozeShell,
} from "./threadSettled.ts";
import { isExpiredSnoozeRestoreFailure, planThreadUndo, restoreSnooze } from "./threadUndo.ts";

const NOW = "2026-04-10T12:00:00.000Z";
const SNOOZED_AT = "2026-04-10T09:00:00.000Z";
const FUTURE_WAKE = "2026-04-11T09:00:00.000Z";
const PAST_WAKE = "2026-04-10T10:00:00.000Z";

// bottega: A handoff must neither lose the expanded card nor reopen it on a later visit.
it("retains one delivery through either update order and forgets it on thread change", () => {
  const delivery = { letter: { text: "Layout", sentAt: SNOOZED_AT } };
  const receipt = { ...delivery.letter, wokeAt: PAST_WAKE, receivedAt: NOW };
  const first = letterVisit(null, "a", delivery, SNOOZED_AT, undefined);
  expect(first?.pending).toBe(delivery);
  expect(letterVisit(first, "a", null, SNOOZED_AT, undefined)).toBe(first);
  const received = letterVisit(first, "a", null, undefined, receipt);
  expect(received).toEqual({ identity: "a", sentAt: SNOOZED_AT, pending: null });
  expect(letterVisit(first, "a", delivery, undefined, receipt)).toEqual(received);
  // A pushed route covers this screen without unmounting it. Back keeps the same thread ID.
  expect(letterVisit(first, null, delivery, SNOOZED_AT, undefined)).toBeNull();
  const covered = letterVisit(received, null, null, undefined, receipt);
  expect(covered).toBeNull();
  expect(letterVisit(covered, "a", null, undefined, receipt)).toBeNull();
  expect(letterVisit(received, "b", null, undefined, receipt)).toBeNull();
  expect(letterVisit(null, "a", null, undefined, receipt)).toBeNull();
});

// bottega: A message anchors its receipt even when the clocks disagree.
it("keeps receipts in order without showing older letters on a partial page", () => {
  const rows = [{ id: "reply", createdAt: NOW }];
  const manual = { text: "First", sentAt: SNOOZED_AT, wokeAt: PAST_WAKE, receivedAt: PAST_WAKE };
  const reply = {
    ...manual,
    text: "Second",
    receivedAt: FUTURE_WAKE,
    beforeMessageId: MessageId.make("sent"),
  };
  const last = { ...manual, text: "Last", receivedAt: FUTURE_WAKE };
  const positions = (partial: boolean) =>
    receiptPositions(rows, [manual, reply, last], () => "sent", partial);
  expect(positions(true).get("reply")).toEqual([reply]);
  expect(positions(false).get("reply")).toEqual([manual, reply]);
  expect(positions(false).get(null)).toEqual([last]);

  // Live answers are part of the question row, even when the receipt arrived later.
  const answer = { ...reply, beforeMessageId: MessageId.make("async-answer:colour") };
  const questions = [
    { questionAnswer: { requestId: "size" } },
    { questionAnswer: { requestId: "colour" } },
  ];
  expect(receiptPositions(rows, [answer], () => questions, false).get("reply")).toEqual([answer]);
});

function localDate(year: number, month: number, day: number, hour: number, minute = 0): Date {
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function makeShell(input: {
  readonly snoozedUntil?: string | null;
  readonly snoozedAt?: string | null;
  readonly sessionStatus?: "starting" | "running" | "ready" | "error";
  readonly pending?: "approval" | "user-input";
  readonly pendingUserInputAt?: string | null;
  readonly turnRequestedAt?: string | null;
  readonly turnCompletedAt?: string | null;
}): ThreadSnoozeShell {
  const threadId = ThreadId.make("thread-1");
  return {
    snoozedUntil: input.snoozedUntil ?? null,
    snoozedAt: input.snoozedAt ?? (input.snoozedUntil != null ? SNOOZED_AT : null),
    hasPendingApprovals: input.pending === "approval",
    hasPendingUserInput: input.pending === "user-input",
    pendingUserInputAt: input.pendingUserInputAt ?? null,
    session:
      input.sessionStatus === undefined
        ? null
        : {
            threadId,
            status: input.sessionStatus,
            providerName: "Codex",
            runtimeMode: "full-access",
            activeTurnId: null,
            lastError: input.sessionStatus === "error" ? "boom" : null,
            updatedAt: "2026-04-10T11:00:00.000Z",
          },
    latestTurn:
      input.turnCompletedAt === undefined
        ? null
        : {
            turnId: TurnId.make("turn-1"),
            state: "completed",
            requestedAt: input.turnRequestedAt === undefined ? SNOOZED_AT : input.turnRequestedAt,
            startedAt: null,
            completedAt: input.turnCompletedAt,
            assistantMessageId: null,
          },
  };
}

describe("effectiveSnoozed", () => {
  it("defers an existing question until the timer, but wakes for a new question", () => {
    const shell = makeShell({
      snoozedUntil: FUTURE_WAKE,
      pending: "user-input",
      pendingUserInputAt: SNOOZED_AT,
    });
    expect(effectiveSnoozed(shell, { now: NOW })).toBe(true);
    expect(threadWokeAt(shell, { now: NOW })).toBeNull();
    expect(effectiveSnoozed(shell, { now: FUTURE_WAKE })).toBe(false);
    expect(threadWokeAt(shell, { now: FUTURE_WAKE })).toBe(FUTURE_WAKE);

    const newQuestion = { ...shell, pendingUserInputAt: "2026-04-10T10:00:00.000Z" };
    expect(effectiveSnoozed(newQuestion, { now: NOW })).toBe(false);
    expect(threadWokeAt(newQuestion, { now: NOW })).toBe(newQuestion.pendingUserInputAt);
    expect(effectiveSnoozed({ ...shell, pendingUserInputAt: "invalid" }, { now: NOW })).toBe(false);
  });

  it.each([false])(
    "snoozes existing source questions with blocking=%s and wakes for newer ones",
    (blocking) => {
      const shell: ThreadSnoozeShell = {
        ...makeShell({ snoozedUntil: FUTURE_WAKE }),
        source: {
          pendingRuntimeRequest: {
            id: RuntimeRequestId.make("question"),
            kind: "user_input",
            blocking,
            createdAt: DateTime.makeUnsafe(SNOOZED_AT),
          },
        },
      };
      expect(canSnooze(shell, { now: NOW })).toBe(true);
      expect(effectiveSnoozed(shell, { now: NOW })).toBe(true);
      const newQuestion = {
        ...shell,
        source: {
          pendingRuntimeRequest: {
            ...shell.source!.pendingRuntimeRequest!,
            createdAt: DateTime.makeUnsafe("2026-04-10T10:00:00.000Z"),
          },
        },
      };
      expect(effectiveSnoozed(newQuestion, { now: NOW })).toBe(false);
      expect(threadWokeAt(newQuestion, { now: NOW })).toBe("2026-04-10T10:00:00.000Z");
      const approval = {
        ...shell,
        source: {
          pendingRuntimeRequest: {
            ...shell.source!.pendingRuntimeRequest!,
            kind: "command" as const,
          },
        },
      };
      expect(canSnooze(approval, { now: NOW })).toBe(false);
      expect(effectiveSnoozed(approval, { now: NOW })).toBe(false);
    },
  );

  it.each([
    {
      reason: "stale failure",
      completedAt: "2026-04-10T08:00:00.000Z",
      pending: undefined,
      wokeAt: null,
    },
    {
      reason: "fresh failure",
      completedAt: "2026-04-10T10:00:00.000Z",
      pending: undefined,
      wokeAt: "2026-04-10T10:00:00.000Z",
    },
  ] as const)(
    "uses the wake event time for $reason despite newer metadata",
    ({ completedAt, pending, wokeAt }) => {
      const shell: ThreadSnoozeShell = {
        ...makeShell({ snoozedUntil: FUTURE_WAKE }),
        hasPendingApprovals: pending === "approval",
        hasPendingUserInput: pending === "user-input",
        runtime: { status: "failed", updatedAt: "2026-04-10T11:00:00.000Z" },
        latestRun: { status: "failed", requestedAt: "2026-04-10T07:00:00.000Z", completedAt },
      };
      expect(effectiveSnoozed(shell, { now: NOW })).toBe(wokeAt === null);
      expect(threadWokeAt(shell, { now: NOW })).toBe(wokeAt);
    },
  );

  it("stays snoozed when a run requested after the snooze completes", () => {
    const shell = {
      ...makeShell({ snoozedUntil: FUTURE_WAKE }),
      latestRun: {
        status: "completed",
        requestedAt: "2026-04-10T09:00:00.001Z",
        startedAt: "2026-04-10T09:15:00.000Z",
        completedAt: "2026-04-10T10:30:00.000Z",
      },
    };

    expect(effectiveSnoozed(shell, { now: NOW })).toBe(true);
    expect(threadWokeAt(shell, { now: NOW })).toBe(null);
  });
});

describe("hasUnseenRunFailure", () => {
  it("dates a failure by its run, falling back to the run's start when it never completed", () => {
    const run = {
      runId: RunId.make("run-failed"),
      status: "failed" as const,
      requestedAt: "2026-04-10T09:00:00.000Z",
      startedAt: "2026-04-10T09:01:00.000Z",
      completedAt: "2026-04-10T09:05:00.000Z",
      assistantMessageId: null,
    };
    const visitedAt = "2026-04-10T09:06:00.000Z";

    expect(hasUnseenRunFailure({ latestRun: run, lastVisitedAt: null })).toBe(true);
    expect(hasUnseenRunFailure({ latestRun: run, lastVisitedAt: visitedAt })).toBe(false);
    const failedAgain = { ...run, completedAt: "2026-04-10T09:10:00.000Z" };
    expect(hasUnseenRunFailure({ latestRun: failedAgain, lastVisitedAt: visitedAt })).toBe(true);

    const undated = { ...run, completedAt: null };
    expect(hasUnseenRunFailure({ latestRun: undated, lastVisitedAt: visitedAt })).toBe(false);
    expect(
      hasUnseenRunFailure({ latestRun: undated, lastVisitedAt: "2026-04-10T09:00:30.000Z" }),
    ).toBe(true);
  });
});

describe("canSnooze", () => {
  it("allows deferring user input while refusing approvals and subagent requests", () => {
    expect(
      canSnooze({ ...makeShell({ pending: "approval" }), latestUserMessageAt: null }, { now: NOW }),
    ).toBe(false);
    expect(
      canSnooze(
        { ...makeShell({ pending: "user-input" }), latestUserMessageAt: null },
        { now: NOW },
      ),
    ).toBe(true);
    expect(
      canSnooze(
        { ...makeShell({}), latestUserMessageAt: null, pendingSubagentRequest: "approval" },
        { now: NOW },
      ),
    ).toBe(false);
  });

  it("allows snoozing a failed v2 thread within the queued-turn start grace window", () => {
    const failedV2 = {
      ...makeShell({}),
      runtime: { status: "failed", updatedAt: "2026-04-10T11:59:30.000Z" },
      latestRun: {
        status: "failed",
        requestedAt: "2026-04-10T11:58:00.000Z",
        startedAt: "2026-04-10T11:58:05.000Z",
        completedAt: "2026-04-10T11:59:30.000Z",
      },
      latestUserMessageAt: "2026-04-10T11:59:45.000Z",
    };
    expect(canSnooze(failedV2, { now: NOW })).toBe(true);
  });
});

describe("threadWokeAt", () => {
  it("reports the timer wake even after an already-requested run completes", () => {
    expect(threadWokeAt(makeShell({ snoozedUntil: PAST_WAKE }), { now: NOW })).toBe(PAST_WAKE);
    const shell = makeShell({
      snoozedUntil: PAST_WAKE,
      turnCompletedAt: "2026-04-10T09:30:00.000Z",
    });
    expect(effectiveSnoozed(shell, { now: NOW })).toBe(false);
    expect(threadWokeAt(shell, { now: NOW })).toBe(PAST_WAKE);
  });

  it.each([
    { reason: "failure", sessionStatus: "error" },
    { reason: "approval", sessionStatus: "ready", pending: "approval" },
    { reason: "user input", sessionStatus: "ready", pending: "user-input" },
  ] as const)("reports $reason activity instead of an already-requested completion", (activity) => {
    const shell = makeShell({
      ...activity,
      snoozedUntil: FUTURE_WAKE,
      turnCompletedAt: "2026-04-10T10:30:00.000Z",
    });
    expect(effectiveSnoozed(shell, { now: NOW })).toBe(false);
    expect(threadWokeAt(shell, { now: NOW })).toBe("2026-04-10T11:00:00.000Z");
  });
});

// bottega: A manual delivery must still resolve after the scheduled timestamp is cleared.
it("shows a letter at the manual wake time until it is acknowledged", () => {
  const shell = {
    ...makeShell({}),
    snoozeLetter: { text: "test", sentAt: SNOOZED_AT, wokeAt: PAST_WAKE },
  };
  const wokeAt = threadWokeAt(shell, { now: NOW });
  expect(wokeAt).toBe(PAST_WAKE);
  const status = { wokeAt, settled: false, latestRunCompletedAt: NOW, lastVisitedAt: NOW };
  expect(isThreadWokeUnseen(status)).toBe(false);
  const pending = { ...status, snoozeLetter: shell.snoozeLetter };
  expect(isThreadWokeUnseen(pending)).toBe(true);
  expect(isThreadWokeUnseen({ ...pending, settled: true })).toBe(true);
  expect(isThreadWokeUnseen({ ...pending, wokeAt: null })).toBe(false);
});

describe("resolveSnoozePresets", () => {
  const formatTime = (date: Date) =>
    `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const menu = (now: Date, presets?: ReadonlyArray<SnoozePresetSetting>) =>
    resolveSnoozePresets(now, { formatTime, ...(presets ? { presets } : {}) })
      .filter((preset) => preset.id !== "indefinite")
      .map((preset) => `${preset.label} ${preset.whenLabel}`);

  it("lists custom presets soonest first and names the day when the label does not", () => {
    // Wednesday 20:00.
    expect(
      menu(localDate(2026, 4, 8, 20), [
        { kind: "at", day: "monday", time: "18:00" },
        { kind: "at", day: "tomorrow", time: "21:00" },
        { kind: "after", minutes: 360 },
        { kind: "after", minutes: 180 },
      ]),
    ).toEqual(["In 3 hours 23:00", "In 6 hours Thu 2:00", "Tomorrow 21:00", "Next week Mon 18:00"]);
  });

  it("drops a today preset once its time passes and moves a weekday on that day to next week", () => {
    // Monday 18:30.
    const now = localDate(2026, 4, 13, 18, 30);
    const presets = resolveSnoozePresets(now, {
      presets: [
        { kind: "at", day: "today", time: "18:00" },
        { kind: "at", day: "monday", time: "09:00" },
      ],
    });
    expect(presets.map((preset) => preset.id)).toEqual(["at:monday:09:00", "indefinite"]);
    expect(new Date(presets[0]!.snoozedUntil)).toEqual(localDate(2026, 4, 20, 9));
  });

  it("keeps Tomorrow on the next calendar day across Nuuk's spring DST gap", () => {
    vi.stubEnv("TZ", "America/Nuuk");
    try {
      const presets = resolveSnoozePresets(localDate(2026, 3, 27, 23, 30), { formatTime });
      expect(presets.find((preset) => preset.id === "at:tomorrow:09:00")?.snoozedUntil).toBe(
        localDate(2026, 3, 28, 9).toISOString(),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

it("dismisses a wake at its timestamp without hiding a later wake", () => {
  const firstWake = "2026-04-10T10:00:00.000Z";
  const state = {
    wokeAt: firstWake,
    settled: false,
    lastVisitedAt: null,
    latestRunCompletedAt: null,
  };
  expect(isThreadWokeUnseen(state)).toBe(true);
  expect(isThreadWokeUnseen({ ...state, lastVisitedAt: firstWake })).toBe(false);
  expect(isThreadWokeUnseen({ ...state, lastVisitedAt: firstWake, wokeAt: NOW })).toBe(true);
});

describe("planThreadUndo snooze restoration", () => {
  // bottega: An undo keeps the date printed on the postcard.
  it("restores the original letter and its postmark after a settle", () => {
    const letter = { text: "Pick up here", sentAt: SNOOZED_AT };
    expect(
      planThreadUndo(
        "settle",
        {
          pinnedAt: null,
          snoozedUntil: FUTURE_WAKE,
          snoozeLetter: letter,
        },
        { now: NOW },
      ).at(-1),
    ).toEqual({
      action: "snooze",
      snoozedUntil: FUTURE_WAKE,
      snoozeNote: letter.text,
      restoreLetterSentAt: letter.sentAt,
    });
  });
  it("restores a pinned thread's active order before its pin when undoing settle", () => {
    const pinned = {
      pinnedAt: SNOOZED_AT,
      pinOrderKey: "p1",
      activeOrderKey: "a1",
      unsettledAt: null,
    };
    // The server rejects active reorders on pinned threads, so the order must precede the pin.
    expect(planThreadUndo("settle", pinned)).toEqual([
      { action: "unsettle", restoreUnsettledAt: null },
      { action: "reorderActive", orderKey: "a1" },
      { action: "pin", orderKey: "p1" },
    ]);
  });
  it("detects expired snooze restore rejections from server errors or elapsed deadlines", () => {
    expect(
      isExpiredSnoozeRestoreFailure(
        new Error("Thread t-1 snooze wake time 2099-01-01T00:00:00.000Z is not in the future."),
        "2099-01-01T00:00:00.000Z",
      ),
    ).toBe(true);
    expect(
      isExpiredSnoozeRestoreFailure(new Error("Network error"), "2099-01-01T00:00:00.000Z"),
    ).toBe(false);
    expect(isExpiredSnoozeRestoreFailure(new Error("Network error"), PAST_WAKE)).toBe(true);
  });

  it("wakes after an undone snooze and skips after other undos when the wake time has passed", async () => {
    const step = { action: "snooze", snoozedUntil: PAST_WAKE } as const;
    const send = vi.fn();
    expect(await restoreSnooze([step], step, send)).toBe("wake");
    expect(await restoreSnooze([{ action: "pin" }, step], step, send)).toBe("skip");
    expect(send).not.toHaveBeenCalled();
  });
});
