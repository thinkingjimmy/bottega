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
    prompt: copy.ui.ruleExample[0],
    reply: copy.ui.ruleExample[1],
    apply: () => setLimit(25),
  };
  const board = {
    prompt: copy.ui.retryExample[0],
    reply: copy.ui.retryExample[1],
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
        title={copy.ui.requirements}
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
              {copy.ui.requirements}
            </FileLink>
            <FileLink tool="board" onClick={() => choose(1)}>
              {copy.ui.flow}
            </FileLink>
            <p>Edit the limit in the brief or change the retry step on the board.</p>
          </>
        }
      >
        <Pane tool="docs" title={copy.ui.requirements} example={docs}>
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
                      aria-label={copy.ui.cellLimit}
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
              {copy.ui.offline}{" "}
              <button
                type="button"
                title={copy.ui.restore}
                onClick={() => edit(copy.ui.defaultRule)}
              >
                <Stroke d={D.rotateCcw} size={14} />
              </button>
            </h4>
            <textarea
              aria-label={copy.ui.offline}
              value={sentence}
              rows={3}
              onChange={(e) => edit(e.target.value)}
            />
            <h4>Before release</h4>
            {copy.ui.checks.map((label) => (
              <label key={label}>
                <input type="checkbox" />
                {label}
              </label>
            ))}
          </div>
        </Pane>
        <Pane tool="board" title={copy.ui.flow} example={board}>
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
              <span>{copy.ui.next[1]}</span>
              <span>Online?</span>
              <span>{copy.ui.screens[2]}</span>
              <em>Yes</em>
              <em>No</em>
              <em>Retry</em>
              <button type="button" data-anchor="retry" onClick={toggle} aria-pressed={retry}>
                <Stroke d={D.rotateCcw} size={13} />
                {copy.ui.retryMode[retry ? 1 : 0]}
              </button>
              <small>{copy.ui.retryResult[retry ? 1 : 0]}</small>
              <textarea aria-label={copy.ui.stickyNote} defaultValue={copy.ui.keepMap} />
            </div>
            <Hint target="retry" title={copy.retry[retry ? 1 : 0]} onClick={toggle}>
              {copy.retry[retry ? 3 : 2]}
            </Hint>
            <div className="at-zoom">
              <Stroke d={D.layers} size={15} /> Trail downloads
              <span>
                <button
                  type="button"
                  aria-label={copy.ui.zoomOut}
                  onClick={() => scale(Math.max(70, zoom - 10))}
                >
                  −
                </button>
                <button type="button" onClick={() => scale(100)}>
                  {zoom}%
                </button>
                <button
                  type="button"
                  aria-label={copy.ui.zoomIn}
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
