/**
 * [INPUT]: The shared createOnboardingSky, observeResize, useTheme's appearance, T3Wordmark, and WelcomePage's content.
 * [OUTPUT]: OnboardingScene — drifting dot-matrix sky, solid ground under the column, preview on the right, and one page frame for every step.
 * [POS]: apps/web/src/bottega/onboarding's layout shell; WelcomePage owns the steps.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createOnboardingSky, type OnboardingSky } from "@t3tools/shared/bottega/onboardingSky";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { T3Wordmark } from "../../components/T3Wordmark";
import { isElectron } from "../../env";
import { useTheme } from "../../hooks/useTheme";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";

const VEIL =
  "linear-gradient(90deg, var(--background) var(--onboarding-veil-edge), color-mix(in oklab, var(--background) 55%, transparent) calc(var(--onboarding-veil-edge) + 5rem), transparent calc(var(--onboarding-veil-edge) + 11.25rem))";

/**
 * Every step shares one frame, so moving between them never shifts the page: the same column
 * width, a header of the mark, title and a two-line lead, a body that fills the rest, and the
 * actions pinned at the bottom.
 */
export function OnboardingScene({
  step,
  preview,
  title,
  lead,
  body,
  actions,
}: {
  readonly step: string;
  readonly preview: ReactNode;
  readonly title: ReactNode;
  readonly lead: ReactNode;
  readonly body: ReactNode;
  readonly actions: ReactNode;
}) {
  const { resolvedTheme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const skyRef = useRef<OnboardingSky | null>(null);
  const [painted, setPainted] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the WebGL sky, which React does not render, for the scene's lifetime
  useEffect(() => {
    const canvas = canvasRef.current;
    const grid = gridRef.current;
    if (canvas === null || grid === null) return;
    const sky = createOnboardingSky(canvas, grid, setPainted);
    skyRef.current = sky;
    const stopObserving = observeResize(canvas.parentElement ?? canvas, sky.resize);
    return () => {
      stopObserving();
      sky.dispose();
      skyRef.current = null;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- recolors the WebGL sky when the appearance changes
  useEffect(() => {
    skyRef.current?.setAppearance(resolvedTheme);
  }, [resolvedTheme]);

  return (
    // overflow-clip, not overflow-hidden: a hidden overflow is still a scroll container, so a
    // focus or scroll-into-view could scroll the scene and strand the header out of reach.
    <div
      data-onboarding-step={step}
      className="relative isolate m-auto flex max-h-[47.5rem] min-h-0 w-full max-w-[75rem] flex-1 flex-col overflow-clip bg-background [--onboarding-veil-edge:33.5rem]"
    >
      {/* The sky fades in once; its dots then drift slowly. A fixed grid of gaps sits on top. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-30 overflow-hidden">
        <canvas
          ref={canvasRef}
          data-painted={painted || undefined}
          className="absolute top-0 left-0 bg-background [image-rendering:pixelated] opacity-0 data-painted:opacity-100 motion-safe:transition-opacity motion-safe:duration-1000"
        />
        <div ref={gridRef} className="absolute inset-0" />
      </div>
      {/* Solid ground under the text column, open sky behind the product. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-background lg:bg-transparent"
        style={{ backgroundImage: VEIL }}
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 max-lg:hidden">
        {preview}
      </div>
      <div className={cn("h-13 shrink-0", isElectron && "drag-region")} />
      {/* The column starts level with the preview window's top edge (6.5rem from the top). */}
      <div className="relative z-10 flex min-h-0 w-full max-w-140 flex-1 flex-col overflow-y-auto px-8 pt-13 pb-11 lg:pl-18 [@media(max-height:40rem)]:pt-6 [@media(max-height:40rem)]:pb-6">
        <div
          key={step}
          className="flex min-h-0 w-full max-w-110 flex-1 flex-col motion-safe:transition-[opacity,translate] motion-safe:duration-500 motion-safe:ease-out motion-safe:starting:translate-y-3 motion-safe:starting:opacity-0 [@media(max-height:40rem)]:shrink-0"
        >
          <header className="shrink-0">
            {/* The mark sits on the theme's primary color, unlike the fixed app icon image. */}
            <div className="mb-6 grid size-11 place-items-center rounded-(--bottega-radius-lg) bg-primary text-primary-foreground">
              <T3Wordmark className="size-6" aria-hidden />
            </div>
            <h1 className="text-3xl leading-8.5 font-semibold tracking-tight text-foreground">
              {title}
            </h1>
            {/* Two lines tall on every step, so the body starts at the same height. */}
            <p className="mt-3 line-clamp-2 h-11 text-sm leading-5.5 text-muted-foreground">
              {lead}
            </p>
          </header>
          <div className="mt-6 -mx-2.5 flex min-h-0 flex-1 flex-col">{body}</div>
          <div className="mt-6 flex h-9 shrink-0 items-center gap-2">{actions}</div>
        </div>
      </div>
    </div>
  );
}
