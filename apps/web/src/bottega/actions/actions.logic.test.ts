/**
 * [INPUT]: Pure Web In-Place Action Cards logic (`actions.logic.ts`), HAST paragraph nodes, and stream/error fixtures.
 * [OUTPUT]: Unit tests for stream event reduction, HAST standalone action link extraction, fallback launch detection, copy formatting, and `PREVIEW_REQUIRED` extraction.
 * [POS]: Fast Node unit tests for `apps/web/src/bottega/actions/actions.logic.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { IsoDateTime, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BottegaActionError, type BottegaActionView } from "@t3tools/contracts/bottega";
import * as Cause from "effect/Cause";
import type { Element as HastElement } from "hast";
import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_REDUCED_THREAD_ACTION_STATE,
  extractBottegaActionRpcError,
  extractStandaloneActionLinksFromHast,
  formatActionMarkdownCopy,
  isActionScopedToThread,
  isFallbackLaunchAction,
  isLaunchLikeAction,
  isStandaloneActionHastElement,
  reduceBottegaActionStreamEvent,
} from "./actions.logic";

const NOW = IsoDateTime.make("2026-12-24T09:00:00.000Z");
const PROJECT_ID = ProjectId.make("proj_main");
const THREAD_A = ThreadId.make("thread_a");
const THREAD_B = ThreadId.make("thread_b");

function makeAction(overrides: Partial<BottegaActionView> = {}): BottegaActionView {
  return {
    actionId: "act_01jf8k2m9p01",
    sourceThreadId: THREAD_A,
    sourceRunId: "run_1",
    sourceProjectId: PROJECT_ID,
    artifactId: null,
    declaredKey: "k1",
    kind: "send_to_thread",
    label: "Forward alert",
    payload: {
      kind: "send_to_thread",
      threadId: THREAD_B,
      message: "Check prod latency spike",
    },
    payloadDigest: "digest_abc",
    declaredSideFx: "workspace",
    expiresAt: null,
    status: "idle",
    result: null,
    errorMessage: null,
    executedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    resolvedTarget: {
      projectId: PROJECT_ID,
      projectName: "payments-api",
      threadId: THREAD_B,
      threadTitle: "Prod On-Call",
      artifactId: null,
      artifactTitle: null,
      tableName: null,
      workspaceBranch: "main",
      isGitRepo: true,
    },
    targetRuntimeMode: "auto-accept-edits",
    targetModelSelection: null,
    targetContextUsage: { usedTokens: 42_000, maxTokens: 100_000, percent: 42 },
    staleness: { kind: "none" },
    requiresPreview: false,
    ...overrides,
  };
}

function makeAnchor(href: string, label: string): HastElement {
  return {
    type: "element",
    tagName: "a",
    properties: { href },
    children: [{ type: "text", value: label }],
  };
}

describe("actions.logic", () => {
  it("reduces snapshot, upsert, and removed stream events deterministically", () => {
    const a1 = makeAction({ actionId: "act_111111111111" });
    const a2 = makeAction({ actionId: "act_222222222222", label: "Second" });

    const s1 = reduceBottegaActionStreamEvent(EMPTY_REDUCED_THREAD_ACTION_STATE, {
      kind: "snapshot",
      actions: [a1],
    });
    expect(s1.loaded).toBe(true);
    expect(Object.keys(s1.actionsById)).toEqual(["act_111111111111"]);

    const s2 = reduceBottegaActionStreamEvent(s1, { kind: "upsert", action: a2 });
    expect(Object.keys(s2.actionsById).sort()).toEqual(["act_111111111111", "act_222222222222"]);

    const s3 = reduceBottegaActionStreamEvent(s2, {
      kind: "removed",
      actionIds: ["act_111111111111"],
    });
    expect(Object.keys(s3.actionsById)).toEqual(["act_222222222222"]);
  });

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

  it("enforces thread scope, fallback launch detection, copy format, and PREVIEW_REQUIRED extraction", () => {
    const action = makeAction();
    expect(isActionScopedToThread(action, THREAD_A)).toBe(true);
    expect(isActionScopedToThread(action, THREAD_B)).toBe(false);
    expect(formatActionMarkdownCopy(action)).toBe("Forward alert (payments-api · Prod On-Call)");

    const hardStaleFallback = makeAction({
      staleness: {
        kind: "hard",
        reason: "thread_archived",
        fallbackProjectId: PROJECT_ID,
      },
      requiresPreview: true,
    });
    expect(isFallbackLaunchAction(hardStaleFallback)).toBe(true);
    expect(isLaunchLikeAction(hardStaleFallback)).toBe(true);

    const err = new BottegaActionError({
      code: "PREVIEW_REQUIRED",
      message: "Target thread is now full-access.",
      action: makeAction({ targetRuntimeMode: "full-access", requiresPreview: true }),
    });
    const extracted = extractBottegaActionRpcError(Cause.fail(err));
    expect(extracted?.code).toBe("PREVIEW_REQUIRED");
    expect(extracted?.action?.requiresPreview).toBe(true);
    expect(extracted?.action?.targetRuntimeMode).toBe("full-access");
  });
});
