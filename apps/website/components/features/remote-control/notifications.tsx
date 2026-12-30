/**
 * [INPUT]: Localized remote-control copy, MacBook chrome labels, and the server-rendered Studio Display workstation.
 * [OUTPUT]: The A1 Away section pairing an interactive task queue with a live Mac-to-iPhone completion animation routed along a bottom signal arc.
 * [POS]: The second section of the Remote Control feature, sitting directly above the M3 Obsidian privacy vault.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "../../home/workflow/workflow-showcase";
import type { Chrome, RemoteCopy } from "./presentation";

const sequence = [
  ["work", 2400],
  ["complete", 290],
  ["move", 1080],
  ["received", 1200],
] as const;
type Phase = (typeof sequence)[number][0] | "still";

// Three featured localized tasks from copy.tasks: Growth review, Launch notes, Onboarding.
const QUEUE_INDICES = [5, 0, 1] as const;

export function Notifications({
  copy,
  chrome,
  children,
}: {
  copy: RemoteCopy;
  chrome: Chrome;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const visibleRef = useRef(false);
  const stepRef = useRef(0);
  const [{ step, phase }, setState] = useState<{ step: number; phase: Phase }>({
    step: 0,
    phase: "still",
  });

  const runFrom = useCallback(
    (startStep: number, startPhaseIndex: number) => {
      window.clearTimeout(timerRef.current);
      if (reduced) {
        stepRef.current = startStep;
        setState({ step: startStep, phase: "still" });
        return;
      }
      stepRef.current = startStep;
      function advance(index: number) {
        const [nextPhase, delay] = sequence[index];
        setState({ step: stepRef.current, phase: nextPhase });
        timerRef.current = window.setTimeout(() => {
          if (index === sequence.length - 1) stepRef.current = (stepRef.current + 1) % 6;
          advance((index + 1) % sequence.length);
        }, delay);
      }
      advance(startPhaseIndex);
    },
    [reduced],
  );

  useEffect(() => {
    const node = ref.current;
    if (!node || reduced) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visibleRef.current = entry.intersectionRatio >= 0.22;
        window.clearTimeout(timerRef.current);
        if (visibleRef.current) {
          runFrom(stepRef.current, 0);
        } else {
          setState({ step: stepRef.current, phase: "still" });
        }
      },
      { threshold: 0.22 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(timerRef.current);
    };
  }, [reduced, runFrom]);

  const featured = QUEUE_INDICES.map((idx) => copy.tasks[idx] ?? copy.tasks[0]);
  // Six-slot ring buffer of the 3 featured tasks so iOS stack transitions never jump DOM keys.
  const ring = [...featured, ...featured];

  const effectivePhase: Phase = reduced ? "still" : phase;
  const last = effectivePhase === "received" || effectivePhase === "still" ? step : (step + 5) % 6;
  const activeSlot = step % 3;
  const completedSlot = last % 3;
  const minutes = 374 + (last % 3);
  const time = `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")}`;

  const pickSlot = (slot: number) => {
    // Advance to the nearest ring index matching this featured slot so the new notification slides in smoothly.
    const nextStep = ((last + 1) % 3 === slot ? last + 1 : slot + (last >= 3 ? 0 : 3)) % 6;
    if (reduced) {
      stepRef.current = nextStep;
      setState({ step: nextStep, phase: "still" });
      return;
    }
    runFrom(nextStep, 0);
  };

  const triggerNext = () => {
    const nextStep = (last + 1) % 6;
    if (reduced) {
      stepRef.current = nextStep;
      setState({ step: nextStep, phase: "still" });
      return;
    }
    runFrom(nextStep, 2);
  };

  const doneSubtitle = `${chrome.done} · ${chrome.device}`;
  const workingSubtitle = `${chrome.working} · ${chrome.device}`;

  return (
    <section className="ride" id="away" aria-labelledby="away-title" ref={ref}>
      <div className="words">
        <h2 className="headline" id="away-title">
          <span>{copy.away[0]}</span>
          <span className="line">{copy.away[1]}</span>
        </h2>
        <p className="lead">{copy.awayCopy}</p>

        <div className="away-queue" role="group" aria-label={copy.away.join(" ")}>
          {featured.map((name, slot) => {
            const isActive =
              slot ===
              (effectivePhase === "work" ||
              effectivePhase === "complete" ||
              effectivePhase === "move"
                ? activeSlot
                : completedSlot);
            const isWorking =
              isActive &&
              (effectivePhase === "work" ||
                effectivePhase === "complete" ||
                effectivePhase === "move");
            const age = (completedSlot - slot + 3) % 3;
            const timeLabel = age === 0 ? chrome.ageNow : copy.ago.replace("{count}", String(age));
            return (
              <button
                type="button"
                key={name}
                className="away-task"
                data-active={isActive || undefined}
                data-working={isWorking || undefined}
                aria-pressed={isActive}
                onClick={() => pickSlot(slot)}
              >
                <span className="away-task-top">
                  <span className="away-task-title">
                    <i className="away-task-dot" aria-hidden="true" />
                    <span>{name}</span>
                  </span>
                  {isWorking ? (
                    <span className="away-task-live" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    <span className="away-task-time">{timeLabel}</span>
                  )}
                </span>
                <span className="away-task-sub">{isWorking ? workingSubtitle : doneSubtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="picture" aria-hidden="true">
        <div className="away-halo" />
        <div className="picture-inner">
          <div className="stage" data-phase={effectivePhase} data-row={activeSlot + 1}>
            {children}
            <div className="receiver">
              <div className="inset">
                <div className="ride-top">
                  <span className="ride-clock">{time}</span>
                  <i className="ride-island">
                    <b />
                  </i>
                  <svg viewBox="0 0 46 13" width="43" height="12" fill="currentColor">
                    <path d="M1 10V8h2v2zm3 0V6h2v4zm3 0V4h2v6zm3 0V2.5h2V10zM15 5Q21 0 27 5L26 6.2Q21 2 16 6.2ZM17 7Q21 3.5 25 7L24 8Q21 5.8 18 8ZM19.5 9Q21 7.5 22.5 9L21 10.7Z"></path>
                    <rect
                      x="30"
                      y="3"
                      width="13.5"
                      height="7.5"
                      rx="2"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth=".7"
                    ></rect>
                    <rect x="31.4" y="4.4" width="10.5" height="4.7" rx=".8"></rect>
                    <rect x="44.4" y="5.5" width="1" height="2.4" rx=".5"></rect>
                  </svg>
                </div>
                <div className="on-train">
                  <svg viewBox="866 0 574 1088" preserveAspectRatio="xMidYMin slice" fill="none">
                    <use href="#railway-view" />
                  </svg>
                </div>
                <div className="lock-time">
                  <span>{copy.date}</span>
                  <b>{time}</b>
                </div>
                <div className="lock-controls">
                  <span className="lock-btn">
                    <svg
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M6 2.5h4l-.6 3.5v7a1 1 0 0 1-1 1h-.8a1 1 0 0 1-1-1V6L6 2.5Z" />
                      <path d="M8 7.5v1.2" />
                    </svg>
                  </span>
                  <span className="lock-btn">
                    <svg
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h1.2l.8-1.2h4l.8 1.2H12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5v-6Z" />
                      <circle cx="8" cy="8.5" r="2.1" />
                    </svg>
                  </span>
                </div>
                <div className="home-line" />
              </div>
              <div className="notifications" onClick={triggerNext}>
                {ring
                  .map((name, i) => {
                    const age = (last - i + ring.length) % ring.length;
                    const level = age === ring.length - 1 ? "next" : age > 2 ? "out" : age;
                    return (
                      <div className="message" data-place={level} key={`${i}-${name}`}>
                        <Image src="/app-icon.png" width={36} height={36} alt="" />
                        <div>
                          <b>{name}</b>
                          <span>{doneSubtitle}</span>
                        </div>
                        <small>
                          {age > 0 ? copy.ago.replace("{count}", String(age)) : chrome.ageNow}
                        </small>
                      </div>
                    );
                  })
                  .reverse()}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
