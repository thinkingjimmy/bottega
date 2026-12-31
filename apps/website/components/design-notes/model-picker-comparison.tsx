/**
 * [INPUT]: Localized playback labels, four synchronized picker clips, site appearance, and motion preferences.
 * [OUTPUT]: Follows the active picker on mobile and preserves playback across viewer and appearance changes.
 * [POS]: Client interaction inside the server-rendered model picker design note.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { modelPickerSide, type ComparisonSide } from "@/lib/design-notes";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";
import { Comparison } from "./comparison";

type Playback = "waiting" | "playing" | "paused" | "ended" | "unavailable";

export function ModelPickerComparison({
  copy,
  controls,
}: {
  copy: SiteCatalog["designNotes"]["modelPicker"];
  controls: SiteCatalog["designNotes"]["controls"];
}) {
  const frame = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [time, setTime] = useState(0);
  const [selected, setSelected] = useState<ComparisonSide>();
  const [duration, setDuration] = useState(0);
  const movie = useRef<HTMLVideoElement>(null);
  const position = useRef(0);
  const [source, setSource] = useState<string>();
  const [visible, setVisible] = useState(false);
  const [playback, setPlayback] = useState<Playback>("waiting");
  const [hasPlayed, setHasPlayed] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const compact = matchMedia("(max-width: 780px)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");

    function selectClip() {
      const video = movie.current!;
      const theme = root.dataset.theme === "dark" ? "dark" : "light";
      const next = `/design-notes/model-picker-${theme}${compact.matches ? "-mobile" : ""}.mp4`;
      if (video.getAttribute("src") === next) return;
      // Each encoding has the same timeline, including the last still frame.
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) position.current = video.currentTime;
      setSource(next);
    }

    function respectMotion() {
      if (reduced.matches) {
        setPlayback((state) => (state === "waiting" || state === "playing" ? "paused" : state));
      }
    }

    let inView = !("IntersectionObserver" in window);
    let ready = inView;
    const syncVisibility = () => {
      setVisible(inView && !document.hidden);
      if (ready && !document.hidden)
        setPlayback((state) => (state === "waiting" ? "playing" : state));
    };
    const observer = inView
      ? null
      : new IntersectionObserver(
          ([entry]) => {
            inView = entry.isIntersecting;
            // Observe the visible panel, not the full height of the portrait clip.
            const height = Math.min(entry.boundingClientRect.height, window.innerHeight);
            ready = inView && entry.intersectionRect.height >= height * 0.75;
            syncVisibility();
          },
          { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
        );
    const appearance = new MutationObserver(selectClip);
    appearance.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    observer?.observe(frame.current!);
    compact.addEventListener("change", selectClip);
    reduced.addEventListener("change", respectMotion);
    document.addEventListener("visibilitychange", syncVisibility);
    selectClip();
    respectMotion();
    syncVisibility();
    return () => {
      appearance.disconnect();
      observer?.disconnect();
      compact.removeEventListener("change", selectClip);
      reduced.removeEventListener("change", respectMotion);
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  useEffect(() => {
    const video = movie.current!;
    if (!source || !visible || playback !== "playing") return;
    let active = true;
    video.play().catch((error: DOMException) => {
      if (active && error.name !== "AbortError") {
        setPlayback(error.name === "NotAllowedError" ? "paused" : "unavailable");
      }
    });
    return () => {
      active = false;
      video.pause();
    };
  }, [source, visible, playback, expanded]);

  const ended = playback === "ended";
  const playing = playback === "playing";
  const action = ended ? "replay" : playing ? "pause" : hasPlayed ? "resume" : "play";

  function togglePlayback() {
    if (ended) {
      setSelected(undefined);
      setTime(0);
      position.current = 0;
      movie.current!.currentTime = 0;
    }
    setPlayback(playing ? "paused" : "playing");
  }

  function setViewerOpen(open: boolean) {
    const video = movie.current!;
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      position.current = video.currentTime;
      setTime(video.currentTime);
    }
    setExpanded(open);
    if (open) dialog.current!.showModal();
  }

  const player = (
    <video
      ref={movie}
      src={source}
      muted
      playsInline
      preload={hasPlayed || expanded ? "auto" : "none"}
      aria-hidden="true"
      data-visible={hasPlayed && playback !== "unavailable"}
      onLoadedMetadata={({ currentTarget }) => {
        setDuration(currentTarget.duration);
        if (position.current) {
          currentTarget.currentTime = Math.min(position.current, currentTarget.duration);
          position.current = 0;
        }
        setTime(currentTarget.currentTime);
      }}
      onTimeUpdate={({ currentTarget }) => {
        if (currentTarget.readyState < HTMLMediaElement.HAVE_METADATA) return;
        // Only the enlarged viewer needs continuous updates for its scrubber.
        const next = currentTarget.currentTime;
        if (expanded || modelPickerSide(next) !== modelPickerSide(time)) setTime(next);
      }}
      onPlaying={() => setHasPlayed(true)}
      onSeeked={() => setHasPlayed(true)}
      onEnded={() => setPlayback("ended")}
      onError={() => setPlayback("unavailable")}
    />
  );
  const icon = (
    <Stroke d={ended ? D.rotateCcw : playing ? "M8 5v14M16 5v14" : D.play} size={16} width={1.75} />
  );

  return (
    <Comparison
      id="model-picker"
      copy={copy}
      selection={{ side: modelPickerSide(time, selected), onSelect: setSelected }}
    >
      <figure className="picker-comparison" aria-label={copy.description}>
        <div className="picker-media" ref={frame}>
          <div className="picker-clip">{!expanded && player}</div>
          {source && playback !== "unavailable" && (
            <>
              <button
                className="picker-control"
                type="button"
                aria-label={controls[action]}
                data-playback={playback}
                onClick={togglePlayback}
              >
                <span>{icon}</span>
              </button>
              <button
                type="button"
                className="picker-enlarge"
                aria-label={controls.enlarge}
                aria-haspopup="dialog"
                onClick={() => setViewerOpen(true)}
              >
                <Stroke d="M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6" width={1.8} />
              </button>
            </>
          )}
        </div>
        <dialog
          className="picker-viewer"
          ref={dialog}
          aria-label={copy.label}
          onClose={() => setViewerOpen(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}
        >
          <div className="picker-title">
            {copy.label}
            <button
              type="button"
              aria-label={controls.close}
              onClick={() => dialog.current!.close()}
            >
              <Stroke d={D.x} size={20} />
            </button>
          </div>
          <div className="picker-labels">
            <span>T3 Code</span>
            <span>Bottega</span>
          </div>
          <div className="picker-media">
            {expanded && player}
            <button
              type="button"
              className="picker-control"
              onClick={togglePlayback}
              aria-hidden="true"
              tabIndex={-1}
            />
          </div>
          <div className="picker-toolbar">
            <button type="button" aria-label={controls[action]} onClick={togglePlayback}>
              {icon}
            </button>
            <input
              type="range"
              aria-label={controls.seek}
              min={0}
              max={duration}
              step="any"
              value={time}
              aria-valuetext={formatTime(time)}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                movie.current!.currentTime = value;
                setSelected(undefined);
                setTime(value);
                if (ended) setPlayback("paused");
              }}
            />
            <span className="mono">
              {formatTime(time)} / {formatTime(duration)}
            </span>
          </div>
        </dialog>
      </figure>
    </Comparison>
  );
}

function formatTime(seconds: number) {
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}
