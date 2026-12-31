/**
 * [INPUT]: Desktop updater state, active batch run, connected environments, per-environment providers, recent update outcomes, and dismissal state.
 * [OUTPUT]: Unified Option C update anchor glyph, Auto-Peek candidate, L1 hover preview data, and L2 per-device hub model.
 * [POS]: Pure state derivation for the unified sidebar and top-bar update notification experience.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ServerUpdateState } from "@t3tools/client-runtime/state/server";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { mSource, msg, part, plural } from "gt-react";

import {
  getProviderRestartNotice,
  isProviderUpdateActive,
} from "@t3tools/client-runtime/provider-update";
import {
  getDesktopUpdateDownloadedVersion,
  manualUpdateGuidance,
  type DesktopUpdateButtonAction,
} from "~/components/desktopUpdate.logic";
import type { ServerUpdateTarget } from "~/components/ServerUpdateAction";
import {
  formatUpdateElapsed,
  RUN_STATUS_LABELS,
  type UpdateEverythingRun,
  type UpdateRunLocalState,
  type UpdateRunMachineView,
} from "~/components/sidebar/updateEverything.logic";
import type { MessageResolver } from "~/i18n/messages";
import {
  hasActionableDesktopError,
  type RecentBatchUpdateSuccess,
  type RecentServerUpdateOutcome,
} from "./sidebarUpdateSurface";
import type { SoftwareUpdateGroup } from "./useSoftwareUpdates";

export const UNIFIED_UPDATE_SLOW_AFTER_MS = 3 * 60 * 1000;
export const UNIFIED_SUCCESS_VISIBLE_MS = 3_000;

export type UnifiedUpdateGlyph =
  | "idle"
  | "checking"
  | "available"
  | "manual"
  | "everything"
  | "downloaded"
  | "downloading"
  | "updating"
  | "slow"
  | "unchanged"
  | "failed"
  | "success"
  | "countdown";

export type UnifiedRetryAction =
  | { readonly kind: "desktop-download" }
  | { readonly kind: "desktop-install"; readonly version: string }
  | { readonly kind: "batch-server"; readonly environmentId: EnvironmentId }
  | { readonly kind: "server"; readonly target: ServerUpdateTarget }
  | {
      readonly kind: "provider";
      readonly environmentId: EnvironmentId;
      readonly instanceId: ProviderInstanceId;
      readonly driver: ProviderDriverKind;
    };

export interface ProviderSettingsTarget {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
}

export interface ManualDesktopUpdateNotice {
  readonly version: string;
  readonly channel: DesktopUpdateState["channel"];
}

export type UnifiedHubItemStatus =
  | "countdown"
  | "restarting"
  | "downloading"
  | "updating"
  | "slow"
  | "waiting"
  | "ready"
  | "manual"
  | "failed"
  | "unchanged"
  | "succeeded";

export interface UnifiedHubItem {
  readonly id: string;
  readonly dismissKey: string | null;
  readonly batchEnvironmentId: EnvironmentId | null;
  readonly kind: "desktop" | "server" | "provider";
  readonly name: string;
  readonly versionLabel: string | null;
  readonly status: UnifiedHubItemStatus;
  readonly statusText: string;
  readonly detailText: string | null;
  readonly progressPercent: number | null;
  readonly elapsedLabel: string | null;
  readonly retryAction: UnifiedRetryAction | null;
  readonly canDismiss: boolean;
  readonly canPostponeRestart: boolean;
  readonly canRestartNow: boolean;
  readonly providerTarget: ProviderSettingsTarget | null;
  readonly manualUpdate?: ManualDesktopUpdateNotice | null;
}

export interface UnifiedHubDeviceGroup {
  readonly id: EnvironmentId | null;
  readonly label: string;
  readonly isLocal: boolean;
  readonly items: ReadonlyArray<UnifiedHubItem>;
}

export type UnifiedPeekCandidate =
  | {
      readonly key: string;
      readonly itemKeys: ReadonlyArray<string>;
      readonly kind: "countdown";
      readonly seconds: number;
      readonly progressRatio: number;
      readonly version: string | null;
    }
  | {
      readonly key: string;
      readonly itemKeys: ReadonlyArray<string>;
      readonly kind: "failed";
      readonly title: string;
      readonly summary: string;
      readonly failureCount: number;
      readonly retryActions: ReadonlyArray<UnifiedRetryAction>;
      readonly dismissKeys: ReadonlyArray<string>;
      readonly batchEnvironmentIds: ReadonlyArray<EnvironmentId>;
      readonly serverOutcomeIds: ReadonlyArray<string>;
    }
  | {
      readonly key: string;
      readonly itemKeys: ReadonlyArray<string>;
      readonly kind: "unchanged";
      readonly title: string;
      readonly summary: string;
      readonly dismissKeys: ReadonlyArray<string>;
      readonly providerTarget: ProviderSettingsTarget | null;
    };

export type UnifiedHoverPreview =
  | {
      readonly kind: "release-notes";
      readonly extraUpdatesLabel: string | null;
    }
  | {
      readonly kind: "status";
      readonly rows: ReadonlyArray<{
        readonly id: string;
        readonly label: string;
        readonly statusText: string;
        readonly tone: "default" | "slow" | "failed" | "unchanged";
        readonly progressPercent: number | null;
      }>;
      readonly hint: string;
    }
  | {
      readonly kind: "success";
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: "tooltip";
      readonly label: string;
      readonly subtitle: string | null;
    };

export interface UnifiedUpdateMachineInput {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly hostedByThisApp: boolean;
  readonly connected: boolean;
  readonly updateState: ServerUpdateState;
}

export interface DeriveUnifiedUpdateModelInput {
  readonly desktopState: DesktopUpdateState | null;
  readonly desktopAction: DesktopUpdateButtonAction;
  readonly manualUpdate?: ManualDesktopUpdateNotice | null;
  readonly isChecking: boolean;
  readonly showCheckIcon: boolean;
  readonly run: UpdateEverythingRun | null;
  readonly runMachines: ReadonlyArray<UpdateRunMachineView>;
  readonly runLocal: UpdateRunLocalState;
  readonly machines: ReadonlyArray<UnifiedUpdateMachineInput>;
  readonly providersByEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<ServerProvider>>;
  readonly availableUpdates: {
    readonly hasUpdates: boolean;
    readonly groups: ReadonlyArray<SoftwareUpdateGroup>;
  };
  readonly retryableProviderKeys: ReadonlySet<string>;
  readonly updatingProviderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly recentServerOutcomes: ReadonlyArray<RecentServerUpdateOutcome>;
  readonly recentBatchSuccess: RecentBatchUpdateSuccess | null;
  readonly providerVisibleAfterByEnv: ReadonlyMap<EnvironmentId, string>;
  readonly dismissedKeys: ReadonlySet<string>;
  readonly now: number;
  readonly countdownDurationMs: number;
  readonly resolve?: MessageResolver;
}

export interface UnifiedUpdateAnchorModel {
  readonly glyph: UnifiedUpdateGlyph;
  /** Determinate 0..1 ring progress when applicable; null uses an indeterminate spin arc for updating/slow. */
  readonly progressRatio: number | null;
  readonly countdownSeconds: number | null;
  readonly failureCount: number;
  readonly ariaLabel: string;
  readonly hasVisibleStatus: boolean;
  /** True when clicking the anchor opens the L2 Unified Hub instead of SoftwareUpdatesDialog / manual check. */
  readonly hasInteractiveHub: boolean;
  readonly hasSlowActivity: boolean;
  readonly hasActiveWork: boolean;
  readonly peekCandidate: UnifiedPeekCandidate | null;
  readonly hoverPreview: UnifiedHoverPreview;
  readonly hubSummary: string | null;
  readonly deviceGroups: ReadonlyArray<UnifiedHubDeviceGroup>;
  readonly retryAllActions: ReadonlyArray<UnifiedRetryAction>;
  readonly successAutoClearKeys: ReadonlyArray<string>;
  readonly successServerOutcomeIds: ReadonlyArray<string>;
  readonly hasBatchSuccessToClear: boolean;
}

export function providerRetryKey(
  environmentId: EnvironmentId,
  instanceId: ProviderInstanceId,
): string {
  return `${environmentId}\0${instanceId}`;
}

export function latestProviderCheckedAt(
  providers: ReadonlyArray<Pick<ServerProvider, "checkedAt">>,
): string | undefined {
  return providers.reduce<string | undefined>(
    (latest, provider) =>
      latest === undefined || provider.checkedAt > latest ? provider.checkedAt : latest,
    undefined,
  );
}

export function hasRemainingProviderFailureOnDevice(
  providers: ReadonlyArray<ServerProvider>,
  visibleAfterIso: string | undefined,
  succeededInstanceIds: ReadonlySet<ProviderInstanceId>,
): boolean {
  return providers.some((provider) => {
    if (succeededInstanceIds.has(provider.instanceId)) return false;
    const status = provider.updateState?.status;
    if (status !== "failed" && status !== "unchanged") return false;
    const finishedAt = provider.updateState?.finishedAt ?? null;
    if (visibleAfterIso !== undefined && (finishedAt === null || finishedAt < visibleAfterIso)) {
      return false;
    }
    return true;
  });
}

function formatVersion(value: string): string {
  return value.startsWith("v") ? value : `v${value}`;
}

function providerName(driver: ProviderDriverKind): string {
  return PROVIDER_DISPLAY_NAMES[driver] ?? driver;
}

function dedupeActiveProviders(providers: ReadonlyArray<ServerProvider>): ServerProvider[] {
  const byDriver = new Map<ProviderDriverKind, ServerProvider>();
  for (const provider of providers) {
    if (!isProviderUpdateActive(provider)) continue;
    const current = byDriver.get(provider.driver);
    if (!current) {
      byDriver.set(provider.driver, provider);
      continue;
    }
    const currentStarted = current.updateState?.startedAt ?? "";
    const nextStarted = provider.updateState?.startedAt ?? "";
    if (nextStarted >= currentStarted) byDriver.set(provider.driver, provider);
  }
  return [...byDriver.values()];
}

function latestTerminalProviders(
  providers: ReadonlyArray<ServerProvider>,
  visibleAfterIso: string | undefined,
): ServerProvider[] {
  const byDriver = new Map<ProviderDriverKind, ServerProvider>();
  for (const provider of providers) {
    const status = provider.updateState?.status;
    if (status !== "failed" && status !== "unchanged" && status !== "succeeded") continue;
    const finishedAt = provider.updateState?.finishedAt ?? null;
    if (visibleAfterIso !== undefined && (finishedAt === null || finishedAt < visibleAfterIso)) {
      continue;
    }
    const current = byDriver.get(provider.driver);
    const currentFinishedAt = current?.updateState?.finishedAt ?? "";
    if (!current || (finishedAt ?? "") >= currentFinishedAt) {
      byDriver.set(provider.driver, provider);
    }
  }
  return [...byDriver.values()];
}

function providerTerminalDismissKey(
  environmentId: EnvironmentId,
  provider: ServerProvider,
): string {
  return `provider:${environmentId}:${provider.updateState?.status ?? "unknown"}:${provider.driver}:${provider.updateState?.finishedAt ?? "pending"}:${provider.updateState?.message ?? ""}`;
}

function desktopErrorDismissKey(state: DesktopUpdateState): string {
  const version = getDesktopUpdateDownloadedVersion(state) ?? state.currentVersion;
  return `desktop:error:${state.errorContext ?? "general"}:${version}:${state.message ?? ""}`;
}

function formatNameList(names: ReadonlyArray<string>, resolve: MessageResolver): string {
  if (names.length <= 1) return names.join("");
  if (names.length === 2) {
    return resolve(msg`${{ first: names[0] }} and ${{ second: names[1] }}`);
  }
  return resolve(msg`${{ items: names.slice(0, -1).join(", ") }}, and ${{ last: names.at(-1) }}`);
}

function buildExtraAvailableUpdatesLabel(
  groups: ReadonlyArray<SoftwareUpdateGroup>,
  resolve: MessageResolver,
): string | null {
  const extraProviders: string[] = [];
  let extraServers = 0;
  for (const group of groups) {
    for (const row of group.rows) {
      if (row.kind === "desktop") continue;
      if (row.kind === "provider") {
        if (!extraProviders.includes(row.name)) extraProviders.push(row.name);
      } else {
        extraServers += 1;
      }
    }
  }
  if (extraProviders.length === 0 && extraServers === 0) return null;
  if (extraProviders.length > 0 && extraServers === 0) {
    const names = extraProviders.slice(0, 3).join(", ");
    return resolve(
      msg`${plural(
        { count: extraProviders.length },
        {
          one: part`Also ${{ count: extraProviders.length }} provider update: ${{ names }}`,
          other: part`Also ${{ count: extraProviders.length }} provider updates: ${{ names }}`,
        },
      )}`,
    );
  }
  if (extraServers > 0 && extraProviders.length === 0) {
    return resolve(
      msg`${plural(
        { count: extraServers },
        {
          one: part`Also ${{ count: extraServers }} server update`,
          other: part`Also ${{ count: extraServers }} server updates`,
        },
      )}`,
    );
  }
  const total = extraProviders.length + extraServers;
  return resolve(
    msg`${plural(
      { count: total },
      {
        one: part`Also ${{ count: total }} more update available`,
        other: part`Also ${{ count: total }} more updates available`,
      },
    )}`,
  );
}

function buildAvailableTooltipSubtitle(
  groups: ReadonlyArray<SoftwareUpdateGroup>,
  resolve: MessageResolver,
): string | null {
  const names: string[] = [];
  for (const group of groups) {
    for (const row of group.rows) {
      const label =
        row.kind === "provider" ? row.name : row.kind === "desktop" ? BOTTEGA_NAME : group.label;
      if (!names.includes(label)) names.push(label);
    }
  }
  if (names.length === 0) return null;
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  const list = formatNameList(shown, resolve);
  return rest > 0 ? resolve(msg`${{ list }} +${{ count: rest }} more`) : list;
}

export function deriveUnifiedUpdateModel(
  input: DeriveUnifiedUpdateModelInput,
): UnifiedUpdateAnchorModel {
  const resolve = input.resolve ?? mSource;
  const {
    desktopState,
    desktopAction,
    manualUpdate = null,
    isChecking,
    showCheckIcon,
    run,
    runMachines,
    runLocal,
    machines,
    providersByEnvironment,
    availableUpdates,
    retryableProviderKeys,
    updatingProviderEnvironmentIds,
    recentServerOutcomes,
    recentBatchSuccess,
    providerVisibleAfterByEnv,
    dismissedKeys,
    now,
    countdownDurationMs,
  } = input;

  const machineById = new Map(machines.map((machine) => [machine.environmentId, machine]));
  const localMachine = machines.find((machine) => machine.hostedByThisApp) ?? null;

  const deviceLabelFor = (environmentId: EnvironmentId | null, fallbackLabel?: string): string => {
    if (environmentId === null) return resolve(msg("On this computer"));
    const machine = machineById.get(environmentId);
    const label = machine?.label ?? fallbackLabel ?? String(environmentId);
    return machine?.hostedByThisApp ? resolve(msg`This computer · ${{ machine: label }}`) : label;
  };

  const groupsMap = new Map<
    EnvironmentId | null,
    { id: EnvironmentId | null; label: string; isLocal: boolean; items: UnifiedHubItem[] }
  >();
  const ensureGroup = (environmentId: EnvironmentId | null, fallbackLabel?: string) => {
    const existing = groupsMap.get(environmentId);
    if (existing) return existing;
    const isLocal =
      environmentId === null || machineById.get(environmentId)?.hostedByThisApp === true;
    const group = {
      id: environmentId,
      label: deviceLabelFor(environmentId, fallbackLabel),
      isLocal,
      items: [] as UnifiedHubItem[],
    };
    groupsMap.set(environmentId, group);
    return group;
  };

  // 1. Desktop App item
  const desktopVersion = desktopState ? getDesktopUpdateDownloadedVersion(desktopState) : null;
  const countdownSeconds =
    run?.phase === "countdown" && run.restartAt !== null
      ? Math.max(0, Math.ceil((run.restartAt - now) / 1000))
      : null;
  const countdownRatio =
    run?.phase === "countdown" && run.restartAt !== null
      ? Math.min(1, Math.max(0, (run.restartAt - now) / Math.max(1_000, countdownDurationMs)))
      : null;

  const isDesktopDownloading =
    desktopState?.status === "downloading" || runLocal?.status === "downloading";
  const desktopDownloadPercent =
    desktopState?.status === "downloading"
      ? desktopState.downloadPercent
      : runLocal?.status === "downloading"
        ? runLocal.percent
        : null;

  const desktopErrorKey = hasActionableDesktopError(desktopState)
    ? desktopErrorDismissKey(desktopState)
    : null;
  const hasDesktopError =
    desktopErrorKey !== null && !dismissedKeys.has(desktopErrorKey) && !isDesktopDownloading;

  const desktopGroupId = localMachine?.environmentId ?? null;
  if (countdownSeconds !== null) {
    ensureGroup(desktopGroupId).items.push({
      id: "desktop:countdown",
      dismissKey: null,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: run?.localVersion ?? desktopVersion,
      status: "countdown",
      statusText: resolve(msg`Restarts in ${{ seconds: countdownSeconds }}s`),
      detailText: null,
      progressPercent: countdownRatio !== null ? Math.round(countdownRatio * 100) : null,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: false,
      canPostponeRestart: true,
      canRestartNow: true,
      providerTarget: null,
    });
  } else if (run?.phase === "installing") {
    ensureGroup(desktopGroupId).items.push({
      id: "desktop:installing",
      dismissKey: null,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: run.localVersion ?? desktopVersion,
      status: "restarting",
      statusText: resolve(msg("Restarting…")),
      detailText: null,
      progressPercent: null,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: false,
      canPostponeRestart: false,
      canRestartNow: false,
      providerTarget: null,
    });
  } else if (isDesktopDownloading) {
    ensureGroup(desktopGroupId).items.push({
      id: "desktop:downloading",
      dismissKey: null,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: desktopVersion ?? run?.localVersion ?? null,
      status: "downloading",
      statusText:
        desktopDownloadPercent === null
          ? resolve(msg("Downloading…"))
          : resolve(msg`Downloading ${{ percent: Math.floor(desktopDownloadPercent) }}%`),
      detailText: null,
      progressPercent: desktopDownloadPercent,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: false,
      canPostponeRestart: false,
      canRestartNow: false,
      providerTarget: null,
    });
  } else if (hasDesktopError && desktopState) {
    const retryAction: UnifiedRetryAction | null =
      desktopState.errorContext === "install" && desktopVersion !== null
        ? { kind: "desktop-install", version: desktopVersion }
        : desktopState.errorContext === "download" || desktopAction === "download"
          ? { kind: "desktop-download" }
          : null;
    ensureGroup(desktopGroupId).items.push({
      id: desktopErrorKey,
      dismissKey: desktopErrorKey,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: desktopVersion,
      status: "failed",
      statusText:
        desktopState.errorContext === "install"
          ? resolve(msg("Install failed"))
          : resolve(msg("Download failed")),
      detailText:
        desktopState.message?.trim() ||
        (desktopState.errorContext === "install"
          ? resolve(msg("Could not install the update. Try restarting again."))
          : resolve(msg("Could not download the update. Check your connection and retry."))),
      progressPercent: null,
      elapsedLabel: null,
      retryAction,
      canDismiss: true,
      canPostponeRestart: false,
      canRestartNow: false,
      providerTarget: null,
    });
  } else if (run !== null && run.localVersion !== null) {
    ensureGroup(desktopGroupId).items.push({
      id: "desktop:waiting",
      dismissKey: null,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: run.localVersion,
      status: "waiting",
      statusText: resolve(msg("Restarts after the servers")),
      detailText: null,
      progressPercent: null,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: false,
      canPostponeRestart: false,
      canRestartNow: false,
      providerTarget: null,
    });
  } else if (run !== null && desktopAction === "install" && desktopVersion !== null) {
    ensureGroup(desktopGroupId).items.push({
      id: "desktop:ready",
      dismissKey: null,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: desktopVersion,
      status: "ready",
      statusText: resolve(msg("Ready to restart")),
      detailText: null,
      progressPercent: null,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: false,
      canPostponeRestart: false,
      canRestartNow: true,
      providerTarget: null,
    });
  } else if (manualUpdate !== null) {
    ensureGroup(desktopGroupId).items.push({
      id: `desktop:manual:${manualUpdate.version}`,
      dismissKey: `desktop:manual:${manualUpdate.version}`,
      batchEnvironmentId: null,
      kind: "desktop",
      name: resolve(msg("Bottega desktop")),
      versionLabel: manualUpdate.version,
      status: "manual",
      statusText: resolve(msg`Update ${{ version: manualUpdate.version }} available`),
      detailText: resolve(manualUpdateGuidance),
      progressPercent: null,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: true,
      canPostponeRestart: false,
      canRestartNow: false,
      providerTarget: null,
      manualUpdate,
    });
  }

  // 2. Active batch run machines (servers & batch provider machines)
  const batchServerEnvIds = new Set<EnvironmentId>();
  const failedBatchEnvironmentIds: EnvironmentId[] = [];
  let batchDoneCount = 0;
  const batchTotalCount = runMachines.length;
  for (const view of runMachines) {
    const { machine, status, restoredRetry } = view;
    batchServerEnvIds.add(machine.environmentId);
    if (status === "done") batchDoneCount += 1;
    const isRunning = status !== "done" && status !== "failed" && status !== "waiting";
    const elapsedMs = now - machine.startedAt;
    const isSlow = isRunning && elapsedMs >= UNIFIED_UPDATE_SLOW_AFTER_MS;
    const elapsedLabel = isRunning ? formatUpdateElapsed(elapsedMs, resolve) : null;

    if (status === "failed") {
      failedBatchEnvironmentIds.push(machine.environmentId);
      const canRetryBatchMachine =
        !run?.trackSwitch &&
        (machine.server !== null || restoredRetry !== null) &&
        !updatingProviderEnvironmentIds.has(machine.environmentId);
      ensureGroup(machine.environmentId, machine.label).items.push({
        id: `batch-machine:${machine.environmentId}:${machine.failure ?? "failed"}`,
        dismissKey: null,
        batchEnvironmentId: machine.environmentId,
        kind: "server",
        name: resolve(msg("Bottega server")),
        versionLabel: machine.server?.targetVersion ?? machine.handedOffVersion,
        status: "failed",
        statusText: resolve(msg("Update failed")),
        detailText: machine.failure ?? resolve(msg("Server update failed.")),
        progressPercent: null,
        elapsedLabel: null,
        retryAction: canRetryBatchMachine
          ? { kind: "batch-server", environmentId: machine.environmentId }
          : null,
        canDismiss: true,
        canPostponeRestart: false,
        canRestartNow: false,
        providerTarget: null,
      });
    } else if (status !== "done") {
      ensureGroup(machine.environmentId, machine.label).items.push({
        id: `batch-machine:${machine.environmentId}`,
        dismissKey: null,
        batchEnvironmentId: null,
        kind: "server",
        name:
          machine.server !== null || machine.handedOffVersion !== null
            ? resolve(msg("Bottega server"))
            : resolve(msg("Providers")),
        versionLabel: machine.server?.targetVersion ?? machine.handedOffVersion,
        status: isSlow
          ? "slow"
          : status === "restarting"
            ? "restarting"
            : status === "downloading"
              ? "downloading"
              : status === "waiting"
                ? "waiting"
                : "updating",
        statusText: isSlow
          ? resolve(msg`Slow · ${{ elapsed: elapsedLabel ?? "" }}`)
          : elapsedLabel
            ? `${resolve(RUN_STATUS_LABELS[status])} · ${elapsedLabel}`
            : resolve(RUN_STATUS_LABELS[status]),
        detailText: null,
        progressPercent: null,
        elapsedLabel,
        retryAction: null,
        canDismiss: false,
        canPostponeRestart: false,
        canRestartNow: false,
        providerTarget: null,
      });
    }
  }

  // 3. Standalone running servers (started individually from SoftwareUpdatesDialog)
  for (const machine of machines) {
    if (batchServerEnvIds.has(machine.environmentId)) continue;
    if (machine.updateState.status !== "running") continue;
    const isResuming = machine.updateState.stage === "resuming";
    ensureGroup(machine.environmentId, machine.label).items.push({
      id: `server-running:${machine.environmentId}`,
      dismissKey: null,
      batchEnvironmentId: null,
      kind: "server",
      name: resolve(msg("Bottega server")),
      versionLabel: machine.updateState.targetVersion,
      status: isResuming ? "restarting" : "downloading",
      statusText: isResuming ? resolve(msg("Restarting…")) : resolve(msg("Downloading…")),
      detailText: null,
      progressPercent: null,
      elapsedLabel: null,
      retryAction: null,
      canDismiss: false,
      canPostponeRestart: false,
      canRestartNow: false,
      providerTarget: null,
    });
  }

  // 4. Recent standalone server outcomes (failed or brief 3s succeeded)
  const activeStandaloneServerIds = new Set(
    machines
      .filter((machine) => machine.updateState.status === "running")
      .map((machine) => machine.environmentId),
  );
  const recentServerSuccesses: RecentServerUpdateOutcome[] = [];
  const failedServerOutcomeIds: string[] = [];

  for (const outcome of recentServerOutcomes) {
    if (dismissedKeys.has(outcome.id)) continue;
    if (
      batchServerEnvIds.has(outcome.environmentId) ||
      activeStandaloneServerIds.has(outcome.environmentId)
    ) {
      continue;
    }
    if (outcome.status === "failed") {
      failedServerOutcomeIds.push(outcome.id);
      const blockedByProviderUpdate =
        run !== null || updatingProviderEnvironmentIds.has(outcome.environmentId);
      ensureGroup(outcome.environmentId, outcome.serverLabel).items.push({
        id: outcome.id,
        dismissKey: outcome.id,
        batchEnvironmentId: null,
        kind: "server",
        name: resolve(msg("Bottega server")),
        versionLabel: outcome.targetVersion,
        status: "failed",
        statusText: resolve(msg("Update failed")),
        detailText: outcome.message,
        progressPercent: null,
        elapsedLabel: null,
        retryAction: blockedByProviderUpdate ? null : { kind: "server", target: outcome.target },
        canDismiss: true,
        canPostponeRestart: false,
        canRestartNow: false,
        providerTarget: null,
      });
    } else if (outcome.status === "succeeded") {
      recentServerSuccesses.push(outcome);
    }
  }

  // 5. Local & Remote Providers (across ALL connected environments)
  const serverConflictEnvIds = new Set<EnvironmentId>(activeStandaloneServerIds);
  for (const view of runMachines) {
    if (view.status !== "done" && view.status !== "failed") {
      serverConflictEnvIds.add(view.machine.environmentId);
    }
  }
  if (run !== null && (run.phase === "countdown" || run.phase === "installing")) {
    for (const machine of machines) {
      if (machine.hostedByThisApp) serverConflictEnvIds.add(machine.environmentId);
    }
  }

  const providerSuccessEntries: Array<{
    readonly environmentId: EnvironmentId;
    readonly machineLabel: string;
    readonly provider: ServerProvider;
    readonly dismissKey: string;
  }> = [];

  const envEntries: Array<{
    environmentId: EnvironmentId;
    providers: ReadonlyArray<ServerProvider>;
  }> = [];
  for (const [environmentId, providers] of providersByEnvironment) {
    const machine = machineById.get(environmentId);
    if (machine && !machine.connected) continue;
    envEntries.push({ environmentId, providers });
  }

  for (const { environmentId, providers } of envEntries) {
    const activeProviders = dedupeActiveProviders(providers);
    const activeDrivers = new Set(activeProviders.map((provider) => provider.driver));

    for (const provider of activeProviders) {
      const startedAtMs = provider.updateState?.startedAt
        ? Date.parse(provider.updateState.startedAt)
        : Number.NaN;
      const elapsedMs = Number.isFinite(startedAtMs) ? Math.max(0, now - startedAtMs) : 0;
      const isSlow = Number.isFinite(startedAtMs) && elapsedMs >= UNIFIED_UPDATE_SLOW_AFTER_MS;
      const elapsedLabel = isSlow ? formatUpdateElapsed(elapsedMs, resolve) : null;
      const targetVersion = provider.versionAdvisory?.latestVersion ?? null;
      ensureGroup(environmentId).items.push({
        id: `provider-active:${environmentId}:${provider.driver}`,
        dismissKey: null,
        batchEnvironmentId: null,
        kind: "provider",
        name: providerName(provider.driver),
        versionLabel: targetVersion ? formatVersion(targetVersion) : null,
        status: isSlow ? "slow" : "updating",
        statusText: isSlow
          ? resolve(msg`Slow · ${{ elapsed: elapsedLabel ?? "" }}`)
          : resolve(msg("Updating…")),
        detailText: null,
        progressPercent: null,
        elapsedLabel,
        retryAction: null,
        canDismiss: false,
        canPostponeRestart: false,
        canRestartNow: false,
        providerTarget: null,
      });
    }

    const terminalProviders = latestTerminalProviders(
      providers,
      providerVisibleAfterByEnv.get(environmentId),
    ).filter((provider) => {
      if (activeDrivers.has(provider.driver)) return false;
      const key = providerTerminalDismissKey(environmentId, provider);
      return !dismissedKeys.has(key);
    });

    for (const provider of terminalProviders) {
      const dismissKey = providerTerminalDismissKey(environmentId, provider);
      const status = provider.updateState?.status;
      if (status === "failed") {
        const targetVersion = provider.versionAdvisory?.latestVersion ?? null;
        // Strictly trust the scoped command's eligible targets and block retries while a
        // server or desktop restart is active on the same device.
        const canRetry =
          !serverConflictEnvIds.has(environmentId) &&
          retryableProviderKeys.has(providerRetryKey(environmentId, provider.instanceId));
        ensureGroup(environmentId).items.push({
          id: dismissKey,
          dismissKey,
          batchEnvironmentId: null,
          kind: "provider",
          name: providerName(provider.driver),
          versionLabel: targetVersion ? formatVersion(targetVersion) : null,
          status: "failed",
          statusText: resolve(msg("Update failed")),
          detailText:
            provider.updateState?.message?.trim() ||
            resolve(msg("Provider update failed. Try again or check provider settings.")),
          progressPercent: null,
          elapsedLabel: null,
          retryAction: canRetry
            ? {
                kind: "provider",
                environmentId,
                instanceId: provider.instanceId,
                driver: provider.driver,
              }
            : null,
          canDismiss: true,
          canPostponeRestart: false,
          canRestartNow: false,
          providerTarget: { environmentId, instanceId: provider.instanceId },
        });
      } else if (status === "unchanged") {
        const targetVersion = provider.versionAdvisory?.latestVersion ?? null;
        ensureGroup(environmentId).items.push({
          id: dismissKey,
          dismissKey,
          batchEnvironmentId: null,
          kind: "provider",
          name: providerName(provider.driver),
          versionLabel: targetVersion ? formatVersion(targetVersion) : null,
          status: "unchanged",
          statusText: resolve(msg("Still needs an update")),
          detailText:
            provider.updateState?.message?.trim() ||
            resolve(
              msg("The installed version did not change. Review provider settings for details."),
            ),
          progressPercent: null,
          elapsedLabel: null,
          retryAction: null,
          canDismiss: true,
          canPostponeRestart: false,
          canRestartNow: false,
          providerTarget: { environmentId, instanceId: provider.instanceId },
        });
      } else if (status === "succeeded") {
        providerSuccessEntries.push({
          environmentId,
          machineLabel: deviceLabelFor(environmentId),
          provider,
          dismissKey,
        });
      }
    }
  }

  // Order groups: local computer first, then remote machines
  const deviceGroups: UnifiedHubDeviceGroup[] = [...groupsMap.values()].toSorted(
    (left, right) => Number(right.isLocal) - Number(left.isLocal),
  );
  const allHubItems = deviceGroups.flatMap((group) => group.items);
  const failedItems = allHubItems.filter((item) => item.status === "failed");
  const unchangedItems = allHubItems.filter((item) => item.status === "unchanged");
  const manualItems = allHubItems.filter((item) => item.status === "manual");
  const slowItems = allHubItems.filter((item) => item.status === "slow");
  const activeItems = allHubItems.filter(
    (item) =>
      item.status === "downloading" ||
      item.status === "updating" ||
      item.status === "restarting" ||
      item.status === "slow" ||
      item.status === "waiting",
  );
  const hasActiveWork = activeItems.length > 0;
  const hasSlowActivity = slowItems.length > 0;
  const hasCountdown = countdownSeconds !== null;

  // Brief 3-second green check Morph (when there are recent successes and no higher-priority live state)
  const batchSuccessActive =
    recentBatchSuccess !== null && !dismissedKeys.has(recentBatchSuccess.id);
  const hasRecentSuccess =
    providerSuccessEntries.length > 0 || recentServerSuccesses.length > 0 || batchSuccessActive;

  const successAutoClearKeys = [
    ...providerSuccessEntries.map((entry) => entry.dismissKey),
    ...recentServerSuccesses.map((entry) => entry.id),
    ...(batchSuccessActive && recentBatchSuccess ? [recentBatchSuccess.id] : []),
  ];
  const successServerOutcomeIds = recentServerSuccesses.map((entry) => entry.id);

  const hasInteractiveHub =
    hasCountdown ||
    hasActiveWork ||
    failedItems.length > 0 ||
    unchangedItems.length > 0 ||
    manualItems.length > 0 ||
    run !== null;

  const retryAllActions: UnifiedRetryAction[] = failedItems.flatMap((item) =>
    item.retryAction ? [item.retryAction] : [],
  );

  // Resolve L0 Glyph (10 expressive states)
  let glyph: UnifiedUpdateGlyph;
  let progressRatio: number | null = null;

  if (hasCountdown) {
    glyph = "countdown";
    progressRatio = countdownRatio;
  } else if (failedItems.length > 0) {
    glyph = "failed";
  } else if (hasSlowActivity) {
    glyph = "slow";
    progressRatio = batchTotalCount > 0 ? Math.max(0.15, batchDoneCount / batchTotalCount) : null;
  } else if (hasActiveWork) {
    if (isDesktopDownloading && batchTotalCount === 0 && activeItems.length === 1) {
      glyph = "downloading";
      progressRatio =
        desktopDownloadPercent !== null && Number.isFinite(desktopDownloadPercent)
          ? Math.min(1, Math.max(0, desktopDownloadPercent / 100))
          : null;
    } else {
      glyph = "updating";
      if (batchTotalCount > 0 && batchDoneCount < batchTotalCount) {
        progressRatio = Math.max(0.12, batchDoneCount / batchTotalCount);
      } else if (
        isDesktopDownloading &&
        desktopDownloadPercent !== null &&
        Number.isFinite(desktopDownloadPercent)
      ) {
        progressRatio = Math.min(1, Math.max(0, desktopDownloadPercent / 100));
      } else {
        progressRatio = null;
      }
    }
  } else if (unchangedItems.length > 0) {
    glyph = "unchanged";
  } else if (showCheckIcon) {
    glyph = "checking";
  } else if (hasRecentSuccess) {
    glyph = "success";
  } else if (desktopAction === "install") {
    glyph = "downloaded";
  } else if (desktopAction === "download") {
    glyph = "available";
  } else if (manualItems.length > 0) {
    glyph = "manual";
  } else if (availableUpdates.hasUpdates) {
    glyph = "everything";
  } else {
    glyph = "idle";
  }

  // Auto-Peek whitelist (STRICTLY 2 urgent categories: countdown, first-time failed / unchanged)
  // Each candidate exposes individual `itemKeys` so dismissing one outcome never re-opens others.
  let peekCandidate: UnifiedPeekCandidate | null = null;
  if (hasCountdown && run?.restartAt !== null && run !== null) {
    const countdownKey = `peek:countdown:${run.restartAt}`;
    peekCandidate = {
      key: countdownKey,
      itemKeys: [countdownKey],
      kind: "countdown",
      seconds: countdownSeconds,
      progressRatio: countdownRatio ?? 0,
      version: run.localVersion ?? desktopVersion,
    };
  } else if (failedItems.length > 0) {
    const first = failedItems[0]!;
    const itemKeys = failedItems.map((item) => item.id).toSorted();
    const title =
      failedItems.length === 1
        ? first.versionLabel
          ? resolve(msg`${{ name: first.name }} ${{ version: first.versionLabel }} update failed`)
          : resolve(msg`${{ name: first.name }} update failed`)
        : resolve(
            msg`${plural(
              { count: failedItems.length },
              {
                one: part`${{ count: failedItems.length }} update failed`,
                other: part`${{ count: failedItems.length }} updates failed`,
              },
            )}`,
          );
    const summaryParts = failedItems
      .slice(0, 2)
      .map((item) =>
        failedItems.length === 1
          ? (item.detailText ?? item.statusText)
          : `${item.name}: ${item.detailText ?? item.statusText}`,
      );
    peekCandidate = {
      key: `peek:failed:${itemKeys.join("|")}`,
      itemKeys,
      kind: "failed",
      title,
      summary: summaryParts.join(" · "),
      failureCount: failedItems.length,
      retryActions: retryAllActions,
      dismissKeys: failedItems.flatMap((item) => (item.dismissKey ? [item.dismissKey] : [])),
      batchEnvironmentIds: failedBatchEnvironmentIds,
      serverOutcomeIds: failedServerOutcomeIds,
    };
  } else if (unchangedItems.length > 0 && !hasActiveWork) {
    const first = unchangedItems[0]!;
    const itemKeys = unchangedItems.map((item) => item.id).toSorted();
    const title =
      unchangedItems.length === 1
        ? resolve(msg`${{ name: first.name }} still needs an update`)
        : resolve(
            msg`${plural(
              { count: unchangedItems.length },
              {
                one: part`${{ count: unchangedItems.length }} provider still needs an update`,
                other: part`${{ count: unchangedItems.length }} providers still need updates`,
              },
            )}`,
          );
    peekCandidate = {
      key: `peek:unchanged:${itemKeys.join("|")}`,
      itemKeys,
      kind: "unchanged",
      title,
      summary:
        first.detailText ??
        resolve(msg("The installed version did not change. Review provider settings for details.")),
      dismissKeys: unchangedItems.flatMap((item) => (item.dismissKey ? [item.dismissKey] : [])),
      providerTarget: first.providerTarget,
    };
  }

  // Success summary text (for 3s Morph L1 Hover & aria-label)
  let successTitle = resolve(msg("Updated"));
  let successDescription = resolve(msg("Updates finished successfully."));
  if (hasRecentSuccess) {
    if (batchSuccessActive && recentBatchSuccess) {
      successTitle = recentBatchSuccess.title;
      successDescription =
        recentBatchSuccess.description ?? resolve(msg("All selected updates finished."));
    } else if (providerSuccessEntries.length > 0 && recentServerSuccesses.length === 0) {
      if (providerSuccessEntries.length === 1) {
        const entry = providerSuccessEntries[0]!;
        const ver = entry.provider.installedVersion ?? entry.provider.version;
        const name = providerName(entry.provider.driver);
        successTitle = ver
          ? resolve(msg`${{ provider: name }} updated: ${{ version: formatVersion(ver) }}`)
          : resolve(msg`${{ provider: name }} updated`);
        successDescription =
          getProviderRestartNotice(entry.provider) ??
          resolve(msg("New sessions will use the updated provider."));
      } else {
        successTitle = resolve(
          msg`${plural(
            { count: providerSuccessEntries.length },
            {
              one: part`${{ count: providerSuccessEntries.length }} provider updated`,
              other: part`${{ count: providerSuccessEntries.length }} providers updated`,
            },
          )}`,
        );
        successDescription = resolve(msg("New sessions will use the updated providers."));
      }
    } else if (recentServerSuccesses.length === 1 && providerSuccessEntries.length === 0) {
      const server = recentServerSuccesses[0]!;
      successTitle = resolve(msg`${{ machine: server.serverLabel }} updated`);
      successDescription = server.message;
    } else {
      const total = providerSuccessEntries.length + recentServerSuccesses.length;
      successTitle = resolve(
        msg`${plural(
          { count: total },
          {
            one: part`${{ count: total }} update finished`,
            other: part`${{ count: total }} updates finished`,
          },
        )}`,
      );
      successDescription = resolve(msg("All recent updates finished successfully."));
    }
  }

  // Hub header summary
  const summaryParts: string[] = [];
  if (failedItems.length > 0) {
    summaryParts.push(
      resolve(
        msg`${plural(
          { count: failedItems.length },
          {
            one: part`${{ count: failedItems.length }} failed`,
            other: part`${{ count: failedItems.length }} failed`,
          },
        )}`,
      ),
    );
  }
  if (slowItems.length > 0) {
    summaryParts.push(
      resolve(
        msg`${plural(
          { count: slowItems.length },
          {
            one: part`${{ count: slowItems.length }} slow`,
            other: part`${{ count: slowItems.length }} slow`,
          },
        )}`,
      ),
    );
  } else if (activeItems.length > 0) {
    summaryParts.push(
      resolve(
        msg`${plural(
          { count: activeItems.length },
          {
            one: part`${{ count: activeItems.length }} active`,
            other: part`${{ count: activeItems.length }} active`,
          },
        )}`,
      ),
    );
  }
  const actionNeededCount = unchangedItems.length + manualItems.length;
  if (actionNeededCount > 0) {
    summaryParts.push(
      resolve(
        msg`${plural(
          { count: actionNeededCount },
          {
            one: part`${{ count: actionNeededCount }} needs action`,
            other: part`${{ count: actionNeededCount }} need action`,
          },
        )}`,
      ),
    );
  }
  if (hasCountdown) {
    summaryParts.push(resolve(msg`restarts in ${{ seconds: countdownSeconds }}s`));
  }
  const hubSummary = summaryParts.length > 0 ? summaryParts.join(" · ") : null;

  // Accessible button label (keeps exact upstream names for passive available/idle/checking)
  const ariaLabel = hasCountdown
    ? resolve(msg`Restart in ${{ seconds: countdownSeconds }}s`)
    : failedItems.length > 0
      ? peekCandidate?.kind === "failed"
        ? peekCandidate.title
        : resolve(msg("Update failed"))
      : hasSlowActivity
        ? resolve(msg("Update taking longer than expected"))
        : hasActiveWork
          ? isDesktopDownloading && desktopDownloadPercent !== null
            ? resolve(msg`Downloading update (${{ percent: Math.floor(desktopDownloadPercent) }}%)`)
            : resolve(msg("Updating…"))
          : unchangedItems.length > 0
            ? peekCandidate?.kind === "unchanged"
              ? peekCandidate.title
              : resolve(msg("Provider still needs an update"))
            : glyph === "success"
              ? successTitle
              : manualItems.length > 0
                ? resolve(msg("Manual update required"))
                : availableUpdates.hasUpdates
                  ? resolve(msg("Software updates"))
                  : showCheckIcon || isChecking
                    ? resolve(msg("Checking for updates…"))
                    : resolve(msg("Check for updates"));

  // L1 Hover preview
  let hoverPreview: UnifiedHoverPreview;
  if (hasInteractiveHub) {
    const previewRows = allHubItems.slice(0, 3).map((item) => ({
      id: item.id,
      label: item.versionLabel ? `${item.name} ${item.versionLabel}` : item.name,
      statusText: item.statusText,
      tone:
        item.status === "failed"
          ? ("failed" as const)
          : item.status === "slow"
            ? ("slow" as const)
            : item.status === "unchanged" || item.status === "manual"
              ? ("unchanged" as const)
              : ("default" as const),
      progressPercent: item.progressPercent,
    }));
    hoverPreview = {
      kind: "status",
      rows: previewRows,
      hint: resolve(msg("Click to view details")),
    };
  } else if (glyph === "success") {
    hoverPreview = {
      kind: "success",
      title: successTitle,
      description: successDescription,
    };
  } else if (
    availableUpdates.hasUpdates &&
    desktopState !== null &&
    desktopState.releaseNotes.length > 0
  ) {
    hoverPreview = {
      kind: "release-notes",
      extraUpdatesLabel: buildExtraAvailableUpdatesLabel(availableUpdates.groups, resolve),
    };
  } else {
    hoverPreview = {
      kind: "tooltip",
      label: ariaLabel,
      subtitle: availableUpdates.hasUpdates
        ? buildAvailableTooltipSubtitle(availableUpdates.groups, resolve)
        : null,
    };
  }

  const hasPendingDesktopOfferDuringCheck =
    showCheckIcon &&
    desktopState !== null &&
    (desktopState.downloadedVersion !== null || desktopState.availableVersion !== null);
  const hasVisibleStatus =
    hasInteractiveHub || hasRecentSuccess || hasPendingDesktopOfferDuringCheck;

  return {
    glyph,
    progressRatio,
    countdownSeconds,
    failureCount: failedItems.length,
    ariaLabel,
    hasVisibleStatus,
    hasInteractiveHub,
    hasSlowActivity,
    hasActiveWork,
    peekCandidate,
    hoverPreview,
    hubSummary,
    deviceGroups,
    retryAllActions,
    successAutoClearKeys,
    successServerOutcomeIds,
    hasBatchSuccessToClear: batchSuccessActive,
  };
}
