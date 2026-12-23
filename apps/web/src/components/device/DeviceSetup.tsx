import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DevicePlatform, DeviceServiceState } from "@t3tools/contracts/device";
import { Check } from "lucide-react";
import { mSource, msg, T, useGT } from "gt-react";

// bottega: Delegate setup UI to Bottega's streamlined mode-selection dialog.
import { BottegaDeviceSetup } from "~/bottega/device/BottegaDeviceSetup";
import { Spinner } from "~/components/ui/spinner";
import type { MessageResolver } from "~/i18n/messages";

const platformName = (platform: DevicePlatform) => (platform === "ios" ? "iOS" : "Android");

/** Platforms whose latest listing on a ready host may be missing devices. */
export const incompleteListings = (
  status: DeviceServiceState["hostStatuses"][string] | undefined,
) =>
  (["ios", "android"] as const).filter(
    (platform) =>
      status?.status === "ready" &&
      (status.incompletePlatforms?.includes(platform) ||
        (platform === "android" && status.androidDiscoveryIncomplete === true)),
  );

export const isAndroidDiscoveryUncertain = (state: DeviceServiceState) =>
  Object.values(state.hostStatuses).some((status) =>
    incompleteListings(status).includes("android"),
  );

/**
 * `hostStatus` only tracks this machine. A machine without simulator tooling never
 * starts its own hub, so setup and the panel must also count remote device hosts.
 */
export function deviceHubReadiness(state: DeviceServiceState) {
  const statuses = Object.values(state.hostStatuses).map((host) => host.status);
  const ready = state.hostStatus === "ready" || statuses.includes("ready");
  const busy =
    !ready &&
    [state.hostStatus, ...statuses].some(
      (status) => status === "installing" || status === "starting",
    );
  return { ready, busy };
}

/** Components pass `useMessages()` so the message follows a language switch. */
export function platformSetupStatus(
  state: DeviceServiceState,
  platform: DevicePlatform,
  resolve: MessageResolver = mSource,
) {
  const hasDevices = state.devices.some((device) => device.platform === platform);
  if (platform === "android" && !hasDevices && isAndroidDiscoveryUncertain(state)) {
    return {
      ready: false,
      message: resolve(
        msg("The Android device list may be incomplete. Check the device host and try again."),
      ),
    };
  }
  const availabilities = state.hosts.flatMap((host) =>
    host.platforms
      .filter((candidate) => candidate.platform === platform)
      .map((candidate) => ({ ...candidate, host })),
  );
  const supportingHosts = availabilities
    .filter((candidate) => candidate.available)
    .map((candidate) => candidate.host);
  if (supportingHosts.length === 0) {
    return {
      ready: false,
      message:
        availabilities[0]?.reason ??
        resolve(msg`${{ platform: platformName(platform) }} support was not detected.`),
    };
  }
  const readyHosts = supportingHosts.filter(
    (host) =>
      state.hostStatuses[host.id]?.status === "ready" ||
      (host.kind === "local" && state.hostStatus === "ready"),
  );
  if (readyHosts.length > 0 && !hasDevices) {
    if (
      readyHosts.some((host) =>
        state.hostStatuses[host.id]?.incompletePlatforms?.includes(platform),
      )
    ) {
      return {
        ready: false,
        message: resolve(
          msg`No ${{ platform: platformName(platform) }} devices were listed because device discovery reported a problem.`,
        ),
      };
    }
    return {
      ready: false,
      message:
        platform === "ios"
          ? resolve(
              msg(
                "Xcode is installed, but no iOS Simulator is available. Install a runtime in Xcode Settings → Components.",
              ),
            )
          : resolve(
              msg(
                "The Android SDK is installed, but no Android device was found. Connect a phone with USB debugging on, or create a virtual device in Android Studio → Device Manager.",
              ),
            ),
    };
  }
  const remoteHost = supportingHosts.every((host) => host.kind !== "local")
    ? supportingHosts[0]
    : undefined;
  const host = remoteHost?.label;
  return {
    ready: true,
    message:
      remoteHost?.kind === "eas"
        ? platform === "ios"
          ? resolve(msg`${{ host }} starts iOS Simulators in the cloud with Expo Simulators.`)
          : resolve(msg`${{ host }} starts Android emulators in the cloud with Expo Simulators.`)
        : platform === "ios"
          ? host
            ? resolve(msg`Xcode and iOS Simulator are available on ${{ host }}.`)
            : resolve(msg("Xcode and iOS Simulator are available."))
          : host
            ? resolve(msg`The Android SDK and Emulator are available on ${{ host }}.`)
            : resolve(msg("The Android SDK is available.")),
  };
}

// bottega: Delegate setup UI to Bottega's redesigned device setup dialog.
export function DeviceSetup(props: {
  readonly environmentId: EnvironmentId;
  readonly state: DeviceServiceState;
  readonly onComplete?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
}) {
  return <BottegaDeviceSetup {...props} />;
}

export function DeviceHubSetupStatus({
  state,
  pending,
  compact = false,
}: {
  readonly state: DeviceServiceState;
  readonly pending: boolean;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  if (!pending && !deviceHubReadiness(state).ready) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      {pending ? <Spinner size="xs" /> : <Check className="size-3 text-success" />}
      {pending
        ? state.hostStatus === "installing"
          ? compact
            ? gt`Installing…`
            : gt`Installing device hub…`
          : state.hostStatus === "starting"
            ? compact
              ? gt`Starting…`
              : gt`Starting device hub…`
            : compact
              ? gt`Updating…`
              : gt`Updating device hub…`
        : gt`Device hub is ready.`}
    </p>
  );
}

export function AgentDeviceSetupStatus(props: {
  readonly state: DeviceServiceState;
  readonly pending: boolean;
  readonly compact?: boolean;
}) {
  const gt = useGT();
  if (props.pending) {
    const label =
      props.state.hostStatus === "installing"
        ? props.compact
          ? gt`Installing…`
          : gt`Installing agent tools…`
        : props.state.hostStatus === "starting"
          ? props.compact
            ? gt`Starting…`
            : gt`Starting agent tools…`
          : props.compact
            ? gt`Updating…`
            : gt`Updating agent access…`;
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner size="xs" />
        {label}
      </p>
    );
  }
  if (
    props.state.agentAccessEnabled &&
    deviceHubReadiness(props.state).ready &&
    props.state.hosts.some((host) => host.agentDeviceInstalled)
  ) {
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
        <Check className="size-3 text-success" />
        <T>Agent tools are ready.</T>
      </p>
    );
  }
  return null;
}
