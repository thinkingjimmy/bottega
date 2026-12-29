/**
 * [INPUT]: A short instruction, explanation, and the target control’s data-anchor name.
 * [OUTPUT]: Clickable, hand-drawn instructions anchored to controls in the surrounding editor.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useId, useRef } from "react";

export function Hint({
  target,
  title,
  children,
  onClick,
  side = "up",
  boxed = false,
}: {
  target: string;
  title: string;
  children: string;
  onClick: () => void;
  side?: "up" | "down" | "right";
  boxed?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const marker = useId().replaceAll(":", "");
  useEffect(() => {
    const note = ref.current!;
    const pane = note.closest(".at-pane")!;
    const anchor = pane.querySelector<HTMLElement>('[data-anchor="' + target + '"]');
    const line = note.querySelector("path[data-line]");
    const label = note.querySelector("b");
    if (!anchor || !line || !label) return;
    const draw = () => {
      const a = anchor.getBoundingClientRect(),
        b = label.getBoundingClientRect(),
        box = note.getBoundingClientRect();
      if (!box.width || (!a.width && target !== "rate" && target !== "rule")) {
        line.removeAttribute("d");
        return;
      }
      const x = a.left - box.left + a.width / 2;
      const y = side === "up" ? a.bottom - box.top + 5 : a.top - box.top - 6;
      const y0 = b.top - box.top + b.height / 2;
      const x0 = (x < b.left - box.left + b.width / 2 ? b.left - 9 : b.right + 9) - box.left;
      const start = b.left - box.left,
        end = b.right - box.left;
      const arrow = (
        sx: number,
        sy: number,
        c1x: number,
        c1y: number,
        c2x: number,
        c2y: number,
        ex: number,
        ey: number,
      ) => {
        const [from, control] = [
          [sx, sy],
          [c1x, c1y, c2x, c2y, ex, ey],
        ].map((p) => p.map((v) => v.toFixed(1)).join(" "));
        line.setAttribute("d", "M" + from + " C" + control);
      };
      if (target === "photo") {
        const edge = a.left - box.left + 5;
        const bend = edge + 6;
        arrow(
          box.width - 10,
          y0,
          bend + 18,
          y0,
          bend - 30,
          a.top - box.top + a.height / 2,
          edge,
          a.top - box.top + a.height / 2,
        );
      } else if (target === "rule") {
        const bottom = box.height + 2;
        arrow(box.width * 0.72, bottom, box.width * 0.92, bottom + 16, x + 43, y - 25, x + 4, y);
      } else if (target === "retry") {
        const endX = a.left - box.left + 3;
        arrow(
          end - 12,
          b.top - box.top - 6,
          end + 26,
          b.top - box.top - 29,
          endX - 35,
          y + 25,
          endX,
          y,
        );
      } else if (side === "right") {
        const far = a.right - box.left + 5,
          ty = a.top - box.top + a.height * 0.46;
        const gutter = Math.min(far + 34, pane.getBoundingClientRect().right - box.left - 7);
        arrow(x0, y0, gutter, y0, gutter + 17, ty - 11, far, ty);
      } else if (target === "rate") {
        if (x < start) arrow(start - 11, y0, start - 35, y0, x + 24, y, x + 8, y + 3);
        else line.removeAttribute("d");
      } else if (x < start - 22 || x > end + 22) {
        arrow(x0, y0, x0 * 0.6 + x * 0.4, y0 + 2, x, y0 - 1, x, y);
      } else if (side === "up" && b.top - a.bottom > 19) {
        const top = b.top - box.top - 6;
        arrow(x0, y0, x0 + (x0 < 0 ? -17 : 17), top - 8, x, top - 10, x, y);
      } else line.removeAttribute("d");
    };
    const observer = new ResizeObserver(draw);
    [pane, anchor, note, label].forEach((el) => observer.observe(el));
    draw();
    return () => observer.disconnect();
  }, [target, side, title, children]);
  return (
    <button className="at-hint" data-note={target} type="button" ref={ref} onClick={onClick}>
      <span>
        <b data-boxed={boxed}>{title}</b>
        <span>{children}</span>
      </span>
      <svg width="1" height="1" aria-hidden="true">
        <defs>
          <marker
            id={marker}
            markerWidth="10"
            markerHeight="10"
            refX="8"
            refY="5"
            orient="auto"
            markerUnits="userSpaceOnUse"
          >
            <path d="M2 1 8 5 1 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </marker>
        </defs>
        <path
          data-line=""
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.45"
          markerEnd={"url(#" + marker + ")"}
        />
      </svg>
    </button>
  );
}
