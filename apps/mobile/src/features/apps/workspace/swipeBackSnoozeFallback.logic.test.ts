/**
 * [INPUT]: Synthetic pending swipe-back snooze identities and live thread/group shell snapshots.
 * [OUTPUT]: Unit test coverage proving Home fallback snooze sheets re-evaluate live membership and eligibility before confirming.
 * [POS]: Covers swipeBackSnoozeFallback.logic.ts without mounting native sheets or stores.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { resolvePendingSwipeBackSnoozeTargets } from "./swipeBackSnoozeFallback.logic";

const ENV = EnvironmentId.make("env-local");
const PROJECT = ProjectId.make("project-a");
const NOW = "2026-12-28T10:00:00.000Z";
const GROUP: ThreadGroup = { id: "group-1", name: "Mobile Triage" };

function makeShell(overrides: {
  readonly id: string;
  readonly group?: ThreadGroup | null;
  readonly archivedAt?: string | null;
  readonly settledOverride?: "settled" | "active" | null;
  readonly snoozedUntil?: string | null;
  readonly hasPendingApprovals?: boolean;
}): EnvironmentThreadShell {
  const id = ThreadId.make(overrides.id);
  const updatedAt = "2026-12-28T09:00:00.000Z";
  return {
    environmentId: ENV,
    id,
    projectId: PROJECT,
    title: overrides.id,
    group: overrides.group === undefined ? GROUP : overrides.group,
    archivedAt: overrides.archivedAt ?? null,
    settledOverride: overrides.settledOverride ?? null,
    settledAt: null,
    pinnedAt: null,
    snoozedUntil: overrides.snoozedUntil ?? null,
    snoozedAt: null,
    updatedAt,
    createdAt: updatedAt,
    lastVisitedAt: null,
    latestRun: null,
    latestUserMessageAt: null,
    runtime: null,
    hasPendingApprovals: overrides.hasPendingApprovals ?? false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    pendingBackgroundTasks: [],
    source: {
      id,
      title: overrides.id,
      createdAt: DateTime.makeUnsafe(updatedAt),
      updatedAt: DateTime.makeUnsafe(updatedAt),
      pendingRuntimeRequest: null,
      lineage: { parentThreadId: null, sideChat: false },
    },
  } as unknown as EnvironmentThreadShell;
}

describe("resolvePendingSwipeBackSnoozeTargets", () => {
  it("excludes former members that left the group before confirmation", () => {
    const memberA = makeShell({ id: "t-a", group: null });
    const memberB = makeShell({ id: "t-b", group: GROUP });

    const targets = resolvePendingSwipeBackSnoozeTargets({
      pending: {
        id: "req-1",
        kind: "group",
        groupId: GROUP.id,
        environmentId: ENV,
        threadId: memberA.id,
      },
      allShells: [memberA, memberB],
      now: NOW,
      canOperateMember: () => true,
    });

    expect(targets.map((shell) => shell.id)).toEqual([memberB.id]);
  });

  it("refuses partial group snooze when a live member gains a pending approval", () => {
    const memberA = makeShell({ id: "t-a", group: GROUP });
    const memberB = makeShell({ id: "t-b", group: GROUP, hasPendingApprovals: true });

    const targets = resolvePendingSwipeBackSnoozeTargets({
      pending: {
        id: "req-2",
        kind: "group",
        groupId: GROUP.id,
        environmentId: ENV,
        threadId: memberA.id,
      },
      allShells: [memberA, memberB],
      now: NOW,
      canOperateMember: () => true,
    });

    expect(targets).toEqual([]);
  });

  it("re-checks single-thread eligibility against live state", () => {
    const active = makeShell({ id: "t-1", group: null });
    const blocked = makeShell({ id: "t-1", group: null, hasPendingApprovals: true });

    expect(
      resolvePendingSwipeBackSnoozeTargets({
        pending: {
          id: "req-3",
          kind: "thread",
          environmentId: ENV,
          threadId: active.id,
        },
        allShells: [active],
        now: NOW,
        canOperateMember: () => true,
      }).map((shell) => shell.id),
    ).toEqual([active.id]);

    expect(
      resolvePendingSwipeBackSnoozeTargets({
        pending: {
          id: "req-3",
          kind: "thread",
          environmentId: ENV,
          threadId: blocked.id,
        },
        allShells: [blocked],
        now: NOW,
        canOperateMember: () => true,
      }),
    ).toEqual([]);
  });
});
