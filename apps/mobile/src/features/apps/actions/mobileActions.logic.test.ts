/**
 * [INPUT]: Pure mobile action card state logic and mobile assistant citation selector alignment.
 * [OUTPUT]: Unit tests verifying mobile stream reduction, fallback launch detection, and citation path alignment when standalone Bottega action cards appear in replies.
 * [POS]: Node unit test suite for Mobile In-Place Action Cards logic and citation parity.
 * [PROTOCOL]: Update this header when making changes.
 */

import { IsoDateTime, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionView } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import { collectMobileAssistantTextSelectors } from "../../../lib/assistantCitationSelection";
import {
  EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE,
  isMobileActionScopedToThread,
  isMobileFallbackLaunchAction,
  reduceMobileBottegaActionStreamEvent,
} from "./mobileActions.logic";

const NOW = IsoDateTime.make("2026-12-24T09:00:00.000Z");
const PROJECT_ID = ProjectId.make("proj_mobile");
const THREAD_A = ThreadId.make("thread_mobile_a");
const THREAD_B = ThreadId.make("thread_mobile_b");

function makeAction(overrides: Partial<BottegaActionView> = {}): BottegaActionView {
  return {
    actionId: "act_mobile000001",
    sourceThreadId: THREAD_A,
    sourceRunId: "run_1",
    sourceProjectId: PROJECT_ID,
    artifactId: null,
    declaredKey: "k1",
    kind: "send_to_thread",
    label: "Send check-in",
    payload: { kind: "send_to_thread", threadId: THREAD_B, message: "Status?" },
    payloadDigest: "digest_1",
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
      projectName: "ios-app",
      threadId: THREAD_B,
      threadTitle: "Release Train",
      artifactId: null,
      artifactTitle: null,
      tableName: null,
      workspaceBranch: "main",
      isGitRepo: true,
    },
    targetRuntimeMode: "auto-accept-edits",
    targetModelSelection: null,
    targetContextUsage: { usedTokens: 30_000, maxTokens: 100_000, percent: 30 },
    staleness: { kind: "none" },
    requiresPreview: false,
    ...overrides,
  };
}

describe("mobileActions.logic", () => {
  it("reduces mobile action stream events and classifies hard-stale fallback", () => {
    const action = makeAction({
      staleness: { kind: "hard", reason: "thread_archived", fallbackProjectId: PROJECT_ID },
      requiresPreview: true,
    });
    const state = reduceMobileBottegaActionStreamEvent(EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE, {
      kind: "snapshot",
      actions: [action],
    });
    expect(state.loaded).toBe(true);
    expect(isMobileActionScopedToThread(state.actionsById[action.actionId], THREAD_A)).toBe(true);
    expect(isMobileActionScopedToThread(state.actionsById[action.actionId], THREAD_B)).toBe(false);
    expect(isMobileFallbackLaunchAction(action)).toBe(true);
  });

  it("keeps mobile citation path indices aligned around standalone Bottega action cards", () => {
    const markdown = [
      "First paragraph before action.",
      "",
      "[Forward alert](http://bottega.localhost/action/act_mobile000001)",
      "",
      "Second paragraph after action.",
    ].join("\n");

    // Segment 0 is before the card; segment 1 is the action-card (skipped); segment 2 is after the card.
    const selectors = collectMobileAssistantTextSelectors(
      markdown,
      "0:2",
      "Second paragraph after action.",
    );
    expect(selectors).toHaveLength(1);
    expect(selectors[0]?.selector.text).toBe("Second paragraph after action.");
  });
});
