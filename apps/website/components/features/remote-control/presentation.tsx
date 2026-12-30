/**
 * [INPUT]: The Orbit project, one shared slide index, and the state of the edit requested from mobile.
 * [OUTPUT]: The June deck, its navigation and its reusable cover and chart.
 * [POS]: Shared by the Mac, handheld devices and the local folder in Remote Control.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, type KeyboardEvent } from "react";
import type { SiteCatalog, Locale } from "@/lib/i18n";
import { Stroke, D } from "../../icons";

export type RemoteCopy = SiteCatalog["features"]["remote-control"];
export type Chrome = SiteCatalog["demo"]["chrome"];
export type Progress = "draft" | "running" | "done";
export type Slide = 0 | 1 | 2;

export type DeckState = {
  copy: RemoteCopy;
  chrome: Chrome;
  locale: Locale;
  slide: Slide;
  progress: Progress;
  choose: (slide: Slide) => void;
};
export const Presentation = createContext<DeckState | null>(null);
export function usePresentation() {
  const deck = use(Presentation);
  if (!deck) throw new Error("Missing presentation");
  return deck;
}

export function Orbit() {
  return (
    <svg
      viewBox="0 0 28 28"
      className="orbit-mark"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
    >
      <rect width="28" height="28" rx="7" fill="#274BE2" />
      <ellipse
        cx="14"
        cy="14"
        rx="10.8"
        ry="5.8"
        transform="rotate(-39 14 14)"
        stroke="#f7fbff"
        strokeWidth="2.55"
      />
      <circle cx="19.8" cy="6.4" r="3.25" fill="#ffae6b" />
    </svg>
  );
}
export function SlidesIcon() {
  return (
    <Stroke
      d="M2 3h20M4 3v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V3M12 17v4m-4 1 4-1 4 1M8 12l3-3 2 2 3-4"
      size={15}
      width={1.8}
    />
  );
}
function ReportId() {
  return (
    <div className="report-id">
      <Orbit />
      Orbit
    </div>
  );
}
function Slug({ page }: { page: 2 | 3 }) {
  const { copy } = usePresentation();
  return (
    <div className="deck-slug">
      <ReportId />
      <span>
        {copy.report}　 /　 0{page}
      </span>
    </div>
  );
}

export function Cover() {
  const { copy } = usePresentation();
  return (
    <div className="page-art cover-slide">
      <div className="cover-orbit">
        <svg viewBox="0 0 300 300" fill="none" aria-hidden="true">
          {Array.from({ length: 19 }, (_, i) => {
            const x = 119 + 4 * i,
              y = 164 - 3 * i;
            return (
              <ellipse
                key={i}
                cx={x}
                cy={y}
                rx={102}
                ry={46 + i * 1.5}
                transform={`rotate(${17 + (64 * i) / 18} ${x} ${y})`}
                stroke="currentColor"
                strokeOpacity={0.36 + 0.02 * i}
                strokeWidth="1.5"
              />
            );
          })}
          <circle cx="228" cy="79" r="27" fill="#ff9f68" />
        </svg>
      </div>
      <ReportId />
      <strong className="cover-title">
        {copy.cover[0]}
        <br />
        {copy.cover[1]}
      </strong>
      <small className="deck-foot">
        {copy.growth}　/　{copy.report}
      </small>
    </div>
  );
}

const signups = [588, 632, 814, 910, 1024, 1280];
const june = signups[5];
export function Numbers() {
  const { copy, progress, locale } = usePresentation();
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  return (
    <div className="page-art numbers-slide">
      <Slug page={2} />
      <div className="signup-title">{copy.signups}</div>
      <div className="number-title">
        <strong>{june.toLocaleString(locale)}</strong>
        {progress === "done" && (
          <span className="gain">
            <Stroke d="M5 18 18 5M6 5h12v12" size={14} width={2.3} />
            {copy.gain}
          </span>
        )}
      </div>
      <div className="months" role="img" aria-label={copy.summary}>
        {signups.map((n, i) => (
          <div key={n} className="monthly">
            <div style={{ height: `${(n / june) * 100}%` }}>
              <span>{n.toLocaleString(locale)}</span>
            </div>
            <small>{month.format(Date.UTC(2025, i, 1))}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function Priorities() {
  const { copy } = usePresentation();
  return (
    <div className="page-art next-slide">
      <Slug page={3} />
      <strong>{copy.priorities}</strong>
      <div className="next-list">
        {copy.list.map((item, i) => (
          <div key={item}>
            <i>0{i + 1}</i>
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}
const pages = [0, 1, 2] as const;
function Thumbnail({ page }: { page: Slide }) {
  if (page === 0)
    return (
      <span className="cover-mini">
        <em />
        <i />
      </span>
    );
  if (page === 1)
    return (
      <span className="numbers-mini">
        <em />
        {signups.map((n) => (
          <i key={n} style={{ height: `${(n / june) * 66}%` }} />
        ))}
      </span>
    );
  return (
    <span className="todo-mini">
      <em />
      <i />
      <i />
      <i />
    </span>
  );
}

export function Deck() {
  const { copy, slide, choose, progress } = usePresentation();
  const titles = [copy.cover.join(" "), copy.signups, copy.priorities];
  const previous = pages[Math.max(0, slide - 1)],
    next = pages[Math.min(2, slide + 1)];
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = new Map([
      ["Home", pages[0]],
      ["End", pages[2]],
      ["ArrowLeft", previous],
      ["ArrowRight", next],
    ]).get(event.key);
    if (index === undefined) return;
    event.preventDefault();
    choose(index);
    event.currentTarget
      .querySelectorAll<HTMLButtonElement>("button.slide-choice")
      [index]?.focus({ preventScroll: true });
  }
  return (
    <div
      className="deck-view"
      data-active={slide + 1}
      data-update={progress}
      onKeyDown={onKeyDown}
      role="group"
      aria-label={copy.slides}
    >
      <div className="slide-stage">
        <div className="page-box">
          {slide === 0 ? <Cover /> : slide === 1 ? <Numbers /> : <Priorities />}
        </div>
      </div>
      <div className="slide-strip" role="group" aria-label={copy.thumbnails}>
        {pages.map((i) => (
          <button
            type="button"
            className="slide-choice"
            aria-label={`${i + 1}. ${titles[i]}`}
            key={i}
            onClick={() => choose(i)}
            aria-pressed={slide === i}
          >
            <Thumbnail page={i} />
          </button>
        ))}
      </div>
      <div className="deck-controls">
        <button
          type="button"
          className="previous"
          aria-label={copy.previous}
          onClick={() => choose(previous)}
          disabled={slide === 0}
        >
          <Stroke d={D.chevronLeft} />
        </button>
        <span aria-live="polite">
          {slide + 1} <i>/</i> 3
        </span>
        <button
          type="button"
          className="next"
          aria-label={copy.next}
          onClick={() => choose(next)}
          disabled={slide === 2}
        >
          <Stroke d={D.chevronRight} />
        </button>
      </div>
    </div>
  );
}
