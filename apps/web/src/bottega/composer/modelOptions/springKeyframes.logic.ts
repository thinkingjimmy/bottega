/**
 * [INPUT]: Start value, target value, initial velocity, and spring parameters.
 * [OUTPUT]: Sampled damped-spring trajectory and WAAPI keyframe generator with velocity evaluation.
 * [POS]: Pure spring math powering GPU-composited tab indicator motion in ModelPickerProviderStrip.
 * [PROTOCOL]: Update this header when making changes.
 */

export interface SpringSample {
  readonly timeMs: number;
  readonly value: number;
  readonly velocity: number;
}

export interface SpringTrajectory {
  readonly durationMs: number;
  readonly samples: ReadonlyArray<SpringSample>;
}

const DEFAULT_STIFFNESS = 560;
const DEFAULT_DAMPING = 38;
const SUBSTEP_SECONDS = 1 / 240;
const MAX_DURATION_MS = 500;
const MAX_KEYFRAMES = 48;
const POSITION_EPSILON = 0.05;
const VELOCITY_EPSILON = 0.5;
const MIN_TURNAROUND_SECONDS = 0.0002;

function stepSpring(
  x: number,
  v: number,
  to: number,
  stiffness: number,
  damping: number,
  dt: number,
): { readonly x: number; readonly v: number } {
  const accel = (pos: number, vel: number) => -stiffness * (pos - to) - damping * vel;
  const a1 = accel(x, v);
  const x2 = x + 0.5 * v * dt;
  const v2 = v + 0.5 * a1 * dt;
  const a2 = accel(x2, v2);
  const x3 = x + 0.5 * v2 * dt;
  const v3 = v + 0.5 * a2 * dt;
  const a3 = accel(x3, v3);
  const x4 = x + v3 * dt;
  const v4 = v + a3 * dt;
  const a4 = accel(x4, v4);
  return {
    x: x + (dt / 6) * (v + 2 * v2 + 2 * v3 + v4),
    v: v + (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4),
  };
}

function downsampleSpringSamples(raw: ReadonlyArray<SpringSample>): ReadonlyArray<SpringSample> {
  if (raw.length <= MAX_KEYFRAMES) return raw;

  const lastIndex = raw.length - 1;
  // Always keep the start, first slope segment, velocity turning points, and resting endpoint.
  const pinned = new Set<number>([0, 1, lastIndex]);
  for (let i = 1; i < lastIndex; i += 1) {
    const prev = raw[i - 1]!;
    const curr = raw[i]!;
    if (curr.velocity === 0 || prev.velocity * curr.velocity < 0) {
      pinned.add(i);
    }
  }

  const remaining = Math.max(0, MAX_KEYFRAMES - pinned.size);
  if (remaining > 0) {
    for (let i = 1; i <= remaining; i += 1) {
      const idx = Math.round((i / (remaining + 1)) * lastIndex);
      pinned.add(idx);
    }
  }

  return Array.from(pinned)
    .toSorted((a, b) => a - b)
    .map((idx) => raw[idx]!);
}

export function solveSpringTrajectory(input: {
  readonly from: number;
  readonly to: number;
  readonly initialVelocity?: number;
  readonly stiffness?: number;
  readonly damping?: number;
}): SpringTrajectory {
  const {
    from,
    to,
    initialVelocity = 0,
    stiffness = DEFAULT_STIFFNESS,
    damping = DEFAULT_DAMPING,
  } = input;
  if (Math.abs(from - to) < POSITION_EPSILON && Math.abs(initialVelocity) < VELOCITY_EPSILON) {
    return {
      durationMs: 0,
      samples: [{ timeMs: 0, value: to, velocity: 0 }],
    };
  }

  let x = from;
  let v = initialVelocity;
  let elapsedMs = 0;
  const raw: Array<SpringSample> = [{ timeMs: 0, value: x, velocity: v }];

  // When braking an incoming velocity, take a shorter initial step before the turnaround so the
  // first linear WAAPI segment preserves incoming direction and slope instead of skipping the peak.
  const initialAccel = -stiffness * (x - to) - damping * v;
  if (v !== 0 && v * initialAccel < 0) {
    const approxTurnSeconds = -v / initialAccel;
    if (approxTurnSeconds > MIN_TURNAROUND_SECONDS) {
      const firstDt = Math.min(SUBSTEP_SECONDS, approxTurnSeconds * 0.35);
      const first = stepSpring(x, v, to, stiffness, damping, firstDt);
      x = first.x;
      v = first.v;
      elapsedMs += firstDt * 1000;
      raw.push({ timeMs: elapsedMs, value: x, velocity: v });
    }
  }

  while (elapsedMs < MAX_DURATION_MS) {
    const dt = Math.min(SUBSTEP_SECONDS, (MAX_DURATION_MS - elapsedMs) / 1000);
    if (dt <= 0) break;
    const next = stepSpring(x, v, to, stiffness, damping, dt);

    // Insert the exact turning point whenever velocity changes sign inside a substep.
    if (v * next.v < 0) {
      const peakDt = dt * (v / (v - next.v));
      if (peakDt > 0 && peakDt < dt) {
        const peak = stepSpring(x, v, to, stiffness, damping, peakDt);
        raw.push({ timeMs: elapsedMs + peakDt * 1000, value: peak.x, velocity: peak.v });
      }
    }

    x = next.x;
    v = next.v;
    elapsedMs += dt * 1000;
    raw.push({ timeMs: elapsedMs, value: x, velocity: v });

    if (Math.abs(x - to) < POSITION_EPSILON && Math.abs(v) < VELOCITY_EPSILON) {
      break;
    }
  }

  const durationMs = elapsedMs;
  const last = raw[raw.length - 1]!;
  raw[raw.length - 1] = { timeMs: last.timeMs, value: to, velocity: 0 };

  return { durationMs, samples: downsampleSpringSamples(raw) };
}

export function evaluateSpringAt(
  trajectory: SpringTrajectory,
  timeMs: number,
): { readonly value: number; readonly velocity: number } {
  const { samples, durationMs } = trajectory;
  if (samples.length === 0) return { value: 0, velocity: 0 };
  if (timeMs <= 0 || durationMs <= 0) {
    return { value: samples[0]!.value, velocity: samples[0]!.velocity };
  }
  if (timeMs >= durationMs) {
    const end = samples[samples.length - 1]!;
    return { value: end.value, velocity: end.velocity };
  }

  let low = 0;
  let high = samples.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (samples[mid]!.timeMs <= timeMs) low = mid;
    else high = mid;
  }
  const a = samples[low]!;
  const b = samples[high]!;
  const span = b.timeMs - a.timeMs;
  const ratio = span > 0 ? (timeMs - a.timeMs) / span : 0;
  return {
    value: a.value + (b.value - a.value) * ratio,
    velocity: a.velocity + (b.velocity - a.velocity) * ratio,
  };
}

export function springTranslateXKeyframes(trajectory: SpringTrajectory): Array<Keyframe> {
  const { durationMs, samples } = trajectory;
  if (durationMs <= 0 || samples.length < 2) {
    const value = samples[samples.length - 1]?.value ?? 0;
    return [{ transform: `translate3d(${value}px, 0, 0)` }];
  }
  return samples.map((sample, index) => ({
    transform: `translate3d(${sample.value}px, 0, 0)`,
    offset: index === samples.length - 1 ? 1 : sample.timeMs / durationMs,
  }));
}
