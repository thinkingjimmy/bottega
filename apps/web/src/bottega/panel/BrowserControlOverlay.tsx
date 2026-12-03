/**
 * [INPUT]: A streamed or native viewer's control state and input function.
 * [OUTPUT]: The agent halo and compact takeover controls for the current preview.
 * [POS]: Shares control cues across streamed previews and leaves the viewport clear for its owner.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  agentBrowserHaloStyles,
  drawAgentBrowserHalo,
} from "@t3tools/client-runtime/preview/agent-browser-halo";
import {
  previewStreamControlLabel,
  type PreviewStreamControl,
  type PreviewStreamInput,
} from "@t3tools/client-runtime/preview/server-browser-stream";
import { T, useMessages } from "gt-react";
import { Bot, Square } from "lucide-react";

import { Button } from "~/components/ui/button";

export function BrowserControlOverlay({
  control,
  controlsOnly,
  showHalo,
  send,
}: {
  readonly control: PreviewStreamControl | null;
  readonly controlsOnly: boolean;
  readonly showHalo: boolean;
  readonly send: (input: PreviewStreamInput) => void;
}) {
  const messages = useMessages();
  if (!control) return null;
  const label = previewStreamControlLabel(control, messages);
  if (label === null) return null;

  const agent = control.controller === "agent";
  return (
    <>
      {controlsOnly ? <div className="pointer-events-auto absolute inset-0" aria-hidden /> : null}
      {agent && showHalo ? (
        <div aria-hidden data-browser-agent-halo>
          <style>{agentBrowserHaloStyles}</style>
          <canvas data-browser-agent-halo-canvas ref={drawAgentBrowserHalo} />
          <div data-browser-agent-halo-fallback />
          <div data-browser-agent-halo-matrix />
        </div>
      ) : null}
      <div className="pointer-events-none visible absolute inset-x-2 bottom-3 z-20 flex justify-center">
        <div
          className="pointer-events-auto flex max-w-full min-w-0 items-center gap-1 rounded-xl border border-(--bottega-island-border) bg-(--bottega-island-bg)/95 p-1 text-(--bottega-island-fg) shadow-lg"
          data-browser-agent-controls={agent ? "" : undefined}
        >
          <span className="flex min-w-0 items-center gap-1.5 px-1.5 text-xs" role="status">
            {agent ? <Bot className="size-3.5 shrink-0" aria-hidden /> : null}
            <span className="truncate">{label}</span>
          </span>
          {control.canOperate && control.controller !== "another-viewer" ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => send({ type: "takeControl" })}>
                <T>Take control</T>
              </Button>
              {agent ? (
                <Button variant="overlay" size="sm" onClick={() => send({ type: "stopAgent" })}>
                  <Square aria-hidden />
                  <T>Stop</T>
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
