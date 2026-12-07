/**
 * [INPUT]: Environment/thread refs, shared device state subscription, and sidebar activation callbacks.
 * [OUTPUT]: SidebarThreadDeviceStatusButton (row metadata badge) and SidebarThreadHoverDevicesSection (hover card quick-stop).
 * [POS]: Mounted inside SidebarThreadRow and SidebarThreadTooltip without extra sidebar chrome.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { T, useGT, plural, part } from "gt-react";
import { PowerIcon, SmartphoneIcon } from "lucide-react";
import { useState } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { deviceEnvironment } from "~/state/device";
import { environmentPresentations } from "~/state/presentation";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { deviceSurfaceId } from "./devicePanelSurface";
import { useDeviceWorkspaceStore } from "./deviceWorkspaceStore";
import { selectThreadRunningDevices, type SidebarRunningDevice } from "./sidebarDevices.logic";
export type { SidebarRunningDevice };

/** Passively subscribes only when device support is enabled on a connected environment. */
export function useThreadRunningDevices(
  environmentId: EnvironmentId,
  threadId: ThreadId,
): ReadonlyArray<SidebarRunningDevice> {
  const deviceSupportEnabled = useAtomValue(
    environmentPresentations.serverConfigsAtom,
    (configs) => configs.get(environmentId)?.settings.enableDeviceSupport === true,
  );
  const connected = useAtomValue(
    environmentPresentations.presentationsAtom,
    (presentations) => presentations.get(environmentId)?.connection.phase === "connected",
  );
  const query = useEnvironmentQuery(
    connected && deviceSupportEnabled
      ? deviceEnvironment.state({ environmentId, input: {} })
      : null,
  );
  return selectThreadRunningDevices(query.data, threadId);
}

export function SidebarThreadDeviceStatusButton(props: {
  readonly threadRef: ScopedThreadRef;
  readonly devices: ReadonlyArray<SidebarRunningDevice>;
  readonly onThreadActivate: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const first = props.devices[0];
  if (!first) return null;

  const count = props.devices.length;
  const label = gt`${plural(
    { count },
    {
      one: part`${{ count }} simulator running (${{ name: first.name }}). Open device`,
      other: part`${{ count }} simulators running. Open device`,
    },
  )}`;

  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          data-testid={`sidebar-device-status-${props.threadRef.threadId}`}
          className={cn(
            "inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm text-secondary-label outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            useRightPanelStore.getState().openDevice(props.threadRef, {
              hostId: first.hostId,
              deviceId: first.deviceId,
              platform: first.platform,
              name: first.name,
            });
            props.onThreadActivate(props.threadRef);
          }}
        />
      }
      label={label}
    >
      <span className="relative inline-flex items-center justify-center">
        <SmartphoneIcon aria-hidden className="size-3.5 text-foreground/80" />
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-success ring-1 ring-sidebar"
        />
      </span>
      {count > 1 ? (
        <span className="text-2xs font-medium tabular-nums text-foreground/80">{count}</span>
      ) : null}
    </SharedTooltipTrigger>
  );
}

export function SidebarThreadHoverDevicesSection(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly devices: ReadonlyArray<SidebarRunningDevice>;
}) {
  const gt = useGT();
  const closeDevice = useAtomCommand(deviceEnvironment.close, { reportFailure: false });
  const [stoppingKeys, setStoppingKeys] = useState<ReadonlySet<string>>(() => new Set());

  if (props.devices.length === 0) return null;

  const stopDevice = (device: SidebarRunningDevice) => {
    setStoppingKeys((current) => new Set([...current, device.key]));
    void closeDevice({
      environmentId: props.environmentId,
      input: {
        threadId: props.threadId,
        hostId: device.hostId,
        deviceId: device.deviceId,
        shutdown: true,
      },
    })
      .then((result) => {
        if (result._tag !== "Success") return;
        const threadRef = scopeThreadRef(props.environmentId, props.threadId);
        const surfaceId = deviceSurfaceId(device.hostId, device.deviceId);
        useDeviceWorkspaceStore.getState().clearSurface(threadRef, surfaceId);
        useRightPanelStore.getState().returnDeviceToPicker(threadRef, surfaceId);
      })
      .finally(() => {
        setStoppingKeys((current) => {
          const next = new Set(current);
          next.delete(device.key);
          return next;
        });
      });
  };

  return (
    <div
      data-testid={`sidebar-hover-devices-${props.threadId}`}
      className="mt-1 flex flex-col gap-1.5 border-t border-border/60 pt-2"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 text-2xs font-medium text-muted-foreground">
        <span>
          <T>Running simulators</T>
        </span>
        <span className="tabular-nums">{props.devices.length}</span>
      </div>
      <div className="flex flex-col gap-1">
        {props.devices.map((device) => {
          const isStopping = stoppingKeys.has(device.key);
          const meta = [device.hostLabel, device.version].filter(Boolean).join(" · ");
          return (
            <div
              key={device.key}
              className="flex items-center gap-2 rounded-md bg-muted/45 px-2 py-1.5"
            >
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-foreground">{device.name}</div>
                {meta ? (
                  <div className="truncate text-2xs text-muted-foreground">{meta}</div>
                ) : null}
              </div>
              {device.stoppable ? (
                <Button
                  type="button"
                  size="micro"
                  variant="destructive-outline"
                  disabled={isStopping}
                  aria-label={gt`Stop ${{ device: device.name }}`}
                  className="shrink-0"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    stopDevice(device);
                  }}
                >
                  {isStopping ? (
                    <Spinner size="xs" />
                  ) : (
                    <PowerIcon aria-hidden className="size-3" />
                  )}
                  <T context="verb, stops a running simulator">Stop</T>
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
