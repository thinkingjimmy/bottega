/**
 * [INPUT]: Scoped environment configuration, device service reports, and host editors.
 * [OUTPUT]: The Device Sources settings section, including source management actions.
 * [POS]: Builds the rows for DeviceSourcesTable on the Devices settings page.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import { useState, type ReactNode } from "react";
import { type M, mSource, msg, T, useGT, useMessages, plural, part } from "gt-react";
import type { MessageResolver } from "../../i18n/messages";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DeviceServiceState,
  EasDeviceHostConfig,
  SimlockDeviceHostConfig,
  SshDeviceHostConfig,
} from "@t3tools/contracts/device";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import { ChevronDownIcon, PlusIcon } from "lucide-react";

// bottega: Keep source presentation separate from environment settings writes.
import {
  DeviceSourcesTable,
  prepareDeviceSourcesTable,
  type SourceRow,
  type SourceStatus,
} from "../../bottega/settings/DeviceSourcesTable";
// bottega: Configure custom local Android AVD directory from the Local simulators Android column.
import {
  BottegaAndroidAvdDirectoryDialog,
  useLocalAndroidAvdDirectorySetting,
} from "../../bottega/device/BottegaAndroidAvdDirectoryDialog";
import { randomUUID } from "../../lib/utils";
import { deviceEnvironment } from "../../state/device";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { toastManager } from "../ui/toast";
import { incompleteListings } from "../device/DeviceSetup";
import { DeviceHostEditor } from "./DeviceHostEditor";
import {
  deviceHostRemoved,
  updateDeviceHosts,
  groupDeviceHosts,
  type DeviceHostGroup,
} from "./deviceHostsSettings.logic";
import { EasDeviceHostEditor } from "./EasDeviceHostEditor";
import {
  easDeviceHostRemoved,
  easSessionLimits,
  newEasDeviceHost,
  updateEasDeviceHosts,
} from "./easDeviceHostsSettings.logic";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsSection } from "./settingsLayout";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { SimlockDeviceHostEditor } from "./SimlockDeviceHostEditor";
import {
  newSimlockDeviceHost,
  planSimlockDeviceHostSave,
  simlockLeaseLimits,
  updateSimlockDeviceHosts,
  type SimlockTokenEntry,
} from "./simlockDeviceHostsSettings.logic";
import { useHostConnectionChecks } from "./useHostConnectionChecks";

const deviceHostStatesAtom = environmentAtomList("web-device-host-states", (environmentId) =>
  deviceEnvironment.state({ environmentId, input: {} }),
);

const failureMessage = (cause: Cause.Cause<unknown>, m: M) => {
  const error = Cause.squash(cause);
  return error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : String(error);
};

type Editing =
  | {
      readonly kind: "ssh";
      readonly host: SshDeviceHostConfig;
      readonly original: SshDeviceHostConfig | null;
      /** Limits the save to these environments, for a host that differs between them. */
      readonly only?: ReadonlySet<EnvironmentId>;
    }
  | {
      readonly kind: "eas";
      readonly host: EasDeviceHostConfig;
      readonly isNew: boolean;
      /** Where the editor checks the Expo account: an environment that holds the host. */
      readonly environmentId: EnvironmentId;
    }
  | { readonly kind: "simlock"; readonly host: SimlockDeviceHostConfig; readonly isNew: boolean };

/** What a configured host is doing on one environment, when it is not simply working. */
function hostStatus(
  state: DeviceServiceState | undefined,
  hostId: string,
  resolve: MessageResolver = mSource,
): SourceStatus | undefined {
  if (!state) return { tone: "pending", label: resolve(msg("Loading")) };
  const status = state.hostStatuses[hostId];
  switch (status?.status) {
    case "ready": {
      const incomplete = incompleteListings(status);
      if (incomplete.length === 0) return undefined;
      const label =
        incomplete.length > 1
          ? resolve(msg("Device list may be incomplete"))
          : incomplete[0] === "ios"
            ? resolve(msg("iOS list may be incomplete"))
            : resolve(msg("Android list may be incomplete"));
      return { tone: "warning", label, detail: status.detail };
    }
    case "installing":
    case "starting":
      return { tone: "pending", label: resolve(msg("Starting")), detail: status.detail };
    case "failed":
      return {
        tone: "error",
        label: resolve(msg({ context: "device host status" })`Failed`),
        detail: status.detail,
      };
    default:
      return undefined;
  }
}

const hostPlatforms = (state: DeviceServiceState | undefined, hostId: string) =>
  state?.hosts.find((host) => host.id === hostId)?.platforms;

/**
 * Every device source the selected environments can open, one row each. A source configured on
 * several environments is one row; how it stands on each lives in the row's breakdown.
 */
export function DeviceSourcesSettings(props: {
  readonly supportsEas: boolean;
  readonly supportsSimlock: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scope, environments, connectedEnvironments, environment: primary } = useSettingsScope();
  const projectScope = scope.kind === "project" || scope.kind === "checkout";
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const list = useAtomCommand(deviceEnvironment.list, { reportFailure: false });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const label = (environment: (typeof environments)[number]) =>
    settingsScopeEnvironmentLabel(environment, environments);
  const targets = environments.map((environment) => ({
    environmentId: environment.environmentId,
    label: label(environment),
    connected: environment.connection.phase === "connected",
  }));
  const { testConnection } = useHostConnectionChecks(targets);
  const ids = connectedEnvironments.map((environment) => environment.environmentId);
  const results = useAtomValue(deviceHostStatesAtom(environmentIdsKey(ids)));
  const members = connectedEnvironments.map((environment, index) => {
    const result = results[index];
    return {
      environmentId: environment.environmentId,
      label: label(environment),
      settings: environment.serverConfig?.settings,
      simlockLocked: isManagedSettingPath(
        environment.serverConfig?.managedPolicy,
        "simlockDeviceHosts",
      ),
      state: result ? Option.getOrUndefined(AsyncResult.value(result)) : undefined,
    };
  });
  // Environments with devices off are left out: the switch above already says so.
  const active = members.filter((member) => member.settings?.enableDeviceSupport);
  // Like every scoped setting, a change reaches the connected environments and skips the rest.
  const disabled = projectScope || busy || members.length === 0;

  /** Writes one settings patch per environment; reports the environments it could not change. */
  const write = async (
    patches: ReadonlyArray<{ environmentId: EnvironmentId; patch: ServerSettingsPatch }>,
    failedTitle: string,
  ) => {
    if (projectScope) return false;
    const name = (environmentId: EnvironmentId) =>
      members.find((member) => member.environmentId === environmentId)?.label ?? environmentId;
    const unwritable = patches.filter(
      (patch) => !readEnvironmentScope(patch.environmentId, AuthSettingsWriteScope),
    );
    if (unwritable.length > 0) {
      toastManager.add({
        type: "error",
        title: failedTitle,
        description: gt`This connection cannot change settings on ${{ environments: unwritable.map((patch) => name(patch.environmentId)).join(", ") }}.`,
      });
      return false;
    }
    setBusy(true);
    const outcomes = await Promise.all(
      patches.map((patch) =>
        update({ environmentId: patch.environmentId, input: { patch: patch.patch } }),
      ),
    );
    setBusy(false);
    const failed = patches.flatMap((patch, index) => {
      const outcome = outcomes[index];
      return outcome && outcome._tag === "Failure"
        ? [`${name(patch.environmentId)}: ${failureMessage(outcome.cause, m)}`]
        : [];
    });
    if (failed.length === 0) return true;
    toastManager.add({ type: "error", title: failedTitle, description: failed.join("\n") });
    return false;
  };

  const saveSsh = async (
    host: SshDeviceHostConfig,
    remove: boolean,
    original?: SshDeviceHostConfig,
    only?: ReadonlySet<EnvironmentId>,
  ) => {
    try {
      const saved = await write(
        members
          .filter((member) => !only || only.has(member.environmentId))
          .map((member) => ({
            environmentId: member.environmentId,
            patch: {
              deviceHosts: updateDeviceHosts(
                member.settings?.deviceHosts ?? [],
                host,
                remove,
                original,
              ),
            },
          })),
        remove ? gt`Device host not removed everywhere` : gt`Device host not saved everywhere`,
      );
      if (saved) setEditing(null);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Device host not saved`,
        description:
          error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : String(error),
      });
    }
  };

  const saveEas = async (
    host: EasDeviceHostConfig,
    remove: boolean,
    previous?: EasDeviceHostConfig,
  ) => {
    const keepToken = previous !== undefined && host.accessToken === previous.accessToken;
    const saved = await write(
      members.map((member) => ({
        environmentId: member.environmentId,
        patch: {
          easDeviceHosts: updateEasDeviceHosts(
            member.settings?.easDeviceHosts ?? [],
            host,
            remove,
            keepToken,
          ),
        },
      })),
      remove ? gt`Expo host not removed everywhere` : gt`Expo host not saved everywhere`,
    );
    if (saved) setEditing(null);
  };

  // A policy that locks the pools refuses any save, so those environments are left out of one.
  const simlockEnvironments = members
    .filter((member) => !member.simlockLocked)
    .map((member) => ({
      environmentId: member.environmentId,
      label: member.label,
      hosts: member.settings?.simlockDeviceHosts ?? [],
    }));
  const saveSimlock = async (
    host: SimlockDeviceHostConfig,
    tokens: ReadonlyMap<EnvironmentId, SimlockTokenEntry>,
  ) => {
    const plan = planSimlockDeviceHostSave(simlockEnvironments, host, tokens, m);
    if ("problem" in plan) return;
    const saved = await write(
      plan.patches.map((patch) => ({
        environmentId: patch.environmentId,
        patch: { simlockDeviceHosts: patch.hosts },
      })),
      gt`Simlock host not saved everywhere`,
    );
    if (saved) setEditing(null);
  };
  const removeSimlock = (host: SimlockDeviceHostConfig) =>
    void write(
      simlockEnvironments
        .filter((environment) => environment.hosts.some((candidate) => candidate.id === host.id))
        .map((environment) => ({
          environmentId: environment.environmentId,
          patch: { simlockDeviceHosts: updateSimlockDeviceHosts(environment.hosts, host, true) },
        })),
      gt`Simlock host not removed everywhere`,
    );

  const [testingHosts, setTestingHosts] = useState<ReadonlySet<string>>(new Set());
  const testSsh = async ({ host, members }: DeviceHostGroup) => {
    const check = testConnection(host);
    if (!check) return;
    // Every member's id, so the row that remains after an environment drops out stays pending.
    const ids = members.map((member) => member.host.id);
    setTestingHosts((current) => new Set([...current, ...ids]));
    const checked = await check.finally(() =>
      setTestingHosts((current) => {
        const next = new Set(current);
        for (const id of ids) next.delete(id);
        return next;
      }),
    );
    const failed = targets.filter((target) => checked[target.environmentId]?.status === "failed");
    toastManager.add({
      type: failed.length ? "error" : "success",
      title: failed.length
        ? gt`${plural({ count: failed.length }, { one: part`${{ host: host.label }}: ${{ count: failed.length }} of ${{ total: targets.length }} environments failed`, other: part`${{ host: host.label }}: ${{ count: failed.length }} of ${{ total: targets.length }} environments failed` })}`
        : gt`${{ host: host.label }}: connection checks passed`,
      description: failed.length
        ? failed
            .map((target) => {
              const result = checked[target.environmentId];
              return `${target.label}: ${result?.status === "failed" ? result.error : gt({ context: "connection check result" })`failed`}`;
            })
            .join("\n")
        : gt`Connected or already available locally on each selected environment.`,
    });
  };

  const retry = (environmentId: EnvironmentId, hostId: string) =>
    void list({ environmentId, input: { retryHostId: hostId } });

  // bottega: Wire per-machine local Android AVD directory row actions and single-machine dialog state.
  const localAndroidAvd = useLocalAndroidAvdDirectorySetting({
    connectedEnvironments,
    disabled,
    write,
  });

  // bottega: Pass the actions to the table so it owns their layout and labels.
  const rowActions = (onEdit: () => void, onRemove: () => void, extra?: ReactNode) => ({
    disabled,
    onEdit,
    onRemove,
    extra,
  });

  const rows: SourceRow[] = [];

  rows.push({
    key: "local",
    shared: false,
    title: gt`Local simulators`,
    description:
      members.length > 1
        ? gt`Simulators and emulators installed on each environment's own machine.`
        : gt`Simulators and emulators installed on this environment's machine.`,
    environments: active.map((member) => {
      const local = member.state?.hosts.find((host) => host.kind === "local");
      const status = local
        ? hostStatus(member.state, local.id, m)
        : hostStatus(member.state, "", m);
      return {
        environmentId: member.environmentId,
        label: member.label,
        added: true,
        platforms: local?.platforms,
        status:
          status?.tone === "error"
            ? {
                ...status,
                action: {
                  label: gt`Refresh`,
                  run: () => void list({ environmentId: member.environmentId, input: {} }),
                },
              }
            : status,
      };
    }),
  });

  const grouped = groupDeviceHosts(
    members.map((member) => ({
      environmentId: member.environmentId,
      label: member.label,
      hosts: member.settings?.deviceHosts ?? [],
    })),
  );
  const sshGroups =
    grouped ??
    // Hosts that cannot be matched across environments stay one row per environment.
    members.flatMap((member) =>
      (member.settings?.deviceHosts ?? []).map((host) => ({
        host,
        members: [{ environmentId: member.environmentId, label: member.label, host }],
      })),
    );
  for (const group of sshGroups) {
    const host = group.host;
    const holders = new Set(group.members.map((member) => member.environmentId));
    const testing = group.members.some((member) => testingHosts.has(member.host.id));
    rows.push({
      key: `ssh:${host.id}:${group.members.map((member) => member.environmentId).join(",")}`,
      shared: true,
      title: host.label,
      kind: "SSH",
      description: host.target,
      environments: active.map((member) => {
        const held = group.members.find(
          (candidate) => candidate.environmentId === member.environmentId,
        );
        if (!held)
          return { environmentId: member.environmentId, label: member.label, added: false };
        const status = testing
          ? ({ tone: "pending", label: gt`Testing connection` } as const)
          : hostStatus(member.state, held.host.id, m);
        return {
          environmentId: member.environmentId,
          label: member.label,
          added: true,
          platforms: hostPlatforms(member.state, held.host.id),
          status:
            status?.tone === "error" && member.state?.supportsHostRetry
              ? {
                  ...status,
                  label: gt`Can't connect`,
                  action: {
                    label: gt`Retry`,
                    run: () => retry(member.environmentId, held.host.id),
                  },
                }
              : status,
        };
      }),
      actions: rowActions(
        () =>
          setEditing({ kind: "ssh", host, original: host, ...(grouped ? {} : { only: holders }) }),
        () => void saveSsh(host, true, undefined, holders),
        <MenuItem onClick={() => void testSsh(group)}>
          <T>Test connection</T>
        </MenuItem>,
      ),
    });
  }

  if (props.supportsEas) {
    const easHosts = new Map<string, EasDeviceHostConfig>();
    for (const member of members)
      for (const host of member.settings?.easDeviceHosts ?? [])
        if (!easHosts.has(host.id)) easHosts.set(host.id, host);
    for (const host of easHosts.values()) {
      const holders = members.filter((member) =>
        (member.settings?.easDeviceHosts ?? []).some((candidate) => candidate.id === host.id),
      );
      const [firstHolder] = holders;
      if (!firstHolder) continue;
      const checkOn = (
        holders.find((member) => member.environmentId === primary?.environmentId) ?? firstHolder
      ).environmentId;
      rows.push({
        key: `eas:${host.id}`,
        shared: true,
        title: host.label,
        description: easSessionLimits(host, m),
        environments: active.map((member) => {
          const added = (member.settings?.easDeviceHosts ?? []).some(
            (candidate) => candidate.id === host.id,
          );
          return {
            environmentId: member.environmentId,
            label: member.label,
            added,
            ...(added
              ? {
                  status: hostStatus(member.state, host.id, m),
                  platforms: hostPlatforms(member.state, host.id),
                }
              : {}),
          };
        }),
        actions: rowActions(
          () => setEditing({ kind: "eas", host, isNew: false, environmentId: checkOn }),
          () => void saveEas(host, true),
        ),
      });
    }
  }

  if (props.supportsSimlock) {
    const simlockHosts = new Map<string, SimlockDeviceHostConfig>();
    for (const member of members)
      for (const host of member.settings?.simlockDeviceHosts ?? [])
        if (!simlockHosts.has(host.id)) simlockHosts.set(host.id, host);
    for (const host of simlockHosts.values()) {
      const edit = () => setEditing({ kind: "simlock", host, isNew: false });
      const editable = simlockEnvironments.some(({ hosts }) =>
        hosts.some((candidate) => candidate.id === host.id),
      );
      rows.push({
        key: `simlock:${host.id}`,
        shared: true,
        title: host.label,
        kind: "Simlock",
        description: `${host.gatewayUrl.replace(/^https?:\/\//, "")} · ${simlockLeaseLimits(host, m)}`,
        environments: active.map((member) => {
          const held = (member.settings?.simlockDeviceHosts ?? []).find(
            (candidate) => candidate.id === host.id,
          );
          if (!held)
            return { environmentId: member.environmentId, label: member.label, added: false };
          return {
            environmentId: member.environmentId,
            label: member.label,
            added: true,
            platforms: hostPlatforms(member.state, host.id),
            // A blank token can still resolve to the machine's own, so the host's answer decides.
            status: hostStatus(member.state, host.id, m),
          };
        }),
        ...(editable ? { actions: rowActions(edit, () => removeSimlock(host)) } : {}),
      });
    }
  }

  const addMenu = (
    <Menu>
      <MenuTrigger
        render={<Button size="sm" variant="outline" disabled={disabled || editing !== null} />}
      >
        <PlusIcon className="size-3.5" /> <T>Add source</T>
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem
          onClick={() =>
            setEditing({
              kind: "ssh",
              host: { kind: "ssh", id: randomUUID(), label: "", target: "" },
              original: null,
            })
          }
        >
          <T>Machine over SSH</T>
        </MenuItem>
        {props.supportsEas ? (
          <MenuItem
            onClick={() =>
              primary &&
              setEditing({
                kind: "eas",
                host: newEasDeviceHost(randomUUID(), m),
                isNew: true,
                environmentId: primary.environmentId,
              })
            }
          >
            <T>Expo Simulators</T>
          </MenuItem>
        ) : null}
        {props.supportsSimlock && simlockEnvironments.length > 0 ? (
          <MenuItem
            onClick={() =>
              setEditing({ kind: "simlock", host: newSimlockDeviceHost(randomUUID()), isNew: true })
            }
          >
            <T>Simlock pool</T>
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );

  return (
    <SettingsSection id="device-sources" title={gt`Device sources`} headerAction={addMenu}>
      {projectScope ? (
        <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          <T>Environment-wide setting. Select All projects to change it.</T>
        </p>
      ) : null}
      {/* bottega: Expand local simulators per connected machine and show the Environment column in multi-environment scope. */}
      <DeviceSourcesTable
        {...prepareDeviceSourcesTable(
          {
            rows,
            environments,
            connectedEnvironments,
            rowPropsFor: localAndroidAvd.rowPropsFor,
          },
          gt,
        )}
      />
      {/* bottega: Local Android AVD directory picker dialog opened from the Android column. */}
      <BottegaAndroidAvdDirectoryDialog {...localAndroidAvd.dialogProps} busy={busy} />
      {editing?.kind === "ssh" ? (
        <DeviceHostEditor
          key={editing.host.id}
          host={editing.host}
          isNew={editing.original === null}
          removed={
            editing.original !== null &&
            deviceHostRemoved(
              members.flatMap((member) =>
                member.settings && (!editing.only || editing.only.has(member.environmentId))
                  ? [member.settings.deviceHosts ?? []]
                  : [],
              ),
              editing.original,
            )
          }
          targets={targets}
          busy={busy}
          onSave={(host) => void saveSsh(host, false, editing.original ?? undefined, editing.only)}
          onClose={() => setEditing(null)}
        />
      ) : editing?.kind === "eas" ? (
        <EasDeviceHostEditor
          key={editing.host.id}
          environmentId={editing.environmentId}
          host={editing.host}
          isNew={editing.isNew}
          removed={
            !editing.isNew &&
            easDeviceHostRemoved(
              members.flatMap((member) =>
                member.settings ? [member.settings.easDeviceHosts ?? []] : [],
              ),
              editing.host.id,
            )
          }
          busy={busy}
          onSave={(host) => void saveEas(host, false, editing.isNew ? undefined : editing.host)}
          onClose={() => setEditing(null)}
        />
      ) : editing?.kind === "simlock" ? (
        <SimlockDeviceHostEditor
          key={editing.host.id}
          host={editing.host}
          isNew={editing.isNew}
          environments={simlockEnvironments}
          busy={busy}
          onSave={(host, tokens) => void saveSimlock(host, tokens)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </SettingsSection>
  );
}
