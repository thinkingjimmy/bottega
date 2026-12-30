"use client";

/**
 * [INPUT]: Uses React, localized DemoData and SiteCatalog workflow copy, usePlayWhenSeen, shared icons, WORKFLOW_STEPS/renderWorkflowStep/useReducedMotion, and WorkflowSlideSketch.
 * [OUTPUT]: Exports WorkflowAtelierShowcase implementing the homepage All-in-one section: two-line display headline with brand-ink underline and interactive W1 Split Workspace Frame widget, lede + CTA row, 6-column index rail, and left-anchored infinite-loop gliding filmstrip with per-slide ink notes.
 * [POS]: Homepage All-in-one section client showcase rendered inside WorkflowSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import {
  WORKFLOW_NATURAL_HEIGHT,
  WORKFLOW_NATURAL_WIDTH,
  WORKFLOW_STEPS,
  renderWorkflowStep,
  useReducedMotion,
  type WorkflowStepId,
} from "./workflow-showcase";
import { WorkflowSlideSketch } from "./workflow-sketches";

type WorkflowCopy = SiteCatalog["home"]["workflow"];

const DWELL_MS = 5000;
const GLIDE_MS = 560;
const STEP_COUNT = WORKFLOW_STEPS.length;
const FIRST_REAL_POS = 2;
const LAST_REAL_POS = FIRST_REAL_POS + STEP_COUNT - 1; // 7
const WRAP_PREV_POS = FIRST_REAL_POS - 1; // 1 (clone of stage 5)
const WRAP_NEXT_POS = LAST_REAL_POS + 1; // 8 (clone of stage 0)

const RAIL_ICONS: Record<WorkflowStepId, string> = {
  docs: D.fileText,
  canvas: D.layoutTemplate,
  device: D.smartphone,
  review: D.shieldCheck,
  data: D.layers,
  pr: D.gitPullRequestArrow,
};

interface TrackSlot {
  readonly pos: number;
  readonly stageIndex: number;
  readonly isClone: boolean;
  readonly key: string;
}

/* 10-slot infinite filmstrip: [clone-4, clone-5, 0..5, clone-0, clone-1] for zero-rewind wrap. */
const TRACK_SLOTS: readonly TrackSlot[] = [
  { pos: 0, stageIndex: 4, isClone: true, key: "clone-prev-data" },
  { pos: 1, stageIndex: 5, isClone: true, key: "clone-prev-pr" },
  ...WORKFLOW_STEPS.map((step, index) => ({
    pos: FIRST_REAL_POS + index,
    stageIndex: index,
    isClone: false,
    key: `real-${step.id}`,
  })),
  { pos: 8, stageIndex: 0, isClone: true, key: "clone-next-docs" },
  { pos: 9, stageIndex: 1, isClone: true, key: "clone-next-canvas" },
];

function splitHighlight(line: string, phrase: string): [string, string, string] {
  const index = line.indexOf(phrase);
  if (index < 0) return [line, "", ""];
  return [line.slice(0, index), phrase, line.slice(index + phrase.length)];
}

export function WorkflowAtelierShowcase({
  copy,
  demo,
  locale,
  cta,
}: {
  copy: WorkflowCopy;
  demo: DemoData;
  locale: Locale;
  cta: ReactNode;
}) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useReducedMotion();
  const [pos, setPos] = useState(FIRST_REAL_POS);
  const [animate, setAnimate] = useState(true);
  const [autoStopped, setAutoStopped] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);

  const stageId = useId();
  const railRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const raf1Ref = useRef<number | undefined>(undefined);
  const raf2Ref = useRef<number | undefined>(undefined);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const touchStartX = useRef<number | null>(null);
  const posRef = useRef(pos);

  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

  const active = (((pos - FIRST_REAL_POS) % STEP_COUNT) + STEP_COUNT) % STEP_COUNT;
  const running = play && !autoStopped && !reducedMotion && !focusPaused;

  const clearPendingMotion = useCallback(() => {
    if (snapTimerRef.current !== undefined) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = undefined;
    }
    if (raf1Ref.current !== undefined) {
      cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = undefined;
    }
    if (raf2Ref.current !== undefined) {
      cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = undefined;
    }
  }, []);

  useEffect(() => clearPendingMotion, [clearPendingMotion]);

  /* Keep the active slide flush with the index rail and proportionally scaled across viewports. */
  useEffect(() => {
    const viewport = viewportRef.current;
    const rail = railRef.current;
    if (!viewport || !rail) return;

    const measure = () => {
      const vpRect = viewport.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      const viewportW = vpRect.width;
      if (viewportW <= 0) return;

      const anchorLeft = Math.max(16, Math.round(railRect.left - vpRect.left));
      let slideW: number;
      let gap: number;
      if (viewportW >= 1000) {
        slideW = Math.min(760, Math.max(640, Math.round(railRect.width * 0.79)));
        gap = 32;
      } else if (viewportW >= 768) {
        slideW = Math.min(720, Math.max(520, Math.round(viewportW - anchorLeft - 120)));
        gap = 24;
      } else {
        slideW = Math.max(280, Math.round(viewportW - 2 * anchorLeft));
        gap = 16;
      }

      const slideH = Math.round((slideW * WORKFLOW_NATURAL_HEIGHT) / WORKFLOW_NATURAL_WIDTH);
      const zoom = slideW / WORKFLOW_NATURAL_WIDTH;

      viewport.style.setProperty("--wfa-anchor", `${anchorLeft}px`);
      viewport.style.setProperty("--wfa-slide-w", `${slideW}px`);
      viewport.style.setProperty("--wfa-slide-h", `${slideH}px`);
      viewport.style.setProperty("--wfa-gap", `${gap}px`);
      viewport.style.setProperty("--wfa-zoom", String(zoom));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(rail);
    return () => observer.disconnect();
  }, []);

  const goToPos = useCallback(
    (targetPos: number) => {
      clearPendingMotion();

      if (reducedMotion) {
        const normalizedStage =
          (((targetPos - FIRST_REAL_POS) % STEP_COUNT) + STEP_COUNT) % STEP_COUNT;
        setAnimate(false);
        setPos(FIRST_REAL_POS + normalizedStage);
        return;
      }

      setAnimate(true);
      setPos(targetPos);

      if (targetPos === WRAP_NEXT_POS) {
        snapTimerRef.current = setTimeout(() => {
          snapTimerRef.current = undefined;
          setAnimate(false);
          setPos(FIRST_REAL_POS);
        }, GLIDE_MS + 24);
      } else if (targetPos === WRAP_PREV_POS) {
        snapTimerRef.current = setTimeout(() => {
          snapTimerRef.current = undefined;
          setAnimate(false);
          setPos(LAST_REAL_POS);
        }, GLIDE_MS + 24);
      }
    },
    [clearPendingMotion, reducedMotion],
  );

  const goStage = useCallback(
    (stageIndex: number) => {
      const targetPos = FIRST_REAL_POS + stageIndex;
      const cur = posRef.current;

      if (reducedMotion) {
        clearPendingMotion();
        setAnimate(false);
        setPos(targetPos);
        return;
      }

      if (cur === WRAP_NEXT_POS) {
        if (stageIndex === 0) return;
        if (stageIndex === 5) {
          goToPos(LAST_REAL_POS);
          return;
        }
        clearPendingMotion();
        setAnimate(false);
        setPos(FIRST_REAL_POS);
        raf1Ref.current = requestAnimationFrame(() => {
          raf2Ref.current = requestAnimationFrame(() => goToPos(targetPos));
        });
        return;
      }

      if (cur === WRAP_PREV_POS) {
        if (stageIndex === 5) return;
        if (stageIndex === 0) {
          goToPos(FIRST_REAL_POS);
          return;
        }
        clearPendingMotion();
        setAnimate(false);
        setPos(LAST_REAL_POS);
        raf1Ref.current = requestAnimationFrame(() => {
          raf2Ref.current = requestAnimationFrame(() => goToPos(targetPos));
        });
        return;
      }

      if (cur === targetPos) return;
      goToPos(targetPos);
    },
    [clearPendingMotion, goToPos, reducedMotion],
  );

  const stepNext = useCallback(
    (fromUser: boolean) => {
      if (fromUser) setAutoStopped(true);
      const cur = posRef.current;
      if (cur === LAST_REAL_POS) {
        goToPos(WRAP_NEXT_POS);
      } else if (cur === WRAP_NEXT_POS) {
        goStage(1);
      } else if (cur === WRAP_PREV_POS) {
        goStage(0);
      } else {
        goToPos(cur + 1);
      }
    },
    [goStage, goToPos],
  );

  const stepPrev = useCallback(
    (fromUser: boolean) => {
      if (fromUser) setAutoStopped(true);
      const cur = posRef.current;
      if (cur === FIRST_REAL_POS) {
        goToPos(WRAP_PREV_POS);
      } else if (cur === WRAP_PREV_POS) {
        goStage(4);
      } else if (cur === WRAP_NEXT_POS) {
        goStage(5);
      } else {
        goToPos(cur - 1);
      }
    },
    [goStage, goToPos],
  );

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      stepNext(false);
    }, DWELL_MS);
    return () => clearInterval(id);
  }, [running, stepNext]);

  useEffect(() => {
    const rail = railRef.current;
    const tab = tabRefs.current[active];
    if (!rail || !tab || rail.scrollWidth <= rail.clientWidth) return;
    const bounds = rail.getBoundingClientRect();
    const { left, right } = tab.getBoundingClientRect();
    const delta = Math.min(0, left - bounds.left) + Math.max(0, right - bounds.right);
    if (delta) rail.scrollBy({ left: delta, behavior: reducedMotion ? "instant" : "smooth" });
  }, [active, reducedMotion]);

  const handleSlideClick = (slot: TrackSlot) => {
    setAutoStopped(true);
    if (slot.pos === posRef.current) return;
    if (slot.pos === WRAP_NEXT_POS) {
      goToPos(WRAP_NEXT_POS);
      return;
    }
    if (slot.pos === WRAP_PREV_POS) {
      goToPos(WRAP_PREV_POS);
      return;
    }
    if (slot.pos === 9) {
      goStage(1);
      return;
    }
    if (slot.pos === 0) {
      goStage(4);
      return;
    }
    goStage(slot.stageIndex);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % STEP_COUNT;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + STEP_COUNT) % STEP_COUNT;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STEP_COUNT - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    setAutoStopped(true);
    if (index === STEP_COUNT - 1 && nextIndex === 0) {
      stepNext(true);
    } else if (index === 0 && nextIndex === STEP_COUNT - 1) {
      stepPrev(true);
    } else {
      goStage(nextIndex);
    }
    tabRefs.current[nextIndex]?.focus({ preventScroll: true });
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const startX = touchStartX.current;
    touchStartX.current = null;
    const endX = event.changedTouches[0]?.clientX;
    if (startX === null || endX === undefined) return;
    const delta = endX - startX;
    if (Math.abs(delta) < 44) return;
    if (delta < 0) stepNext(true);
    else stepPrev(true);
  };

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.matches(":focus-visible")) {
      setFocusPaused(true);
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setFocusPaused(false);
    }
  };

  const [line2Before, highlightWord, line2After] = splitHighlight(
    copy.title[1],
    copy.highlightPhrase,
  );
  const activeStep = WORKFLOW_STEPS[active];
  const vesselPhase =
    activeStep.id === "docs" || activeStep.id === "data"
      ? "plan"
      : activeStep.id === "canvas" || activeStep.id === "device"
        ? "design"
        : "verify";
  const activeStepCopy = copy.showcase.steps[activeStep.id];

  const trackStyle = {
    "--wfa-pos": pos,
  } as CSSProperties;

  return (
    <div className="wfa-root" ref={frame} onFocus={handleFocus} onBlur={handleBlur}>
      <div className="wfa-head">
        <h2 className="wfa-title">
          <span className="wfa-title-line">{copy.title[0]}</span>
          <span className="wfa-title-line">
            {line2Before ? <span>{line2Before}</span> : null}
            {highlightWord ? (
              <span className="wfa-uwrap">
                <span>{highlightWord}</span>
                <svg
                  className="wfa-ustroke"
                  viewBox="0 0 198 18"
                  fill="none"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2 13.8 C 58 5.2, 138 4.8, 196 10.6"
                    stroke="currentColor"
                    strokeWidth="4.4"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            ) : null}
            {line2After ? <span>{line2After}</span> : null}
            <button
              type="button"
              className="wfa-vessel-btn"
              data-phase={vesselPhase}
              data-markdown-ignore="true"
              aria-label={copy.vesselWidgetLabel}
              onClick={() => stepNext(true)}
            >
              <span className="wfa-v-head" aria-hidden="true">
                <i className="wfa-v-dot wfa-v-dot--red" />
                <i className="wfa-v-dot wfa-v-dot--amber" />
                <i className="wfa-v-dot wfa-v-dot--green" />
              </span>
              <span className="wfa-v-body" aria-hidden="true">
                <span className="wfa-v-pane wfa-v-pane--plan">
                  <i className="wfa-v-line wfa-v-line--lead" />
                  <i className="wfa-v-line wfa-v-line--full" />
                  <i className="wfa-v-line wfa-v-line--short" />
                </span>
                <span className="wfa-v-pane wfa-v-pane--design">
                  <i className="wfa-v-bar" />
                  <span className="wfa-v-tiles">
                    <i className="wfa-v-tile" />
                    <i className="wfa-v-tile" />
                  </span>
                </span>
                <span className="wfa-v-pane wfa-v-pane--verify">
                  <svg viewBox="0 0 16 16" fill="none">
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.8"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </span>
            </button>
          </span>
        </h2>

        <div className="wfa-subrow">
          <p className="wfa-lede">{copy.lede}</p>
          <div className="wfa-cta-slot">{cta}</div>
        </div>

        <div className="wfa-rail" ref={railRef} role="tablist" aria-label={copy.showcase.ariaLabel}>
          {WORKFLOW_STEPS.map((step, index) => {
            const isActive = index === active;
            const stepCopy = copy.showcase.steps[step.id];
            return (
              <button
                key={step.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                id={`${stageId}-tab-${step.id}`}
                type="button"
                role="tab"
                className="wfa-rail-btn"
                aria-selected={isActive}
                aria-controls={stageId}
                tabIndex={isActive ? 0 : -1}
                data-active={isActive || undefined}
                onClick={() => {
                  setAutoStopped(true);
                  goStage(index);
                }}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <Stroke d={RAIL_ICONS[step.id]} size={14} width={1.9} />
                <span>{stepCopy.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="wfa-viewport"
        id={stageId}
        role="tabpanel"
        aria-labelledby={`${stageId}-tab-${activeStep.id}`}
        ref={viewportRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="wfa-dots" aria-hidden="true" />
        <div className="wfa-veil wfa-veil--left" aria-hidden="true" />
        <div className="wfa-veil wfa-veil--right" aria-hidden="true" />

        <div
          className="wfa-track"
          style={trackStyle}
          data-animate={animate && !reducedMotion ? "true" : "false"}
        >
          {TRACK_SLOTS.map((slot) => {
            const step = WORKFLOW_STEPS[slot.stageIndex];
            const stepCopy = copy.showcase.steps[step.id];
            const isCurrent = slot.pos === pos;
            const isStack = step.id === "data";
            return (
              <div
                key={slot.key}
                className={isStack ? "wfa-slide wfa-slide--stack" : "wfa-slide"}
                data-active={isCurrent ? "true" : undefined}
                data-clone={slot.isClone ? "true" : undefined}
                aria-hidden={slot.isClone ? "true" : undefined}
                data-markdown-ignore={slot.isClone ? "true" : undefined}
                onClick={() => handleSlideClick(slot)}
              >
                <div
                  className={isStack ? "wfa-slide-stack-frame" : "wfa-slide-frame"}
                  data-markdown-ignore="true"
                >
                  <div className="wfa-stage-canvas">
                    {renderWorkflowStep(step, copy.showcase, demo, locale)}
                  </div>
                </div>

                <WorkflowSlideSketch
                  stepId={step.id}
                  title={stepCopy.title}
                  description={stepCopy.description}
                  isClone={slot.isClone}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="wfa-mobile-note" aria-hidden="true" data-markdown-ignore="true">
        <div className="wfa-note-title">
          <span>{activeStepCopy.title}</span>
          <svg
            className="wfa-note-uline"
            viewBox="0 0 120 8"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M1 5.5 C 34 2.2, 86 2.6, 119 4.8"
              stroke="currentColor"
              strokeOpacity="0.45"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <p className="wfa-note-body">{activeStepCopy.description}</p>
      </div>
    </div>
  );
}
