/**
 * [INPUT]: A complete relay check, the local wall clock and independent elapsed time readings.
 * [OUTPUT]: The remaining Connect access window or a closed window if time is uncertain.
 * [POS]: A renewal never creates a new anchor. Only wall times and spent time survive restart.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { CheckEvidence } from "./connectAccessStore.ts";

export interface CheckTime {
  readonly wall: number;
  readonly monotonic: number;
  /** A second elapsed clock that includes suspend when the monotonic clock might stop. */
  readonly boot?: number;
}

const LIMIT = 2 * 60 * 60 * 1000;
const TOLERANCE = 2_000;

export function trackCheckTime(saved: CheckEvidence, start: CheckTime) {
  const relay = Date.parse(saved.checkedAt);
  let spent = Math.max(
    saved.elapsed + Math.max(0, start.wall - saved.latestWall),
    start.wall - saved.observedAt,
    start.wall - relay,
  );
  const initial = spent;
  let latestWall = Math.max(start.wall, saved.latestWall);
  if (
    ![relay, saved.observedAt, saved.latestWall, saved.elapsed, saved.version].every(
      Number.isSafeInteger,
    ) ||
    saved.elapsed < 0 ||
    saved.version < 0 ||
    saved.latestWall < saved.observedAt ||
    start.wall < saved.latestWall ||
    start.wall + TOLERANCE < relay
  ) {
    spent = LIMIT;
  }
  return (now: CheckTime) => {
    const monotonic = now.monotonic - start.monotonic;
    const boot = start.boot === undefined ? 0 : (now.boot ?? Number.NaN) - start.boot;
    const wall = now.wall - start.wall;
    const elapsed = Math.max(monotonic, boot);
    if (
      !Number.isFinite(elapsed) ||
      !Number.isFinite(wall) ||
      monotonic < 0 ||
      boot < 0 ||
      now.wall < latestWall - TOLERANCE ||
      elapsed - wall > TOLERANCE ||
      (start.boot === undefined && wall - monotonic > TOLERANCE)
    ) {
      spent = LIMIT;
    }
    // Drift tolerance never adds to the window or refunds time already spent.
    latestWall = Math.max(latestWall, now.wall);
    spent = Math.min(
      LIMIT,
      Math.max(spent, initial + elapsed, now.wall - saved.observedAt, now.wall - relay),
    );
    return {
      evidence: { ...saved, latestWall, elapsed: spent },
      deadline: Math.min(now.wall + LIMIT - spent, relay + LIMIT, saved.observedAt + LIMIT),
      remaining: LIMIT - spent,
    };
  };
}
