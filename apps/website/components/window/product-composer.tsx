"use client";

/**
 * [INPUT]: Uses React, localized demo Chat state, the model picker, and product icons.
 * [OUTPUT]: Exports the shared Composer frame and ProductComposer with a model picker, permission chip, and question card.
 * [POS]: Shared Composer for the home workspace and the Agents illustration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { backendLabel, effortLabel, type Chat, type DemoData, type Question } from "@/lib/agents";
import { AgentLogo, D, Stroke } from "../icons";
import { ModelSpeedIcon, ProductModelMenu } from "./product-model-menu";

export function ProductComposer({
  chat,
  pinnedPicker,
  onPatch,
  copy,
}: {
  chat: Chat;
  pinnedPicker?: boolean;
  onPatch: (turn: Partial<Chat>) => void;
  copy: DemoData["copy"];
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pickerId = useId();
  const visible = Boolean(pinnedPicker || open);

  const closePicker = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!open || pinnedPicker) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !host.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePicker();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open, pinnedPicker, closePicker]);

  if (chat.question) return <UserInputCard question={chat.question} copy={copy.chrome} />;

  const agentLabel = backendLabel(chat.agent);
  const effort = chat.effort ? effortLabel(chat.effort, copy.model.efforts) : "";
  const speed = chat.speed === "standard" ? undefined : chat.speed;
  const pickerLabel = [
    copy.chrome.currentAgent.replace("{name}", agentLabel),
    copy.chrome.currentModel.replace("{name}", chat.model),
    effort,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <ProductComposerFrame placeholder={copy.chrome.askAnything}>
      <div className="model-picker" ref={host}>
        <button
          ref={trigger}
          type="button"
          className="tool model-trigger"
          aria-label={pickerLabel}
          aria-expanded={visible}
          aria-controls={visible ? pickerId : undefined}
          title={pickerLabel}
          onClick={() => setOpen((current) => !current)}
        >
          <AgentLogo backend={chat.agent} size={16} />
          <span className="tool-name">{chat.model}</span>
          {effort || speed ? (
            <span className="model-traits" aria-hidden="true">
              {effort}
              {speed ? <ModelSpeedIcon speed={speed} /> : null}
            </span>
          ) : null}
        </button>
        {visible ? (
          <ProductModelMenu
            id={pickerId}
            chat={chat}
            onPatch={onPatch}
            onClose={closePicker}
            autoFocus={!pinnedPicker}
            copy={copy.model}
          />
        ) : null}
      </div>
      <span className="tool composer-access" title={copy.chrome.approveForMe}>
        <Stroke d={D.shieldCheck} size={16} />
        <span className="tool-name">{copy.chrome.approveForMe}</span>
      </span>
    </ProductComposerFrame>
  );
}

export function ProductComposerFrame({
  placeholder,
  draft,
  leading,
  children,
}: {
  placeholder: string;
  draft?: string;
  leading?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="composer">
      <p className="composer-field" data-draft={draft ? true : undefined}>
        {draft || placeholder}
      </p>
      <div className="composer-tools">
        <span className="tool-round" aria-hidden="true">
          <Stroke d={D.plus} size={16} />
        </span>
        {leading}
        <div className="composer-right">
          {children}
          <span className="send" aria-hidden="true">
            <Stroke d={D.arrowUp} size={16} width={2} />
          </span>
        </div>
      </div>
    </div>
  );
}

function UserInputCard({
  question,
  copy,
}: {
  question: Question;
  copy: DemoData["copy"]["chrome"];
}) {
  const [picked, setPicked] = useState("");
  return (
    <section className="ask-card">
      <div className="ask-head">
        <div className="ask-title">
          <p className="ask-eyebrow">{question.eyebrow}</p>
          <p className="ask-question">{question.question}</p>
        </div>
        <span className="icon-slot">
          <Stroke d={D.x} size={16} width={1.9} />
        </span>
      </div>
      <div className="ask-options">
        {question.options.map((option, index) => (
          <button
            type="button"
            key={option.label}
            className={`ask-option${option.recommended || picked === option.label ? " lit" : ""}`}
            aria-pressed={picked === option.label}
            onClick={() => setPicked(option.label)}
          >
            <span className="ask-badge">
              {picked === option.label ? <Stroke d={D.check} size={12} width={2.4} /> : index + 1}
            </span>
            <span className="ask-label">
              <span>{option.label}</span>
              {option.recommended ? <span className="ask-tag">{copy.recommended}</span> : null}
            </span>
            <span className="ask-desc">{option.description}</span>
          </button>
        ))}
        <button type="button" className="ask-other">
          <span className="ask-badge">
            <Stroke d={D.penLine} size={12} width={2} />
          </span>
          <span>{copy.anotherApproach}</span>
        </button>
      </div>
    </section>
  );
}
