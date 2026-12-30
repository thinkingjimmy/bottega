"use client";

/**
 * [INPUT]: Uses React, next/link, localizedPath, DemoData, localized SiteCatalog agents/workflow copy, usePlayWhenSeen, shared icons, StageScaler/useReducedMotion, RemoteBridgePanel, RemoteSyncPanel, HandoffReel, and PlanKeycapWall.
 * [OUTPUT]: Exports RemoteAgentsBento implementing the approved Final Bento-C homepage section: unified 12-column Remote Control theater with P2 Sweeping Surface Wash 3-scene autoplay and right-aligned phone across all 3 scenes, above an asymmetric Obsidian 4x4 16-plan keycap card and frameless Multi-Agent HandoffReel card.
 * [POS]: Homepage Remote Control & Agents section client showcase rendered inside AgentsSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { HandoffReel } from "../stories/handoff/handoff-reel";
import { StageScaler, useReducedMotion } from "../workflow/workflow-showcase";
import { PlanKeycapWall } from "./plan-logos";
import { REMOTE_BRIDGE_CYCLE_MS, RemoteBridgePanel } from "./remote-agents-panels";
import { REMOTE_SYNC_CANVAS_MS, REMOTE_SYNC_DEVICE_MS, RemoteSyncPanel } from "./remote-sync-panel";

type RemoteShowcaseCopy = SiteCatalog["home"]["agents"]["showcase"];
type WorkflowShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

const STAGE_NATURAL_HEIGHT = 476;

const REMOTE_SCENES = [
  { id: "approval", icon: D.shieldCheck, dwellMs: REMOTE_BRIDGE_CYCLE_MS },
  { id: "canvas", icon: D.layoutTemplate, dwellMs: REMOTE_SYNC_CANVAS_MS },
  { id: "device", icon: D.smartphone, dwellMs: REMOTE_SYNC_DEVICE_MS },
] as const;

export function RemoteAgentsBento({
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
  const reducedMotion = useReducedMotion();
  const [activeScene, setActiveScene] = useState(0);
  const [autoStopped, setAutoStopped] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const stageId = useId();
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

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

  return (
    <div className="rab-grid" ref={frame}>
      {/* Row 1: Unified 12-Col Remote Control Theater (P2 Sweeping Wash + Consistent Right-Aligned Phone) */}
      <article className="rab-hero" onFocus={handleFocus} onBlur={handleBlur}>
        <div className="rab-hero-left">
          <div className="rab-hero-copy">
            <h3 className="rab-card-title rab-card-title--hero">{copy.bento.remoteTitle}</h3>
            <p className="rab-card-desc rab-card-desc--hero">{copy.bento.remoteDescription}</p>
          </div>

          <div
            className="rab-p2-list"
            role="tablist"
            aria-label={copy.bento.scenesAriaLabel}
            aria-orientation="vertical"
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
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="rab-stage-col"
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
            <p className="rab-card-desc">{copy.bento.plansSubtitle}</p>
          </div>

          <PlanKeycapWall ariaLabel={copy.bento.plansGridLabel} />

          <div className="rab-card-foot">
            <Link
              className="rab-blog-link"
              href={localizedPath(locale, "/blog/why-multiple-ai-subscriptions/")}
            >
              <span>{copy.steps.plans.blogLink}</span>
              <Stroke d={D.arrowRight} size={14} width={1.9} />
            </Link>
          </div>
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
  );
}
