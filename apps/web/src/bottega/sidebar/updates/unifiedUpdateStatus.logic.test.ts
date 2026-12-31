/**
 * [INPUT]: Pure unified update model fixtures across desktop, batch runs, remote servers, and local/remote providers.
 * [OUTPUT]: Coverage of passive checks, update alerts, scoped retries, and toast deduplication.
 * [POS]: Unit test suite for apps/web/src/bottega/sidebar/updates/.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { ProviderUpdateRun } from "@t3tools/client-runtime/provider-update-all";
import type { ServerUpdateTarget } from "~/components/ServerUpdateAction";
import type {
  UpdateEverythingRun,
  UpdateRunMachineView,
} from "~/components/sidebar/updateEverything.logic";
import {
  clearBatchMachineProviderFailure,
  readUpdateEverythingRun,
  setUpdateEverythingRun,
} from "~/components/sidebar/updateEverythingRun";
import {
  filterProviderRunsForToast,
  handleBatchUpdateResultToast,
  registerVisibleSidebarUpdateAnchor,
  reportServerUpdateOutcome,
  resetSidebarUpdateSurface,
  setActiveVisibleDesktopErrorMessage,
  shouldSuppressDesktopActionErrorToast,
  type RecentServerUpdateOutcome,
} from "./sidebarUpdateSurface";
import {
  deriveUnifiedUpdateModel,
  hasRemainingProviderFailureOnDevice,
  providerRetryKey,
  UNIFIED_UPDATE_SLOW_AFTER_MS,
  type DeriveUnifiedUpdateModelInput,
} from "./unifiedUpdateStatus.logic";

const NOW = Date.parse("2026-12-10T10:10:00.000Z");
const LOCAL_ENV = EnvironmentId.make("local-mac");
const REMOTE_ENV = EnvironmentId.make("remote-mini");

function makeDesktopState(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  return {
    enabled: true,
    status: "idle",
    channel: "latest",
    currentVersion: "0.1.24",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: null,
    downloadedVersion: null,
    releaseNotes: [],
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
    ...overrides,
  };
}

function makeProvider(
  driver: "claudeAgent" | "codex",
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: "2.1.300",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-10T10:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    versionAdvisory: {
      status: "behind_latest",
      currentVersion: "2.1.300",
      latestVersion: "2.1.304",
      updateCommand: "npm i -g claude",
      canUpdate: true,
      checkedAt: "2026-12-10T10:00:00.000Z",
      message: "Update available.",
    },
    ...overrides,
  };
}

function baseInput(
  overrides: Partial<DeriveUnifiedUpdateModelInput> = {},
): DeriveUnifiedUpdateModelInput {
  return {
    desktopState: makeDesktopState(),
    desktopAction: "none",
    isChecking: false,
    showCheckIcon: false,
    run: null,
    runMachines: [],
    runLocal: null,
    machines: [
      {
        environmentId: LOCAL_ENV,
        label: "MacBook Pro",
        hostedByThisApp: true,
        connected: true,
        updateState: { status: "idle" },
      },
      {
        environmentId: REMOTE_ENV,
        label: "Mac mini",
        hostedByThisApp: false,
        connected: true,
        updateState: { status: "idle" },
      },
    ],
    providersByEnvironment: new Map(),
    availableUpdates: { hasUpdates: false, groups: [] },
    retryableProviderKeys: new Set(),
    updatingProviderEnvironmentIds: new Set(),
    recentServerOutcomes: [],
    recentBatchSuccess: null,
    providerVisibleAfterByEnv: new Map([
      [LOCAL_ENV, "2026-12-10T10:00:00.000Z"],
      [REMOTE_ENV, "2026-12-10T10:00:00.000Z"],
    ]),
    dismissedKeys: new Set(),
    now: NOW,
    countdownDurationMs: 15_000,
    ...overrides,
  };
}

afterEach(() => {
  resetSidebarUpdateSurface();
});

describe("deriveUnifiedUpdateModel", () => {
  it("keeps update discovery passive even when a check fails", () => {
    const idle = deriveUnifiedUpdateModel(baseInput());
    expect(idle.glyph).toBe("idle");
    expect(idle.peekCandidate).toBeNull();
    expect(idle.hasInteractiveHub).toBe(false);
    expect(idle.hasVisibleStatus).toBe(false);
    expect(idle.ariaLabel).toBe("Check for updates");

    const checking = deriveUnifiedUpdateModel(baseInput({ isChecking: true, showCheckIcon: true }));
    expect(checking.glyph).toBe("checking");
    expect(checking.peekCandidate).toBeNull();
    expect(checking.hasVisibleStatus).toBe(false);

    const refreshingOffer = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: makeDesktopState({
          status: "checking",
          availableVersion: "0.1.25",
          downloadedVersion: "0.1.25",
          downloadPercent: 100,
        }),
        isChecking: true,
        showCheckIcon: true,
      }),
    );
    expect(refreshingOffer.glyph).toBe("checking");
    expect(refreshingOffer.hasVisibleStatus).toBe(true);

    const failedCheck = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: makeDesktopState({
          status: "error",
          errorContext: "check",
          message: "Connection closed",
          canRetry: true,
        }),
      }),
    );
    expect(failedCheck.glyph).toBe("idle");
    expect(failedCheck.failureCount).toBe(0);
    expect(failedCheck.peekCandidate).toBeNull();
    expect(failedCheck.hasInteractiveHub).toBe(false);
    expect(failedCheck.hasVisibleStatus).toBe(false);

    const available = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: makeDesktopState({
          status: "available",
          availableVersion: "0.1.25",
          releaseNotes: [{ version: "0.1.25", items: ["Faster startup"], totalItems: 1 }],
        }),
        desktopAction: "download",
        availableUpdates: {
          hasUpdates: true,
          groups: [
            {
              id: LOCAL_ENV,
              label: "This computer · MacBook Pro",
              unavailable: null,
              rows: [
                {
                  id: "desktop",
                  name: "Bottega",
                  device: { id: LOCAL_ENV, label: "This computer · MacBook Pro" },
                  kind: "desktop",
                  currentVersion: "0.1.24",
                  targetVersion: "0.1.25",
                  status: "download",
                },
                {
                  id: "provider:local:claude",
                  name: "Claude",
                  device: { id: LOCAL_ENV, label: "This computer · MacBook Pro" },
                  kind: "provider",
                  currentVersion: "2.1.300",
                  targetVersion: "2.1.304",
                  status: "upgrade",
                },
              ],
            },
          ],
        },
      }),
    );
    expect(available.glyph).toBe("available");
    expect(available.peekCandidate).toBeNull();
    expect(available.hasInteractiveHub).toBe(false);
    expect(available.hoverPreview.kind).toBe("release-notes");
    if (available.hoverPreview.kind === "release-notes") {
      expect(available.hoverPreview.extraUpdatesLabel).toContain("Claude");
      expect(available.hoverPreview.extraUpdatesLabel).not.toContain("Update everything");
    }

    const everything = deriveUnifiedUpdateModel(
      baseInput({ availableUpdates: { hasUpdates: true, groups: [] } }),
    );
    expect(everything.glyph).toBe("everything");
    expect(everything.peekCandidate).toBeNull();

    const downloaded = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: makeDesktopState({ status: "downloaded", downloadedVersion: "0.1.25" }),
        desktopAction: "install",
        availableUpdates: { hasUpdates: true, groups: [] },
      }),
    );
    expect(downloaded.glyph).toBe("downloaded");
    expect(downloaded.peekCandidate).toBeNull();
  });

  it.each([
    { errorContext: "download", status: "available", action: "desktop-download" },
    { errorContext: "install", status: "downloaded", action: "desktop-install" },
  ] as const)("keeps a failed desktop $errorContext visible and retryable", (row) => {
    const model = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: makeDesktopState({
          status: row.status,
          errorContext: row.errorContext,
          availableVersion: "0.1.25",
          downloadedVersion: row.status === "downloaded" ? "0.1.25" : null,
          canRetry: true,
        }),
        desktopAction: row.errorContext,
      }),
    );
    expect(model.glyph).toBe("failed");
    expect(model.peekCandidate).toMatchObject({ kind: "failed", failureCount: 1 });
    expect(model.retryAllActions).toMatchObject([{ kind: row.action }]);
  });

  it("encodes desktop download percentage and never auto-peeks while downloading or slow", () => {
    const downloading = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: makeDesktopState({
          status: "downloading",
          availableVersion: "0.1.25",
          downloadPercent: 62,
        }),
      }),
    );
    expect(downloading.glyph).toBe("downloading");
    expect(downloading.progressRatio).toBeCloseTo(0.62, 2);
    expect(downloading.peekCandidate).toBeNull();
    expect(downloading.hasInteractiveHub).toBe(true);
    expect(downloading.hoverPreview.kind).toBe("status");

    const slowRemoteProvider = makeProvider("claudeAgent", {
      updateState: {
        status: "running",
        startedAt: new Date(NOW - UNIFIED_UPDATE_SLOW_AFTER_MS - 60_000).toISOString(),
        finishedAt: null,
        message: null,
        output: null,
      },
    });
    const slow = deriveUnifiedUpdateModel(
      baseInput({
        providersByEnvironment: new Map([[REMOTE_ENV, [slowRemoteProvider]]]),
      }),
    );
    expect(slow.glyph).toBe("slow");
    expect(slow.hasSlowActivity).toBe(true);
    expect(slow.peekCandidate).toBeNull();
    expect(slow.deviceGroups).toHaveLength(1);
    expect(slow.deviceGroups[0]!.label).toBe("Mac mini");
    expect(slow.deviceGroups[0]!.items[0]!.status).toBe("slow");
    expect(slow.deviceGroups[0]!.items[0]!.elapsedLabel).toBe("4m");
  });

  it("triggers Auto-Peek for countdown with pure numeric seconds and drains progress ratio", () => {
    const run: UpdateEverythingRun = {
      localVersion: "0.1.25",
      phase: "countdown",
      restartAt: NOW + 13_000,
      machines: [],
    };
    const model = deriveUnifiedUpdateModel(baseInput({ run, countdownDurationMs: 15_000 }));
    expect(model.glyph).toBe("countdown");
    expect(model.countdownSeconds).toBe(13);
    expect(model.progressRatio).toBeCloseTo(13 / 15, 2);
    expect(model.peekCandidate).toMatchObject({
      kind: "countdown",
      seconds: 13,
      version: "0.1.25",
      itemKeys: [`peek:countdown:${NOW + 13_000}`],
    });
  });

  it("unifies local and remote failures with individual peek keys, strict provider retry eligibility, and device conflict guards", () => {
    const failedClaude = makeProvider("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Checksum mismatch.",
        output: null,
      },
    });
    const readOnlyFailedCodex = makeProvider("codex", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Permission denied.",
        output: null,
      },
    });
    const remoteServerTarget: ServerUpdateTarget = {
      environmentId: REMOTE_ENV,
      serverLabel: "Mac mini",
      selfUpdate: "boot-service",
      targetVersion: "0.1.25",
    };
    const remoteFailure: RecentServerUpdateOutcome = {
      id: "server:remote-mini:failed:0.1.25:1",
      environmentId: REMOTE_ENV,
      serverLabel: "Mac mini",
      targetVersion: "0.1.25",
      status: "failed",
      message: "Connection timed out.",
      finishedAt: NOW - 1_000,
      target: remoteServerTarget,
    };

    const model = deriveUnifiedUpdateModel(
      baseInput({
        providersByEnvironment: new Map([
          [LOCAL_ENV, [failedClaude]],
          [REMOTE_ENV, [readOnlyFailedCodex]],
        ]),
        // Only local Claude is eligible; remote Codex has canUpdate=true on its advisory but is
        // excluded by command permissions, so it must NOT expose a no-op Retry button.
        retryableProviderKeys: new Set([providerRetryKey(LOCAL_ENV, failedClaude.instanceId)]),
        // Remote server retry is blocked while a provider upgrade is active on REMOTE_ENV.
        updatingProviderEnvironmentIds: new Set([REMOTE_ENV]),
        recentServerOutcomes: [remoteFailure],
      }),
    );

    expect(model.glyph).toBe("failed");
    expect(model.failureCount).toBe(3);
    expect(model.deviceGroups.map((group) => group.label)).toEqual([
      "This computer · MacBook Pro",
      "Mac mini",
    ]);
    expect(model.peekCandidate?.itemKeys).toHaveLength(3);
    // Only local Claude is retryable (remote Codex excluded by permissions, remote server blocked by provider upgrade).
    expect(model.retryAllActions).toHaveLength(1);
    expect(model.retryAllActions[0]).toMatchObject({
      kind: "provider",
      environmentId: LOCAL_ENV,
      instanceId: failedClaude.instanceId,
    });
  });

  it("surfaces unchanged remote provider with scoped providerTarget and ignores dismissed items", () => {
    const unchangedCodex = makeProvider("codex", {
      updateState: {
        status: "unchanged",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Installed version did not change.",
        output: null,
      },
    });
    const first = deriveUnifiedUpdateModel(
      baseInput({
        providersByEnvironment: new Map([[REMOTE_ENV, [unchangedCodex]]]),
      }),
    );
    expect(first.glyph).toBe("unchanged");
    expect(first.peekCandidate).toMatchObject({
      kind: "unchanged",
      title: "Codex still needs an update",
      providerTarget: {
        environmentId: REMOTE_ENV,
        instanceId: unchangedCodex.instanceId,
      },
    });

    const dismissed = deriveUnifiedUpdateModel(
      baseInput({
        providersByEnvironment: new Map([[REMOTE_ENV, [unchangedCodex]]]),
        dismissedKeys: new Set(
          first.peekCandidate?.kind === "unchanged" ? first.peekCandidate.dismissKeys : [],
        ),
      }),
    );
    expect(dismissed.glyph).toBe("idle");
    expect(dismissed.peekCandidate).toBeNull();
  });

  it("shows 3-second success Morph with zero Auto-Peek and hover summary", () => {
    const updatedClaude = makeProvider("claudeAgent", {
      version: "2.1.304",
      installedVersion: "2.1.304",
      updateState: {
        status: "succeeded",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: null,
        output: null,
      },
    });
    const model = deriveUnifiedUpdateModel(
      baseInput({
        providersByEnvironment: new Map([[LOCAL_ENV, [updatedClaude]]]),
      }),
    );
    expect(model.glyph).toBe("success");
    expect(model.peekCandidate).toBeNull();
    expect(model.hasInteractiveHub).toBe(false);
    expect(model.hoverPreview).toMatchObject({
      kind: "success",
      title: "Claude updated: v2.1.304",
    });
    expect(model.successAutoClearKeys).toHaveLength(1);
  });

  it("computes determinate batch ring progress and scopes failed batch server retries per device", () => {
    const run: UpdateEverythingRun = {
      localVersion: null,
      phase: "updating",
      restartAt: null,
      machines: [
        {
          environmentId: LOCAL_ENV,
          label: "MacBook Pro",
          updatesProviders: true,
          server: null,
          handedOffVersion: null,
          startedAt: NOW - 30_000,
          result: "done",
          failure: null,
          providerFailure: null,
        },
        {
          environmentId: REMOTE_ENV,
          label: "Mac mini",
          updatesProviders: false,
          server: {
            environmentId: REMOTE_ENV,
            serverLabel: "Mac mini",
            selfUpdate: "boot-service",
            targetVersion: "0.1.25",
          },
          handedOffVersion: null,
          startedAt: NOW - 20_000,
          result: "failed",
          failure: "ETIMEDOUT",
          providerFailure: null,
        },
      ],
    };
    const runMachines: ReadonlyArray<UpdateRunMachineView> = [
      { machine: run.machines[0]!, status: "done", restoredRetry: null },
      { machine: run.machines[1]!, status: "failed", restoredRetry: null },
    ];
    const model = deriveUnifiedUpdateModel(baseInput({ run, runMachines }));
    expect(model.glyph).toBe("failed");
    expect(model.deviceGroups[0]!.items[0]!).toMatchObject({
      batchEnvironmentId: REMOTE_ENV,
      retryAction: { kind: "batch-server", environmentId: REMOTE_ENV },
    });
  });
});

describe("sidebarUpdateSurface toast deduplication", () => {
  it("keeps provider RPC failures and disconnected-device outcomes in the toast list when sidebar anchor is visible", () => {
    const release = registerVisibleSidebarUpdateAnchor();
    try {
      const settledProvider = makeProvider("claudeAgent", {
        updateState: {
          status: "succeeded",
          startedAt: "2026-12-10T10:01:00.000Z",
          finishedAt: "2026-12-10T10:02:00.000Z",
          message: null,
          output: null,
        },
      });
      const settledRun: ProviderUpdateRun = {
        environmentId: LOCAL_ENV,
        machineLabel: "MacBook Pro",
        driver: ProviderDriverKind.make("claudeAgent"),
        instanceId: settledProvider.instanceId,
        result: AsyncResult.success({ providers: [settledProvider] }),
      };
      const disconnectedRun: ProviderUpdateRun = {
        environmentId: REMOTE_ENV,
        machineLabel: "Mac mini",
        driver: ProviderDriverKind.make("claudeAgent"),
        instanceId: settledProvider.instanceId,
        result: AsyncResult.success({ providers: [settledProvider] }),
      };
      const rpcFailedRun: ProviderUpdateRun = {
        environmentId: LOCAL_ENV,
        machineLabel: "MacBook Pro",
        driver: ProviderDriverKind.make("codex"),
        instanceId: ProviderInstanceId.make("codex"),
        result: AsyncResult.failure(Cause.fail(new Error("RPC offline"))),
      };

      expect(
        filterProviderRunsForToast([settledRun, disconnectedRun, rpcFailedRun], {
          isConnected: (environmentId) => environmentId === LOCAL_ENV,
        }),
      ).toEqual([disconnectedRun, rpcFailedRun]);
    } finally {
      release();
    }
  });

  it("keeps dismissed desktop errors, bridge rejections, and collapsed multi-provider failures as fallback toasts", () => {
    const release = registerVisibleSidebarUpdateAnchor();
    try {
      const desktopErrorState = makeDesktopState({
        status: "error",
        errorContext: "download",
        message: "HTTP 502",
      });
      // Dismissed desktop error (not actively displayed) must not suppress a new error toast.
      expect(shouldSuppressDesktopActionErrorToast("HTTP 502", desktopErrorState)).toBe(false);
      // Actively displayed desktop error suppresses only its own matching message, not a different bridge rejection.
      setActiveVisibleDesktopErrorMessage("HTTP 502");
      expect(shouldSuppressDesktopActionErrorToast("HTTP 502", desktopErrorState)).toBe(true);
      expect(shouldSuppressDesktopActionErrorToast("IPC rejected", desktopErrorState)).toBe(false);

      // Two failures collapsed onto a single failed batch row must keep the fallback toast.
      const collapsedMultiFailure = handleBatchUpdateResultToast(
        {
          localVersion: null,
          updatedServers: 0,
          updatedProviders: 0,
          failures: ["Mac mini · Claude: failed", "Mac mini · Codex: failed"],
          restarting: [],
        },
        { type: "error", title: "Update failed", description: "2 failures" },
        {
          suppressIfSidebarVisible: true,
          failedRunRowCount: 1,
          localFailuresCount: 0,
          desktopState: makeDesktopState(),
        },
      );
      expect(collapsedMultiFailure).toBe(false);

      // Single server failure represented by its own failed row suppresses duplicate toast.
      const representedServerFailure = handleBatchUpdateResultToast(
        {
          localVersion: null,
          updatedServers: 0,
          updatedProviders: 0,
          failures: ["Mac mini: ETIMEDOUT"],
          restarting: [],
        },
        { type: "error", title: "Update failed", description: "Mac mini: ETIMEDOUT" },
        {
          suppressIfSidebarVisible: true,
          failedRunRowCount: 1,
          localFailuresCount: 0,
          desktopState: makeDesktopState(),
        },
      );
      expect(representedServerFailure).toBe(true);
    } finally {
      release();
    }
  });

  it("decides standalone server toast fallback from visibility at settlement time", () => {
    const target: ServerUpdateTarget = {
      environmentId: REMOTE_ENV,
      serverLabel: "Mac mini",
      selfUpdate: "boot-service",
      targetVersion: "0.1.25",
    };
    const release = registerVisibleSidebarUpdateAnchor();
    expect(
      reportServerUpdateOutcome(
        {
          environmentId: REMOTE_ENV,
          serverLabel: "Mac mini",
          targetVersion: "0.1.25",
          status: "succeeded",
          message: "Reconnected.",
          finishedAt: NOW,
          target,
        },
        { quiet: false },
      ),
    ).toBe(false);

    release();
    expect(
      reportServerUpdateOutcome(
        {
          environmentId: REMOTE_ENV,
          serverLabel: "Mac mini",
          targetVersion: "0.1.25",
          status: "succeeded",
          message: "Reconnected.",
          finishedAt: NOW + 1,
          target,
        },
        { quiet: false },
      ),
    ).toBe(true);
  });

  it("blocks provider retry while a standalone server update or active batch restart is running on the same device", () => {
    const failedLocal = makeProvider("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Checksum failed.",
        output: null,
      },
    });
    const failedRemote = makeProvider("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Checksum failed.",
        output: null,
      },
    });

    const model = deriveUnifiedUpdateModel(
      baseInput({
        machines: [
          {
            environmentId: LOCAL_ENV,
            label: "MacBook Pro",
            hostedByThisApp: true,
            connected: true,
            updateState: { status: "idle" },
          },
          {
            environmentId: REMOTE_ENV,
            label: "Mac mini",
            hostedByThisApp: false,
            connected: true,
            updateState: {
              status: "running",
              stage: "downloading",
              fromVersion: "0.1.24",
              targetVersion: "0.1.25",
            },
          },
        ],
        providersByEnvironment: new Map([
          [LOCAL_ENV, [failedLocal]],
          [REMOTE_ENV, [failedRemote]],
        ]),
        retryableProviderKeys: new Set([
          providerRetryKey(LOCAL_ENV, failedLocal.instanceId),
          providerRetryKey(REMOTE_ENV, failedRemote.instanceId),
        ]),
      }),
    );

    const localGroup = model.deviceGroups.find((group) => group.id === LOCAL_ENV);
    const remoteGroup = model.deviceGroups.find((group) => group.id === REMOTE_ENV);
    expect(localGroup?.items.find((item) => item.kind === "provider")?.retryAction).toMatchObject({
      kind: "provider",
      environmentId: LOCAL_ENV,
    });
    expect(remoteGroup?.items.find((item) => item.kind === "provider")?.retryAction).toBeNull();
    expect(model.retryAllActions).toEqual([
      {
        kind: "provider",
        environmentId: LOCAL_ENV,
        instanceId: failedLocal.instanceId,
        driver: failedLocal.driver,
      },
    ]);
  });

  it("checks remaining provider failures on a device and reconciles batch machine providerFailure", () => {
    const failedClaude = makeProvider("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Claude failed.",
        output: null,
      },
    });
    const failedCodex = makeProvider("codex", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Codex failed.",
        output: null,
      },
    });

    expect(
      hasRemainingProviderFailureOnDevice(
        [failedClaude, failedCodex],
        "2026-12-10T10:00:00.000Z",
        new Set([failedClaude.instanceId]),
      ),
    ).toBe(true);
    expect(
      hasRemainingProviderFailureOnDevice(
        [failedClaude, failedCodex],
        "2026-12-10T10:00:00.000Z",
        new Set([failedClaude.instanceId, failedCodex.instanceId]),
      ),
    ).toBe(false);

    const remoteTarget: ServerUpdateTarget = {
      environmentId: REMOTE_ENV,
      serverLabel: "Mac mini",
      selfUpdate: "boot-service",
      targetVersion: "0.1.25",
    };
    try {
      // Case 1: server + provider both failed -> clearing providerFailure keeps server failure retryable.
      setUpdateEverythingRun(() => ({
        localVersion: null,
        phase: "updating",
        restartAt: null,
        machines: [
          {
            environmentId: REMOTE_ENV,
            label: "Mac mini",
            updatesProviders: true,
            server: remoteTarget,
            handedOffVersion: null,
            startedAt: NOW - 10_000,
            result: "failed",
            failure: "Server timed out.",
            providerFailure: "Claude failed.",
          },
        ],
      }));
      clearBatchMachineProviderFailure(REMOTE_ENV);
      expect(readUpdateEverythingRun()?.machines[0]).toMatchObject({
        environmentId: REMOTE_ENV,
        result: "failed",
        failure: "Server timed out.",
        providerFailure: null,
      });

      // Case 2: server already succeeded (server: null) + provider failed -> clearing settles and closes run.
      setUpdateEverythingRun(() => ({
        localVersion: null,
        phase: "updating",
        restartAt: null,
        machines: [
          {
            environmentId: REMOTE_ENV,
            label: "Mac mini",
            updatesProviders: true,
            server: null,
            handedOffVersion: null,
            startedAt: NOW - 10_000,
            result: "failed",
            failure: "Claude failed.",
            providerFailure: "Claude failed.",
          },
        ],
      }));
      clearBatchMachineProviderFailure(REMOTE_ENV);
      expect(readUpdateEverythingRun()).toBeNull();
    } finally {
      setUpdateEverythingRun(() => null);
    }
  });

  it("surfaces a manual AppImage update notice quietly on L0 and inside the hub", () => {
    const model = deriveUnifiedUpdateModel(
      baseInput({
        desktopState: null,
        manualUpdate: { version: "0.1.25", channel: "latest" },
      }),
    );

    expect(model.glyph).toBe("manual");
    expect(model.ariaLabel).toBe("Manual update required");
    expect(model.hasInteractiveHub).toBe(true);
    expect(model.hasVisibleStatus).toBe(true);
    expect(model.peekCandidate).toBeNull();
    expect(model.hubSummary).toBe("1 needs action");
    expect(model.hoverPreview).toMatchObject({
      kind: "status",
      rows: [
        {
          id: "desktop:manual:0.1.25",
          label: "Bottega desktop 0.1.25",
          statusText: "Update 0.1.25 available",
          tone: "unchanged",
        },
      ],
    });
    expect(model.deviceGroups[0]?.items).toEqual([
      expect.objectContaining({
        id: "desktop:manual:0.1.25",
        status: "manual",
        versionLabel: "0.1.25",
        canDismiss: true,
        manualUpdate: { version: "0.1.25", channel: "latest" },
      }),
    ]);
  });
});
