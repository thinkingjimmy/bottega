"use client";

/**
 * [INPUT]: Uses WorkflowStepId and localized step title/description copy.
 * [OUTPUT]: Exports WorkflowNote for both layouts and WorkflowSlideSketch for each slide’s ink arrows and caption.
 * [POS]: Positions freehand arrows beside the localized captions on the workflow slides.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { WorkflowStepId } from "./workflow-showcase";

interface SketchAnchors {
  readonly x: number;
  readonly y: number;
  readonly title: DOMRect;
  readonly tip: number;
}

interface SketchConfig {
  readonly noteStyle: CSSProperties;
  readonly target?: string;
  readonly draw: (anchors: SketchAnchors) => string;
}

// Keep the freehand curves in the product window's 860 × 572 coordinate system.
// Leave a small gap beside the words, independent of the caption's available width.
const INK_GAP = 17;
const SKETCHES: Record<WorkflowStepId, SketchConfig> = {
  docs: {
    noteStyle: { left: "37.6%", bottom: "2.2%", width: "52%" },
    target: ".wf-docs-table",
    draw: ({ x, y, tip }) =>
      `M ${x} ${y} C ${x + 48} ${y - 2} 818 480 804 431 C 794 398 759 412 768 440
       C 778 466 808 422 754 ${tip} m -2 17 l 2 -17 14 9`,
  },
  canvas: {
    noteStyle: { left: "2.2%", top: "55.2%", width: "32%" },
    draw: ({ x, y }) => `M ${x} ${y} C ${x + 52} ${y + 21} 340 314 374 298 m -16 3 l 16 -3 -5 16`,
  },
  device: {
    noteStyle: { left: "2.2%", top: "56.6%", width: "34%" },
    draw: ({ x, y }) =>
      `M ${x} ${y} C ${x + 52} ${y + 20} 415 407 395 361 C 384 334 351 350 360 369
       C 372 394 425 348 449 309 m -15 9 l 15 -9 1 16`,
  },
  review: {
    noteStyle: { left: "50.8%", top: "73.5%", width: "39%" },
    draw: ({ title }) => {
      const x = title.left + title.width * 0.52;
      return `M ${x} ${title.top - 12} C ${x + 8} 377 524 346 503 325 m -1 16 l 1 -16 15 6`;
    },
  },
  data: {
    noteStyle: { left: "17.5%", top: "102.8%", width: "65%" },
    draw: ({ title }) => {
      const y = title.top + title.height / 2;
      return `M ${title.left - INK_GAP} ${y} C 216 619 159 604 169 563 m -12 10 l 12 -10 5 15
              M ${title.right + INK_GAP} ${y - 4} C 638 613 738 626 760 573 m -12 9 l 12 -9 6 15`;
    },
  },
  pr: {
    noteStyle: { left: "36.8%", top: "76.8%", width: "44%" },
    target: ".wf-pr-comment-actions",
    draw: ({ x, y, tip }) =>
      `M ${x} ${y} C 763 501 801 475 827 438 C 850 406 853 ${tip + 20} 820 ${tip} m 6 14 l -6 -14 15 -1`,
  },
};

interface WorkflowNoteProps {
  title: string;
  description: string;
}

export function WorkflowNote({ title, description }: WorkflowNoteProps) {
  return (
    <>
      <div className="wfa-note-title">
        {title}
        <svg
          className="wfa-note-uline"
          viewBox="0 0 200 10"
          preserveAspectRatio="none"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M2 6.1C35 1 93 -1.2 152 1.6C167 2 194 4.3 199 5.5Q200 6.2 194 6.2C125 3.6 51 5.7 5 9.6Q-2 10.2 2 6.1Z" />
        </svg>
      </div>
      <p className="wfa-note-body">{description}</p>
    </>
  );
}

export function WorkflowSlideSketch({
  stepId,
  title,
  description,
  isClone,
}: WorkflowNoteProps & {
  stepId: WorkflowStepId;
  isClone: boolean;
}) {
  const sketch = SKETCHES[stepId];
  const layerRef = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState("");

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const arrow = layer?.querySelector<SVGSVGElement>(".wfa-arrow-svg");
    const heading = layer?.querySelector(".wfa-note-title");
    const body = layer?.querySelector(".wfa-note-body");
    if (!layer || !arrow || !heading || !body) return;
    const target = sketch.target && layer.closest(".wfa-slide")?.querySelector(sketch.target);
    const text = document.createRange();

    // Measure the first line of ink, not the paragraph's box. The SVG translates
    // with the carousel and scales with the window, so map back to its viewBox.
    const observer = new ResizeObserver(() => {
      if (!layer.clientWidth) return;
      const frame = arrow.getScreenCTM();
      text.selectNodeContents(body);
      const first = text.getClientRects()[0];
      if (!frame || !first) return;
      const m = frame.inverse();
      const local = (r: DOMRect) =>
        new DOMRect(r.left * m.a + m.e, r.top * m.d + m.f, r.width * m.a, r.height * m.d);
      const line = local(first);
      setPath(
        sketch.draw({
          x: line.right + INK_GAP,
          y: line.top + line.height / 2,
          title: local(heading.getBoundingClientRect()),
          tip: target ? local(target.getBoundingClientRect()).bottom + 5 : 0,
        }),
      );
    });
    observer.observe(layer);
    observer.observe(heading);
    observer.observe(body);
    if (target) observer.observe(target);
    return () => observer.disconnect();
  }, [sketch, title, description]);

  return (
    <div
      ref={layerRef}
      className="wfa-sketch"
      aria-hidden={isClone ? "true" : undefined}
      data-markdown-ignore={isClone ? "true" : undefined}
    >
      <svg
        className="wfa-arrow-svg"
        viewBox="0 0 860 572"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>

      <div className="wfa-ink-note" style={sketch.noteStyle}>
        <WorkflowNote title={title} description={description} />
      </div>
    </div>
  );
}
