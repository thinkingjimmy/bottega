/**
 * [INPUT]: Depends on Canvas 2D, measured canvas ports, and the independent Sketch pointer controller.
 * [OUTPUT]: Provides a square canvas filling the dialog interior, live selection, text overlay, and accurate brush cursor.
 * [POS]: Lazy canvas view; pointer transactions redraw only this surface, outside dialog-wide React state.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useSketchState } from "../platform";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { observeResize } from "../../../lib/observeResize";
import { useSketchTranslation as useAppTranslation } from "../platform";
import { elementBounds, topmostElement } from "../model/erasure/hit-test";
import { textMetricsPort } from "../render/text";
import { SketchPointer } from "./pointer";
import { SelectionHandles } from "./selection";
import { SketchTextEditor } from "./text-editor";
import type { SketchEditor } from "./state";
export function SketchSurface({ editor }: { editor: SketchEditor }) {
  const view = useSketchState(editor);
  const { t } = useAppTranslation();
  const well = useRef<HTMLDivElement>(null),
    board = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null),
    hover = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    frame = useRef<number | null>(null),
    sideRef = useRef(400);
  const [side, setSide] = useState(400);
  const scale = side / 1600;
  const pixelSide = Math.max(1, Math.min(1600, Math.round(side * window.devicePixelRatio)));
  const [pointer] = useState(() => new SketchPointer(editor));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind the DOM canvas and pointer capture to the controller
  useLayoutEffect(() => {
    pointer.bindPorts({
      board: () => board.current,
      side: () => sideRef.current,
      paint: () => {
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = null;
          const context = canvas.current?.getContext("2d");
          if (context) pointer.draw(context, context.canvas.width / 1600);
        });
      },
      cursor: (p) => {
        if (!cursor.current) return;
        const scale = sideRef.current / 1600;
        cursor.current.style.transform = "translate(" + p.x * scale + "px," + p.y * scale + "px)";
        cursor.current.style.visibility = "visible";
      },
      hover: (p) => {
        if (!hover.current) return;
        const scale = sideRef.current / 1600;
        const element =
          editor.tool === "select" && !editor.blocked
            ? topmostElement(editor.document.elements, p, 6 / scale, textMetricsPort)
            : undefined;
        hover.current.hidden = !element || element.id === editor.selectedId;
        if (element) {
          const b = elementBounds(element, textMetricsPort);
          Object.assign(hover.current.style, {
            left: b.x * scale + "px",
            top: b.y * scale + "px",
            width: b.width * scale + "px",
            height: b.height * scale + "px",
          });
        }
      },
    });
  }, [editor, pointer]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the canvas backing store in sync with its measured size
  useLayoutEffect(() => {
    sideRef.current = side;
    pointer.paint();
  }, [side, pointer]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observe the drawing area while the dialog is visible
  useLayoutEffect(() => {
    const node = well.current;
    if (!node) return;
    setSide(Math.max(1, Math.min(node.clientWidth, node.clientHeight)));
    const observer = observeResize(node, ([entry]) => {
      if (!entry) return;
      setSide(Math.max(1, Math.min(entry.contentRect.width, entry.contentRect.height)));
    });
    return observer;
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel active input and release its animation frame on unmount
  useEffect(() => {
    const unsubscribe = editor.subscribeRender(() => pointer.paint());
    editor.bindCancellation(pointer.cancel);
    window.addEventListener("blur", pointer.cancel);
    return () => {
      unsubscribe();
      pointer.dispose();
      editor.bindCancellation(undefined);
      window.removeEventListener("blur", pointer.cancel);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [editor, pointer]);
  const selected = useSyncExternalStore(
    editor.subscribeRender,
    editor.selectedSnapshot,
    editor.selectedSnapshot,
  );
  const diameter = (view.tool === "eraser" ? view.eraserWidth : view.penWidth) * scale;
  const brush = !view.dropper && (view.tool === "pen" || view.tool === "eraser");
  return (
    <div ref={well} className="relative size-full" data-sketch-well>
      <div
        ref={board}
        tabIndex={0}
        aria-label={t("sketch.canvas")}
        aria-describedby="sketch-canvas-help"
        data-sketch-canvas
        data-sketch-elements={view.elementCount}
        data-sketch-phase={view.phase}
        className="relative touch-none bg-white outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        style={{
          width: side,
          height: side,
          cursor: brush ? "none" : view.dropper ? "crosshair" : "default",
        }}
        onPointerDown={pointer.start}
        onPointerMove={pointer.move}
        onPointerUp={pointer.end}
        onPointerCancel={pointer.cancel}
        onLostPointerCapture={() => {
          if (pointer.gesture) pointer.cancel();
        }}
        onPointerLeave={() => {
          if (cursor.current && !pointer.gesture) cursor.current.style.visibility = "hidden";
          if (hover.current) hover.current.hidden = true;
        }}
        onDoubleClick={(event) => pointer.doubleClick(event)}
      >
        <canvas
          ref={canvas}
          width={pixelSide}
          height={pixelSide}
          style={{ width: side, height: side }}
        />
        <div ref={hover} hidden className="pointer-events-none absolute border border-ring/50" />
        {selected && !view.textDraft && (
          <SelectionHandles
            element={selected}
            bounds={elementBounds(selected, textMetricsPort)}
            side={side}
            scale={scale}
            disabled={view.blocked && view.phase !== "moving" && view.phase !== "resizing"}
            onStart={pointer.resize}
          />
        )}
        <SketchTextEditor editor={editor} scale={scale} />
        <div
          ref={cursor}
          className="pointer-events-none absolute top-0 left-0"
          style={{ visibility: "hidden", display: brush ? "block" : "none" }}
        >
          <span
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              width: Math.max(1, diameter),
              height: Math.max(1, diameter),
              background: view.tool === "pen" ? view.color : "transparent",
              border: view.tool === "eraser" ? "1px solid #374151" : "1px solid #FFFFFF",
              boxShadow: "0 0 0 1px #9CA3AF",
            }}
          />
          {diameter < 12 && (
            <>
              <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-muted-foreground" />
              <span className="absolute size-px bg-foreground" />
            </>
          )}
        </div>
        <span id="sketch-canvas-help" className="sr-only">
          {t("sketch.canvasHelp")}
        </span>
      </div>
    </div>
  );
}
