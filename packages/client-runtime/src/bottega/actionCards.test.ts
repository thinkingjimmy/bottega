/**
 * [INPUT]: Synthetic BottegaActionView fixtures, Effect Cause errors, and provider option descriptor catalogs.
 * [OUTPUT]: Shared unit test suite for action-card stream reduction, activation rules, RPC error unwrapping, fallback composer resets, and provider-native reasoning option handling.
 * [POS]: Single consolidated unit test suite for shared Web/Mobile action-card client-runtime logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { IsoDateTime, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BottegaActionError, type BottegaActionView } from "@t3tools/contracts/bottega";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Cause from "effect/Cause";
import { describe, expect, it } from "vite-plus/test";

import {
  applyActionModelReasoningValue,
  bottegaActionComposerResetKey,
  buildDefaultActionModelSelection,
  capInitialLaunchRuntimeMode,
  EMPTY_REDUCED_THREAD_ACTION_STATE,
  extractBottegaActionRpcError,
  formatActionMarkdownCopy,
  isActionScopedToThread,
  isBottegaActionHardUnrecoverable,
  isFallbackLaunchCandidate,
  reduceBottegaActionStreamEvent,
  resolveActionModelReasoningState,
  resolveBottegaActionActivationPlan,
} from "./actionCards.ts";

function makeAction(overrides: Partial<BottegaActionView> = {}): BottegaActionView {
  return {
    actionId: "act_111111111111",
    sourceThreadId: ThreadId.make("thread-source"),
    sourceRunId: "run-1",
    sourceProjectId: ProjectId.make("proj-1"),
    artifactId: null,
    declaredKey: "send-fix",
    kind: "send_to_thread",
    label: "Send fix to worker",
    payload: {
      kind: "send_to_thread",
      threadId: ThreadId.make("thread-target"),
      message: "Please apply the webhook retry fix.",
    },
    payloadDigest: "digest-1",
    declaredSideFx: "workspace",
    expiresAt: null,
    status: "idle",
    result: null,
    errorMessage: null,
    executedAt: null,
    createdAt: IsoDateTime.make("2026-12-24T00:00:00.000Z"),
    updatedAt: IsoDateTime.make("2026-12-24T00:00:00.000Z"),
    resolvedTarget: {
      projectId: ProjectId.make("proj-1"),
      projectName: "Payments",
      threadId: ThreadId.make("thread-target"),
      threadTitle: "Webhook fix",
    },
    staleness: { kind: "none" },
    targetRuntimeMode: "auto-accept-edits",
    targetModelSelection: null,
    targetContextUsage: null,
    requiresPreview: false,
    ...overrides,
  };
}

describe("client-runtime actionCards", () => {
  it("reduces snapshot, upsert, and removed stream events and enforces thread scope", () => {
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
    expect(isActionScopedToThread(a1, ThreadId.make("thread-source"))).toBe(true);
    expect(isActionScopedToThread(a1, ThreadId.make("thread-target"))).toBe(false);
    expect(formatActionMarkdownCopy(a1)).toBe("Send fix to worker (Payments · Webhook fix)");
  });

  it("resolves unified activation plans for completed receipts, read-only open_target, and hard-stale actions", () => {
    const controlledSend = makeAction();
    expect(resolveBottegaActionActivationPlan(controlledSend, true)).toBe("execute_direct");
    expect(resolveBottegaActionActivationPlan(controlledSend, false)).toBe("noop");

    const doneSend = makeAction({
      status: "done",
      result: { targetThreadId: ThreadId.make("thread-target") },
    });
    expect(resolveBottegaActionActivationPlan(doneSend, true)).toBe("navigate_receipt");
    expect(resolveBottegaActionActivationPlan(doneSend, false)).toBe("navigate_receipt");

    const healthyOpen = makeAction({
      kind: "open_target",
      payload: {
        kind: "open_target",
        target: { type: "thread", threadId: ThreadId.make("thread-target") },
      },
    });
    expect(resolveBottegaActionActivationPlan(healthyOpen, true)).toBe("execute_direct");
    expect(resolveBottegaActionActivationPlan(healthyOpen, false)).toBe("navigate_local");

    const staleOpen = makeAction({
      kind: "open_target",
      payload: {
        kind: "open_target",
        target: { type: "thread", threadId: ThreadId.make("thread-target") },
      },
      staleness: { kind: "hard", reason: "thread_not_found" },
    });
    expect(isBottegaActionHardUnrecoverable(staleOpen)).toBe(true);
    expect(resolveBottegaActionActivationPlan(staleOpen, true)).toBe("noop");
    expect(resolveBottegaActionActivationPlan(staleOpen, false)).toBe("noop");

    const archivedFallback = makeAction({
      staleness: {
        kind: "hard",
        reason: "thread_archived",
        fallbackProjectId: ProjectId.make("proj-1"),
      },
      requiresPreview: true,
    });
    expect(isFallbackLaunchCandidate(archivedFallback)).toBe(true);
    expect(isBottegaActionHardUnrecoverable(archivedFallback)).toBe(false);
    expect(resolveBottegaActionActivationPlan(archivedFallback, true)).toBe("open_preview");
  });

  it("extracts PREVIEW_REQUIRED action payloads from wrapped Effect Causes", () => {
    const freshAction = makeAction({
      targetRuntimeMode: "full-access",
      requiresPreview: true,
    });
    const tagged = new BottegaActionError({
      code: "PREVIEW_REQUIRED",
      message: "Target escalated to full-access.",
      action: freshAction,
    });
    const extracted = extractBottegaActionRpcError({ cause: Cause.fail(tagged) });
    expect(extracted?.code).toBe("PREVIEW_REQUIRED");
    expect(extracted?.action?.targetRuntimeMode).toBe("full-access");
  });

  it("changes composer reset key and caps initial launch mode when send_to_thread transitions to fallback launch", () => {
    const liveFullAccess = makeAction({
      targetRuntimeMode: "full-access",
      requiresPreview: true,
    });
    const archivedFallback = makeAction({
      staleness: {
        kind: "hard",
        reason: "thread_archived",
        fallbackProjectId: ProjectId.make("proj-1"),
      },
      targetRuntimeMode: "auto-accept-edits",
      requiresPreview: true,
    });

    expect(bottegaActionComposerResetKey(archivedFallback)).not.toBe(
      bottegaActionComposerResetKey(liveFullAccess),
    );
    expect(capInitialLaunchRuntimeMode("full-access")).toBe("auto-accept-edits");
    expect(capInitialLaunchRuntimeMode("auto")).toBe("auto-accept-edits");
    expect(capInitialLaunchRuntimeMode("approval-required")).toBe("approval-required");
  });

  it("uses real provider optionDescriptors, resets stale options on model switch, and hides unsupported controls", () => {
    const providers: ReadonlyArray<ServerProvider> = [
      {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        driver: ProviderDriverKind.make("claudeAgent"),
        displayName: "Claude",
        enabled: true,
        installed: true,
        version: null,
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt: IsoDateTime.make("2026-12-24T00:00:00.000Z"),
        slashCommands: [],
        skills: [],
        models: [
          {
            slug: "claude-opus-5-5",
            name: "Claude Opus 5.5",
            isCustom: false,
            capabilities: {
              optionDescriptors: [
                {
                  id: "effort",
                  label: "Effort",
                  type: "select",
                  role: "reasoning",
                  currentValue: "medium",
                  options: [
                    { id: "low", label: "Low" },
                    { id: "medium", label: "Medium" },
                    { id: "high", label: "High" },
                  ],
                },
              ],
            },
          },
          {
            slug: "claude-haiku-plain",
            name: "Claude Haiku Plain",
            isCustom: false,
            capabilities: {
              optionDescriptors: [],
            },
          },
        ],
      },
    ];

    const opusSelection = buildDefaultActionModelSelection(
      providers,
      ProviderInstanceId.make("claudeAgent"),
      "claude-opus-5-5",
    );
    const opusState = resolveActionModelReasoningState(providers, opusSelection);
    expect(opusState.reasoningDescriptor?.id).toBe("effort");
    expect(opusState.currentValue).toBe("medium");

    const updated = applyActionModelReasoningValue(providers, opusSelection, "high");
    expect(updated.options).toEqual([{ id: "effort", value: "high" }]);

    // Switching to a model without reasoning descriptors resets stale options and hides the control.
    const plainSelection = buildDefaultActionModelSelection(
      providers,
      ProviderInstanceId.make("claudeAgent"),
      "claude-haiku-plain",
    );
    expect(plainSelection.options).toBeUndefined();
    expect(resolveActionModelReasoningState(providers, plainSelection).reasoningDescriptor).toBe(
      null,
    );
  });
});
