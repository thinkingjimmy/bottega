"use client";

/**
 * [INPUT]: Uses the localized Canvas artifact copy, Weekend Atlas screen captures, and product icons.
 * [OUTPUT]: Exports the interactive Weekend Atlas Canvas with inline playback on desktop and a larger player on phones.
 * [POS]: Shared by the homepage workspace and the All-in-one mobile hero.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ARTIFACT_BOARDS, type ArtifactBoard } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";

type TrailOrigin = "explore" | "saved";
export type ArtifactLabels = Pick<SiteCatalog["demo"], "artifact" | "heroArtifact">;
export const mobileCanvasQuery = "(max-width: 560px)";

export function ProductArtifactPanel({
  open,
  session = 0,
  board,
  onPick,
  onClose,
  askHref,
  labels,
  playerRef,
}: {
  open: boolean;
  session?: number;
  board: ArtifactBoard | null;
  onPick: (board: ArtifactBoard) => void;
  onClose: () => void;
  askHref?: string;
  labels: ArtifactLabels;
  playerRef?: RefObject<HTMLDialogElement | null>;
}) {
  const { artifact: copy, heroArtifact } = labels;
  const concept = board ?? ARTIFACT_BOARDS[0];
  const localPlayer = useRef<HTMLDialogElement>(null);
  const player = playerRef ?? localPlayer;
  const pageLabel = (index: number) => copy.page.replace("{number}", String(index + 1));

  useEffect(() => {
    // The mobile dialog must release focus when the inline editor takes over.
    const mobile = window.matchMedia(mobileCanvasQuery);
    const closePlayer = () => player.current?.close();
    mobile.addEventListener("change", closePlayer);
    return () => mobile.removeEventListener("change", closePlayer);
  }, [player]);

  return (
    <div className="win-panel" data-state={open ? "open" : "closed"}>
      <aside
        className="win-panel-face"
        aria-label={heroArtifact.title}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="artifact-tabs">
          <span className="artifact-file-tab" title={heroArtifact.title} aria-hidden="true">
            <Stroke d={D.layoutTemplate} size={14} />
            <span className="win-title">{heroArtifact.title}</span>
          </span>
          <button
            type="button"
            className="artifact-mobile-play"
            aria-haspopup="dialog"
            onClick={() => player.current?.showModal()}
          >
            <Stroke d={D.play} size={15} width={1.8} />
            {copy.play}
          </button>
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
              <span className="win-title" title={heroArtifact.title}>
                {heroArtifact.title}
              </span>
              <Stroke d={D.chevronDown} size={12} />
            </span>
            <span className="artifact-editor-actions" aria-hidden="true">
              <Stroke d={D.history} size={15} width={1.7} />
              <Stroke d={D.messageCircle} size={15} width={1.7} />
              <span className="artifact-ask-agent">
                <span>
                  <Stroke d={D.message} size={15} width={1.7} />
                </span>
                <span className="artifact-ask-label">{copy.askAgent}</span>
              </span>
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
                    {pageLabel(index)} · {heroArtifact.boards[key].title}
                  </option>
                ))}
              </select>
            </label>
            <ArtifactPreview
              key={session}
              board={concept}
              onPick={onPick}
              labels={labels}
              player={player}
            />
            <div className="artifact-tool-dock">
              <span className="artifact-selected-tool">
                <Stroke d={D.mousePointer} size={15} />
              </span>
              <Stroke d={D.hand} size={15} />
              <Stroke d={D.type} size={15} />
              <Stroke d={D.hash} size={15} />
              <Stroke d={D.stickyNote} size={15} />
              <Stroke d={D.pencilLine} size={15} />
              <span className="artifact-ask-tool" aria-hidden="true">
                {copy.askAgent}
              </span>
              {askHref ? (
                <a className="artifact-ask-tool" href={askHref}>
                  {copy.askAgent}
                </a>
              ) : (
                <button type="button" className="artifact-ask-tool" onClick={onClose}>
                  {copy.askAgent}
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

function ArtifactPreview({
  board,
  onPick,
  labels,
  player,
}: {
  board: ArtifactBoard;
  onPick: (board: ArtifactBoard) => void;
  labels: ArtifactLabels;
  player: RefObject<HTMLDialogElement | null>;
}) {
  const [playing, setPlaying] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [trailOrigin, setTrailOrigin] = useState<TrailOrigin>("explore");
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const { artifact: copy, heroArtifact } = labels;
  const { boards } = heroArtifact;
  const playbackLabel = playing ? copy.stop : copy.play;
  const index = ARTIFACT_BOARDS.indexOf(board);
  const previous = ARTIFACT_BOARDS[(index + ARTIFACT_BOARDS.length - 1) % ARTIFACT_BOARDS.length];
  const next = ARTIFACT_BOARDS[(index + 1) % ARTIFACT_BOARDS.length];

  const navigate = (next: ArtifactBoard) => {
    if (next === "trail" && (board === "explore" || board === "saved")) {
      setTrailOrigin(board);
    }
    onPick(next);
  };

  return (
    <>
      <div className="artifact-toolbar">
        <button
          type="button"
          className="artifact-control"
          aria-label={playbackLabel}
          aria-pressed={playing}
          title={playbackLabel}
          onClick={() => setPlaying((current) => !current)}
        >
          <Stroke d={playing ? D.stop : D.play} size={15} width={1.8} />
        </button>
        <span className="artifact-toolbar-icon" aria-hidden="true">
          <Stroke d={D.sliders} size={15} />
        </span>
        <button
          type="button"
          className="artifact-control"
          aria-label={copy.zoom}
          aria-pressed={zoomed && !playing}
          onClick={() => {
            if (playing) {
              setPlaying(false);
              setZoomed(true);
              return;
            }
            setZoomed((current) => !current);
          }}
        >
          {zoomed && !playing ? "85%" : "50%"}
          <Stroke d={D.chevronDown} size={11} />
        </button>
      </div>
      <div className="artifact-canvas-body" data-playing={playing} data-zoomed={zoomed && !playing}>
        {playing || zoomed ? (
          <figure className="artifact-artboard">
            <figcaption>{boards[board].title}</figcaption>
            <AppScreenStage
              board={board}
              playing={playing}
              trailOrigin={trailOrigin}
              onNavigate={navigate}
              boardsCopy={boards}
            />
          </figure>
        ) : null}
        <div className="artifact-screen-strip">
          {ARTIFACT_BOARDS.map((screen) => {
            const selected = screen === board;
            const title = boards[screen].title;
            return (
              <figure className="artifact-screen-board" data-selected={selected} key={screen}>
                <figcaption>{title}</figcaption>
                <button
                  type="button"
                  className="artifact-screen-btn"
                  aria-pressed={selected}
                  aria-label={title}
                  onClick={() => {
                    navigate(screen);
                    if (window.matchMedia(mobileCanvasQuery).matches) {
                      player.current?.showModal();
                    }
                  }}
                >
                  <Image
                    src={`/app-screens/${screen}.webp`}
                    width={402}
                    height={874}
                    alt=""
                    priority
                  />
                </button>
              </figure>
            );
          })}
        </div>
      </div>
      <dialog
        ref={player}
        className="artifact-player"
        aria-label={heroArtifact.title}
        onClick={(event) => {
          if (event.target === event.currentTarget) player.current?.close();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") navigate(previous);
          if (event.key === "ArrowRight") navigate(next);
        }}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          swipeStart.current =
            event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={(event) => {
          const start = swipeStart.current;
          swipeStart.current = null;
          const touch = event.changedTouches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          if (Math.abs(dx) > Math.max(44, Math.abs(touch.clientY - start.y))) {
            navigate(dx < 0 ? next : previous);
          }
        }}
      >
        <div className="artifact-player-head">
          <span className="win-title">{heroArtifact.title}</span>
          <button
            type="button"
            className="artifact-player-close"
            aria-label={copy.stop}
            onClick={() => player.current?.close()}
          >
            <Stroke d={D.x} size={18} />
          </button>
        </div>
        <AppScreenStage
          board={board}
          playing
          trailOrigin={trailOrigin}
          onNavigate={navigate}
          boardsCopy={boards}
        />
        <div className="artifact-player-nav">
          <button
            type="button"
            aria-label={boards[previous].title}
            onClick={() => navigate(previous)}
          >
            <Stroke d={D.chevronLeft} size={18} />
          </button>
          <span aria-live="polite">{boards[board].title}</span>
          <button type="button" aria-label={boards[next].title} onClick={() => navigate(next)}>
            <Stroke d={D.chevronRight} size={18} />
          </button>
        </div>
      </dialog>
    </>
  );
}

function AppScreenStage({
  board,
  playing,
  trailOrigin,
  onNavigate,
  boardsCopy,
}: {
  board: ArtifactBoard;
  playing: boolean;
  trailOrigin: TrailOrigin;
  onNavigate: (next: ArtifactBoard) => void;
  boardsCopy: ArtifactLabels["heroArtifact"]["boards"];
}) {
  return (
    <div
      className="artifact-app-stage"
      data-playing={playing || undefined}
      data-selected={!playing || undefined}
    >
      <Image
        src={`/app-screens/${board}.webp`}
        width={402}
        height={874}
        alt={boardsCopy[board].title}
        priority
      />
      {playing ? (
        <>
          {board === "explore" ? (
            <button
              type="button"
              className="artifact-hotspot artifact-hotspot--pine-card"
              aria-label={`Pine Loop · ${boardsCopy.trail.title}`}
              onClick={() => onNavigate("trail")}
            />
          ) : null}
          {board === "trail" ? (
            <>
              <button
                type="button"
                className="artifact-hotspot artifact-hotspot--back"
                aria-label={boardsCopy[trailOrigin].title}
                onClick={() => onNavigate(trailOrigin)}
              />
              <button
                type="button"
                className="artifact-hotspot artifact-hotspot--bookmark"
                aria-label={boardsCopy.saved.title}
                onClick={() => onNavigate("saved")}
              />
            </>
          ) : null}
          {board === "saved" ? (
            <button
              type="button"
              className="artifact-hotspot artifact-hotspot--pine-row"
              aria-label={`Pine Loop · ${boardsCopy.trail.title}`}
              onClick={() => onNavigate("trail")}
            />
          ) : null}
          {ARTIFACT_BOARDS.map((tab, index) => (
            <button
              key={tab}
              type="button"
              className={`artifact-hotspot artifact-hotspot--tab artifact-hotspot--tab-${index}`}
              aria-label={boardsCopy[tab].title}
              aria-current={board === tab ? "page" : undefined}
              onClick={() => onNavigate(tab)}
            />
          ))}
        </>
      ) : null}
    </div>
  );
}
