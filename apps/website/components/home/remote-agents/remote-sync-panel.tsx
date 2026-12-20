"use client";

/**
 * [INPUT]: Uses React state/timers, next/image, DemoData, localized SiteCatalog agents and workflow showcase copy, shared icons, StageScaler, and WorkflowStepWindow.
 * [OUTPUT]: Exports REMOTE_SYNC_CYCLE_MS, RemoteSyncAct, and RemoteSyncPanel (animated 2-act desktop+mobile sync reel with unscaled touch-friendly act switcher).
 * [POS]: Step 02 visual panel rendered inside RemoteAgentsShowcase in components/home/remote-agents/remote-agents-showcase.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../icons";
import type { WorkspaceScreenId } from "../stories/workspace/build-panels";
import { StageScaler, WorkflowStepWindow } from "../workflow/workflow-showcase";

type RemoteSyncCopy = SiteCatalog["home"]["agents"]["showcase"]["syncPanel"];
type WorkflowShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

export type RemoteSyncAct = "canvas" | "device";

type SyncPhase =
  | "c-view"
  | "c-tap"
  | "c-switch"
  | "c-comment"
  | "d-view"
  | "d-tap"
  | "d-sync"
  | "d-saved-tap"
  | "d-saved";

const PHASE_SCHEDULE: readonly (readonly [SyncPhase, number])[] = [
  ["c-view", 1200],
  ["c-tap", 750],
  ["c-switch", 1050],
  ["c-comment", 2600],
  ["d-view", 1200],
  ["d-tap", 800],
  ["d-sync", 1400],
  ["d-saved-tap", 750],
  ["d-saved", 1450],
];

export const REMOTE_SYNC_CYCLE_MS = PHASE_SCHEDULE.reduce((sum, [, ms]) => sum + ms, 0);

const CANVAS_TITLE = "Weekend Atlas";
const DEVICE_TITLE = "iPhone 18 Pro";
const SYNC_STAGE_NATURAL_HEIGHT = 476;

function actForPhase(phase: SyncPhase): RemoteSyncAct {
  return phase.startsWith("c-") ? "canvas" : "device";
}

export function RemoteSyncPanel({
  copy,
  workflowCopy,
  demo,
  locale,
  play,
  reducedMotion,
  loop,
  onInteract,
  onActChange,
}: {
  copy: RemoteSyncCopy;
  workflowCopy: WorkflowShowcaseCopy;
  demo: DemoData;
  locale: Locale;
  play: boolean;
  reducedMotion: boolean;
  loop: boolean;
  onInteract?: () => void;
  onActChange?: (act: RemoteSyncAct) => void;
}) {
  const [phase, setPhase] = useState<SyncPhase>("c-view");
  const [reducedAct, setReducedAct] = useState<RemoteSyncAct>("canvas");
  const phaseRef = useRef<SyncPhase>("c-view");
  const loopRef = useRef(loop);
  const cycleEndedRef = useRef(false);
  const startFromRef = useRef<((startPhase: SyncPhase) => void) | null>(null);

  useEffect(() => {
    loopRef.current = loop;
    if (loop && cycleEndedRef.current) {
      cycleEndedRef.current = false;
      startFromRef.current?.("c-view");
    }
  }, [loop]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Drives the 2-act Canvas + Device mobile sync animation while the stage is visible.
  useEffect(() => {
    if (!play || reducedMotion) return;

    let cancelled = false;
    let timers: number[] = [];

    const clearTimers = () => {
      for (const id of timers) window.clearTimeout(id);
      timers = [];
    };

    const runFrom = (startPhase: SyncPhase) => {
      if (cancelled) return;
      cycleEndedRef.current = false;
      clearTimers();

      const startIndex = Math.max(
        0,
        PHASE_SCHEDULE.findIndex(([candidate]) => candidate === startPhase),
      );
      let offset = 0;

      for (let i = startIndex; i < PHASE_SCHEDULE.length; i++) {
        const entry = PHASE_SCHEDULE[i];
        if (!entry) continue;
        const [nextPhase, duration] = entry;
        const phaseAt = offset;
        timers.push(
          window.setTimeout(() => {
            if (!cancelled) {
              phaseRef.current = nextPhase;
              setPhase(nextPhase);
            }
          }, phaseAt),
        );
        offset += duration;
      }

      timers.push(
        window.setTimeout(() => {
          if (cancelled) return;
          if (loopRef.current) {
            runFrom("c-view");
          } else {
            cycleEndedRef.current = true;
          }
        }, offset),
      );
    };

    startFromRef.current = runFrom;
    runFrom(phaseRef.current);

    return () => {
      cancelled = true;
      cycleEndedRef.current = false;
      startFromRef.current = null;
      clearTimers();
    };
  }, [play, reducedMotion]);

  const currentPhase: SyncPhase = reducedMotion
    ? reducedAct === "canvas"
      ? "c-comment"
      : "d-sync"
    : phase;
  const currentAct = actForPhase(currentPhase);

  useEffect(() => {
    onActChange?.(currentAct);
  }, [currentAct, onActChange]);

  const jumpToAct = (target: RemoteSyncAct) => {
    onInteract?.();
    if (reducedMotion) {
      setReducedAct(target);
      return;
    }
    const startPhase: SyncPhase = target === "canvas" ? "c-view" : "d-view";
    phaseRef.current = startPhase;
    setPhase(startPhase);
    startFromRef.current?.(startPhase);
  };

  const isCanvas = currentAct === "canvas";
  const canvasIsSaved = currentPhase === "c-switch" || currentPhase === "c-comment";
  const canvasSelectedScreen: WorkspaceScreenId = canvasIsSaved ? "saved" : "trail";
  const canvasShowTap = currentPhase === "c-tap";
  const canvasShowComment = currentPhase === "c-comment";

  let deviceScreen: WorkspaceScreenId = "explore";
  if (currentPhase === "d-sync" || currentPhase === "d-saved-tap") {
    deviceScreen = "trail";
  } else if (currentPhase === "d-saved") {
    deviceScreen = "saved";
  }
  const deviceShowPhoneTap = currentPhase === "d-tap" || currentPhase === "d-saved-tap";
  const deviceTapLeft = currentPhase === "d-saved-tap" ? "63%" : "38%";
  const deviceTouchEchoLeft =
    currentPhase === "d-sync" ? "38%" : currentPhase === "d-saved" ? "63%" : undefined;

  const pktLeftActive =
    currentPhase === "c-tap" ||
    currentPhase === "c-comment" ||
    currentPhase === "d-tap" ||
    currentPhase === "d-saved-tap";
  const pktRightActive =
    currentPhase === "c-switch" || currentPhase === "d-sync" || currentPhase === "d-saved";

  const pcChatComment = canvasShowComment ? (
    <div className="ra-sync-pc-note">
      <div className="ra-sync-pc-note-head">
        <span className="ra-sync-pin-dot">1</span>
        <span className="ra-sync-pc-note-label">{copy.pcCommentSource}</span>
      </div>
      <p className="ra-sync-pc-note-body">{copy.commentText}</p>
    </div>
  ) : null;

  return (
    <div className="ra-sync" data-act={currentAct} data-phase={currentPhase}>
      <StageScaler naturalHeight={SYNC_STAGE_NATURAL_HEIGHT} boxClassName="ra-canvas-box">
        <div className="ra-sync-stage" aria-hidden="true">
          {isCanvas ? (
            <WorkflowStepWindow
              stepId="canvas"
              copy={workflowCopy}
              demo={demo}
              locale={locale}
              minimalCanvas
              windowClassName="ra-sync-win"
              canvasSelectedScreen={canvasSelectedScreen}
              canvasCommentPin={canvasShowComment ? { screen: "saved", badge: "1" } : undefined}
              chatExtra={pcChatComment}
            />
          ) : (
            <WorkflowStepWindow
              stepId="device"
              copy={workflowCopy}
              demo={demo}
              locale={locale}
              windowClassName="ra-sync-win"
              deviceScreen={deviceScreen}
              deviceTouchEchoLeft={deviceTouchEchoLeft}
            />
          )}

          <div className="ra-sync-conduit">
            <svg className="ra-sync-conduit-svg" viewBox="0 0 52 34" fill="none">
              <line
                x1="3"
                y1="10"
                x2="45"
                y2="10"
                className="ra-sync-line ra-sync-line--pc"
                strokeWidth="1.6"
                strokeDasharray="3.5 3.5"
              />
              <polyline
                points="42 6 47 10 42 14"
                className="ra-sync-head ra-sync-head--pc"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {pktRightActive ? (
                <g key={`right-${currentPhase}`} className="ra-sync-pkt ra-sync-pkt--right">
                  <circle cx="7" cy="10" r="6" className="ra-sync-pkt-halo" />
                  <circle cx="7" cy="10" r="3" className="ra-sync-pkt-core" />
                </g>
              ) : null}

              <line
                x1="49"
                y1="24"
                x2="7"
                y2="24"
                className="ra-sync-line ra-sync-line--phone"
                strokeWidth="1.6"
                strokeDasharray="3.5 3.5"
              />
              <polyline
                points="10 20 5 24 10 28"
                className="ra-sync-head ra-sync-head--phone"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {pktLeftActive ? (
                <g key={`left-${currentPhase}`} className="ra-sync-pkt ra-sync-pkt--left">
                  <circle cx="45" cy="24" r="6" className="ra-sync-pkt-halo" />
                  <circle cx="45" cy="24" r="3" className="ra-sync-pkt-core" />
                </g>
              ) : null}
            </svg>
          </div>

          <div className="ra-sync-phone">
            <div className="ra-sync-phone-screen">
              {isCanvas ? (
                <div className="ra-sync-mob-canvas-wrap">
                  <div className="ra-sync-mob-head">
                    <span className="ra-sync-mob-circle">
                      <Stroke d={D.chevronLeft} size={12.5} width={2.1} />
                    </span>
                    <div className="ra-sync-mob-titles">
                      <span className="ra-sync-mob-title">{CANVAS_TITLE}</span>
                      <span className="ra-sync-mob-sub">
                        {canvasIsSaved ? copy.mobileBoard3 : copy.mobileBoard2}
                      </span>
                    </div>
                    <span className="ra-sync-mob-circle">
                      <Stroke d={D.play} size={11} width={1.9} />
                    </span>
                  </div>

                  <div className="ra-sync-mob-canvas">
                    <figure className="ra-sync-mob-board">
                      <figcaption>{canvasIsSaved ? "Saved" : "Trail"}</figcaption>
                      <Image
                        src={`/app-screens/${canvasSelectedScreen}.webp`}
                        width={402}
                        height={874}
                        alt=""
                      />
                      {canvasShowComment ? (
                        <>
                          <span className="ra-sync-mob-pin">1</span>
                          <div className="ra-sync-mob-note">
                            <div className="ra-sync-mob-note-head">
                              <strong>{copy.commentTitle}</strong>
                              <span>{copy.commentSynced}</span>
                            </div>
                            <p>{copy.commentText}</p>
                          </div>
                        </>
                      ) : null}
                    </figure>

                    <div className="ra-sync-mob-switcher">
                      <span>Explore</span>
                      <span data-active={!canvasIsSaved || undefined}>Trail</span>
                      <span
                        className="ra-sync-mob-switcher-saved"
                        data-active={canvasIsSaved || undefined}
                        data-tapping={canvasShowTap || undefined}
                      >
                        <span>Saved</span>
                        {canvasShowTap ? <span className="ra-sync-tap-ring" /> : null}
                      </span>
                    </div>
                  </div>

                  <div className="ra-sync-home-bar">
                    <span className="ra-sync-home-pill" />
                  </div>
                </div>
              ) : (
                <div className="ra-sync-mob-device-wrap">
                  <div className="ra-sync-mob-device-top">
                    <div className="ra-sync-mob-glass-bar">
                      <span className="ra-sync-mob-close">
                        <Stroke d={D.x} size={10.5} width={2.1} />
                      </span>
                      <span className="ra-sync-mob-device-label">
                        <span className="ra-sync-mob-live-dot" />
                        <span>{DEVICE_TITLE}</span>
                      </span>
                      <span className="ra-sync-mob-top-btn">
                        <Stroke d={D.house} size={11.5} width={1.9} />
                      </span>
                      <span className="ra-sync-mob-top-btn">
                        <Stroke d={D.moreHorizontal} size={11.5} width={2} />
                      </span>
                    </div>
                  </div>

                  <div className="ra-sync-mob-device-stage">
                    <div className="ra-sync-mob-stream">
                      <Image
                        src={`/app-screens/${deviceScreen}.webp`}
                        width={402}
                        height={874}
                        alt=""
                      />
                      {deviceShowPhoneTap ? (
                        <span
                          key={`tap-${currentPhase}`}
                          className="ra-sync-stream-tap"
                          style={{ left: deviceTapLeft }}
                        />
                      ) : null}
                    </div>
                  </div>

                  <div className="ra-sync-home-bar">
                    <span className="ra-sync-home-pill" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </StageScaler>

      <div className="ra-sync-act-pill">
        <button
          type="button"
          className="ra-sync-act-btn"
          aria-pressed={isCanvas}
          onClick={() => jumpToAct("canvas")}
        >
          <span className="ra-sync-act-dot" aria-hidden="true" />
          <span>{copy.canvasTab}</span>
        </button>
        <button
          type="button"
          className="ra-sync-act-btn"
          aria-pressed={!isCanvas}
          onClick={() => jumpToAct("device")}
        >
          <span className="ra-sync-act-dot" aria-hidden="true" />
          <span>{copy.deviceTab}</span>
        </button>
      </div>
    </div>
  );
}
