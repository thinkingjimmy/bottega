"use client";

/**
 * [INPUT]: Uses React, next/link, localizedPath, DemoData, localized SiteCatalog agents/workflow copy, usePlayWhenSeen, shared icons, StageScaler/useReducedMotion, RemoteBridgePanel, RemoteSyncPanel, HandoffReel, and PlanBrandMark/PlanKeycapWall.
 * [OUTPUT]: Exports RemoteAgentsBento with the shared section heading and action, remote control tabs, plan grid and handoff reel.
 * [POS]: Homepage Remote Control & Agents section client showcase rendered inside AgentsSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { HandoffReel } from "../stories/handoff/handoff-reel";
import {
  StageScaler,
  WORKFLOW_NATURAL_WIDTH,
  useReducedMotion,
} from "../workflow/workflow-showcase";
import { PlanBrandMark, PlanKeycapWall, type SupportedPlanId } from "./plan-logos";
import { REMOTE_BRIDGE_CYCLE_MS, RemoteBridgePanel } from "./remote-agents-panels";
import { REMOTE_SYNC_CANVAS_MS, REMOTE_SYNC_DEVICE_MS, RemoteSyncPanel } from "./remote-sync-panel";

type AgentsSectionCopy = SiteCatalog["home"]["agents"];
type WorkflowShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

const STAGE_NATURAL_HEIGHT = 476;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const TITLE_AGENTS = [
  { id: "claude", name: "Claude" },
  { id: "codex", name: "Codex" },
  { id: "gemini", name: "Gemini" },
] as const satisfies readonly { readonly id: SupportedPlanId; readonly name: string }[];

const SCENE_PHONE_ICONS = {
  approval: "M3.5 8.5L6.5 11.5L12.5 4.8",
  canvas: "M3 4.5H13V11.5H3Z M8 4.5V11.5",
  device: "M5.5 3H10.5V13H5.5Z M7.5 10.8H8.5",
} as const;

function splitPhrase(line: string, phrase: string): [string, string, string] {
  const index = line.indexOf(phrase);
  if (index < 0) return [line, "", ""];
  return [line.slice(0, index), phrase, line.slice(index + phrase.length)];
}

const REMOTE_SCENES = [
  { id: "approval", icon: D.shieldCheck, dwellMs: REMOTE_BRIDGE_CYCLE_MS },
  { id: "canvas", icon: D.layoutTemplate, dwellMs: REMOTE_SYNC_CANVAS_MS },
  { id: "device", icon: D.smartphone, dwellMs: REMOTE_SYNC_DEVICE_MS },
] as const;

export function RemoteAgentsBento({
  agentsCopy,
  workflowCopy,
  demo,
  locale,
  phoneTime,
  cta,
}: {
  agentsCopy: AgentsSectionCopy;
  workflowCopy: WorkflowShowcaseCopy;
  demo: DemoData;
  locale: Locale;
  phoneTime: string;
  cta: ReactNode;
}) {
  const copy = agentsCopy.showcase;
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useReducedMotion();
  const [activeScene, setActiveScene] = useState(0);
  const [featuredAgent, setFeaturedAgent] = useState<SupportedPlanId>("claude");
  const [autoStopped, setAutoStopped] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const stageId = useId();
  const titleGeminiGradId = useId();
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stageColRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useIsomorphicLayoutEffect(() => {
    const node = stageColRef.current;
    const tabs = tabListRef.current;
    if (!node || !tabs) return;
    const apply = (width: number) => {
      if (width <= 0) return;
      tabs.ariaOrientation =
        getComputedStyle(tabs).flexDirection === "row" ? "horizontal" : "vertical";
      node.style.setProperty("--wf-zoom", String(Math.min(1, width / WORKFLOW_NATURAL_WIDTH)));
    };
    apply(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      apply(entry.contentBoxSize[0]?.inlineSize ?? node.clientWidth);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const currentScene = REMOTE_SCENES[activeScene];
  const running = play && !autoStopped && !reducedMotion && !focusPaused;

  useEffect(() => {
    if (!running) return;
    timerRef.current = setTimeout(() => {
      setActiveScene((current) => (current + 1) % REMOTE_SCENES.length);
    }, currentScene.dwellMs);
    return () => clearTimeout(timerRef.current);
  }, [running, activeScene, currentScene.dwellMs]);

  const pickScene = (index: number) => {
    clearTimeout(timerRef.current);
    setAutoStopped(true);
    setActiveScene(index);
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

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % REMOTE_SCENES.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + REMOTE_SCENES.length) % REMOTE_SCENES.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = REMOTE_SCENES.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    pickScene(nextIndex);
    tabRefs.current[nextIndex]?.focus();
  };

  const activeSceneCopy = copy.bento.scenes[currentScene.id];
  const activeTabId = `${stageId}-tab-${currentScene.id}`;
  const sameAnchorAndHighlight = agentsCopy.phoneAnchor === agentsCopy.highlightPhrase;
  const [l1BeforePhone, l1Phone, l1AfterPhone] = splitPhrase(
    agentsCopy.title[0],
    agentsCopy.phoneAnchor,
  );
  const [l1BeforeHl, l1Hl, l1AfterHl] = sameAnchorAndHighlight
    ? ["", "", ""]
    : splitPhrase(l1AfterPhone, agentsCopy.highlightPhrase);
  const [l2BeforeAgents, l2Agents, l2AfterAgents] = splitPhrase(
    agentsCopy.title[1],
    agentsCopy.agentsAnchor,
  );

  const renderUnderline = (phrase: string) => (
    <span className="rab-uwrap">
      <span>{phrase}</span>
      <svg
        className="rab-ustroke"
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
  );

  const phoneWidget = (
    <button
      type="button"
      className="rab-iphone-btn"
      data-scene={currentScene.id}
      data-markdown-ignore="true"
      aria-label={agentsCopy.phoneWidgetLabel}
      onClick={() => pickScene((activeScene + 1) % REMOTE_SCENES.length)}
    >
      <i className="rab-iphone-side rab-iphone-side--vol1" aria-hidden="true" />
      <i className="rab-iphone-side rab-iphone-side--vol2" aria-hidden="true" />
      <i className="rab-iphone-side rab-iphone-side--pwr" aria-hidden="true" />
      <span className="rab-iphone-screen" aria-hidden="true">
        <i className="rab-iphone-island" />
        <span className="rab-iphone-ui">
          <span className="rab-iphone-row">
            <i className="rab-iphone-dot" />
            <i className="rab-iphone-line" />
          </span>
          <span className="rab-iphone-card">
            <svg viewBox="0 0 16 16" fill="none">
              <path
                d={SCENE_PHONE_ICONS[currentScene.id]}
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="rab-iphone-bar" />
        </span>
        <i className="rab-iphone-home" />
      </span>
    </button>
  );

  return (
    <div ref={frame}>
      <div className="rab-head">
        <h2 className="home-section-title rab-title">
          <span className="rab-title-line">
            {l1BeforePhone ? <span>{l1BeforePhone}</span> : null}
            {sameAnchorAndHighlight ? (
              <span className="rab-phone-keep">
                {l1Phone ? renderUnderline(l1Phone) : null}
                {phoneWidget}
              </span>
            ) : (
              <>
                {l1Phone ? <span>{l1Phone}</span> : null}
                {phoneWidget}
                {l1BeforeHl ? <span>{l1BeforeHl}</span> : null}
                {l1Hl ? renderUnderline(l1Hl) : null}
                {l1AfterHl ? <span>{l1AfterHl}</span> : null}
              </>
            )}
            {sameAnchorAndHighlight && l1AfterPhone.trimStart() ? (
              <>
                {" "}
                <span className="rab-title-sentence">{l1AfterPhone.trimStart()}</span>
              </>
            ) : null}
          </span>
          <span className="rab-title-line">
            {l2BeforeAgents.trimEnd() ? <span>{l2BeforeAgents.trimEnd()}</span> : null}
            <span
              className="rab-agent-row"
              role="group"
              aria-label={agentsCopy.agentsWidgetLabel}
              data-markdown-ignore="true"
            >
              {TITLE_AGENTS.map((agent) => {
                const isSelected = featuredAgent === agent.id;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    className="rab-agent-tile"
                    data-active={isSelected ? "true" : undefined}
                    aria-label={agent.name}
                    aria-pressed={isSelected}
                    onClick={() => setFeaturedAgent(agent.id)}
                  >
                    <PlanBrandMark id={agent.id} size={18} geminiGradId={titleGeminiGradId} />
                  </button>
                );
              })}
            </span>
            {l2Agents ? <span>{l2Agents}</span> : null}
            {l2AfterAgents ? <span>{l2AfterAgents}</span> : null}
          </span>
        </h2>
        <div className="rab-subrow">
          <p className="rab-lede">{agentsCopy.lede}</p>
          {cta}
        </div>
      </div>

      <div className="rab-grid">
        {/* Row 1: Unified 12-Col Remote Control Theater (P2 Sweeping Wash + Consistent Right-Aligned Phone) */}
        <article className="rab-hero" onFocus={handleFocus} onBlur={handleBlur}>
          <div className="rab-hero-left">
            <div className="rab-hero-copy">
              <h3 className="rab-card-title rab-card-title--hero">{copy.bento.remoteTitle}</h3>
              <p className="rab-card-desc rab-card-desc--hero">{copy.bento.remoteDescription}</p>
            </div>

            <div
              ref={tabListRef}
              className="rab-p2-list"
              role="tablist"
              aria-label={copy.bento.scenesAriaLabel}
            >
              {REMOTE_SCENES.map((scene, index) => {
                const isActive = index === activeScene;
                const sceneCopy = copy.bento.scenes[scene.id];
                return (
                  <button
                    key={scene.id}
                    ref={(node) => {
                      tabRefs.current[index] = node;
                    }}
                    id={`${stageId}-tab-${scene.id}`}
                    type="button"
                    role="tab"
                    className="rab-p2-btn"
                    aria-selected={isActive}
                    aria-controls={stageId}
                    tabIndex={isActive ? 0 : -1}
                    data-active={isActive || undefined}
                    onClick={() => pickScene(index)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                  >
                    {isActive && running ? (
                      <span
                        key={`${scene.id}-${running}`}
                        className="rab-p2-wash"
                        style={{ "--rab-dwell-ms": `${scene.dwellMs}ms` } as CSSProperties}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="rab-p2-icon" aria-hidden="true">
                      <Stroke d={scene.icon} size={14} width={1.9} />
                    </span>
                    <span className="rab-p2-text">
                      <span className="rab-p2-title">{sceneCopy.title}</span>
                      <span className="rab-p2-sub">{sceneCopy.description}</span>
                    </span>
                    <span className="rab-p2-title rab-p2-short" data-markdown-ignore="true">
                      {sceneCopy.shortTitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="rab-stage-col"
            ref={stageColRef}
            id={stageId}
            role="tabpanel"
            aria-labelledby={activeTabId}
            aria-label={activeSceneCopy.title}
            data-markdown-ignore="true"
          >
            <div className="rab-stage-inner" key={currentScene.id}>
              {currentScene.id === "approval" ? (
                <StageScaler naturalHeight={STAGE_NATURAL_HEIGHT} boxClassName="ra-canvas-box">
                  <RemoteBridgePanel
                    copy={copy.bridgePanel}
                    demo={demo}
                    time={phoneTime}
                    play={play}
                    reducedMotion={reducedMotion}
                    loop={!running}
                    phoneSide="right"
                  />
                </StageScaler>
              ) : (
                <RemoteSyncPanel
                  copy={copy.syncPanel}
                  workflowCopy={workflowCopy}
                  demo={demo}
                  locale={locale}
                  play={play}
                  reducedMotion={reducedMotion}
                  loop={!running}
                  controlledAct={currentScene.id}
                  hideActPill
                />
              )}
            </div>
          </div>
        </article>

        {/* Row 2: E4 Obsidian 4x4 16-Plan Anchor : Frameless Real Website HandoffReel */}
        <div className="rab-row2">
          <article className="rab-card rab-card--obsidian">
            <div className="rab-card-head">
              <h3 className="rab-card-title">{copy.steps.plans.title}</h3>
              <p className="rab-card-desc">
                {copy.bento.plansSubtitle}
                {locale === "zh-CN" || locale === "ja" ? null : " "}
                <Link
                  className="rab-blog-link"
                  href={localizedPath(locale, "/blog/why-multiple-ai-subscriptions/")}
                >
                  <span className="rab-blog-link-label">{copy.steps.plans.blogLink}</span>
                  <span className="rab-blog-link-arrow" aria-hidden="true">
                    <Stroke d={D.arrowRight} size={13.5} width={1.9} />
                  </span>
                </Link>
              </p>
            </div>

            <PlanKeycapWall ariaLabel={copy.bento.plansGridLabel} activePlan={featuredAgent} />
          </article>

          <article className="rab-card rab-card--handoff">
            <div className="rab-card-head">
              <h3 className="rab-card-title">{copy.steps.handoff.title}</h3>
              <p className="rab-card-desc">{copy.steps.handoff.description}</p>
            </div>

            <div className="rab-handoff-stage" data-markdown-ignore="true">
              <HandoffReel demo={demo} locale={locale} frameless />
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
