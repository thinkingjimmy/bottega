/**
 * [INPUT]: Localized copy, server-rendered artwork and the privacy policy route.
 * [OUTPUT]: One slide selection and one edit request across a Mac, phone, iPad and foldable.
 * [POS]: Client state for the Remote Control feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode, type KeyboardEvent } from "react";
import { D, Stroke } from "../../icons";
import { useReducedMotion } from "../../home/workflow/workflow-showcase";
import { Intro } from "./intro";
import {
  Presentation,
  Cover,
  Numbers,
  type DeckState,
  type Slide,
  type Progress,
  usePresentation,
} from "./presentation";
import { Desktop, Handheld, type View, type Device } from "./workspace";
import { FoldAnimation, type Motion } from "./foldable/animation";

const devices = ["phone", "ipad", "fold"] as const;
const icons = {
  phone: (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5.5" y="2" width="13" height="20" rx="3"></rect>
      <path d="M11 18.5h2"></path>
    </svg>
  ),
  ipad: (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="1.5" y="4" width="21" height="16" rx="2.9"></rect>
      <path d="M10 17.3h4"></path>
    </svg>
  ),
  fold: (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 4 4.2 2.6A1.8 1.8 0 0 0 2 4.4v13.3a1.9 1.9 0 0 0 1.6 1.8L12 21l8.4-1.5a1.9 1.9 0 0 0 1.6-1.8V4.4a1.8 1.8 0 0 0-2.2-1.8L12 4Zm0 0v17"></path>
    </svg>
  ),
};

function Switcher({ device, select }: { device: Device; select: (d: Device) => void }) {
  const { copy } = usePresentation();
  const labels = { phone: copy.phone, ipad: "iPad", fold: copy.foldable };
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const i = devices.indexOf(device);
    const index = {
      Home: 0,
      End: 2,
      ArrowLeft: (i + 2) % 3,
      ArrowRight: (i + 1) % 3,
      ArrowUp: (i + 2) % 3,
      ArrowDown: (i + 1) % 3,
    }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    event.currentTarget.querySelectorAll("button")[index].focus({ preventScroll: true });
    select(devices[index]);
  }
  return (
    <div className="screen-switch">
      <div
        className="at-tabs screen-modes"
        role="group"
        aria-label={copy.choose}
        onKeyDown={navigate}
      >
        {devices.map((d) => (
          <button type="button" key={d} onClick={() => select(d)} aria-pressed={device === d}>
            {icons[d]}
            {labels[d]}
          </button>
        ))}
      </div>
    </div>
  );
}

function Privacy({ policy, open }: { policy: string; open: () => void }) {
  const { copy } = usePresentation();
  return (
    <section className="content privacy-first" id="privacy" aria-labelledby="privacy-title">
      <div className="folder-scene">
        <a href="#try" className="folder-art" onClick={open} aria-label={copy.open}>
          <div aria-hidden="true" className="file-assembly">
            <div className="folder-backing" />
            <div className="paper-edge" />
            <div className="page-box sheet-cover">
              <Cover />
            </div>
            <div className="page-box sheet-numbers">
              <Numbers />
            </div>
            <div className="pocket">
              <div className="folder-hem" />
              <span>Orbit</span>
            </div>
            <div className="latch">
              <span />
              <i>
                <b />
              </i>
            </div>
          </div>
        </a>
      </div>
      <div className="local-copy">
        <h2 id="privacy-title" className="section-display">
          {copy.privacy}
        </h2>
        <p>{copy.local}</p>
        <p>{copy.relay}</p>
        <details className="transfer">
          <summary>
            {copy.disclosure} <Stroke d={D.chevronDown} />
          </summary>
          <div>
            <p>{copy.transport}</p>
            <p>{copy.provider}</p>
            <Link className="textlink" href={policy}>
              {copy.policy} <Stroke d={D.arrowRight} />
            </Link>
          </div>
        </details>
      </div>
    </section>
  );
}

type DemoProps = Pick<DeckState, "copy" | "chrome" | "locale"> & {
  policy: string;
  backdrop: ReactNode;
  children: ReactNode;
};

export function RemoteDemo({ copy, chrome, locale, policy, backdrop, children }: DemoProps) {
  const [slide, choose] = useState<Slide>(1);
  const [progress, setProgress] = useState<Progress>("draft");
  const [device, setDevice] = useState<Device>("phone");
  const [turned, setTurned] = useState(false);
  const [view, setView] = useState<View>("reading");
  const [motion, setMotion] = useState<Motion>("idle");
  const reduced = useReducedMotion();
  const folding = motion !== "idle";

  useEffect(() => {
    if (progress !== "running") return;
    const timeout = window.setTimeout(
      () => {
        setProgress("done");
        choose(1);
        setView("reading");
      },
      reduced ? 0 : 1150,
    );
    return () => window.clearTimeout(timeout);
  }, [progress, reduced]);

  function select(next: Device) {
    if (next === device && (next !== "fold" || folding)) return;
    setDevice(next);
    setTurned(false);
    setView("reading");
    setMotion(next === "fold" && !reduced && progress !== "running" ? "prepare" : "idle");
  }
  function rotate() {
    if (folding) {
      setMotion("idle");
      return;
    }
    if (view === "expanded") setView("reading");
    setTurned(!turned);
    if (device === "fold" && !reduced && progress !== "running") setMotion("prepare");
  }
  function open() {
    setMotion("idle");
    setView("reading");
    choose(1);
  }
  function send() {
    setProgress("running");
    choose(1);
  }
  return (
    <Presentation value={{ copy, chrome, locale, slide, choose, progress }}>
      <Intro copy={copy} open={open} />
      <section id="try" className="atlas-desk" aria-label={copy.title}>
        <Switcher device={device} select={select} />
        <div className="stage-wrap">
          {backdrop}
          <div
            className="device-scene"
            data-folding={motion}
            data-device={device}
            data-open={view !== "thread"}
            data-progress={progress}
          >
            <Desktop key={device} />
            {folding && (
              <FoldAnimation
                motion={motion}
                setMotion={setMotion}
                closing={turned}
                reading={view !== "thread"}
              />
            )}
            <Handheld
              device={device}
              turned={motion === "prepare" ? !turned : turned}
              view={view}
              setView={setView}
              send={send}
            />
          </div>
          {device !== "phone" && (
            <div className="stage-tip" data-mode={device}>
              <button className="twist" type="button" onClick={rotate}>
                {device === "ipad" ? (
                  <svg
                    aria-hidden="true"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1.65"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2 12A10 10 0 0 1 12 2m-4 0h4v4m10 6a10 10 0 0 1-10 10m4 0h-4v-4"></path>
                    <rect
                      x="8"
                      y="5.5"
                      width="8"
                      height="13"
                      rx="1.5"
                      transform="rotate(45 12 12)"
                    ></rect>
                  </svg>
                ) : (
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 4 4.2 2.6A1.8 1.8 0 0 0 2 4.4v13.3a1.9 1.9 0 0 0 1.6 1.8L12 21l8.4-1.5a1.9 1.9 0 0 0 1.6-1.8V4.4a1.8 1.8 0 0 0-2.2-1.8L12 4Zm0 0v17"></path>
                  </svg>
                )}
                {folding
                  ? copy.skip
                  : device === "ipad"
                    ? copy.rotate
                    : turned
                      ? copy.unfold
                      : copy.fold}
              </button>
            </div>
          )}
        </div>
      </section>
      {children}
      <Privacy policy={policy} open={open} />
    </Presentation>
  );
}
