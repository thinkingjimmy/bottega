/**
 * [INPUT]: An authorized directory and the immediate children accepted by WorkspaceEntries.
 * [OUTPUT]: Optional timestamps and file sizes for the file browser.
 * [POS]: Bounded metadata enrichment for projects.listEntries.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- lstat does not follow links during the directory scan.
import * as NodeFSP from "node:fs/promises";
import type { ProjectEntry } from "@t3tools/contracts/project";

// Do not turn a single listing of a dependency cache into tens of thousands of disk reads.
const MAX_DETAILS = 2048;
const BATCH_SIZE = 32;

export async function directoryDetails(
  entries: ProjectEntry[],
  childPath: (name: string) => string,
): Promise<ProjectEntry[]> {
  if (entries.length > MAX_DETAILS) return entries;
  const result: ProjectEntry[] = [];
  for (let offset = 0; offset < entries.length; offset += BATCH_SIZE) {
    const batch = entries.slice(offset, offset + BATCH_SIZE);
    const detailed = await Promise.all(
      batch.map(async (entry) => {
        const name = entry.path.slice(entry.path.lastIndexOf("/") + 1);
        const stat = await NodeFSP.lstat(childPath(name)).catch(() => null);
        if (!stat || stat.isSymbolicLink()) return entry;
        return {
          ...entry,
          modifiedAtMs: stat.mtimeMs,
          ...(stat.isFile() ? { byteLength: stat.size } : {}),
        };
      }),
    );
    result.push(...detailed);
  }
  return result;
}
