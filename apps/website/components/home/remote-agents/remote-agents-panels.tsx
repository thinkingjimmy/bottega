"use client";

/**
 * [INPUT]: Uses React state/timers, MODELS, DemoData, localized SiteCatalog agents showcase copy, shared icons/wordmark, and ProductWindow/ProjectIcon.
 * [OUTPUT]: Exports RemoteBridgePanel (animated real-UI iPhone approval -> Relay -> MacBook Pro auto-run) and BringYourAgentsPanel (real Bottega Desktop composer with pinned Agent/Model Picker).
 * [POS]: Step 01 and Step 02 visual panels rendered inside RemoteAgentsShowcase in components/home/remote-agents/remote-agents-showcase.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import { MODELS, type DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { AgentLogo, BottegaWordmark, D, Stroke } from "../../icons";
import { ProductWindow, ProjectIcon } from "../../window/product-window";

type RemoteShowcaseCopy = SiteCatalog["home"]["agents"]["showcase"];

type BridgePhase = "waiting" | "tap" | "relay" | "running" | "done";

const PHASE_SCHEDULE: readonly (readonly [BridgePhase, number])[] = [
  ["waiting", 1600],
  ["tap", 650],
  ["relay", 720],
  ["running", 2600],
  ["done", 3000],
];

export const REMOTE_BRIDGE_CYCLE_MS = PHASE_SCHEDULE.reduce((sum, [, ms]) => sum + ms, 0);

const WORK_STEPS = [
  { kind: "edit", text: "src/offline/cacheBanner.tsx", plus: "+48", minus: "-12", delayMs: 220 },
  { kind: "edit", text: "src/screens/TrailDetail.tsx", plus: "+24", minus: "-4", delayMs: 920 },
  { kind: "run", text: "pnpm test:offline", delayMs: 1680 },
] as const;

const COMMAND_TEXT = "pnpm test:offline";

export function RemoteBridgePanel({
  copy,
  demo,
  time,
  play,
  reducedMotion,
  loop,
}: {
  copy: RemoteShowcaseCopy["bridgePanel"];
  demo: DemoData;
  time: string;
  play: boolean;
  reducedMotion: boolean;
  loop: boolean;
}) {
  const [phase, setPhase] = useState<BridgePhase>("waiting");
  const [visibleSteps, setVisibleSteps] = useState(0);
  const loopRef = useRef(loop);
  const cycleEndedRef = useRef(false);
  const restartRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    loopRef.current = loop;
    if (loop && cycleEndedRef.current) {
      cycleEndedRef.current = false;
      restartRef.current?.();
    }
  }, [loop]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Drives the mobile-approval to desktop-execution animation while the stage is visible.
  useEffect(() => {
    if (!play || reducedMotion) return;

    let cancelled = false;
    let timers: number[] = [];

    const clearTimers = () => {
      for (const id of timers) window.clearTimeout(id);
      timers = [];
    };

    const runCycle = () => {
      if (cancelled) return;
      cycleEndedRef.current = false;
      clearTimers();
      let offset = 0;

      for (const [nextPhase, duration] of PHASE_SCHEDULE) {
        const phaseAt = offset;
        timers.push(
          window.setTimeout(() => {
            if (cancelled) return;
            setPhase(nextPhase);
            if (nextPhase === "waiting" || nextPhase === "tap" || nextPhase === "relay") {
              setVisibleSteps(0);
            } else if (nextPhase === "running") {
              setVisibleSteps(0);
              WORK_STEPS.forEach((step, idx) => {
                timers.push(
                  window.setTimeout(() => {
                    if (!cancelled) setVisibleSteps(idx + 1);
                  }, step.delayMs),
                );
              });
            } else if (nextPhase === "done") {
              setVisibleSteps(WORK_STEPS.length);
            }
          }, phaseAt),
        );
        offset += duration;
      }

      timers.push(
        window.setTimeout(() => {
          if (cancelled) return;
          if (loopRef.current) {
            runCycle();
          } else {
            cycleEndedRef.current = true;
          }
        }, offset),
      );
    };

    restartRef.current = runCycle;
    runCycle();

    return () => {
      cancelled = true;
      cycleEndedRef.current = false;
      restartRef.current = null;
      clearTimers();
    };
  }, [play, reducedMotion]);

  const currentPhase: BridgePhase = reducedMotion ? "done" : phase;
  const shownSteps = reducedMotion ? WORK_STEPS.length : visibleSteps;

  const isWaiting = currentPhase === "waiting";
  const isTap = currentPhase === "tap";
  const isRelay = currentPhase === "relay";
  const isRunning = currentPhase === "running";
  const isDone = currentPhase === "done";

  const showPhoneSheet = isWaiting || isTap;
  const showDesktopApproval = isWaiting || isTap || isRelay;
  const showDiffBadge = isDone || (isRunning && shownSteps >= WORK_STEPS.length);

  const chrome = demo.copy.chrome;
  const activeProject = demo.heroChats[0].project!;
  const sidebarChats = demo.chats.slice(1, 4);
  const phoneContext = `${activeProject.name} · ${chrome.device}`;

  return (
    <div className="ra-bridge" data-phase={currentPhase} aria-hidden="true">
      {/* Left: Real Bottega iPhone with bottom User-Input / Approval sheet */}
      <div className="ra-phone">
        <div className="ra-phone-screen">
          <span className="ra-ph-island" />
          <div className="ra-ph-status">
            <span>{time}</span>
            <span className="ra-ph-signal">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>

          <div className="ra-ph-head">
            <span className="ra-ph-back">
              <Stroke d={D.chevronLeft} size={14} width={2.2} />
            </span>
            <div className="ra-ph-heading">
              <div className="ra-ph-title-row">
                <ProjectIcon project={activeProject} />
                <span className="ra-ph-title">{copy.threadTitle}</span>
              </div>
              <span className="ra-ph-context">{phoneContext}</span>
            </div>
            <span className="ra-ph-actions">
              <Stroke d={D.fileText} size={12.5} width={1.8} />
              <Stroke d={D.panelRight} size={13.5} width={1.8} />
            </span>
          </div>

          <div className="ra-ph-chat">
            <div className="ra-bubble">{copy.prompt}</div>

            {showPhoneSheet ? <div className="ra-ph-intro">{copy.phoneIntro}</div> : null}

            {isRelay || isRunning ? (
              <div className="ra-shimmer-row">
                <span className="ra-shimmer-orb" />
                <span className="ra-shimmer">{copy.phoneRunning}</span>
              </div>
            ) : null}

            {isDone ? (
              <div className="ra-ph-done">
                <div className="ra-worked">
                  <span>{copy.workedFor}</span>
                  <Stroke d={D.chevronRight} size={11} width={2} />
                </div>
                <div className="ra-ph-intro">{copy.phoneReply}</div>
              </div>
            ) : null}
          </div>

          <div className="ra-ph-dock">
            {showPhoneSheet ? (
              <div className="ra-ph-sheet">
                <div className="ra-ph-sheet-head">
                  <div className="ra-ph-sheet-titles">
                    <span className="ra-ph-eyebrow">{copy.approvalEyebrow}</span>
                    <span className="ra-ph-sheet-title">{copy.approvalHeading}</span>
                  </div>
                  <div className="ra-ph-sheet-controls">
                    <span className="ra-ph-circle-btn">
                      <Stroke d={D.chevronDown} size={11} width={2.2} />
                    </span>
                    <span className="ra-ph-circle-btn ra-ph-circle-btn--stop">
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="5" y="5" width="14" height="14" rx="2" />
                      </svg>
                    </span>
                  </div>
                </div>

                <div className="ra-ph-cmd-box">
                  <span className="ra-ph-cmd-label">{copy.commandLabel}</span>
                  <code className="ra-mono ra-ph-cmd-code">{COMMAND_TEXT}</code>
                </div>

                <div className="ra-ph-pills">
                  <span className="ra-ph-pill ra-ph-pill--primary">
                    <span>{isTap ? copy.allowed : copy.allowOnce}</span>
                    <span className="ra-tap-ring" />
                  </span>
                  <span className="ra-ph-pill ra-ph-pill--secondary">{copy.allowSession}</span>
                  <span className="ra-ph-pill ra-ph-pill--danger">{copy.decline}</span>
                </div>
              </div>
            ) : (
              <div className="ra-ph-composer">
                <Stroke d={D.plus} size={13.5} width={1.9} />
                <span className="ra-ph-field">{chrome.askAnything}</span>
                <span className="ra-ph-controls">
                  <AgentLogo backend="codex" size={13.5} />
                  <span className="ra-ph-shield">
                    <Stroke d={D.shieldCheck} size={12.5} width={1.8} />
                  </span>
                </span>
                <span className="ra-ph-send">
                  <Stroke d={D.arrowUp} size={12.5} width={2.2} />
                </span>
              </div>
            )}
          </div>

          <span className="ra-ph-home" />
        </div>
      </div>

      {/* Center: Relay-Only Bridge */}
      <div className="ra-link">
        <svg className="ra-link-track" viewBox="0 0 64 20" fill="none" aria-hidden="true">
          <line
            x1="2"
            y1="10"
            x2="56"
            y2="10"
            className="ra-link-line"
            strokeWidth="1.5"
            strokeDasharray="3.5 3.5"
          />
          <polyline
            points="52 6 57 10 52 14"
            className="ra-link-arrow"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <g className="ra-link-packet">
            <circle cx="6" cy="10" r="6" className="ra-link-halo" />
            <circle cx="6" cy="10" r="3" className="ra-link-core" />
          </g>
        </svg>
        <div className="ra-link-pill">
          <strong>{copy.relayTitle}</strong>
          <span>{copy.relaySub}</span>
        </div>
      </div>

      {/* Right: Real Bottega Desktop Window with Sidebar (no Terminal) */}
      <div className="ra-win">
        <aside className="ra-sb">
          <div className="ra-sb-traffic">
            <i style={{ background: "#FF5F57" }} />
            <i style={{ background: "#FEBC2E" }} />
            <i style={{ background: "#28C840" }} />
            <span className="ra-sb-toggle">
              <Stroke d={D.panelLeft} size={14} width={1.6} />
            </span>
          </div>

          <div className="ra-sb-brand">
            <BottegaWordmark decorative />
            <span className="ra-sb-icon">
              <Stroke d={D.folder} size={13.5} width={1.8} />
            </span>
            <span className="ra-sb-icon">
              <Stroke d={D.search} size={13.5} width={1.9} />
            </span>
          </div>

          <div className="ra-sb-nav">
            <div className="ra-sb-row">
              <Stroke d={D.squarePen} size={13} width={1.8} />
              <span>{chrome.newThread}</span>
            </div>
            <div className="ra-sb-row">
              <Stroke d={D.grid} size={13} width={1.8} />
              <span>{chrome.apps}</span>
            </div>
          </div>

          <div className="ra-sb-list">
            <div className="ra-sb-thread ra-sb-thread--active">
              <ProjectIcon project={activeProject} />
              <span className="ra-sb-thread-title">{copy.threadTitle}</span>
              <span className="ra-sb-dot" />
            </div>
            {sidebarChats.map((chat) => (
              <div className="ra-sb-thread" key={chat.id}>
                <ProjectIcon project={chat.project} />
                <span className="ra-sb-thread-title">{chat.title}</span>
                <span className="ra-sb-thread-time">{chat.age}</span>
              </div>
            ))}
          </div>

          <div className="ra-sb-settled">
            <span>{chrome.settled}</span>
            <span>0</span>
            <Stroke d={D.chevronRight} size={10} width={2} />
          </div>

          <div className="ra-sb-foot">
            <span className="ra-sb-icon">
              <Stroke d={D.settings} size={13.5} width={1.8} />
            </span>
            <span className="ra-sb-icon">
              <Stroke d={D.chartColumn} size={13.5} width={1.8} />
            </span>
          </div>
        </aside>

        <div className="ra-ws">
          <div className="ra-ws-main">
            <div className="ra-ws-head">
              <span className="ra-ws-project">
                <ProjectIcon project={activeProject} />
                <span>{activeProject.name}</span>
                <span>/</span>
              </span>
              <span className="ra-ws-title">{copy.threadTitle}</span>
              <span className="ra-ws-actions">
                <span className="ra-mono ra-diff-badge" data-visible={showDiffBadge || undefined}>
                  <span className="ra-plus">+72</span>
                  <span className="ra-minus">-16</span>
                </span>
                <span className="ra-ws-icon">
                  <Stroke d={D.fileText} size={13.5} width={1.6} />
                </span>
                <span className="ra-ws-icon">
                  <Stroke d={D.panelRight} size={14} width={1.6} />
                </span>
              </span>
            </div>

            <div className="ra-dt-chat">
              <div className="ra-bubble ra-bubble--dt">{copy.prompt}</div>

              {showDesktopApproval ? (
                <div className="ra-dt-approval">
                  <div className="ra-dt-approval-top">
                    <span className="ra-dt-approval-shield">
                      <Stroke d={D.shieldCheck} size={14} width={1.9} />
                    </span>
                    <span>{copy.desktopApprovalTitle}</span>
                    <span className="ra-dt-approval-provider">Codex</span>
                  </div>
                  <div className="ra-dt-approval-cmd">
                    <span>{copy.commandLabel}</span>
                    <code className="ra-mono">{COMMAND_TEXT}</code>
                  </div>
                  <div className="ra-dt-approval-actions">
                    <span className="ra-dt-btn ra-dt-btn--outline">{copy.decline}</span>
                    <span className="ra-dt-btn ra-dt-btn--primary">{copy.approve}</span>
                  </div>
                </div>
              ) : (
                <div className="ra-dt-work">
                  {isRunning ? (
                    <div className="ra-shimmer-row">
                      <span className="ra-shimmer-orb" />
                      <span className="ra-shimmer ra-shimmer--dt">{copy.desktopRunning}</span>
                    </div>
                  ) : (
                    <div className="ra-worked ra-worked--dt">
                      <span>{copy.workedFor}</span>
                      <Stroke d={D.chevronDown} size={11.5} width={2} />
                    </div>
                  )}

                  <div className="ra-work-log">
                    {WORK_STEPS.map((step, idx) => (
                      <div
                        className="ra-work-row"
                        data-visible={idx < shownSteps || undefined}
                        key={step.text}
                      >
                        {step.kind === "edit" ? (
                          <>
                            <Stroke d={D.penLine} size={11.5} width={1.8} />
                            <span>{copy.edited}</span>
                            <code className="ra-mono">{step.text}</code>
                            <span className="ra-mono ra-work-delta">
                              <span className="ra-plus">{step.plus}</span>{" "}
                              <span className="ra-minus-muted">{step.minus}</span>
                            </span>
                          </>
                        ) : (
                          <>
                            <svg
                              width="11.5"
                              height="11.5"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m4 17 6-6-6-6M12 19h8" />
                            </svg>
                            <span>{copy.ran}</span>
                            <code className="ra-mono">{step.text}</code>
                            <span className="ra-mono ra-ok-badge">{copy.testsPassed}</span>
                          </>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="ra-dt-reply" data-visible={isDone || undefined}>
                    <p>{copy.desktopReply}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="ra-composer">
              <div className="ra-composer-field">{chrome.askAnything}</div>
              <div className="ra-composer-tools">
                <span className="ra-tool-round">
                  <Stroke d={D.plus} size={14} width={1.9} />
                </span>
                <span className="ra-tool-round">
                  <Stroke d={D.shieldCheck} size={13.5} width={1.8} />
                </span>
                <div className="ra-composer-right">
                  <span className="ra-tool-chip">
                    <AgentLogo backend="codex" size={12.5} />
                    <span>{MODELS.codex[0].name}</span>
                  </span>
                  <span className="ra-send-btn">
                    <Stroke d={D.arrowUp} size={12.5} width={2.2} />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BringYourAgentsPanel({
  demo,
  onInteract,
}: {
  demo: DemoData;
  onInteract?: () => void;
}) {
  const chats = demo.chats.map(({ question: _question, ...chat }) => chat);

  return (
    <div
      className="ra-picker-window"
      onPointerDown={onInteract}
      onKeyDown={onInteract}
      aria-label={demo.copy.agentsVisual.pickerLabel}
    >
      <ProductWindow chats={chats} pinnedModelPicker surface="chat" demo={demo} />
    </div>
  );
}
