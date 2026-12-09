/**
 * [INPUT]: Slider numeric bounds, step size, track width, thumb diameter, and touch coordinates.
 * [OUTPUT]: Pure snapping, fraction, and coordinate-to-value helpers for IosStyleSlider.
 * [POS]: Backs Android's iOS-style Settings slider with unit-tested math independent of React Native views.
 * [PROTOCOL]: Update this header when making changes.
 */

function stepPrecision(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const text = step.toString().toLowerCase();
  if (text.includes("e-")) {
    return Number(text.split("e-")[1] ?? 0);
  }
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

export function snapSliderValue(value: number, min: number, max: number, step: number): number {
  if (max <= min) return min;
  const clamped = Math.min(max, Math.max(min, value));
  if (!Number.isFinite(step) || step <= 0) return clamped;
  const snapped = min + Math.round((clamped - min) / step) * step;
  const bounded = Math.min(max, Math.max(min, snapped));
  const decimals = stepPrecision(step);
  return decimals > 0 ? Number(bounded.toFixed(decimals)) : Math.round(bounded);
}

export function sliderValueToFraction(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

export function sliderPositionToFraction(
  x: number,
  trackWidth: number,
  thumbSize: number,
  isRTL = false,
): number {
  const usable = trackWidth - thumbSize;
  if (usable <= 0) return 0;
  const raw = Math.min(1, Math.max(0, (x - thumbSize / 2) / usable));
  return isRTL ? 1 - raw : raw;
}

export function sliderPositionToValue(options: {
  readonly x: number;
  readonly trackWidth: number;
  readonly thumbSize: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly isRTL?: boolean;
}): number {
  const fraction = sliderPositionToFraction(
    options.x,
    options.trackWidth,
    options.thumbSize,
    options.isRTL ?? false,
  );
  return snapSliderValue(
    options.min + fraction * (options.max - options.min),
    options.min,
    options.max,
    options.step,
  );
}
