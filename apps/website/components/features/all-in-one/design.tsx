/**
 * [INPUT]: The three Weekend Atlas captures, selected screen and primary color.
 * [OUTPUT]: Three linked screens, pin comments, and edit the shared palette.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { D, Stroke } from "../../icons";
import { Hint } from "./annotation";
import { FileLink, Logo, Pane, Prompt, Screen, Tabs, Workspace, useGuide } from "./workspace";

export const colors = ["#1F3A2C", "#26616B", "#A84124"];
const names = ["Pine", "Creek", "Clay"];
export function Design({ color, paint }: { color: number; paint: (i: number) => void }) {
  const { copy } = useGuide();
  const { screens } = copy.ui;
  const [tab, choose] = useState(0);
  const [screen, pick] = useState(1);
  const [playing, play] = useState(false);
  const [zoomed, zoom] = useState(false);
  const [notes, setNotes] = useState(["", copy.ui.comment, ""]);
  const [comment, write] = useState<string>();
  const begin = () => {
    pick(0);
    play(true);
    write(undefined);
  };
  const next = () => pick((screen + 1) % 3);
  const edit = () => write(notes[screen]);
  const prototype = {
    tab: 0,
    prompt: copy.ui.screenExample[0],
    reply: copy.ui.screenExample[1],
    apply: () => {
      choose(0);
      pick(2);
      zoom(true);
      play(false);
      write(undefined);
    },
  };
  const styles = {
    tab: 1,
    prompt: copy.ui.colorExample[0],
    reply: copy.ui.colorExample[1],
    apply: () => {
      choose(1);
      paint(1);
    },
  };
  return (
    <>
      <Tabs
        items={copy.tools.slice(2, 4)}
        icons={[D.layoutTemplate, D.grid]}
        label={copy.steps[1]}
        active={tab}
        choose={choose}
      />
      <Workspace
        step={1}
        title={copy.ui.threads[1]}
        tab={tab}
        example={tab ? styles : prototype}
        chat={
          <>
            <Prompt>Can you show how to save a trail before leaving home?</Prompt>
            <p>Open Pine Loop in Explore and tap the bookmark. It’s now in Saved.</p>
            <FileLink tool="design" onClick={() => choose(0)}>
              {copy.ui.appScreens}
            </FileLink>
            <FileLink tool="styles" onClick={() => choose(1)}>
              {copy.ui.trailStyles}
            </FileLink>
            <p>Pin a note to any of the three screens or change the primary color.</p>
          </>
        }
      >
        <Pane title={copy.ui.appScreens} example={prototype} tool="design">
          <div className="at-canvas">
            {playing ? (
              <div className="at-player">
                <button
                  type="button"
                  aria-label={copy.ui.closePrototype}
                  onClick={() => play(false)}
                >
                  <Stroke d={D.x} />
                </button>
                <button type="button" onClick={next}>
                  <Screen index={screen} />
                </button>
                <div>
                  <small>0{screen + 1} / 03</small>
                  <h3>{screens[screen]}</h3>
                  <button type="button" onClick={next}>
                    {copy.ui.next[screen]} <Stroke d={D.arrowRight} size={15} />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="at-floating">
                  <span>
                    <Stroke d={D.layers} size={14} />
                    Page 1 <Stroke d={D.chevronDown} size={12} />
                  </span>
                  <span>
                    <button type="button" data-anchor="play" onClick={begin}>
                      <Stroke d={D.play} size={13} />
                      {copy.ui.play}
                    </button>
                    <button type="button" onClick={() => zoom(!zoomed)}>
                      {zoomed ? "85%" : "50%"} <Stroke d={D.chevronDown} size={11} />
                    </button>
                  </span>
                </div>
                <Hint title={copy.play[0]} target="play" boxed onClick={begin}>
                  {copy.play[1]}
                </Hint>
                <div className="at-screens" data-zoom={zoomed}>
                  {screens.map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      onClick={() => {
                        if (screen === i) edit();
                        else pick(i);
                      }}
                      aria-pressed={screen === i}
                    >
                      <span>
                        {name}
                        {screen === i && <Stroke d={D.play} size={11} />}
                      </span>
                      <Screen index={i} />
                      {notes[i] && <b>1</b>}
                    </button>
                  ))}
                </div>
                <div className="at-bottom">
                  <button
                    type="button"
                    className="at-palette"
                    aria-label={copy.ui.editComment}
                    onClick={edit}
                  >
                    {[D.mousePointer, D.hand, D.type, D.hash, D.stickyNote, D.pencilLine].map(
                      (d) => (
                        <Stroke key={d} d={d} size={14} />
                      ),
                    )}
                  </button>
                  <button type="button" className="at-comment" onClick={edit}>
                    <Stroke d={D.messageCircle} size={15} />
                    <span>{notes[screen] || copy.ui.addComment}</span>
                  </button>
                </div>
                {comment !== undefined && (
                  <form
                    className="at-note"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setNotes(notes.map((n, i) => (i === screen ? comment.trim() : n)));
                      write(undefined);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        write(undefined);
                      }
                    }}
                  >
                    <label>
                      {screens[screen]} · {copy.ui.note} 1
                      <textarea autoFocus value={comment} onChange={(e) => write(e.target.value)} />
                    </label>
                    <button type="button" onClick={() => write(undefined)}>
                      {copy.ui.cancel}
                    </button>
                    <button type="submit">{copy.ui.saveNote}</button>
                  </form>
                )}
              </>
            )}
          </div>
        </Pane>
        <Pane title={copy.ui.trailStyles} example={styles} tool="styles">
          <div className="at-styles">
            <h3>
              <Logo size={23} />
              Weekend Atlas<small>iOS · v1.2</small>
            </h3>
            <h4>
              Typography <small>Heading / 32</small>
            </h4>
            <b>Pine Loop</b>5.8 km　·　2 h　·　Woodland
            <h4>
              Primary color <small>{colors[color]}</small>
            </h4>
            <div className="at-swatches">
              {colors.map((hex, i) => (
                <button
                  type="button"
                  key={hex}
                  data-anchor={i === (color === 1 ? 0 : 1) ? "swatch" : undefined}
                  aria-pressed={color === i}
                  onClick={() => paint(i)}
                >
                  <span style={{ background: hex }}>{color === i && <Stroke d={D.check} />}</span>
                  {names[i]}
                </button>
              ))}
            </div>
            <Hint
              title={copy.color[color === 1 ? 1 : 0]}
              target="swatch"
              onClick={() => paint(color === 1 ? 0 : 1)}
            >
              {copy.color[2]}
            </Hint>
            <h4>
              Components <small>Trail actions</small>
            </h4>
            <div className="at-samples">
              <span>Start walk</span>
              <span>
                <Stroke d={D.bookmark} />
              </span>
              <span>
                <Stroke d={D.check} size={13} />
                Saved
              </span>
            </div>
            <h4>
              Trail card <small>Saved / iOS</small>
            </h4>
            <div className="at-sample-card">
              <i />
              <span>
                Pine Loop<small>5.8 km · Woodland</small>
              </span>
              <Stroke d={D.bookmark} />
            </div>
          </div>
        </Pane>
      </Workspace>
    </>
  );
}
