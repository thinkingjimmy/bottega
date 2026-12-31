/**
 * [INPUT]: Localized copy, a platform-aware download action, and server-rendered comparisons.
 * [OUTPUT]: Renders the interactive headline and filters the numbered details by category and URL.
 * [POS]: Client shell for the Design Details page.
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
  type ReactNode,
} from "react";
import {
  categoryForDesignNoteHash,
  countDesignNotesByCategory,
  filterDesignNoteIds,
  getActiveDesignNoteCategories,
  parseDesignNoteFilter,
  type DesignNoteCategory,
  type DesignNoteFilter,
  type DesignNoteId,
} from "@/lib/design-notes";
import type { SiteCatalog } from "@/lib/i18n";
import styles from "./design-notes-showcase.module.css";

const SLIDER_LEVELS = [
  { pct: 18, color: "#94a3b8" },
  { pct: 36, color: "#60a5fa" },
  { pct: 60, color: "#2869dc" },
  { pct: 71, color: "#f59e0b" },
  { pct: 82, color: "#f97316" },
] as const;

export interface DesignNoteSlot {
  readonly id: DesignNoteId;
  readonly category: DesignNoteCategory;
  readonly content: ReactNode;
}

type ShowcaseCopy = Pick<SiteCatalog["designNotes"], "hero" | "introduction" | "categories">;

function DesignNotesHero({ copy, action }: { copy: ShowcaseCopy; action: ReactNode }) {
  const [sliderStep, setSliderStep] = useState(2);
  const [coversOpen, setCoversOpen] = useState(false);
  const level = SLIDER_LEVELS[sliderStep];
  const { hero, introduction } = copy;

  return (
    <header className={styles.hero}>
      <h1 className={styles.title}>
        <span className={styles.line}>
          <span>{hero.line1Before}</span>
          <button
            type="button"
            className={styles.inlineSlider}
            aria-label={hero.sliderLabel}
            data-markdown-ignore="true"
            style={
              {
                "--fill": `${level.pct}%`,
                "--level-color": level.color,
              } as CSSProperties
            }
            onClick={() => setSliderStep((current) => (current + 1) % SLIDER_LEVELS.length)}
          >
            <span className={styles.inlineSliderTrack} />
            <span className={styles.inlineSliderKnob} />
          </button>{" "}
          <span>{hero.line1After}</span>
        </span>{" "}
        <span className={styles.line}>
          <span>{hero.line2Before}</span>
          <button
            type="button"
            className={styles.inlineCovers}
            aria-label={hero.coversLabel}
            aria-pressed={coversOpen}
            data-markdown-ignore="true"
            onClick={() => setCoversOpen((open) => !open)}
          >
            <Image
              src="/blog/why-i-built-bottega.jpg"
              alt=""
              width={1280}
              height={720}
              sizes="120px"
              preload
            />
            <Image
              src="/blog/how-i-build-with-bottega.jpg"
              alt=""
              width={1280}
              height={720}
              sizes="120px"
              preload
            />
          </button>{" "}
          <span>{hero.line2After}</span>
        </span>
      </h1>
      <p className={styles.lead}>{introduction}</p>
      <div className={styles.actions}>{action}</div>
    </header>
  );
}

function syncUrl(filter: DesignNoteFilter, notes: readonly DesignNoteSlot[]) {
  const url = new URL(window.location.href);
  if (filter === "all") {
    url.searchParams.delete("category");
  } else {
    url.searchParams.set("category", filter);
    const hashCategory = categoryForDesignNoteHash(url.hash, notes);
    if (hashCategory && hashCategory !== filter) url.hash = "";
  }
  window.history.replaceState(null, "", url);
}

export function DesignNotesShowcase({
  copy,
  action,
  notes,
}: {
  copy: ShowcaseCopy;
  action: ReactNode;
  notes: readonly DesignNoteSlot[];
}) {
  const [filter, setFilter] = useState<DesignNoteFilter>("all");
  const tabRefs = useRef<Partial<Record<DesignNoteFilter, HTMLButtonElement | null>>>({});
  const tabs: readonly DesignNoteFilter[] = ["all", ...getActiveDesignNoteCategories(notes)];
  const counts = countDesignNotesByCategory(notes);
  const visibleIds = new Set(filterDesignNoteIds(notes, filter));
  const { categories } = copy;

  useEffect(() => {
    function reconcileFromLocation() {
      const params = new URLSearchParams(window.location.search);
      const requested = parseDesignNoteFilter(params.get("category"));
      const hashCategory = categoryForDesignNoteHash(window.location.hash, notes);
      const valid = requested !== "all" && getActiveDesignNoteCategories(notes).includes(requested);

      // A link to a specific detail takes precedence over a conflicting category.
      if (valid && hashCategory && hashCategory !== requested) {
        setFilter("all");
        syncUrl("all", notes);
      } else {
        setFilter(valid ? requested : "all");
      }
    }

    reconcileFromLocation();
    window.addEventListener("popstate", reconcileFromLocation);
    window.addEventListener("hashchange", reconcileFromLocation);
    return () => {
      window.removeEventListener("popstate", reconcileFromLocation);
      window.removeEventListener("hashchange", reconcileFromLocation);
    };
  }, [notes]);

  function selectFilter(next: DesignNoteFilter) {
    setFilter(next);
    syncUrl(next, notes);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.indexOf(filter);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    selectFilter(target);
    tabRefs.current[target]?.focus();
  }

  return (
    <>
      <DesignNotesHero copy={copy} action={action} />
      <div className="design-notes-body">
        <div
          className="topic-tabs"
          role="tablist"
          aria-label={copy.hero.filterLabel}
          onKeyDown={handleTabKeyDown}
          data-markdown-ignore="true"
        >
          {tabs.map((tab) => {
            const selected = filter === tab;
            const label = tab === "all" ? categories.all : categories[tab].label;
            return (
              <button
                key={tab}
                ref={(node) => {
                  tabRefs.current[tab] = node;
                }}
                type="button"
                role="tab"
                className="topic-tab"
                id={`category-${tab}`}
                aria-controls="design-notes-list"
                aria-selected={selected}
                aria-label={`${label} ${counts[tab]}`}
                tabIndex={selected ? 0 : -1}
                data-category={tab}
                onClick={() => selectFilter(tab)}
              >
                {tab === "all" ? (
                  label
                ) : (
                  <>
                    <span className={styles.fullLabel}>{label}</span>
                    <span className={styles.shortLabel}>{categories[tab].short}</span>
                  </>
                )}
                <span className={`mono ${styles.tabCount}`}>{counts[tab]}</span>
              </button>
            );
          })}
        </div>
        <div
          className="design-notes-list"
          id="design-notes-list"
          role="tabpanel"
          aria-labelledby={`category-${filter}`}
          tabIndex={0}
        >
          {notes.map((note) => (
            <div key={note.id} className="design-note-slot" hidden={!visibleIds.has(note.id)}>
              {note.content}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
