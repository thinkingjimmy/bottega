/**
 * [INPUT]: Rendered workspace bounds, numbered stops, and a static contour tile.
 * [OUTPUT]: Pine Loop navigation and scroll progress, with the compact route emerging from the hero preview.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { D, Stroke } from "../../icons";
import { stops, ToolIcon, tools, useGuide, type Tool } from "./workspace";

type Point = [number, number];
type Rect = Pick<DOMRect, "x" | "y" | "width" | "height" | "right" | "bottom">;

// Measure the actual windows, so translations and open panes move the route with the content.
function routePoints(page: HTMLElement, area: DOMRect) {
  const w = area.width,
    compact = w <= 860;
  const box = (selector: string): Rect => {
    const r = page.querySelector(selector)!.getBoundingClientRect();
    const x = r.left - area.left,
      y = r.top - area.top;
    return { x, y, right: x + r.width, bottom: y + r.height, width: r.width, height: r.height };
  };
  const center = (r: Rect): Point => [r.x + r.width / 2, r.y + r.height / 2];
  const pos = stops.map((id) => center(box("#" + id + " .at-badge")));
  const hero = box(".at-hero-window"),
    plan = box("#plan .at-window"),
    design = box("#design .at-window"),
    dev = box("#develop .at-window"),
    report = box(".at-carousel");
  // Start under the preview on narrow screens so the line and progress dot both clear the copy.
  const origin = center(compact ? hero : box(".at-start i"));
  const p: Point[] = [origin];
  const add = (x: number, y: number) => p.push([x, y]);
  const inside = (panel: Rect, x: number, t: number) =>
    add(panel.x + x * panel.width, panel.y + t * panel.height);
  const [[x1, y1], [x2, y2], [x3, y3], [x4, y4], [x5, y5]] = pos;
  if (compact) {
    const edge = plan.x * 0.52;
    const rim = Math.max(10, Math.min(50, edge));
    inside(hero, 0.5, 0.85);
    inside(hero, 0.5, 1);
    add(w * 0.46, hero.bottom + 36);
    add(w * 0.36, y1 - 65);
    add(w * 0.24, y1 - 75);
    add(x1 + 12, y1 - 44);
    add(x1, y1);
    [plan, design, dev, report].forEach((panel, i) => {
      const [, y] = pos[i],
        [nx, ny] = pos[i + 1];
      add(rim + 2, y + 46);
      add(rim, panel.y - 80);
      add(rim + 1, panel.y - 16);
      inside(panel, 0.15, 0.15);
      if (i === 3) {
        inside(panel, 0.34, 0.38);
        inside(panel, 0.24, 0.7);
        add(rim + 4, panel.bottom - 45);
        add(rim + 1, panel.bottom + 4);
        add(rim + 3, ny - 152);
        add(w * 0.07, ny - 104);
        add(w * 0.34, ny - 68);
        add(w * 0.3, ny - 39);
        add(nx + 23, ny - 26);
      } else {
        const exit = [0.61, 0.36, 0.77][i];
        inside(panel, exit * 0.65, 0.5);
        inside(panel, exit, 0.91);
        add(panel.x + panel.width * (exit - 0.05), panel.bottom + 37);
        if (i === 2) {
          add(w * 0.54, ny - 52);
          add(w * 0.35, ny - 63);
          add(w * 0.23, ny - 44);
        } else if (i === 1) {
          add(w * 0.4, ny - 68);
          add(w * 0.36, ny - 44);
          add(nx + 21, ny - 34);
        } else {
          add(w * 0.37, ny - 68);
          add(w * 0.24, ny - 72);
          add(nx - 3, ny - 50);
        }
      }
      add(nx, ny);
    });
  } else {
    const edge = plan.x,
      rim = Math.max(20, edge * 0.46);
    const X = (panel: Rect, f: number) => panel.x + panel.width * f;
    const middle = (a: number, b: number, t: number) => a + (b - a) * t;
    const leftLead = (mx: number, my: number, top: number) => {
      add(middle(mx, rim, 0.72), my + 51);
      add(rim, top - 79);
      add(rim * 0.85, top - 8);
    };
    add(origin[0] - 38, origin[1] + 59);
    add(Math.max(35, origin[0] * 0.48), hero.y - 134);
    add(Math.max(65, origin[0] * 0.62), hero.y - 79);
    add(X(hero, 0.09), hero.y - 51);
    inside(hero, 0.23, 0.08);
    inside(hero, 0.45, 0.43);
    inside(hero, 0.33, 0.76);
    inside(hero, 0.36, 0.93);
    add(X(hero, 0.32), hero.bottom + 33);
    add(X(hero, 0.22), hero.bottom + 74);
    add(middle(x1, X(hero, 0.22), 0.41), y1 - 78);
    add(x1 + 19, y1 - 44);
    add(x1, y1);
    leftLead(x1, y1, plan.y);
    add(edge * 0.72, plan.y + 94);
    add(edge * 0.49, plan.y + 192);
    inside(plan, 0.08, 0.4);
    inside(plan, 0.47, 0.59);
    inside(plan, 0.73, 0.82);
    add(X(plan, 0.81), plan.bottom - 32);
    add(X(plan, 0.77), plan.bottom + 47);
    add(X(plan, 0.68), y2 - 48);
    add(X(plan, 0.54), y2 + 1);
    add(x2, y2);
    add(x2 * 0.71, y2 - 12);
    add(x2 * 0.51, y2 + 5);
    add(x2 * 0.29, y2 - 34);
    add(rim * 0.77, y2 + 5);
    add(rim * 0.66, design.y - 71);
    add(X(design, 0.035), design.y - 27);
    inside(design, 0.14, 0.14);
    inside(design, 0.5, 0.47);
    inside(design, 0.89, 0.55);
    add(w - edge * 0.66, design.y + design.height * 0.68);
    add(w - edge * 0.8, design.bottom - 84);
    add(w - edge * 0.33, design.bottom + 24);
    add(X(design, 0.78), design.bottom + 54);
    add(X(design, 0.52), design.bottom + 40);
    add(X(design, 0.25), design.bottom + 62);
    add(middle(x3, X(design, 0.25), 0.35), y3 - 56);
    add(x3 + 16, y3 - 34);
    add(x3, y3);
    leftLead(x3, y3, dev.y);
    add(edge * 0.72, dev.y + 110);
    add(edge * 0.52, dev.y + 230);
    inside(dev, 0.12, 0.36);
    inside(dev, 0.48, 0.58);
    inside(dev, 0.76, 0.84);
    add(X(dev, 0.84), dev.bottom + 36);
    add(X(dev, 0.72), y4 - 44);
    add(x4 + 120, y4 - 10);
    add(x4, y4);
    add(x4 * 0.75, y4 + 2);
    add(x4 * 0.53, y4 + 22);
    add(edge * 1.36, y4 + 4);
    add(rim, y4 + 96);
    add(report.x * 0.61, report.y - 88);
    add(report.x * 0.62, report.y - 6);
    inside(report, 0.13, 0.23);
    inside(report, 0.55, 0.5);
    inside(report, 0.73, 0.72);
    inside(report, 0.8, 0.96);
    const base = box(".at-base"),
      clear = base.bottom + 26;
    add(Math.max(X(report, 0.79), base.right + 48), report.bottom + 42);
    add(X(report, 0.72), clear + 15);
    add(X(report, 0.57), clear + 38);
    add(X(report, 0.4), clear + 7);
    add(X(report, 0.31), clear + 18);
    add(middle(x5, X(report, 0.31), 0.28), y5 - 65);
    add(x5 + 7, y5 - 39);
    add(x5, y5);
  }
  return p;
}

function smoothRoute(points: Point[]) {
  let path = "M" + points[0].join(" ");
  let length = 0;
  const positions = [{ x: points[0][0], y: points[0][1], length }];
  // Convert successive Catmull-Rom segments to cubic curves through the pins.
  for (let i = 1; i < points.length; i++) {
    const before = points[Math.max(i - 2, 0)],
      start = points[i - 1],
      end = points[i],
      after = points[i + 1] ?? end;
    const a = start.map((v, k) => v + (end[k] - before[k]) / 6);
    const b = end.map((v, k) => v - (after[k] - start[k]) / 6);
    path += " C" + [...a, ...b, ...end].map((n) => n.toFixed(1)).join(" ");
    // Sample each curve once. Calling SVG getPointAtLength repeatedly flattens the entire route each time.
    const steps = Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / 4);
    for (let j = 1; j <= steps; j++) {
      const t = j / steps,
        u = 1 - t;
      const at = (axis: number) =>
        u * u * u * start[axis] +
        3 * u * u * t * a[axis] +
        3 * u * t * t * b[axis] +
        t * t * t * end[axis];
      const x = at(0),
        y = at(1),
        last = positions[positions.length - 1];
      length += Math.hypot(x - last.x, y - last.y);
      positions.push({ x, y, length });
    }
  }
  return { path, positions, length };
}

export function Trail() {
  const ref = useRef<HTMLDivElement>(null);
  const { copy } = useGuide();
  useEffect(() => {
    const map = ref.current!,
      page = map.parentElement!;
    const [outline, track, progress] = map.querySelectorAll("path");
    const dot = map.querySelector("circle")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let positions: ReturnType<typeof smoothRoute>["positions"] = [],
      length = 0,
      frame = 0;
    function paint() {
      frame = 0;
      const y = innerHeight * 0.68 - map.getBoundingClientRect().top;
      let index = 0;
      // Walk in path order. Some switchbacks briefly head back up the page.
      while (index < positions.length - 1 && positions[index].y < y) index++;
      const point = positions[index];
      if (!point) return;
      progress.style.strokeDashoffset = String(motion.matches ? 0 : length - point.length);
      dot.setAttribute("cx", String(point.x));
      dot.setAttribute("cy", String(point.y));
    }
    function measure() {
      const bounds = map.getBoundingClientRect();
      const route = smoothRoute(routePoints(page, bounds));
      for (const line of [outline, track, progress]) line.setAttribute("d", route.path);
      length = route.length;
      progress.style.strokeDasharray = String(length);
      positions = route.positions;
      paint();
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const observer = new ResizeObserver(measure);
    [map, ...page.querySelectorAll(".at-intro,.at-portrait,.at-carousel,.at-section")].forEach(
      (node) => observer.observe(node),
    );
    window.addEventListener("scroll", schedule, { passive: true });
    // A height-only viewport change moves the progress point without resizing the map.
    window.addEventListener("resize", schedule);
    motion.addEventListener("change", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      motion.removeEventListener("change", schedule);
    };
  }, []);
  return (
    <>
      <div className="at-map" ref={ref} aria-hidden="true">
        <svg width="100%" height="100%" fill="none" strokeLinecap="round">
          <path stroke="var(--ground)" strokeWidth="6" />
          <path stroke="var(--route)" strokeDasharray="4 8" strokeWidth="2.5" opacity=".65" />
          <path stroke="var(--route)" strokeWidth="3" />
          <circle r="7" fill="var(--route)" stroke="var(--ground)" strokeWidth="4" />
        </svg>
      </div>
      <a
        className="at-start"
        data-markdown-ignore="true"
        href="#plan"
        aria-label={"Pine Loop · " + copy.steps[0]}
      >
        <i />
        <span>
          Pine Loop
          <small>
            5.8 km <Stroke d={D.chevronDown} size={11} />
          </small>
        </span>
      </a>
      <span className="at-ridge" aria-hidden="true">
        <Stroke d="M2 21 9 3l6 7 3-5 4 16ZM6 12l4 2 3-2 4 4 3-1" size={22} width={1.5} />
        Pine Ridge<small>1,240 m</small>
      </span>
    </>
  );
}
const distance = ["0.0", "1.4", "2.9", "4.2", "5.8"];
function Waypoint({ index }: { index: number }) {
  const { copy } = useGuide();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const menu = ref.current!;
    const close = (e: Event) => {
      if (!menu.contains(e.target as Node)) menu.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
    };
  }, []);
  return (
    <details
      ref={ref}
      className="at-waypoint"
      data-markdown-ignore="true"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary>
        <span className="at-badge">0{index + 1}</span>
        {copy.steps[index]}
        <small>{distance[index]} km</small>
        <Stroke d={D.chevronDown} size={12} />
      </summary>
      <nav
        aria-label="Pine Loop"
        onClick={() => {
          ref.current!.open = false;
        }}
      >
        <strong>
          Pine Loop <small>5.8 km</small>
        </strong>
        {stops.map((id, i) => (
          <a href={"#" + id} key={id} aria-current={index === i ? "step" : undefined}>
            {copy.steps[i]}
            <small>{distance[i]} km</small>
          </a>
        ))}
        <a href="#top">
          <Stroke d={D.arrowUp} size={14} />
          {copy.start}
        </a>
      </nav>
    </details>
  );
}

const landmarks: Record<string, [string, string]> = {
  plan: [
    "Pine Grove",
    "M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z M7 16v6 M13 19v3 M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5",
  ],
  develop: [
    "Pine Ridge",
    "m8 3 4 8 5-5 5 15H2L8 3z M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19",
  ],
  launch: [
    "Trail’s End",
    "M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528",
  ],
};
export function Section({
  index,
  aside,
  children,
}: {
  index: number;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { copy } = useGuide();
  const stop = stops[index];
  const lines = copy[stop];
  const landmark = landmarks[stop];
  const description = (
    <p>
      {lines.map((line) => (
        <span key={line}>
          {line.split(/\{(\w+)\}/).map((part, i) =>
            i % 2 === 0 ? (
              part
            ) : (
              <b key={part}>
                <ToolIcon tool={part as Tool} size={17} />
                {copy.tools[tools.indexOf(part as Tool)]}
              </b>
            ),
          )}{" "}
        </span>
      ))}
    </p>
  );
  return (
    <section id={stop} className="at-section" aria-labelledby={stop + "-title"}>
      {landmark && (
        <span aria-hidden="true" className="at-landmark">
          <Stroke d={landmark[1]} size={21} width={1.6} />
          {landmark[0]}
        </span>
      )}
      <div className="at-intro">
        <Waypoint index={index} />
        <h2 id={stop + "-title"}>{copy.titles[index]}</h2>
        {aside ? (
          <div className="at-intro-row">
            {description}
            <div className="at-intro-aside">{aside}</div>
          </div>
        ) : (
          description
        )}
      </div>
      {children}
    </section>
  );
}
