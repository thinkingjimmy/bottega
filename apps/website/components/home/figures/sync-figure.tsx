"use client";

/**
 * [INPUT]: Uses ProductWindowFrame, ProductSidebar, ThreadCard, ProductThreadHeader, ProductComposerFrame, ProductPhone, PhoneComposer, ProductTranscript, localized demo Chats, and product icons.
 * [OUTPUT]: Exports the SyncFigure with a transport protection label and the FoldableFigure with cover and inner layouts.
 * [POS]: Phone and desktop illustrations for the Trust section.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import { useEffect, useRef, type ReactNode } from "react";
import type { Chat, DemoData } from "@/lib/agents";
import { AgentLogo, BottegaWordmark, D, Stroke } from "../../icons";
import { ProductComposerFrame } from "../../window/product-composer";
import { PhoneComposer, ProductPhone } from "../../window/product-phone";
import { ProductTranscript } from "../../window/product-transcript";
import {
  ProductSidebar,
  ProductThreadHeader,
  ProductWindowFrame,
  ThreadCard,
} from "../../window/product-window";

// The desktop keeps working after the phone approves: two finished edits, then the one in progress.
const EDITS = [
  { file: "app/page.tsx", added: 48, removed: 12 },
  { file: "components/hero.tsx", added: 31, removed: 4 },
];

// The desk is drawn at a fixed width and scaled to the card; a narrow card draws a narrower desk
// so the type does not shrink past reading, and a short card scales down so the desk keeps its height.
const deskWidth = (cardWidth: number) => (cardWidth < 600 ? 560 : 900);
const DESK_MIN_HEIGHT = 480;

export function SyncFigure({ demo, time }: { demo: DemoData; time: string }) {
  const { sync, chrome } = demo.copy;
  const chat = demo.chats[0];
  const frame = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The desk scales to the card's measured size.
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { inlineSize, blockSize } = entry.contentBoxSize[0];
      const width = deskWidth(inlineSize);
      const k = Math.min(1, inlineSize / width, blockSize / DESK_MIN_HEIGHT);
      node.style.setProperty("--desk-w", `${width}px`);
      node.style.setProperty("--desk-h", `${blockSize / k}px`);
      node.style.setProperty("--k", String(k));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="sf-scene" ref={frame}>
      <div className="sf-desk" inert>
        <ProductWindowFrame
          sidebar={
            <ProductSidebar chrome={chrome}>
              {demo.chats.map((item) => (
                <ThreadCard key={item.id} chat={item} active={item.id === chat.id} copy={chrome} />
              ))}
            </ProductSidebar>
          }
        >
          <div className="win-main sf-main">
            <ProductThreadHeader
              title={chat.title}
              actions={
                <span className="sf-device">
                  <Stroke d={D.monitor} size={12} width={2} />
                  {sync.device}
                </span>
              }
            />
            <div className="chat">
              <div className="bubble">{sync.ask}</div>
              <div className="sf-handled">
                <Stroke d={D.check} size={13} width={2.4} />
                {sync.handledOn.replace("{device}", sync.phone)}
              </div>
              <ul className="sf-edits">
                {EDITS.map(({ file, added, removed }) => (
                  <li key={file}>
                    <Stroke d={D.fileText} size={13} width={1.9} />
                    <span>{sync.edited}</span>
                    <code>{file}</code>
                    <span className="sf-diff">
                      <b>+{added}</b> −{removed}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="sf-status">
                <span className="sf-orb" />
                {sync.editing}
              </div>
            </div>
            <ProductComposerFrame placeholder={chrome.askAnything}>
              <span className="tool">
                <AgentLogo backend={chat.agent} size={16} />
              </span>
            </ProductComposerFrame>
            <div className="sf-foot">
              <Stroke d={D.shieldCheck} size={13} width={2} />
              {sync.protectedInTransit}
            </div>
          </div>
        </ProductWindowFrame>
        <ProductPhone chat={chat} demo={demo} time={time} className="sf-phone" />
      </div>
    </div>
  );
}

export function FoldableFigure({
  demo,
  time,
  layout,
}: {
  demo: DemoData;
  time: string;
  layout: "cover" | "inner";
}) {
  const { chrome } = demo.copy;
  const chat = demo.chats[2];
  if (layout === "cover") return <FoldableScreen chat={chat} chrome={chrome} time={time} />;

  const otherChats = demo.chats.filter((item) => item.id !== chat.id).slice(0, 4);

  return (
    <FoldableScreen
      chat={chat}
      chrome={chrome}
      time={time}
      sidebar={
        <div className="foldable-sidebar">
          <div className="foldable-toolbar">
            <BottegaWordmark />
            <span className="foldable-tools">
              <Stroke d={D.listFilter} size={13} />
              <Stroke d={D.search} size={13} />
            </span>
          </div>
          <div className="foldable-threads">
            <FoldableThread chat={chat} projectFallback={chrome.noProject} active />
            <div className="foldable-list-heading">
              <span>{chrome.working}</span>
              <span>{otherChats.length}</span>
              <Stroke d={D.chevronDown} size={9} />
            </div>
            {otherChats.map((item) => (
              <FoldableThread chat={item} projectFallback={chrome.noProject} key={item.id} />
            ))}
          </div>
          <div className="foldable-sidebar-footer">
            <span className="foldable-new-thread">
              <Stroke d={D.squarePen} size={12} />
              <span>{chrome.newThread}</span>
            </span>
            <span className="foldable-settings">
              <Stroke d={D.settings} size={12} />
            </span>
          </div>
        </div>
      }
    />
  );
}

function FoldableScreen({
  chat,
  chrome,
  time,
  sidebar,
}: {
  chat: Chat;
  chrome: DemoData["copy"]["chrome"];
  time: string;
  sidebar?: ReactNode;
}) {
  const open = sidebar !== undefined;

  return (
    <div className="foldable-phone" data-screen={open ? "open" : "closed"}>
      <div className="foldable-status">
        <span>{time}</span>
        {open ? <Stroke d={D.moreHorizontal} size={15} width={3.2} /> : null}
        <span className="foldable-status-icons">
          <span className="ph-signal">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="foldable-battery">95</span>
        </span>
      </div>
      <div className="foldable-workspace">
        {sidebar}
        <div className="foldable-chat">
          <div className="foldable-chat-header">
            <Stroke d={open ? D.panelLeft : D.arrowLeft} size={13} />
            <div className="foldable-chat-heading">
              {chat.project ? <span>{chat.project.name} / </span> : null}
              <strong>{chat.title}</strong>
            </div>
            <span className="foldable-tools">
              <Stroke d={D.fileText} size={13} />
              <Stroke d={D.panelRight} size={13} />
            </span>
          </div>
          <ProductTranscript chat={chat} compact copy={chrome} />
          <PhoneComposer agent={chat.agent} placeholder={chrome.askAnything} />
        </div>
      </div>
      <div className="foldable-gesture" />
    </div>
  );
}

function FoldableThread({
  chat,
  projectFallback,
  active = false,
}: {
  chat: Chat;
  projectFallback: string;
  active?: boolean;
}) {
  return (
    <div className="foldable-thread" data-active={active}>
      <div className="foldable-thread-row">
        <Image src="/mark.png" alt="" width={11} height={11} />
        <span>{chat.project?.name ?? projectFallback}</span>
        <span className="foldable-thread-time">{chat.worked}</span>
      </div>
      <div className="foldable-thread-row">
        <strong>{chat.title}</strong>
        <AgentLogo backend={chat.agent} size={11} />
      </div>
    </div>
  );
}
