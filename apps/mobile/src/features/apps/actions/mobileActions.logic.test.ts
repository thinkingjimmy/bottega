/**
 * [INPUT]: Mobile-specific action segmentation, feed run-index lookup, and mobile assistant citation selector alignment.
 * [OUTPUT]: Unit tests verifying shared block segmentation, citation path alignment around standalone Bottega action cards, and `findMobileFeedRowIndexForRun` (shared reducer/activation/error tests live in `@t3tools/client-runtime`).
 * [POS]: Node unit test suite for Mobile-only In-Place Action Cards logic and citation parity.
 * [PROTOCOL]: Update this header when making changes.
 */

import { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { collectMobileAssistantTextSelectors } from "../../../lib/assistantCitationSelection";
import type { GroupedThreadFeedRow } from "../../threads/pending-thread-feed";
import {
  findMobileFeedRowIndexForRun,
  splitMobileAssistantActionSegments,
} from "./mobileActions.logic";

describe("mobileActions.logic", () => {
  it("segments standalone action cards while keeping mobile citation path indices aligned", () => {
    const markdown = [
      "First paragraph before action.",
      "",
      "[Forward alert](http://bottega.localhost/action/act_mobile000001)",
      "",
      "Second paragraph after action.",
    ].join("\n");

    const segments = splitMobileAssistantActionSegments(markdown);
    expect(segments.map((segment) => segment.kind)).toEqual([
      "markdown",
      "action-card",
      "markdown",
    ]);

    // Segment 0 is before the card; segment 1 is the action-card (skipped); segment 2 is after the card.
    const selectors = collectMobileAssistantTextSelectors(
      markdown,
      "0:2",
      "Second paragraph after action.",
    );
    expect(selectors).toHaveLength(1);
    expect(selectors[0]?.selector.text).toBe("Second paragraph after action.");
  });

  it("locates the assistant message row for a follow-up targetRunId before falling back to run-fold rows", () => {
    const runA = RunId.make("run_mobile_a");
    const runB = RunId.make("run_mobile_b");
    const rows = [
      {
        type: "message",
        id: "m1",
        createdAt: "2026-12-24T09:00:00.000Z",
        message: {
          id: MessageId.make("msg-1"),
          role: "user",
          text: "Follow up",
          createdAt: "2026-12-24T09:00:00.000Z",
          streaming: false,
          runId: runA,
        },
      },
      {
        type: "run-fold",
        id: "fold-a",
        createdAt: "2026-12-24T09:00:01.000Z",
        runId: runA,
        label: "Worked",
        expanded: false,
      },
      {
        type: "message",
        id: "m2",
        createdAt: "2026-12-24T09:00:02.000Z",
        message: {
          id: MessageId.make("msg-2"),
          role: "assistant",
          text: "Reply for run A",
          createdAt: "2026-12-24T09:00:02.000Z",
          streaming: false,
          runId: runA,
        },
      },
      {
        type: "run-fold",
        id: "fold-b",
        createdAt: "2026-12-24T09:00:03.000Z",
        runId: runB,
        label: "Working",
        expanded: false,
      },
    ] as unknown as ReadonlyArray<GroupedThreadFeedRow>;

    expect(findMobileFeedRowIndexForRun(rows, runA)).toBe(2);
    expect(findMobileFeedRowIndexForRun(rows, runB)).toBe(3);
    expect(findMobileFeedRowIndexForRun(rows, RunId.make("run_missing"))).toBe(-1);
  });
});
