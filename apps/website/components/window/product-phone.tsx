"use client";

/**
 * [INPUT]: Uses the compact ProductTranscript, active thread project, localized device data, and product icons.
 * [OUTPUT]: Exports ProductPhone and the shared read-only PhoneComposer.
 * [POS]: Compact mobile preview for the hero and sync illustration. PhoneComposer also serves the foldable preview.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Chat, DemoData } from "@/lib/agents";
import { AgentLogo, D, Stroke } from "../icons";
import { ProductTranscript } from "./product-transcript";

export function ProductPhone({
  chat,
  demo,
  time,
  className,
}: {
  chat: Chat;
  demo: DemoData;
  time: string;
  className?: string;
}) {
  const { chrome, sync } = demo.copy;
  const { project } = chat;
  const context = project ? `${project.name} · ${sync.device}` : sync.device;

  return (
    <div className={`phone${className ? ` ${className}` : ""}`} inert aria-hidden="true">
      <div className="phone-screen">
        <span className="ph-island" />
        <div className="ph-status">
          <span>{time}</span>
          <span className="ph-signal">
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
        <div className="ph-head">
          <span className="ph-back">
            <Stroke d={D.chevronLeft} size={16} width={2.2} />
          </span>
          <div className="ph-heading">
            <div className="ph-title-row">
              {project ? (
                <span className="thread-project-badge" data-color={project.color}>
                  {project.initials}
                </span>
              ) : null}
              <span className="ph-title">{chat.title}</span>
            </div>
            <span className="ph-context">{context}</span>
          </div>
          <span className="ph-actions">
            <Stroke d={D.fileText} size={15} width={1.7} />
            <Stroke d={D.panelRight} size={16} width={1.7} />
          </span>
        </div>
        <ProductTranscript chat={chat} compact copy={chrome} />
        {chat.question ? <p className="ph-question">{chat.question.question}</p> : null}
        <PhoneComposer agent={chat.agent} placeholder={chrome.askAnything} />
        <span className="ph-home" />
      </div>
    </div>
  );
}

export function PhoneComposer({
  agent,
  placeholder,
}: {
  agent: Chat["agent"];
  placeholder: string;
}) {
  return (
    <div className="ph-composer">
      <Stroke d={D.plus} size={16} width={1.8} />
      <span className="ph-field">{placeholder}</span>
      <span className="ph-controls">
        <AgentLogo backend={agent} size={15} />
        <Stroke d={D.shieldCheck} size={14} width={1.7} />
      </span>
      <span className="ph-send">
        <Stroke d={D.arrowUp} size={14} width={2.2} />
      </span>
    </div>
  );
}
