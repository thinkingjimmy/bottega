/**
 * [INPUT]: Current resolved appearance and @t3tools/shared/bottega/onboardingSky renderer.
 * [OUTPUT]: Whisper top diagonal halftone sky wash for the Connect signed-out stage.
 * [POS]: Ambient background layer behind ConnectSignedOutView (Option B3).
 * [PROTOCOL]: Update this header when making changes.
 */

import { createOnboardingSky, type OnboardingSky } from "@t3tools/shared/bottega/onboardingSky";
import { useEffect, useRef } from "react";

import { useTheme } from "~/hooks/useTheme";

export function ConnectSkyWash() {
  const { resolvedTheme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const skyRef = useRef<OnboardingSky | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives imperative canvas sky animation and window resize listener while mounted
  useEffect(() => {
    const canvas = canvasRef.current;
    const grid = gridRef.current;
    if (!canvas || !grid) return;

    const sky = createOnboardingSky(canvas, grid, () => {});
    skyRef.current = sky;
    sky.setAppearance(resolvedTheme);
    sky.resize();

    const handleResize = () => sky.resize();
    window.addEventListener("resize", handleResize);
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    sky.setAnimating(!reducedMotion?.matches);
    return () => {
      window.removeEventListener("resize", handleResize);
      sky.dispose();
      skyRef.current = null;
    };
  }, [resolvedTheme]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      style={{
        maskImage:
          "radial-gradient(ellipse 48% 88% at 50% 0%, black 0%, rgba(0, 0, 0, 0.45) 54%, transparent 100%)",
        WebkitMaskImage:
          "radial-gradient(ellipse 48% 88% at 50% 0%, black 0%, rgba(0, 0, 0, 0.45) 54%, transparent 100%)",
      }}
    >
      <div className="relative h-[280px] w-full opacity-22 dark:opacity-32">
        <canvas ref={canvasRef} className="block size-full" />
        <div ref={gridRef} className="absolute inset-0" />
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-background/15 via-background/75 to-background" />
    </div>
  );
}
