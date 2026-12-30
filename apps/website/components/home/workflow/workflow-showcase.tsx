"use client";

/**
 * [INPUT]: Uses React, localized DemoData and SiteCatalog showcase copy, usePlayWhenSeen, shared icons, ProductThreadHeader, ProductComposerFrame, CanvasPanel/DevicePanel, and workflow panels.
 * [OUTPUT]: Exports WorkflowShowcase (supporting split accordion and stacked blog tab layout), WorkflowStepStage and WorkflowStepWindow for single-step feature rows, WORKFLOW_STEPS, renderWorkflowStep, stage dimensions, WorkflowStepId, StageScaler, and useReducedMotion.
 * [POS]: Core interactive showcase rendered inside stacked blog articles, All-in-one, and Remote Control feature pages, and shared with WorkflowAtelierShowcase on the homepage.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { MODELS, type AgentId, type DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AgentLogo, D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { ProductComposerFrame } from "../../window/product-composer";
import { ProductThreadHeader } from "../../window/product-window";
import { HandoffElapsed } from "../figures/handoff-figure";
import {
  CanvasPanel,
  DevicePanel,
  type WorkspaceScreenId,
} from "../stories/workspace/build-panels";
import {
  WorkflowDataStack,
  WorkflowDocsPanel,
  WorkflowPrCard,
  WorkflowPrPanel,
  WorkflowReviewPanel,
} from "./workflow-panels";

type ShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

const DWELL_MS = 5000;
export const WORKFLOW_NATURAL_WIDTH = 860;
export const WORKFLOW_NATURAL_HEIGHT = 572;
const NATURAL_WIDTH = WORKFLOW_NATURAL_WIDTH;
const NATURAL_HEIGHT = WORKFLOW_NATURAL_HEIGHT;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => true);
}

export const WORKFLOW_STEPS = [
  { id: "docs", num: "01", agent: "claude", seconds: 132, artifactIcon: D.fileText },
  { id: "canvas", num: "02", agent: "claude", seconds: 185, artifactIcon: D.layoutTemplate },
  { id: "device", num: "03", agent: "codex", seconds: 222, artifactIcon: D.smartphone },
  { id: "review", num: "04", agent: "claude", seconds: 189, artifactIcon: D.shieldCheck },
  { id: "data", num: "05" },
  { id: "pr", num: "06", agent: "codex", seconds: 168 },
] as const;

const STEPS = WORKFLOW_STEPS;

type ChatStep = Extract<(typeof STEPS)[number], { agent: AgentId }>;
export type WorkflowStepId = (typeof STEPS)[number]["id"];

type WorkflowStepWindowOptions = {
  minimalCanvas?: boolean;
  windowClassName?: string;
  canvasSelectedScreen?: WorkspaceScreenId;
  canvasCommentPin?: { screen: WorkspaceScreenId; badge: string };
  chatExtra?: ReactNode;
  deviceScreen?: WorkspaceScreenId;
  deviceTouchEchoLeft?: string;
};

export function renderWorkflowStep(
  step: (typeof STEPS)[number],
  copy: ShowcaseCopy,
  demo: DemoData,
  locale: Locale,
  options?: WorkflowStepWindowOptions,
): ReactNode {
  if (step.id === "data") {
    return <WorkflowDataStack copy={copy.dataPanel} />;
  }

  let panel: ReactNode;
  if (step.id === "docs") {
    panel = <WorkflowDocsPanel copy={copy.docsPanel} />;
  } else if (step.id === "canvas") {
    panel = (
      <CanvasPanel
        demo={demo}
        minimal={options?.minimalCanvas}
        selectedScreen={options?.canvasSelectedScreen}
        commentPin={options?.canvasCommentPin}
      />
    );
  } else if (step.id === "device") {
    panel = (
      <DevicePanel screen={options?.deviceScreen} touchEchoLeft={options?.deviceTouchEchoLeft} />
    );
  } else if (step.id === "review") {
    panel = <WorkflowReviewPanel copy={copy.reviewPanel} />;
  } else {
    panel = <WorkflowPrPanel copy={copy.prPanel} />;
  }

  return (
    <div
      className={
        options?.windowClassName
          ? `window wf-window ${options.windowClassName}`
          : "window wf-window"
      }
    >
      <div className="win-workspace wf-workspace">
        <WorkflowChat
          demo={demo}
          locale={locale}
          step={step}
          copy={copy.steps[step.id]}
          prPanel={step.id === "pr" ? copy.prPanel : undefined}
          chatExtra={options?.chatExtra}
        />
        <div className="ws-panel wf-panel">{panel}</div>
      </div>
    </div>
  );
}

export function WorkflowStepWindow({
  stepId,
  copy,
  demo,
  locale,
  minimalCanvas,
  windowClassName,
  canvasSelectedScreen,
  canvasCommentPin,
  chatExtra,
  deviceScreen,
  deviceTouchEchoLeft,
}: {
  stepId: Exclude<WorkflowStepId, "data">;
  copy: ShowcaseCopy;
  demo: DemoData;
  locale: Locale;
} & WorkflowStepWindowOptions) {
  const step = STEPS.find((candidate) => candidate.id === stepId) ?? STEPS[0];
  return renderWorkflowStep(step, copy, demo, locale, {
    minimalCanvas,
    windowClassName,
    canvasSelectedScreen,
    canvasCommentPin,
    chatExtra,
    deviceScreen,
    deviceTouchEchoLeft,
  });
}

export function WorkflowStepStage({
  stepId,
  copy,
  demo,
  locale,
}: {
  stepId: WorkflowStepId;
  copy: ShowcaseCopy;
  demo: DemoData;
  locale: Locale;
}) {
  const step = STEPS.find((candidate) => candidate.id === stepId) ?? STEPS[0];
  return (
    <div
      className="wf-stage"
      data-markdown-ignore="true"
      role="region"
      aria-label={copy.steps[step.id].title}
    >
      <StageScaler>{renderWorkflowStep(step, copy, demo, locale)}</StageScaler>
    </div>
  );
}

function WorkflowChat({
  demo,
  locale,
  step,
  copy,
  prPanel,
  chatExtra,
}: {
  demo: DemoData;
  locale: Locale;
  step: ChatStep;
  copy: ShowcaseCopy["steps"][ChatStep["id"]];
  prPanel?: ShowcaseCopy["prPanel"];
  chatExtra?: ReactNode;
}) {
  const { chrome } = demo.copy;
  const [beforeDuration, afterDuration] = chrome.workedFor.split("{duration}");
  const artifactTitle = "artifact" in copy ? copy.artifact : null;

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
      <div className={prPanel ? "chat wf-chat-body wf-chat-body--pr" : "chat wf-chat-body"}>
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
        {"artifactIcon" in step && artifactTitle ? (
          <div className="transcript-artifact wf-chat-artifact">
            <Stroke d={step.artifactIcon} size={14} width={1.8} />
            <span>{artifactTitle}</span>
            <Stroke d={D.arrowUpRight} size={13} width={1.8} />
          </div>
        ) : null}
        <div className="reply">
          <p>{copy.reply}</p>
        </div>
        {chatExtra}
        {prPanel ? <WorkflowPrCard copy={prPanel} /> : null}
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

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function StageScaler({
  children,
  naturalHeight = NATURAL_HEIGHT,
  boxClassName,
}: {
  children: ReactNode;
  naturalHeight?: number;
  boxClassName?: string;
}) {
  const fit = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronously computes the stage zoom before first paint so scene switches never flash or jump.
  useIsomorphicLayoutEffect(() => {
    const node = fit.current;
    if (!node) return;
    const apply = (width: number) => {
      if (width <= 0) return;
      node.style.setProperty("--wf-zoom", String(Math.min(1, width / NATURAL_WIDTH)));
    };
    apply(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      apply(entry.contentBoxSize[0]?.inlineSize ?? node.clientWidth);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="wf-fit" ref={fit}>
      <div
        className={boxClassName ? `wf-canvas-box ${boxClassName}` : "wf-canvas-box"}
        style={{ width: `${NATURAL_WIDTH}px`, height: `${naturalHeight}px` }}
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
  layout = "split",
}: {
  copy: ShowcaseCopy;
  demo: DemoData;
  locale: Locale;
  layout?: "split" | "stacked";
}) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useReducedMotion();
  const [active, setActive] = useState(0);
  const [autoStopped, setAutoStopped] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const stageId = useId();
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const running = play && !autoStopped && !reducedMotion && !focusPaused;

  useEffect(() => {
    if (!running) return;
    timer.current = setInterval(() => {
      setActive((current) => (current + 1) % STEPS.length);
    }, DWELL_MS);
    return () => clearInterval(timer.current);
  }, [running]);

  const pick = (index: number) => {
    clearInterval(timer.current);
    setAutoStopped(true);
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

  const currentStep = STEPS[active];
  const currentMeta = copy.steps[currentStep.id];
  const rightStage = renderWorkflowStep(currentStep, copy, demo, locale);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % STEPS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + STEPS.length) % STEPS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STEPS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    pick(nextIndex);
    tabRefs.current[nextIndex]?.focus();
  };

  if (layout === "stacked") {
    const activeTabId = `${stageId}-tab-${currentStep.id}`;
    return (
      <div className="wf-stacked" ref={frame} onFocus={handleFocus} onBlur={handleBlur}>
        <div className="wf-tabs" role="tablist" aria-label={copy.ariaLabel}>
          {STEPS.map((step, index) => {
            const isActive = index === active;
            const stepCopy = copy.steps[step.id];
            return (
              <button
                key={step.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                id={`${stageId}-tab-${step.id}`}
                type="button"
                role="tab"
                className="wf-tab"
                aria-selected={isActive}
                aria-controls={stageId}
                tabIndex={isActive ? 0 : -1}
                data-active={isActive || undefined}
                onClick={() => pick(index)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <span className="wf-num">{step.num}</span>
                <span className="wf-tab-title">{stepCopy.title}</span>
                {isActive ? (
                  <span className="wf-tab-progress" aria-hidden="true">
                    <span
                      key={`${active}-${running}`}
                      className="wf-progress-bar"
                      data-running={running ? "on" : "off"}
                    />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div
          className="wf-stage wf-stage--stacked"
          data-markdown-ignore="true"
          id={stageId}
          role="tabpanel"
          aria-labelledby={activeTabId}
        >
          <StageScaler>{rightStage}</StageScaler>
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
      </div>

      <div
        className="wf-stage"
        data-markdown-ignore="true"
        id={stageId}
        role="region"
        aria-label={currentMeta.title}
      >
        <StageScaler>{rightStage}</StageScaler>
      </div>
    </div>
  );
}
