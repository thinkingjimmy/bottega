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
        className="chip-bar screen-modes"
        role="group"
        aria-label={copy.choose}
        onKeyDown={navigate}
      >
        {devices.map((d) => (
          <button
            type="button"
            className="chip"
            key={d}
            onClick={() => select(d)}
            aria-pressed={device === d}
          >
            {icons[d]}
            <span>{labels[d]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Privacy({ policy, open }: { policy: string; open: () => void }) {
  const { copy, chrome } = usePresentation();
  return (
    <section className="privacy-band" id="privacy" aria-labelledby="privacy-title">
      <div className="privacy-vault">
        <div className="folder-stage">
          <a href="#try" className="folder-art" onClick={open} aria-label={copy.open}>
            <div aria-hidden="true" className="file-assembly">
              <div className="folder-backing" />
              <div className="page-box sheet-cover">
                <Cover />
              </div>
              <div className="page-box sheet-numbers">
                <Numbers />
              </div>
              <div className="pocket">
                <div className="folder-hem" />
                <span className="folder-device">
                  <Stroke d={D.monitor} size={14} width={1.75} />
                  <span>{chrome.device}</span>
                </span>
              </div>
              <svg className="latch-svg" viewBox="0 0 88 112" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="rc-padlock-shackle" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#8b909a" />
                    <stop offset="24%" stopColor="#ffffff" />
                    <stop offset="52%" stopColor="#808692" />
                    <stop offset="82%" stopColor="#eef0f4" />
                    <stop offset="100%" stopColor="#8e949f" />
                  </linearGradient>
                  <linearGradient id="rc-padlock-body" x1="0.1" y1="0" x2="0.9" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="30%" stopColor="#eef0f4" />
                    <stop offset="76%" stopColor="#cfd3dc" />
                    <stop offset="100%" stopColor="#a5abb6" />
                  </linearGradient>
                </defs>
                <path
                  d="M22 48 V30 C22 16 32 8 44 8 C56 8 66 16 66 30 V48"
                  stroke="url(#rc-padlock-shackle)"
                  strokeWidth="11"
                  strokeLinecap="round"
                />
                <rect
                  x="10"
                  y="42"
                  width="68"
                  height="58"
                  rx="16"
                  fill="url(#rc-padlock-body)"
                  stroke="#ffffff"
                  strokeOpacity="0.8"
                  strokeWidth="1.2"
                />
                <circle cx="44" cy="66" r="6.5" fill="#18191e" />
                <path d="M40.8 70 L39 83.5 Q44 85 49 83.5 L47.2 70 Z" fill="#18191e" />
              </svg>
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
              <span>{copy.disclosure}</span>
              <Stroke d={D.chevronDown} size={15} width={1.85} />
            </summary>
            <div>
              <p>{copy.transport}</p>
              <p>{copy.provider}</p>
              <Link className="textlink" href={policy}>
                <span>{copy.policy}</span>
                <Stroke d={D.arrowUpRight} size={13} width={2} />
              </Link>
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}

type DemoProps = Pick<DeckState, "copy" | "chrome" | "locale"> & {
  policy: string;
  action: ReactNode;
  backdrop: ReactNode;
  children: ReactNode;
};

export function RemoteDemo({
  copy,
  chrome,
  locale,
  policy,
  action,
  backdrop,
  children,
}: DemoProps) {
  const [slide, choose] = useState<Slide>(1);
  const [progress, setProgress] = useState<Progress>("draft");
  const [device, setDevice] = useState<Device>("phone");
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
    setView("reading");
    setMotion(next === "fold" && !reduced && progress !== "running" ? "prepare" : "idle");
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
      <Intro copy={copy} open={open} action={action} />
      <section id="try" className="atlas-desk" aria-label={copy.title}>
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
                closing={false}
                reading={view !== "thread"}
              />
            )}
            <Handheld
              device={device}
              turned={motion === "prepare"}
              view={view}
              setView={setView}
              send={send}
            />
          </div>
        </div>
        <Switcher device={device} select={select} />
      </section>
      {children}
      <Privacy policy={policy} open={open} />
    </Presentation>
  );
}
