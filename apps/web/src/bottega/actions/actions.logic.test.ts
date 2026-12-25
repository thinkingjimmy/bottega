/**
 * [INPUT]: Web-specific HAST markdown action detectors and timeline run-index lookup (`actions.logic.ts`).
 * [OUTPUT]: Unit tests for Web HAST standalone-action extraction and `findTimelineRowIndexForRun` (shared reducer/activation/error tests live in `@t3tools/client-runtime`).
 * [POS]: Fast Node unit tests for Web-only helpers in `apps/web/src/bottega/actions/actions.logic.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import type { Element as HastElement } from "hast";
import { describe, expect, it } from "vite-plus/test";

import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";

import {
  extractStandaloneActionLinksFromHast,
  findTimelineRowIndexForRun,
  isStandaloneActionHastElement,
} from "./actions.logic";

function makeAnchor(href: string, label: string): HastElement {
  return {
    type: "element",
    tagName: "a",
    properties: { href },
    children: [{ type: "text", value: label }],
  };
}

describe("web actions.logic", () => {
  it("extracts standalone action links from HAST paragraphs and ignores mixed prose", () => {
    const standalone: HastElement = {
      type: "element",
      tagName: "p",
      properties: {},
      children: [
        makeAnchor("http://bottega.localhost/action/act_111111111111", "Forward alert"),
        { type: "text", value: " · " },
        makeAnchor("bottega-action://act_222222222222", "Open runbook"),
      ],
    };
    expect(isStandaloneActionHastElement(standalone)).toBe(true);
    expect(extractStandaloneActionLinksFromHast(standalone)).toEqual([
      {
        actionId: "act_111111111111",
        fallbackLabel: "Forward alert",
        href: "http://bottega.localhost/action/act_111111111111",
      },
      {
        actionId: "act_222222222222",
        fallbackLabel: "Open runbook",
        href: "bottega-action://act_222222222222",
      },
    ]);

    const mixed: HastElement = {
      type: "element",
      tagName: "p",
      properties: {},
      children: [
        { type: "text", value: "Please click " },
        makeAnchor("http://bottega.localhost/action/act_111111111111", "Forward alert"),
      ],
    };
    expect(isStandaloneActionHastElement(mixed)).toBe(false);
    expect(extractStandaloneActionLinksFromHast(mixed)).toBeNull();
  });

  it("locates the assistant message row for a follow-up targetRunId before falling back to fold rows", () => {
    const runA = RunId.make("run_a");
    const runB = RunId.make("run_b");
    const rows = [
      {
        kind: "message",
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
        showAssistantMeta: false,
        showAssistantCopyButton: false,
        assistantCopyStreaming: false,
      },
      {
        kind: "turn-fold",
        id: "fold-a",
        createdAt: "2026-12-24T09:00:01.000Z",
        runId: runA,
        label: "Worked",
        expanded: false,
      },
      {
        kind: "message",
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
        showAssistantMeta: true,
        showAssistantCopyButton: true,
        assistantCopyStreaming: false,
      },
      {
        kind: "turn-fold",
        id: "fold-b",
        createdAt: "2026-12-24T09:00:03.000Z",
        runId: runB,
        label: "Working",
        expanded: false,
      },
    ] as unknown as ReadonlyArray<MessagesTimelineRow>;

    expect(findTimelineRowIndexForRun(rows, runA)).toBe(2);
    expect(findTimelineRowIndexForRun(rows, runB)).toBe(3);
    expect(findTimelineRowIndexForRun(rows, RunId.make("run_missing"))).toBe(-1);
  });
});
