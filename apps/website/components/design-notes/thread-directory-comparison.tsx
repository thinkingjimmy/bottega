/**
 * [INPUT]: Three dated sets of questions, the shared cover illustrations and localized labels.
 * [OUTPUT]: Linked flat and daily thread indexes with previews, jump targets and playback.
 * [POS]: Interactive comparison after the image stack on Design Details.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Image from "next/image";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import {
  directorySnapshot,
  type DirectoryDay,
  type DirectoryMark,
  type DirectoryTurn,
} from "@/lib/design-notes";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";
import styles from "./thread-directory-comparison.module.css";

type Copy = SiteCatalog["designNotes"]["threadDirectory"]["demo"];
type Selection = { turn: DirectoryTurn; reading: boolean };

function countLabel(template: string, count: number) {
  return template.replace("{count}", String(count));
}

export function ThreadDirectoryComparison({
  days,
  copy,
  replay,
}: {
  days: DirectoryDay[];
  copy: Copy;
  replay: string;
}) {
  const last = days.length - 1;
  const [step, setStep] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const dailyPreview = useRef<HTMLDivElement>(null);
  const { flat, daily, highlight } = directorySnapshot(days, step);
  const total = countLabel(copy.total, flat.length);
  const label = playing ? copy.pause : step === last ? replay : copy.play;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setStep(step + 1);
      if (step + 1 === last) setPlaying(false);
    }, 950);
    function pauseWhenHidden() {
      if (document.hidden) setPlaying(false);
    }
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
    };
  }, [playing, step, last]);

  function seek(next: number) {
    setPlaying(false);
    setStep(next);
    setSelection(null);
  }

  function togglePlayback() {
    if (step === last) setStep(0);
    setSelection(null);
    setPlaying(!playing);
  }

  function choose(turn: DirectoryTurn, reading = false) {
    setPlaying(false);
    setSelection({ turn, reading });
  }

  const shared = {
    copy,
    choose,
    dailyPreview,
    turn: selection?.turn ?? highlight,
    reading: selection?.reading ?? false,
  };
  return (
    <div className="directory-comparison" data-markdown-ignore="true">
      <div className={styles.columns}>
        <DirectoryPanel {...shared} product="Codex" marks={flat} />
        <DirectoryPanel {...shared} product="Bottega" marks={daily} />
      </div>
      <div className={styles.controls}>
        <output htmlFor="directory-date">
          <time dateTime={days[step].date}>{days[step].shortDate}</time>
          <span>·</span>
          {total}
        </output>
        <input
          id="directory-date"
          type="range"
          min={0}
          max={last}
          step={1}
          value={step}
          aria-label={copy.date}
          aria-valuetext={days[step].fullDate + ", " + total}
          style={{ "--progress": (step / last) * 100 + "%" } as CSSProperties}
          onPointerDown={() => setPlaying(false)}
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
        />
        <button type="button" aria-label={label} onClick={togglePlayback}>
          <Stroke
            d={playing ? "M8 5v14M16 5v14" : step === last ? D.rotateCcw : D.play}
            width={1.8}
          />
          <span>{label}</span>
        </button>
      </div>
    </div>
  );
}

function DirectoryPanel({
  product,
  marks,
  turn,
  reading,
  choose,
  dailyPreview,
  copy,
}: {
  product: "Codex" | "Bottega";
  marks: DirectoryMark[];
  turn: DirectoryTurn;
  reading: boolean;
  choose: (turn: DirectoryTurn, reading?: boolean) => void;
  dailyPreview: RefObject<HTMLDivElement | null>;
  copy: Copy;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const flatPreview = useRef<HTMLDivElement>(null);
  const touch = useRef(false);
  const hover = useRef<number | undefined>(undefined);
  const active = marks.findIndex((mark) => mark.turns.includes(turn));
  const { day, grouped, turns } = marks[active];
  const center = (marks.length - 1) / 2;
  const daily = product === "Bottega";

  function cancelHover() {
    window.clearTimeout(hover.current);
  }
  // Replay can change every date without changing the number of marks.
  useEffect(() => cancelHover, [marks.at(-1)?.day]);

  function activate(event: MouseEvent, item: DirectoryTurn, read = true) {
    cancelHover();
    if (event.detail !== 0) return choose(item, read);
    // Keyboard navigation continues in the new preview, which replaces the trigger.
    flushSync(() => choose(item, read));
    const target = read ? "button" : "button[aria-current=true]";
    // Both rails share the daily preview when the flat one is hidden.
    const preview = flatPreview.current?.offsetWidth ? flatPreview.current : dailyPreview.current;
    preview?.querySelector<HTMLButtonElement>(target)?.focus({ preventScroll: true });
  }

  function back() {
    flushSync(() => choose(turn));
    rail.current
      ?.querySelector<HTMLButtonElement>("button[aria-current=true]")
      ?.focus({ preventScroll: true });
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    let next = active;
    if (event.key === "ArrowDown") next = Math.min(active + 1, marks.length - 1);
    else if (event.key === "ArrowUp") next = Math.max(active - 1, 0);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = marks.length - 1;
    else return;
    event.preventDefault();
    event.currentTarget.querySelectorAll("button")[next].focus();
  }

  return (
    <figure
      className={daily ? styles.daily : styles.flat}
      onKeyDown={(event) => {
        if (event.key === "Escape") back();
      }}
    >
      <figcaption id={"directory-" + product}>
        {product}
        <span>{countLabel(copy.marks, marks.length)}</span>
      </figcaption>
      <div className={styles.stage}>
        <div
          ref={rail}
          className={styles.rail}
          role="group"
          aria-labelledby={"directory-" + product}
          onKeyDown={move}
        >
          {marks.map((mark, index) => {
            const item = index === active ? turn : mark.turns[Math.floor(mark.turns.length / 2)];
            const description = mark.grouped
              ? countLabel(copy.turns, mark.turns.length)
              : item.time + " " + item.question;
            return (
              <button
                key={mark.day.date + mark.turns[0].time}
                type="button"
                tabIndex={index === active ? 0 : -1}
                aria-current={index === active}
                aria-label={mark.day.fullDate + ", " + description}
                data-distance={Math.abs(index - active)}
                style={{ "--row": index - center } as CSSProperties}
                onPointerDown={({ currentTarget, pointerId, pointerType }) => {
                  touch.current = pointerType === "touch";
                  // Let a finger slide across several marks before picking one.
                  if (currentTarget.hasPointerCapture(pointerId))
                    currentTarget.releasePointerCapture(pointerId);
                }}
                onPointerEnter={(event) => {
                  // Give the pointer time to cross the rail on the way to the day card.
                  if (event.pointerType === "mouse") {
                    hover.current = window.setTimeout(() => choose(item), daily ? 90 : 30);
                  } else if (event.buttons) choose(item);
                }}
                onPointerLeave={cancelHover}
                onFocus={(event) => {
                  if (event.currentTarget.matches(":focus-visible")) choose(item);
                }}
                onClick={(event) => {
                  if (event.detail && touch.current) return choose(item);
                  activate(event, item, !mark.grouped);
                }}
              />
            );
          })}
        </div>
        <div
          ref={daily ? dailyPreview : flatPreview}
          className={styles.preview}
          style={{ "--row": active - center } as CSSProperties}
        >
          {reading ? (
            <div className={styles.exchange}>
              <time>
                {day.weekdayDate} · {turn.time}
              </time>
              {turn.images && (
                <div className={styles.covers}>
                  {turn.images.map((image) => (
                    <Image key={image.src} {...image} width={1280} height={720} />
                  ))}
                </div>
              )}
              <div className={styles.question}>{turn.question}</div>
              <div>{turn.answer}</div>
              <button type="button" onClick={back}>
                <Stroke d={D.arrowLeft} />
                {copy.back}
              </button>
            </div>
          ) : grouped ? (
            <div className={styles.summary}>
              <strong>{day.fullDate}</strong>
              <div className={styles.range}>
                {turns[0].time} – {turns.at(-1)!.time} · {countLabel(copy.turns, turns.length)}
              </div>
              {turns.map((item) => (
                <button
                  key={item.time}
                  type="button"
                  aria-current={turn === item}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") choose(item);
                  }}
                  onFocus={() => choose(item)}
                  onClick={(event) => activate(event, item)}
                >
                  <time>{item.time}</time>
                  <span>{item.question}</span>
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              className={styles.single}
              onClick={(event) => activate(event, turn)}
            >
              {daily && (
                <time>
                  {copy.today} {turn.time}
                </time>
              )}
              {turn.question}
            </button>
          )}
        </div>
      </div>
    </figure>
  );
}
