/**
 * [INPUT]: File panel geometry immediately before a user changes view or folder.
 * [OUTPUT]: Short, interruptible transitions between matching columns or icons.
 * [POS]: Scoped to the panel's own window, including thread pop-outs.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useLayoutEffect, useRef } from "react";
import type { FileView } from "./useFileNavigation";

type Transition = "view" | "in" | "out";

function targets(panel: HTMLElement, action: Transition) {
  const attribute = action === "view" ? "data-file-symbol" : "data-file-column";
  const nodes = new Map<string, HTMLElement>();
  for (const el of panel.querySelectorAll<HTMLElement>("[" + attribute + "]")) {
    nodes.set(el.getAttribute(attribute)!, el);
  }
  return nodes;
}

function animate(node: HTMLElement, transform: string, opacity: number, duration: number) {
  node.animate(
    [
      { transform, opacity },
      { transform: "none", opacity: 1 },
    ],
    {
      easing: "cubic-bezier(.22,1,.36,1)",
      duration,
    },
  );
}

export function useFileMotion(view: FileView) {
  const panel = useRef<HTMLDivElement>(null);
  const pending = useRef<{ action: Transition; before: Map<string, DOMRect> } | null>(null);
  const capture = (action: Transition) => {
    const host = panel.current;
    if (
      !host ||
      host.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const before = new Map<string, DOMRect>();
    for (const [path, node] of targets(host, action))
      before.set(path, node.getBoundingClientRect());
    pending.current = { action, before };
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measure final geometry after the requested DOM change, before paint.
  useLayoutEffect(() => {
    const host = panel.current;
    const transition = pending.current;
    if (!host || !transition) return;
    pending.current = null;
    const { action, before } = transition;
    const icons = action === "view";
    const next = targets(host, action);
    // New transitions start at the position seen mid-flight, and end at the settled layout.
    for (const node of next.values()) {
      node.getAnimations().forEach((animation) => animation.cancel());
    }
    for (const [path, node] of next) {
      const from = before.get(path);
      const to = node.getBoundingClientRect();
      if (!to.width) continue;
      if (from?.width) {
        const x = from.x - to.x + (icons ? (from.width - to.width) / 2 : 0);
        const y = from.y - to.y + (icons ? (from.height - to.height) / 2 : 0);
        const scale = icons ? from.width / to.width : 1;
        if (Math.abs(x) + Math.abs(y) > 1 || scale !== 1)
          animate(
            node,
            `translate3d(${x}px,${y}px,0) scale(${scale})`,
            icons ? 0.45 : 1,
            icons ? 245 : 210,
          );
      } else if (icons) {
        animate(node, "scale(.91)", 0, 160);
      } else {
        const back = action === "out";
        const from =
          view === "icons"
            ? back
              ? "scale(1.06)"
              : "scale(.88)"
            : `translateX(${back ? -34 : 42}px)`;
        animate(node, from, 0.1, back ? 185 : 225);
      }
    }
    if (icons) {
      for (const node of host.querySelectorAll<HTMLElement>(
        "[data-file-label], [data-file-tree]",
      )) {
        animate(node, "none", 0, 165);
      }
    }
  });
  return { panel, capture };
}

export type CaptureFileMotion = ReturnType<typeof useFileMotion>["capture"];
