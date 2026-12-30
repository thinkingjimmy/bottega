/**
 * [INPUT]: Localized Hero copy, active categories, sample cover/directory metadata, and server-rendered comparison sections.
 * [OUTPUT]: Renders the interactive Hero headline, peeking per-category UI fan, adaptive frosted tab capsule, and filtered comparison sections.
 * [POS]: Top-level client shell for the Design Details page.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Image from "next/image";
import {
  useCallback,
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
import { D, Stroke } from "../icons";
import styles from "./design-notes-showcase.module.css";

const SLIDER_LEVELS = [
  { pct: 16, color: "#94a3b8" },
  { pct: 36, color: "#60a5fa" },
  { pct: 60, color: "#2869dc" },
  { pct: 78, color: "#f59e0b" },
  { pct: 92, color: "#f97316" },
] as const;

export interface DesignNoteSlot {
  readonly id: DesignNoteId;
  readonly category: DesignNoteCategory;
  readonly content: ReactNode;
}

interface HeroCopy {
  readonly hero: SiteCatalog["designNotes"]["hero"];
  readonly introduction: string;
  readonly categories: SiteCatalog["designNotes"]["categories"];
  readonly directoryDate: string;
  readonly directoryTurns: string;
}

export function DesignNotesShowcase({
  copy,
  action,
  notes,
}: {
  copy: HeroCopy;
  action: ReactNode;
  notes: readonly DesignNoteSlot[];
}) {
  const [filter, setFilter] = useState<DesignNoteFilter>("all");
  const [sliderStep, setSliderStep] = useState(2);
  const [coversOpen, setCoversOpen] = useState(false);
  const [hoverTab, setHoverTab] = useState<DesignNoteFilter | null>(null);
  const [hoverCard, setHoverCard] = useState<DesignNoteCategory | null>(null);
  const [dockScroll, setDockScroll] = useState({ left: false, right: false });
  const [fanShift, setFanShift] = useState(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const fanRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<DesignNoteFilter, HTMLButtonElement | null>>>({});
  const notesRef = useRef(notes);
  notesRef.current = notes;

  const counts = countDesignNotesByCategory(notes);
  const activeCategories = getActiveDesignNoteCategories(notes);
  const visibleIds = new Set(filterDesignNoteIds(notes, filter));
  const tabs: readonly DesignNoteFilter[] = ["all", ...activeCategories];
  const focusCategory: DesignNoteFilter = hoverCard ?? hoverTab ?? filter;
  // Never shift card hit targets horizontally while the pointer is hovering a card itself.
  const shiftTarget: DesignNoteFilter = hoverTab ?? filter;

  const updateOverflow = useCallback(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const left = dock.scrollLeft > 4;
    const right = dock.scrollLeft + dock.clientWidth < dock.scrollWidth - 4;
    setDockScroll((current) =>
      current.left === left && current.right === right ? current : { left, right },
    );
  }, []);

  const revealTab = useCallback(
    (target: DesignNoteFilter, behavior: ScrollBehavior) => {
      const dock = dockRef.current;
      const tab = tabRefs.current[target];
      if (!dock || !tab || dock.scrollWidth <= dock.clientWidth + 2) return;
      const dockRect = dock.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      const maxScroll = dock.scrollWidth - dock.clientWidth;
      const centered =
        dock.scrollLeft +
        (tabRect.left - dockRect.left - dock.clientLeft) -
        (dock.clientWidth - tabRect.width) / 2;
      const left = Math.max(0, Math.min(maxScroll, Math.round(centered)));
      dock.scrollTo({ left, behavior });
      requestAnimationFrame(updateOverflow);
    },
    [updateOverflow],
  );

  const updateFanShift = useCallback((target: DesignNoteFilter) => {
    const stage = stageRef.current;
    const fan = fanRef.current;
    if (!stage || !fan) return;
    if (stage.clientWidth > 640 || target === "all") {
      setFanShift(0);
      return;
    }
    const matching = [...fan.querySelectorAll<HTMLElement>(`[data-card-cat="${target}"]`)];
    if (matching.length === 0) {
      setFanShift(0);
      return;
    }
    const first = matching[0];
    const last = matching[matching.length - 1];
    const groupMid = (first.offsetLeft + last.offsetLeft + last.offsetWidth) / 2;
    const fanMid = fan.clientWidth / 2;
    setFanShift(Math.round(fanMid - groupMid));
  }, []);

  const syncUrl = useCallback((next: DesignNoteFilter) => {
    const url = new URL(window.location.href);
    if (next === "all") {
      url.searchParams.delete("category");
    } else {
      url.searchParams.set("category", next);
      const hashCategory = categoryForDesignNoteHash(url.hash, notesRef.current);
      if (hashCategory && hashCategory !== next) {
        url.hash = "";
      }
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const selectFilter = useCallback(
    (next: DesignNoteFilter, syncHistory = true) => {
      setFilter(next);
      setHoverTab(null);
      setHoverCard(null);
      if (syncHistory) syncUrl(next);
      revealTab(next, "smooth");
    },
    [revealTab, syncUrl],
  );

  useEffect(() => {
    function reconcileFromLocation(initial: boolean) {
      const items = notesRef.current;
      const validCategories = getActiveDesignNoteCategories(items);
      const params = new URLSearchParams(window.location.search);
      const requested = parseDesignNoteFilter(params.get("category"));
      const validRequested =
        requested !== "all" && validCategories.includes(requested) ? requested : "all";
      const hashCategory = categoryForDesignNoteHash(window.location.hash, items);
      const resolved: DesignNoteFilter =
        hashCategory && validRequested !== "all" && validRequested !== hashCategory
          ? "all"
          : validRequested;

      setFilter(resolved);
      if (resolved === "all" && validRequested !== "all") {
        syncUrl("all");
      }
      requestAnimationFrame(() => revealTab(resolved, initial ? "auto" : "smooth"));
    }

    reconcileFromLocation(true);
    const onNavigate = () => reconcileFromLocation(false);
    window.addEventListener("popstate", onNavigate);
    window.addEventListener("hashchange", onNavigate);
    return () => {
      window.removeEventListener("popstate", onNavigate);
      window.removeEventListener("hashchange", onNavigate);
    };
  }, [revealTab, syncUrl]);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    updateOverflow();
    dock.addEventListener("scroll", updateOverflow, { passive: true });
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateOverflow) : null;
    observer?.observe(dock);
    return () => {
      dock.removeEventListener("scroll", updateOverflow);
      observer?.disconnect();
    };
  }, [updateOverflow]);

  useEffect(() => {
    updateFanShift(shiftTarget);
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updateFanShift(shiftTarget));
    observer.observe(stage);
    return () => observer.disconnect();
  }, [shiftTarget, updateFanShift]);

  function cardState(category: DesignNoteCategory): "rest" | "all-hover" | "elevated" | "dimmed" {
    if (focusCategory === "all") {
      return hoverTab === "all" ? "all-hover" : "rest";
    }
    return category === focusCategory ? "elevated" : "dimmed";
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

  function nudgeDock(direction: -1 | 1) {
    const dock = dockRef.current;
    if (!dock) return;
    const step = Math.max(150, Math.round(dock.clientWidth * 0.65));
    dock.scrollBy({ left: direction * step, behavior: "smooth" });
  }

  const level = SLIDER_LEVELS[sliderStep];
  const { hero, introduction, categories, directoryDate, directoryTurns } = copy;

  return (
    <>
      <header className={styles.hero}>
        <div className={styles.copy}>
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
                <span className={styles.inlineSliderTrack}>
                  <span className={styles.inlineSliderFill} />
                </span>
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
                data-open={coversOpen}
                data-markdown-ignore="true"
                onClick={() => setCoversOpen((open) => !open)}
              >
                <Image
                  src="/blog/why-i-built-bottega.jpg"
                  alt=""
                  width={1280}
                  height={720}
                  sizes="120px"
                  priority
                />
                <Image
                  src="/blog/how-i-build-with-bottega.jpg"
                  alt=""
                  width={1280}
                  height={720}
                  sizes="120px"
                  priority
                />
              </button>{" "}
              <span>{hero.line2After}</span>
            </span>
          </h1>
          <p className={styles.lead}>{introduction}</p>
          <div className={styles.actions}>{action}</div>
        </div>

        <div className={styles.stage} ref={stageRef} data-markdown-ignore="true">
          <div
            className={styles.fan}
            ref={fanRef}
            style={fanShift ? { transform: `translateX(${fanShift}px)` } : undefined}
          >
            <button
              type="button"
              className={`${styles.card} ${styles.cardPicker}`}
              data-card-cat="composer"
              data-state={cardState("composer")}
              aria-label={categories.composer}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setHoverCard("composer");
              }}
              onPointerLeave={() => setHoverCard(null)}
              onClick={() => selectFilter("composer")}
            >
              <div className={`${styles.artPlate} ${styles.artPicker}`}>
                <div className={styles.artPickerTabs}>
                  <span className={styles.artProviderPill}>Codex</span>
                  <span className={styles.artProviderDot} />
                  <span className={styles.artProviderDot} />
                </div>
                <div className={`${styles.artModelRow} ${styles.artModelRowSelected}`}>
                  <span>GPT-6.2 Sol</span>
                  <span>✓</span>
                </div>
                <div className={styles.artEffortBox}>
                  <div className={styles.artEffortHead}>
                    <span>{hero.cards.effort}</span>
                    <span>{hero.cards.high}</span>
                  </div>
                  <div className={styles.artEffortTrack}>
                    <div className={styles.artEffortFill} />
                    <div className={styles.artEffortKnob} />
                  </div>
                </div>
              </div>
            </button>

            <button
              type="button"
              className={`${styles.card} ${styles.cardCovers}`}
              data-card-cat="reading"
              data-state={cardState("reading")}
              aria-label={categories.reading}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setHoverCard("reading");
              }}
              onPointerLeave={() => setHoverCard(null)}
              onClick={() => selectFilter("reading")}
            >
              <div className={`${styles.artPlate} ${styles.artCovers}`}>
                <div className={styles.artCoversDeck}>
                  <Image
                    src="/blog/why-i-built-bottega.jpg"
                    alt=""
                    width={1280}
                    height={720}
                    sizes="220px"
                  />
                  <Image
                    src="/blog/how-i-build-with-bottega.jpg"
                    alt=""
                    width={1280}
                    height={720}
                    sizes="220px"
                  />
                </div>
                <div className={styles.artCoversBubble}>{hero.cards.shortQuestion}</div>
              </div>
            </button>

            <button
              type="button"
              className={`${styles.card} ${styles.cardDirectory}`}
              data-card-cat="reading"
              data-state={cardState("reading")}
              aria-label={categories.reading}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setHoverCard("reading");
              }}
              onPointerLeave={() => setHoverCard(null)}
              onClick={() => selectFilter("reading")}
            >
              <div className={`${styles.artPlate} ${styles.artDirectory}`}>
                <div className={styles.artTicks}>
                  <span />
                  <span className={styles.artTickActive} />
                  <span className={styles.artTickNear} />
                  <span />
                </div>
                <div className={styles.artObsidian}>
                  <strong>{directoryDate}</strong>
                  <small>{directoryTurns}</small>
                  <div className={`${styles.artObsidianRow} ${styles.artObsidianRowActive}`}>
                    <time>11:26</time>
                    <span>{hero.cards.shortQuestion}</span>
                  </div>
                  <div className={styles.artObsidianRow}>
                    <time>14:03</time>
                    <span>{hero.cards.shortFollowup}</span>
                  </div>
                </div>
              </div>
            </button>
          </div>

          <div className={styles.dockWrap}>
            <div
              className={styles.dockShell}
              data-overflow-left={dockScroll.left}
              data-overflow-right={dockScroll.right}
            >
              <button
                type="button"
                className={`${styles.dockNudge} ${styles.dockNudgeLeft}`}
                aria-label={hero.scrollLeft}
                aria-hidden={!dockScroll.left}
                disabled={!dockScroll.left}
                tabIndex={dockScroll.left ? 0 : -1}
                onClick={() => nudgeDock(-1)}
              >
                <Stroke d={D.chevronLeft} size={14} width={1.9} />
              </button>
              <div
                ref={dockRef}
                className={styles.dock}
                role="tablist"
                aria-label={hero.filterLabel}
                onKeyDown={handleTabKeyDown}
              >
                {tabs.map((tab) => {
                  const selected = filter === tab;
                  const label = tab === "all" ? categories.all : categories[tab];
                  return (
                    <button
                      key={tab}
                      ref={(node) => {
                        tabRefs.current[tab] = node;
                      }}
                      type="button"
                      role="tab"
                      className={styles.tab}
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      data-category={tab}
                      data-card-hover={hoverCard !== null && hoverCard === tab}
                      onPointerEnter={(event) => {
                        if (event.pointerType === "mouse") setHoverTab(tab);
                      }}
                      onPointerLeave={() => setHoverTab(null)}
                      onClick={() => selectFilter(tab)}
                    >
                      <span>{label}</span>
                      <span className={styles.tabCount}>{counts[tab]}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className={`${styles.dockNudge} ${styles.dockNudgeRight}`}
                aria-label={hero.scrollRight}
                aria-hidden={!dockScroll.right}
                disabled={!dockScroll.right}
                tabIndex={dockScroll.right ? 0 : -1}
                onClick={() => nudgeDock(1)}
              >
                <Stroke d={D.chevronRight} size={14} width={1.9} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="design-notes-list">
        {notes.map((note) => {
          const visible = visibleIds.has(note.id);
          return (
            <div key={note.id} className="design-note-slot" hidden={!visible}>
              {note.content}
            </div>
          );
        })}
      </div>
    </>
  );
}
