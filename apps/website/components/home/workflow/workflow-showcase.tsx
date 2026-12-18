"use client";

/**
 * [INPUT]: Uses React, localized DemoData and SiteCatalog showcase copy, usePlayWhenSeen, shared icons, ProductThreadHeader, ProductComposerFrame, CanvasPanel/DevicePanel, and workflow panels.
 * [OUTPUT]: Exports WorkflowShowcase, the split layout with a full-height autoplay 5-step accordion on the left and authentic Bottega product surfaces on the right.
 * [POS]: Core interactive showcase rendered inside WorkflowSection on the homepage.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type ReactNode,
} from "react";
import { MODELS, type AgentId, type DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AgentLogo, D, Glyph, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { ProductComposerFrame } from "../../window/product-composer";
import { ProductThreadHeader } from "../../window/product-window";
import { HandoffElapsed } from "../figures/handoff-figure";
import { CanvasPanel, DevicePanel } from "../stories/workspace/build-panels";
import { WorkflowDataStack, WorkflowDocsPanel, WorkflowReviewPanel } from "./workflow-panels";

type ShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

const DWELL_MS = 5000;
const NATURAL_WIDTH = 860;
const NATURAL_HEIGHT = 572;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

const STEPS = [
  { id: "docs", num: "01", agent: "claude", seconds: 132, artifactIcon: D.fileText },
  { id: "canvas", num: "02", agent: "claude", seconds: 185, artifactIcon: D.layoutTemplate },
  { id: "device", num: "03", agent: "codex", seconds: 222, artifactIcon: D.smartphone },
  { id: "review", num: "04", agent: "claude", seconds: 189, artifactIcon: D.shieldCheck },
  { id: "data", num: "05" },
] as const;

type ChatStep = Extract<(typeof STEPS)[number], { agent: AgentId }>;

function WorkflowChat({
  demo,
  locale,
  step,
  copy,
}: {
  demo: DemoData;
  locale: Locale;
  step: ChatStep;
  copy: ShowcaseCopy["steps"][ChatStep["id"]];
}) {
  const { chrome } = demo.copy;
  const [beforeDuration, afterDuration] = chrome.workedFor.split("{duration}");

  return (
    <div className="win-main wf-chat" aria-hidden="true">
      <ProductThreadHeader
        title={copy.chatTitle}
        leading={
          <span className="ws-traffic wf-traffic">
            <i style={{ background: "#FF5F57" }} />
            <i style={{ background: "#FEBC2E" }} />
            <i style={{ background: "#28C840" }} />
          </span>
        }
        actions={
          <span className="icon-slot">
            <Stroke d={D.panelRight} size={15} width={1.6} />
          </span>
        }
      />
      <div className="chat wf-chat-body">
        <div className="bubble">{copy.ask}</div>
        <div className="turn">
          <span className="worked">
            <span>
              {beforeDuration}
              <HandoffElapsed seconds={step.seconds} locale={locale} />
              {afterDuration}
            </span>
            <span className="worked-caret on">
              <Stroke d={D.chevronRight} size={13} width={1.9} />
            </span>
          </span>
          <div className="turn-parts wf-chat-traces">
            <span>{copy.trace1}</span>
            <span>{copy.trace2}</span>
          </div>
        </div>
        <div className="transcript-artifact wf-chat-artifact">
          <Stroke d={step.artifactIcon} size={14} width={1.8} />
          <span>{copy.artifact}</span>
          <Stroke d={D.arrowUpRight} size={13} width={1.8} />
        </div>
        <div className="reply">
          <p>{copy.reply}</p>
        </div>
      </div>
      <ProductComposerFrame
        placeholder={chrome.askAnything}
        leading={
          <span className="tool-round wf-composer-shield" aria-hidden="true">
            <Stroke d={D.shieldCheck} size={15} width={1.8} />
          </span>
        }
      >
        <span className="tool wf-composer-model">
          <AgentLogo backend={step.agent} size={14} />
          <span className="tool-name">{MODELS[step.agent][0].name}</span>
        </span>
      </ProductComposerFrame>
    </div>
  );
}

function StageScaler({ children }: { children: ReactNode }) {
  const fit = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Scales the fixed-proportion product stage cleanly to any container width.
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
        className="wf-canvas-box"
        style={{ width: `${NATURAL_WIDTH}px`, height: `${NATURAL_HEIGHT}px` }}
      >
        {children}
      </div>
    </div>
  );
}

export function WorkflowShowcase({
  copy,
  demo,
  locale,
}: {
  copy: ShowcaseCopy;
  demo: DemoData;
  locale: Locale;
}) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => true);
  const [active, setActive] = useState(0);
  const [autoOverride, setAutoOverride] = useState<boolean | null>(null);
  const [focusPaused, setFocusPaused] = useState(false);
  const [reviewTheme, setReviewTheme] = useState<"light" | "dark">("light");
  const [branchOpen, setBranchOpen] = useState(false);
  const stageId = useId();
  const branchesId = useId();
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);

  const auto = autoOverride ?? !reducedMotion;
  const running = play && auto && !focusPaused;

  useEffect(() => {
    if (!running) return;
    timer.current = setInterval(() => {
      setActive((current) => (current + 1) % STEPS.length);
    }, DWELL_MS);
    return () => clearInterval(timer.current);
  }, [running]);

  const pick = (index: number) => {
    clearInterval(timer.current);
    setAutoOverride(false);
    setActive(index);
  };

  const pauseAuto = () => {
    clearInterval(timer.current);
    setAutoOverride(false);
  };

  const toggleAuto = () => {
    clearInterval(timer.current);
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

  const pickReviewTheme = (next: "light" | "dark") => {
    pauseAuto();
    setReviewTheme(next);
  };

  const toggleBranches = () => {
    pauseAuto();
    setBranchOpen((open) => !open);
  };

  const currentStep = STEPS[active];
  const currentMeta = copy.steps[currentStep.id];
  const counter = `${currentStep.num} / 0${STEPS.length}`;

  let rightStage: ReactNode;
  if (currentStep.id === "data") {
    rightStage = <WorkflowDataStack copy={copy.dataPanel} />;
  } else {
    let panel: ReactNode;
    if (currentStep.id === "docs") {
      panel = <WorkflowDocsPanel copy={copy.docsPanel} />;
    } else if (currentStep.id === "canvas") {
      panel = <CanvasPanel demo={demo} />;
    } else if (currentStep.id === "device") {
      panel = <DevicePanel />;
    } else {
      panel = (
        <WorkflowReviewPanel
          copy={copy.reviewPanel}
          canvasTheme={reviewTheme}
          branchOpen={branchOpen}
          branchesId={branchesId}
        />
      );
    }

    rightStage = (
      <div className="window wf-window">
        <div className="win-workspace wf-workspace">
          <WorkflowChat
            demo={demo}
            locale={locale}
            step={currentStep}
            copy={copy.steps[currentStep.id]}
          />
          <div className="ws-panel wf-panel">{panel}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="wf-split" ref={frame} onFocus={handleFocus} onBlur={handleBlur}>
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
                      <p className="wf-desc">{stepCopy.description}</p>
                    </div>
                    <div className="wf-progress" aria-hidden="true">
                      <span
                        key={`${active}-${running}`}
                        className="wf-progress-bar"
                        data-running={running ? "on" : "off"}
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

      <div className="wf-stage" id={stageId} role="region" aria-label={currentMeta.title}>
        <StageScaler>{rightStage}</StageScaler>
        <div className="wf-stage-controls-slot">
          {currentStep.id === "review" ? (
            <div className="wf-stage-controls">
              <div className="wf-stage-group" role="group" aria-label={copy.reviewPanel.subtitle}>
                <button
                  type="button"
                  className="wf-stage-btn"
                  aria-pressed={reviewTheme === "light"}
                  onClick={() => pickReviewTheme("light")}
                >
                  <Stroke d={D.sun} size={14} width={2} />
                  <span>{copy.reviewPanel.lightLabel}</span>
                </button>
                <button
                  type="button"
                  className="wf-stage-btn"
                  aria-pressed={reviewTheme === "dark"}
                  onClick={() => pickReviewTheme("dark")}
                >
                  <Glyph d={D.moon} size={13} />
                  <span>{copy.reviewPanel.darkLabel}</span>
                </button>
              </div>
              <button
                type="button"
                className="wf-stage-btn wf-stage-branch-btn"
                aria-expanded={branchOpen}
                aria-controls={branchOpen ? branchesId : undefined}
                aria-label={branchOpen ? copy.reviewPanel.closeBranches : undefined}
                onClick={toggleBranches}
              >
                <span>{copy.reviewPanel.branchesButton}</span>
                <span className="wf-ujr-branch-caret" data-open={branchOpen || undefined}>
                  <Stroke d={D.chevronRight} size={12} width={2} />
                </span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
