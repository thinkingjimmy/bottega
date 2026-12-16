/**
 * [INPUT]: Desktop updater state (including manual extracted-AppImage notices), active batch runs, per-environment provider snapshots, recent server outcomes, and sidebar visibility.
 * [OUTPUT]: Unified Option C update anchor button, Auto-Peek card, L1 hover preview, L2 per-device hub, manual download/dismiss interactions, and SoftwareUpdatesDialog wiring.
 * [POS]: Single unified update control rendered in both the sidebar footer (32x32) and TopTabBar (28x28).
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { managedUpdatesDenial } from "@t3tools/client-runtime/contract-labels";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { DesktopUpdateState, EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { desktopDownloadPage } from "@t3tools/shared/cliRelease";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import {
  type ComponentProps,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import {
  canCheckForUpdate,
  getDesktopUpdateDisabledReason,
  getDesktopUpdateDownloadedVersion,
  resolveDesktopUpdateButtonAction,
} from "~/components/desktopUpdate.logic";
import { useCheckProviderUpdates } from "~/components/ProviderUpdatesAction";
import { type ServerUpdateTarget, useServerUpdate } from "~/components/ServerUpdateAction";
import {
  shouldContinueDesktopUpdateCheckAnimation,
  shouldShowDesktopUpdateCheckIcon,
} from "~/components/sidebar/DesktopUpdateStatusIcon";
import {
  resolveRestoredRetry,
  resolveUpdateRunMachineStatus,
  type UpdateEverythingMachine,
  type UpdateEverythingRun,
  type UpdateRunLocalState,
  type UpdateRunMachineView,
} from "~/components/sidebar/updateEverything.logic";
import {
  clearBatchMachineProviderFailure,
  confirmUpdateRestartNow,
  dismissSettledUpdateRunMachine,
  postponeUpdateRestart,
  readUpdateEverythingRun,
  retryFailedUpdateRunServers,
  useUpdateEverythingRun,
} from "~/components/sidebar/updateEverythingRun";
import {
  Popover,
  PopoverCreateHandle,
  PopoverPopup,
  PopoverTrigger,
} from "~/components/ui/popover";
import { SidebarMenuItem, useOptionalSidebarVisibility } from "~/components/ui/sidebar";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { requestConfirmDialog } from "~/confirmDialog";
import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { ensureLocalApi } from "~/localApi";
import { useDesktopUpdateState } from "~/state/desktopUpdate";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { useEnvironmentProviders } from "~/state/environments";
import { usePrimaryManagedPolicy } from "~/state/managedPolicy";
import { environmentUpdateStatesAtom } from "~/state/server";
import {
  clearBatchUpdateSuccess,
  clearServerUpdateOutcome,
  dismissServerUpdateOutcome,
  getLiveEnvironmentProviders,
  hasLiveActiveProviderUpdate,
  hasLiveServerUpdate,
  registerVisibleSidebarUpdateAnchor,
  setActiveVisibleDesktopErrorMessage,
  useRecentBatchUpdateSuccess,
  useRecentServerUpdateOutcomes,
} from "./sidebarUpdateSurface";
import { SoftwareUpdatesDialog } from "./SoftwareUpdatesDialog";
import {
  UnifiedUpdateAnchorIcon,
  unifiedUpdateAnchorSurfaceClass,
} from "./UnifiedUpdateAnchorIcon";
import {
  UnifiedUpdateAutoPeekContent,
  UnifiedUpdateHoverContent,
  UnifiedUpdateHubContent,
} from "./UnifiedUpdatePopovers";
import {
  deriveUnifiedUpdateModel,
  hasRemainingProviderFailureOnDevice,
  latestProviderCheckedAt,
  providerRetryKey,
  UNIFIED_SUCCESS_VISIBLE_MS,
  type ProviderSettingsTarget,
  type UnifiedHubItem,
  type UnifiedPeekCandidate,
  type UnifiedRetryAction,
} from "./unifiedUpdateStatus.logic";
import { useSoftwareUpdates } from "./useSoftwareUpdates";

type PopoverMode = "closed" | "hover" | "peek" | "hub";
type UpdatePopoverChangeDetails = Parameters<
  NonNullable<ComponentProps<typeof Popover>["onOpenChange"]>
>[1];

const DEFAULT_COUNTDOWN_DURATION_MS = 5_000;
const EMPTY_UPDATE_STATES: ReadonlyArray<never> = [];

function useClockNow(intervalMs: number | null): number {
  const step = intervalMs ?? 1_000;
  const subscribe = (onChange: () => void) => {
    if (intervalMs === null) return () => {};
    const timer = setInterval(onChange, intervalMs);
    return () => clearInterval(timer);
  };
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / step) * step);
}

function useBatchRunMachineViews(
  run: UpdateEverythingRun | null,
  current: ReadonlyArray<UpdateEverythingMachine>,
): ReadonlyArray<UpdateRunMachineView> {
  const machineIdsKey = environmentIdsKey(
    run ? run.machines.map(({ environmentId }) => environmentId) : [],
  );
  const updateStates = useAtomValue(environmentUpdateStatesAtom(machineIdsKey));
  if (!run) return EMPTY_UPDATE_STATES;
  return run.machines.map((machine, index) => ({
    machine,
    status: resolveUpdateRunMachineStatus(machine, run.phase, updateStates[index]!),
    restoredRetry: resolveRestoredRetry(machine, current),
  }));
}

export function UnifiedSidebarUpdateControl({
  placement,
  downloadLocal,
  restartLocal,
}: {
  readonly placement: "sidebar" | "top-bar";
  readonly downloadLocal: () => Promise<boolean>;
  readonly restartLocal: (version: string) => Promise<boolean>;
}) {
  const isTopBar = placement === "top-bar";
  const popupSide = isTopBar ? "bottom" : "top";
  const popupAlign = "end";
  const sidebarVisibility = useOptionalSidebarVisibility();
  const isSidebarAnchorVisible = !isTopBar && sidebarVisibility !== false;

  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const updateState = useDesktopUpdateState();
  const updatesDenial = managedUpdatesDenial(usePrimaryManagedPolicy(), messages);
  const rawState =
    isElectron && getDesktopUpdateDisabledReason(updateState, updatesDenial, messages) === null
      ? updateState
      : null;
  const state = rawState?.enabled === true ? rawState : null;
  const [dismissedManualVersion, setDismissedManualVersion] = useLocalStorage(
    "t3code:dismissed-manual-update",
    "",
    Schema.String,
  );
  const manualUpdate =
    !isHidden("desktop-manual-update-notice") &&
    rawState?.status === "manual" &&
    rawState.availableVersion &&
    dismissedManualVersion !== rawState.availableVersion
      ? { version: rawState.availableVersion, channel: rawState.channel }
      : null;

  const [isManualCheckPending, setIsManualCheckPending] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [checkAnimationKey, setCheckAnimationKey] = useState(0);
  const [popoverMode, setPopoverMode] = useState<PopoverMode>("closed");
  const [activePeekKind, setActivePeekKind] = useState<UnifiedPeekCandidate["kind"] | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [seenPeekItemKeys, setSeenPeekItemKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [providerVisibleAfterByEnv, setProviderVisibleAfterByEnv] = useState<
    ReadonlyMap<EnvironmentId, string>
  >(() => new Map());
  const [countdownTrack, setCountdownTrack] = useState<{
    readonly restartAt: number | null;
    readonly durationMs: number;
  }>({ restartAt: null, durationMs: DEFAULT_COUNTDOWN_DURATION_MS });

  const [popoverHandle] = useState(() => PopoverCreateHandle());
  const suppressReleaseNotesFocusOpen = useRef(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const triggerId = useId();
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const updateStatus = state?.status;
  const [isCheckAnimationLatched, setIsCheckAnimationLatched] = useState(
    () => !prefersReducedMotion && updateStatus === "checking",
  );
  const [latchInputs, setLatchInputs] = useState({ prefersReducedMotion, updateStatus });
  if (
    latchInputs.prefersReducedMotion !== prefersReducedMotion ||
    latchInputs.updateStatus !== updateStatus
  ) {
    setLatchInputs({ prefersReducedMotion, updateStatus });
    if (prefersReducedMotion) {
      setIsCheckAnimationLatched(false);
    } else if (updateStatus === "checking") {
      setIsCheckAnimationLatched(true);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the open sidebar update anchor so in-session updates suppress duplicate toasts
  useEffect(() => {
    if (!isSidebarAnchorVisible) return;
    return registerVisibleSidebarUpdateAnchor();
  }, [isSidebarAnchorVisible]);

  const action = state ? resolveDesktopUpdateButtonAction(state) : "none";
  const localUpdateVersion =
    state && action !== "none" ? getDesktopUpdateDownloadedVersion(state) : null;
  const checkProviderUpdates = useCheckProviderUpdates();
  const updateServer = useServerUpdate();
  const run = useUpdateEverythingRun();
  const updates = useSoftwareUpdates(
    state,
    {
      download: downloadLocal,
      upgrade: restartLocal,
    },
    run !== null,
  );
  const providersByEnvironment = useEnvironmentProviders();
  const recentServerOutcomes = useRecentServerUpdateOutcomes();
  const recentBatchSuccess = useRecentBatchUpdateSuccess();

  // Capture each environment's initial checkedAt watermark on first observation so historical
  // terminal provider statuses never trigger fresh alerts on app boot or machine connect.
  let nextVisibleAfterByEnv: Map<EnvironmentId, string> | null = null;
  for (const [environmentId, providers] of providersByEnvironment) {
    if (providerVisibleAfterByEnv.has(environmentId)) continue;
    const latest = latestProviderCheckedAt(providers);
    if (latest === undefined) continue;
    if (nextVisibleAfterByEnv === null) {
      nextVisibleAfterByEnv = new Map(providerVisibleAfterByEnv);
    }
    nextVisibleAfterByEnv.set(environmentId, latest);
  }
  if (nextVisibleAfterByEnv !== null) {
    setProviderVisibleAfterByEnv(nextVisibleAfterByEnv);
  }
  const effectiveVisibleAfterByEnv = nextVisibleAfterByEnv ?? providerVisibleAfterByEnv;

  const runMachines = useBatchRunMachineViews(run, updates.machines);
  const runLocal: UpdateRunLocalState =
    run === null || run.localVersion === null
      ? null
      : state?.status === "downloading"
        ? { status: "downloading", percent: state.downloadPercent }
        : { status: "waiting" };

  const hasActiveRunMachine = runMachines.some(
    ({ status }) => status !== "done" && status !== "failed" && status !== "waiting",
  );
  const hasActiveProvider = [...providersByEnvironment.values()].some((entries) =>
    entries.some(
      (provider) =>
        provider.updateState?.status === "queued" || provider.updateState?.status === "running",
    ),
  );
  const hasActiveStandaloneServer = updates.machines.some(
    (machine) => machine.updateState.status === "running",
  );
  const clockIntervalMs =
    run?.phase === "countdown"
      ? 1_000
      : hasActiveRunMachine || hasActiveProvider || hasActiveStandaloneServer
        ? 30_000
        : null;
  const now = useClockNow(clockIntervalMs);

  // Track initial countdown window so the ring drains smoothly from full -> empty.
  const activeRestartAt = run?.phase === "countdown" ? run.restartAt : null;
  if (countdownTrack.restartAt !== activeRestartAt) {
    setCountdownTrack({
      restartAt: activeRestartAt,
      durationMs:
        activeRestartAt !== null
          ? Math.max(DEFAULT_COUNTDOWN_DURATION_MS, activeRestartAt - now)
          : DEFAULT_COUNTDOWN_DURATION_MS,
    });
  }

  const isChecking = isManualCheckPending || state?.status === "checking";
  const showCheckIcon = shouldShowDesktopUpdateCheckIcon({
    isAnimationLatched: isCheckAnimationLatched,
    isChecking,
    prefersReducedMotion,
  });

  const retryableProviderKeys = new Set<string>();
  for (const machine of updates.providers.machines) {
    for (const candidate of machine.candidates) {
      retryableProviderKeys.add(providerRetryKey(machine.environmentId, candidate.instanceId));
    }
  }

  const model = deriveUnifiedUpdateModel({
    desktopState: state,
    desktopAction: action,
    manualUpdate,
    isChecking,
    showCheckIcon,
    run,
    runMachines,
    runLocal,
    machines: updates.machines,
    providersByEnvironment,
    availableUpdates: {
      hasUpdates: updates.available,
      groups: updates.groups,
    },
    retryableProviderKeys,
    updatingProviderEnvironmentIds: updates.providers.updatingEnvironmentIds,
    recentServerOutcomes,
    recentBatchSuccess,
    providerVisibleAfterByEnv: effectiveVisibleAfterByEnv,
    dismissedKeys,
    now,
    countdownDurationMs: countdownTrack.durationMs,
    resolve: messages,
  });

  const visibleDesktopErrorMessage = isSidebarAnchorVisible
    ? (model.deviceGroups
        .flatMap((group) => group.items)
        .find((item) => item.kind === "desktop" && item.status === "failed")
        ?.detailText?.trim() ?? null)
    : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- exposes the non-dismissed desktop error message currently displayed by this anchor
  useEffect(() => {
    setActiveVisibleDesktopErrorMessage(visibleDesktopErrorMessage);
    return () => setActiveVisibleDesktopErrorMessage(null);
  }, [visibleDesktopErrorMessage]);

  // 3-second green check Morph auto-clear
  const successAutoClearSignature =
    model.glyph === "success" && model.successAutoClearKeys.length > 0
      ? model.successAutoClearKeys.toSorted().join("|")
      : null;

  const clearSuccessMorph = useEffectEvent(() => {
    if (model.successAutoClearKeys.length > 0) {
      setDismissedKeys((previous) => new Set([...previous, ...model.successAutoClearKeys]));
    }
    for (const id of model.successServerOutcomeIds) {
      dismissServerUpdateOutcome(id);
    }
    if (model.hasBatchSuccessToClear) {
      clearBatchUpdateSuccess();
    }
    setPopoverMode((current) => (current === "hover" ? "closed" : current));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-clears the 3-second emerald success morph back to idle/available
  useEffect(() => {
    if (successAutoClearSignature === null) return;
    const timeoutId = window.setTimeout(() => {
      clearSuccessMorph();
    }, UNIFIED_SUCCESS_VISIBLE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [successAutoClearSignature]);

  // Derived popover transitions (release notes focus parity, Auto-Peek whitelist, mode cleanup)
  const canHoverPopover = !updatesOpen && model.hoverPreview.kind !== "tooltip";
  const isReleaseNotesHover = !updatesOpen && model.hoverPreview.kind === "release-notes";

  const [releaseNotesTriggerFocusVisible, setReleaseNotesTriggerFocusVisible] = useState(false);
  const [releaseNotesShownBefore, setReleaseNotesShownBefore] = useState(isReleaseNotesHover);
  if (releaseNotesShownBefore !== isReleaseNotesHover) {
    setReleaseNotesShownBefore(isReleaseNotesHover);
    if (isReleaseNotesHover && releaseNotesTriggerFocusVisible && popoverMode === "closed") {
      setPopoverMode("hover");
    } else if (!isReleaseNotesHover && popoverMode === "hover") {
      setPopoverMode("closed");
    }
  }

  const allowAutoPeek =
    !updatesOpen &&
    model.peekCandidate !== null &&
    (isSidebarAnchorVisible || (isTopBar && model.peekCandidate.kind === "countdown"));
  const hasUnseenPeekItem =
    model.peekCandidate !== null &&
    model.peekCandidate.itemKeys.some((key) => !seenPeekItemKeys.has(key));

  if (allowAutoPeek && model.peekCandidate !== null && popoverMode !== "hub" && hasUnseenPeekItem) {
    setSeenPeekItemKeys((previous) => new Set([...previous, ...model.peekCandidate!.itemKeys]));
    setActivePeekKind(model.peekCandidate.kind);
    setPopoverMode("peek");
  } else if (
    popoverMode === "peek" &&
    (model.peekCandidate === null ||
      (activePeekKind !== null &&
        activePeekKind !== model.peekCandidate.kind &&
        !hasUnseenPeekItem))
  ) {
    setActivePeekKind(null);
    setPopoverMode("closed");
  } else if (popoverMode === "hub" && !model.hasInteractiveHub) {
    setPopoverMode("closed");
  } else if (updatesOpen && popoverMode !== "closed") {
    setPopoverMode("closed");
  }

  const isInteractionDisabled =
    !model.hasInteractiveHub &&
    !updates.available &&
    model.glyph !== "success" &&
    (showCheckIcon || !canCheckForUpdate(state));

  const confirmStandaloneServerRetry = async (target: ServerUpdateTarget): Promise<boolean> => {
    if (
      readUpdateEverythingRun() !== null ||
      updates.providers.updatingEnvironmentIds.has(target.environmentId) ||
      hasLiveActiveProviderUpdate(target.environmentId)
    ) {
      return false;
    }
    const confirmationMessage =
      target.selfUpdate === "desktop-managed"
        ? gt`Bottega will restart on ${{ machine: target.serverLabel }}. Running threads there may be interrupted.`
        : gt`The Bottega server on ${{ machine: target.serverLabel }} will restart. Running threads there may be interrupted.`;
    const confirmed =
      (await requestConfirmDialog(confirmationMessage, { initialFocus: "cancel" })) ?? true;
    if (!confirmed) return false;
    // Re-check live activity immediately after confirmation in case a provider or batch update started meanwhile.
    return readUpdateEverythingRun() === null && !hasLiveActiveProviderUpdate(target.environmentId);
  };

  const restoredBatchRetriesMap = () =>
    new Map(
      runMachines.flatMap(({ machine, restoredRetry }) =>
        restoredRetry === null ? [] : [[machine.environmentId, restoredRetry] as const],
      ),
    );

  const hasProviderDeviceConflict = (environmentId: EnvironmentId): boolean => {
    if (hasLiveServerUpdate(environmentId)) return true;
    const machine = updates.machines.find((entry) => entry.environmentId === environmentId);
    if (machine?.updateState.status === "running") return true;
    const liveRun = readUpdateEverythingRun();
    if (liveRun === null) return false;
    if (
      liveRun.machines.some(
        (entry) => entry.environmentId === environmentId && entry.result === null,
      )
    ) {
      return true;
    }
    return (
      (liveRun.phase === "countdown" || liveRun.phase === "installing") &&
      machine?.hostedByThisApp === true
    );
  };

  const reconcileBatchProviderRetries = (
    environmentId: EnvironmentId,
    succeededInstanceIds: ReadonlySet<ProviderInstanceId>,
  ) => {
    if (succeededInstanceIds.size === 0) return;
    const liveProviders = getLiveEnvironmentProviders(environmentId);
    const deviceProviders =
      liveProviders && liveProviders.length > 0
        ? liveProviders
        : (providersByEnvironment.get(environmentId) ?? []);
    if (
      hasRemainingProviderFailureOnDevice(
        deviceProviders,
        effectiveVisibleAfterByEnv.get(environmentId),
        succeededInstanceIds,
      )
    ) {
      return;
    }
    clearBatchMachineProviderFailure(environmentId);
  };

  const runRetryAction = async (retry: UnifiedRetryAction): Promise<boolean> => {
    if (retry.kind === "desktop-download") {
      return downloadLocal();
    }
    if (retry.kind === "desktop-install") {
      return restartLocal(retry.version);
    }
    if (retry.kind === "batch-server") {
      if (
        updates.providers.updatingEnvironmentIds.has(retry.environmentId) ||
        hasLiveActiveProviderUpdate(retry.environmentId)
      ) {
        return false;
      }
      retryFailedUpdateRunServers(
        updateServer,
        restoredBatchRetriesMap(),
        messages,
        retry.environmentId,
      );
      return true;
    }
    if (retry.kind === "server") {
      if (!(await confirmStandaloneServerRetry(retry.target))) return false;
      clearServerUpdateOutcome(retry.target.environmentId);
      return (await updateServer(retry.target)).status === "updated";
    }
    if (hasProviderDeviceConflict(retry.environmentId)) {
      return false;
    }
    return (await updates.providers.updateOne?.(retry.environmentId, retry.instanceId)) ?? false;
  };

  const handleRetryItem = (retry: UnifiedRetryAction) => {
    if (popoverMode === "peek") setPopoverMode("closed");
    void (async () => {
      const succeeded = await runRetryAction(retry);
      if (succeeded && retry.kind === "provider") {
        reconcileBatchProviderRetries(retry.environmentId, new Set([retry.instanceId]));
      }
    })();
  };

  const handleRetryAll = (actions: ReadonlyArray<UnifiedRetryAction>) => {
    if (popoverMode === "peek") setPopoverMode("closed");
    const providerTargets = actions.filter((entry) => entry.kind === "provider");
    const batchTargets = actions.filter((entry) => entry.kind === "batch-server");
    const otherTargets = actions.filter(
      (entry) => entry.kind !== "provider" && entry.kind !== "batch-server",
    );
    // Finish provider retries and reconcile batch provider failures before restarting servers.
    void (async () => {
      if (providerTargets.length > 0) {
        const results = await Promise.all(
          providerTargets.map(async (retry) => ({
            retry,
            succeeded: await runRetryAction(retry),
          })),
        );
        const succeededByEnv = new Map<EnvironmentId, Set<ProviderInstanceId>>();
        for (const { retry, succeeded } of results) {
          if (!succeeded) continue;
          let set = succeededByEnv.get(retry.environmentId);
          if (!set) {
            set = new Set();
            succeededByEnv.set(retry.environmentId, set);
          }
          set.add(retry.instanceId);
        }
        for (const [environmentId, succeededIds] of succeededByEnv) {
          reconcileBatchProviderRetries(environmentId, succeededIds);
        }
      }
      for (const retry of batchTargets) {
        if (hasLiveActiveProviderUpdate(retry.environmentId)) continue;
        retryFailedUpdateRunServers(
          updateServer,
          restoredBatchRetriesMap(),
          messages,
          retry.environmentId,
        );
      }
      for (const retry of otherTargets) {
        await runRetryAction(retry);
      }
    })();
  };

  const handleDismissItem = (item: UnifiedHubItem) => {
    if (item.manualUpdate) {
      setDismissedManualVersion(item.manualUpdate.version);
      return;
    }
    if (item.dismissKey) {
      setDismissedKeys((previous) => new Set([...previous, item.dismissKey!]));
      if (item.kind === "server") {
        dismissServerUpdateOutcome(item.dismissKey);
      }
    }
    if (item.batchEnvironmentId !== null) {
      dismissSettledUpdateRunMachine(item.batchEnvironmentId);
    }
  };

  const handleOpenManualDownload = (channel: DesktopUpdateState["channel"]) => {
    void ensureLocalApi().shell.openExternal(desktopDownloadPage(channel));
  };

  const handleDismissPeek = (
    peek: Extract<UnifiedPeekCandidate, { kind: "failed" | "unchanged" }>,
  ) => {
    if (peek.dismissKeys.length > 0) {
      setDismissedKeys((previous) => new Set([...previous, ...peek.dismissKeys]));
    }
    if (peek.kind === "failed") {
      for (const id of peek.serverOutcomeIds) {
        dismissServerUpdateOutcome(id);
      }
      for (const environmentId of peek.batchEnvironmentIds) {
        dismissSettledUpdateRunMachine(environmentId);
      }
    }
    setPopoverMode("closed");
  };

  const handlePostponeRestart = () => {
    postponeUpdateRestart();
    setPopoverMode("closed");
  };

  const handleRestartNow = () => {
    setPopoverMode("closed");
    if (run?.phase === "countdown") {
      if (confirmUpdateRestartNow()) return;
    }
    const version = run?.localVersion ?? localUpdateVersion;
    if (version) {
      void restartLocal(version);
    }
  };

  const handleOpenProviderSettings = (target: ProviderSettingsTarget | null) => {
    setPopoverMode("closed");
    void navigate({
      to: "/settings/providers",
      ...(target
        ? {
            search: {
              environmentId: target.environmentId,
              instanceId: target.instanceId,
            },
          }
        : {}),
    });
  };

  const handleOpenSoftwareUpdates = () => {
    setPopoverMode("closed");
    setUpdatesOpen(true);
  };

  const handleOpenProviderAutoUpdate = (environmentId: EnvironmentId) => {
    setUpdatesOpen(false);
    updates.clearFinished();
    void navigate({
      to: "/settings/providers",
      search: { environmentId },
      hash: "provider-auto-update",
    });
  };

  const handleTriggerClick = () => {
    const bridge = window.desktopBridge;
    if (isInteractionDisabled) return;

    if (model.hasInteractiveHub) {
      setPopoverMode((current) => (current === "hub" ? "closed" : "hub"));
      return;
    }

    if (updates.available) {
      setPopoverMode("closed");
      setUpdatesOpen(true);
      if (bridge && action === "none" && canCheckForUpdate(state)) {
        void bridge.checkForUpdate().catch(() => undefined);
      }
      return;
    }

    if (!bridge || !state) return;
    setPopoverMode("closed");
    setIsManualCheckPending(true);
    if (!prefersReducedMotion) {
      setIsCheckAnimationLatched(true);
      setCheckAnimationKey((key) => key + 1);
    }
    const appCheck = bridge
      .checkForUpdate()
      .then((result) => {
        if (result.checked) return;
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not check for updates`,
            description:
              result.state.message ?? gt`Automatic updates are not available in this build.`,
          }),
        );
      })
      .catch((error) => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not check for updates`,
            description: thrownErrorMessage(error, messages) ?? gt`Update check failed.`,
          }),
        );
      });
    void Promise.allSettled([appCheck, checkProviderUpdates()]).then(() =>
      setIsManualCheckPending(false),
    );
  };

  const handleCheckAnimationIteration = () => {
    setIsCheckAnimationLatched(
      shouldContinueDesktopUpdateCheckAnimation({
        isChecking,
        prefersReducedMotion,
      }),
    );
  };

  if (!state && !updates.available && !updatesOpen && !model.hasVisibleStatus) return null;

  const isPopoverOpen = popoverMode !== "closed";
  const isTooltipDisabled = isPopoverOpen || canHoverPopover;

  const updateButton = (
    <button
      type="button"
      aria-label={model.ariaLabel}
      aria-disabled={isInteractionDisabled || undefined}
      data-sidebar-update-anchor="true"
      data-update-glyph={model.glyph}
      className={unifiedUpdateAnchorSurfaceClass({
        glyph: model.glyph,
        isTopBar,
        isDisabled: isInteractionDisabled,
        isActive: popoverMode === "hub" || popoverMode === "peek",
      })}
      onClick={handleTriggerClick}
      onBlur={() => {
        suppressReleaseNotesFocusOpen.current = false;
        setReleaseNotesTriggerFocusVisible(false);
      }}
      onFocus={(event) => {
        const focusVisible = event.currentTarget.matches(":focus-visible");
        setReleaseNotesTriggerFocusVisible(focusVisible);
        if (!isReleaseNotesHover || !focusVisible || popoverMode !== "closed") return;
        if (suppressReleaseNotesFocusOpen.current) {
          suppressReleaseNotesFocusOpen.current = false;
          return;
        }
        flushSync(() => {
          setPopoverMode("hover");
          popoverHandle.open(triggerId);
        });
      }}
      onKeyDown={(event) => {
        if (!isReleaseNotesHover || event.key !== "Tab" || event.shiftKey) return;
        flushSync(() => {
          setPopoverMode("hover");
          popoverHandle.open(triggerId);
        });
      }}
    >
      <UnifiedUpdateAnchorIcon
        key={showCheckIcon ? checkAnimationKey : model.glyph}
        glyph={model.glyph}
        progressRatio={model.progressRatio}
        countdownSeconds={model.countdownSeconds}
        failureCount={model.failureCount}
        isTopBar={isTopBar}
        isCheckAnimating={showCheckIcon && !prefersReducedMotion}
        prefersReducedMotion={prefersReducedMotion}
        onCheckAnimationIteration={handleCheckAnimationIteration}
      />
    </button>
  );

  const handlePopoverOpenChange = (open: boolean, details: UpdatePopoverChangeDetails) => {
    if (details.reason === "trigger-press") {
      details.cancel();
      return;
    }
    if (open) {
      if (popoverMode === "closed" && canHoverPopover) {
        setPopoverMode("hover");
      } else if (popoverMode === "closed") {
        details.cancel();
      }
      return;
    }
    if (
      (details.reason === "trigger-hover" || details.reason === "trigger-focus") &&
      popoverMode !== "hover"
    ) {
      details.cancel();
      return;
    }
    setPopoverMode("closed");
  };

  const renderPopoverBody = () => {
    if (popoverMode === "peek" && model.peekCandidate) {
      return (
        <UnifiedUpdateAutoPeekContent
          peek={model.peekCandidate}
          onCollapse={() => setPopoverMode("closed")}
          onOpenHub={() => setPopoverMode("hub")}
          onPostponeRestart={handlePostponeRestart}
          onRestartNow={handleRestartNow}
          onRetryAll={handleRetryAll}
          onDismissPeek={handleDismissPeek}
          onOpenProviderSettings={handleOpenProviderSettings}
        />
      );
    }
    if (popoverMode === "hub") {
      return (
        <UnifiedUpdateHubContent
          hubSummary={model.hubSummary}
          deviceGroups={model.deviceGroups}
          retryAllActions={model.retryAllActions}
          showManageAllUpdates={state !== null || updates.available}
          onPostponeRestart={handlePostponeRestart}
          onRestartNow={handleRestartNow}
          onRetryItem={handleRetryItem}
          onRetryAll={handleRetryAll}
          onDismissItem={handleDismissItem}
          onOpenManualDownload={handleOpenManualDownload}
          onOpenProviderSettings={handleOpenProviderSettings}
          onOpenSoftwareUpdates={handleOpenSoftwareUpdates}
        />
      );
    }
    if (popoverMode === "hover" && model.hoverPreview.kind !== "tooltip") {
      return (
        <UnifiedUpdateHoverContent
          preview={model.hoverPreview}
          desktopState={state}
          shell={window.desktopBridge}
          onOpenSoftwareUpdates={handleOpenSoftwareUpdates}
        />
      );
    }
    return null;
  };

  const isHoverReleaseNotes =
    popoverMode === "hover" && model.hoverPreview.kind === "release-notes";
  const isHoverPopover = popoverMode === "hover";

  return (
    <SidebarMenuItem className={isTopBar ? "shrink-0" : "ml-auto shrink-0"}>
      <Popover
        handle={popoverHandle}
        modal={false}
        open={isPopoverOpen}
        triggerId={triggerId}
        onOpenChange={handlePopoverOpenChange}
      >
        <Tooltip disabled={isTooltipDisabled}>
          <TooltipTrigger
            id={triggerId}
            render={
              <PopoverTrigger
                {...(!canHoverPopover && !isPopoverOpen
                  ? {
                      "aria-controls": undefined,
                      "aria-expanded": undefined,
                      "aria-haspopup": undefined,
                    }
                  : {})}
                closeDelay={150}
                handle={popoverHandle}
                id={triggerId}
                openOnHover={
                  (popoverMode === "closed" || popoverMode === "hover") && canHoverPopover
                }
                render={updateButton}
              />
            }
          />
          {model.hoverPreview.kind === "tooltip" && !isPopoverOpen ? (
            <TooltipPopup
              align={popupAlign}
              side={popupSide}
              variant={updates.available ? "glass" : "default"}
            >
              <div className="flex flex-col gap-0.5">
                <span className="whitespace-pre-line">{model.hoverPreview.label}</span>
                {model.hoverPreview.subtitle ? (
                  <span className="text-2xs text-muted-foreground">
                    {model.hoverPreview.subtitle}
                  </span>
                ) : null}
              </div>
            </TooltipPopup>
          ) : null}
        </Tooltip>

        {isPopoverOpen ? (
          <PopoverPopup
            align={popupAlign}
            aria-label={
              isHoverReleaseNotes
                ? gt`Update release notes`
                : popoverMode === "hub"
                  ? gt`Update center`
                  : undefined
            }
            collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
            initialFocus={false}
            padding={isHoverPopover ? "default" : "none"}
            ref={popupRef}
            side={popupSide}
            sideOffset={8}
            tooltipStyle={isHoverPopover}
            onKeyDownCapture={(event) => {
              if (
                isHoverReleaseNotes &&
                event.key === "Escape" &&
                popupRef.current?.contains(document.activeElement)
              ) {
                suppressReleaseNotesFocusOpen.current = true;
              }
            }}
          >
            {renderPopoverBody()}
          </PopoverPopup>
        ) : null}
      </Popover>

      <SoftwareUpdatesDialog
        open={updatesOpen}
        onOpenChange={(open) => {
          setUpdatesOpen(open);
          if (!open) updates.clearFinished();
        }}
        groups={updates.groups}
        checking={isChecking}
        onAction={(id) => void updates.run(id)}
        onOpenProviderAutoUpdate={handleOpenProviderAutoUpdate}
      />
    </SidebarMenuItem>
  );
}
