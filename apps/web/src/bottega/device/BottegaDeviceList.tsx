/**
 * [INPUT]: DeviceServiceState, panel callbacks, deviceEnvironment.delete, useHandleNewThread, and deviceList.logic.
 * [OUTPUT]: BottegaDeviceList — redesigned Device List view with segmented tabs, unified calm neutral notices, laser-aligned rows, trailing menu, and single-device delete confirmation.
 * [POS]: Main device picker surface rendered inside apps/web/src/components/device/DevicePanel.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DeviceHostId, DeviceServiceState, DeviceSummary } from "@t3tools/contracts/device";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowUpRightIcon,
  MoreHorizontalIcon,
  PlayIcon,
  RefreshCwIcon,
  SmartphoneIcon,
  SquareIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";

import { isAndroidDiscoveryUncertain } from "~/components/device/DeviceSetup";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { cn } from "~/lib/utils";
import { deviceEnvironment } from "~/state/device";
import { readProjects } from "~/state/entities";
import { formatEnvironmentQueryError } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { BottegaDeviceDeleteDialog } from "./BottegaDeviceDeleteDialog";
import { BottegaDeviceNotice } from "./BottegaDeviceNotice";
import {
  countDevicesByPlatform,
  deviceSummaryKey,
  extractDiscoveryDiagnostics,
  extractHostStatusNotices,
  formatDeviceDiskSize,
  formatDeviceHostLabel,
  getDeviceRowCapabilities,
  groupAndFilterDevices,
  type DevicePlatformFilter,
} from "./deviceList.logic";
import { buildDeviceSetupFixPrompt, resolveDeviceSetupProjectRef } from "./deviceSetup.logic";

export interface BottegaDeviceOperationError {
  readonly device: DeviceSummary | null;
  readonly message: string;
}

export interface BottegaDeviceListProps {
  readonly environmentId: EnvironmentId;
  readonly state: DeviceServiceState;
  readonly loaded: boolean;
  readonly hostReady: boolean;
  readonly hostBusy: boolean;
  readonly pendingDeviceKey: string | null;
  readonly isStopping: (device: DeviceSummary) => boolean;
  readonly stoppable: ReadonlyArray<DeviceSummary>;
  readonly bootingDevices: ReadonlyArray<DeviceSummary>;
  readonly operationError: BottegaDeviceOperationError | null;
  readonly stopError: string | undefined;
  readonly onSelectDevice: (device: DeviceSummary) => Promise<void>;
  readonly onStopDevices: (devices: ReadonlyArray<DeviceSummary>) => Promise<void>;
  readonly onRefresh: () => Promise<unknown>;
  readonly onRetryHost: (hostId: DeviceHostId) => Promise<unknown>;
  readonly onDismissOperationError: () => void;
  readonly onDismissStopError: () => void;
}

export function BottegaDeviceList(props: BottegaDeviceListProps) {
  const gt = useGT();
  const m = useMessages();
  const deleteCommand = useAtomCommand(deviceEnvironment.delete, { reportFailure: false });
  const { activeThread, activeDraftThread, defaultProjectRef, handleNewThread } =
    useHandleNewThread();

  const [activeTab, setActiveTab] = useState<DevicePlatformFilter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [retryingHosts, setRetryingHosts] = useState<ReadonlySet<string>>(() => new Set());
  const [dismissedWarnings, setDismissedWarnings] = useState<Readonly<Record<string, string>>>({});
  const [dismissedHostFailures, setDismissedHostFailures] = useState<
    Readonly<Record<string, string>>
  >({});
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<DeviceSummary | null>(null);
  const [deletingDeviceKey, setDeletingDeviceKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{
    readonly deviceName: string;
    readonly message: string;
  } | null>(null);

  const counts = countDevicesByPlatform(props.state.devices);
  const visibleGroups = props.hostReady ? groupAndFilterDevices(props.state, activeTab) : [];
  const diagnostics = extractDiscoveryDiagnostics(props.state);
  const hostNotices = extractHostStatusNotices(props.state);
  const unavailablePlatforms = props.state.hosts.flatMap((host) =>
    host.platforms
      .filter((platform) => !platform.available)
      .map((platform) => ({ ...platform, hostId: host.id, hostLabel: host.label })),
  );

  const resolveHostLabel = (hostId: DeviceHostId): string => {
    const host = props.state.hosts.find((candidate) => candidate.id === hostId);
    return formatDeviceHostLabel(host?.label, gt`This machine`, gt`Device host`);
  };

  const resolveTargetProject = (): ScopedProjectRef | null =>
    resolveDeviceSetupProjectRef({
      environmentId: props.environmentId,
      activeThreadProject: activeThread
        ? { environmentId: activeThread.environmentId, projectId: activeThread.projectId }
        : null,
      activeDraftProject: activeDraftThread
        ? {
            environmentId: activeDraftThread.environmentId,
            projectId: activeDraftThread.projectId,
          }
        : null,
      defaultProjectRef,
      projects: readProjects(),
    });

  const canOpenAgentDraft = resolveTargetProject() !== null;

  const openAgentFixDraft = (promptLead: string, detail: string | null) => {
    const projectRef = resolveTargetProject();
    if (!projectRef) return;
    const prompt = buildDeviceSetupFixPrompt({ promptLead, detail });
    void handleNewThread(projectRef, { prompt });
  };

  const handleRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    void props.onRefresh().finally(() => {
      setRefreshing(false);
    });
  };

  const handleRetryHost = (hostId: DeviceHostId) => {
    setRetryingHosts((current) => new Set([...current, hostId]));
    void props.onRetryHost(hostId).finally(() => {
      setRetryingHosts((current) => {
        const next = new Set(current);
        next.delete(hostId);
        return next;
      });
    });
  };

  const handleConfirmDelete = (device: DeviceSummary) => {
    const key = deviceSummaryKey(device);
    setDeleteError(null);
    setDeletingDeviceKey(key);
    void deleteCommand({
      environmentId: props.environmentId,
      input: {
        hostId: device.hostId,
        deviceId: device.id,
        platform: device.platform,
      },
    })
      .then((result) => {
        if (result._tag === "Failure") {
          setDeleteError({
            deviceName: device.name,
            message: formatEnvironmentQueryError(result.cause, m),
          });
        }
        setConfirmDeleteTarget(null);
      })
      .finally(() => {
        setDeletingDeviceKey(null);
      });
  };

  const tabs: ReadonlyArray<{
    readonly id: DevicePlatformFilter;
    readonly label: string;
    readonly count: number;
  }> = [
    { id: "all", label: gt({ context: "device platform filter tab" })`All`, count: counts.all },
    { id: "ios", label: "iOS", count: counts.ios },
    { id: "android", label: "Android", count: counts.android },
  ];

  const showAndroidEmptyHint =
    props.hostReady &&
    activeTab === "all" &&
    !isAndroidDiscoveryUncertain(props.state) &&
    !props.state.devices.some((device) => device.platform === "android") &&
    !unavailablePlatforms.some((platform) => platform.platform === "android");

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Top toolbar with segmented tabs and right actions (no bottom divider) */}
      <div className="flex shrink-0 items-center justify-between gap-2.5 px-4 pt-3.5 pb-1">
        <div
          role="tablist"
          aria-label={gt`Filter devices by platform`}
          className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active
                    ? "bg-background font-semibold text-foreground shadow-2xs"
                    : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "text-2xs tabular-nums",
                    active ? "text-muted-foreground" : "text-muted-foreground/70",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {props.stoppable.length > 0 ? (
            <Button
              variant="outline"
              size="xs"
              disabled={props.stoppable.every(props.isStopping)}
              onClick={() =>
                void props.onStopDevices(
                  props.stoppable.filter((device) => !props.isStopping(device)),
                )
              }
            >
              <SquareIcon className="size-2.5 fill-current" aria-hidden />
              {gt`Stop all`}
            </Button>
          ) : null}
          {props.loaded && !props.hostBusy ? (
            <Button
              variant="ghost-muted"
              size="xs"
              aria-label={gt`Refresh devices`}
              disabled={refreshing}
              onClick={handleRefresh}
            >
              <RefreshCwIcon className={cn(refreshing && "animate-spin")} aria-hidden />
              {gt`Refresh`}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Scrollable body */}
      <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-6">
        {/* Discovery warnings */}
        {diagnostics.map((diagnostic) => {
          const warningKey = `${props.environmentId}\u0000${diagnostic.hostId}`;
          if (dismissedWarnings[warningKey] === diagnostic.cause) return null;
          const hostLabel = resolveHostLabel(diagnostic.hostId);
          const platforms = diagnostic.incompletePlatforms.map((platform) =>
            platform === "ios" ? "iOS" : "Android",
          );
          const title =
            platforms.length > 1
              ? gt`${{ first: platforms[0] }} and ${{ second: platforms[1] }} lists on ${{ host: hostLabel }} may be incomplete.`
              : platforms.length === 1
                ? gt`${{ platform: platforms[0] }} list on ${{ host: hostLabel }} may be incomplete.`
                : gt`Device discovery on ${{ host: hostLabel }} reported a warning.`;
          return (
            <BottegaDeviceNotice
              key={warningKey}
              severity="warning"
              title={title}
              description={gt`Some local simulators or emulators may not appear. Check again or ask an agent to fix the environment.`}
              detail={diagnostic.detail}
              dismissLabel={gt`Dismiss device warning for ${{ host: hostLabel }}`}
              onDismiss={() =>
                setDismissedWarnings((current) => ({
                  ...current,
                  [warningKey]: diagnostic.cause,
                }))
              }
              secondaryActionLabel={
                refreshing
                  ? gt`Checking…`
                  : gt({ context: "button, rechecks device discovery" })`Check again`
              }
              secondaryActionSpinning={refreshing}
              secondaryActionDisabled={refreshing}
              onSecondaryAction={handleRefresh}
              askAgentDisabled={!canOpenAgentDraft}
              onAskAgentToFix={() =>
                openAgentFixDraft(
                  gt`Bottega reported a device discovery warning on ${{ host: hostLabel }}. Help me diagnose and fix the environment issue below:`,
                  diagnostic.detail,
                )
              }
            />
          );
        })}

        {/* Host status updates and failures */}
        {hostNotices.map((notice) => {
          const hostKey = `${props.environmentId}\u0000${notice.hostId}`;
          const hostLabel = resolveHostLabel(notice.hostId);
          if (notice.status !== "failed") {
            return (
              <BottegaDeviceNotice
                key={hostKey}
                severity="progress"
                title={hostLabel}
                description={
                  notice.detail ??
                  (notice.status === "installing"
                    ? gt`Installing device tools…`
                    : gt`Starting device tools…`)
                }
              />
            );
          }
          const failureCause = notice.detail ?? "failed";
          if (dismissedHostFailures[hostKey] === failureCause) return null;
          const retrying = retryingHosts.has(notice.hostId);
          return (
            <BottegaDeviceNotice
              key={hostKey}
              severity="error"
              title={
                notice.kind === "local"
                  ? gt`Couldn't start local device service`
                  : gt`Couldn't connect to ${{ host: hostLabel }}`
              }
              description={gt`Check the host connection and network access, then check again or ask an agent to help fix it.`}
              detail={notice.detail ?? gt`Device support could not start.`}
              dismissLabel={gt`Dismiss host error for ${{ host: hostLabel }}`}
              onDismiss={() =>
                setDismissedHostFailures((current) => ({
                  ...current,
                  [hostKey]: failureCause,
                }))
              }
              secondaryActionLabel={
                props.state.supportsHostRetry
                  ? retrying
                    ? gt`Checking…`
                    : gt({ context: "button, rechecks device discovery" })`Check again`
                  : undefined
              }
              secondaryActionSpinning={retrying}
              secondaryActionDisabled={retrying}
              onSecondaryAction={
                props.state.supportsHostRetry ? () => handleRetryHost(notice.hostId) : undefined
              }
              askAgentDisabled={!canOpenAgentDraft}
              onAskAgentToFix={() =>
                openAgentFixDraft(
                  notice.kind === "local"
                    ? gt`Bottega failed to start the local device service. Help me diagnose and fix the error below:`
                    : gt`Bottega could not connect to the remote device host ${{ host: hostLabel }}. Help me diagnose and fix the connection error below:`,
                  notice.detail ?? null,
                )
              }
            />
          );
        })}

        {/* Booting progress */}
        {props.bootingDevices.length > 0 ? (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/60 px-3.5 py-2.5 text-xs text-muted-foreground"
          >
            <Spinner size="xs" />
            <span>
              <T>
                Starting <Var>{props.bootingDevices.map((device) => device.name).join(", ")}</Var>…
                This can take a minute.
              </T>
            </span>
          </div>
        ) : null}

        {/* Boot / open error */}
        {props.operationError ? (
          <BottegaDeviceNotice
            severity="error"
            title={
              props.operationError.device
                ? gt`Couldn't start ${{ name: props.operationError.device.name }}`
                : gt`Device operation failed`
            }
            description={gt`The simulator could not be started or opened. You can retry or ask an agent to help diagnose it.`}
            detail={props.operationError.message}
            dismissLabel={gt`Dismiss device error`}
            onDismiss={props.onDismissOperationError}
            secondaryActionLabel={
              props.operationError.device
                ? gt({ context: "button, retries starting a failed simulator" })`Retry`
                : undefined
            }
            secondaryActionDisabled={props.pendingDeviceKey !== null}
            onSecondaryAction={
              props.operationError.device
                ? () => {
                    if (props.operationError?.device) {
                      void props.onSelectDevice(props.operationError.device);
                    }
                  }
                : undefined
            }
            askAgentDisabled={!canOpenAgentDraft}
            onAskAgentToFix={() =>
              openAgentFixDraft(
                props.operationError?.device
                  ? gt`Bottega failed to start simulator ${{ name: props.operationError.device.name }}. Help me diagnose and fix the error below:`
                  : gt`Bottega encountered a device error. Help me diagnose and fix the error below:`,
                props.operationError?.message ?? null,
              )
            }
          />
        ) : null}

        {/* Stop error */}
        {props.stopError !== undefined ? (
          <BottegaDeviceNotice
            severity="error"
            title={gt`Couldn't stop simulator`}
            description={gt`The running simulator could not be powered off. Check again or ask an agent to help fix it.`}
            detail={props.stopError}
            dismissLabel={gt`Dismiss device error`}
            onDismiss={props.onDismissStopError}
            secondaryActionLabel={
              refreshing
                ? gt`Checking…`
                : gt({ context: "button, rechecks device discovery" })`Check again`
            }
            secondaryActionSpinning={refreshing}
            secondaryActionDisabled={refreshing}
            onSecondaryAction={handleRefresh}
            askAgentDisabled={!canOpenAgentDraft}
            onAskAgentToFix={() =>
              openAgentFixDraft(
                gt`Bottega failed to stop a running simulator. Help me diagnose and fix the error below:`,
                props.stopError ?? null,
              )
            }
          />
        ) : null}

        {/* Delete error */}
        {deleteError ? (
          <BottegaDeviceNotice
            severity="error"
            title={gt`Couldn't delete ${{ name: deleteError.deviceName }}`}
            description={gt`The simulator could not be removed. Check again or ask an agent to help fix it.`}
            detail={deleteError.message}
            dismissLabel={gt`Dismiss device error`}
            onDismiss={() => setDeleteError(null)}
            secondaryActionLabel={
              refreshing
                ? gt`Checking…`
                : gt({ context: "button, rechecks device discovery" })`Check again`
            }
            secondaryActionSpinning={refreshing}
            secondaryActionDisabled={refreshing}
            onSecondaryAction={handleRefresh}
            askAgentDisabled={!canOpenAgentDraft}
            onAskAgentToFix={() =>
              openAgentFixDraft(
                gt`Bottega failed to delete simulator ${{ name: deleteError.deviceName }}. Help me diagnose and fix the error below:`,
                deleteError.message,
              )
            }
          />
        ) : null}

        {/* Device groups */}
        {visibleGroups.length > 0 ? (
          <div className="flex flex-col gap-4">
            {visibleGroups.map((group) => {
              const groupTitle = group.hasPhysical
                ? group.platform === "ios"
                  ? gt`iOS Devices`
                  : gt`Android Devices`
                : group.platform === "ios"
                  ? gt`iOS Simulators`
                  : gt`Android Emulators`;
              const totalSizeLabel =
                group.localDiskBytes !== null ? formatDeviceDiskSize(group.localDiskBytes) : null;
              const storageLabel = totalSizeLabel
                ? gt`Local · ${{ size: totalSizeLabel }}`
                : group.allCloud
                  ? gt`Cloud managed`
                  : null;

              return (
                <section key={group.platform} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-1.5 text-xs">
                      <h3 className="font-semibold text-muted-foreground">{groupTitle}</h3>
                      <span className="font-medium text-muted-foreground/70 tabular-nums">
                        {gt({
                          context: "count suffix next to device group heading",
                        })`· ${{ count: group.devices.length }}`}
                      </span>
                    </div>
                    {storageLabel ? (
                      <span className="text-2xs text-muted-foreground tabular-nums">
                        {storageLabel}
                      </span>
                    ) : null}
                  </div>

                  <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-background">
                    {group.devices.map((device) => {
                      const key = deviceSummaryKey(device);
                      const host = props.state.hosts.find(
                        (candidate) => candidate.id === device.hostId,
                      );
                      const hostLabel = resolveHostLabel(device.hostId);
                      const caps = getDeviceRowCapabilities(device, host?.kind);
                      const sizeLabel = formatDeviceDiskSize(device.diskBytes);
                      const isOpening = props.pendingDeviceKey === key;
                      const isStoppingThis = props.isStopping(device);
                      const isDeletingThis = deletingDeviceKey === key;
                      const rowBusy = isOpening || isStoppingThis || isDeletingThis;

                      return (
                        <div key={key} className="flex items-center gap-2.5 px-3 py-2.5">
                          {/* 30px rounded icon box */}
                          <div className="flex size-7.5 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/40 text-muted-foreground">
                            <SmartphoneIcon className="size-3.5" aria-hidden />
                          </div>

                          {/* Name, status pills, and metadata */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                dir="auto"
                                className="truncate text-sm font-medium text-foreground"
                              >
                                {device.name}
                              </span>
                              {device.booted ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/12 px-1.5 py-0.5 text-2xs font-medium text-success-foreground">
                                  <span className="size-1.5 rounded-full bg-success" aria-hidden />
                                  <span>{gt({ context: "device state" })`Running`}</span>
                                </span>
                              ) : null}
                              {caps.isCloud ? (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
                                  {gt({ context: "cloud hosted simulator badge" })`Cloud`}
                                </span>
                              ) : null}
                              {device.physical ? (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
                                  {gt({ context: "physical device, not a simulator" })`Physical`}
                                </span>
                              ) : null}
                            </div>

                            <div className="mt-0.5 flex items-center gap-1 text-2xs text-muted-foreground tabular-nums">
                              <span className="truncate">{hostLabel}</span>
                              <span aria-hidden>·</span>
                              <span className="shrink-0">{device.version}</span>
                              {sizeLabel ? (
                                <>
                                  <span aria-hidden>·</span>
                                  <span className="shrink-0 font-medium text-foreground/75">
                                    {sizeLabel}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          {/* Laser-aligned action column: fixed-width primary CTA + 28px trailing slot */}
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Button
                              variant={device.booted ? "default" : "ghost"}
                              size="compact"
                              className="min-w-18 justify-center"
                              disabled={
                                props.pendingDeviceKey !== null || isStoppingThis || isDeletingThis
                              }
                              aria-label={
                                device.booted
                                  ? gt`Open ${{ name: device.name }}`
                                  : gt`Start ${{ name: device.name }}`
                              }
                              onClick={() => void props.onSelectDevice(device)}
                            >
                              {isOpening ? (
                                <Spinner size="xs" />
                              ) : device.booted ? (
                                <ArrowUpRightIcon className="size-3" aria-hidden />
                              ) : (
                                <PlayIcon className="size-3" aria-hidden />
                              )}
                              {device.booted
                                ? gt({ context: "verb, opens a running device" })`Open`
                                : gt({ context: "verb, boots a device" })`Start`}
                            </Button>

                            <div className="flex size-7 shrink-0 items-center justify-center">
                              {caps.hasMoreMenu ? (
                                <Menu>
                                  <MenuTrigger
                                    render={
                                      <Button
                                        variant="ghost-muted"
                                        size="icon-sm"
                                        disabled={rowBusy}
                                        aria-label={gt`More actions for ${{ name: device.name }}`}
                                      />
                                    }
                                  >
                                    {isStoppingThis || isDeletingThis ? (
                                      <Spinner size="xs" />
                                    ) : (
                                      <MoreHorizontalIcon className="size-4" aria-hidden />
                                    )}
                                  </MenuTrigger>
                                  <MenuPopup align="end" sideOffset={6} className="min-w-44">
                                    {caps.canStop ? (
                                      <MenuItem
                                        disabled={rowBusy}
                                        onClick={() => void props.onStopDevices([device])}
                                      >
                                        <SquareIcon className="size-3 fill-current" aria-hidden />
                                        <MenuItemLabel>{gt`Stop simulator`}</MenuItemLabel>
                                      </MenuItem>
                                    ) : null}
                                    {caps.canStop && caps.canDelete ? <MenuSeparator /> : null}
                                    {caps.canDelete ? (
                                      <MenuItem
                                        variant="destructive"
                                        disabled={rowBusy}
                                        onClick={() => setConfirmDeleteTarget(device)}
                                      >
                                        <Trash2Icon className="size-3.5" aria-hidden />
                                        <MenuItemLabel className="flex-1">
                                          {gt({
                                            context: "menu action, deletes a simulator",
                                          })`Delete`}
                                        </MenuItemLabel>
                                        {sizeLabel ? (
                                          <span className="ml-2 text-2xs tabular-nums opacity-80">
                                            {sizeLabel}
                                          </span>
                                        ) : null}
                                      </MenuItem>
                                    ) : null}
                                  </MenuPopup>
                                </Menu>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="my-auto flex flex-col items-center gap-2.5 py-10 text-center text-muted-foreground">
            <SmartphoneIcon className="size-6 opacity-60" aria-hidden />
            <p className="max-w-sm text-xs leading-relaxed">
              {props.state.devices.length === 0
                ? props.state.hostStatus === "failed"
                  ? (props.state.hostStatusDetail ?? gt`The device hub failed to start.`)
                  : gt`No simulators or emulators were found on this environment.`
                : activeTab === "android"
                  ? gt`No Android virtual devices found. Create one in Android Studio's Device Manager, then refresh.`
                  : gt`No iOS simulators were found on this environment.`}
            </p>
          </div>
        )}

        {showAndroidEmptyHint ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            <T>
              No Android virtual devices found. Create one in Android Studio's Device Manager, then
              refresh.
            </T>
          </p>
        ) : null}
      </div>

      {/* Single-device delete confirmation dialog */}
      <BottegaDeviceDeleteDialog
        device={confirmDeleteTarget}
        hostLabel={confirmDeleteTarget ? resolveHostLabel(confirmDeleteTarget.hostId) : ""}
        deleting={
          confirmDeleteTarget !== null &&
          deletingDeviceKey === deviceSummaryKey(confirmDeleteTarget)
        }
        onCancel={() => setConfirmDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
