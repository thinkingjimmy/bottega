import { DeviceHostUpdates } from "./DeviceHostUpdates";
import type { DeviceSummary } from "@t3tools/contracts/device";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { CircleAlert, X } from "lucide-react";
import { useAtomMount } from "@effect/atom-react";
import { T, useGT, useMessages, Var } from "gt-react";
import { type ReactNode, useState } from "react";

// bottega: Delegate device list rendering, booting banner dedupe, host label formatting, workspace companion cleanup, and inset frame styling to Bottega modules.
import { BottegaDeviceList } from "~/bottega/device/BottegaDeviceList";
import {
  filterBannerBootingDevices,
  formatDeviceHostLabel,
} from "~/bottega/device/deviceList.logic";
import { useDeviceWorkspaceStore } from "~/bottega/device/deviceWorkspaceStore";
import { INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS } from "~/bottega/panel/insetPanelFrame";
import { usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import {
  rightPanelHostRef,
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { WizardPopup } from "~/components/ui/wizard";
import { cn } from "~/lib/utils";
import { focusPanelTerminalAfterClose } from "~/lib/terminalFocus";
import {
  deviceEnvironment,
  deviceHostProbeAtom,
  NO_DEVICE_PROBE_ATOM,
  useDeviceState,
} from "~/state/device";
import { formatEnvironmentQueryError } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { DeviceLoadingView } from "./DeviceLoadingView";
import { DeviceSetup, deviceHubReadiness, incompleteListings } from "./DeviceSetup";
import { DeviceWorkspace } from "./DeviceWorkspace";
import { trackUserDeviceOpen } from "../preview/agentOpenedPreviews";
import { PreviewPanelShell, type PreviewPanelMode } from "../preview/PreviewPanelShell";

const deviceKey = (device: Pick<DeviceSummary, "hostId" | "id">) =>
  `${device.hostId}\u0000${device.id}`;

export function DevicePanel(props: {
  readonly mode: PreviewPanelMode;
  readonly threadRef: ScopedThreadRef;
  readonly surface: Extract<RightPanelSurface, { kind: "device" }>;
  readonly visible: boolean;
  // bottega: Minimize only this device card on float when rendered inside Multi-column mode.
  readonly cardEmbedded?: boolean;
  readonly onDismissSetup: () => void;
}) {
  const { environmentId, threadId } = props.threadRef;
  const gt = useGT();
  const m = useMessages();
  const { state, loaded, error: stateError, refresh: refreshState } = useDeviceState(environmentId);
  const list = useAtomCommand(deviceEnvironment.list, { reportFailure: false });
  const open = useAtomCommand(deviceEnvironment.open);
  const close = useAtomCommand(deviceEnvironment.close);
  const shutdown = useAtomCommand(deviceEnvironment.shutdown, { reportFailure: false });
  // The panel stays mounted across thread switches, so an in-flight open or
  // power-off is tagged with the thread it belongs to and only shown there.
  const scope = `${environmentId}\u0000${threadId}`;
  const [operation, setOperation] = useState<{
    readonly scope: string;
    readonly pending: DeviceSummary | null;
    // bottega: Keep the target device so failed start notices can offer a direct retry.
    readonly target: DeviceSummary | null;
    readonly error: string | null;
  } | null>(null);
  const pendingDevice = operation?.scope === scope ? operation.pending : null;
  const operationError = operation?.scope === scope ? operation.error : null;
  const operationErrorTarget = operation?.scope === scope ? operation.target : null;
  const pendingDeviceKey = pendingDevice ? deviceKey(pendingDevice) : null;
  // Power-offs act on the environment, not the thread, so they outlive thread switches.
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const [stopErrors, setStopErrors] = useState<Readonly<Record<string, string>>>({});
  const stopError = stopErrors[environmentId];
  const setStopError = (message: string | undefined) =>
    setStopErrors((current) => {
      const next = { ...current };
      if (message === undefined) delete next[environmentId];
      else next[environmentId] = message;
      return next;
    });
  const stoppingKey = (device: DeviceSummary) => `${environmentId}\u0000${deviceKey(device)}`;
  const isStopping = (device: DeviceSummary) => stopping.has(stoppingKey(device));

  const hostDisabled = state.hostStatus === "disabled";

  useAtomMount(
    props.visible && loaded && !hostDisabled
      ? deviceHostProbeAtom(environmentId)
      : NO_DEVICE_PROBE_ATOM,
  );

  const sessions = state.sessions.filter((session) => session.threadId === threadId);
  const activeSession = props.surface.target
    ? sessions.find(
        (session) =>
          session.deviceId === props.surface.target?.deviceId &&
          session.hostId === props.surface.target.hostId,
      )
    : undefined;
  const activeDevice = activeSession
    ? state.devices.find(
        (device) => device.hostId === activeSession.hostId && device.id === activeSession.deviceId,
      )
    : undefined;
  const activeHost = activeDevice
    ? state.hosts.find((host) => host.id === activeDevice.hostId)
    : undefined;

  const stoppable = state.devices.filter((device) => device.booted && !device.physical);

  const startOperation = (pending: DeviceSummary | null) => {
    const started = { scope, pending, target: pending, error: null };
    setOperation(started);
    // Returning to the same thread can start a newer operation before this one settles.
    return (error: string | null) =>
      setOperation((current) =>
        current === started ? { ...started, pending: null, error } : current,
      );
  };

  const selectDevice = async (value: string) => {
    const device = state.devices.find((candidate) => deviceKey(candidate) === value);
    if (!device) return;
    const settleOperation = startOperation(device);
    // The new session's snapshot arrives before `open` resolves; the picker reveals it below.
    const untrack = trackUserDeviceOpen(environmentId, threadId, {
      hostId: device.hostId,
      deviceId: device.id,
    });
    // Closing the picker while the device boots keeps its tab closed, even if it is reopened.
    const hostRef = rightPanelHostRef(props.threadRef);
    let pickerClosed = false;
    const stopWatchingPicker = useRightPanelStore.subscribe((store) => {
      const pickerShown = selectThreadRightPanelState(store.byThreadKey, hostRef).surfaces.some(
        (surface) => surface.id === props.surface.id,
      );
      if (!pickerShown) pickerClosed = true;
    });
    const result = await open({
      environmentId,
      input: {
        threadId,
        hostId: device.hostId,
        deviceId: device.id,
        platform: device.platform,
      },
    }).finally(() => {
      untrack();
      stopWatchingPicker();
    });
    if (result._tag === "Failure") settleOperation(formatEnvironmentQueryError(result.cause, m));
    else {
      // The server opened the device for the starting thread, so its tab opens there.
      if (!pickerClosed) {
        useRightPanelStore.getState().openDevice(props.threadRef, {
          hostId: result.value.hostId,
          deviceId: result.value.deviceId,
          platform: device.platform,
          name: device.name,
        });
      }
      settleOperation(null);
    }
  };

  const stopDevices = async (devices: readonly DeviceSummary[]) => {
    setStopError(undefined);
    setStopping((current) => new Set([...current, ...devices.map(stoppingKey)]));
    const results = await Promise.all(
      devices.map(async (device) => {
        const result = await shutdown({
          environmentId,
          input: { hostId: device.hostId, deviceId: device.id, platform: device.platform },
        }).finally(() =>
          setStopping((current) => {
            const next = new Set(current);
            next.delete(stoppingKey(device));
            return next;
          }),
        );
        if (result._tag === "Success")
          useRightPanelStore
            .getState()
            .closeStoppedDevice(environmentId, { hostId: device.hostId, deviceId: device.id });
        return result;
      }),
    );
    const failure = results.find((result) => result._tag === "Failure");
    if (failure?._tag === "Failure") setStopError(formatEnvironmentQueryError(failure.cause, m));
  };

  const floatDevice = (device: DeviceSummary) => {
    usePreviewMiniPlayerStore.getState().open(props.threadRef, {
      kind: "device",
      hostId: device.hostId,
      deviceId: device.id,
      platform: device.platform,
      name: device.name,
    });
    // bottega: Minimize only this device card in Multi-column mode instead of closing unrelated cards.
    if (props.cardEmbedded) {
      useRightPanelStore.getState().minimizeSurfaces(props.threadRef, [props.surface.id]);
      return;
    }
    useRightPanelStore.getState().close(props.threadRef);
  };

  const closeSurface = () => {
    const store = useRightPanelStore.getState();
    const { activeSurfaceId } = selectThreadRightPanelState(store.byThreadKey, props.threadRef);
    store.closeSurface(props.threadRef, props.surface.id);
    focusPanelTerminalAfterClose(props.threadRef, activeSurfaceId);
  };

  // bottega: Powering off a device returns the tab to the Device List instead of closing the right panel.
  const returnToDeviceList = () => {
    useDeviceWorkspaceStore.getState().clearSurface(props.threadRef, props.surface.id);
    useRightPanelStore.getState().returnDeviceToPicker(props.threadRef, props.surface.id);
  };

  const closeActive = (powerOff: boolean) => {
    if (!powerOff) {
      closeSurface();
      return;
    }
    if (!activeSession) return;
    const settleOperation = startOperation(null);
    void close({
      environmentId,
      input: {
        threadId,
        hostId: activeSession.hostId,
        deviceId: activeSession.deviceId,
        shutdown: powerOff,
      },
    }).then((result) => {
      if (result._tag === "Failure") settleOperation(formatEnvironmentQueryError(result.cause, m));
      else returnToDeviceList();
    });
  };

  const bootingDevices =
    state.bootingDevices?.filter((device) => device.threadId === threadId) ?? [];
  // bottega: Omit the device already shown in DeviceLoadingView or DeviceWorkspace from the top booting strip.
  const bannerBootingDevices = filterBannerBootingDevices(
    bootingDevices,
    activeDevice ?? pendingDevice,
  );
  const { ready: hostReady, busy: hostBusy } = deviceHubReadiness(state);
  const loading = !activeDevice && (pendingDevice !== null || hostBusy || !loaded);
  // Without a first snapshot a failed subscription never settles on its own.
  const loadError = loaded ? null : stateError;
  const diagnostics = state.hosts.flatMap((host) => {
    const status = state.hostStatuses[host.id];
    const detail = status?.detail ?? (host.kind === "local" ? state.hostStatusDetail : undefined);
    return detail && (status?.status ?? state.hostStatus) === "ready"
      ? [
          {
            hostId: host.id,
            label: host.label,
            detail,
            incompletePlatforms: incompleteListings(status),
          },
        ]
      : [];
  });

  if (loaded && (!state.onboardingCompleted || hostDisabled)) {
    return (
      <Dialog
        open={props.visible}
        onOpenChange={(isOpen) => {
          if (!isOpen) props.onDismissSetup();
        }}
      >
        <WizardPopup>
          {/* bottega: Pass onDismiss so agent install/fix handoff closes the setup dialog. */}
          <DeviceSetup
            environmentId={environmentId}
            state={state}
            onDismiss={props.onDismissSetup}
          />
        </WizardPopup>
      </Dialog>
    );
  }

  return (
    <PreviewPanelShell mode={props.mode}>
      {/* bottega: Frame the Device panel surface in Bottega's standard inset rounded frame. */}
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background",
          INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS,
        )}
      >
        {activeDevice || loading ? (
          <div
            className={cn(
              "shrink-0 bg-background",
              loading && "absolute inset-x-0 top-0 z-10 max-h-[40%] overflow-y-auto",
            )}
          >
            <DeviceHostUpdates
              state={state}
              environmentId={environmentId}
              activeHostId={activeDevice?.hostId}
            />
            {bannerBootingDevices.length > 0 ? (
              <div role="status" className="border-b px-3 py-2 text-xs text-muted-foreground">
                <T>
                  Starting <Var>{bannerBootingDevices.map((device) => device.name).join(", ")}</Var>
                  … This can take a minute.
                </T>
              </div>
            ) : null}
            {operationError ? (
              <DeviceNotice onDismiss={() => setOperation(null)}>{operationError}</DeviceNotice>
            ) : null}
            {stopError !== undefined ? (
              <DeviceNotice onDismiss={() => setStopError(undefined)}>{stopError}</DeviceNotice>
            ) : null}
          </div>
        ) : null}
        <div className="@container relative flex min-h-0 flex-1">
          {activeDevice && activeSession ? (
            <DeviceWorkspace
              key={`${environmentId}\u0000${deviceKey(activeDevice)}`}
              environmentId={environmentId}
              device={activeDevice}
              // bottega: Localize the default local host label across loading and workspace headers.
              hostLabel={formatDeviceHostLabel(
                activeHost?.label,
                gt`This machine`,
                gt`Device host`,
              )}
              hostKind={activeHost?.kind}
              hostDiagnostics={
                diagnostics.find(({ hostId }) => hostId === activeDevice.hostId)?.detail
              }
              visible={props.visible}
              onFloat={() => floatDevice(activeDevice)}
              onClose={() => closeActive(false)}
              onPowerOff={() => closeActive(true)}
              // bottega: Pass thread/service context so DeviceWorkspace delegates to BottegaDeviceWorkspace.
              threadRef={props.threadRef}
              surfaceId={props.surface.id}
              state={state}
              diagnosticsByHostId={
                new Map(diagnostics.map(({ hostId, detail }) => [hostId, detail]))
              }
              onFloatDevice={floatDevice}
            />
          ) : loading ? (
            <DeviceLoadingView
              name={pendingDevice?.name ?? gt`Devices`}
              description={
                pendingDevice
                  ? `${formatDeviceHostLabel(
                      state.hosts.find((host) => host.id === pendingDevice.hostId)?.label,
                      gt`This machine`,
                      gt`Device host`,
                    )} · ${pendingDevice.version}`
                  : ""
              }
              stage="opening"
              message={
                loadError ??
                (pendingDevice
                  ? pendingDevice.booted
                    ? gt`Opening device…`
                    : gt`Starting device…`
                  : state.hostStatus === "installing"
                    ? (state.hostStatusDetail ?? gt`Installing device support…`)
                    : gt`Finding devices…`)
              }
              error={loadError !== null}
            >
              {loadError !== null ? (
                <Button size="sm" variant="outline" onClick={refreshState}>
                  <T>Retry</T>
                </Button>
              ) : null}
            </DeviceLoadingView>
          ) : (
            /* bottega: Render the redesigned Bottega Device List view. */
            <BottegaDeviceList
              environmentId={environmentId}
              state={state}
              loaded={loaded}
              hostReady={hostReady}
              hostBusy={hostBusy}
              pendingDeviceKey={pendingDeviceKey}
              isStopping={isStopping}
              stoppable={stoppable}
              bootingDevices={bootingDevices}
              operationError={
                operationError ? { device: operationErrorTarget, message: operationError } : null
              }
              stopError={stopError}
              onSelectDevice={(device) => selectDevice(deviceKey(device))}
              onStopDevices={stopDevices}
              onRefresh={() => list({ environmentId, input: {} })}
              onRetryHost={(hostId) => list({ environmentId, input: { retryHostId: hostId } })}
              onDismissOperationError={() => setOperation(null)}
              onDismissStopError={() => setStopError(undefined)}
            />
          )}
        </div>
      </div>
    </PreviewPanelShell>
  );
}

function DeviceNotice(props: { readonly onDismiss: () => void; readonly children: ReactNode }) {
  const gt = useGT();
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-b bg-destructive/5 px-3 py-2 text-xs text-destructive"
    >
      <CircleAlert className="mt-1 size-3.5 shrink-0" />
      <div
        className="max-h-32 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words"
        tabIndex={0}
      >
        {props.children}
      </div>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={gt`Dismiss device error`}
        onClick={props.onDismiss}
      >
        <X />
      </Button>
    </div>
  );
}
