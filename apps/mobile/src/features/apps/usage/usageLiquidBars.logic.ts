/**
 * [INPUT]: Provider usage windows, pooled limit windows, theme appearance, container width, and current timestamp.
 * [OUTPUT]: Pure helpers for splitting compact window headers, estimating projected depletion/reset subtitles, computing calibrated liquid surface heights, generating seamless periodic dual-harmonic SVG wave paths, selecting light/dark palettes, and partitioning responsive column rows.
 * [POS]: Pure layout, geometry, and formatting logic backing the mobile flowing-water usage column gauges.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  elapsedShare,
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  remainingPercent,
  resetCountdown,
  type ResetCountdown,
} from "@t3tools/shared/usageLimits";

const MINUTE_MS = 60_000;
const WAVE_SEGMENTS_PER_PERIOD = 12;

export type LiquidUsageTone = "normal" | "warning" | "danger";

export interface LiquidWindowHeader {
  readonly primary: string;
  readonly secondary: string | null;
}

export type LiquidWindowSubtitle =
  | { readonly kind: "runs-out"; readonly ms: number; readonly tone: "warning" }
  | {
      readonly kind: "resets";
      readonly countdown: ResetCountdown;
      readonly tone: "muted" | "danger";
    };

export interface LiquidWaveGeometry {
  readonly period: number;
  readonly svgWidth: number;
  readonly surfaceY: number;
  readonly gridLinesY: readonly [number, number, number];
  readonly frontFillPath: string;
  readonly frontStrokePath: string;
  readonly backFillPath: string;
  readonly backStrokePath: string;
}

export interface LiquidPalette {
  readonly vesselBackground: string;
  readonly vesselBorder: string;
  readonly gridLine: string;
  readonly frontFillTop: string;
  readonly frontFillMid: string;
  readonly frontFillBottom: string;
  readonly frontStroke: string;
  readonly backFill: string;
  readonly backStroke: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function formatDurationToken(durationMins: number | undefined): string | null {
  if (durationMins === undefined || !Number.isFinite(durationMins) || durationMins <= 0) {
    return null;
  }
  const rounded = Math.round(durationMins);
  if (rounded % (24 * 60) === 0) {
    return `${rounded / (24 * 60)}d`;
  }
  if (rounded % 60 === 0) {
    return `${rounded / 60}h`;
  }
  return `${rounded}m`;
}

function extractDurationToken(part: string): string | null {
  const trimmed = part.trim();
  const lower = trimmed.toLowerCase();
  if (/^\d+\s*h(?:ours?|r)?$/.test(lower) || /^\d+-hour$/.test(lower)) {
    const match = lower.match(/^(\d+)/);
    return match ? `${match[1]}h` : null;
  }
  if (/^\d+\s*d(?:ays?)?$/.test(lower) || /^\d+-day$/.test(lower)) {
    const match = lower.match(/^(\d+)/);
    return match ? `${match[1]}d` : null;
  }
  if (lower === "weekly" || lower === "week") return "7d";
  if (lower === "daily" || lower === "day") return "24h";
  return null;
}

function isPeriodSegment(part: string): boolean {
  const lower = part.trim().toLowerCase();
  return (
    extractDurationToken(part) !== null ||
    lower === "session" ||
    lower === "rolling" ||
    lower === "monthly" ||
    lower === "month"
  );
}

/** Splits a usage window label into a compact bold prefix (e.g. `5h`, `7d`) and optional muted scope (e.g. `Gemini Models`). */
export function splitUsageWindowHeader(input: {
  readonly label: string | null;
  readonly kind: ServerProviderUsageWindow["kind"];
  readonly windowDurationMins?: number | undefined;
}): LiquidWindowHeader {
  const raw = input.label?.trim() ?? "";
  const reportedToken = formatDurationToken(input.windowDurationMins);

  if (raw.length === 0) {
    const fallback =
      reportedToken ?? (input.kind === "weekly" ? "7d" : input.kind === "session" ? "5h" : "");
    return { primary: fallback, secondary: null };
  }

  const segments = raw
    .split(/\s*·\s*/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  if (segments.length === 0) {
    return reportedToken !== null && input.kind !== "other"
      ? { primary: reportedToken, secondary: raw }
      : { primary: raw, secondary: null };
  }

  if (segments.length >= 2) {
    let token: string | null = null;
    const scopeParts: string[] = [];
    for (const segment of segments) {
      if (token === null && isPeriodSegment(segment)) {
        token = reportedToken ?? extractDurationToken(segment) ?? segment;
      } else {
        scopeParts.push(segment);
      }
    }
    if (token !== null && scopeParts.length > 0) {
      return { primary: token, secondary: scopeParts.join(" · ") };
    }
    if (reportedToken !== null) {
      return { primary: reportedToken, secondary: segments.join(" · ") };
    }
    return { primary: segments[0]!, secondary: segments.slice(1).join(" · ") };
  }

  const single = segments[0]!;
  if (isPeriodSegment(single)) {
    return {
      primary: reportedToken ?? extractDurationToken(single) ?? single,
      secondary: null,
    };
  }
  if (reportedToken !== null && input.kind !== "other") {
    return { primary: reportedToken, secondary: single };
  }
  return { primary: single, secondary: null };
}

/** Classifies tank tint severity from remaining quota percentage. */
export function resolveLiquidTone(remaining: number): LiquidUsageTone {
  const pct = clampPercent(remaining);
  if (pct <= 10) return "danger";
  if (pct <= 30) return "warning";
  return "normal";
}

/** Returns calibrated light/dark glass vessel and flowing-water layer colors. */
export function resolveLiquidPalette(
  scheme: "light" | "dark",
  tone: LiquidUsageTone,
): LiquidPalette {
  const dark = scheme === "dark";
  const chrome = dark
    ? {
        vesselBackground: "#141416",
        vesselBorder: "rgba(255, 255, 255, 0.16)",
        gridLine: "rgba(255, 255, 255, 0.13)",
      }
    : {
        vesselBackground: "#ffffff",
        vesselBorder: "rgba(10, 10, 10, 0.16)",
        gridLine: "rgba(10, 10, 10, 0.13)",
      };

  if (tone === "danger") {
    return dark
      ? {
          ...chrome,
          frontFillTop: "rgba(248, 113, 113, 0.18)",
          frontFillMid: "rgba(252, 165, 165, 0.25)",
          frontFillBottom: "rgba(220, 38, 38, 0.16)",
          frontStroke: "rgba(248, 113, 113, 0.84)",
          backFill: "rgba(248, 113, 113, 0.09)",
          backStroke: "rgba(248, 113, 113, 0.36)",
        }
      : {
          ...chrome,
          frontFillTop: "rgba(220, 38, 38, 0.14)",
          frontFillMid: "rgba(239, 68, 68, 0.22)",
          frontFillBottom: "rgba(185, 28, 28, 0.20)",
          frontStroke: "rgba(185, 28, 28, 0.84)",
          backFill: "rgba(220, 38, 38, 0.10)",
          backStroke: "rgba(185, 28, 28, 0.36)",
        };
  }

  if (tone === "warning") {
    return dark
      ? {
          ...chrome,
          frontFillTop: "rgba(251, 191, 36, 0.16)",
          frontFillMid: "rgba(252, 211, 77, 0.24)",
          frontFillBottom: "rgba(217, 119, 6, 0.16)",
          frontStroke: "rgba(251, 191, 36, 0.80)",
          backFill: "rgba(251, 191, 36, 0.08)",
          backStroke: "rgba(251, 191, 36, 0.34)",
        }
      : {
          ...chrome,
          frontFillTop: "rgba(217, 119, 6, 0.14)",
          frontFillMid: "rgba(245, 158, 11, 0.22)",
          frontFillBottom: "rgba(180, 83, 9, 0.19)",
          frontStroke: "rgba(180, 83, 9, 0.82)",
          backFill: "rgba(217, 119, 6, 0.10)",
          backStroke: "rgba(180, 83, 9, 0.36)",
        };
  }

  return dark
    ? {
        ...chrome,
        frontFillTop: "rgba(228, 228, 231, 0.16)",
        frontFillMid: "rgba(244, 244, 245, 0.24)",
        frontFillBottom: "rgba(212, 212, 216, 0.14)",
        frontStroke: "rgba(228, 228, 231, 0.72)",
        backFill: "rgba(255, 255, 255, 0.08)",
        backStroke: "rgba(228, 228, 231, 0.30)",
      }
    : {
        ...chrome,
        frontFillTop: "rgba(216, 219, 224, 0.50)",
        frontFillMid: "rgba(232, 234, 238, 0.68)",
        frontFillBottom: "rgba(202, 206, 213, 0.62)",
        frontStroke: "rgba(113, 113, 122, 0.86)",
        backFill: "rgba(186, 190, 198, 0.28)",
        backStroke: "rgba(148, 152, 160, 0.44)",
      };
}

function estimateRunOutFromRates(input: {
  readonly remaining: number;
  readonly used: number;
  readonly pace: LimitPace | null;
  readonly elapsedMs: number;
  readonly timeLeftMs: number;
}): number | null {
  if (input.pace !== "ahead") return null;
  if (input.remaining <= 0 || input.remaining >= 100) return null;
  if (input.used < 5 || input.elapsedMs < MINUTE_MS) return null;
  const projectedMs = input.elapsedMs * (input.remaining / input.used);
  if (!Number.isFinite(projectedMs) || projectedMs < MINUTE_MS) return null;
  if (projectedMs >= input.timeLeftMs) return null;
  return projectedMs;
}

/** Derives projected run-out time or reset countdown subtitle for a single account usage window. */
export function deriveWindowSubtitle(
  window: ServerProviderUsageWindow,
  now: number,
): LiquidWindowSubtitle | null {
  const remaining = remainingPercent(window);
  if (remaining >= 100) return null;

  const countdown = resetCountdown(window, now);
  if (remaining <= 0) {
    return countdown ? { kind: "resets", countdown, tone: "danger" } : null;
  }

  const share = elapsedShare(window, now);
  if (share !== null && window.windowDurationMins !== undefined) {
    const durationMs = window.windowDurationMins * MINUTE_MS;
    const runOutMs = estimateRunOutFromRates({
      remaining,
      used: Math.max(0, Math.min(100, window.usedPercent)),
      pace: paceOf(window, now),
      elapsedMs: share * durationMs,
      timeLeftMs: (1 - share) * durationMs,
    });
    if (runOutMs !== null) {
      return { kind: "runs-out", ms: runOutMs, tone: "warning" };
    }
  }

  return countdown ? { kind: "resets", countdown, tone: "muted" } : null;
}

/** Derives projected run-out time for single-account pools or the next restoring reset for multi-account pools. */
export function derivePoolWindowSubtitle(
  poolWindow: LimitPoolWindow,
  now: number,
): LiquidWindowSubtitle | null {
  const remaining = clampPercent(poolWindow.remainingPercent);
  if (remaining >= 100) return null;

  if (poolWindow.members.length === 1) {
    return deriveWindowSubtitle(poolWindow.members[0]!.window, now);
  }

  const nextRestoringReset = poolWindow.resets.find(
    (reset) => reset.at > now && reset.restoresPercent > 0,
  );
  const nextCountdown = nextRestoringReset
    ? resetCountdown(nextRestoringReset.member.window, now)
    : null;
  return nextCountdown
    ? { kind: "resets", countdown: nextCountdown, tone: remaining <= 0 ? "danger" : "muted" }
    : null;
}

/** Removes spaces between adjacent compact duration units (e.g. `8h 49m` -> `8h49m`) so narrow column subtitles wrap onto at most 2 lines. */
export function compactDurationText(formatted: string): string {
  return formatted.replace(/(\d+[dhms])\s+(?=\d)/gi, "$1");
}

function roundCoord(value: number): string {
  return (Math.round(value * 100) / 100).toString();
}

function buildPeriodicWaveCurve(input: {
  readonly period: number;
  readonly baseY: number;
  readonly amp1: number;
  readonly amp2: number;
  readonly amp3: number;
  readonly phase1: number;
  readonly phase2: number;
  readonly phase3: number;
}): string {
  const { period, baseY, amp1, amp2, amp3, phase1, phase2, phase3 } = input;
  const k1 = (2 * Math.PI) / period;
  const k2 = (4 * Math.PI) / period;
  const k3 = (6 * Math.PI) / period;
  const totalSegments = WAVE_SEGMENTS_PER_PERIOD * 2;
  const dx = period / WAVE_SEGMENTS_PER_PERIOD;

  const evalY = (x: number) =>
    baseY +
    amp1 * Math.sin(k1 * x + phase1) +
    amp2 * Math.sin(k2 * x + phase2) +
    amp3 * Math.sin(k3 * x + phase3);
  const evalSlope = (x: number) =>
    amp1 * k1 * Math.cos(k1 * x + phase1) +
    amp2 * k2 * Math.cos(k2 * x + phase2) +
    amp3 * k3 * Math.cos(k3 * x + phase3);

  let path = `M 0 ${roundCoord(evalY(0))}`;
  for (let i = 0; i < totalSegments; i += 1) {
    const x0 = i * dx;
    const x1 = (i + 1) * dx;
    const y0 = evalY(x0);
    const y1 = evalY(x1);
    const s0 = evalSlope(x0);
    const s1 = evalSlope(x1);
    const cp1x = x0 + dx / 3;
    const cp1y = y0 + (s0 * dx) / 3;
    const cp2x = x1 - dx / 3;
    const cp2y = y1 - (s1 * dx) / 3;
    path += ` C ${roundCoord(cp1x)} ${roundCoord(cp1y)} ${roundCoord(cp2x)} ${roundCoord(cp2y)} ${roundCoord(x1)} ${roundCoord(y1)}`;
  }
  return path;
}

/**
 * Generates calibrated gridlines and seamless C1-continuous dual-harmonic wave paths over `2 * period`
 * so translating horizontally by `period` produces an invisible, native-thread flowing current loop.
 */
export function buildLiquidWaveGeometry(input: {
  readonly width: number;
  readonly height: number;
  readonly fillPercent: number;
  readonly columnIndex?: number;
}): LiquidWaveGeometry {
  const period = Math.max(Math.round(input.width), 64);
  const height = Math.max(Math.round(input.height), 48);
  const svgWidth = period * 2;
  const pct = clampPercent(input.fillPercent);
  const gridLinesY: readonly [number, number, number] = [
    Math.round(height * 0.25 * 100) / 100,
    Math.round(height * 0.5 * 100) / 100,
    Math.round(height * 0.75 * 100) / 100,
  ];

  if (pct <= 0) {
    return {
      period,
      svgWidth,
      surfaceY: height,
      gridLinesY,
      frontFillPath: "",
      frontStrokePath: "",
      backFillPath: "",
      backStrokePath: "",
    };
  }

  // Keep enough top headroom at 100% so both wave crests stay gracefully framed below the rim.
  const topHeadroom = Math.min(10, height * 0.11);
  const bottomFloor = Math.max(topHeadroom, height - 6);
  const rawY = height * (1 - pct / 100);
  const surfaceY = Math.max(topHeadroom, Math.min(bottomFloor, rawY));

  const index = input.columnIndex ?? 0;
  const phaseOffset = (index * 1.65) % (2 * Math.PI);
  const scaleAmp = Math.min(1, height / 110);
  const bottomY = height + 4;

  const frontStrokePath = buildPeriodicWaveCurve({
    period,
    baseY: surfaceY,
    amp1: 1.45 * scaleAmp,
    amp2: 1.55 * scaleAmp,
    amp3: 0.65 * scaleAmp,
    phase1: phaseOffset,
    phase2: phaseOffset * 1.7 + 0.85,
    phase3: phaseOffset * 2.3 + 2.1,
  });
  const backStrokePath = buildPeriodicWaveCurve({
    period,
    baseY: Math.max(4.5, surfaceY - 2.6 * scaleAmp),
    amp1: 1.15 * scaleAmp,
    amp2: 1.25 * scaleAmp,
    amp3: 0.55 * scaleAmp,
    phase1: phaseOffset + 1.9,
    phase2: phaseOffset * 1.3 + 3.1,
    phase3: phaseOffset * 2.1 + 0.5,
  });

  const closeBody = (stroke: string) =>
    `${stroke} L ${roundCoord(svgWidth)} ${roundCoord(bottomY)} L 0 ${roundCoord(bottomY)} Z`;

  return {
    period,
    svgWidth,
    surfaceY,
    gridLinesY,
    frontStrokePath,
    frontFillPath: closeBody(frontStrokePath),
    backStrokePath,
    backFillPath: closeBody(backStrokePath),
  };
}

/** Splits windows into balanced horizontal rows (e.g. 5 -> 3+2, 6 -> 3+3, 1..4 -> single row). */
export function partitionLiquidColumns<T>(
  items: readonly T[],
  maxPerRow: number,
): readonly (readonly T[])[] {
  const limit = Math.max(1, Math.floor(maxPerRow));
  if (items.length <= limit) return items.length === 0 ? [] : [items];
  const rowCount = Math.ceil(items.length / limit);
  const perRow = Math.ceil(items.length / rowCount);
  const rows: T[][] = [];
  for (let offset = 0; offset < items.length; offset += perRow) {
    rows.push(items.slice(offset, offset + perRow));
  }
  return rows;
}
