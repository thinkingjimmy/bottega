/**
 * [INPUT]: Uses the WebGL foldable scene, the CSS 3D Lab fallback, and the shared story and autoplay controls.
 * [OUTPUT]: Exports FoldableStory with a one-shot unfolding animation and a replay control.
 * [POS]: Interactive foldable phone demonstration in the Trust section.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { FigureCard, Story } from "../story";
import styles from "./foldable-device.module.css";
import type { FoldableScene } from "./foldable/scene";

export function FoldableStory({
  copy,
  locale,
  readMore,
  cover,
  inner,
}: {
  copy: SiteCatalog["home"]["trust"]["foldables"];
  locale: Locale;
  readMore: string;
  cover: ReactNode;
  inner: ReactNode;
}) {
  const { frame, play, run, ended, replay, markEnded } = usePlayWhenSeen();
  const state = play ? (ended ? "open" : "opening") : "closed";
  const viewport = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<FoldableScene | null>(null);
  const [renderer, setRenderer] = useState<"poster" | "loading" | "css">("poster");
  const complete = useEffectEvent(markEnded);

  useEffect(() => {
    const host = viewport.current;
    if (!host) return;
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    let observer: IntersectionObserver | undefined;
    let controller: AbortController | undefined;
    let instance: FoldableScene | undefined;

    function release() {
      observer?.disconnect();
      controller?.abort();
      instance?.dispose();
      instance = undefined;
    }

    function load() {
      if (!host) return;
      setRenderer("loading");
      const active = new AbortController();
      controller = active;
      const fallback = () => {
        if (active.signal.aborted) return;
        release();
        setScene(null);
        setRenderer("css");
      };
      void import("./foldable/scene")
        .then(({ createFoldableScene }) => {
          active.signal.throwIfAborted();
          return createFoldableScene(host, locale, active.signal, fallback);
        })
        .then((next) => {
          if (active.signal.aborted) {
            next.dispose();
            return;
          }
          instance = next;
          setScene(next);
        })
        .catch(fallback);
    }

    function prepare() {
      release();
      setScene(null);
      setRenderer("poster");
      if (!motion.matches || !host) return;
      if (!("IntersectionObserver" in window)) {
        load();
        return;
      }
      observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting) return;
          observer?.disconnect();
          load();
        },
        { rootMargin: "520px 0px" },
      );
      observer.observe(host);
    }

    prepare();
    motion.addEventListener("change", prepare);
    return () => {
      motion.removeEventListener("change", prepare);
      release();
    };
  }, [locale]);

  useEffect(() => {
    if (!play) return;
    return scene?.play(complete);
  }, [play, run, scene]);

  return (
    <Story
      number="05"
      eyebrow={copy.eyebrow}
      title={copy.title}
      body={copy.body}
      locale={locale}
      readMore={readMore}
      figure={
        <FigureCard
          position="50% 65%"
          fill
          controls={
            (ended || run > 0) && (
              <button
                type="button"
                className="figure-playback"
                aria-label={copy.replay}
                title={copy.replay}
                onClick={replay}
              >
                <Stroke d={D.rotateCcw} size={17} />
              </button>
            )
          }
        >
          <div
            className={styles.scene}
            ref={frame}
            data-fold-state={state}
            data-renderer={scene ? "webgl" : renderer}
            inert
          >
            <div className={styles.viewport} ref={viewport} />
            <div className={styles.device} key={run}>
              <div
                className={styles.view}
                onAnimationEnd={(event) => {
                  if (event.target === event.currentTarget) markEnded();
                }}
              >
                <div className={styles.slide}>
                  {(["left", "right"] as const).map((half) => (
                    <div key={half} className={`${styles.half} ${styles[half]}`}>
                      <div className={`${styles.face} ${styles.screen}`}>
                        <div className={styles.display}>
                          <div className={styles.innerApp}>{inner}</div>
                        </div>
                      </div>
                      <span className={`${styles.face} ${styles.core}`} />
                      <div className={`${styles.face} ${styles.back}`}>
                        {half === "left" ? <div className={styles.glass}>{cover}</div> : null}
                      </div>
                      <span className={`${styles.edge} ${styles.top}`} />
                      <span className={`${styles.edge} ${styles.bottom}`} />
                      <span className={`${styles.edge} ${styles.outer}`} />
                    </div>
                  ))}
                  <span className={styles.spine} />
                </div>
              </div>
            </div>
          </div>
        </FigureCard>
      }
    />
  );
}
