/**
 * [INPUT]: Active primary DeviceSummary, full DeviceServiceState, thread/surface refs, and panel actions.
 * [OUTPUT]: BottegaDeviceWorkspace — redesigned post-boot device workspace with pure-floating tools/compare popovers, 2D flat frame, and multi-device stage.
 * [POS]: Delegated from apps/web/src/components/device/DevicePanel.tsx when a device session is open.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  captureDeviceScreenshot,
  DeviceScreenshotError,
} from "@t3tools/client-runtime/device/screenshot";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type {
  DeviceHostSummary,
  DeviceServiceState,
  DeviceSummary,
} from "@t3tools/contracts/device";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages, Var } from "gt-react";
import { Columns2Icon, Maximize2Icon, PlusIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { DeviceStreamView } from "~/components/device/DeviceStreamView";
import { useDeviceControls } from "~/components/device/useDeviceControls";
import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { deviceEnvironment, refreshDeviceHubAccess, useDeviceHubAccess } from "~/state/device";
import { formatEnvironmentQueryError } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { BottegaDeviceAddPopover } from "./BottegaDeviceAddPopover";
import { BottegaDeviceDock } from "./BottegaDeviceDock";
import { BottegaDeviceToolsPopover } from "./BottegaDeviceToolsPopover";
import { formatDeviceHostLabel } from "./deviceList.logic";
import { countRunningLocalSimulators, resolveWorkspaceStageLayout } from "./deviceWorkspace.logic";
import {
  deviceWorkspaceSurfaceKey,
  useDeviceWorkspaceStore,
  workspaceDeviceKey,
} from "./deviceWorkspaceStore";

const isDeviceScreenshotError = Schema.is(DeviceScreenshotError);
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

interface ResolvedStageDevice {
  readonly key: string;
  readonly device: DeviceSummary;
  readonly hostLabel: string;
  readonly hostKind: DeviceHostSummary["kind"] | undefined;
  readonly isPrimary: boolean;
}

export function BottegaDeviceWorkspace(props: {
  readonly threadRef: ScopedThreadRef;
  readonly surfaceId: string;
  readonly state: DeviceServiceState;
  readonly primaryDevice: DeviceSummary;
  readonly diagnosticsByHostId: ReadonlyMap<string, string>;
  readonly visible: boolean;
  readonly onFloatDevice: (device: DeviceSummary) => void;
  readonly onPowerOffPrimary: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, threadId } = props.threadRef;
  const openDevice = useAtomCommand(deviceEnvironment.open, { reportFailure: false });
  const closeDevice = useAtomCommand(deviceEnvironment.close, { reportFailure: false });
  const flatFrame = useClientSettings((settings) => settings.deviceFlatFrame);

  const surfaceKey = deviceWorkspaceSurfaceKey(props.threadRef, props.surfaceId);
  const companionRefs = useDeviceWorkspaceStore(
    (store) => store.companionsBySurfaceKey[surfaceKey],
  );
  const addCompanion = useDeviceWorkspaceStore((store) => store.addCompanion);
  const removeCompanion = useDeviceWorkspaceStore((store) => store.removeCompanion);
  const clearSurface = useDeviceWorkspaceStore((store) => store.clearSurface);

  const isMaximized = useRightPanelStore(
    (store) => selectThreadRightPanelState(store.byThreadKey, props.threadRef).maximized === true,
  );

  const [activePopover, setActivePopover] = useState<"tools" | "add" | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [preferredSecondaryKey, setPreferredSecondaryKey] = useState<string | null>(null);
  const [axOverlay, setAxOverlay] = useState(false);
  const [addPendingKey, setAddPendingKey] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [screenshotPending, setScreenshotPending] = useState(false);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [dockHost, setDockHost] = useState<HTMLDivElement | null>(null);

  const capturing = useRef(false);
  const toolsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const addTriggerRef = useRef<HTMLButtonElement | null>(null);

  const stageRef = (element: HTMLDivElement | null) => {
    if (!element) return;
    const update = () => {
      const next = Math.round(element.getBoundingClientRect().width);
      setStageWidth((current) => (current === next ? current : next));
    };
    update();
    return observeResize(element, update);
  };

  const hostsById = new Map(props.state.hosts.map((host) => [host.id, host]));
  const threadSessionKeys = new Set(
    props.state.sessions
      .filter((session) => session.threadId === threadId)
      .map((session) => workspaceDeviceKey(session)),
  );

  const primaryKey = workspaceDeviceKey({
    hostId: props.primaryDevice.hostId,
    deviceId: props.primaryDevice.id,
  });

  const stageDevices: ResolvedStageDevice[] = [
    {
      key: primaryKey,
      device: props.primaryDevice,
      hostLabel: formatDeviceHostLabel(
        hostsById.get(props.primaryDevice.hostId)?.label,
        gt`This machine`,
        gt`Device host`,
      ),
      hostKind: hostsById.get(props.primaryDevice.hostId)?.kind,
      isPrimary: true,
    },
  ];

  for (const ref of companionRefs ?? []) {
    const key = workspaceDeviceKey(ref);
    if (key === primaryKey || !threadSessionKeys.has(key)) continue;
    const device = props.state.devices.find(
      (candidate) => candidate.hostId === ref.hostId && candidate.id === ref.deviceId,
    );
    if (!device) continue;
    const host = hostsById.get(device.hostId);
    stageDevices.push({
      key,
      device,
      hostLabel: formatDeviceHostLabel(host?.label, gt`This machine`, gt`Device host`),
      hostKind: host?.kind,
      isPrimary: false,
    });
  }

  const activeDeviceKeys = new Set(stageDevices.map((entry) => entry.key));
  const layout = resolveWorkspaceStageLayout({
    devices: stageDevices,
    isMaximized,
    stageWidth,
    preferredSecondaryKey,
  });

  const focusedEntry =
    layout.visibleDevices.find((entry) => entry.key === focusedKey) ?? layout.visibleDevices[0]!;
  const focusedDevice = focusedEntry.device;
  const focusedAccess = useDeviceHubAccess(environmentId, focusedDevice.hostId);
  const focusedRunsHostCommands =
    focusedEntry.hostKind === "local" || focusedEntry.hostKind === "ssh";
  const focusedControls = useDeviceControls({
    environmentId,
    device: focusedDevice,
    access: focusedAccess,
    visible: props.visible && focusedRunsHostCommands,
  });

  const handleAddDevice = async (device: DeviceSummary) => {
    const key = workspaceDeviceKey({ hostId: device.hostId, deviceId: device.id });
    if (activeDeviceKeys.has(key)) {
      setActivePopover(null);
      return;
    }
    setAddError(null);
    setAddPendingKey(key);
    // Register before opening so agentOpenedPreviews does not spawn a duplicate tab or mini-player.
    addCompanion(props.threadRef, props.surfaceId, {
      hostId: device.hostId,
      deviceId: device.id,
    });
    const result = await openDevice({
      environmentId,
      input: {
        threadId,
        hostId: device.hostId,
        deviceId: device.id,
        platform: device.platform,
      },
    }).finally(() => setAddPendingKey(null));
    if (result._tag === "Failure") {
      removeCompanion(props.threadRef, props.surfaceId, {
        hostId: device.hostId,
        deviceId: device.id,
      });
      setAddError(formatEnvironmentQueryError(result.cause, m));
      return;
    }
    if (result.value.hostId !== device.hostId || result.value.deviceId !== device.id) {
      removeCompanion(props.threadRef, props.surfaceId, {
        hostId: device.hostId,
        deviceId: device.id,
      });
      addCompanion(props.threadRef, props.surfaceId, {
        hostId: result.value.hostId,
        deviceId: result.value.deviceId,
      });
    }
    setPreferredSecondaryKey(
      workspaceDeviceKey({ hostId: result.value.hostId, deviceId: result.value.deviceId }),
    );
    setFocusedKey(
      workspaceDeviceKey({ hostId: result.value.hostId, deviceId: result.value.deviceId }),
    );
    setActivePopover(null);
  };

  const handleRemoveCompanion = (entry: ResolvedStageDevice) => {
    removeCompanion(props.threadRef, props.surfaceId, {
      hostId: entry.device.hostId,
      deviceId: entry.device.id,
    });
    if (focusedKey === entry.key) setFocusedKey(primaryKey);
    void closeDevice({
      environmentId,
      input: {
        threadId,
        hostId: entry.device.hostId,
        deviceId: entry.device.id,
        shutdown: !entry.device.physical,
      },
    });
  };

  const handleClearCompanions = () => {
    const companions = stageDevices.filter((entry) => !entry.isPrimary);
    clearSurface(props.threadRef, props.surfaceId);
    setFocusedKey(primaryKey);
    setPreferredSecondaryKey(null);
    setActivePopover(null);
    for (const entry of companions) {
      void closeDevice({
        environmentId,
        input: {
          threadId,
          hostId: entry.device.hostId,
          deviceId: entry.device.id,
          shutdown: !entry.device.physical,
        },
      });
    }
  };

  const saveScreenshot = () => {
    if (!focusedAccess || capturing.current || !props.visible) return;
    capturing.current = true;
    setScreenshotPending(true);
    setScreenshotError(null);
    return captureDeviceScreenshot(
      {
        access: focusedAccess,
        platform: focusedDevice.platform,
        deviceId: focusedDevice.id,
      },
      new AbortController().signal,
    )
      .then((image) => {
        const url = URL.createObjectURL(image);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${focusedDevice.name.replace(/[^a-z0-9-]/gi, "-")}-${Date.now()}.png`;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
      })
      .catch((cause: unknown) => {
        if (isDeviceScreenshotError(cause) && cause.status === 401)
          refreshDeviceHubAccess(environmentId);
        setScreenshotError(
          thrownErrorMessage(cause, m) ?? gt`Screenshot capture failed. Try again.`,
        );
      })
      .finally(() => {
        capturing.current = false;
        setScreenshotPending(false);
      });
  };

  const localRunningCount = countRunningLocalSimulators(props.state);
  const multiDevice = stageDevices.length > 1;
  const statusPillLabel = multiDevice
    ? gt`${{ count: stageDevices.length }} devices open (${{ localCount: localRunningCount }} local)`
    : `${focusedEntry.hostLabel} · ${focusedDevice.version}`;

  return (
    <div
      ref={stageRef}
      data-testid="bottega-device-workspace"
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/25"
    >
      {/* Top-left live status pill & narrow overflow switcher */}
      <div className="pointer-events-none absolute top-3.5 left-4 z-20 flex max-w-[calc(100%-15rem)] flex-wrap items-center gap-2">
        <div className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-border/80 bg-background/95 px-3 text-2xs text-muted-foreground shadow-md backdrop-blur-sm">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
          <span className="truncate">{statusPillLabel}</span>
        </div>

        {layout.hiddenDevices.length > 0 ? (
          <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-border/80 bg-background/95 p-1 shadow-md backdrop-blur-sm">
            {layout.hiddenDevices.map((hidden) => (
              <button
                key={hidden.key}
                type="button"
                onClick={() => {
                  setPreferredSecondaryKey(hidden.key);
                  setFocusedKey(hidden.key);
                }}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-muted px-2.5 text-2xs font-medium text-foreground transition-colors hover:bg-muted/80"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-success" />
                <span className="max-w-32 truncate">
                  <T>
                    Show <Var>{hidden.device.name}</Var>
                  </T>
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => useRightPanelStore.getState().setMaximized(props.threadRef, true)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-foreground px-2.5 text-2xs font-medium text-background transition-opacity hover:opacity-90"
            >
              <Maximize2Icon aria-hidden className="size-3" />
              <T>
                Maximize for <Var>{stageDevices.length}</Var>
              </T>
            </button>
          </div>
        ) : null}
      </div>

      {/* Top-right pure-floating pill capsule matching the bottom hardware dock */}
      <div className="absolute top-3.5 right-4 z-25 inline-flex items-center gap-0.5 rounded-full border border-border/80 bg-background/95 p-1 shadow-md backdrop-blur-sm">
        <button
          ref={addTriggerRef}
          type="button"
          aria-expanded={activePopover === "add"}
          data-testid="device-compare-trigger"
          onClick={() => setActivePopover((current) => (current === "add" ? null : "add"))}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            activePopover === "add" || multiDevice
              ? "bg-foreground text-background"
              : "text-foreground hover:bg-accent",
          )}
        >
          {multiDevice ? (
            <PlusIcon aria-hidden className="size-3.5" />
          ) : (
            <Columns2Icon aria-hidden className="size-3.5" />
          )}
          <span>
            {multiDevice ? (
              <T>
                Add device (<Var>{stageDevices.length}</Var>)
              </T>
            ) : (
              <T>Compare</T>
            )}
          </span>
        </button>

        <div aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border/80" />

        <button
          ref={toolsTriggerRef}
          type="button"
          aria-expanded={activePopover === "tools"}
          data-testid="device-tools-trigger"
          onClick={() => setActivePopover((current) => (current === "tools" ? null : "tools"))}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            activePopover === "tools"
              ? "bg-foreground text-background"
              : "text-foreground hover:bg-accent",
          )}
        >
          <SlidersHorizontalIcon aria-hidden className="size-3.5" />
          <T>Tools</T>
        </button>
      </div>

      {/* Pure-floating popovers */}
      {activePopover === "add" ? (
        <BottegaDeviceAddPopover
          state={props.state}
          primaryPlatform={props.primaryDevice.platform}
          activeDeviceKeys={activeDeviceKeys}
          companionCount={stageDevices.length - 1}
          pendingDeviceKey={addPendingKey}
          error={addError}
          triggerRef={addTriggerRef}
          onAddDevice={(device) => void handleAddDevice(device)}
          onClearCompanions={handleClearCompanions}
          onClose={() => setActivePopover(null)}
        />
      ) : null}

      {activePopover === "tools" ? (
        <BottegaDeviceToolsPopover
          device={focusedDevice}
          showDeviceHeader={multiDevice}
          runsHostCommands={focusedRunsHostCommands}
          controls={focusedControls}
          hostDiagnostics={props.diagnosticsByHostId.get(focusedDevice.hostId)}
          access={focusedAccess}
          axOverlay={axOverlay}
          onAxOverlayChange={setAxOverlay}
          triggerRef={toolsTriggerRef}
          onClose={() => setActivePopover(null)}
        />
      ) : null}

      {screenshotError || (focusedControls.error && activePopover !== "tools") ? (
        <p
          role="alert"
          className="absolute top-14 left-4 z-20 max-w-sm rounded-lg border border-border bg-background/95 px-3 py-1.5 text-xs text-destructive shadow-sm"
        >
          {screenshotError ?? focusedControls.error}
        </p>
      ) : null}

      {/* Stationary Multi-Device Stage */}
      <div
        className={cn(
          "flex min-h-0 flex-1 items-stretch justify-center px-4 pt-14 pb-3",
          layout.visibleDevices.length > 1 ? "gap-5" : "gap-0",
        )}
      >
        {layout.visibleDevices.map((entry) => {
          const isFocused = entry.key === focusedEntry.key;
          return (
            <div
              key={entry.key}
              data-testid={`device-stage-pane-${entry.device.id}`}
              data-focused={isFocused ? "true" : undefined}
              onPointerDown={() => {
                if (focusedKey !== entry.key) setFocusedKey(entry.key);
              }}
              className="flex min-h-0 min-w-0 flex-1 flex-col items-center gap-2"
            >
              {layout.visibleDevices.length > 1 ? (
                <div
                  className={cn(
                    "inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-2xs font-medium transition-colors",
                    isFocused
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background/95 text-foreground",
                  )}
                >
                  <span className="truncate">{entry.device.name}</span>
                  <span
                    className={cn(
                      "shrink-0",
                      isFocused ? "text-background/70" : "text-muted-foreground",
                    )}
                  >
                    · {entry.hostLabel}
                  </span>
                  {!entry.isPrimary ? (
                    <button
                      type="button"
                      aria-label={gt`Close and stop ${{ device: entry.device.name }}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleRemoveCompanion(entry);
                      }}
                      className={cn(
                        "ml-0.5 inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors",
                        isFocused
                          ? "text-background/80 hover:bg-background/20 hover:text-background"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <XIcon className="size-3" />
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div className="min-h-0 w-full flex-1">
                <DeviceStreamView
                  environmentId={environmentId}
                  platform={entry.device.platform}
                  deviceName={entry.device.name}
                  deviceDescription={`${entry.hostLabel} · ${entry.device.version}`}
                  deviceId={entry.device.id}
                  hostId={entry.device.hostId}
                  visible={props.visible}
                  serveSimOnly={entry.hostKind === "simlock"}
                  axOverlay={isFocused ? axOverlay : false}
                  allowPhoneView
                  flatFrame={flatFrame}
                  flatFrameFocused={layout.visibleDevices.length > 1 && isFocused}
                  hideControlsInset
                  className="bg-transparent"
                  {...(isFocused
                    ? {
                        renderControls: (view) =>
                          dockHost
                            ? createPortal(
                                <BottegaDeviceDock
                                  platform={entry.device.platform}
                                  hostKind={entry.hostKind}
                                  focusedDeviceName={entry.device.name}
                                  showFocusBadge={layout.visibleDevices.length > 1}
                                  handle={view.handle}
                                  view={view}
                                  controls={focusedControls}
                                  screenshotPending={screenshotPending}
                                  onScreenshot={() => void saveScreenshot()}
                                  onFloat={() => props.onFloatDevice(entry.device)}
                                  onPowerOff={() => {
                                    if (entry.isPrimary) props.onPowerOffPrimary();
                                    else handleRemoveCompanion(entry);
                                  }}
                                />,
                                dockHost,
                              )
                            : null,
                      }
                    : {})}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom hardware dock anchored to the workspace bottom edge */}
      <div
        ref={setDockHost}
        className="relative z-20 flex shrink-0 flex-col items-center px-3 pt-1 pb-3.5"
      />
    </div>
  );
}
