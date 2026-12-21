/**
 * [INPUT]: Subscription pools with provider-specific window names and account weights.
 * [OUTPUT]: Matching five-hour and weekly limits, plus windows that need their original cards.
 * [POS]: Adapts the shared usage pools for the desktop limits table.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  antigravityWindowGroup,
  type LimitPool,
  type LimitPoolWindow,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";

export type LimitPeriod = "session" | "weekly";

export interface LimitRow {
  readonly key: string;
  readonly driver: LimitPool["driver"];
  readonly model: string;
  readonly session?: LimitPoolWindow;
  readonly weekly?: LimitPoolWindow;
}

function windowFamily(driver: LimitPool["driver"], window: LimitPoolWindow) {
  const model = window.label.replace(/(?:^| )(?:session|weekly)$| · .+$/i, "").trim();
  if (driver !== "antigravity") return { key: model, model };
  const { key, rank } = antigravityWindowGroup(window);
  if (rank === 0) return { key, model: "Gemini" };
  if (rank === 1) return { key, model: "Claude and GPT" };
  return { key, model };
}

function limitPeriod(window: LimitPoolWindow): LimitPeriod | null {
  if (window.kind === "weekly") return "weekly";
  if (window.kind !== "session") return null;
  // A session can be shorter or longer than the five hours named in the header.
  return window.members.every(({ window }) => (window.windowDurationMins ?? 300) === 300)
    ? "session"
    : null;
}

export function groupUsageLimits(pools: readonly LimitPool[]) {
  const rows = new Map<string, LimitRow>();
  const otherPools: LimitPool[] = [];
  for (const pool of pools) {
    const other: LimitPoolWindow[] = [];
    for (const window of pool.windows) {
      const period = limitPeriod(window);
      if (!period) {
        other.push(window);
        continue;
      }
      const family = windowFamily(pool.driver, window);
      const key = `${pool.driver}:${family.key}`;
      const row = rows.get(key);
      if (row?.[period]) {
        // Unknown providers can report two identically named windows. Keep both visible.
        other.push(window);
        continue;
      }
      rows.set(key, { key, driver: pool.driver, model: family.model, ...row, [period]: window });
    }
    if (other.length) otherPools.push({ ...pool, windows: other });
  }
  return { rows: [...rows.values()], otherPools };
}

export function sortUsageLimits(
  rows: readonly LimitRow[],
  period: LimitPeriod | null,
  showUsed: boolean,
) {
  if (!period) return rows;
  const value = (row: LimitRow) => {
    const window = row[period];
    return window ? usageLimitDisplayPercent(window.remainingPercent, showUsed) : Infinity;
  };
  return rows.toSorted((left, right) => value(left) - value(right));
}
