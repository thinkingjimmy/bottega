/**
 * [INPUT]: Unified Connect devices, active view mode, selection state, and account email.
 * [OUTPUT]: "My devices" header with anchored "+ Add device" QR popover and upper map/list stage. This computer's node reads "Remote control paused" while the account's plan pauses it.
 * [POS]: Upper half of the finalized unified 14px Connect container (no tracking caret).
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_WEBSITE_URL } from "@t3tools/shared/bottega/brand";
import {
  CONNECT_DIMMED_LINE_OPACITY,
  CONNECT_DISCONNECTED_LINE_DASH,
  CONNECT_DISCONNECTED_LINE_OPACITY,
  CONNECT_LINE_STROKE_WIDTH,
  CONNECT_OFFLINE_LINE_DASH,
  CONNECT_SELECTED_LINE_STROKE_WIDTH,
  CONNECT_WARNING_LINE_DASH,
  splitHostDisplayName,
} from "@t3tools/shared/bottega/connect";
import { T, useGT } from "gt-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { QRCodeSvg } from "~/components/ui/qr-code";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { ConnectDeviceGlyph } from "./ConnectDeviceIcons";
import {
  type ConnectDeviceItem,
  computeConnectMapLayout,
  isConnectPeerActive,
  connectDevicePeerOfflineLabel,
  connectHostRemoteControlOffLabel,
  showsRemoteControlOff,
} from "./connectDevices.logic";

export type ConnectViewMode = "map" | "list";

function buildRoundedStepPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  elbowX: number,
  maxRadius = 6,
): string {
  const dy = y2 - y1;
  if (Math.abs(dy) < 1) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const dirX1 = elbowX >= x1 ? 1 : -1;
  const dirX2 = x2 >= elbowX ? 1 : -1;
  const dirY = dy >= 0 ? 1 : -1;
  const r = Math.min(maxRadius, Math.abs(dy) / 2, Math.abs(elbowX - x1), Math.abs(x2 - elbowX));
  return [
    `M ${x1} ${y1}`,
    `L ${elbowX - dirX1 * r} ${y1}`,
    `Q ${elbowX} ${y1} ${elbowX} ${y1 + dirY * r}`,
    `L ${elbowX} ${y2 - dirY * r}`,
    `Q ${elbowX} ${y2} ${elbowX + dirX2 * r} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(" ");
}

function directionPillMeta(
  device: ConnectDeviceItem,
  gt: ReturnType<typeof useGT>,
): { readonly label: string; readonly tone: "emerald" | "amber" | "muted" } {
  if (device.status === "pending-approval") {
    return { label: gt`Waiting for approval`, tone: "amber" };
  }
  if (!device.compatible && device.role !== "host") {
    return { label: gt`Update required`, tone: "amber" };
  }
  // bottega: A computer whose remote control is off reads so before any connection state,
  // including an inferred disconnect.
  if (showsRemoteControlOff(device)) {
    return { label: gt`Remote control off`, tone: "muted" };
  }
  if (device.status === "host-controller-only") {
    return { label: gt`Can't reach this computer`, tone: "muted" };
  }
  if (device.status === "disconnected") {
    return { label: gt`Disconnected`, tone: "muted" };
  }
  if (device.status === "connecting") {
    return { label: gt`Connecting…`, tone: "amber" };
  }
  if (device.status === "reconnecting") {
    return {
      label:
        device.outgoingAvailability === "reconnecting"
          ? gt`Reconnecting…`
          : connectDevicePeerOfflineLabel(device, gt),
      tone: "amber",
    };
  }
  if (device.connectRefusal === "signed_out") {
    return { label: gt`Sign in again`, tone: "amber" };
  }
  if (device.connectRefusal === "disconnected") {
    return { label: gt`Disconnected there`, tone: "amber" };
  }
  if (!device.online) {
    // bottega: A computer that turned remote control off is not offline.
    return { label: connectDevicePeerOfflineLabel(device, gt), tone: "muted" };
  }
  // bottega: An online computer or server reads its remote control state; the connectors
  // carry the direction. Phones and tablets keep the direction pill.
  if (device.role === "computer" || device.role === "server") {
    return device.remoteControl === "on"
      ? { label: gt`Remote control on`, tone: "emerald" }
      : { label: gt`Online`, tone: "emerald" };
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

function deviceStatusSubtitle(
  device: ConnectDeviceItem,
  gt: ReturnType<typeof useGT>,
  /** For a peer's map node: the short words of a status that does not fit it. */
  brief = false,
): string {
  if (device.role === "host") {
    if (device.controllerOnly) return gt`Controller only`;
    // bottega: remote control is the host's reachability state once known.
    if (device.remoteControl === "off") return connectHostRemoteControlOffLabel(device, gt);
    if (device.remoteControl === "on") return gt`Remote control on`;
    return gt`Online`;
  }
  if (device.status === "pending-approval") return gt`Waiting for approval`;
  if (!device.compatible) return gt`Update required`;
  // bottega: A computer whose remote control is off reads so before any connection state,
  // including an inferred disconnect.
  if (showsRemoteControlOff(device)) return gt`Remote control off`;
  if (device.status === "host-controller-only") return gt`Can't reach this computer`;
  if (device.status === "disconnected") return gt`Disconnected`;
  if (device.status === "connecting") return gt`Connecting…`;
  if (device.status === "reconnecting")
    return device.outgoingAvailability === "reconnecting"
      ? gt`Reconnecting…`
      : connectDevicePeerOfflineLabel(device, gt);
  if (device.connectRefusal === "signed_out") return gt`Sign in again`;
  if (device.connectRefusal === "disconnected") return gt`Disconnected there`;
  if (!device.online) return connectDevicePeerOfflineLabel(device, gt, brief);
  // bottega: A reachable computer whose remote control is on says so.
  if (device.remoteControl === "on") return gt`Remote control on`;
  return gt`Online`;
}

type StatusDotVariant = "online" | "connecting" | "offline" | "warning" | "muted" | null;

function resolveStatusDotVariant(device: ConnectDeviceItem): StatusDotVariant {
  if (device.role === "host") {
    return device.controllerOnly ? "muted" : "online";
  }
  if (device.status === "pending-approval" || !device.compatible || device.connectRefusal != null) {
    return "warning";
  }
  if (device.status === "connecting" || device.status === "reconnecting") {
    return "connecting";
  }
  if (device.status === "offline") {
    return "offline";
  }
  if (device.status === "online") {
    return "online";
  }
  return null;
}

function DeviceStatusDot({ variant }: { readonly variant: StatusDotVariant }) {
  if (!variant) return null;
  if (variant === "connecting") {
    return (
      <span
        aria-hidden="true"
        className="relative inline-flex size-1.75 shrink-0 items-center justify-center"
      >
        <span className="absolute -inset-0.5 animate-ping rounded-full bg-warning/75 motion-reduce:animate-none motion-reduce:opacity-35" />
        <span className="size-1.5 rounded-full bg-warning" />
      </span>
    );
  }
  if (variant === "offline") {
    return (
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full border-2 border-muted-foreground"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        variant === "online" && "bg-success",
        variant === "warning" && "bg-warning",
        variant === "muted" && "bg-muted-foreground/50",
      )}
    />
  );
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
        className="flex flex-col gap-1 bg-muted/25 p-2 md:border-r md:border-border"
      >
        {all.map((device) => {
          const isSelected = device.id === selectedId;
          const dotVariant = resolveStatusDotVariant(device);
          const pill = device.role === "host" ? null : directionPillMeta(device, gt);
          const secondaryLabel =
            device.role === "host"
              ? deviceStatusSubtitle(device, gt)
              : (pill?.label ?? deviceStatusSubtitle(device, gt));
          const secondaryTone =
            device.role === "host"
              ? "muted"
              : pill?.tone === "amber"
                ? "amber"
                : pill?.tone === "emerald"
                  ? "emerald"
                  : "muted";
          const dimmed =
            device.role !== "host" &&
            device.compatible &&
            device.connectRefusal == null &&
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
                isSelected
                  ? "bg-card shadow-2xs ring-1 ring-inset ring-border"
                  : "hover:bg-card/60",
                dimmed && !isSelected && "opacity-65",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-lg",
                  device.role === "host"
                    ? device.controllerOnly || device.remoteControl === "off"
                      ? "border border-dashed border-foreground/50 bg-transparent text-foreground"
                      : "bg-foreground text-background"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <ConnectDeviceGlyph kind={device.icon} className="size-3.5" />
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <span className="truncate">{device.name}</span>
                  {device.role === "host" ? (
                    <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-3xs font-medium text-muted-foreground">
                      <T>This computer</T>
                    </span>
                  ) : null}
                  {device.updateVersion ? (
                    <span className="shrink-0 rounded-full bg-foreground px-1.5 py-0.5 text-3xs font-semibold text-background">
                      <T>Update</T>
                    </span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    "mt-0.5 flex items-center gap-1.5 text-2xs",
                    secondaryTone === "amber"
                      ? "text-warning-foreground"
                      : secondaryTone === "emerald"
                        ? "text-success-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  <DeviceStatusDot variant={dotVariant} />
                  <span className="truncate">{secondaryLabel}</span>
                </span>
              </span>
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
        <div className="relative mx-auto w-[682px]" style={{ height: `${canvasHeight}px` }}>
          <svg
            width={682}
            height={canvasHeight}
            viewBox={`0 0 682 ${canvasHeight}`}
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
              const isActiveLine = isConnectPeerActive(peer);
              const isWarningLine =
                peer.status === "pending-approval" ||
                peer.status === "connecting" ||
                peer.status === "reconnecting" ||
                peer.connectRefusal != null ||
                !peer.compatible;
              const isDisconnectedLine =
                peer.compatible &&
                (peer.status === "disconnected" || peer.status === "host-controller-only");
              const isSelected = selectedId === peer.id;
              const hasStartArrow =
                isActiveLine && (peer.direction === "both" || peer.direction === "incoming");
              const hasEndArrow =
                isActiveLine && (peer.direction === "both" || peer.direction === "outgoing");

              const pathD = buildRoundedStepPath(
                pos.edgeStartX,
                pos.edgeStartY,
                pos.edgeEndX,
                pos.edgeEndY,
                pos.elbowX,
              );

              return (
                <path
                  key={peer.id}
                  d={pathD}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={
                    isSelected && isActiveLine
                      ? CONNECT_SELECTED_LINE_STROKE_WIDTH
                      : CONNECT_LINE_STROKE_WIDTH
                  }
                  opacity={
                    selectedId && !isSelected && selectedId !== host?.id
                      ? CONNECT_DIMMED_LINE_OPACITY
                      : isDisconnectedLine
                        ? CONNECT_DISCONNECTED_LINE_OPACITY
                        : 1
                  }
                  strokeDasharray={
                    isActiveLine
                      ? undefined
                      : isWarningLine
                        ? CONNECT_WARNING_LINE_DASH
                        : isDisconnectedLine
                          ? CONNECT_DISCONNECTED_LINE_DASH
                          : CONNECT_OFFLINE_LINE_DASH
                  }
                  markerStart={hasStartArrow ? `url(#arr-${markerId})` : undefined}
                  markerEnd={hasEndArrow ? `url(#arr-${markerId})` : undefined}
                  className={cn(
                    isActiveLine
                      ? "stroke-success-foreground"
                      : isWarningLine
                        ? "stroke-warning"
                        : "stroke-muted-foreground/50",
                  )}
                />
              );
            })}
          </svg>

          {host && hostNameParts ? (
            <button
              type="button"
              onClick={() => onSelect(host.id)}
              style={{ left: "341px", top: `${layout.centerY}px` }}
              className={cn(
                "absolute flex w-[218px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-xl py-2 pr-2.5 pl-2 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                host.controllerOnly || host.remoteControl === "off"
                  ? "border border-dashed border-foreground/60 bg-card text-foreground"
                  : "border border-foreground bg-foreground text-background",
                selectedId === host.id &&
                  "ring-2 ring-foreground/30 ring-offset-2 ring-offset-background",
              )}
            >
              <span
                className={cn(
                  "flex size-[30px] shrink-0 items-center justify-center rounded-lg",
                  host.controllerOnly || host.remoteControl === "off"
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
                    host.controllerOnly || host.remoteControl === "off"
                      ? "text-muted-foreground"
                      : "text-background/75",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      host.controllerOnly || host.remoteControl === "off"
                        ? "bg-muted-foreground/50"
                        : "bg-success",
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
            const dotVariant = resolveStatusDotVariant(peer);
            const dimmed =
              peer.compatible &&
              peer.connectRefusal == null &&
              (peer.status === "disconnected" ||
                peer.status === "offline" ||
                peer.status === "host-controller-only");
            const isWarningBorder =
              peer.status === "pending-approval" || !peer.compatible || peer.connectRefusal != null;
            // bottega: the subtitle carries a tooltip so a truncating locale still reads in full,
            // and so does a status that the node says in short.
            const subtitle = deviceStatusSubtitle(peer, gt);

            return (
              <button
                key={peer.id}
                type="button"
                onClick={() => onSelect(peer.id)}
                style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
                className={cn(
                  "absolute flex w-[176px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-xl border bg-card py-1.5 pr-2.5 pl-2 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isSelected
                    ? "border-foreground shadow-sm ring-1 ring-inset ring-foreground/20"
                    : isWarningBorder
                      ? "border-warning/60"
                      : showsRemoteControlOff(peer)
                        ? "border-foreground/60"
                        : "border-border hover:border-foreground/40",
                  // bottega: a computer whose remote control is off takes the same dashed card
                  // this computer has when off, independent of selection and warning colours.
                  showsRemoteControlOff(peer) && "border-dashed",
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
                  <span
                    className={cn(
                      "mt-0.5 flex items-center gap-1.5 text-2xs",
                      peer.status === "connecting" ||
                        peer.status === "reconnecting" ||
                        peer.connectRefusal != null ||
                        !peer.compatible
                        ? "text-warning-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    <DeviceStatusDot variant={dotVariant} />
                    <Tooltip>
                      <TooltipTrigger render={<span className="truncate" />}>
                        {deviceStatusSubtitle(peer, gt, true)}
                      </TooltipTrigger>
                      <TooltipPopup>{subtitle}</TooltipPopup>
                    </Tooltip>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="pointer-events-none flex flex-wrap items-center gap-x-3.5 gap-y-1 px-4 pb-2.5 text-2xs text-muted-foreground">
        <span>
          <strong className="font-semibold text-success-foreground">→</strong>{" "}
          <T>Points to the device being used</T>
        </span>
        <span>
          <strong className="font-semibold text-success-foreground">⇄</strong> <T>Both ways</T>
        </span>
        <span className="inline-flex items-center gap-1.25">
          <span
            aria-hidden="true"
            className="size-2 rounded-full border-2 border-muted-foreground"
          />
          <T>Offline</T>
        </span>
        <span className="inline-flex items-center gap-1.25">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
          <T>Connecting / Update required</T>
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden="true"
            className="inline-block w-3 border-t border-dotted border-muted-foreground/60"
          />
          <T>Disconnected</T>
        </span>
      </div>
    </div>
  );
}
