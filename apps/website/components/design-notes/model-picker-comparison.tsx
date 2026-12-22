/**
 * [INPUT]: Localized playback labels, four synchronized picker clips, site appearance, and motion preferences.
 * [OUTPUT]: Plays the comparison once in view and supports manual play, pause, resume, and replay.
 * [POS]: Client interaction inside the server-rendered model picker design note.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../icons";

type Playback = "waiting" | "playing" | "paused" | "ended" | "unavailable";

export function ModelPickerComparison({
  description,
  controls,
}: {
  description: string;
  controls: SiteCatalog["designNotes"]["controls"];
}) {
  const movie = useRef<HTMLVideoElement>(null);
  const position = useRef(0);
  const [source, setSource] = useState<string>();
  const [visible, setVisible] = useState(false);
  const [playback, setPlayback] = useState<Playback>("waiting");
  const [hasPlayed, setHasPlayed] = useState(false);

  useEffect(() => {
    const video = movie.current!;
    const root = document.documentElement;
    const compact = matchMedia("(max-width: 780px)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");

    function selectClip() {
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
            // A stacked comparison can be taller than the phone's viewport.
            const height = Math.min(entry.boundingClientRect.height, window.innerHeight);
            ready = inView && entry.intersectionRect.height >= height * 0.75;
            syncVisibility();
          },
          { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
        );
    const appearance = new MutationObserver(selectClip);
    appearance.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    observer?.observe(video);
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
  }, [source, visible, playback]);

  const ended = playback === "ended";
  const playing = playback === "playing";
  const action = ended ? "replay" : playing ? "pause" : hasPlayed ? "resume" : "play";

  function togglePlayback() {
    if (ended) {
      position.current = 0;
      movie.current!.currentTime = 0;
    }
    setPlayback(playing ? "paused" : "playing");
  }

  return (
    <figure className="picker-comparison" aria-label={description}>
      <figcaption>
        <span>T3 Code</span>
        <span>Bottega</span>
      </figcaption>
      <div className="picker-media">
        <video
          ref={movie}
          src={source}
          muted
          playsInline
          preload={hasPlayed ? "auto" : "none"}
          aria-hidden="true"
          data-visible={hasPlayed && playback !== "unavailable"}
          onLoadedMetadata={({ currentTarget }) => {
            if (position.current) {
              currentTarget.currentTime = Math.min(position.current, currentTarget.duration);
              position.current = 0;
            }
          }}
          onPlaying={() => setHasPlayed(true)}
          onEnded={() => setPlayback("ended")}
          onError={() => setPlayback("unavailable")}
        />
      </div>
      {source && playback !== "unavailable" && (
        <button
          className="picker-control"
          type="button"
          aria-label={controls[action]}
          data-playback={playback}
          onClick={togglePlayback}
        >
          <span>
            <Stroke
              d={ended ? D.rotateCcw : playing ? "M8 5v14M16 5v14" : D.play}
              size={15}
              width={1.75}
            />
            {ended && <span>{controls.replay}</span>}
          </span>
        </button>
      )}
    </figure>
  );
}
