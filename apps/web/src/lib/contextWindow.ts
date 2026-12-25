/**
 * [INPUT]: A context token count and formatting locale.
 * [OUTPUT]: Compact token counts with locale-formatted decimal k and M units.
 * [POS]: Shared number formatting for the composer and thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
const formats = new Map<string, Intl.NumberFormat>();

function formatNumber(value: number, locale: string | undefined): string {
  const key = locale ?? "";
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false });
    formats.set(key, format);
  }
  return format.format(value);
}

// Callers pass `useFormattingLocale()` so the React Compiler re-formats on a language switch.
export function formatContextWindowTokens(
  value: number | null,
  locale: string | undefined,
): string {
  if (value === null || !Number.isFinite(value)) {
    return formatNumber(0, locale);
  }
  if (value < 1_000) {
    return formatNumber(Math.round(value), locale);
  }
  if (value < 999_950) {
    return `${formatNumber(Math.round(value / 100) / 10, locale)}k`;
  }
  return `${formatNumber(Math.round(value / 100_000) / 10, locale)}M`;
}
