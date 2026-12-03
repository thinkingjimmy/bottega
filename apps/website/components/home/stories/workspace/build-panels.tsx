/**
 * [INPUT]: Uses localized DemoData (Canvas chrome and the Build apps demo copy), the Weekend Atlas screen captures, and product icons.
 * [OUTPUT]: Exports CanvasPanel, DevicePanel, and BrowserPanel, the three right-hand panels of the Build apps story.
 * [POS]: Panel content for workspace/build-story.tsx; the Chat column comes from story-window.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { DemoData } from "@/lib/agents";
import { D, Stroke } from "../../../icons";

/* The demo app is English product content, like the editor screenshots, so its screen names stay fixed. */
const SCREENS = ["explore", "trail", "saved"] as const;
const SCREEN_NAMES = { explore: "Explore", trail: "Trail", saved: "Saved" } as const;
const CANVAS_TITLE = "Weekend Atlas · App screens";
const DEVICE_NAME = "iPhone 18 Pro · iOS 26";
export const DEV_URL = "localhost:5173";

export function CanvasPanel({ demo }: { demo: DemoData }) {
  const artifact = demo.copy.artifact;
  const copy = demo.copy.build.canvas;
  return (
    <div className="artifact-editor ws-canvas">
      <div className="artifact-head">
        <span className="artifact-editor-title">
          <span className="win-title">{CANVAS_TITLE}</span>
          <Stroke d={D.chevronDown} size={12} />
        </span>
        <span className="artifact-editor-actions">
          <Stroke d={D.history} size={15} width={1.7} />
          <Stroke d={D.messageCircle} size={15} width={1.7} />
          <span className="artifact-ask-agent">
            <span>
              <Stroke d={D.message} size={15} width={1.7} />
            </span>
            <span className="artifact-ask-label">{artifact.askAgent}</span>
          </span>
          <Stroke d={D.refreshCw} size={15} width={1.7} />
        </span>
      </div>
      <div className="artifact-canvas">
        <span className="artifact-page-picker">
          <span className="artifact-control">
            {artifact.page.replace("{number}", "1")}
            <Stroke d={D.chevronDown} size={11} />
          </span>
        </span>
        <div className="artifact-toolbar">
          <span className="artifact-control">
            <Stroke d={D.play} size={15} width={1.8} />
          </span>
          <span className="artifact-toolbar-icon">
            <Stroke d={D.sliders} size={15} />
          </span>
          <span className="artifact-control">
            50%
            <Stroke d={D.chevronDown} size={11} />
          </span>
        </div>
        <div className="artifact-canvas-body ws-boards">
          {SCREENS.map((screen) => (
            <figure className="ws-board" data-selected={screen === "saved"} key={screen}>
              <figcaption>{SCREEN_NAMES[screen]}</figcaption>
              <Image src={`/app-screens/${screen}.webp`} width={402} height={874} alt="" />
            </figure>
          ))}
          <div className="ws-comment">
            <span className="ws-comment-pin">{copy.author.slice(0, 1)}</span>
            <span className="ws-comment-card">
              <strong>{copy.author}</strong>
              {copy.comment}
              <span className="ws-comment-send">{copy.send}</span>
            </span>
          </div>
        </div>
        <div className="artifact-tool-dock">
          <span className="artifact-selected-tool">
            <Stroke d={D.mousePointer} size={15} />
          </span>
          <Stroke d={D.hand} size={15} />
          <Stroke d={D.type} size={15} />
          <Stroke d={D.hash} size={15} />
          <Stroke d={D.stickyNote} size={15} />
          <Stroke d={D.pencilLine} size={15} />
          <span className="artifact-ask-tool">{artifact.askAgent}</span>
        </div>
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

export function DevicePanel() {
  return (
    <div className="ws-device">
      <div className="ws-phone">
        <span className="ws-island" />
        <Image src="/app-screens/trail.webp" width={402} height={874} alt="" />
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

export function BrowserPanel({ demo }: { demo: DemoData }) {
  const copy = demo.copy.build.browser;
  return (
    <div className="ws-browser">
      <div className="ws-chrome">
        <span className="ws-icon-btn">
          <Stroke d={D.arrowLeft} size={15} width={1.8} />
        </span>
        <span className="ws-icon-btn" data-dim>
          <Stroke d={D.arrowRight} size={15} width={1.8} />
        </span>
        <span className="ws-icon-btn">
          <Stroke d={D.refreshCw} size={14} width={1.8} />
        </span>
        <span className="ws-url">
          <span className="ws-favicon" />
          <span>{DEV_URL}</span>
          <Stroke d={D.externalLink} size={13} width={1.8} />
        </span>
        <span className="ws-icon-btn" data-on>
          <Stroke d={D.mousePointerClick} size={15} width={1.8} />
        </span>
        <span className="ws-icon-btn">
          <Stroke d={D.camera} size={15} width={1.8} />
        </span>
        <span className="ws-icon-btn">
          <Stroke d={D.moreHorizontal} size={15} width={1.8} />
        </span>
      </div>
      <div className="ws-site">
        <div className="ws-site-nav">
          <b>Weekend Atlas</b>
          <span>Journal</span>
          <span>Plan a walk</span>
        </div>
        <div className="ws-site-art" />
        <div className="ws-site-copy">
          <h4>Closer to the trail.</h4>
          <p>
            Find a route for the time you have, with a note on the terrain and photos from the walk.
          </p>
          <span className="ws-site-cta">
            Browse trails
            <span className="ws-pick-tag">button.cta · 128×36</span>
          </span>
        </div>
        <div className="ws-pick-tools">
          {copy.tools.map((tool, index) => (
            <span key={tool} data-on={index === 0 || undefined}>
              {tool}
            </span>
          ))}
        </div>
        <div className="ws-pick-editor">
          <span className="ws-pick-drag">⠿</span>
          <p>{copy.note}</p>
          <span className="ws-pick-row">
            <span className="ws-icon-btn">
              <Stroke d={D.mic} size={14} width={1.8} />
            </span>
            <span className="ws-pick-attach">{copy.attach}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
