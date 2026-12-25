/**
 * [INPUT]: Synthetic bound thread shells, thread projections, task modes, server sync capability, overrides, and permissions.
 * [OUTPUT]: Unit tests for shared bound-thread model editability, pending-edit blocking, and cross-provider constraints.
 * [POS]: Client-runtime verification suite shared by Web and Mobile scheduled task editors.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadStructure } from "../state/models.ts";
import {
  resolveBoundThreadModelState,
  updateBoundThreadModelOverride,
  type BoundThreadModelTarget,
} from "./scheduledTaskBoundModel.ts";

const codexId = ProviderInstanceId.make("codex");
const claudeId = ProviderInstanceId.make("claudeAgent");
const threadA = ThreadId.make("thread:a");
const threadB = ThreadId.make("thread:b");
const providers = [
  { instanceId: codexId, driver: ProviderDriverKind.make("codex") },
  { instanceId: claudeId, driver: ProviderDriverKind.make("claudeAgent") },
];

const codexLow: ModelSelection = {
  instanceId: codexId,
  model: "gpt-5.4",
  options: [{ id: "reasoningEffort", value: "low" }],
};
const codexHigh: ModelSelection = {
  instanceId: codexId,
  model: "gpt-5.4",
  options: [{ id: "reasoningEffort", value: "high" }],
};
const claudeSonnet: ModelSelection = {
  instanceId: claudeId,
  model: "claude-sonnet-4-6",
};

function makeTarget(overrides: Partial<BoundThreadModelTarget> = {}): BoundThreadModelTarget {
  return {
    id: threadA,
    title: "Release checklist",
    modelSelection: codexLow,
    archivedAt: null,
    deletedAt: null,
    handoff: null,
    lineage: {
      rootThreadId: threadA,
      relationshipToParent: null,
      sideChat: false,
      parentThreadId: null,
    },
    latestRun: null,
    runtime: null,
    latestUserMessageAt: null,
    itemCount: 0,
    ...overrides,
  };
}

function makeProjection(supportsHandoff: boolean, activeRun = false): ThreadStructure {
  return {
    thread: {
      id: threadA,
      activeProviderThreadId: "pt:1",
      historyOrigin: "native",
    },
    runs: activeRun ? [{ id: "run:1", status: "running" }] : [],
    providerThreads: [{ id: "pt:1", appThreadId: threadA }],
    providerSessions: [
      {
        id: "sess:1",
        providerInstanceId: codexId,
        status: "ready",
        capabilities: {
          sessions: { supportsProviderSwitchingViaHandoff: supportsHandoff },
        },
      },
    ],
  } as unknown as ThreadStructure;
}

describe("scheduledTaskBoundModel", () => {
  it("tracks explicit edits only for the bound thread and ignores stale overrides on another thread", () => {
    const untouched = resolveBoundThreadModelState({
      boundThreadId: threadA,
      boundThread: makeTarget(),
      threadMode: "continue",
      override: null,
      unboundSelection: claudeSonnet,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(untouched.shownSelection).toEqual(codexLow);
    expect(untouched.hasPendingBoundModelEdit).toBe(false);
    expect(untouched.hasExplicitBoundModelChange).toBe(false);
    expect(untouched.pendingBoundModelBlockReason).toBeNull();
    expect(untouched.canEdit).toBe(true);
    expect(untouched.supportsProviderSwitch).toBe(true);

    const edited = resolveBoundThreadModelState({
      boundThreadId: threadA,
      boundThread: makeTarget(),
      threadMode: "continue",
      override: { threadId: threadA, selection: codexHigh },
      unboundSelection: claudeSonnet,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(edited.shownSelection).toEqual(codexHigh);
    expect(edited.hasPendingBoundModelEdit).toBe(true);
    expect(edited.hasExplicitBoundModelChange).toBe(true);
    expect(edited.pendingBoundModelBlockReason).toBeNull();

    // Override targeting Thread A must not apply after rebinding to Thread B.
    const rebound = resolveBoundThreadModelState({
      boundThreadId: threadB,
      boundThread: makeTarget({ id: threadB, modelSelection: claudeSonnet }),
      threadMode: "continue",
      override: { threadId: threadA, selection: codexHigh },
      unboundSelection: codexLow,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(rebound.shownSelection).toEqual(claudeSonnet);
    expect(rebound.hasPendingBoundModelEdit).toBe(false);
    expect(rebound.hasExplicitBoundModelChange).toBe(false);

    // Picking back to the thread's live selection (including implicit fastMode: false) clears the override.
    expect(
      updateBoundThreadModelOverride({
        boundThreadId: threadA,
        boundThread: makeTarget(),
        nextSelection: {
          instanceId: codexId,
          model: "gpt-5.4",
          options: [
            { id: "reasoningEffort", value: "low" },
            { id: "fastMode", value: false },
          ],
        },
      }),
    ).toBeNull();
  });

  it("enforces cross-provider switching constraints across handoff, fresh_session, and active runs", () => {
    const locked = resolveBoundThreadModelState({
      boundThreadId: threadA,
      boundThread: makeTarget({ itemCount: 2 }),
      boundProjection: makeProjection(false),
      threadMode: "continue",
      override: null,
      unboundSelection: null,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(locked.supportsProviderSwitch).toBe(false);
    expect(locked.lockedProviderDriver).toBe("codex");
    expect(locked.lockedProviderInstanceId).toBe(codexId);
    expect(locked.providerSwitchBlockReason).toContain("does not support switching providers");

    const handoffAllowed = resolveBoundThreadModelState({
      boundThreadId: threadA,
      boundThread: makeTarget({ itemCount: 2 }),
      boundProjection: makeProjection(true),
      threadMode: "continue",
      override: null,
      unboundSelection: null,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(handoffAllowed.supportsProviderSwitch).toBe(true);
    expect(handoffAllowed.lockedProviderDriver).toBeNull();

    const freshSession = resolveBoundThreadModelState({
      boundThreadId: threadA,
      boundThread: makeTarget({ itemCount: 2 }),
      boundProjection: makeProjection(false),
      threadMode: "fresh_session",
      override: null,
      unboundSelection: null,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(freshSession.supportsProviderSwitch).toBe(true);
    expect(freshSession.lockedProviderDriver).toBeNull();

    const activeRun = resolveBoundThreadModelState({
      boundThreadId: threadA,
      boundThread: makeTarget({ latestRun: { status: "running" } }),
      boundProjection: makeProjection(true, true),
      threadMode: "fresh_session",
      override: null,
      unboundSelection: null,
      connected: true,
      canOperate: true,
      providers,
    });
    expect(activeRun.canEdit).toBe(true);
    expect(activeRun.hasActiveRun).toBe(true);
    expect(activeRun.supportsProviderSwitch).toBe(false);
    expect(activeRun.lockedProviderDriver).toBe("codex");
    expect(activeRun.providerSwitchBlockReason).toContain("current turn");
  });

  it("blocks pending edits with a reason when editability lapses or the server lacks sync support", () => {
    const cases: Array<{
      readonly name: string;
      readonly canOperate?: boolean;
      readonly supportsBoundModelSync?: boolean;
      readonly thread: BoundThreadModelTarget | null;
      readonly expectedSnippet: string;
    }> = [
      {
        name: "older server lacking scheduledTaskBoundModelSync",
        supportsBoundModelSync: false,
        thread: makeTarget(),
        expectedSnippet: "Update this environment",
      },
      {
        name: "missing operate permission",
        canOperate: false,
        thread: makeTarget(),
        expectedSnippet: "permission",
      },
      {
        name: "temporarily missing thread shell",
        thread: null,
        expectedSnippet: "Loading",
      },
      {
        name: "archived thread",
        thread: makeTarget({ archivedAt: "2026-10-01T00:00:00.000Z" }),
        expectedSnippet: "archived",
      },
      {
        name: "departed thread",
        thread: makeTarget({ handoff: { state: "departed" } }),
        expectedSnippet: "moved",
      },
      {
        name: "departing thread",
        thread: makeTarget({ handoff: { state: "departing" } }),
        expectedSnippet: "moving",
      },
      {
        name: "provider-native read-only subagent",
        thread: makeTarget({
          lineage: {
            rootThreadId: threadB,
            relationshipToParent: "subagent",
            sideChat: false,
            parentThreadId: threadB,
          },
          creationSource: "provider",
        }),
        expectedSnippet: "read-only",
      },
      {
        name: "provider-native read-only subagent via EnvironmentThreadShell source",
        thread: makeTarget({
          source: {
            lineage: {
              rootThreadId: threadB,
              relationshipToParent: "subagent",
              sideChat: false,
              parentThreadId: threadB,
            },
            creationSource: "provider",
          },
        }),
        expectedSnippet: "read-only",
      },
    ];

    for (const testCase of cases) {
      const state = resolveBoundThreadModelState({
        boundThreadId: threadA,
        boundThread: testCase.thread,
        threadMode: "continue",
        override: { threadId: threadA, selection: codexHigh },
        unboundSelection: null,
        connected: true,
        canOperate: testCase.canOperate ?? true,
        supportsBoundModelSync: testCase.supportsBoundModelSync ?? true,
        providers,
      });
      expect(state.canEdit, testCase.name).toBe(false);
      expect(state.hasPendingBoundModelEdit, testCase.name).toBe(true);
      expect(state.hasExplicitBoundModelChange, testCase.name).toBe(false);
      expect(state.readOnlyReason, testCase.name).toContain(testCase.expectedSnippet);
      expect(state.pendingBoundModelBlockReason, testCase.name).toContain(testCase.expectedSnippet);
    }
  });
});
