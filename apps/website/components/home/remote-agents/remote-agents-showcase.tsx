"use client";

/**
 * [INPUT]: Uses React, localized DemoData and SiteCatalog agents showcase copy, usePlayWhenSeen, shared icons, RemoteBridgePanel, BringYourAgentsPanel, and HandoffReel.
 * [OUTPUT]: Exports RemoteAgentsShowcase, the 3-step split autoplay accordion covering mobile remote control (Option 4A), existing Agent subscriptions, and original multi-Agent handoff.
 * [POS]: Core interactive showcase rendered inside AgentsSection on the homepage, matching WorkflowShowcase's 368px rail axis.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
} from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Glyph, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { HandoffReel } from "../stories/handoff/handoff-reel";
import { BringYourAgentsPanel, RemoteBridgePanel } from "./remote-agents-panels";

type RemoteShowcaseCopy = SiteCatalog["home"]["agents"]["showcase"];

const NATURAL_WIDTH = 860;
const NATURAL_HEIGHT = 572;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const STEPS = [
  { id: "remote", num: "01", dwellMs: 5000 },
  { id: "plans", num: "02", dwellMs: 5000 },
  { id: "handoff", num: "03", dwellMs: 14000 },
] as const;

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function StageScaler({ children }: { children: ReactNode }) {
  const fit = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Scales the fixed-proportion stage cleanly to any container width.
  useEffect(() => {
    const node = fit.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentBoxSize[0]?.inlineSize ?? node.clientWidth;
      if (width <= 0) return;
      const zoom = Math.min(1, width / NATURAL_WIDTH);
      node.style.setProperty("--wf-zoom", String(zoom));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="wf-fit" ref={fit}>
      <div
        className="wf-canvas-box ra-canvas-box"
        style={{ width: `${NATURAL_WIDTH}px`, height: `${NATURAL_HEIGHT}px` }}
      >
        {children}
      </div>
    </div>
  );
}

export function RemoteAgentsShowcase({
  copy,
  demo,
  locale,
  phoneTime,
}: {
  copy: RemoteShowcaseCopy;
  demo: DemoData;
  locale: Locale;
  phoneTime: string;
}) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => true);
  const [active, setActive] = useState(0);
  const [autoOverride, setAutoOverride] = useState<boolean | null>(null);
  const [focusPaused, setFocusPaused] = useState(false);
  const stageId = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const currentStep = STEPS[active];
  const auto = autoOverride ?? !reducedMotion;
  const running = play && auto && !focusPaused;

  useEffect(() => {
    if (!running) return;
    timer.current = setTimeout(() => {
      setActive((current) => (current + 1) % STEPS.length);
    }, currentStep.dwellMs);
    return () => clearTimeout(timer.current);
  }, [running, active, currentStep.dwellMs]);

  const pauseAuto = () => {
    clearTimeout(timer.current);
    setAutoOverride(false);
  };

  const pick = (index: number) => {
    pauseAuto();
    setActive(index);
  };

  const toggleAuto = () => {
    clearTimeout(timer.current);
    const next = !auto;
    setAutoOverride(next);
    if (next) setFocusPaused(false);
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

  const currentMeta = copy.steps[currentStep.id];
  const counter = `${currentStep.num} / 0${STEPS.length}`;
  const isHandoff = currentStep.id === "handoff";

  return (
    <div className="wf-split ra-split" ref={frame} onFocus={handleFocus} onBlur={handleBlur}>
      <div className="wf-rail" aria-label={copy.ariaLabel}>
        <div className="wf-items">
          {STEPS.map((step, index) => {
            const isActive = index === active;
            const stepCopy = copy.steps[step.id];
            return (
              <div className="wf-item" data-active={isActive || undefined} key={step.id}>
                <button
                  type="button"
                  className="wf-trigger"
                  aria-expanded={isActive}
                  aria-controls={isActive ? stageId : undefined}
                  onClick={() => pick(index)}
                >
                  <span className="wf-trigger-main">
                    <span className="wf-num">{step.num}</span>
                    <span className="wf-step-title">{stepCopy.title}</span>
                  </span>
                  <span className="wf-chevron" aria-hidden="true">
                    <Stroke d={isActive ? D.chevronUp : D.chevronDown} size={13} width={2} />
                  </span>
                </button>

                {isActive ? (
                  <>
                    <div className="wf-body">
                      <p className="wf-desc ra-desc">{stepCopy.description}</p>
                    </div>
                    <div className="wf-progress" aria-hidden="true">
                      <span
                        key={`${active}-${running}`}
                        className="wf-progress-bar"
                        data-running={running ? "on" : "off"}
                        style={{ "--wf-dwell-ms": `${step.dwellMs}ms` } as CSSProperties}
                      />
                    </div>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="wf-rail-foot">
          <button type="button" className="wf-auto-btn" aria-pressed={auto} onClick={toggleAuto}>
            <Glyph d={auto ? D.pause : D.play} size={10} />
            <span>{auto ? copy.autoplayPause : copy.autoplayResume}</span>
          </button>
          <span className="wf-counter">{counter}</span>
        </div>
      </div>

      <div
        className="wf-stage ra-stage"
        data-bleed={isHandoff || undefined}
        id={stageId}
        role="region"
        aria-label={currentMeta.title}
      >
        {isHandoff ? (
          <div className="ra-handoff-wrap">
            <HandoffReel demo={demo} locale={locale} onReplay={pauseAuto} />
          </div>
        ) : (
          <div className="ra-stage-pad">
            <StageScaler>
              {currentStep.id === "remote" ? (
                <RemoteBridgePanel copy={copy.bridgePanel} time={phoneTime} />
              ) : (
                <BringYourAgentsPanel copy={copy.hubPanel} />
              )}
            </StageScaler>
          </div>
        )}
      </div>
    </div>
  );
}
