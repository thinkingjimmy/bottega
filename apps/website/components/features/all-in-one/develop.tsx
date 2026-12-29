/**
 * [INPUT]: The current download rule and size, plus the project’s real Trail and Saved captures.
 * [OUTPUT]: Linked code changes and a simulated offline save with a cellular warning.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { D, Stroke } from "../../icons";
import { Hint } from "./annotation";
import { Pane, Prompt, Screen, Tabs, ToolIcon, Workspace, useGuide } from "./workspace";

const files = ["download.ts", "TrailDetail.tsx"];
function Changes({
  limit,
  folded,
  fold,
}: {
  limit: number;
  folded: boolean[];
  fold: (value: boolean[]) => void;
}) {
  const { copy } = useGuide();
  const [tree, toggle] = useState(false);
  const patches = [
    [
      "+ const limitMB = " + limit,
      "  export function shouldAsk(",
      "    mb: number,",
      "    cellular: boolean,",
      "  ) {",
      "-   return false",
      "+   return cellular && mb > limitMB",
      "  }",
    ],
    [
      "  async function onBookmark() {",
      "-   star(trail.id)",
      "+   const mb = trail.sizeMB",
      "+   if (shouldAsk(mb, cellular)) {",
      "+     if (!await confirmSave(mb)) return",
      "+   }",
      "+   await saveOffline(trail)",
      "+   openSaved()",
      "  }",
    ],
  ];
  const reveal = () => fold([false, true]);
  return (
    <Pane
      title={copy.tools[4]}
      tool="changes"
      controls={
        <button
          type="button"
          title={copy.ui.fileList}
          aria-pressed={tree}
          onClick={() => toggle(!tree)}
        >
          <Stroke d={D.gitFork} />
        </button>
      }
    >
      <div className="at-diff">
        <div className="at-branch">
          <Stroke d={D.gitFork} size={14} /> feat/offline-maps <small>{copy.ui.filesChanged}</small>
          <span>+8</span>
          <em>−2</em>
        </div>
        {tree &&
          files.map((name, i) => (
            <button type="button" key={name} onClick={() => fold([i === 1, i === 0])}>
              src/{i ? "screens" : "offline"}/{name}
            </button>
          ))}
        {files.map((file, i) => {
          let number = i ? 48 : 7;
          return (
            <div key={file}>
              <button
                type="button"
                className="at-file-name"
                aria-expanded={!folded[i]}
                onClick={() => fold(folded.map((v, j) => (i === j ? !v : v)))}
              >
                <Stroke d={folded[i] ? D.chevronRight : D.chevronDown} size={12} />
                <Stroke d={D.fileText} size={13} />
                {file}
                <span>+{i ? 6 : 2}</span>
                <em>−1</em>
              </button>
              {!folded[i] && (
                <>
                  {!i && (
                    <Hint title={copy.code[0]} target="rule" side="down" onClick={reveal}>
                      {copy.code[1]}
                    </Hint>
                  )}
                  <div className="at-code">
                    <div>···　 @@ {i ? "−48,3 +48,8" : "−7,6 +7,7"} @@</div>
                    {patches[i].map((line, j) => {
                      const sign = line[0];
                      const row = sign === "-" ? (i ? 49 : 11) : number++;
                      return (
                        <div key={j} data-sign={sign}>
                          <small>{row}</small>
                          {sign}{" "}
                          <code>
                            {line
                              .slice(2)
                              .split(
                                /(const|function|export|async|return|await|false|number|boolean|if\b|shouldAsk|confirmSave|onBookmark|saveOffline|openSaved|star)/g,
                              )
                              .map((part, k) =>
                                k % 2 ? (
                                  <b key={k} data-call={/[A-Z]/.test(part) || part === "star"}>
                                    {part}
                                  </b>
                                ) : (
                                  part
                                ),
                              )}
                            {!i && !j && <i data-anchor="rule" />}
                          </code>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Pane>
  );
}

function Simulator({ limit, size }: { limit: number; size: number }) {
  const { copy } = useGuide();
  const [step, setStep] = useState(0);
  const save = () => setStep(step === 0 && size > limit ? 1 : 2);
  const reset = () => setStep(0);
  return (
    <Pane
      tool="simulator"
      title="iPhone 18 Pro"
      controls={
        <button type="button" aria-label={copy.ui.resetSimulator} onClick={reset}>
          <Stroke d={D.rotateCcw} size={14} />
        </button>
      }
    >
      <div className="at-simulator" data-state={step}>
        <Hint
          title={copy.save[step]}
          target="bookmark"
          side="right"
          onClick={step === 2 ? reset : save}
        >
          {copy.save[step + 3].replace("{limit}", String(limit)).replace("{size}", size.toFixed(1))}
        </Hint>
        <div className="at-device">
          <div className="at-phone">
            <Screen index={step === 2 ? 2 : 1} />
            <button
              data-anchor="bookmark"
              type="button"
              disabled={step !== 0}
              aria-label={copy.ui.saveTrail}
              onClick={save}
            />
            {step === 1 && (
              <div className="at-warning" role="group" aria-label={copy.ui.useCellular}>
                <div>
                  <strong>{copy.ui.useCellular}</strong>
                  <p>
                    {copy.ui.dataWarning
                      .replace("{size}", size.toFixed(1))
                      .replace("{limit}", String(limit))}
                  </p>
                  <button type="button" onClick={reset}>
                    {copy.ui.cancel}
                  </button>
                  <button type="button" onClick={save}>
                    {copy.ui.download}
                  </button>
                </div>
              </div>
            )}
          </div>
          <div aria-hidden="true" className="at-device-tools">
            {[
              D.house,
              D.refreshCw,
              D.moon,
              D.type,
              D.camera,
              D.moreHorizontal,
              D.cube,
              D.square,
            ].map((d) => (
              <Stroke key={d} d={d} size={14} />
            ))}
          </div>
        </div>
        <small>iPhone 18 Pro · iOS 26</small>
      </div>
      <div className="at-save" aria-live="polite">
        {!step ? (
          <>
            <button type="button" className="at-link" onClick={save}>
              <Stroke d={D.bookmark} size={14} />
              {copy.ui.saveTrail}
            </button>
            {size.toFixed(1)} MB
          </>
        ) : (
          <>
            {step === 1
              ? copy.ui.overLimit.replace("{limit}", String(limit))
              : copy.ui.savedOffline}
            <button type="button" className="at-link" onClick={reset}>
              {step === 1 ? copy.ui.cancel : copy.save[2]}
            </button>
          </>
        )}
      </div>
    </Pane>
  );
}

export function Develop({
  limit,
  size,
  tab,
  choose,
  showBrief,
  showSheet,
}: {
  limit: number;
  size: number;
  tab: number;
  choose: (v: number) => void;
  showBrief: () => void;
  showSheet: () => void;
}) {
  const { copy } = useGuide();
  const [folded, fold] = useState([false, false]);
  const focusFile = (i: number) => {
    choose(1);
    fold(files.map((_, index) => index !== i));
  };
  return (
    <>
      <Tabs
        items={[copy.tools[5], copy.tools[4]]}
        icons={[D.smartphone, D.fileText]}
        label={copy.steps[2]}
        active={tab}
        choose={choose}
      />
      <Workspace
        title={copy.ui.threads[2]}
        step={2}
        tab={tab}
        example={{
          prompt: copy.ui.limitExample[0],
          reply: copy.ui.limitExample[1],
          apply: () => focusFile(0),
        }}
        chat={
          <>
            <Prompt>
              Make the bookmark save the map offline. Ask before downloading more than {limit} MB on
              cellular.
            </Prompt>
            {files.map((name, i) => (
              <button
                type="button"
                className="at-file-name"
                key={name}
                onClick={() => focusFile(i)}
              >
                <ToolIcon tool="changes" />
                {name}
                <span>+{i ? 6 : 2}</span>
                <em>−1</em>
              </button>
            ))}
            <p>
              The bookmark now saves the map and opens Saved. The download prompt uses the limit in{" "}
              <a className="at-link" href="#plan" onClick={showBrief}>
                {copy.ui.requirements}
              </a>
              .
            </p>
            <p>
              Pine Loop is{" "}
              <a className="at-link" href="#analyze" onClick={showSheet}>
                {size.toFixed(1)} MB
              </a>
              . Try the bookmark {size > limit ? "to see the warning" : "to save it offline"}.
            </p>
          </>
        }
      >
        <Changes limit={limit} folded={folded} fold={fold} />
        <Simulator key={limit + "-" + size} limit={limit} size={size} />
      </Workspace>
    </>
  );
}
