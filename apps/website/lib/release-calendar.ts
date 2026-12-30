/**
 * [INPUT]: Ordered milestones and the locale chosen for the static export.
 * [OUTPUT]: Groups milestones by UTC day and positions a year of dates in Monday-first weeks with localized labels.
 * [POS]: Shared layout data for the desktop calendar and its two mobile rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale } from "./i18n/locale";

type Milestone = { date: string; version: string };

const DAY = 86_400_000;
const YEAR_DAYS = 365;

// The first public push (GitHub Actions run 47001070291) came after the first milestone.
export const FIRST_PUSH = "2026-12-03";

export function releaseYear(releases: readonly Milestone[]) {
  const byDay = new Map<string, string[]>();
  for (const { date, version } of releases) {
    const versions = byDay.get(date) ?? [];
    versions.push(version);
    byDay.set(date, versions);
  }

  // Keep the first year anchored until a new release would fall outside it.
  const start = Math.max(
    Date.parse(FIRST_PUSH),
    Date.parse(releases[0].date) - (YEAR_DAYS - 1) * DAY,
  );
  const offset = (new Date(start).getUTCDay() + 6) % 7;
  const days = Array.from({ length: YEAR_DAYS }, (_, index) => {
    const date = new Date(start + index * DAY);
    const iso = date.toISOString().slice(0, 10);
    return {
      iso,
      versions: byDay.get(iso) ?? [],
      week: Math.floor((offset + index) / 7),
      weekday: (offset + index) % 7,
    };
  });
  const split = 26 * 7 - offset;
  return [days.slice(0, split), days.slice(split)];
}

// Format once at export time. Browser and Node versions of Intl can use different
// punctuation and spacing for the same localized date range.
export function releaseDates(releases: readonly Milestone[], locale: Locale) {
  const fmt = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
  const full = fmt({ month: "short", day: "numeric", year: "numeric" });
  const month = fmt({ month: "short" });
  const weekday = fmt({ weekday: "short" });
  const latest = new Date(releases[0].date);
  const first = new Date(releases[releases.length - 1].date);
  const year = releaseYear(releases);
  const days = year.flat();
  const dayLabel = (iso: string) => full.format(Date.parse(iso));
  const monthLabel = (date: Date) => month.format(date).replace(/\.$/, "");
  return {
    month: monthLabel(latest),
    day: latest.getUTCDate(),
    firstDate:
      latest.getUTCFullYear() === first.getUTCFullYear()
        ? fmt({ month: "short", day: "numeric" }).format(first)
        : full.format(first),
    range: full.formatRange(Date.parse(days[0].iso), Date.parse(days[days.length - 1].iso)),
    max: Math.max(1, ...days.map((day) => day.versions.length)),
    weekdays: [0, 2, 4].map((i) => weekday.format(Date.parse(year[1][i].iso)).replace(/\.$/, "")),
    halves: year.map((half, index) => ({
      months: half.flatMap(({ iso, week }, i) => {
        // Omit the last partial month and avoid overlapping ticks on short first weeks.
        if (!(index === 0 && i === 0) && (!iso.endsWith("-01") || week < 3 || week > 50)) return [];
        return [{ col: week - half[0].week + 1, title: monthLabel(new Date(iso)) }];
      }),
      days: half.map((day) => ({ ...day, label: dayLabel(day.iso) })),
    })),
  };
}

export type ReleaseDates = ReturnType<typeof releaseDates>;
