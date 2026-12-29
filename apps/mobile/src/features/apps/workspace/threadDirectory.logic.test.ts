/**
 * [INPUT]: Reading offsets, small and large threads, and thumb paths on the native feed.
 * [OUTPUT]: Regression coverage for the directory's selection and cancellation boundaries.
 * [POS]: Exercises the geometry without relying on a simulated scroll animation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import type { ThreadFeedRow } from "../../threads/pending-thread-feed";
import {
  DIRECTORY_PITCH,
  directoryDestination,
  directoryRail,
  directoryReturnTarget,
  directoryTurns,
  hasDirectory,
  moveDirectoryPull,
  readingTurn,
  releaseDirectoryPull,
  shouldOfferReturn,
  type DirectoryPull,
} from "./threadDirectory.logic";

function message(id: string, role: "user" | "assistant" = "user"): ThreadFeedRow {
  const createdAt = "2026-04-03T15:30:00Z";
  return {
    type: "message",
    id,
    createdAt,
    message: {
      id: MessageId.make(id),
      role,
      text: id,
      attachments: [],
      runId: null,
      visibility: "local",
      sourceThreadId: ThreadId.make("reader"),
      createdAt,
      updatedAt: createdAt,
      streaming: false,
    },
  };
}

describe("thread directory", () => {
  it("offers navigation for earlier history, skipping workflow introductions, commands and replies", () => {
    const rows = [
      message("opening"),
      message("/compact"),
      message("first"),
      message("reply", "assistant"),
    ];
    expect(hasDirectory(rows, "opening", false)).toBe(false);
    expect(hasDirectory(rows, "opening", true)).toBe(true);
    rows.push(message("second"));
    expect(hasDirectory(rows, "opening", false)).toBe(true);
    expect(directoryTurns(rows, "opening").map((row) => row.id)).toEqual(["first", "second"]);
  });

  it("keeps the selected key across a prepend and restores the physical offset under a native bar", () => {
    const rows = [message("first"), message("second")];
    const snapshot = directoryTurns(rows);
    rows.unshift(message("older"));
    expect(directoryDestination(snapshot[1]!.id, 80, 80)).toMatchObject({
      key: "second",
      viewOffset: 16,
    });
    const origin = { key: "reply", offset: 70 };
    expect(directoryDestination(origin, 80, 80)).toMatchObject({ key: "reply", viewOffset: -150 });
    expect(directoryDestination(origin, 80, 0).viewOffset).toBe(-70);
    const positions = new Map([["reply", 2]]);
    const state = { indexByKey: (key: string) => positions.get(key) };
    expect(directoryReturnTarget(state, origin, "first")).toEqual(origin);
    // The running turn has finished and the old first visible row is folded away.
    positions.delete("reply");
    expect(directoryReturnTarget(state, origin, "first")).toBe("first");
  });

  it("anchors a long reply to its prompt, accounting for the header and the end of the feed", () => {
    const turns = [{ id: "first" }, { id: "second" }, { id: "last" }];
    const positions = new Map([
      ["first", 0],
      ["reply", 100],
      ["second", 2000],
      ["last", 2320],
    ]);
    const state = {
      isAtStart: false,
      isAtEnd: false,
      positionByKey: (key: string) => positions.get(key),
    };
    const first = { key: "reply", offset: 1780 };
    expect(readingTurn(turns, state, first, 0)).toBe(0);
    expect(readingTurn(turns, state, first, 100)).toBe(1);
    expect(readingTurn(turns, { ...state, isAtEnd: true }, first, 100)).toBe(2);
    expect(shouldOfferReturn(state, first, "second", 100)).toBe(false);
    expect(shouldOfferReturn({ ...state, isAtEnd: true }, first, "last", 100)).toBe(false);
    expect(shouldOfferReturn(state, first, "first", 100)).toBe(true);
    expect(shouldOfferReturn(state, first, "unmeasured", 100)).toBe(true);
  });

  it("keeps both ends reachable on a short rail and resists jitter between two ticks", () => {
    const rail = directoryRail(220, 245);
    expect(rail.index(rail.top)).toBe(0);
    expect(rail.index(220 - rail.top)).toBe(244);
    expect(rail.tick(244)).toBe(rail.ticks - 1);
    const highlighted = rail.top + rail.tick(40) * DIRECTORY_PITCH;
    expect(rail.tap(highlighted, 40)).toBe(40);
    expect(rail.tap(highlighted + DIRECTORY_PITCH, 40)).toBeGreaterThan(40);
    const normal = directoryRail(600, 21);
    expect(normal.index(306, 10)).toBe(10);
    expect(normal.index(308, 10)).toBe(11);
    expect(normal.index(304, 11)).toBe(11);
  });

  const pull: DirectoryPull = {
    startX: 360,
    minX: 360,
    origin: null,
    anchor: 84,
    selected: 84,
    count: 190,
    scrubbing: false,
    cancel: false,
  };

  it("separates a short pull, a plain reveal and a deliberate scrub from the same thumb position", () => {
    const short = moveDirectoryPull(pull, 345, 270, 600);
    expect(releaseDirectoryPull(short, 345)).toBe("close");
    const open = moveDirectoryPull(short, 320, 280, 600);
    const arc = moveDirectoryPull(open, 240, 300, 600);
    expect(releaseDirectoryPull(arc, 240)).toBe("stay");
    const jitter = moveDirectoryPull(open, 302, 289, 600);
    expect(releaseDirectoryPull(jitter, 302)).toBe("stay");
    const step = moveDirectoryPull(jitter, 298, 296, 600);
    expect(step.selected).toBe(85);
    expect(releaseDirectoryPull(step, 298)).toBe("jump");
    expect(moveDirectoryPull(step, 298, 0, 600).selected).toBe(0);
    expect(moveDirectoryPull(step, 298, 600, 600).selected).toBe(189);
  });

  it("cancels after returning to the current turn or sliding right, even after a long scrub", () => {
    const open = moveDirectoryPull(pull, 305, 420, 600);
    const scrub = moveDirectoryPull(open, 280, 150, 600);
    expect(scrub.selected).toBeLessThan(pull.anchor);
    expect(releaseDirectoryPull(moveDirectoryPull(scrub, 280, 420, 600), 280)).toBe("close");
    expect(releaseDirectoryPull(moveDirectoryPull(scrub, 358, 150, 600), 358)).toBe("close");
    // A deliberate reversal should cancel before the thumb enters Android's system back area.
    expect(releaseDirectoryPull(moveDirectoryPull(scrub, 330, 150, 600), 330)).toBe("close");
    const short = moveDirectoryPull(pull, 334, 310, 600);
    const up = moveDirectoryPull(short, 334, 248, 600);
    expect(releaseDirectoryPull(moveDirectoryPull(up, 360, 248, 600), 360)).toBe("close");
  });
});
