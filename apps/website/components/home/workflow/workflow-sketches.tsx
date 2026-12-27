"use client";

/**
 * [INPUT]: Uses WorkflowStepId and localized step title/description copy.
 * [OUTPUT]: Exports WorkflowSlideSketch rendering each stage's baked-in hand-drawn terracotta arrow SVG and tilted Caveat highlighter ink note.
 * [POS]: Per-slide annotation layer inside WorkflowAtelierShowcase so notes glide 1:1 with their own product window without jumping.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CSSProperties } from "react";
import type { WorkflowStepId } from "./workflow-showcase";

interface SketchConfig {
  readonly paths: ReadonlyArray<{
    readonly d: string;
    readonly strokeWidth: number;
    readonly join?: "round";
  }>;
  readonly noteStyle: CSSProperties;
  readonly belowStage?: boolean;
}

/* Coordinates live in the 860×572 natural stage space so arrows track live product elements 1:1. */
const SKETCHES: Record<WorkflowStepId, SketchConfig> = {
  /* Gesture 1: Solid hand-inked loop-de-loop -> Core field limits table */
  docs: {
    paths: [
      {
        d: "M 738 504 C 782 506, 816 476, 804 436 C 792 404, 758 416, 768 444 C 778 470, 806 422, 756 356",
        strokeWidth: 2.25,
      },
      { d: "M 753 371 L 755 355 L 769 363", strokeWidth: 2.3, join: "round" },
    ],
    noteStyle: { left: "37.6%", top: "81.6%", width: "45.5%" },
  },
  /* Gesture 2: Graceful calligraphic S-wave sweep -> Explore Canvas screen */
  canvas: {
    paths: [
      {
        d: "M 295 375 C 324 385, 340 353, 352 330 C 360 316, 365 308, 373 299",
        strokeWidth: 2.25,
      },
      { d: "M 358 302 L 374 298 L 370 314", strokeWidth: 2.3, join: "round" },
    ],
    noteStyle: { left: "2.2%", top: "55.2%", width: "32.0%" },
  },
  /* Gesture 3: Airy solid loop-de-loop -> live Pine Loop iPhone simulator */
  device: {
    paths: [
      {
        d: "M 321 400 C 356 414, 401 406, 399 371 C 397 338, 354 340, 356 373 C 358 406, 410 392, 448 310",
        strokeWidth: 2.25,
      },
      { d: "M 434 318 L 449 309 L 450 325", strokeWidth: 2.3, join: "round" },
    ],
    noteStyle: { left: "2.2%", top: "60.4%", width: "35.8%" },
  },
  /* Gesture 4: Clean architectural upward C-arc -> Signal online? decision hex */
  review: {
    paths: [
      { d: "M 543 416 C 551 379, 530 351, 504 322", strokeWidth: 2.25 },
      { d: "M 502 337 L 503 321 L 517 328", strokeWidth: 2.3, join: "round" },
    ],
    noteStyle: { left: "50.8%", top: "73.5%", width: "39.0%" },
  },
  /* Gesture 5: Two-pronged branch arrow from pure gallery paper below the 4-window collage -> Sheets & Slides */
  data: {
    paths: [
      { d: "M 186 594 C 164 584, 158 572, 168 558", strokeWidth: 2.25 },
      { d: "M 157 567 L 169 556 L 174 571", strokeWidth: 2.2, join: "round" },
      { d: "M 702 602 C 734 596, 756 582, 760 562", strokeWidth: 2.25 },
      { d: "M 749 573 L 760 560 L 768 575", strokeWidth: 2.2, join: "round" },
    ],
    noteStyle: { left: "16.5%", top: "102.8%", width: "65.0%" },
    belowStage: true,
  },
  /* Gesture 6: Wide expressive upward J-hook curve -> Fix · Add to chat action */
  pr: {
    paths: [
      { d: "M 702 486 C 766 490, 808 448, 782 374", strokeWidth: 2.25 },
      { d: "M 773 387 L 782 372 L 793 384", strokeWidth: 2.3, join: "round" },
    ],
    noteStyle: { left: "36.8%", top: "76.8%", width: "44.0%" },
  },
};

export function WorkflowSlideSketch({
  stepId,
  title,
  description,
  isClone,
}: {
  stepId: WorkflowStepId;
  title: string;
  description: string;
  isClone: boolean;
}) {
  const sketch = SKETCHES[stepId];

  return (
    <div
      className="wfa-sketch"
      data-below={sketch.belowStage ? "true" : undefined}
      aria-hidden={isClone ? "true" : undefined}
      data-markdown-ignore={isClone ? "true" : undefined}
    >
      <svg className="wfa-arrow-svg" viewBox="0 0 860 572" fill="none" aria-hidden="true">
        {sketch.paths.map((stroke) => (
          <path
            key={stroke.d}
            d={stroke.d}
            stroke="currentColor"
            strokeWidth={stroke.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin={stroke.join}
          />
        ))}
      </svg>

      <div
        className={sketch.belowStage ? "wfa-ink-note wfa-ink-note--below" : "wfa-ink-note"}
        style={sketch.noteStyle}
      >
        <div className="wfa-note-title">
          <span>{title}</span>
          <svg
            className="wfa-note-uline"
            viewBox="0 0 120 8"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M1 5.5 C 34 2.2, 86 2.6, 119 4.8"
              stroke="currentColor"
              strokeOpacity="0.45"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <p className="wfa-note-body">{description}</p>
      </div>
    </div>
  );
}
