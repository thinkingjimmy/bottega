/**
 * [INPUT]: A context token count.
 * [OUTPUT]: Compact token counts with decimal k and M units.
 * [POS]: Shared number formatting for the composer and thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
export function formatContextWindowTokens(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "0";
  }
  if (value < 1_000) {
    return `${Math.round(value)}`;
  }
  if (value < 999_950) {
    return `${Number((value / 1_000).toFixed(1))}k`;
  }
  return `${Number((value / 1_000_000).toFixed(1))}M`;
}
