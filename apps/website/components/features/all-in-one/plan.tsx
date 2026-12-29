/**
 * [INPUT]: The shared cellular limit, connection rule and Pine Loop download size.
 * [OUTPUT]: Editable download requirements and a switchable retry flow.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState } from "react";
import { D, Stroke } from "../../icons";
import { Hint } from "./annotation";
import { FileLink, Logo, Pane, Prompt, Tabs, Workspace, useGuide } from "./workspace";

export const defaultSentence =
  "Keep the map and elevation visible. Let hikers retry without leaving the trail.";

export function Plan({
  tab,
  choose,
  limit,
  setLimit,
  size,
  sentence,
  edit,
}: {
  tab: number;
  choose: (i: number) => void;
  limit: number;
  setLimit: (n: number) => void;
  size: number;
  sentence: string;
  edit: (s: string) => void;
}) {
  const { copy } = useGuide();
  const [retry, setRetry] = useState(false);
  const [zoom, scale] = useState(100);
  const [raw, setRaw] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const trial = Math.ceil(size / 5) * 5;
  const docs = {
    prompt: "Set the cellular warning to 25 MB.",
    reply: "I updated the brief and the warning line in the download report.",
    apply: () => setLimit(25),
  };
  const board = {
    prompt: "Retry automatically when the connection returns.",
    reply: "The flow now resumes paused downloads as soon as the device reconnects.",
    apply: () => setRetry(true),
  };
  const toggle = () => setRetry(!retry);
  return (
    <>
      <Tabs
        items={copy.planning}
        short={copy.tools.slice(0, 2)}
        icons={[D.fileText, D.layoutTemplate]}
        label={copy.steps[0]}
        active={tab}
        choose={choose}
      />
      <Workspace
        step={0}
        title="Offline requirements"
        tab={tab}
        example={tab ? board : docs}
        chat={
          <>
            <Prompt>
              We lose signal halfway up Pine Loop. What should stay on screen if a download stops?
            </Prompt>
            <p>
              Keep the last saved map and elevation on screen. Let hikers retry without leaving the
              trail.
            </p>
            <FileLink tool="docs" onClick={() => choose(0)}>
              Offline requirements
            </FileLink>
            <FileLink tool="board" onClick={() => choose(1)}>
              Save flow
            </FileLink>
            <p>Edit the limit in the brief or change the retry step on the board.</p>
          </>
        }
      >
        <Pane tool="docs" title="Offline requirements" example={docs}>
          <div className="at-ribbon">
            Requirements <Stroke d={D.chevronDown} size={11} />
            <strong>T</strong>
            <Stroke d={D.table} size={13} />
            <Stroke d={D.image} size={13} />
            <Stroke d={D.penLine} size={12} />
            Editing <Stroke d={D.chevronDown} size={11} />
            <span>Y</span>
            <span>AI</span>
            <Stroke d={D.moreHorizontal} size={14} />
          </div>
          <div className="at-doc">
            <h3>Offline trail maps</h3>
            <small>
              <Logo /> Weekend Atlas · v1.2　/　Product spec
            </small>
            <p>
              Before a walk, hikers can save a route with its map, elevation profile and photos. The
              route must open in airplane mode.
            </p>
            <h4>Storage limits</h4>
            <table>
              <thead>
                <tr>
                  <th>Setting</th>
                  <th>Default</th>
                  <th>When exceeded</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Saved routes</td>
                  <td>5 trails</td>
                  <td>Choose one to remove</td>
                </tr>
                <tr>
                  <td>Cellular data</td>
                  <td>
                    <input
                      ref={input}
                      data-anchor="limit"
                      aria-label="Cellular limit in MB"
                      inputMode="numeric"
                      maxLength={4}
                      value={raw ?? limit}
                      onFocus={(e) => e.target.select()}
                      onBlur={() => setRaw(undefined)}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (/^\d{0,4}$/.test(v)) {
                          setRaw(v);
                          if (v) setLimit(Number(v));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      style={{ width: Math.max(2, (raw ?? String(limit)).length) + "ch" }}
                    />{" "}
                    MB
                  </td>
                  <td>Ask before downloading</td>
                </tr>
              </tbody>
            </table>
            <Hint
              title={copy.limit[0]}
              target="limit"
              onClick={() => {
                input.current?.focus();
                input.current?.select();
              }}
            >
              {copy.limit[size > limit ? 1 : 2]
                .replace("{size}", size.toFixed(1))
                .replace("{trial}", String(trial))}
            </Hint>
            <h4>
              If the connection drops{" "}
              <button type="button" title="Restore draft" onClick={() => edit(defaultSentence)}>
                <Stroke d={D.rotateCcw} size={14} />
              </button>
            </h4>
            <textarea
              aria-label="If the connection drops"
              value={sentence}
              rows={3}
              onChange={(e) => edit(e.target.value)}
            />
            <h4>Before release</h4>
            {["Open Pine Loop in airplane mode", "Resume a paused download"].map((label) => (
              <label key={label}>
                <input type="checkbox" />
                {label}
              </label>
            ))}
          </div>
        </Pane>
        <Pane tool="board" title="Save flow" example={board}>
          <div className="at-board at-canvas">
            <div className="at-palette" aria-hidden="true">
              {[
                D.mousePointer,
                D.hand,
                D.stickyNote,
                D.square,
                D.arrowUpRight,
                D.type,
                D.pencilLine,
              ].map((d) => (
                <Stroke key={d} d={d} size={17} />
              ))}
            </div>
            <div className="at-flow" style={{ width: zoom * 0.89 + "%" }}>
              <strong>Save a route</strong>
              <small>01</small>
              <svg
                viewBox="0 0 540 300"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
              >
                <path d="M100 98h47l-6-4m6 4-6 4M239 98h63l-6-4m6 4-6 4M401 98h47l-6-4m6 4-6 4m-90 28v50l4-6m-4 6-4-6" />
                <path d="M287 211H190V128l-4 6m4-6 4 6" strokeDasharray="4 3" />
              </svg>
              <span>Pine Loop</span>
              <span>Save trail</span>
              <span>Online?</span>
              <span>Saved</span>
              <em>Yes</em>
              <em>No</em>
              <em>Retry</em>
              <button type="button" data-anchor="retry" onClick={toggle} aria-pressed={retry}>
                <Stroke d={D.rotateCcw} size={13} />
                {retry ? "Auto retry" : "Tap to retry"}
              </button>
              <small>{retry ? "Resume when online." : "Pause the download."}</small>
              <textarea aria-label="Sticky note" defaultValue="Keep the last saved map." />
            </div>
            <Hint target="retry" title={copy.retry[retry ? 1 : 0]} onClick={toggle}>
              {copy.retry[retry ? 3 : 2]}
            </Hint>
            <div className="at-zoom">
              <Stroke d={D.layers} size={15} /> Trail downloads
              <span>
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => scale(Math.max(70, zoom - 10))}
                >
                  −
                </button>
                <button type="button" onClick={() => scale(100)}>
                  {zoom}%
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => scale(Math.min(110, zoom + 10))}
                >
                  +
                </button>
              </span>
            </div>
          </div>
        </Pane>
      </Workspace>
    </>
  );
}
