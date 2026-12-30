/**
 * [INPUT]: The shared product sidebar, composer, deck and the status of a slide edit.
 * [OUTPUT]: The desktop workspace and the handheld layouts of the same Orbit thread.
 * [POS]: Device views inside the Remote Control demo.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { BottegaWordmark, D, Stroke } from "../../icons";
import { ProductSidebar } from "../../window/product-window";
import { ProductComposerFrame } from "../../window/product-composer";
import { Deck, Orbit, SlidesIcon, usePresentation } from "./presentation";

function Reply() {
  const { progress, copy } = usePresentation();
  return progress === "running" ? (
    <>
      <span className="writing-dot" /> {copy.updating}
    </>
  ) : (
    copy.updated
  );
}

export function Desktop() {
  const { copy, chrome, progress } = usePresentation();
  const [focus, setFocus] = useState(false);
  const times = [
    chrome.ageHours.replace("{count}", "1"),
    chrome.ageHours.replace("{count}", "2"),
    chrome.ageNow,
    chrome.ageDays.replace("{count}", "1"),
    chrome.ageDays.replace("{count}", "2"),
  ];
  return (
    <div className="desk-page">
      <div className="desk-chrome">
        <span className="traffic" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="desk-doc">
          <SlidesIcon /> {copy.slides}
        </span>
        <small>
          <Stroke d={D.monitor} /> {chrome.device}
        </small>
      </div>
      <div
        className="window at-hero-window"
        data-focus={focus}
        role="group"
        aria-label={chrome.device}
      >
        <aside className="win-sidebar" inert>
          <div className="traffic">
            <i />
            <i />
            <i />
            <span className="icon-slot">
              <Stroke d={D.panelLeft} />
            </span>
          </div>
          <ProductSidebar chrome={chrome}>
            {[0, 1, 5, 2, 4].map((job, i) => (
              <div key={job} className="thread-card" aria-current={job === 5 ? "step" : undefined}>
                <Orbit />
                <span className="title">{copy.tasks[job]}</span>
                <span className="thread-time">{times[i]}</span>
              </div>
            ))}
          </ProductSidebar>
        </aside>
        <div className="at-pane at-chat">
          <div className="at-bar">
            <Orbit />
            Orbit <span>/</span> {copy.tasks[5]}
          </div>
          <div className="at-log">
            <p className="at-prompt">{copy.request}</p>
            <div className="at-created">
              <Stroke d={D.check} size={12} />
              {copy.created}
            </div>
            <button
              className="at-file"
              onClick={() => setFocus(true)}
              aria-label={copy.expand}
              type="button"
            >
              <span className="at-tool" data-tool="slides">
                <SlidesIcon />
              </span>
              {copy.slides}
              <Stroke d={D.chevronRight} size={12} />
            </button>
            <p className="desk-reply">{copy.summary}</p>
            {progress !== "draft" && (
              <>
                <p className="at-prompt">{copy.edit}</p>
                <p className="at-updated">
                  <Reply />
                </p>
              </>
            )}
          </div>
          <div className="at-compose" inert>
            <ProductComposerFrame placeholder={chrome.askAnything}>
              <Stroke d={D.mic} />
              <Stroke d={D.panelRight} />
            </ProductComposerFrame>
          </div>
        </div>
        <div className="at-pane at-mac-doc">
          <div className="at-bar">
            <span className="at-extra">
              <Stroke d={D.panelLeft} />
            </span>
            <span className="at-tool" data-tool="slides">
              <SlidesIcon />
            </span>
            <strong>{copy.slides}</strong>
            <span className="at-extra">
              <Stroke d={D.chevronDown} size={13} />
            </span>
            <span className="at-last at-extra">
              <Stroke d={D.share} />
              <Stroke d={D.moreHorizontal} />
            </span>
            <span className="at-ask" aria-hidden="true">
              <Stroke d={D.sparkle} size={13} />
              {copy.ask}
            </span>
            <button
              className="at-expand"
              type="button"
              onClick={() => setFocus(!focus)}
              aria-pressed={focus}
              aria-label={focus ? copy.restore : copy.expand}
            >
              <Stroke d={focus ? D.minimize : D.maximize} size={14} />
            </button>
          </div>
          <Deck />
        </div>
      </div>
      <div className="compact-book">
        <span aria-hidden="true" className="mini-page">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <div>
          <small>
            <Stroke d={D.monitor} size={14} /> {chrome.device}
          </small>
          <b>
            {progress === "running" ? copy.updating : copy.slides}
            {progress === "done" ? " · +25%" : ""}
          </b>
        </div>
      </div>
    </div>
  );
}

function Projects() {
  const { copy, chrome } = usePresentation();
  const times = [
    chrome.ageNow,
    chrome.ageHours.replace("{count}", "1"),
    chrome.ageHours.replace("{count}", "2"),
    chrome.ageDays.replace("{count}", "1"),
    chrome.ageDays.replace("{count}", "2"),
    chrome.ageDays.replace("{count}", "3"),
  ];
  return (
    <div className="project-list" inert>
      <div className="list-top">
        <BottegaWordmark />
        <span>
          <Stroke d={D.squarePen} />
        </span>
      </div>
      <div className="project-nav">
        <Stroke d={D.search} />
        {copy.search}
      </div>
      <div className="project-nav">
        <Stroke d={D.grid} />
        {copy.space}
      </div>
      <p className="proj-key">{copy.projects}</p>
      <div className="atlas-nav">
        <Orbit />
        Orbit
      </div>
      {[5, 2, 0, 4, 3, 1].map((i, idx) => (
        <div key={i} className={i === 5 ? "recent-line active-thread" : "recent-line"}>
          <i />
          <span className="recent-name">{copy.tasks[i]}</span>
          <span className="recent-time">{times[idx]}</span>
        </div>
      ))}
      <div className="computer-tag">
        <Stroke d={D.monitor} />
        <span>{chrome.device}</span>
        <b className="computer-dot" aria-hidden="true" />
      </div>
    </div>
  );
}

function Conversation({
  reading,
  open,
  send,
}: {
  reading: boolean;
  open: () => void;
  send: () => void;
}) {
  const { copy, chrome, progress } = usePresentation();
  return (
    <div className="mobile-thread">
      <div className="thread-title">
        <span className="touch-back">
          <Stroke d={D.chevronLeft} />
        </span>
        <div>
          <b>{copy.tasks[5]}</b>
          <small>Orbit · {chrome.device}</small>
        </div>
        <span className="thread-tools">
          <Stroke d={D.panelRight} />
          <Stroke d={D.moreHorizontal} />
        </span>
      </div>
      <div className="turns">
        <div className="you first-ask">{copy.request}</div>
        <div className="last-answer">
          <span className="created-line">
            <Stroke d={D.check} size={12} /> {copy.created}
          </span>
          <button
            type="button"
            className="open-book"
            onClick={open}
            aria-expanded={reading}
            aria-label={copy.open}
          >
            <SlidesIcon />
            <span>{copy.slides}</span>
            <Stroke d={D.chevronRight} size={13} />
          </button>
          <p className="answer-summary">{copy.summary}</p>
        </div>
        {progress !== "draft" && (
          <>
            <div className="you final-ask">{copy.edit}</div>
            <p aria-live="polite">
              <Reply />
            </p>
          </>
        )}
      </div>
      {progress === "draft" ? (
        <div className="request-draft">
          <p>{copy.edit}</p>
          <div>
            <Stroke d={D.plus} />
            <button type="button" className="send-change" onClick={send} aria-label={copy.send}>
              <Stroke d={D.arrowUp} />
            </button>
          </div>
        </div>
      ) : (
        <div className="compose-small">
          <Stroke d={D.plus} />
          <span>{chrome.askAnything}</span>
          <Stroke d={D.mic} />
        </div>
      )}
    </div>
  );
}

export type Device = "phone" | "ipad" | "fold";
export type View = "thread" | "reading" | "expanded";

export function Handheld({
  device,
  turned,
  view,
  setView,
  send,
}: {
  device: Device;
  turned: boolean;
  view: View;
  setView: (v: View) => void;
  send: () => void;
}) {
  const { copy } = usePresentation();
  const reading = view !== "thread",
    expanded = view === "expanded";
  const shape = device === "fold" && turned ? "phone" : device;
  const compact = shape === "phone";
  return (
    <div
      className="hardware"
      data-device={shape}
      data-open={reading}
      data-portrait={device === "ipad" && turned}
      data-full={expanded}
      data-turned={turned}
    >
      <div className="buttons-rim" />
      <div className="screen-glass">
        <div className="hardware-clock" aria-hidden="true">
          <span>6:12</span>
          <i></i>
          <span>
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
          </span>
        </div>
        <div className="workspace-panes">
          <Projects />
          <Conversation
            reading={reading}
            open={() => setView(reading && !compact ? "expanded" : "reading")}
            send={send}
          />
          <div className="reading-pane">
            <div className="reading-title">
              <button
                type="button"
                className="leave-book"
                onClick={() => setView(expanded ? "reading" : "thread")}
                aria-label={expanded ? copy.restore : copy.close}
              >
                <Stroke d={D.x} width={1.75} />
              </button>
              <b>{copy.slides}</b>
              {!compact && !expanded ? (
                <button
                  type="button"
                  className="enlarge"
                  onClick={() => setView("expanded")}
                  aria-label={copy.expand}
                >
                  <Stroke d={D.maximize} size={14} />
                </button>
              ) : (
                <span className="reading-end">
                  <Stroke d={D.moreHorizontal} />
                </span>
              )}
            </div>
            <Deck />
          </div>
        </div>
        <div className="safe-area">
          <i />
        </div>
      </div>
    </div>
  );
}
