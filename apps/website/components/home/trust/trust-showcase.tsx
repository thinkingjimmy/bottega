"use client";

/**
 * [INPUT]: Uses React state/timers, next/image, localized SiteCatalog trust showcase copy, usePlayWhenSeen, shared icons, and TerminalFigure.
 * [OUTPUT]: Exports TrustShowcase and RelayFlowPanel, pairing open-source terminal verification with the minimal Connect tunnel pass-through diagram.
 * [POS]: Core interactive showcase rendered inside TrustSection on the homepage, with RelayFlowPanel also reused by RemoteControlFeatureArticle.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
} from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../../icons";
import { usePlayWhenSeen } from "../../reels/use-play-when-seen";
import { TerminalFigure } from "../figures/terminal-figure";

type TrustShowcaseCopy = SiteCatalog["home"]["trust"]["showcase"];

const DWELL_MS = 6500;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const STEPS = [
  { id: "source", num: "01" },
  { id: "relay", num: "02" },
] as const;

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function RelayFlowPanel({ copy }: { copy: TrustShowcaseCopy["relayPanel"] }) {
  return (
    <div className="trust-relay">
      <div className="trust-relay-grid">
        <div className="trust-node">
          <span className="trust-node-icon">
            <Stroke d={D.smartphone} size={24} width={1.8} />
          </span>
          <div className="trust-node-text">
            <strong>{copy.phoneTitle}</strong>
            <span>{copy.phoneSub}</span>
          </div>
        </div>

        <div className="trust-conduit">
          <div className="trust-track trust-track--fwd">
            <span className="trust-packet trust-packet--fwd-1" />
          </div>
          <div className="trust-track trust-track--ret">
            <span className="trust-packet trust-packet--ret-1" />
          </div>
        </div>

        <div className="trust-node trust-node--relay">
          <Image src="/app-icon.png" alt="" width={34} height={34} className="trust-relay-icon" />
          <div className="trust-node-text">
            <strong>{copy.relayTitle}</strong>
            <span className="trust-relay-status">{copy.relayStatus}</span>
            <span className="trust-relay-sub">{copy.relaySub}</span>
          </div>
        </div>

        <div className="trust-conduit">
          <div className="trust-track trust-track--fwd">
            <span className="trust-packet trust-packet--fwd-2" />
          </div>
          <div className="trust-track trust-track--ret">
            <span className="trust-packet trust-packet--ret-2" />
          </div>
        </div>

        <div className="trust-node">
          <span className="trust-node-icon">
            <Stroke d={D.monitor} size={24} width={1.8} />
          </span>
          <div className="trust-node-text">
            <strong>{copy.computerTitle}</strong>
            <span className="trust-node-local">{copy.computerSub}</span>
          </div>
        </div>
      </div>

      <p className="trust-relay-caption">{copy.caption}</p>
    </div>
  );
}

export function TrustShowcase({ copy }: { copy: TrustShowcaseCopy }) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => true);
  const [active, setActive] = useState(0);
  const [autoStopped, setAutoStopped] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const stageId = useId();
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);

  const running = play && !autoStopped && !reducedMotion && !focusPaused;

  useEffect(() => {
    if (!running) return;
    timer.current = setInterval(() => {
      setActive((current) => (current + 1) % STEPS.length);
    }, DWELL_MS);
    return () => clearInterval(timer.current);
  }, [running]);

  const pick = (index: number) => {
    clearInterval(timer.current);
    setAutoStopped(true);
    setActive(index);
  };

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.matches(":focus-visible")) {
      setFocusPaused(true);
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setFocusPaused(false);
    }
  };

  const currentStep = STEPS[active];
  const currentMeta = copy.steps[currentStep.id];

  return (
    <div className="wf-split trust-split" ref={frame} onFocus={handleFocus} onBlur={handleBlur}>
      <div className="wf-rail" aria-label={copy.ariaLabel}>
        <div className="wf-items">
          {STEPS.map((step, index) => {
            const isActive = index === active;
            const stepCopy = copy.steps[step.id];
            const note = "note" in stepCopy ? stepCopy.note : null;

            return (
              <div className="wf-item" data-active={isActive || undefined} key={step.id}>
                <button
                  type="button"
                  className="wf-trigger"
                  aria-expanded={isActive}
                  aria-controls={isActive ? stageId : undefined}
                  onClick={() => pick(index)}
                >
                  <span className="wf-trigger-main">
                    <span className="wf-num">{step.num}</span>
                    <span className="wf-step-title">{stepCopy.title}</span>
                  </span>
                  <span className="wf-chevron" aria-hidden="true">
                    <Stroke d={isActive ? D.chevronUp : D.chevronDown} size={13} width={2} />
                  </span>
                </button>

                {isActive ? (
                  <>
                    <div className="wf-body trust-body">
                      <p className="wf-desc trust-desc">{stepCopy.description}</p>
                      {note ? <p className="trust-note">{note}</p> : null}
                    </div>
                    <div className="wf-progress" aria-hidden="true">
                      <span
                        key={`${active}-${running}`}
                        className="wf-progress-bar"
                        data-running={running ? "on" : "off"}
                        style={{ "--wf-dwell-ms": `${DWELL_MS}ms` } as CSSProperties}
                      />
                    </div>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <div
        className="wf-stage trust-stage"
        data-markdown-ignore="true"
        id={stageId}
        role="region"
        aria-label={currentMeta.title}
      >
        <div
          className="trust-panel"
          data-active={currentStep.id === "source" || undefined}
          aria-hidden={currentStep.id !== "source" || undefined}
        >
          <TerminalFigure copy={copy.terminal} />
        </div>
        <div
          className="trust-panel"
          data-active={currentStep.id === "relay" || undefined}
          aria-hidden="true"
        >
          <RelayFlowPanel copy={copy.relayPanel} />
        </div>
      </div>
    </div>
  );
}
