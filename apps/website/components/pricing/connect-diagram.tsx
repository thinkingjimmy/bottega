"use client";

/**
 * [INPUT]: Uses PricingCatalog["connect"] copy and optional controlled PlanMode props
 * [OUTPUT]: Exports PlanMode and ConnectDiagram: the interactive Basic/Pro 3×3 symmetrical Connect topology section with seamless top-left switcher
 * [POS]: Section 3 of PricingPageView, visually explaining Bottega Connect computer slots and unlimited controlling devices
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { PricingCatalog } from "@/lib/pricing";

export type PlanMode = "basic" | "pro";

interface WireMetrics {
  inW: number;
  inH: number;
  c1Y: number;
  c2Y: number;
  c3Y: number;
  hubInY: number;
  hubTop: number;
  outW: number;
  outH: number;
  hubOutY: number;
  s1Y: number;
  s2Y: number;
  s3Y: number;
}

const DEFAULT_METRICS: WireMetrics = {
  inW: 84,
  inH: 354,
  c1Y: 85,
  c2Y: 196,
  c3Y: 307,
  hubInY: 196,
  hubTop: 150,
  outW: 84,
  outH: 354,
  hubOutY: 196,
  s1Y: 85,
  s2Y: 196,
  s3Y: 307,
};

function centerY(el: HTMLElement, containerTop: number): number {
  const rect = el.getBoundingClientRect();
  return Math.round((rect.top + rect.height / 2 - containerTop) * 10) / 10;
}

function sameMetrics(a: WireMetrics, b: WireMetrics): boolean {
  return (
    a.inW === b.inW &&
    a.inH === b.inH &&
    a.c1Y === b.c1Y &&
    a.c2Y === b.c2Y &&
    a.c3Y === b.c3Y &&
    a.hubInY === b.hubInY &&
    a.hubTop === b.hubTop &&
    a.outW === b.outW &&
    a.outH === b.outH &&
    a.hubOutY === b.hubOutY &&
    a.s1Y === b.s1Y &&
    a.s2Y === b.s2Y &&
    a.s3Y === b.s3Y
  );
}

function PhoneIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="14" height="20" x="5" y="2" rx="2.5" />
      <path d="M12 18h.01" />
    </svg>
  );
}

function LaptopIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="18" height="12" x="3" y="4" rx="2" />
      <path d="M2 20h20" />
    </svg>
  );
}

function InfinityIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z" />
    </svg>
  );
}

function DesktopIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="20" height="14" x="2" y="3" rx="2" />
      <path d="M8 21h8" />
      <path d="M12 17v4" />
    </svg>
  );
}

function ServerIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="20" height="8" x="2" y="2" rx="2" />
      <rect width="20" height="8" x="2" y="14" rx="2" />
      <path d="M6 6h.01" />
      <path d="M6 18h.01" />
    </svg>
  );
}

function DownArrow({ active = true }: { active?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={
        active ? "pricing-connect-down pricing-connect-down--active" : "pricing-connect-down"
      }
      width="18"
      height="24"
      viewBox="0 0 18 24"
      fill="none"
    >
      <path d="M9 1v18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M4.5 14.5 9 20l4.5-5.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ConnectDiagram({
  copy,
  mode: controlledMode,
  onModeChange,
}: {
  copy: PricingCatalog["connect"];
  mode?: PlanMode;
  onModeChange?: (next: PlanMode) => void;
}) {
  const [uncontrolledMode, setUncontrolledMode] = useState<PlanMode>("pro");
  const mode = controlledMode ?? uncontrolledMode;
  const setMode = (next: PlanMode) => {
    if (onModeChange) onModeChange(next);
    else setUncontrolledMode(next);
  };

  const [metrics, setMetrics] = useState<WireMetrics>(DEFAULT_METRICS);
  const isPro = mode === "pro";

  const topologyRef = useRef<HTMLDivElement>(null);
  const wireInRef = useRef<HTMLDivElement>(null);
  const wireOutRef = useRef<HTMLDivElement>(null);
  const client1Ref = useRef<HTMLDivElement>(null);
  const client2Ref = useRef<HTMLDivElement>(null);
  const client3Ref = useRef<HTMLDivElement>(null);
  const hubColRef = useRef<HTMLDivElement>(null);
  const hubRef = useRef<HTMLDivElement>(null);
  const slot1Ref = useRef<HTMLDivElement>(null);
  const slot2Ref = useRef<HTMLDivElement>(null);
  const slot3Ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const topology = topologyRef.current;
    const wireIn = wireInRef.current;
    const wireOut = wireOutRef.current;
    const client1 = client1Ref.current;
    const client2 = client2Ref.current;
    const client3 = client3Ref.current;
    const hubCol = hubColRef.current;
    const hub = hubRef.current;
    const slot1 = slot1Ref.current;
    const slot2 = slot2Ref.current;
    const slot3 = slot3Ref.current;
    if (
      !topology ||
      !wireIn ||
      !wireOut ||
      !client1 ||
      !client2 ||
      !client3 ||
      !hubCol ||
      !hub ||
      !slot1 ||
      !slot2 ||
      !slot3
    ) {
      return;
    }

    let cancelled = false;
    const measure = () => {
      if (cancelled) return;
      const inRect = wireIn.getBoundingClientRect();
      const outRect = wireOut.getBoundingClientRect();
      if (inRect.width < 20 || inRect.height < 60 || outRect.width < 20 || outRect.height < 60) {
        return;
      }
      const hubColRect = hubCol.getBoundingClientRect();
      const hubRect = hub.getBoundingClientRect();
      const s2Y = centerY(slot2, outRect.top);
      const hubTop = Math.max(
        0,
        Math.round((outRect.top + s2Y - hubColRect.top - hubRect.height / 2) * 10) / 10,
      );
      const hubCenterViewportY = hubColRect.top + hubTop + hubRect.height / 2;
      const next: WireMetrics = {
        inW: Math.round(inRect.width),
        inH: Math.round(inRect.height),
        c1Y: centerY(client1, inRect.top),
        c2Y: centerY(client2, inRect.top),
        c3Y: centerY(client3, inRect.top),
        hubInY: Math.round((hubCenterViewportY - inRect.top) * 10) / 10,
        hubTop,
        outW: Math.round(outRect.width),
        outH: Math.round(outRect.height),
        hubOutY: Math.round((hubCenterViewportY - outRect.top) * 10) / 10,
        s1Y: centerY(slot1, outRect.top),
        s2Y,
        s3Y: centerY(slot3, outRect.top),
      };
      setMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [topology, client1, client2, client3, hubCol, hub, slot1, slot2, slot3]) {
      observer.observe(el);
    }
    document.fonts?.ready.then(measure);

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [mode]);

  const inMid = Math.round(metrics.inW * 0.45);
  const inBusTop = Math.min(metrics.c1Y, metrics.c2Y, metrics.c3Y, metrics.hubInY);
  const inBusBottom = Math.max(metrics.c1Y, metrics.c2Y, metrics.c3Y, metrics.hubInY);
  const outMid = Math.round(metrics.outW * 0.45);

  return (
    <section className="pricing-connect" id="connect" aria-labelledby="pricing-connect-title">
      <div className="pricing-connect-intro">
        <h2 id="pricing-connect-title">{copy.title}</h2>
        <p>{copy.description}</p>
      </div>

      <div className="pricing-diagram-card">
        <div className="pricing-diagram-controls">
          <div className="pricing-segmented" role="group" aria-label={copy.switcherLabel}>
            <button
              type="button"
              aria-pressed={!isPro}
              className={!isPro ? "pricing-segmented-btn is-active" : "pricing-segmented-btn"}
              onClick={() => setMode("basic")}
            >
              {copy.basicTab}
            </button>
            <button
              type="button"
              aria-pressed={isPro}
              className={isPro ? "pricing-segmented-btn is-active" : "pricing-segmented-btn"}
              onClick={() => setMode("pro")}
            >
              {copy.proTab}
            </button>
          </div>
        </div>

        <div className="pricing-topology" ref={topologyRef}>
          {/* Column 1: 3 Controlling devices (unlimited, not counted) */}
          <div className="pricing-topo-col pricing-topo-col--clients">
            <p className="pricing-topo-label">{copy.clientsHeading}</p>
            <div className="pricing-topo-stack pricing-topo-stack--clients">
              <div className="pricing-node pricing-node--client" ref={client1Ref}>
                <span className="pricing-node-icon">
                  <PhoneIcon />
                </span>
                <div className="pricing-node-text">
                  <strong>{copy.clientPhoneTitle}</strong>
                  <span>{copy.clientPhoneNote}</span>
                </div>
              </div>
              <div className="pricing-node pricing-node--client" ref={client2Ref}>
                <span className="pricing-node-icon">
                  <LaptopIcon />
                </span>
                <div className="pricing-node-text">
                  <strong>{copy.clientLaptopTitle}</strong>
                  <span>{copy.clientLaptopNote}</span>
                </div>
              </div>
              <div className="pricing-node pricing-node--unlimited" ref={client3Ref}>
                <span className="pricing-node-icon pricing-node-icon--unlimited">
                  <InfinityIcon />
                </span>
                <div className="pricing-node-text">
                  <strong>{copy.clientUnlimitedTitle}</strong>
                  <span>{copy.clientUnlimitedNote}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Connector 1: 3 Controlling Devices -> Hub */}
          <div className="pricing-topo-wire pricing-topo-wire--in" ref={wireInRef}>
            <svg
              className="pricing-wire-desktop"
              role="img"
              aria-label={copy.arrowInLabel}
              viewBox={`0 0 ${metrics.inW} ${metrics.inH}`}
            >
              <path
                d={`M 4 ${metrics.c1Y} H ${inMid} M 4 ${metrics.c2Y} H ${inMid} M 4 ${metrics.c3Y} H ${inMid} M ${inMid} ${inBusTop} V ${inBusBottom}`}
                fill="none"
                stroke="var(--pricing-wire-muted)"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="4" cy={metrics.c1Y} r="3" fill="var(--pricing-wire-dot)" />
              <circle cx="4" cy={metrics.c2Y} r="3" fill="var(--pricing-wire-dot)" />
              <circle cx="4" cy={metrics.c3Y} r="3" fill="var(--pricing-wire-dot)" />
              <path
                d={`M ${inMid} ${metrics.hubInY} H ${metrics.inW - 10}`}
                fill="none"
                stroke="var(--ink)"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <polygon
                points={`${metrics.inW - 12},${metrics.hubInY - 5.5} ${metrics.inW - 1},${metrics.hubInY} ${metrics.inW - 12},${metrics.hubInY + 5.5}`}
                fill="var(--ink)"
              />
            </svg>
            <div className="pricing-wire-mobile">
              <DownArrow active={false} />
            </div>
          </div>

          {/* Column 3: Bottega Connect Hub */}
          <div
            className="pricing-topo-col pricing-topo-col--hub"
            ref={hubColRef}
            style={{ "--pricing-hub-top": `${metrics.hubTop}px` } as CSSProperties}
          >
            <div className="pricing-hub-card" ref={hubRef}>
              <Image
                src="/app-icon.png"
                alt=""
                width={38}
                height={38}
                className="pricing-hub-icon"
              />
              <div className="pricing-hub-text">
                <strong>{copy.hubTitle}</strong>
                <span>{copy.hubSubtitle}</span>
              </div>
            </div>
            <p className="pricing-hub-caption">{copy.hubCaption}</p>
          </div>

          {/* Connector 2: Hub -> 3 Host Slots */}
          <div className="pricing-topo-wire pricing-topo-wire--out" ref={wireOutRef}>
            <svg
              className="pricing-wire-desktop"
              role="img"
              aria-label={
                isPro
                  ? `${copy.arrowSlot1Label}; ${copy.arrowSlot2Label}; ${copy.arrowSlot3Label}`
                  : copy.arrowSlot1Label
              }
              viewBox={`0 0 ${metrics.outW} ${metrics.outH}`}
            >
              {!isPro ? (
                <>
                  <path
                    d={`M ${outMid} ${metrics.hubOutY} V ${metrics.s2Y} H ${metrics.outW - 2}`}
                    fill="none"
                    stroke="var(--line-2)"
                    strokeWidth="1.6"
                    strokeDasharray="5 5"
                  />
                  <path
                    d={`M ${outMid} ${metrics.hubOutY} V ${metrics.s3Y} H ${metrics.outW - 2}`}
                    fill="none"
                    stroke="var(--line-2)"
                    strokeWidth="1.6"
                    strokeDasharray="5 5"
                  />
                </>
              ) : null}

              <path
                d={`M 0 ${metrics.hubOutY} H ${outMid}`}
                fill="none"
                stroke="var(--green)"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <path
                d={`M ${outMid} ${metrics.hubOutY} V ${metrics.s1Y} H ${metrics.outW - 10}`}
                fill="none"
                stroke="var(--green)"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polygon
                points={`${metrics.outW - 12},${metrics.s1Y - 5.5} ${metrics.outW - 1},${metrics.s1Y} ${metrics.outW - 12},${metrics.s1Y + 5.5}`}
                fill="var(--green)"
              />

              {isPro ? (
                <>
                  <path
                    d={`M ${outMid} ${metrics.hubOutY} V ${metrics.s2Y} H ${metrics.outW - 10}`}
                    fill="none"
                    stroke="var(--green)"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon
                    points={`${metrics.outW - 12},${metrics.s2Y - 5.5} ${metrics.outW - 1},${metrics.s2Y} ${metrics.outW - 12},${metrics.s2Y + 5.5}`}
                    fill="var(--green)"
                  />
                  <path
                    d={`M ${outMid} ${metrics.hubOutY} V ${metrics.s3Y} H ${metrics.outW - 10}`}
                    fill="none"
                    stroke="var(--green)"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polygon
                    points={`${metrics.outW - 12},${metrics.s3Y - 5.5} ${metrics.outW - 1},${metrics.s3Y} ${metrics.outW - 12},${metrics.s3Y + 5.5}`}
                    fill="var(--green)"
                  />
                </>
              ) : null}
            </svg>
            <div className="pricing-wire-mobile">
              <DownArrow active />
            </div>
          </div>

          {/* Column 5: 3 Host Computer Slot Bays */}
          <div className="pricing-topo-col pricing-topo-col--hosts">
            <p className="pricing-topo-label pricing-topo-label--host">
              {isPro ? copy.hostsHeadingPro : copy.hostsHeadingBasic}
            </p>
            <div className="pricing-topo-stack pricing-topo-stack--hosts">
              <div className="pricing-node pricing-node--host" ref={slot1Ref}>
                <span className="pricing-node-icon pricing-node-icon--host">
                  <DesktopIcon />
                </span>
                <div className="pricing-node-text">
                  <strong>{copy.slot1Title}</strong>
                  <span className="pricing-node-status">{copy.slot1Note}</span>
                </div>
              </div>

              <div
                className={
                  isPro ? "pricing-node pricing-node--host" : "pricing-node pricing-node--empty"
                }
                ref={slot2Ref}
              >
                <span
                  className={
                    isPro
                      ? "pricing-node-icon pricing-node-icon--host"
                      : "pricing-node-icon pricing-node-icon--muted"
                  }
                >
                  <LaptopIcon />
                </span>
                <div className="pricing-node-text">
                  <strong>{isPro ? copy.slot2ActiveTitle : copy.slot2EmptyTitle}</strong>
                  <span className={isPro ? "pricing-node-status" : undefined}>
                    {isPro ? copy.slot2ActiveNote : copy.slot2EmptyNote}
                  </span>
                </div>
              </div>

              <div
                className={
                  isPro ? "pricing-node pricing-node--host" : "pricing-node pricing-node--empty"
                }
                ref={slot3Ref}
              >
                <span
                  className={
                    isPro
                      ? "pricing-node-icon pricing-node-icon--host"
                      : "pricing-node-icon pricing-node-icon--muted"
                  }
                >
                  <ServerIcon />
                </span>
                <div className="pricing-node-text">
                  <strong>{isPro ? copy.slot3ActiveTitle : copy.slot3EmptyTitle}</strong>
                  <span className={isPro ? "pricing-node-status" : undefined}>
                    {isPro ? copy.slot3ActiveNote : copy.slot3EmptyNote}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
