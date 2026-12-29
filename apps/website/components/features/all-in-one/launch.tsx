/**
 * [INPUT]: Weekend Atlas images, the current brand color and a local playback clock.
 * [OUTPUT]: An eight-second, scrubbable Motion sequence with chat timestamps.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import { D, Stroke } from "../../icons";
import { Hint } from "./annotation";
import { FileLink, Logo, Pane, Prompt, Screen, Workspace, useGuide } from "./workspace";

const path =
  "M86 287C118 210 166 236 186 167S274 144 347 98 441 46 471 57 532 109 491 129 415 159 396 224 282 260 253 307";
const shots = ["Open on Pine Loop", "Trace the route", "Show the saved trail"];
const clamp = (value: number) => Math.max(0, Math.min(value, 1));

export function Launch() {
  const { copy } = useGuide();
  const [time, setTime] = useState(0);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [repeat, loop] = useState(false);
  const [ending, setEnding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const scene = time < 1.5 ? 0 : time < 5.5 ? 1 : 2;
  const label = playing ? "Pause film" : time === 8 ? "Replay film" : "Play film";
  const toggle = () => {
    if (time === 8) setTime(0);
    play(!playing);
  };
  const seek = (value: number) => {
    play(false);
    setTime(value);
  };
  const jump = (value: number) => {
    seek(value);
    if (innerWidth <= 860) ref.current?.scrollIntoView({ block: "nearest" });
  };
  useEffect(() => {
    if (!playing) return;
    let tick = 0,
      last = performance.now();
    function frame(now: number) {
      const delta = ((now - last) * speed) / 1000;
      last = now;
      setTime((t) => (repeat ? (t + delta) % 8 : Math.min(8, t + delta)));
      tick = requestAnimationFrame(frame);
    }
    tick = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(tick);
  }, [playing, repeat, speed]);
  useEffect(() => {
    if (time >= 8) play(false);
  }, [time]);
  const example = {
    prompt: "Change the ending to “" + (ending ? "Ready to walk." : "Saved offline.") + "”",
    reply: "I changed the title on the last shot.",
    apply: () => {
      setEnding(!ending);
      seek(6.5);
    },
  };
  return (
    <Workspace
      step={4}
      title="Launch video"
      example={example}
      chat={
        <>
          <Prompt>
            Make an eight-second launch video for Pine Loop. End with the trail in Saved.
          </Prompt>
          <p>
            I cut the film into three scenes. It opens on Pine Loop and ends on your Saved screen.
          </p>
          <FileLink tool="motion" onClick={() => jump(0)}>
            Pine Loop · Launch film
          </FileLink>
          <div className="at-shots">
            {[0, 2, 6].map((t, i) => (
              <button type="button" key={t} onClick={() => jump(t)}>
                <small data-anchor={i === (scene === 2 ? 0 : 2) ? "timestamp" : undefined}>
                  0:0{t}
                </small>
                <span>{shots[i]}</span>
              </button>
            ))}
          </div>
          <Hint
            target="timestamp"
            title={copy.film[scene === 2 ? 1 : 0]}
            onClick={() => jump(scene === 2 ? 0 : 6)}
          >
            {copy.film[scene === 2 ? 3 : 2]}
          </Hint>
        </>
      }
    >
      <Pane tool="motion" title="Pine Loop · Launch film" example={example}>
        <div className="at-movie" ref={ref}>
          <button
            className="at-frame"
            type="button"
            onClick={toggle}
            aria-label={label}
            data-playing={playing}
          >
            <span className="at-map-scene">
              <svg aria-hidden="true" viewBox="0 0 620 360" preserveAspectRatio="xMidYMid slice">
                <g
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray="1"
                  strokeDashoffset={1 - clamp((time - 1.5) / 3.8)}
                >
                  <path d={path} pathLength="1" stroke="#fcf5dc" strokeWidth="11" />
                  <path d={path} pathLength="1" stroke="#dc5a31" strokeWidth="6" />
                </g>
                <circle cx="86" cy="287" r="9" fill="white" stroke="#d85a31" strokeWidth="5" />
              </svg>
              <strong>{time >= 3.7 ? "Go offline." : "Pine Loop"}</strong>
              <span>{time >= 3.7 ? "Keep the map with you." : "5.8 km · 2 h"}</span>
            </span>
            <span className="at-end-scene" style={{ opacity: clamp((time - 5.3) / 0.4) }}>
              <Screen index={2} />
              <strong>
                {ending ? "Saved" : "Ready"}
                <br />
                {ending ? "offline." : "to walk."}
              </strong>
            </span>
            <span className="at-first-scene" style={{ opacity: clamp((1.62 - time) / 0.4) }}>
              <strong>Pine Loop</strong>
            </span>
            {scene !== 2 && (
              <span className="at-video-brand" data-map={scene === 1}>
                <Logo size={25} /> Weekend Atlas
              </span>
            )}
            <span className="at-play">
              <Stroke d={playing ? D.pause : D.play} size={20} />
            </span>
          </button>
        </div>
        <div className="at-transport">
          <button type="button" aria-label="Go to start" onClick={() => seek(0)}>
            Ⅰ◁
          </button>
          <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
            <Stroke d={playing ? D.pause : D.play} size={14} />
          </button>
          <button type="button" aria-label="Go to end" onClick={() => seek(8)}>
            ▷Ⅰ
          </button>
          <span>0:0{Math.floor(time)} / 0:08</span>
          <button
            type="button"
            aria-label="Playback speed"
            onClick={() => setSpeed(speed === 2 ? 1 : speed + 0.5)}
          >
            {speed}×
          </button>
          <button
            type="button"
            aria-label="Repeat film"
            aria-pressed={repeat}
            onClick={() => loop(!repeat)}
          >
            <Stroke d={D.refreshCw} size={14} />
          </button>
        </div>
        <div className="at-timeline">
          <div>
            {[0, 2, 4, 6, 8].map((t) => (
              <span key={t}>{t}s</span>
            ))}
            <input
              type="range"
              min="0"
              max="8"
              step=".01"
              value={time}
              aria-label="Playhead"
              onChange={(e) => seek(+e.target.value)}
            />
          </div>
          {["Pine Loop", "Route", "Saved"].map((name, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={scene === i}
              onClick={() => seek([0, 1.5, 5.5][i])}
            >
              <span>{name}</span>
              <b>
                {["Pine Loop", "5.8 km · 2 h", ending ? "Saved offline." : "Ready to walk."][i]}
              </b>
            </button>
          ))}
          <i style={{ left: time * 12.5 + "%" }} />
        </div>
      </Pane>
    </Workspace>
  );
}
