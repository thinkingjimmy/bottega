/**
 * [INPUT]: Six localized Orbit task names, a server-rendered desk and the shared train wallpaper.
 * [OUTPUT]: A repeating sequence of task completions on the Mac and matching notifications on the phone.
 * [POS]: The second section of the Remote Control feature.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Image from "next/image";
import { useRef, useEffect, useState, type ReactNode } from "react";
import { useReducedMotion } from "../../home/workflow/workflow-showcase";
import type { Chrome, RemoteCopy } from "./presentation";

const sequence = [
  ["work", 2400],
  ["complete", 290],
  ["move", 1080],
  ["received", 1000],
] as const;
type Phase = (typeof sequence)[number][0] | "still";

export function Notifications({
  copy,
  chrome,
  children,
}: {
  copy: RemoteCopy;
  chrome: Chrome;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [{ step, phase }, setState] = useState<{ step: number; phase: Phase }>({
    step: 5,
    phase: "still",
  });
  useEffect(() => {
    const node = ref.current;
    if (!node || reduced) return;
    let timer: number;
    let task = 2;
    function advance(index: number) {
      const [phase, delay] = sequence[index];
      setState({ step: task, phase });
      timer = window.setTimeout(() => {
        if (index === sequence.length - 1) task++;
        advance((index + 1) % sequence.length);
      }, delay);
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        window.clearTimeout(timer);
        if (entry.intersectionRatio >= 0.26) advance(0);
        else setState({ step: 5, phase: "still" });
      },
      { threshold: 0.26 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [reduced]);
  const last = reduced ? 5 : phase === "received" || phase === "still" ? step : step - 1;
  const minutes = 373 + last;
  const time = `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")}`;
  const jobs = copy.tasks;
  return (
    <div className="picture" ref={ref} aria-hidden="true">
      <div className="stage" data-phase={reduced ? "still" : phase} data-row={((step + 2) % 4) + 1}>
        {children}
        <div className="receiver">
          <div className="inset">
            <div className="ride-top" aria-hidden="true">
              <span></span>
              <i></i>
              <svg viewBox="0 0 46 13" width="43" height="12" fill="currentColor">
                <path d="M1 10V8h2v2zm3 0V6h2v4zm3 0V4h2v6zm3 0V2.5h2V10zM15 5Q21 0 27 5L26 6.2Q21 2 16 6.2ZM17 7Q21 3.5 25 7L24 8Q21 5.8 18 8ZM19.5 9Q21 7.5 22.5 9L21 10.7Z"></path>
                <rect
                  x="30"
                  y="3"
                  width="13.5"
                  height="7.5"
                  rx="2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth=".7"
                ></rect>
                <rect x="31.4" y="4.4" width="10.5" height="4.7" rx=".8"></rect>
                <rect x="44.4" y="5.5" width="1" height="2.4" rx=".5"></rect>
              </svg>
            </div>{" "}
            <div className="on-train" aria-hidden="true">
              <svg viewBox="866 0 574 1088" preserveAspectRatio="xMidYMin slice" fill="none">
                <use href="#railway-view" />
              </svg>
            </div>
            <div className="lock-time">
              <span>{copy.date}</span>
              <b>{time}</b>
            </div>
            <div className="home-line" />
          </div>
          <div className="notifications">
            {jobs
              .map((name, i) => {
                const age = (last - i + jobs.length) % jobs.length;
                const level = age === jobs.length - 1 ? "next" : age > 2 ? "out" : age;
                return (
                  <div className="message" data-place={level} key={name}>
                    <Image src="/app-icon.png" width={36} height={36} alt="" />
                    <div>
                      <b>{name}</b>
                      <span>{chrome.done} · Orbit</span>
                    </div>
                    <small>
                      {age > 0 ? copy.ago.replace("{count}", String(age)) : chrome.ageNow}
                    </small>
                  </div>
                );
              })
              .reverse()}
          </div>
        </div>
      </div>
    </div>
  );
}
