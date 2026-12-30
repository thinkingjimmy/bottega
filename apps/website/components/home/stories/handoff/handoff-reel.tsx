/**
 * [INPUT]: Uses the shared product window, sidebar, thread cards, Composer frame, Handoff transcript, localized demo data, and one-shot playback.
 * [OUTPUT]: Exports HandoffReel, which films one workspace (optionally frameless directly on a Bento card surface): the prompt, a close-up of the reply, the subagent click, the subagent column, and a pull back. Replay appears once the pull back lands.
 * [POS]: Multi-Agent handoff reel rendered in RemoteAgentsBento and RemoteAgentsShowcase.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { Chat, DemoData } from "@/lib/agents";
import type { Locale } from "@/lib/i18n";
import { MODELS } from "@/lib/agents";
import { AgentLogo, D, Stroke } from "../../../icons";
import { usePlayWhenSeen } from "../../../reels/use-play-when-seen";
import { HANDOFF_TASKS, HandoffTranscript } from "../../figures/handoff-figure";
import { ProductComposerFrame } from "../../../window/product-composer";
import {
  ProductSidebar,
  ProductThreadHeader,
  ProductWindowFrame,
  ThreadCard,
} from "../../../window/product-window";
import styles from "./handoff.module.css";

const phases = [
  ["ready", 900],
  ["typing", 1700],
  ["send", 300],
  ["message", 800],
  ["reply", 1300],
  ["tasks", 1300],
  ["wide", 900],
  ["point", 700],
  ["click", 350],
  ["open", 800],
  ["details", 2800],
  ["outro", 0],
] as const;

type Phase = (typeof phases)[number][0];

const order: readonly Phase[] = phases.map(([phase]) => phase);
const reached = (current: Phase, phase: Phase) => order.indexOf(current) >= order.indexOf(phase);

const closeUps: readonly Phase[] = ["message", "reply", "tasks", "details"];

const typingIndex = order.indexOf("typing");
const typingStart = phases.slice(0, typingIndex).reduce((sum, [, duration]) => sum + duration, 0);
const typingDuration = phases[typingIndex][1];

/* The window keeps one desktop layout and the camera scales it to the stage. */
function stageWidth(cardWidth: number) {
  return Math.round(Math.min(1000, Math.max(720, cardWidth * 1.45)));
}

const motionQuery = "(prefers-reduced-motion: reduce)";

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia(motionQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function prefersReducedMotion() {
  return window.matchMedia(motionQuery).matches;
}

export function HandoffReel({
  demo,
  locale,
  onReplay,
  frameless = false,
}: {
  demo: DemoData;
  locale: Locale;
  onReplay?: () => void;
  frameless?: boolean;
}) {
  const copy = demo.copy.handoff;
  const chrome = demo.copy.chrome;
  const { frame, play, run, ended, replay, markEnded } = usePlayWhenSeen(0);
  const reducedMotion = useSyncExternalStore(subscribeMotion, prefersReducedMotion, () => true);
  const playing = play && !reducedMotion && !ended;

  const [phase, setPhase] = useState<Phase>("ready");
  const [draft, setDraft] = useState("");
  const current = reducedMotion ? "outro" : phase;
  const { agent } = HANDOFF_TASKS[0];
  const task = copy.tasks[agent];

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The camera math follows the card's measured size.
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
    const timers = phases.map(([phase, duration]) => {
      const timer = window.setTimeout(() => setPhase(phase), offset);
      offset += duration;
      return timer;
    });

    const letters = Array.from(copy.request);
    const ticks = 32;
    for (let tick = 1; tick <= ticks; tick++) {
      const length = Math.ceil((tick / ticks) * letters.length);
      timers.push(
        window.setTimeout(
          () => setDraft(letters.slice(0, length).join("")),
          typingStart + (tick / ticks) * (typingDuration - 160),
        ),
      );
    }

    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [copy.request, playing, run]);

  const showDraft = current === "typing" || current === "send";
  const showMessage = reached(current, "message");
  const showTasks = reached(current, "tasks");

  const thread: Chat = {
    ...demo.chats[0],
    id: "handoff",
    title: copy.chatTitle,
    age: chrome.ageNow,
  };

  const restart = () => {
    onReplay?.();
    setPhase("ready");
    setDraft("");
    replay();
  };

  const replayButton = ended && !reducedMotion && (
    <button
      type="button"
      className="figure-playback"
      aria-label={copy.reel.replay}
      title={copy.reel.replay}
      onClick={restart}
    >
      <Stroke d={D.rotateCcw} size={17} />
    </button>
  );

  const reel = (
    <div
      ref={frame}
      className={styles.reel}
      data-phase={current}
      data-shot={closeUps.includes(current) ? "workspace" : "scene"}
      data-panel={reached(current, "open")}
      data-motion={playing}
      data-frameless={frameless || undefined}
      role="img"
      aria-label={copy.reel.description}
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
              {showMessage && (
                <div className={styles.newCard}>
                  <ThreadCard chat={thread} active />
                </div>
              )}
              {demo.chats.map((chat) => (
                <ThreadCard key={chat.id} chat={chat} active={false} />
              ))}
            </ProductSidebar>
          }
        >
          <div
            className={`win-main ${styles.thread}`}
            data-message={showMessage}
            data-reply={reached(current, "reply")}
            data-tasks={showTasks}
          >
            <ProductThreadHeader
              title={showMessage ? copy.chatTitle : chrome.newThread}
              actions={
                <span className="icon-slot">
                  <Stroke d={D.panelRight} size={16} width={1.5} />
                </span>
              }
            />
            <div className={styles.transcript}>
              <HandoffTranscript copy={copy} locale={locale} />
            </div>
            <ProductComposerFrame
              placeholder={chrome.askAnything}
              draft={showDraft ? draft : undefined}
            >
              <span className="tool">
                <AgentLogo backend="claude" size={16} />
                <span className="tool-name">{MODELS.claude[0].name}</span>
              </span>
              <span className="tool composer-access">
                <Stroke d={D.shieldCheck} size={16} />
              </span>
            </ProductComposerFrame>
          </div>

          <div className={styles.panel}>
            <div className={styles.inspector}>
              <div className="artifact-tabs">
                <div className="artifact-file-tab">
                  <AgentLogo backend={agent} size={15} />
                  <span className="win-title">{task.title}</span>
                </div>
              </div>
              <div className="chat">
                <span className={styles.parentThread}>
                  <Stroke d={D.bot} size={13} />
                  {copy.inspector.parent} · {copy.chatTitle}
                </span>
                <div className="reply">
                  <p>{task.intro}</p>
                </div>
                <div className="reply">
                  <p>{task.report}</p>
                </div>
                <span className={styles.completed}>
                  <Stroke d={D.circleCheck} size={15} />
                  {copy.inspector.completed}
                </span>
              </div>
            </div>
          </div>
        </ProductWindowFrame>
      </div>
    </div>
  );

  return (
    <div
      className={styles.embedded}
      data-frameless={frameless || undefined}
      style={frameless ? undefined : ({ "--wall-pos": "50% 30%" } as CSSProperties)}
    >
      {reel}
      {replayButton}
    </div>
  );
}
