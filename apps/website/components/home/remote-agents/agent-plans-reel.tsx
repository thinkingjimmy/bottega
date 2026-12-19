/**
 * [INPUT]: Uses React state/timers, MODELS, BACKENDS, effortLabel, DemoData, shared product window/sidebar/composer primitives, icons, and usePlayWhenSeen.
 * [OUTPUT]: Exports AgentPlansReel, a studio-framed camera reel modeled on HandoffReel that zooms into the Bottega composer, opens the Model Picker, switches from a Codex subscription to Claude Opus 5 mid-thread, zooms into the in-thread model-switch message row, and pulls back with replay.
 * [POS]: Step 02 stage in the homepage RemoteAgentsShowcase, reused in the why-all-in-one blog post and All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useState, type CSSProperties } from "react";
import {
  BACKENDS,
  MODELS,
  effortLabel,
  type AgentId,
  type DemoData,
  type ModelSpeed,
} from "@/lib/agents";
import { AgentLogo, D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { ProductComposerFrame } from "../../window/product-composer";
import { ModelSpeedIcon } from "../../window/product-model-menu";
import {
  ProductSidebar,
  ProductThreadHeader,
  ProductWindowFrame,
  ProjectIcon,
  ThreadCard,
} from "../../window/product-window";
import styles from "./agent-plans-reel.module.css";

const phases = [
  ["ready", 800],
  ["zoom", 850],
  ["point-trigger", 650],
  ["click-trigger", 340],
  ["open-codex", 1100],
  ["point-claude", 680],
  ["click-claude", 340],
  ["hold-claude", 780],
  ["point-model", 650],
  ["click-model", 340],
  ["switched", 950],
  ["message", 2600],
  ["outro", 0],
] as const;

type Phase = (typeof phases)[number][0];

export const AGENT_PLANS_CYCLE_MS = phases.reduce((sum, [, duration]) => sum + duration, 0) + 1800;

const order: readonly Phase[] = phases.map(([phase]) => phase);
const reached = (current: Phase, phase: Phase) => order.indexOf(current) >= order.indexOf(phase);

const closeUps: readonly Phase[] = [
  "zoom",
  "point-trigger",
  "click-trigger",
  "open-codex",
  "point-claude",
  "click-claude",
  "hold-claude",
  "point-model",
  "click-model",
  "switched",
];

const pickerOpenPhases: readonly Phase[] = [
  "open-codex",
  "point-claude",
  "click-claude",
  "hold-claude",
  "point-model",
  "click-model",
];

const SPEED_LABELS: Record<ModelSpeed, string> = {
  standard: "Standard",
  fast: "Fast",
  ultrafast: "Ultrafast",
};

const MAX_VISIBLE_MODELS = 4;

/* The window keeps one desktop layout and the camera scales it to the stage, matching HandoffReel. */
function stageWidth(cardWidth: number) {
  return Math.round(Math.min(1000, Math.max(720, cardWidth * 1.45)));
}

export function AgentPlansReel({
  demo,
  description,
  replayLabel,
  reducedMotion,
  onReplay,
}: {
  demo: DemoData;
  description: string;
  replayLabel: string;
  reducedMotion: boolean;
  onReplay?: () => void;
}) {
  const { chrome, model: modelCopy } = demo.copy;
  const { frame, play, run, ended, replay, markEnded } = usePlayWhenSeen(0);
  const playing = play && !reducedMotion && !ended;

  const [phase, setPhase] = useState<Phase>("ready");
  const current: Phase = reducedMotion ? "hold-claude" : phase;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The camera math follows the stage's measured size.
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { inlineSize, blockSize } = entry.contentBoxSize[0];
      node.style.setProperty("--cw", String(inlineSize));
      node.style.setProperty("--ch", String(blockSize));
      node.style.setProperty("--w0", String(stageWidth(inlineSize)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [frame]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The playback clock advances the illustrated workspace.
  useEffect(() => {
    if (!playing) return;

    let offset = 0;
    const timers = phases.map(([nextPhase, duration]) => {
      const timer = window.setTimeout(() => setPhase(nextPhase), offset);
      offset += duration;
      return timer;
    });

    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [playing, run]);

  const pickerOpen = pickerOpenPhases.includes(current);
  const tabAgent: AgentId = reached(current, "click-claude") ? "claude" : "codex";
  const selectedAgent: AgentId = reached(current, "switched") ? "claude" : "codex";
  const showSwitchMessage = reached(current, "message");
  const shot =
    current === "message" ? "message" : closeUps.includes(current) ? "workspace" : "scene";
  const fromModel = MODELS.codex[0];
  const toModel = MODELS.claude[0];
  const activeModel = MODELS[selectedAgent][0];
  const tabModels = MODELS[tabAgent].slice(0, MAX_VISIBLE_MODELS);

  const activeEffortIndex = Math.max(0, activeModel.efforts.indexOf(activeModel.effort));
  const activeEffortProgress = activeEffortIndex / Math.max(1, activeModel.efforts.length - 1);
  const activeEffortText = activeModel.effort
    ? effortLabel(activeModel.effort, modelCopy.efforts)
    : "";

  const activeChat = demo.heroChats[0];
  const sidebarChats = demo.chats.slice(1, 7);

  const restart = () => {
    onReplay?.();
    setPhase("ready");
    replay();
  };

  const replayButton = ended && !reducedMotion && (
    <button
      type="button"
      className="figure-playback"
      aria-label={replayLabel}
      title={replayLabel}
      onClick={restart}
    >
      <Stroke d={D.rotateCcw} size={17} />
    </button>
  );

  return (
    <div className={styles.embedded} style={{ "--wall-pos": "50% 42%" } as CSSProperties}>
      <div
        ref={frame}
        className={styles.reel}
        data-phase={current}
        data-shot={shot}
        data-picker={pickerOpen}
        data-motion={playing}
        role="img"
        aria-label={description}
      >
        <div
          className={styles.camera}
          key={run}
          aria-hidden="true"
          inert
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && current === "outro") markEnded();
          }}
        >
          <ProductWindowFrame
            sidebar={
              <ProductSidebar chrome={chrome}>
                <ThreadCard chat={activeChat} active />
                {sidebarChats.map((chat) => (
                  <ThreadCard key={chat.id} chat={chat} active={false} />
                ))}
              </ProductSidebar>
            }
          >
            <div className={`win-main ${styles.thread}`}>
              <ProductThreadHeader
                title={activeChat.title}
                leading={
                  activeChat.project ? (
                    <span className="win-project">
                      <ProjectIcon project={activeChat.project} />
                      <span className="win-project-name">{activeChat.project.name}</span>
                      <span className="win-project-separator" aria-hidden="true">
                        /
                      </span>
                    </span>
                  ) : null
                }
                actions={
                  <>
                    <span className="icon-slot">
                      <Stroke d={D.fileText} size={15} width={1.6} />
                    </span>
                    <span className="icon-slot">
                      <Stroke d={D.panelRight} size={16} width={1.5} />
                    </span>
                  </>
                }
              />

              <div className={styles.transcript} data-switched={showSwitchMessage || undefined}>
                <div className={styles.chatBody}>
                  <div className="bubble">{activeChat.ask}</div>
                  <div className={styles.worked}>
                    <span>{chrome.workedFor.replace("{duration}", activeChat.worked)}</span>
                    <Stroke d={D.chevronRight} size={12} />
                  </div>
                  <div className="reply">
                    <p>{activeChat.reply}</p>
                  </div>
                  {showSwitchMessage ? (
                    <div className={styles.switchTurn}>
                      <div className={styles.modelSwitchDivider}>
                        <span className={styles.modelSwitchRule} />
                        <span className={styles.modelSwitchLabel}>
                          <span className={styles.modelSwitchEndpoint}>
                            <AgentLogo backend="codex" size={12} />
                            <span>{fromModel.name}</span>
                          </span>
                          <span className={styles.modelSwitchArrow} aria-hidden="true">
                            →
                          </span>
                          <span
                            className={`${styles.modelSwitchEndpoint} ${styles.modelSwitchTarget}`}
                          >
                            <AgentLogo backend="claude" size={12} />
                            <span>{toModel.name}</span>
                          </span>
                        </span>
                        <span className={styles.modelSwitchRule} />
                      </div>
                      <div className={`bubble ${styles.switchBubble}`}>
                        {modelCopy.switchFollowUpAsk}
                      </div>
                      <div className={`reply ${styles.switchReply}`}>
                        <p>{modelCopy.switchFollowUpReply}</p>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              <ProductComposerFrame placeholder={chrome.askAnything}>
                <div className={`model-picker ${styles.pickerHost}`}>
                  <div
                    className={`tool model-trigger ${styles.triggerTarget}`}
                    data-active={pickerOpen || undefined}
                  >
                    <AgentLogo backend={selectedAgent} size={16} />
                    <span className="tool-name">{activeModel.name}</span>
                    {activeEffortText ? (
                      <span className="model-traits">{activeEffortText}</span>
                    ) : null}
                  </div>

                  {pickerOpen ? (
                    <div className={`model-panel ${styles.panel}`}>
                      <div className="model-search">
                        <Stroke d={D.search} size={15} />
                        <span className={styles.searchPlaceholder}>{modelCopy.search}</span>
                      </div>

                      <div className={`model-agents ${styles.agentsBar}`}>
                        <span className="model-favorites">
                          <Stroke d={D.star} size={18} />
                        </span>
                        {BACKENDS.map((backend) => (
                          <span
                            key={backend.id}
                            className={backend.id === "claude" ? styles.claudeTabTarget : undefined}
                            data-selected={tabAgent === backend.id || undefined}
                          >
                            <AgentLogo backend={backend.id} size={19} />
                          </span>
                        ))}
                      </div>

                      <div className={`model-options ${styles.options}`} key={tabAgent}>
                        {tabModels.map((model, index) => {
                          const isCurrent = tabAgent === selectedAgent && index === 0;
                          const isTarget = tabAgent === "claude" && index === 0;
                          return (
                            <div
                              key={model.name}
                              className={`model-option ${styles.option}${
                                isTarget ? ` ${styles.modelRowTarget}` : ""
                              }`}
                              data-selected={isCurrent || undefined}
                            >
                              <AgentLogo backend={tabAgent} size={15} />
                              <span className="model-option-name">{model.name}</span>
                              {isCurrent ? <Stroke d={D.check} size={14} /> : null}
                              <kbd>⌘{index + 1}</kbd>
                            </div>
                          );
                        })}
                      </div>

                      {activeModel.efforts.length > 0 ? (
                        <div className={`model-reasoning ${styles.reasoning}`}>
                          <span className="model-reasoning-label">
                            <span>{modelCopy.effort}</span>
                            <strong>{activeEffortText}</strong>
                          </span>
                          <span
                            className={`model-reasoning-track ${styles.reasoningTrack}`}
                            style={
                              {
                                "--reasoning-progress": `calc(12px + (100% - 24px) * ${activeEffortProgress})`,
                              } as CSSProperties
                            }
                          >
                            <span className="model-reasoning-stops">
                              {activeModel.efforts.map((effort) => (
                                <i key={effort} />
                              ))}
                            </span>
                            <span
                              className={styles.reasoningThumb}
                              style={{ left: "var(--reasoning-progress)" }}
                            />
                          </span>
                        </div>
                      ) : null}

                      {activeModel.speeds ? (
                        <div className="model-footer">
                          <div className={`model-speeds ${styles.speeds}`}>
                            {activeModel.speeds.map((speed) => (
                              <span key={speed} data-selected={speed === "standard" || undefined}>
                                {speed === "standard" ? null : <ModelSpeedIcon speed={speed} />}
                                {SPEED_LABELS[speed]}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <span className="tool composer-access">
                  <Stroke d={D.shieldCheck} size={16} />
                  <span className="tool-name">{chrome.approveForMe}</span>
                </span>
              </ProductComposerFrame>
            </div>
          </ProductWindowFrame>
        </div>
      </div>
      {replayButton}
    </div>
  );
}
