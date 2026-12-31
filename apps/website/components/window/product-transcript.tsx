"use client";

/**
 * [INPUT]: Uses the localized Chat, Canvas concept labels, and product icons.
 * [OUTPUT]: Exports the workspace transcript, responsive board links, and the shared Canvas attachment.
 * [POS]: Renders chat turns, Canvas attachment links, and work summaries.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import { ThinkingOrb } from "thinking-orbs";
import type { ArtifactBoard, Chat, DemoData } from "@/lib/agents";
import { D, Stroke } from "../icons";

export function ProductTranscript({
  chat,
  compact = false,
  onOpenArtifact,
  copy,
}: {
  chat: Chat;
  compact?: boolean;
  onOpenArtifact?: (board: ArtifactBoard | null) => void;
  copy: DemoData["copy"]["chrome"];
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const artifact = chat.artifact;

  useEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = compact || artifact ? 0 : node.scrollHeight;
  }, [chat.id, compact, artifact]);

  return (
    <div className="chat" ref={scroller}>
      <div className="bubble">{chat.ask}</div>
      <WorkedFor key={chat.id} chat={chat} label={copy.workedFor} compact={compact} />
      {artifact ? (
        <CanvasAttachment
          title={artifact.title}
          onOpen={onOpenArtifact ? () => onOpenArtifact(null) : undefined}
        />
      ) : null}
      <div className="reply">
        <p>
          {chat.reply}
          {artifact && onOpenArtifact ? (
            <ArtifactLink label={artifact.viewCanvas} onClick={() => onOpenArtifact(null)} />
          ) : null}
        </p>
        {artifact ? (
          <>
            <ul className={compact ? "compact-artifact-list" : "artifact-board-list"}>
              {artifact.boards.map(({ id, title, description }) => (
                <li key={id}>
                  <span>
                    <strong>{title}</strong>
                    {compact ? null : <> {description}</>}
                  </span>
                  {onOpenArtifact ? (
                    <ArtifactLink
                      label={artifact.viewDesign}
                      boardTitle={title}
                      onClick={() => onOpenArtifact(id)}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
            {compact ? null : <p className="artifact-feedback">{artifact.feedback}</p>}
          </>
        ) : null}
        {chat.bullets ? (
          <ul>
            {chat.bullets.map((point) => (
              <li key={point}>
                {point
                  .split("`")
                  .map((piece, index) => (index % 2 ? <code key={index}>{piece}</code> : piece))}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {chat.status ? (
        <div className="shimmer-row">
          <span className="mark">
            {compact ? (
              <Stroke d={D.circleDot} size={12} />
            ) : (
              <ThinkingOrb size={20} state="shaping" style={{ width: 14, height: 14 }} />
            )}
          </span>
          <p className="shimmer">{chat.status}</p>
        </div>
      ) : null}
    </div>
  );
}

export function CanvasAttachment({ title, onOpen }: { title: string; onOpen?: () => void }) {
  const content = (
    <>
      <Stroke d={D.layoutTemplate} size={16} width={1.8} />
      <span>{title}</span>
      <Stroke d={D.arrowUpRight} size={15} width={1.8} />
    </>
  );

  return onOpen ? (
    <button type="button" className="transcript-artifact" onClick={onOpen}>
      {content}
    </button>
  ) : (
    <div className="transcript-artifact">{content}</div>
  );
}

function ArtifactLink({
  label,
  boardTitle,
  onClick,
}: {
  label: string;
  boardTitle?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="artifact-link"
      onClick={onClick}
      aria-label={boardTitle ? `${label} · ${boardTitle}` : undefined}
    >
      <Stroke d={D.arrowUpRight} size={13} width={1.8} />
      <span>{label}</span>
      {boardTitle ? <span className="artifact-board-name">{boardTitle}</span> : null}
    </button>
  );
}

function WorkedFor({ chat, label, compact }: { chat: Chat; label: string; compact: boolean }) {
  const [open, setOpen] = useState(false);
  const summary = label.replace("{duration}", chat.worked);

  if (compact) return <p className="worked">{summary}</p>;

  return (
    <div className="turn">
      <button type="button" className="worked" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{summary}</span>
        <span className={`worked-caret${open ? " on" : ""}`}>
          <Stroke d={D.chevronRight} size={14} width={1.9} />
        </span>
      </button>
      {open ? (
        <div className="turn-parts">
          {chat.trace.map((step) => (
            <p className="trace" key={step.label}>
              <span className="mark">
                <Stroke d={step.icon} size={14} width={1.8} />
              </span>
              <span>{step.label}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
