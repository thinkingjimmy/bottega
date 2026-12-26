/**
 * [INPUT]: Synthetic side-chat shells, capsule width/crowding states, composer guard inputs, and multiline drafts.
 * [OUTPUT]: Unit tests for mobile side-chat status projection, width-aware compaction, draft prefill, and composer eligibility.
 * [POS]: Verifies threadSideChatsCapsule.logic.ts without mounting native iOS/Android views.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { parseSideChatCommand } from "@t3tools/shared/composerTrigger";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  canPrefillSideChatInComposer,
  deriveMobileSideChatItems,
  resolveFloatingSideChatsMetrics,
  resolveSideChatDraftPrefill,
  resolveSideChatsCapsulePresentation,
  resolveSideChatsPriorityStatus,
} from "./threadSideChatsCapsule.logic";

const PARENT_ID = ThreadId.make("thread-parent");
const ENV_ID = EnvironmentId.make("env-local");

function makeSideChatShell(overrides: {
  readonly id: string;
  readonly title: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly status?:
    | "idle"
    | "preparing"
    | "queued"
    | "running"
    | "waiting"
    | "completed"
    | "failed";
  readonly connectionPhase?: EnvironmentThreadShell["connectionPhase"];
  readonly blockedOnThreadWait?: boolean;
  readonly hasPendingApprovals?: boolean;
  readonly hasPendingUserInput?: boolean;
}): EnvironmentThreadShell {
  const id = ThreadId.make(overrides.id);
  const createdAt = overrides.createdAt ?? "2026-12-17T04:00:00.000Z";
  const updatedAt = overrides.updatedAt ?? createdAt;
  const status = overrides.status ?? "completed";
  const activeRunStatus =
    status === "preparing" || status === "queued" || status === "running" || status === "waiting"
      ? status
      : null;
  return {
    environmentId: ENV_ID,
    id,
    title: overrides.title,
    createdAt,
    updatedAt,
    connectionPhase: overrides.connectionPhase,
    blockedOnThreadWait: overrides.blockedOnThreadWait,
    runtime: activeRunStatus !== null ? { status: activeRunStatus } : null,
    hasPendingApprovals: overrides.hasPendingApprovals ?? false,
    hasPendingUserInput: overrides.hasPendingUserInput ?? false,
    pendingSubagentRequest: null,
    source: {
      id,
      title: overrides.title,
      createdAt: DateTime.makeUnsafe(createdAt),
      updatedAt: DateTime.makeUnsafe(updatedAt),
      status,
      activityRunStatus: activeRunStatus,
      lineage: {
        parentThreadId: PARENT_ID,
        sideChat: true,
      },
    },
  } as unknown as EnvironmentThreadShell;
}

describe("threadSideChatsCapsule.logic", () => {
  it("projects connection states, distinct run states, and attention status without collapsing them into running", () => {
    const items = deriveMobileSideChatItems({
      currentThreadId: PARENT_ID,
      liveShells: [
        makeSideChatShell({ id: "sc-approval", title: "Approval", hasPendingApprovals: true }),
        makeSideChatShell({ id: "sc-input", title: "Input", hasPendingUserInput: true }),
        makeSideChatShell({ id: "sc-queued", title: "Queued", status: "queued" }),
        makeSideChatShell({ id: "sc-waiting", title: "Waiting", status: "waiting" }),
        makeSideChatShell({
          id: "sc-blocked",
          title: "Blocked",
          status: "running",
          blockedOnThreadWait: true,
        }),
        makeSideChatShell({ id: "sc-preparing", title: "Preparing", status: "preparing" }),
        makeSideChatShell({ id: "sc-running", title: "Running", status: "running" }),
        makeSideChatShell({
          id: "sc-reconnecting",
          title: "Reconnecting",
          status: "running",
          connectionPhase: "reconnecting",
        }),
        makeSideChatShell({
          id: "sc-local-outage",
          title: "Device offline",
          status: "running",
          connectionPhase: "offline",
        }),
        makeSideChatShell({
          id: "sc-offline",
          title: "Host unavailable",
          status: "running",
          connectionPhase: "error",
        }),
        makeSideChatShell({ id: "sc-failed", title: "Failed", status: "failed" }),
        makeSideChatShell({ id: "sc-idle", title: "Idle", status: "completed" }),
      ],
    });

    const statusById = Object.fromEntries(items.map((item) => [item.id, item.status]));
    expect(statusById).toEqual({
      "sc-approval": "approval",
      "sc-input": "input",
      "sc-queued": "queued",
      "sc-waiting": "waiting",
      "sc-blocked": "waiting",
      "sc-preparing": "preparing",
      "sc-running": "running",
      "sc-reconnecting": "reconnecting",
      "sc-local-outage": "running",
      "sc-offline": "offline",
      "sc-failed": "failed",
      "sc-idle": "idle",
    });
    expect(resolveSideChatsPriorityStatus(items)).toBe("approval");
    expect(
      resolveSideChatsPriorityStatus([
        { status: "offline" },
        { status: "queued" },
        { status: "idle" },
      ]),
    ).toBe("queued");
  });

  it("compacts single and multi-chat capsules when crowded or too narrow for full labels", () => {
    const one = deriveMobileSideChatItems({
      currentThreadId: PARENT_ID,
      liveShells: [makeSideChatShell({ id: "sc-1", title: "优化中文产品定位文案" })],
    });
    const many = deriveMobileSideChatItems({
      currentThreadId: PARENT_ID,
      liveShells: [
        makeSideChatShell({ id: "sc-1", title: "First" }),
        makeSideChatShell({ id: "sc-2", title: "Second", status: "running" }),
      ],
    });

    expect(
      resolveSideChatsCapsulePresentation({ sideChats: [], crowded: false, availableWidth: 260 }),
    ).toBeNull();

    expect(
      resolveSideChatsCapsulePresentation({ sideChats: one, crowded: false, availableWidth: 200 }),
    ).toMatchObject({
      mode: "single",
      action: "open-thread",
      titleMaxWidth: 132,
    });

    expect(
      resolveSideChatsCapsulePresentation({ sideChats: one, crowded: false, availableWidth: 300 }),
    ).toMatchObject({
      mode: "single",
      titleMaxWidth: 184,
    });

    // Narrow 100dp slot cannot fit 68dp chrome + 72dp minimum title, so it compacts cleanly.
    expect(
      resolveSideChatsCapsulePresentation({ sideChats: one, crowded: false, availableWidth: 100 }),
    ).toMatchObject({
      mode: "compact",
      action: "open-thread",
      count: 1,
    });

    // Narrow 320dp Android pane with both previews + scroll-to-end leaves 155dp -> compacts counts.
    const narrowMetrics = resolveFloatingSideChatsMetrics({
      sideChatCount: many.length,
      hasStatus: false,
      hasExtensionStatus: false,
      hasActions: false,
      hasQueue: false,
      hasDevicePreview: true,
      hasBrowserPreview: true,
      controlHeight: 44,
      rowWidth: 320,
      reservedWidth: 76,
      previewWidth: 89,
      queueWidth: 0,
    });
    expect(narrowMetrics.availableWidth).toBe(155);
    expect(narrowMetrics.previewCompact).toBe(true);
    expect(
      resolveSideChatsCapsulePresentation({
        sideChats: many,
        crowded: narrowMetrics.crowded,
        availableWidth: narrowMetrics.availableWidth,
      }),
    ).toMatchObject({
      mode: "compact",
      action: "open-sheet",
      count: 2,
      priorityStatus: "running",
    });

    // 384dp pane with both previews + scroll-to-end leaves 219dp: fits at 1x, compacts at 1.5x text scale.
    expect(
      resolveSideChatsCapsulePresentation({
        sideChats: many,
        crowded: false,
        availableWidth: 219,
        fontScale: 1,
      }),
    ).toMatchObject({
      mode: "count",
      action: "open-sheet",
      count: 2,
      priorityStatus: "running",
      labelMaxWidth: 151,
    });

    expect(
      resolveSideChatsCapsulePresentation({
        sideChats: many,
        crowded: false,
        availableWidth: 219,
        fontScale: 1.5,
      }),
    ).toMatchObject({
      mode: "compact",
      action: "open-sheet",
      count: 2,
      priorityStatus: "running",
    });

    expect(
      resolveSideChatsCapsulePresentation({
        sideChats: one,
        crowded: false,
        availableWidth: 160,
        fontScale: 1.5,
      }),
    ).toMatchObject({
      mode: "compact",
      action: "open-thread",
      count: 1,
    });

    expect(
      resolveSideChatsCapsulePresentation({ sideChats: many, crowded: true, availableWidth: 260 }),
    ).toMatchObject({
      mode: "compact",
      action: "open-sheet",
      count: 2,
    });
  });

  it("prefills /side while preserving multiline indentation and avoiding duplicate prefixes", () => {
    expect(resolveSideChatDraftPrefill("")).toBe("/side ");
    expect(resolveSideChatDraftPrefill("   ")).toBe("/side ");
    expect(resolveSideChatDraftPrefill("check dark mode")).toBe("/side check dark mode");
    expect(resolveSideChatDraftPrefill("/side")).toBe("/side ");
    expect(resolveSideChatDraftPrefill("/side already started")).toBe("/side already started");
    expect(resolveSideChatDraftPrefill("/btw")).toBe("/btw ");
    expect(resolveSideChatDraftPrefill("/btw quick question")).toBe("/btw quick question");

    const indentedYaml = "  service:\n    replicas: 2";
    const prefilled = resolveSideChatDraftPrefill(indentedYaml);
    expect(prefilled).toBe("/side\n  service:\n    replicas: 2");
    expect(parseSideChatCommand(prefilled)?.prompt).toBe(indentedYaml);
  });

  it("blocks /side prefill while a send is in flight for the same draft", () => {
    const base = {
      offersSideChat: true,
      isDraft: false,
      canOperateThread: true,
      hasQueuedRunEdit: false,
      isSavingQueuedEdit: false,
      hasPendingApproval: false,
      hasPendingUserInput: false,
      showSettledComposer: false,
      isProviderSubagent: false,
      composerSlotHidden: false,
      composerDraftKey: "env:thread-1",
      pendingSendOwnerKey: null,
    };
    expect(canPrefillSideChatInComposer(base)).toBe(true);
    expect(canPrefillSideChatInComposer({ ...base, pendingSendOwnerKey: "env:thread-1" })).toBe(
      false,
    );
  });
});
