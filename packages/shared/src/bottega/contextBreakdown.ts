/**
 * [INPUT]: A provider context report and the latest token usage for its conversation.
 * [OUTPUT]: Ordered context categories adjusted for usage since the last report.
 * [POS]: Shared context-window detail for the web and mobile Agent controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextBreakdown } from "@t3tools/contracts/bottega";

const order = { used: 0, buffer: 1, free: 2, deferred: 3 };

export function contextBreakdownRows(
  report: ContextBreakdown,
  usage: {
    readonly usedTokens: number;
    readonly maxTokens?: number | null | undefined;
    readonly updatedAt: string;
  },
) {
  const newer = Date.parse(usage.updatedAt) > Date.parse(report.measuredAt);
  const growth = newer ? usage.usedTokens - report.usedTokens : 0;
  const free = report.categories.find((row) => row.kind === "free");
  // A smaller window or token count can be a model switch or compaction. Its old categories no longer apply.
  if (newer && (usage.maxTokens !== report.maxTokens || growth < 0 || growth > (free?.tokens ?? 0)))
    return null;
  const rows = report.categories
    .filter((row) => row.tokens > 0 || row.kind === "free")
    .map((row) =>
      row.kind === "free" && growth > 0 ? { ...row, tokens: row.tokens - growth } : row,
    );
  rows.sort((a, b) => order[a.kind] - order[b.kind] || b.tokens - a.tokens);
  if (growth > 0) {
    const afterUsed = rows.findIndex((row) => row.kind !== "used");
    rows.splice(afterUsed < 0 ? rows.length : afterUsed, 0, {
      id: "since_update",
      label: "",
      kind: "used",
      tokens: growth,
    });
  }
  return { ...report, categories: rows, usedTokens: report.usedTokens + growth };
}
