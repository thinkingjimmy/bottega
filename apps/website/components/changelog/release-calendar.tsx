/**
 * [INPUT]: Release dates and version numbers, the export date in UTC and localized calendar labels.
 * [OUTPUT]: A year of daily releases with keyboard navigation and links into the archive.
 * [POS]: Client-side interaction for the Changelog header.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useState, type KeyboardEvent } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { FIRST_PUSH, type ReleaseDates } from "@/lib/release-calendar";
import styles from "./calendar.module.css";

type CalendarProps = {
  dates: ReleaseDates;
  copy: SiteCatalog["changelog"]["calendar"];
  latest: string;
  today: string;
  selected: string | null;
  onSelect: (date: string, versions: string[]) => void;
};

function releaseCount(copy: CalendarProps["copy"], count: number) {
  if (!count) return copy.empty;
  return count === 1 ? copy.one : copy.many.replace("{n}", String(count));
}

function navigate(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))
    return;
  const cells = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-week]"));
  const current = event.target as HTMLElement;
  const index = cells.indexOf(current);
  if (index < 0) return;
  event.preventDefault();
  const step = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
  let next = cells[index + step];
  if (event.key === "Home") next = cells[0];
  if (event.key === "End") next = cells[cells.length - 1];
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const week = Number(current.dataset.week) + step;
    const distance = (cell: HTMLElement) =>
      Math.abs(Number(cell.dataset.day) - Number(current.dataset.day));
    next =
      cells
        .filter((cell) => Number(cell.dataset.week) === week)
        .sort((a, b) => distance(a) - distance(b))[0] ?? next;
  }
  if (!next) return;
  current.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

export function ReleaseCalendar({ dates, copy, latest, today, selected, onSelect }: CalendarProps) {
  const { halves, range, max, weekdays } = dates;
  const [now, setNow] = useState(today);
  useEffect(() => {
    // A static export can stay live for days without a new build.
    const update = () => setNow(new Date().toISOString().slice(0, 10));
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  return (
    <div className={styles.activityChart} role="group" aria-label={copy.label + " · " + range}>
      <div className={styles.calendarRows} onKeyDown={navigate}>
        <div className={styles.weekNames} aria-hidden="true">
          {weekdays.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        {halves.map(({ days, months }, index) => (
          <div key={index} className={styles.halfYear}>
            <div className={styles.monthLine} aria-hidden="true">
              {months.map(({ title, col }) => (
                <span key={col} className={styles.monthTick} style={{ gridColumn: col }}>
                  {title}
                </span>
              ))}
            </div>
            <div className={styles.weekGrid}>
              {days.map(({ iso, week, weekday, versions, label: dateLabel }) => {
                const col = week - days[0].week + 1;
                const count = versions.length;
                const origin = iso === FIRST_PUSH && !count;
                const upcoming = !count && !origin && iso > now;
                const status = origin
                  ? copy.firstPush
                  : upcoming
                    ? copy.future
                    : releaseCount(copy, count);
                const label = dateLabel + " · " + status;
                const cell = {
                  className: styles.tileButton,
                  "data-week": week,
                  "data-day": weekday,
                  "aria-label": [label, ...versions].join(" · "),
                  tabIndex: iso === latest ? 0 : -1,
                };
                const tone = (
                  <span className={styles.tone} data-level={Math.min(count, 3)}>
                    {origin && (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M1.5 12H7m10 0h5.5" />
                        <circle cx="12" cy="12" r="5" />
                      </svg>
                    )}
                  </span>
                );
                return (
                  <span
                    key={iso}
                    className={styles.heatDay}
                    data-future={upcoming || undefined}
                    data-edge={col <= 9 ? "start" : col >= 18 ? "end" : undefined}
                    style={{ gridColumn: col, gridRow: weekday + 1 }}
                  >
                    {origin ? (
                      <a
                        {...cell}
                        href="https://github.com/thinkingjimmy/bottega/commit/2d485e19283193dd90fda3000c34eb0e8a052563"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {tone}
                      </a>
                    ) : count ? (
                      <button
                        {...cell}
                        type="button"
                        aria-pressed={selected === iso}
                        onClick={() => onSelect(iso, versions)}
                      >
                        {tone}
                      </button>
                    ) : (
                      tone
                    )}
                    <span className={styles.heatTip} aria-hidden="true">
                      {label}
                      {count > 0 && (
                        <span className={styles.tipVersions}>{versions.join(" · ")}</span>
                      )}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className={styles.chartTop}>
        <span className={styles.chartHeading}>{range}</span>
        <div className={styles.activityScale}>
          <span className={styles.legendName}>{copy.label}</span>
          {Array.from({ length: Math.min(3, max) + 1 }, (_, n) => (
            <span key={n} className={styles.keyPair}>
              <i className={styles.tone} data-level={n} />
              {n === 3 && max > 3 ? "3+" : n}
            </span>
          ))}
          <span className={styles.keyPair} data-future>
            <i className={styles.tone} />
            {copy.future}
          </span>
        </div>
      </div>
    </div>
  );
}
