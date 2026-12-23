/**
 * [INPUT]: DeviceServiceState and ScopedProjectRef from @t3tools/contracts.
 * [OUTPUT]: Pure state derivation and prompt builders for the redesigned Bottega device setup dialog.
 * [POS]: Logic layer beneath apps/web/src/bottega/device/BottegaDeviceSetup.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  LOCAL_DEVICE_HOST_ID,
  type DeviceHostId,
  type DeviceServiceState,
} from "@t3tools/contracts/device";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";

export function deviceSetupReadiness(state: DeviceServiceState): {
  readonly ready: boolean;
  readonly busy: boolean;
} {
  const statuses = Object.values(state.hostStatuses).map((host) => host.status);
  const ready = state.hostStatus === "ready" || statuses.includes("ready");
  const busy =
    !ready &&
    [state.hostStatus, ...statuses].some(
      (status) => status === "installing" || status === "starting",
    );
  return { ready, busy };
}

export type DeviceControlMode = "agent" | "manual";

export type DeviceSetupPendingAction = "enable" | "retry" | "recheck" | null;

export type DeviceSetupErrorKind = "hub" | "agent" | "remote";

export interface DeviceSetupError {
  readonly kind: DeviceSetupErrorKind;
  readonly hostId?: DeviceHostId;
  readonly hostLabel?: string;
  readonly detail: string | null;
}

export type DeviceSetupScreen = "choice" | "no-tools" | "progress" | "error";

/**
 * True only when hosts have reported platform availability and none has an available simulator
 * platform (nor any discovered device). Unprobed remote hosts start with an empty platforms list
 * and are not treated as missing tools.
 */
export function hasNoAvailableSimulators(state: DeviceServiceState): boolean {
  if (state.devices.length > 0) return false;
  if (state.hosts.length === 0) return false;
  return state.hosts.every(
    (host) => host.platforms.length > 0 && !host.platforms.some((platform) => platform.available),
  );
}

const isAgentErrorMessage = (detail: string | null): boolean =>
  detail !== null && /\bagent[-_ ]?device\b|agent tools?/i.test(detail);

/**
 * Extracts a blocking startup or host-connection failure for the setup dialog.
 */
export function extractDeviceSetupError(
  state: DeviceServiceState,
  options: {
    readonly commandError: string | null;
    readonly requestedAgentAccess: boolean;
  },
): DeviceSetupError | null {
  if (options.commandError !== null) {
    const trimmed = options.commandError.trim();
    const detail = trimmed.length > 0 ? trimmed : null;
    return {
      kind: options.requestedAgentAccess && isAgentErrorMessage(detail) ? "agent" : "hub",
      detail,
    };
  }
  if (state.hostStatus === "disabled") return null;

  const { ready } = deviceSetupReadiness(state);
  const localHost = state.hosts.find((host) => host.id === LOCAL_DEVICE_HOST_ID);
  const localStatus = state.hostStatuses[LOCAL_DEVICE_HOST_ID];
  const localFailed = state.hostStatus === "failed" || localStatus?.status === "failed";
  if (localFailed && !ready) {
    const detail = localStatus?.detail ?? state.hostStatusDetail ?? null;
    return {
      kind: options.requestedAgentAccess && isAgentErrorMessage(detail) ? "agent" : "hub",
      ...(localHost ? { hostId: localHost.id, hostLabel: localHost.label } : {}),
      detail,
    };
  }

  if (!ready) {
    for (const host of state.hosts) {
      const status = state.hostStatuses[host.id];
      if (status?.status === "failed") {
        const detail = status.detail ?? null;
        return {
          kind: host.kind === "local" ? "hub" : "remote",
          hostId: host.id,
          hostLabel: host.label,
          detail,
        };
      }
    }
  }

  return null;
}

export function resolveDeviceSetupScreen(input: {
  readonly state: DeviceServiceState;
  readonly busy: boolean;
  readonly pending: DeviceSetupPendingAction;
  readonly error: DeviceSetupError | null;
  readonly dismissedError: boolean;
}): DeviceSetupScreen {
  if (
    input.pending === "enable" ||
    input.pending === "retry" ||
    (input.busy && input.pending !== "recheck")
  ) {
    return "progress";
  }
  if (input.error !== null && !input.dismissedError) {
    return "error";
  }
  if (hasNoAvailableSimulators(input.state)) {
    return "no-tools";
  }
  return "choice";
}

export function resolveDeviceSetupProjectRef(input: {
  readonly environmentId: EnvironmentId;
  readonly activeThreadProject: ScopedProjectRef | null;
  readonly activeDraftProject: ScopedProjectRef | null;
  readonly defaultProjectRef: ScopedProjectRef | null;
  readonly projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly archivedAt?: string | null | undefined;
  }>;
}): ScopedProjectRef | null {
  const candidates = [input.activeThreadProject, input.activeDraftProject, input.defaultProjectRef];
  for (const candidate of candidates) {
    if (candidate && candidate.environmentId === input.environmentId) {
      return candidate;
    }
  }
  const sameEnvProject = input.projects.find(
    (project) => project.environmentId === input.environmentId && project.archivedAt == null,
  );
  if (sameEnvProject) {
    return {
      environmentId: sameEnvProject.environmentId,
      projectId: sameEnvProject.id,
    };
  }
  return input.activeThreadProject ?? input.activeDraftProject ?? input.defaultProjectRef;
}

export function buildDeviceSetupFixPrompt(input: {
  readonly promptLead: string;
  readonly detail: string | null;
}): string {
  const trimmedDetail = input.detail?.trim() ?? "";
  if (trimmedDetail.length === 0) return input.promptLead;
  return `${input.promptLead}\n\n${trimmedDetail}`;
}
