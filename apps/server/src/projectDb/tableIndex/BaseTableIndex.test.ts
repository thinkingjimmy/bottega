/**
 * [INPUT]: A temporary project root with a .bottega directory.
 * [OUTPUT]: Checks pins follow renames through migration moves and survive a refresh.
 * [POS]: Unit tests for the Base table sidebar index.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- The index is plain filesystem JSON.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { readBaseIndex, refreshBaseIndex, setBaseTablePinned } from "./BaseTableIndex.ts";

async function projectRoot() {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "base-index-test-"));
  await NodeFSP.mkdir(NodePath.join(root, ".bottega"));
  return root;
}

const catalog = (
  migrationId: number,
  tables: ReadonlyArray<{ name: string; description: string }>,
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
