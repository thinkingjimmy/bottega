/**
 * [INPUT]: Uses localized DemoData (Canvas chrome and the Build apps demo copy), the Weekend Atlas screen captures, and product icons.
 * [OUTPUT]: Exports WorkspaceScreenId, CanvasPanel (supporting full/minimal chrome, active screen highlight, and optional comment pin), and DevicePanel (supporting live screen switching and optional touch echo).
 * [POS]: Shared panel content imported by components/home/workflow/workflow-showcase.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { DemoData } from "@/lib/agents";
import { D, Stroke } from "../../../icons";

/* The demo app is English product content, like the editor screenshots, so its screen names stay fixed. */
const SCREENS = ["explore", "trail", "saved"] as const;
export type WorkspaceScreenId = (typeof SCREENS)[number];
const SCREEN_NAMES: Record<WorkspaceScreenId, string> = {
  explore: "Explore",
  trail: "Trail",
  saved: "Saved",
};
const CANVAS_TITLE = "Weekend Atlas · App screens";
const DEVICE_NAME = "iPhone 18 Pro · iOS 26";

export function CanvasPanel({
  demo,
  minimal = false,
  selectedScreen = "saved",
  commentPin,
}: {
  demo: DemoData;
  minimal?: boolean;
  selectedScreen?: WorkspaceScreenId;
  commentPin?: { screen: WorkspaceScreenId; badge: string };
}) {
  const artifact = demo.copy.artifact;
  const copy = demo.copy.build.canvas;
  return (
    <div className="artifact-editor ws-canvas wf-canvas">
      <div className="artifact-head">
        <span className="artifact-editor-title">
          <span className="win-title">{CANVAS_TITLE}</span>
          <Stroke d={D.chevronDown} size={12} />
        </span>
      </div>
      <div className="artifact-canvas" data-minimal={minimal || undefined}>
        <span className="artifact-page-picker">
          <span className="artifact-control">
            {artifact.page.replace("{number}", "1")}
            <Stroke d={D.chevronDown} size={11} />
          </span>
        </span>
        <div className="artifact-toolbar">
          <span className="artifact-control">
            <Stroke d={D.play} size={14} width={1.8} />
          </span>
          <span className="artifact-toolbar-icon">
            <Stroke d={D.sliders} size={14} />
          </span>
          <span className="artifact-control">
            50%
            <Stroke d={D.chevronDown} size={11} />
          </span>
        </div>
        <div className="artifact-canvas-body wf-canvas-boards">
          {SCREENS.map((screen) => (
            <figure
              className="ws-board wf-canvas-board"
              data-selected={screen === selectedScreen}
              key={screen}
            >
              <figcaption>{SCREEN_NAMES[screen]}</figcaption>
              <Image src={`/app-screens/${screen}.webp`} width={402} height={874} alt="" />
              {commentPin && commentPin.screen === screen ? (
                <span className="ra-sync-pc-pin">{commentPin.badge}</span>
              ) : null}
            </figure>
          ))}
          {minimal ? null : (
            <div className="ws-comment wf-canvas-comment">
              <span className="ws-comment-pin">{copy.author.slice(0, 1)}</span>
              <span className="ws-comment-card">
                <strong>{copy.author}</strong>
                {copy.comment}
                <span className="ws-comment-send">{copy.send}</span>
              </span>
            </div>
          )}
        </div>
        {minimal ? null : (
          <div className="artifact-tool-dock">
            <span className="artifact-selected-tool">
              <Stroke d={D.mousePointer} size={14} />
            </span>
            <Stroke d={D.hand} size={14} />
            <Stroke d={D.type} size={14} />
            <Stroke d={D.hash} size={14} />
            <Stroke d={D.stickyNote} size={14} />
            <Stroke d={D.pencilLine} size={14} />
            <span className="artifact-ask-tool">{artifact.askAgent}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* The product's device rail, top to bottom: hardware, display, tools, then the 3D or flat view. */
const RAIL = [
  ["house", "rotateDevice", "moon", "type"],
  ["wrench", "camera", "moreHorizontal"],
  ["cube", "square"],
] as const;

export function DevicePanel({
  screen = "trail",
  touchEchoLeft,
}: {
  screen?: WorkspaceScreenId;
  touchEchoLeft?: string;
} = {}) {
  return (
    <div className="ws-device">
      <div className="ws-phone">
        <span className="ws-island" />
        <Image src={`/app-screens/${screen}.webp`} width={402} height={874} alt="" />
        {touchEchoLeft ? (
          <span
            key={`${screen}-${touchEchoLeft}`}
            className="ra-sync-pc-echo"
            style={{ left: touchEchoLeft }}
          />
        ) : null}
      </div>
      <div className="ws-rail">
        {RAIL.map((group, index) => (
          <div className="ws-rail-group" key={group[0]} data-first={index === 0 || undefined}>
            {group.map((name) => (
              <span className="ws-rail-btn" data-on={name === "square" || undefined} key={name}>
                <Stroke d={D[name]} size={15} width={1.8} />
              </span>
            ))}
          </div>
        ))}
      </div>
      <span className="ws-device-name">{DEVICE_NAME}</span>
    </div>
  );
}
