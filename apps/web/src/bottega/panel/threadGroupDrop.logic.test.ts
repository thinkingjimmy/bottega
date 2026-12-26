/**
 * [INPUT]: Sidebar conversations and the group membership reported by each machine.
 * [OUTPUT]: Checks drag boundaries, drop eligibility, placement and recovery from a rejected change.
 * [POS]: Thread grouping tests for the multi-column workspace.
 * [PROTOCOL]: Update this header when making changes.
 */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "~/test-fixtures";
import { groupThreadColumnKey, groupToolColumnKey } from "./multiColumnGroupWorkspace.logic";
import {
  applyThreadGroupDrop,
  canGroupThreads,
  layoutAfterGroupDrop,
  planThreadColumnDrag,
} from "./threadGroupDrop.logic";

const target = makeThreadFixture({ title: "Release notes" });
const source = makeThreadFixture({ environmentId: EnvironmentId.make("other") });
const group: ThreadGroup = { id: "release", name: "Release" };

it("crosses multiple original dividers and ignores small reversals at a divider", () => {
  const plan = planThreadColumnDrag(
    [
      { left: 100, right: 400 },
      { left: 406, right: 866 },
      { left: 872, right: 1132 },
      { left: 1138, right: 1500 },
    ],
    1,
  );
  expect(plan.target(1450, 1)).toBe(3);
  expect(plan.target(1132, 3)).toBe(3);
  expect(plan.target(1100, 3)).toBe(2);
  expect(plan.target(1138, 2)).toBe(2);
  expect(plan.target(200, 2)).toBe(0);
  expect(plan.target(410, 0)).toBe(0);
  expect(plan.target(480, 0)).toBe(1);
  expect(plan.target(1505, 3)).toBe(1);
});

describe("dragging a thread onto another conversation", () => {
  it("compares identities across machines and keeps listed threads in their existing groups", () => {
    expect(canGroupThreads(target, target)).toBe(false);
    expect(canGroupThreads(source, target)).toBe(true);
    expect(canGroupThreads({ ...source, group }, target)).toBe(false);
    expect(canGroupThreads(source, { ...target, archivedAt: target.createdAt })).toBe(false);
  });

  it("undoes the first join if the open conversation changed before the second join", async () => {
    const memberships: (ThreadGroup | null)[] = [null];
    const saved = await applyThreadGroupDrop(source, target, group, async ([change]) => {
      if (
        !change ||
        change.thread.id !== source.id ||
        change.thread.environmentId !== source.environmentId
      )
        return false;
      if ((change.thread.group ?? null) !== memberships.at(-1)) return false;
      memberships.push(change.group);
      return true;
    });
    expect(saved).toBe(false);
    expect(memberships).toEqual([null, group, null]);
  });

  it("inserts next to the chosen conversation and keeps the other columns and widths in order", () => {
    const first = scopeThreadRef(target.environmentId, target.id);
    const second = scopeThreadRef(source.environmentId, source.id);
    const third = scopeThreadRef(source.environmentId, ThreadId.make("follow-up"));
    const file = groupToolColumnKey(first, "files");
    const created = layoutAfterGroupDrop(null, first, second, "left", {
      ids: ["files", "chat"],
      weights: { files: 1.5, chat: 0.5 },
    });
    expect(created.visibleColumnKeys).toEqual([
      file,
      groupThreadColumnKey(second),
      groupThreadColumnKey(first),
    ]);
    expect(created.weightsByColumnKey).toEqual({ [file]: 1.5, [groupThreadColumnKey(first)]: 0.5 });
    const expanded = layoutAfterGroupDrop(created, first, third, "left");
    expect(expanded.visibleColumnKeys).toEqual([
      file,
      groupThreadColumnKey(second),
      groupThreadColumnKey(third),
      groupThreadColumnKey(first),
    ]);
    expect(expanded.weightsByColumnKey).toEqual(created.weightsByColumnKey);
    // Membership can reach the layout before the drop finishes.
    expect(layoutAfterGroupDrop(expanded, first, third, "right").visibleColumnKeys).toEqual([
      file,
      groupThreadColumnKey(second),
      groupThreadColumnKey(first),
      groupThreadColumnKey(third),
    ]);
  });
});
