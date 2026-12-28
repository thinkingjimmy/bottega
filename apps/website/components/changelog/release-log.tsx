/**
 * [INPUT]: The static release bodies, formatted milestone dates, localized controls and a download action.
 * [OUTPUT]: A linked release count, a collapsible latest entry and a single-open version archive.
 * [POS]: Interactive Changelog view shared by all website locales.
 * [PROTOCOL]: Update this header when making changes.
 */
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Locale, SiteCatalog } from "@/lib/i18n";
import type { ReleaseDates } from "@/lib/release-calendar";
import { D, Stroke } from "../icons";
import { ReleaseCalendar } from "./release-calendar";
import styles from "./changelog.module.css";

type Release = {
  version: string;
  date: string;
  dateLabel: string;
  title: string;
  count: number;
  body: ReactNode;
};
type Copy = SiteCatalog["changelog"];
type Props = {
  releases: Release[];
  locale: Locale;
  copy: Copy;
  today: string;
  dates: ReleaseDates;
  download: ReactNode;
};

function jump(target: HTMLElement | null) {
  if (!target) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
}

function Heading({
  releases,
  locale,
  copy,
  dates,
  onLatest,
  onFirst,
  onAll,
}: Pick<Props, "releases" | "locale" | "copy" | "dates"> & {
  onLatest: () => void;
  onFirst: () => void;
  onAll: () => void;
}) {
  const latest = releases[0];
  const first = releases[releases.length - 1];
  const { month, day, firstDate } = dates;
  const [updated, stop] = copy.updated.split("{date}");
  const [intro, unit] = copy.shipped.split("{n}");
  const [since, end] = copy.since.split("{date}");
  const east = locale === "zh-CN" || locale === "ja";
  const origin = (
    <span className={styles.sinceGroup}>
      {since}
      <button
        type="button"
        className={styles.inlineLink}
        onClick={onFirst}
        aria-label={firstDate + " · " + copy.first + " · " + first.version}
      >
        <time className={styles.dataText} dateTime={first.date}>
          {firstDate}
        </time>
      </button>
      {firstDate.endsWith(end) ? "" : end}
    </span>
  );
  const count = (
    <span className={styles.countGroup}>
      {intro}
      <button
        type="button"
        className={`${styles.inlineLink} ${styles.versionsLink}`}
        onClick={onAll}
        aria-label={releases.length + unit + " · " + copy.archive}
      >
        <span className={styles.tally} aria-hidden="true">
          {Array.from(String(releases.length), (digit, i) => (
            <span key={i} className={styles.drum}>
              {digit}
            </span>
          ))}
        </span>
        <span className={styles.dataText}>{unit.trim()}</span>
      </button>
    </span>
  );
  return (
    <h1 className={styles.dispatch} tabIndex={-1} id="changelog">
      <span className="sr-only">{copy.eyebrow}. </span>
      <span className={styles.lastLine}>
        {updated.trimEnd()}
        <span className={styles.dateLinkGroup}>
          <button
            className={`${styles.inlineLink} ${styles.lastLink}`}
            type="button"
            onClick={onLatest}
            aria-label={latest.dateLabel + " · " + copy.latest + " · " + latest.version}
          >
            <span className={styles.almanac} aria-hidden="true">
              <span className={styles.rings} />
              <span className={styles.headband}>{month}</span>
              <span className={styles.digit}>{day}</span>
            </span>
            <time className={styles.dataText} dateTime={latest.date}>
              {latest.dateLabel}
            </time>
          </button>
          {stop}
        </span>
      </span>
      <span className={styles.sumLine}>
        {east ? origin : count}
        {east ? count : origin}
      </span>
    </h1>
  );
}

function RowLabel({ release, latest = false }: { release: Release; latest?: boolean }) {
  return (
    <>
      <span className={`mono ${styles.version}`}>{release.version}</span>
      <time dateTime={release.date}>{release.dateLabel}</time>
      <span className={styles.recordLabel}>{release.title}</span>
      <span className={styles.marker}>
        <Stroke d={latest ? D.arrowUp : D.plus} size={18} width={1.7} />
      </span>
    </>
  );
}

function showMore(copy: Copy, count: number) {
  return count === 1 ? copy.moreOne : copy.more.replace("{n}", String(count));
}

export function ReleaseLog({ releases, locale, copy, dates, today, download }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const latest = releases[0];
  const first = releases[releases.length - 1];

  const meta = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = meta.current;
    const menu = host?.querySelector("details");
    if (!host || !menu) return;
    const place = () => {
      if (!menu.open) return;
      const bounds = menu.getBoundingClientRect();
      const height = (menu.querySelector(".download-panel")?.scrollHeight ?? 0) + 12;
      host.toggleAttribute(
        "data-up",
        window.innerHeight - bounds.bottom < height && bounds.top > height,
      );
    };
    menu.addEventListener("toggle", place);
    return () => menu.removeEventListener("toggle", place);
  }, []);

  function showLatest(open = true) {
    setExpanded(open);
    setSelected(null);
    requestAnimationFrame(() => jump(document.getElementById("latest-title")));
  }

  function showAll() {
    setSelected(null);
    jump(document.getElementById("history-title"));
  }

  function selectDay(date: string, versions: string[]) {
    if (versions.length === 1 && versions[0] === latest.version) {
      showLatest();
      return;
    }
    setSelected(date);
    const row = document.getElementById("release-" + versions[0]);
    const detail = row?.closest("details");
    // One release opens directly. A shared date keeps both summaries in view.
    if (detail && versions.length === 1) {
      detail.open = true;
    } else {
      document
        .querySelector<HTMLDetailsElement>('details[name="release"][open]')
        ?.removeAttribute("open");
    }
    requestAnimationFrame(() => jump(row));
  }

  function toggleLatest() {
    if (expanded) {
      showLatest(false);
      return;
    }
    setExpanded(true);
    requestAnimationFrame(() => {
      const mobile = window.matchMedia("(max-width:760px)").matches;
      const next = document.querySelector<HTMLElement>(
        mobile ? '#latest-notes [data-index="4"]' : '#latest-notes [data-index="6"]',
      );
      if (!next) return;
      next.focus({ preventScroll: true });
      if (next.getBoundingClientRect().top > window.innerHeight * 0.64)
        next.scrollIntoView({ block: "center" });
    });
  }

  return (
    <>
      <Heading
        dates={dates}
        locale={locale}
        copy={copy}
        releases={releases}
        onFirst={() => selectDay(first.date, [first.version])}
        onLatest={() => showLatest()}
        onAll={showAll}
      />
      <ReleaseCalendar
        dates={dates}
        latest={latest.date}
        copy={copy.calendar}
        today={today}
        selected={selected}
        onSelect={selectDay}
      />
      <article
        className={styles.currentRelease}
        aria-labelledby="latest-title"
        data-expanded={expanded}
      >
        <div ref={meta} className={styles.releaseMeta}>
          <h2 id="latest-title" tabIndex={-1}>
            {latest.version}
          </h2>
          <div className={styles.releaseWhen}>
            <span className={styles.latestTag}>
              <i aria-hidden="true" />
              {copy.latest}
            </span>
            <time dateTime={latest.date}>{latest.dateLabel}</time>
          </div>
          <button type="button" className={styles.archiveJump} onClick={showAll}>
            {copy.archive}
            <Stroke d={D.arrowUp} size={14} />
          </button>
          {download}
        </div>
        <div className={`${styles.reading} ${styles.latestNotes}`} id="latest-notes">
          {latest.body}
        </div>
        {latest.count > 4 && (
          <div className={styles.expandRow} data-mobile-only={latest.count <= 6}>
            <button
              type="button"
              className={styles.revealChanges}
              aria-controls="latest-notes"
              aria-expanded={expanded}
              onClick={toggleLatest}
            >
              {expanded ? (
                copy.less
              ) : (
                <>
                  {latest.count > 6 && (
                    <span className={styles.desktopCount}>{showMore(copy, latest.count - 6)}</span>
                  )}
                  <span className={styles.mobileCount}>{showMore(copy, latest.count - 4)}</span>
                </>
              )}
              <Stroke d={D.chevronDown} size={16} />
            </button>
          </div>
        )}
      </article>
      <section className={styles.history} aria-labelledby="history-title">
        <h2 id="history-title" tabIndex={-1}>
          {copy.archive}
        </h2>
        {releases.map((release, index) => {
          const rowId = "release-" + release.version;
          const match = selected === release.date;
          if (index === 0)
            return (
              <div className={styles.record} key={release.version} data-match={match}>
                <button
                  className={styles.lineItem}
                  id={rowId}
                  type="button"
                  onClick={() => showLatest()}
                >
                  <RowLabel release={release} latest />
                </button>
              </div>
            );
          return (
            <details
              className={styles.record}
              data-match={match}
              name="release"
              key={release.version}
              onToggle={(event) => {
                const row = event.currentTarget.querySelector("summary");
                if (event.currentTarget.open && row && row.getBoundingClientRect().top < 80)
                  row.scrollIntoView();
              }}
            >
              <summary className={styles.lineItem} id={rowId} onClick={() => setSelected(null)}>
                <RowLabel release={release} />
              </summary>
              <div className={styles.reading}>
                {release.body}
                {release.count > 5 && (
                  <button
                    className={styles.fold}
                    type="button"
                    onClick={(e) => {
                      const item = e.currentTarget.closest("details")!;
                      item.open = false;
                      jump(item.querySelector("summary"));
                    }}
                  >
                    {copy.collapse}
                    <Stroke d={D.chevronUp} />
                  </button>
                )}
              </div>
            </details>
          );
        })}
        <div className={styles.endRow}>
          <button
            type="button"
            className={styles.topLink}
            onClick={() => jump(document.getElementById("changelog"))}
          >
            {copy.back}
            <Stroke d={D.arrowUp} />
          </button>
        </div>
      </section>
    </>
  );
}
