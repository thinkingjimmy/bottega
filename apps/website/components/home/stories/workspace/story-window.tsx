"use client";

/**
 * [INPUT]: Uses the shared thread header, Composer frame, Agent models and logos, localized Chat chrome, and the Handoff elapsed-time formatter.
 * [OUTPUT]: Exports StoryWindow, which scales one sidebar-less product window into its figure card (and to its height when the card sets one), and StoryChat, the Chat column inside it.
 * [POS]: Shared frame for the Build apps (01), Review UI (02), and Docs & data (03) stories.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { MODELS, type AgentId, type DemoData } from "@/lib/agents";
import type { Locale } from "@/lib/i18n/locale";
import { AgentLogo, D, Stroke } from "../../../icons";
import { HandoffElapsed } from "../../figures/handoff-figure";
import { ProductComposerFrame } from "../../../window/product-composer";
import { ProductThreadHeader } from "../../../window/product-window";

/* The window keeps one desktop layout; the card decides how large it is drawn. A card with a
   set height (the Agents table) also sets the window's height, never below MIN_HEIGHT. */
const NATURAL_WIDTH = 1000;
const MIN_HEIGHT = 480;

export function StoryWindow({
  chat,
  panel,
  minHeight = MIN_HEIGHT,
}: {
  chat: ReactNode;
  panel: ReactNode;
  minHeight?: number;
}) {
  const fit = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The zoom and height follow the card's measured size.
  useEffect(() => {
    const node = fit.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { inlineSize, blockSize } = entry.contentBoxSize[0];
      const zoom = Math.min(1, inlineSize / NATURAL_WIDTH, blockSize / minHeight);
      node.style.setProperty("--ws-zoom", String(zoom));
      node.style.setProperty("--ws-height", `${blockSize / zoom}px`);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [minHeight]);

  return (
    <div className="ws-fit" ref={fit} aria-hidden="true" inert>
      <div className="window ws-window">
        <div className="win-workspace ws-workspace">
          {chat}
          <div className="ws-panel">{panel}</div>
        </div>
      </div>
    </div>
  );
}

export function StoryChat({
  demo,
  locale,
  agent,
  title,
  request,
  seconds,
  attachment,
  children,
}: {
  demo: DemoData;
  locale: Locale;
  agent: AgentId;
  title: string;
  request: string;
  seconds: number;
  attachment?: { icon: string; label: string };
  children: ReactNode;
}) {
  const { chrome } = demo.copy;
  const [beforeDuration, afterDuration] = chrome.workedFor.split("{duration}");
  return (
    <div className="win-main ws-main">
      <ProductThreadHeader
        title={title}
        leading={
          <span className="ws-traffic">
            <i style={{ background: "#FF5F57" }} />
            <i style={{ background: "#FEBC2E" }} />
            <i style={{ background: "#28C840" }} />
          </span>
        }
        actions={
          <span className="icon-slot">
            <Stroke d={D.panelRight} size={16} width={1.5} />
          </span>
        }
      />
      <div className="chat">
        <div className="bubble">{request}</div>
        <div className="turn">
          <span className="worked">
            <span>
              {beforeDuration}
              <HandoffElapsed seconds={seconds} locale={locale} />
              {afterDuration}
            </span>
            <span className="worked-caret">
              <Stroke d={D.chevronRight} size={14} width={1.9} />
            </span>
          </span>
        </div>
        {attachment ? (
          <div className="transcript-artifact">
            <Stroke d={attachment.icon} size={16} width={1.8} />
            <span>{attachment.label}</span>
            <Stroke d={D.arrowUpRight} size={15} width={1.8} />
          </div>
        ) : null}
        <div className="reply">{children}</div>
      </div>
      <ProductComposerFrame placeholder={chrome.askAnything}>
        <span className="tool">
          <AgentLogo backend={agent} size={16} />
          <span className="tool-name">{MODELS[agent][0].name}</span>
        </span>
        <span className="tool composer-access">
          <Stroke d={D.shieldCheck} size={16} />
        </span>
      </ProductComposerFrame>
    </div>
  );
}

export function ReplyLink({ label }: { label: string }) {
  return (
    <span className="artifact-link">
      <Stroke d={D.arrowUpRight} size={13} width={1.8} />
      {label}
    </span>
  );
}
