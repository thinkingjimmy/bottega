/**
 * [INPUT]: The current presentation, its orientation and a lazy-loaded foldable scene.
 * [OUTPUT]: One cancellable animation, with a CSS version for browsers without WebGL.
 * [POS]: Mounted only while the user opens or closes the folding phone.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, type CSSProperties } from "react";
import { usePresentation } from "../presentation";
import type { FoldableScene } from "./scene";

export type Motion = "idle" | "prepare" | "model" | "swing";

export function FoldAnimation({
  closing,
  reading,
  motion,
  setMotion,
}: {
  closing: boolean;
  reading: boolean;
  motion: Motion;
  setMotion: (motion: Motion) => void;
}) {
  const { slide, progress, locale } = usePresentation();
  const host = useRef<HTMLDivElement>(null);
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const status = progress === "done" ? "done" : "draft";
  const row = reading ? slide + 1 : 0;
  const source = `/features/remote-control/${theme}-${status}-${locale}.webp`;
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const controller = new AbortController();
    const { signal } = controller;
    let scene: FoldableScene | undefined;
    const finish = () => {
      if (!signal.aborted) setMotion("idle");
    };
    let timer = window.setTimeout(finish, 6500);
    async function play(host: HTMLDivElement) {
      try {
        const { createFoldableScene } = await import("./scene");
        if (signal.aborted) return;
        scene = await createFoldableScene(host, source, row, closing, signal, finish);
        if (signal.aborted) {
          scene.dispose();
          return;
        }
        window.clearTimeout(timer);
        setMotion("model");
        scene.play(finish);
      } catch {
        if (signal.aborted) return;
        window.clearTimeout(timer);
        setMotion("swing");
        timer = window.setTimeout(finish, 1400);
      }
    }
    void play(node);
    return () => {
      controller.abort();
      scene?.dispose();
      window.clearTimeout(timer);
    };
  }, [closing, source, row, setMotion]);
  return (
    <>
      <div className="hinge-cinema" ref={host} aria-hidden="true" />
      {motion === "swing" && (
        <div
          className="hinge-css"
          data-close={closing}
          style={
            { "--screen": `url("${source}")`, "--offset": `${(row * 100) / 3}%` } as CSSProperties
          }
          aria-hidden="true"
        >
          <div className="book-stage">
            <div className="book-gate">
              <div className="leaf left-leaf">
                <div className="leaf-inside">
                  <span className="glass-print" />
                </div>
                <div className="leaf-outside">
                  <span className="glass-print" />
                </div>
              </div>
              <div className="leaf right-leaf">
                <div className="leaf-inside">
                  <span className="glass-print" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
