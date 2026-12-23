/**
 * [INPUT]: Desktop updater state, the scoped update inventory, and existing upgrade commands.
 * [OUTPUT]: Per-device update rows, activity, and the single-item upgrade action.
 * [POS]: Sidebar update dialog state, including conflicts with a device restart.
 * [PROTOCOL]: Update this header when making changes.
 */

import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import {
  getDesktopUpdateDownloadedVersion,
  resolveDesktopUpdateButtonAction,
} from "~/components/desktopUpdate.logic";
import type { ProviderUpdateCandidate } from "~/components/ProviderUpdateLaunchNotification.logic";
import { useServerUpdate } from "~/components/ServerUpdateAction";
import { useUpdateTargets } from "~/components/sidebar/useUpdateEverything";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";

type UpdateAction = "download" | "upgrade";
type UpdatePhase = "downloading" | "upgrading" | "upgraded";

interface UpdateDevice {
  readonly id: EnvironmentId | null;
  readonly label: string;
}

interface UpdateDetails {
  readonly id: string;
  readonly name: string;
  readonly device: UpdateDevice;
  readonly kind: "desktop" | "remote-desktop" | "server" | "provider";
  readonly currentVersion: string | null;
  readonly targetVersion: string | null;
  readonly downloaded?: boolean;
  readonly provider?: ProviderUpdateCandidate;
}

export interface SoftwareUpdateRow extends UpdateDetails {
  readonly status: UpdateAction | UpdatePhase | "waiting";
  readonly progress?: number | null;
}

export interface SoftwareUpdateGroup extends UpdateDevice {
  readonly rows: ReadonlyArray<SoftwareUpdateRow>;
  readonly unavailable: string | null;
  readonly autoUpdateProviders?: boolean | undefined;
}

interface MutableUpdateGroup extends UpdateDevice {
  rows: SoftwareUpdateRow[];
  unavailable: string | null;
  autoUpdateProviders?: boolean | undefined;
}

interface UpdateTarget extends UpdateDetails {
  readonly scope: ReadonlyArray<EnvironmentId>;
  readonly action: UpdateAction | "downloading";
  readonly progress?: number | null;
  readonly run: () => Promise<boolean>;
}

interface UpdateActivity {
  readonly target: UpdateTarget;
  readonly phase: UpdatePhase;
}

function toRow(target: UpdateTarget, status: SoftwareUpdateRow["status"]): SoftwareUpdateRow {
  const { run: _run, action: _action, scope: _scope, ...details } = target;
  return { ...details, status };
}

export function useSoftwareUpdates(
  desktop: DesktopUpdateState | null,
  actions: {
    readonly download: () => Promise<boolean>;
    readonly upgrade: (version: string) => Promise<boolean>;
  },
  batchInProgress: boolean,
) {
  const gt = useGT();
  const resolve = useMessages();
  const desktopVersion = desktop ? getDesktopUpdateDownloadedVersion(desktop) : null;
  const desktopAction = desktop ? resolveDesktopUpdateButtonAction(desktop) : "none";
  const desktopDownloading = desktop?.status === "downloading";
  const { machines, servers, skipped, providers } = useUpdateTargets(
    desktopAction !== "none" || desktopDownloading ? desktopVersion : null,
  );
  const updateServer = useServerUpdate();
  const liveActivity = useRef(new Map<string, UpdateActivity>());
  const [activity, setActivity] = useState<ReadonlyMap<string, UpdateActivity>>(() => new Map());

  const localMachines = machines.filter((machine) => machine.hostedByThisApp);
  const devices = new Map(machines.map((machine) => [machine.environmentId, machine]));
  const deviceFor = (environmentId: EnvironmentId, label: string): UpdateDevice => ({
    id: environmentId,
    label: devices.get(environmentId)?.hostedByThisApp
      ? gt`This computer · ${{ machine: label }}`
      : label,
  });
  const serversUpdating = new Set(
    machines.flatMap((machine) =>
      machine.updateState.status === "running" ? [machine.environmentId] : [],
    ),
  );
  const targets = new Map<string, UpdateTarget>();

  if (desktop && desktopVersion && (desktopAction !== "none" || desktopDownloading)) {
    targets.set("desktop", {
      id: "desktop",
      name: BOTTEGA_NAME,
      device: localMachines[0]
        ? deviceFor(localMachines[0].environmentId, localMachines[0].label)
        : { id: null, label: gt`On this computer` },
      kind: "desktop",
      currentVersion: desktop.currentVersion,
      targetVersion: desktopVersion,
      downloaded: desktopAction === "install",
      scope: localMachines.map((machine) => machine.environmentId),
      action: desktopDownloading
        ? "downloading"
        : desktopAction === "download"
          ? "download"
          : "upgrade",
      progress: desktop.downloadPercent,
      run: desktopAction === "install" ? () => actions.upgrade(desktopVersion) : actions.download,
    });
  }

  for (const server of servers) {
    const desktopManaged = server.selfUpdate === "desktop-managed";
    const id = `server:${server.environmentId}`;
    targets.set(id, {
      id,
      name: desktopManaged ? gt`Bottega desktop app` : gt`Bottega server`,
      device: deviceFor(server.environmentId, server.serverLabel),
      kind: desktopManaged ? "remote-desktop" : "server",
      currentVersion:
        devices.get(server.environmentId)?.serverConfig?.environment.serverVersion ?? null,
      targetVersion: desktopManaged ? null : server.targetVersion,
      scope: [server.environmentId],
      action: "upgrade",
      run: async () => (await updateServer(server)).status === "updated",
    });
  }

  for (const machine of providers.machines) {
    for (const provider of machine.candidates) {
      const id = `provider:${machine.environmentId}:${provider.instanceId}`;
      targets.set(id, {
        id,
        name: resolveProviderInstanceDisplayName(provider),
        device: deviceFor(machine.environmentId, machine.label),
        kind: "provider",
        provider,
        currentVersion: provider.installedVersion ?? provider.version ?? null,
        targetVersion: provider.versionAdvisory.latestVersion,
        scope: [machine.environmentId],
        action: "upgrade",
        run: () => providers.updateOne(machine.environmentId, provider.instanceId),
      });
    }
  }

  const isBlocked = (target: UpdateTarget, activity: ReadonlyMap<string, UpdateActivity>) => {
    if (batchInProgress) return true;
    if (target.action !== "upgrade") return false;
    return (
      target.scope.some(
        (id) =>
          serversUpdating.has(id) ||
          (target.kind !== "provider" && providers.updatingEnvironmentIds.has(id)),
      ) ||
      [...activity.values()].some(
        (other) =>
          other.phase === "upgrading" &&
          (target.kind !== "provider" || other.target.kind !== "provider") &&
          other.target.scope.some((id) => target.scope.includes(id)),
      )
    );
  };

  const groups = new Map<EnvironmentId | null, MutableUpdateGroup>();
  const groupFor = (device: UpdateDevice) => {
    const found = groups.get(device.id);
    if (found) return found;
    const autoUpdateProviders = device.id
      ? devices.get(device.id)?.serverConfig?.settings.autoUpdateProviders
      : undefined;
    const group: MutableUpdateGroup = {
      ...device,
      rows: [],
      unavailable: null,
      autoUpdateProviders,
    };
    groups.set(device.id, group);
    return group;
  };
  const rows = new Map<string, SoftwareUpdateRow>();
  for (const target of targets.values()) {
    rows.set(target.id, toRow(target, isBlocked(target, activity) ? "waiting" : target.action));
  }
  for (const { target, phase } of activity.values()) {
    const live = targets.get(target.id);
    if (phase === "upgraded" && live && live.targetVersion !== target.targetVersion) continue;
    rows.set(target.id, toRow(live ?? target, phase));
  }
  for (const row of rows.values()) groupFor(row.device).rows.push(row);
  for (const entry of skipped) {
    if (rows.has(`server:${entry.environmentId}`)) continue;
    groupFor(deviceFor(entry.environmentId, entry.label)).unavailable = entry.reason;
  }

  const record = (id: string, value: UpdateActivity | null) => {
    if (value) liveActivity.current.set(id, value);
    else liveActivity.current.delete(id);
    setActivity(new Map(liveActivity.current));
  };

  const run = async (id: string) => {
    const target = targets.get(id);
    const current = liveActivity.current.get(id);
    if (
      !target ||
      target.action === "downloading" ||
      isBlocked(target, liveActivity.current) ||
      (current &&
        (current.phase !== "upgraded" || current.target.targetVersion === target.targetVersion))
    )
      return;
    const downloading = target.action === "download";
    record(id, { target, phase: downloading ? "downloading" : "upgrading" });
    const result = await settlePromise(target.run);
    if (result._tag === "Failure") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not start the update`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), resolve) ??
            gt`An unexpected error occurred.`,
        }),
      );
    }
    const upgraded = !downloading && result._tag === "Success" && result.value;
    // The accepted desktop upgrade may exit the renderer before the version changes.
    record(
      id,
      upgraded ? { target, phase: target.kind === "desktop" ? "upgrading" : "upgraded" } : null,
    );
  };

  const orderedGroups: ReadonlyArray<SoftwareUpdateGroup> = [...groups.values()].sort(
    (left, right) => Number(isLocalGroup(right)) - Number(isLocalGroup(left)),
  );
  function isLocalGroup(group: UpdateDevice) {
    return group.id === null || devices.get(group.id)?.hostedByThisApp === true;
  }
  const clearFinished = () => {
    for (const [id, entry] of liveActivity.current) {
      if (entry.phase === "upgraded") liveActivity.current.delete(id);
    }
    setActivity(new Map(liveActivity.current));
  };

  return {
    available: [...rows.values()].some((row) => row.status !== "upgraded"),
    groups: orderedGroups,
    machines,
    providers,
    clearFinished,
    run,
  };
}
