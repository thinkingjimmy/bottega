/**
 * [INPUT]: Unified Connect devices, active view mode, selection state, and account email.
 * [OUTPUT]: "My devices" header with anchored "+ Add device" QR popover and upper map/list stage.
 * [POS]: Upper half of the finalized unified 14px Connect container (no tracking caret).
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_WEBSITE_URL } from "@t3tools/shared/bottega/brand";
import { splitHostDisplayName } from "@t3tools/shared/bottega/connect";
import { T, useGT } from "gt-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { QRCodeSvg } from "~/components/ui/qr-code";
import { cn } from "~/lib/utils";
import { ConnectDeviceGlyph } from "./ConnectDeviceIcons";
import { type ConnectDeviceItem, computeConnectMapLayout } from "./connectDevices.logic";

export type ConnectViewMode = "map" | "list";

function directionPillMeta(
  device: ConnectDeviceItem,
  gt: ReturnType<typeof useGT>,
): { readonly label: string; readonly tone: "emerald" | "amber" | "muted" } {
  if (device.status === "pending-approval") {
    return { label: gt`Waiting for approval`, tone: "amber" };
  }
  if (device.status === "host-controller-only") {
    return { label: gt`Can't reach this computer`, tone: "muted" };
  }
  if (device.status === "disconnected") {
    return { label: gt`Disconnected`, tone: "muted" };
  }
  if (!device.online) {
    return { label: gt`Offline`, tone: "muted" };
  }
  switch (device.direction) {
    case "both":
      return { label: gt`⇄ Both ways`, tone: "emerald" };
    case "outgoing":
      return { label: gt`← Used by this computer`, tone: "emerald" };
    case "incoming":
      return { label: gt`→ Uses this computer`, tone: "emerald" };
    case "disconnected":
      return { label: gt`Disconnected`, tone: "muted" };
  }
}

function deviceStatusSubtitle(device: ConnectDeviceItem, gt: ReturnType<typeof useGT>): string {
  if (device.role === "host") {
    return device.controllerOnly ? gt`Controller only` : gt`Online`;
  }
  if (device.status === "pending-approval") return gt`Waiting for approval`;
  if (device.status === "host-controller-only") return gt`Can't reach this computer`;
  if (device.status === "disconnected") return gt`Disconnected`;
  if (!device.online) return gt`Offline`;
  if (!device.compatible) return gt`Update required`;
  return gt`Online`;
}

function statusDotClass(device: ConnectDeviceItem): string | null {
  if (device.status === "pending-approval" || (!device.compatible && device.online)) {
    return "bg-warning";
  }
  if (device.role === "host") {
    return device.controllerOnly ? "bg-muted-foreground/50" : "bg-success";
  }
  if (device.status === "online") {
    return "bg-success";
  }
  return null;
}

export function ConnectDevicesHeader({
  viewMode,
  onChangeViewMode,
  accountEmail,
}: {
  readonly viewMode: ConnectViewMode;
  readonly onChangeViewMode: (mode: ConnectViewMode) => void;
  readonly accountEmail: string | null;
}) {
  const gt = useGT();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismisses the anchored Add device popover on outside pointerdown or Escape while open
  useEffect(() => {
    if (!popoverOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !popoverRef.current?.contains(target) && !buttonRef.current?.contains(target)) {
        setPopoverOpen(false);
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setPopoverOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [popoverOpen]);

  return (
    <div
      data-settings-scroll-target
      className="relative flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-2"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <h2 className="flex min-h-7 items-center gap-2 text-base font-semibold text-foreground">
          <T>My devices</T>
        </h2>

        <div
          role="tablist"
          aria-label={gt`Device view`}
          className="inline-flex rounded-lg bg-muted p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "map"}
            onClick={() => onChangeViewMode("map")}
            className={cn(
              "cursor-pointer rounded-md px-2.5 py-0.75 text-xs transition-colors",
              viewMode === "map"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <T>Map</T>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "list"}
            onClick={() => onChangeViewMode("list")}
            className={cn(
              "cursor-pointer rounded-md px-2.5 py-0.75 text-xs transition-colors",
              viewMode === "list"
                ? "bg-card font-semibold text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <T>List</T>
          </button>
        </div>
      </div>

      <div className="ms-auto flex min-h-7 items-center justify-end">
        <Button
          ref={buttonRef}
          size="compact"
          variant="ghost"
          aria-expanded={popoverOpen}
          data-pressed={popoverOpen ? "" : undefined}
          onClick={() => setPopoverOpen((open) => !open)}
        >
          {gt`+ Add device`}
        </Button>
      </div>

      {popoverOpen ? (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={gt`Add a device`}
          className="absolute top-9 right-0 z-25 flex w-[346px] items-center gap-3 rounded-xl border border-border bg-popover p-3.5 shadow-xl"
        >
          <div
            aria-hidden="true"
            className="absolute -top-[5px] right-7 size-2.5 rotate-45 border-t border-l border-border bg-popover"
          />
          <div className="flex size-[68px] shrink-0 items-center justify-center rounded-lg border border-border/70 bg-white p-1.5">
            <QRCodeSvg value={BOTTEGA_WEBSITE_URL} size={56} />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-semibold text-popover-foreground">
              <T>Sign in with the same account</T>
            </p>
            <p className="text-2xs leading-relaxed text-muted-foreground">
              {accountEmail
                ? gt`Scan on your phone to open Bottega, or sign in with ${{ email: accountEmail }} on another computer. It will appear automatically.`
                : gt`Scan on your phone to open Bottega, or sign in with the same account on another computer. It will appear automatically.`}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ConnectDeviceStage({
  viewMode,
  host,
  peers,
  all,
  selectedId,
  onSelect,
}: {
  readonly viewMode: ConnectViewMode;
  readonly host: ConnectDeviceItem | null;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly all: ReadonlyArray<ConnectDeviceItem>;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
}) {
  const gt = useGT();
  const markerId = useId().replace(/:/gu, "");
  const hostSuffix = gt` (This computer)`;

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (all.length === 0) return;
    const currentIndex = all.findIndex((item) => item.id === selectedId);
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = all[(currentIndex + 1 + all.length) % all.length];
      if (next) onSelect(next.id);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = all[(currentIndex - 1 + all.length) % all.length];
      if (prev) onSelect(prev.id);
    }
  };

  if (viewMode === "list") {
    return (
      <div
        role="listbox"
        aria-label={gt`My devices`}
        onKeyDown={handleListKeyDown}
        className="flex flex-col gap-0.5 bg-card p-1.5"
      >
        {all.map((device) => {
          const isSelected = device.id === selectedId;
          const dot = statusDotClass(device);
          const status = deviceStatusSubtitle(device, gt);
          const metaParts = [
            status,
            device.os,
            device.role === "host" && device.version ? device.version : null,
          ].filter(Boolean);
          const pill = device.role === "host" ? null : directionPillMeta(device, gt);
          const dimmed =
            device.role !== "host" &&
            (device.status === "disconnected" ||
              device.status === "offline" ||
              device.status === "host-controller-only");

          return (
            <button
              key={device.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => onSelect(device.id)}
              className={cn(
                "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isSelected ? "bg-muted" : "hover:bg-muted/55",
                dimmed && "opacity-65",
              )}
            >
              <span
                className={cn(
                  "flex size-[30px] shrink-0 items-center justify-center rounded-lg",
                  device.role === "host"
                    ? device.controllerOnly
                      ? "border border-dashed border-foreground/50 bg-transparent text-foreground"
                      : "bg-foreground text-background"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <ConnectDeviceGlyph kind={device.icon} className="size-3.5" />
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <span className="truncate">{device.name}</span>
                  {device.role === "host" ? (
                    <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
                      <T>This computer</T>
                    </span>
                  ) : null}
                  {device.updateVersion ? (
                    <span className="shrink-0 rounded-full bg-foreground px-1.5 py-0.5 text-3xs font-semibold text-background">
                      <T>Update</T>
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
                  {dot ? (
                    <span
                      aria-hidden="true"
                      className={cn("size-1.5 shrink-0 rounded-full", dot)}
                    />
                  ) : null}
                  <span className="truncate">{metaParts.join(" · ")}</span>
                </span>
              </span>

              {device.role === "host" ? (
                <span className="shrink-0 text-2xs text-muted-foreground">
                  <T>Current device</T>
                </span>
              ) : pill ? (
                <span
                  className={cn(
                    "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium",
                    pill.tone === "emerald" && "bg-success/10 text-success-foreground",
                    pill.tone === "amber" && "bg-warning/15 text-warning-foreground",
                    pill.tone === "muted" && "text-muted-foreground",
                  )}
                >
                  {pill.label}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }

  // Dot-matrix Map view (650px coordinate space centered on wider screens with horizontal scroll fallback on narrow widths)
  const layout = computeConnectMapLayout(peers);
  const canvasHeight = layout.height - 20;
  const hostNameParts = host ? splitHostDisplayName(host.name, hostSuffix) : null;

  return (
    <div
      className="relative bg-muted/35"
      style={{
        backgroundImage:
          "radial-gradient(color-mix(in oklab, var(--foreground) 12%, transparent) 1px, transparent 1px)",
        backgroundSize: "14px 14px",
      }}
    >
      <div onKeyDown={handleListKeyDown} className="overflow-x-auto">
        <div className="relative mx-auto w-[650px]" style={{ height: `${canvasHeight}px` }}>
          <svg
            width={650}
            height={canvasHeight}
            viewBox={`0 0 650 ${canvasHeight}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
          >
            <defs>
              <marker
                id={`arr-${markerId}`}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0 0.8 9.5 5 0 9.2z" className="fill-success-foreground" />
              </marker>
            </defs>

            {peers.map((peer) => {
              const pos = layout.positions.get(peer.id);
              if (!pos) return null;
              const isActiveLine = peer.status === "online" && peer.direction !== "disconnected";
              const isPending = peer.status === "pending-approval";
              const isSelected = selectedId === peer.id;
              const hasStartArrow =
                isActiveLine && (peer.direction === "both" || peer.direction === "incoming");
              const hasEndArrow =
                isActiveLine && (peer.direction === "both" || peer.direction === "outgoing");

              return (
                <line
                  key={peer.id}
                  x1={pos.edgeStartX}
                  y1={pos.edgeStartY}
                  x2={pos.edgeEndX}
                  y2={pos.edgeEndY}
                  strokeWidth={isSelected && isActiveLine ? 2.1 : 1.5}
                  strokeOpacity={selectedId && !isSelected && selectedId !== host?.id ? 0.35 : 1}
                  strokeDasharray={isPending ? "3 4" : !isActiveLine ? "4 5" : undefined}
                  markerStart={hasStartArrow ? `url(#arr-${markerId})` : undefined}
                  markerEnd={hasEndArrow ? `url(#arr-${markerId})` : undefined}
                  className={cn(
                    isActiveLine
                      ? "stroke-success-foreground"
                      : isPending
                        ? "stroke-warning"
                        : "stroke-muted-foreground/45",
                  )}
                />
              );
            })}
          </svg>

          {host && hostNameParts ? (
            <button
              type="button"
              onClick={() => onSelect(host.id)}
              style={{ left: "325px", top: `${layout.centerY}px` }}
              className={cn(
                "absolute flex w-[218px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-xl py-2 pr-2.5 pl-2 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                host.controllerOnly
                  ? "border border-dashed border-foreground/60 bg-card text-foreground"
                  : "border border-foreground bg-foreground text-background",
                selectedId === host.id &&
                  "ring-2 ring-foreground/30 ring-offset-2 ring-offset-background",
              )}
            >
              <span
                className={cn(
                  "flex size-[30px] shrink-0 items-center justify-center rounded-lg",
                  host.controllerOnly
                    ? "bg-muted text-foreground"
                    : "bg-background/15 text-background",
                )}
              >
                <ConnectDeviceGlyph kind={host.icon} className="size-[15px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center text-xs font-semibold">
                  <span className="max-w-[100px] truncate">{hostNameParts.name}</span>
                  <span className="shrink-0">{hostNameParts.suffix}</span>
                </span>
                <span
                  className={cn(
                    "mt-0.5 flex items-center gap-1.5 text-2xs",
                    host.controllerOnly ? "text-muted-foreground" : "text-background/75",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      host.controllerOnly ? "bg-muted-foreground/50" : "bg-success",
                    )}
                  />
                  <span className="truncate">{deviceStatusSubtitle(host, gt)}</span>
                </span>
              </span>
            </button>
          ) : null}

          {peers.map((peer) => {
            const pos = layout.positions.get(peer.id);
            if (!pos) return null;
            const isSelected = selectedId === peer.id;
            const dot = statusDotClass(peer);
            const dimmed =
              peer.status === "disconnected" ||
              peer.status === "offline" ||
              peer.status === "host-controller-only";

            return (
              <button
                key={peer.id}
                type="button"
                onClick={() => onSelect(peer.id)}
                style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
                className={cn(
                  "absolute flex w-[156px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-xl border bg-card py-1.5 pr-2.5 pl-2 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isSelected
                    ? "border-foreground shadow-sm ring-1 ring-inset ring-foreground/20"
                    : peer.status === "pending-approval"
                      ? "border-warning/60"
                      : "border-border hover:border-foreground/40",
                  dimmed && !isSelected && "opacity-65",
                )}
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <ConnectDeviceGlyph kind={peer.icon} className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-foreground">
                    {peer.name}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
                    {dot ? (
                      <span
                        aria-hidden="true"
                        className={cn("size-1.5 shrink-0 rounded-full", dot)}
                      />
                    ) : null}
                    <span className="truncate">{deviceStatusSubtitle(peer, gt)}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="pointer-events-none flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2.5 text-2xs text-muted-foreground">
        <span>
          <strong className="font-semibold text-success-foreground">→</strong>{" "}
          <T>Points to the device being used</T>
        </span>
        <span>
          <strong className="font-semibold text-success-foreground">⇄</strong> <T>Both ways</T>
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden="true"
            className="inline-block w-3 border-t border-dashed border-muted-foreground/60"
          />
          <T>Offline or disconnected</T>
        </span>
      </div>
    </div>
  );
}
