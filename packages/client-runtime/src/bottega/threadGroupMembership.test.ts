/**
 * [INPUT]: Group edits, command results and thread lists from multiple machines.
 * [OUTPUT]: Checks when the final thread leaves its group and which changes are safe to persist.
 * [POS]: Shared membership tests for the sidebar and multi-column workspace.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import { scopeThreadShell } from "../state/models.ts";
import { v2ThreadShell } from "../state/orchestrationV2TestFixtures.ts";
import { applyThreadGroupChanges } from "./threadGroupMembership.ts";

const group = { id: "launch", name: "Launch" };
const other = { id: "review", name: "Review" };
const member = (id: string, machine = "local") =>
  scopeThreadShell(EnvironmentId.make(machine), { ...v2ThreadShell, id: ThreadId.make(id), group });
const copy = member("copy");
const remote = member("copy", "remote");
const notes = member("notes");

describe("dissolving a group after members leave", () => {
  it.each(["archive", "delete"] as const)(
    "dissolves the pair after a confirmed %s without writing to a deleted thread",
    async (removedBy) => {
      const groups = new Map([copy, remote].map((thread) => [thread, thread.group ?? null]));
      await applyThreadGroupChanges(
        { thread: copy, removedBy },
        () => [copy, remote],
        async ({ thread, group }) => {
          groups.set(thread, group);
          return { _tag: "Success" };
        },
      );
      expect(groups.get(remote)).toBeNull();
      expect(groups.get(copy)).toEqual(removedBy === "archive" ? null : group);
    },
  );

  it("releases the last member even when a move and a removal beat the shell update", async () => {
    const threads = [copy, remote, notes];
    const groups = new Map(threads.map((thread) => [thread, thread.group ?? null]));
    await applyThreadGroupChanges(
      [
        { thread: copy, group: other },
        { thread: notes, group: null },
      ],
      () => threads,
      async ({ thread, group }) => {
        groups.set(thread, group);
        return { _tag: "Success" };
      },
    );
    expect([...groups.values()]).toEqual([other, null, null]);
  });

  it("counts settled and newly joined members even when their columns are hidden", async () => {
    const hidden = { ...notes, settledOverride: "settled" as const };
    const results = await applyThreadGroupChanges(
      [{ thread: copy, group: null }],
      () => [remote, hidden],
      async () => ({ _tag: "Success" }),
    );
    expect(results).toHaveLength(1);
  });

  it("does not count a child that inherited its parent's group", async () => {
    const child = {
      ...notes,
      lineage: {
        ...notes.lineage,
        parentThreadId: copy.id,
        relationshipToParent: "subagent" as const,
      },
    };
    const released: (typeof copy)[] = [];
    await applyThreadGroupChanges(
      [{ thread: copy, group: null }],
      () => [copy, remote, child],
      async ({ thread }) => {
        released.push(thread);
        return { _tag: "Success" };
      },
    );
    expect(released).toEqual([copy, remote]);
  });

  it("does not revive a dissolved group when an earlier archive is undone", async () => {
    const groups = new Map([copy, notes, remote].map((thread) => [thread, thread.group ?? null]));
    const write = async ({ thread, group }: { thread: typeof copy; group: ThreadGroup | null }) => {
      groups.set(thread, group);
      return { _tag: "Success" as const };
    };
    await applyThreadGroupChanges(
      { thread: notes, removedBy: "archive" },
      () => [copy, remote],
      write,
    );
    expect(groups.get(copy)).toEqual(group);
    await applyThreadGroupChanges([{ thread: copy, group: null }], () => [copy, remote], write);
    expect([...groups.values()]).toEqual([null, null, null]);
  });

  it("keeps the other member grouped when the first change fails", async () => {
    const results = await applyThreadGroupChanges(
      [{ thread: copy, group: null }],
      () => [copy, remote],
      async () => ({ _tag: "Failure" }),
    );
    expect(results).toHaveLength(1);
  });

  it("does not turn a rejected move into a second request to ungroup that thread", async () => {
    const groups = new Map([copy, remote].map((thread) => [thread, thread.group ?? null]));
    await applyThreadGroupChanges(
      [copy, remote].map((thread) => ({ thread, group: other })),
      () => [copy, remote],
      async ({ thread, group }) => {
        if (thread === remote && group === other) return { _tag: "Failure" };
        groups.set(thread, group);
        return { _tag: "Success" };
      },
    );
    expect([...groups.values()]).toEqual([other, group]);
  });

  it("leaves a group under construction and an unrelated single member alone", async () => {
    const changes = [
      { thread: { ...copy, group: null }, group },
      { thread: remote, group: other },
    ];
    const updates: (ThreadGroup | null)[] = [];
    await applyThreadGroupChanges(
      changes,
      () => [copy, remote, { ...notes, group: { ...group, id: "fresh" } }],
      async ({ group }) => {
        updates.push(group);
        return { _tag: "Success" };
      },
    );
    expect(updates).toEqual([group, other]);
  });
});
