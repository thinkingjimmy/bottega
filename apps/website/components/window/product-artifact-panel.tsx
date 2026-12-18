"use client";

/**
 * [INPUT]: Uses the localized Canvas artifact, homepage copy and branding, and product icons.
 * [OUTPUT]: Exports the Canvas editor with desktop, mobile, and dark homepage artboards.
 * [POS]: Shows the artifact opened from the current thread or the hero controls.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { ARTIFACT_BOARDS, type ArtifactBoard, type DemoData } from "@/lib/agents";
import { AgentLogo, BottegaWordmark, D, Stroke } from "../icons";

type WebsiteTheme = "light" | "dark";

export function ProductArtifactPanel({
  open,
  board,
  onPick,
  onClose,
  demo,
}: {
  open: boolean;
  board: ArtifactBoard | null;
  onPick: (board: ArtifactBoard) => void;
  onClose: () => void;
  demo: DemoData;
}) {
  const copy = demo.copy.artifact;
  const concept = board ?? ARTIFACT_BOARDS[0];
  const pageLabel = (index: number) => copy.page.replace("{number}", String(index + 1));

  return (
    <div className="win-panel" data-state={open ? "open" : "closed"}>
      <aside className="win-panel-face" aria-label={copy.title} aria-hidden={!open} inert={!open}>
        <div className="artifact-tabs">
          <span className="artifact-file-tab" title={copy.title} aria-hidden="true">
            <Stroke d={D.globe} size={14} />
            <span className="win-title">{copy.title}</span>
          </span>
          <span className="icon-slot" aria-hidden="true">
            <Stroke d={D.plus} size={15} />
          </span>
          <span className="icon-slot artifact-expand" aria-hidden="true">
            <Stroke d={D.maximize} size={15} />
          </span>
          <button
            type="button"
            className="icon-slot icon-btn artifact-panel-toggle"
            aria-label={copy.closeCanvas}
            onClick={onClose}
          >
            <Stroke d={D.panelRight} size={17} width={1.7} />
          </button>
        </div>
        <div className="artifact-editor">
          <div className="artifact-head">
            <span className="artifact-editor-title">
              <span className="win-title" title={copy.title}>
                {copy.title}
              </span>
              <Stroke d={D.chevronDown} size={12} />
            </span>
            <span className="artifact-editor-actions" aria-hidden="true">
              <Stroke d={D.history} size={15} width={1.7} />
              <Stroke d={D.messageCircle} size={15} width={1.7} />
              <Stroke d={D.refreshCw} size={15} width={1.7} />
            </span>
          </div>
          <div className="artifact-canvas">
            <label className="artifact-page-picker">
              <span className="artifact-control" aria-hidden="true">
                {pageLabel(ARTIFACT_BOARDS.indexOf(concept))}
                <Stroke d={D.chevronDown} size={11} />
              </span>
              <select
                aria-label={copy.artboard}
                value={concept}
                onChange={(event) => onPick(ARTIFACT_BOARDS[event.currentTarget.selectedIndex])}
              >
                {ARTIFACT_BOARDS.map((key, index) => (
                  <option key={key} value={key}>
                    {pageLabel(index)} · {copy.boards[key].title}
                  </option>
                ))}
              </select>
            </label>
            <ArtifactPreview key={concept} board={concept} demo={demo} />
            <div className="artifact-tool-dock" aria-hidden="true">
              <span className="artifact-selected-tool">
                <Stroke d={D.mousePointer} size={15} />
              </span>
              <Stroke d={D.hand} size={15} />
              <Stroke d={D.type} size={15} />
              <Stroke d={D.hash} size={15} />
              <Stroke d={D.stickyNote} size={15} />
              <Stroke d={D.pencilLine} size={15} />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

function ArtifactPreview({ board, demo }: { board: ArtifactBoard; demo: DemoData }) {
  const [preview, setPreview] = useState<WebsiteTheme | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const copy = demo.copy.artifact;
  const initialTheme = board === "dark" ? "dark" : "light";
  const playbackLabel = preview ? copy.stop : copy.play;

  return (
    <>
      <div className="artifact-toolbar">
        <button
          type="button"
          className="artifact-control"
          aria-label={playbackLabel}
          title={playbackLabel}
          onClick={() => setPreview(preview ? null : initialTheme)}
        >
          <Stroke d={preview ? D.stop : D.play} size={15} width={1.8} />
        </button>
        <span className="artifact-toolbar-icon" aria-hidden="true">
          <Stroke d={D.sliders} size={15} />
        </span>
        <button
          type="button"
          className="artifact-control"
          aria-label={copy.zoom}
          aria-pressed={zoomed}
          onClick={() => setZoomed(!zoomed)}
        >
          {zoomed ? "81%" : "65%"}
          <Stroke d={D.chevronDown} size={11} />
        </button>
      </div>
      <div className="artifact-canvas-body" data-zoomed={zoomed}>
        <figure className="artifact-artboard" data-board={board}>
          <figcaption>{copy.boards[board].title}</figcaption>
          <WebsiteArtboard
            demo={demo}
            mobile={board === "mobile"}
            theme={preview ?? initialTheme}
            onThemeChange={preview ? setPreview : undefined}
          />
        </figure>
      </div>
    </>
  );
}

function WebsiteArtboard({
  demo,
  mobile,
  theme,
  onThemeChange,
}: {
  demo: DemoData;
  mobile: boolean;
  theme: WebsiteTheme;
  onThemeChange?: (theme: WebsiteTheme) => void;
}) {
  const { nav, download, downloadMac, theme: themeCopy, hero } = demo.sitePreview;
  const chat = demo.chats[0];
  const nextTheme = theme === "light" ? "dark" : "light";
  const themeLabel = themeCopy.toggle
    .replace("{current}", themeCopy[theme])
    .replace("{next}", themeCopy[nextTheme]);
  const themeIcon = <Stroke d={theme === "light" ? D.moon : D.sun} size={12} />;

  return (
    <section className="artifact-website" data-theme={theme}>
      <header className="artifact-site-header">
        <BottegaWordmark />
        <div className="artifact-site-nav" aria-hidden="true">
          <span>
            {nav.features} <Stroke d={D.chevronDown} size={8} />
          </span>
          <span>{nav.changelog}</span>
          <span>GitHub</span>
        </div>
        {onThemeChange ? (
          <button
            type="button"
            className="artifact-site-theme"
            aria-label={themeLabel}
            onClick={() => onThemeChange(nextTheme)}
          >
            {themeIcon}
          </button>
        ) : (
          <span className="artifact-site-theme" aria-hidden="true">
            {themeIcon}
          </span>
        )}
        <span className="artifact-site-download">{download}</span>
      </header>

      <div className="artifact-site-hero">
        <div className="artifact-site-intro">
          <h3>
            <span className="hero-title-line">{hero.title[0]}</span>{" "}
            <span className="hero-title-line">{hero.title[1]}</span>
          </h3>
          <p>{hero.description}</p>
          <span className="artifact-site-download" aria-hidden="true">
            {downloadMac}
          </span>
        </div>
        <div className="artifact-site-stage" aria-hidden="true">
          <div className="artifact-site-window">
            <aside className="artifact-site-sidebar">
              <span className="artifact-site-traffic">
                <i />
                <i />
                <i />
              </span>
              <BottegaWordmark />
              <div className="artifact-site-threads">
                {demo.chats.slice(0, 5).map((thread) => (
                  <div key={thread.id}>
                    {thread.project?.favicon ? (
                      <img
                        src={thread.project.favicon}
                        alt=""
                        width={7}
                        height={7}
                        className="artifact-site-thread-favicon"
                      />
                    ) : (
                      <i
                        className="artifact-site-thread-badge"
                        data-color={thread.project?.color ?? "muted"}
                      />
                    )}
                    <span>{thread.title}</span>
                    <small>{thread.age}</small>
                  </div>
                ))}
              </div>
            </aside>
            <div className="artifact-site-chat">
              <div className="artifact-site-thread">
                <AgentLogo backend={chat.agent} size={10} />
                <span>{chat.title}</span>
              </div>
              <p className="artifact-site-ask">{chat.ask}</p>
              <div className="artifact-site-attachment">
                <Stroke d={D.layoutTemplate} size={10} />
                <span>{demo.copy.artifact.title}</span>
              </div>
              <div className="artifact-site-composer">
                {demo.copy.chrome.askAnything}
                <Stroke d={D.arrowUp} size={10} />
              </div>
            </div>
          </div>
          {mobile ? null : (
            <div className="artifact-site-phone">
              <i />
              <AgentLogo backend={chat.agent} size={10} />
              <p>{chat.title}</p>
              <span>{demo.copy.artifact.title}</span>
            </div>
          )}
        </div>
        <div className="artifact-site-tabs" aria-hidden="true">
          <span>{hero.artifactChip}</span>
          <span>{mobile ? hero.chatChipCompact : hero.chatChip}</span>
        </div>
      </div>
    </section>
  );
}
