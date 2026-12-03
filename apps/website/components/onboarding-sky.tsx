"use client";

/**
 * [INPUT]: Uses createOnboardingSky from @t3tools/shared/bottega/onboardingSky and browser observers.
 * [OUTPUT]: Exports OnboardingSky supporting auto theme sync or a fixed light/dark appearance.
 * [POS]: Shared lightweight WebGL dot-matrix sky layer used by HeroSky and DownloadSection without pulling Hero previews into other routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createOnboardingSky } from "@t3tools/shared/bottega/onboardingSky";
import { useEffect, useRef, useState } from "react";

export function OnboardingSky({
  appearance = "auto",
  className = "",
}: {
  appearance?: "auto" | "light" | "dark";
  className?: string;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [painted, setPainted] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the canvas renderer and its browser observers to this container
  useEffect(() => {
    const layer = layerRef.current;
    const canvas = canvasRef.current;
    const grid = gridRef.current;
    if (!layer || !canvas || !grid || !window.ResizeObserver || !window.IntersectionObserver)
      return;

    const sky = createOnboardingSky(canvas, grid, setPainted);
    sky.setAnimating(false);

    const root = document.documentElement;
    const syncAppearance = () =>
      sky.setAppearance(
        appearance === "auto" ? (root.dataset.theme === "dark" ? "dark" : "light") : appearance,
      );
    syncAppearance();
    sky.resize();

    let appearanceObserver: MutationObserver | null = null;
    if (appearance === "auto") {
      appearanceObserver = new MutationObserver(syncAppearance);
      appearanceObserver.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    }
    const size = new ResizeObserver(sky.resize);
    size.observe(layer);
    const intersection = new IntersectionObserver(([entry]) =>
      sky.setAnimating(entry?.isIntersecting ?? false),
    );
    intersection.observe(layer);

    return () => {
      appearanceObserver?.disconnect();
      size.disconnect();
      intersection.disconnect();
      sky.dispose();
    };
  }, [appearance]);

  return (
    <div
      className={className ? `hero-sky ${className}` : "hero-sky"}
      aria-hidden="true"
      data-painted={painted || undefined}
      ref={layerRef}
    >
      <canvas ref={canvasRef} />
      <div className="hero-sky-grid" ref={gridRef} />
    </div>
  );
}
