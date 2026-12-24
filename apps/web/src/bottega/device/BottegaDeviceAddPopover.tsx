/**
 * [INPUT]: DeviceServiceState, active workspace device keys, pending key, and add/remove callbacks.
 * [OUTPUT]: BottegaDeviceAddPopover — pure-floating multi-device selector with neutral memory guardrail and plain Start/Open verbs.
 * [POS]: Anchored directly beneath the top-right compare/add button in BottegaDeviceWorkspace (zero stage shift).
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DevicePlatform, DeviceServiceState, DeviceSummary } from "@t3tools/contracts/device";
import { T, useGT, plural, part } from "gt-react";
import { CloudIcon, CpuIcon, SmartphoneIcon, TabletIcon, XIcon } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import {
  classifyWorkspaceAddableDevices,
  countRunningLocalSimulators,
  isWideFormDevice,
  shouldShowLocalMemoryGuard,
  type WorkspaceAddableDevice,
} from "./deviceWorkspace.logic";

export function BottegaDeviceAddPopover(props: {
  readonly state: DeviceServiceState;
  readonly primaryPlatform: DevicePlatform;
  readonly activeDeviceKeys: ReadonlySet<string>;
  readonly companionCount: number;
  readonly pendingDeviceKey: string | null;
  readonly error: string | null;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly onAddDevice: (device: DeviceSummary) => void;
  readonly onClearCompanions: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const ownerWindow = useOwnerWindow();
  const { onClose, triggerRef } = props;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const groups = classifyWorkspaceAddableDevices({
    state: props.state,
    activeDeviceKeys: props.activeDeviceKeys,
    primaryPlatform: props.primaryPlatform,
  });
  const localRunningCount = countRunningLocalSimulators(props.state);
  const showMemoryGuard = shouldShowLocalMemoryGuard(props.state);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the floating popover on Escape or outside pointer press
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (cardRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    ownerWindow.addEventListener("pointerdown", onPointerDown, true);
    ownerWindow.addEventListener("keydown", onKeyDown, true);
    return () => {
      ownerWindow.removeEventListener("pointerdown", onPointerDown, true);
      ownerWindow.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose, ownerWindow, triggerRef]);

  const sections: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly badge?: string | undefined;
    readonly badgeTone?: "muted" | "positive";
    readonly items: ReadonlyArray<WorkspaceAddableDevice>;
  }> = [
    {
      id: "wide",
      title: gt`Large screens (Foldable / iPad)`,
      badge: showMemoryGuard ? gt`Uses local memory` : undefined,
      badgeTone: "muted" as const,
      items: groups.wideForm,
    },
    {
      id: "cross",
      title:
        props.primaryPlatform === "ios" ? gt`Cross-platform (Android)` : gt`Cross-platform (iOS)`,
      badge: showMemoryGuard ? gt`Uses local memory` : undefined,
      badgeTone: "muted" as const,
      items: groups.crossPlatform,
    },
    {
      id: "remote",
      title: gt`Cloud & remote devices`,
      badge: gt`Zero local RAM`,
      badgeTone: "positive" as const,
      items: groups.remoteCloud,
    },
    {
      id: "other",
      title: gt`More local simulators`,
      badge: showMemoryGuard ? gt`Uses local memory` : undefined,
      badgeTone: "muted" as const,
      items: groups.otherLocal,
    },
  ].filter((section) => section.items.length > 0);

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={gt`Add side-by-side device`}
      data-testid="device-add-popover"
      className="absolute top-14 right-4 z-30 flex max-h-[min(34rem,calc(100%-5.5rem))] w-[min(21.5rem,calc(100%-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl"
    >
      <div className="flex items-start justify-between gap-2 px-3.5 pt-3 pb-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground">
            <T>Add side-by-side device</T>
          </div>
          <div className="mt-0.5 text-2xs text-muted-foreground">
            <T>Open running devices instantly, or start stopped simulators alongside this one.</T>
          </div>
        </div>
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={props.onClose}>
          <XIcon className="size-3.5" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-3">
        {props.error ? (
          <p
            role="alert"
            className="rounded-lg border border-border bg-muted/60 px-2.5 py-2 text-xs text-destructive"
          >
            {props.error}
          </p>
        ) : null}

        {showMemoryGuard ? (
          <div
            role="status"
            data-testid="device-memory-soft-guard"
            className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/65 px-2.5 py-2"
          >
            <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-border/80 bg-background text-foreground">
              <CpuIcon aria-hidden className="size-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-foreground">
                {gt`${plural(
                  { count: localRunningCount },
                  {
                    one: part`${{ count: localRunningCount }} local simulator running`,
                    other: part`${{ count: localRunningCount }} local simulators running`,
                  },
                )}`}
              </div>
              <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                <T>
                  Starting another local simulator noticeably increases memory usage. Cloud or
                  remote devices use zero local RAM.
                </T>
              </p>
            </div>
          </div>
        ) : null}

        {sections.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            <T>No other simulators available on connected hosts.</T>
          </p>
        ) : (
          sections.map((section) => (
            <div key={section.id} className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-2xs font-medium text-muted-foreground">{section.title}</span>
                {section.badge ? (
                  <span
                    className={cn(
                      "text-2xs",
                      section.badgeTone === "positive"
                        ? "font-medium text-success-foreground"
                        : "text-muted-foreground/80",
                    )}
                  >
                    {section.badge}
                  </span>
                ) : null}
              </div>
              {section.items.map((item) => {
                const isPending = props.pendingDeviceKey === item.key;
                const isActive = item.action === "active";
                const stateLabel = item.device.booted
                  ? gt({ context: "device state" })`Running`
                  : gt({ context: "device state" })`Stopped`;
                const meta = [item.hostLabel, item.device.version, stateLabel]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div
                    key={item.key}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg border px-2 py-1.5 transition-colors",
                      isActive
                        ? "border-foreground/25 bg-muted/60"
                        : "border-transparent bg-muted/35 hover:bg-muted/60",
                    )}
                  >
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background text-muted-foreground">
                      {!item.isLocal ? (
                        <CloudIcon aria-hidden className="size-3.5" />
                      ) : isWideFormDevice(item.device) ? (
                        <TabletIcon aria-hidden className="size-3.5" />
                      ) : (
                        <SmartphoneIcon aria-hidden className="size-3.5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-foreground">
                        {item.device.name}
                      </div>
                      <div className="truncate text-2xs text-muted-foreground">{meta}</div>
                    </div>
                    {isActive ? (
                      <span className="shrink-0 px-1.5 text-2xs font-medium text-success-foreground">
                        <T context="device already visible on stage">Open</T>
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="micro"
                        variant={item.action === "open" ? "default" : "ghost"}
                        disabled={props.pendingDeviceKey !== null}
                        onClick={() => props.onAddDevice(item.device)}
                        className="min-w-12 shrink-0"
                      >
                        {isPending ? (
                          <Spinner size="xs" />
                        ) : item.action === "open" ? (
                          <T context="verb, opens a running simulator">Open</T>
                        ) : (
                          <T context="verb, boots a stopped simulator">Start</T>
                        )}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}

        {props.companionCount > 0 ? (
          <div className="border-t border-border/70 pt-2">
            <Button
              type="button"
              size="xs"
              variant="destructive-outline"
              className="w-full"
              onClick={props.onClearCompanions}
            >
              <T>Exit side-by-side &amp; stop added devices</T>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
