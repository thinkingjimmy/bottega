/**
 * [INPUT]: A temporary project root with a .bottega directory.
 * [OUTPUT]: Checks pins follow renames through migration moves and survive a refresh.
 * [POS]: Unit tests for the Base table sidebar index.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The index is plain filesystem JSON.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, vi } from "vite-plus/test";
import {
  readBaseIndex,
  refreshBaseIndex,
  setBaseTablePinned,
  touchBaseIndexTables,
} from "./BaseTableIndex.ts";

async function projectRoot() {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "base-index-test-"));
  await NodeFSP.mkdir(NodePath.join(root, ".bottega"));
  return root;
}

const catalog = (
  migrationId: number,
  tables: ReadonlyArray<{ name: string; description: string; createdAt?: string }>,
  moves: ReadonlyArray<ReadonlyArray<{ from: string; to?: string }>> = [],
) =>
  (() =>
    Promise.resolve({
      migrationId,
      tables,
      moves: moves as never,
    })) as never;

it("a pin follows its table through a rename migration", async () => {
  const root = await projectRoot();
  try {
    await refreshBaseIndex(
      root,
      catalog(1, [{ name: "entries", description: "Records a label and amount." }]),
    );
    await setBaseTablePinned(root, "entries", true);
    await refreshBaseIndex(
      root,
      catalog(
        2,
        [{ name: "ledger", description: "Records a label and amount." }],
        [[{ from: "entries", to: "ledger" }]],
      ),
    );
    expect(await readBaseIndex(root)).toEqual([
      { name: "ledger", description: "Records a label and amount.", pinned: true },
    ]);
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});

it("a pin is dropped when its table is dropped, and kept without a rename", async () => {
  const root = await projectRoot();
  try {
    await refreshBaseIndex(
      root,
      catalog(1, [
        { name: "entries", description: "Kept." },
        { name: "scratch", description: "Dropped." },
      ]),
    );
    await setBaseTablePinned(root, "entries", true);
    await setBaseTablePinned(root, "scratch", true);
    await refreshBaseIndex(root, catalog(2, [{ name: "entries", description: "Kept." }]));
    expect(await readBaseIndex(root)).toEqual([
      { name: "entries", description: "Kept.", pinned: true },
    ]);
  } finally {
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});

it("updates updatedAt only for affected tables during migrations and row writes", async () => {
  const root = await projectRoot();
  vi.useFakeTimers();
  vi.setSystemTime(1_767_312_000_000);
  try {
    await refreshBaseIndex(
      root,
      catalog(1, [
        { name: "alpha", description: "First", createdAt: "2026-01-01T00:00:00.000Z" },
        { name: "beta", description: "Second", createdAt: "2026-01-01T00:00:00.000Z" },
      ]),
    );
    const initial = await readBaseIndex(root);
    const alphaInitial = initial?.find((t) => t.name === "alpha")?.updatedAt;
    const betaInitial = initial?.find((t) => t.name === "beta")?.updatedAt;
    expect(alphaInitial).toBe("2026-01-02T00:00:00.000Z");
    expect(betaInitial).toBe("2026-01-02T00:00:00.000Z");

    vi.setSystemTime(1_767_398_400_000);
    // A migration touching only beta leaves alpha's updatedAt unchanged.
    await refreshBaseIndex(
      root,
      catalog(2, [
        { name: "alpha", description: "First", createdAt: "2026-01-01T00:00:00.000Z" },
        { name: "beta", description: "Second", createdAt: "2026-01-01T00:00:00.000Z" },
      ]),
      { touchedTables: ["beta"] },
    );
    const afterMigration = await readBaseIndex(root);
    expect(afterMigration?.find((t) => t.name === "alpha")?.updatedAt).toBe(alphaInitial);
    const betaAfterMigration = afterMigration?.find((t) => t.name === "beta")?.updatedAt;
    expect(betaAfterMigration).toBe("2026-01-03T00:00:00.000Z");

    vi.setSystemTime(1_767_484_800_000);
    // A row write to alpha updates only alpha's updatedAt.
    await touchBaseIndexTables(root, ["alpha"]);
    const afterWrite = await readBaseIndex(root);
    expect(afterWrite?.find((t) => t.name === "alpha")?.updatedAt).toBe("2026-01-04T00:00:00.000Z");
    expect(afterWrite?.find((t) => t.name === "beta")?.updatedAt).toBe(betaAfterMigration);
  } finally {
    vi.useRealTimers();
    await NodeFSP.rm(root, { recursive: true, force: true });
  }
});
