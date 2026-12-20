"use client";

/**
 * [INPUT]: Uses React, next/link, localizedPath, localized DemoData and SiteCatalog agents/workflow showcase copy, usePlayWhenSeen, shared icons, RemoteBridgePanel, RemoteSyncPanel, AgentPlansReel, and HandoffReel.
 * [OUTPUT]: Exports RemoteAgentsShowcase, the 4-step split autoplay accordion covering mobile remote control, live Canvas + Device mobile sync, animated existing Agent subscription switching with a link to /blog/why-multiple-ai-subscriptions/, and multi-Agent handoff.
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
import Link from "next/link";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { HandoffReel } from "../stories/handoff/handoff-reel";
import { AGENT_PLANS_CYCLE_MS, AgentPlansReel } from "./agent-plans-reel";
import { REMOTE_BRIDGE_CYCLE_MS, RemoteBridgePanel } from "./remote-agents-panels";
import { REMOTE_SYNC_CYCLE_MS, RemoteSyncPanel, type RemoteSyncAct } from "./remote-sync-panel";

type RemoteShowcaseCopy = SiteCatalog["home"]["agents"]["showcase"];
type WorkflowShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

const NATURAL_WIDTH = 860;
const NATURAL_HEIGHT = 572;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const STEPS = [
  { id: "remote", num: "01", dwellMs: REMOTE_BRIDGE_CYCLE_MS },
  { id: "sync", num: "02", dwellMs: REMOTE_SYNC_CYCLE_MS },
  { id: "plans", num: "03", dwellMs: AGENT_PLANS_CYCLE_MS },
  { id: "handoff", num: "04", dwellMs: 14000 },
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
  workflowCopy,
  demo,
  locale,
  phoneTime,
}: {
  copy: RemoteShowcaseCopy;
  workflowCopy: WorkflowShowcaseCopy;
  demo: DemoData;
  locale: Locale;
  phoneTime: string;
}) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => true);
  const [active, setActive] = useState(0);
  const [syncAct, setSyncAct] = useState<RemoteSyncAct>("canvas");
  const [autoStopped, setAutoStopped] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const stageId = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const currentStep = STEPS[active];
  const running = play && !autoStopped && !reducedMotion && !focusPaused;

  useEffect(() => {
    if (!running) return;
    timer.current = setTimeout(() => {
      setActive((current) => (current + 1) % STEPS.length);
    }, currentStep.dwellMs);
    return () => clearTimeout(timer.current);
  }, [running, active, currentStep.dwellMs]);

  const pauseAuto = () => {
    clearTimeout(timer.current);
    setAutoStopped(true);
  };

  const pick = (index: number) => {
    pauseAuto();
    setActive(index);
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
  const isBleed = currentStep.id === "handoff" || currentStep.id === "plans";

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
                    <div className="wf-body ra-body">
                      <p className="wf-desc ra-desc">{stepCopy.description}</p>
                      {step.id === "sync" ? (
                        <ul className="ra-sync-hints" aria-hidden="true">
                          <li data-active={syncAct === "canvas" || undefined}>
                            <span className="ra-sync-hint-dot" />
                            <span>{copy.steps.sync.canvasHint}</span>
                          </li>
                          <li data-active={syncAct === "device" || undefined}>
                            <span className="ra-sync-hint-dot" />
                            <span>{copy.steps.sync.deviceHint}</span>
                          </li>
                        </ul>
                      ) : null}
                      {step.id === "plans" ? (
                        <Link
                          className="ra-step-link"
                          href={localizedPath(locale, "/blog/why-multiple-ai-subscriptions/")}
                        >
                          <span>{copy.steps.plans.blogLink}</span>
                          <Stroke d={D.arrowRight} size={14} width={1.8} />
                        </Link>
                      ) : null}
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
      </div>

      <div
        className="wf-stage ra-stage"
        data-bleed={isBleed || undefined}
        data-markdown-ignore="true"
        id={stageId}
        role="region"
        aria-label={currentMeta.title}
      >
        {currentStep.id === "handoff" ? (
          <div className="ra-handoff-wrap">
            <HandoffReel demo={demo} locale={locale} onReplay={pauseAuto} />
          </div>
        ) : currentStep.id === "plans" ? (
          <div className="ra-handoff-wrap">
            <AgentPlansReel
              demo={demo}
              description={copy.plansReelDescription}
              replayLabel={copy.replayPlans}
              reducedMotion={reducedMotion}
              onReplay={pauseAuto}
            />
          </div>
        ) : currentStep.id === "sync" ? (
          <div className="ra-stage-pad">
            <RemoteSyncPanel
              copy={copy.syncPanel}
              workflowCopy={workflowCopy}
              demo={demo}
              locale={locale}
              play={play}
              reducedMotion={reducedMotion}
              loop={!running}
              onInteract={pauseAuto}
              onActChange={setSyncAct}
            />
          </div>
        ) : (
          <div className="ra-stage-pad">
            <StageScaler>
              <RemoteBridgePanel
                copy={copy.bridgePanel}
                demo={demo}
                time={phoneTime}
                play={play}
                reducedMotion={reducedMotion}
                loop={!running}
              />
            </StageScaler>
          </div>
        )}
      </div>
    </div>
  );
}
