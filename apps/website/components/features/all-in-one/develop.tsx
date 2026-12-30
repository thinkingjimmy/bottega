/**
 * [INPUT]: The current download rule and size, plus the project’s real Trail and Saved captures.
 * [OUTPUT]: Chat-linked interactive Simulator preview with a live cellular download warning.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { D, Stroke } from "../../icons";
import { Hint } from "./annotation";
import { FileLink, Pane, Prompt, Screen, Workspace, useGuide } from "./workspace";

function Simulator({
  limit,
  size,
  step,
  save,
  reset,
}: {
  limit: number;
  size: number;
  step: number;
  save: () => void;
  reset: () => void;
}) {
  const { copy } = useGuide();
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
  showBrief,
  showSheet,
}: {
  limit: number;
  size: number;
  showBrief: () => void;
  showSheet: () => void;
}) {
  const { copy } = useGuide();
  const [step, setStep] = useState(0);
  const [lastKey, setLastKey] = useState(`${limit}-${size}`);
  const currentKey = `${limit}-${size}`;
  if (currentKey !== lastKey) {
    setLastKey(currentKey);
    setStep(0);
  }
  const save = () => setStep((current) => (current === 0 && size > limit ? 1 : 2));
  const reset = () => setStep(0);
  return (
    <Workspace
      title={copy.ui.threads[2]}
      step={2}
      example={{
        prompt: copy.ui.tryBookmark,
        reply:
          size > limit
            ? copy.ui.dataWarning
                .replace("{size}", size.toFixed(1))
                .replace("{limit}", String(limit))
            : copy.ui.savedOffline,
        apply: () => setStep(size > limit ? 1 : 2),
      }}
      chat={
        <>
          <Prompt>
            Make the bookmark save the map offline. Ask before downloading more than {limit} MB on
            cellular.
          </Prompt>
          <FileLink tool="simulator" onClick={save}>
            iPhone 18 Pro · Pine Loop
          </FileLink>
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
      <Simulator limit={limit} size={size} step={step} save={save} reset={reset} />
    </Workspace>
  );
}
