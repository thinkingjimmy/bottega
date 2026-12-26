/**
 * [INPUT]: Selected ConnectDeviceItem, host capabilities, WSL state, delegation state, outgoing availability reason, and direction/delegation/retry/sign-in/rename/update/kick/open callbacks.
 * [OUTPUT]: Flush attached Detail Panel below the unified Connect device map/list (Option D direction cards with outgoing-unavailable guard & recovery notice, cross-computer agent delegation controls, calm offline/connecting recovery strip, and incompatible notice).
 * [POS]: Lower half of the finalized 14px Connect container (straight 1px seam, no inner divider, no close button, borderless ghost "...").
 * [PROTOCOL]: Update this header when making changes.
 */

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import {
  availableDirectionsForRole,
  type ConnectDirection,
  isDirectionDisabled,
  splitHostDisplayName,
} from "@t3tools/shared/bottega/connect";
import {
  connectionErrorText,
  type EnvironmentServerConfig,
} from "@t3tools/client-runtime/connection";
import type { ServerUpdateState } from "@t3tools/client-runtime/state/server";
import type { AuthMcpClientAccess } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, EllipsisIcon, ExternalLinkIcon, PencilIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";

import {
  type RemoteControlOperation,
  type RemoteControlTurnOffResult,
} from "~/bottega/access/AccessAccount";
import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import { RetryConnectionButton } from "~/bottega/composer/RetryConnectionButton";
import {
  ConnectionDiagnosisPanel,
  useConnectionDiagnosis,
} from "~/components/settings/ConnectionDiagnosisDetails";
import { ServerUpdateAction, ServerUpdateProgress } from "~/components/ServerUpdateAction";
import type { RemoteControlState } from "~/bottega/access/remoteControlState";
import { Button } from "~/components/ui/button";
import { RadioGroup } from "~/components/ui/radio-group";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { configuredHostedAppUrl, isHostedStaticApp } from "~/hostedPairing";
import { cn } from "~/lib/utils";
import type { EnvironmentPresentation } from "~/state/environments";
import { resolveServerSelfUpdateCapability, supportsDesktopAppUpdate } from "~/versionSkew";
import { ConnectDelegationSection } from "./ConnectDelegationSection";
import type { ConnectDelegationRow } from "./connectDelegation.logic";
import { ConnectDeviceGlyph, type ConnectGlyphKind } from "./ConnectDeviceIcons";
import {
  connectDevicePeerOfflineLabel,
  canConnectOutgoing,
  canSignOutConnectDevice,
  CONNECT_PICKABLE_ICONS,
  type ConnectDeviceItem,
  type ConnectOutgoingUnavailableReason,
  showsRemoteControlOff,
} from "./connectDevices.logic";
import { ConnectHostWslSection } from "./ConnectHostWslSection";
import { ConnectRemoteControlRow } from "./ConnectRemoteControlRow";

function DirectionOptionTile({
  direction,
  active,
  disabled,
  hostIcon,
  peerIcon,
  peerFirst,
  label,
  description,
}: {
  readonly direction: ConnectDirection;
  readonly active: boolean;
  readonly disabled: boolean;
  readonly hostIcon: ConnectGlyphKind;
  readonly peerIcon: ConnectGlyphKind;
  readonly peerFirst: boolean;
  readonly label: string;
  readonly description: string;
}) {
  const titleId = useId();
  const descId = useId();
  const arrow =
    direction === "both"
      ? "⇄"
      : direction === "outgoing"
        ? "→"
        : direction === "incoming"
          ? peerFirst
            ? "→"
            : "←"
          : "×";
  const isOff = direction === "disconnected";

  const hostGlyph = (
    <ConnectDeviceGlyph kind={hostIcon} className="size-4 shrink-0" strokeWidth={1.9} />
  );
  const peerGlyph = (
    <ConnectDeviceGlyph kind={peerIcon} className="size-3.75 shrink-0" strokeWidth={1.9} />
  );

  return (
    <RadioPrimitive.Root
      value={direction}
      disabled={disabled}
      nativeButton
      render={<button type="button" />}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={cn(
        "flex cursor-pointer flex-col items-start gap-1.5 rounded-lg border px-3.5 py-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45",
        active
          ? "border-foreground bg-card text-foreground ring-1 ring-inset ring-foreground"
          : "border-border bg-muted/30 text-foreground hover:border-foreground/35 hover:bg-muted/50",
      )}
    >
      <div className="flex w-full items-center gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex shrink-0 items-center gap-1.25",
            active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {peerFirst ? peerGlyph : hostGlyph}
          <span
            className={cn(
              "text-xs leading-none font-bold",
              isOff ? "font-normal text-muted-foreground" : "text-success-foreground",
            )}
          >
            {arrow}
          </span>
          {peerFirst ? hostGlyph : peerGlyph}
        </span>
        <span
          id={titleId}
          className={cn(
            "text-xs",
            active
              ? "font-semibold text-foreground"
              : isOff
                ? "font-medium text-muted-foreground"
                : "font-medium text-foreground",
          )}
        >
          {label}
        </span>
      </div>
      <span id={descId} className="text-xs leading-relaxed text-muted-foreground">
        {description}
      </span>
    </RadioPrimitive.Root>
  );
}

function OfflineRecoveryStripShell({
  device,
  hasDiagnosis,
  diagnosisHeadline,
  detailsOpen,
  onToggleDetails,
  retryControl,
  diagnosisPanel,
}: {
  readonly device: ConnectDeviceItem;
  readonly hasDiagnosis: boolean;
  readonly diagnosisHeadline?: string | null;
  readonly detailsOpen: boolean;
  readonly onToggleDetails: () => void;
  readonly retryControl: ReactNode;
  readonly diagnosisPanel: ReactNode;
}) {
  const gt = useGT();
  const isReconnecting = device.status === "reconnecting";
  const isConnecting = device.status === "connecting" || isReconnecting;
  const isBlockedError = device.environment?.connection.phase === "error";
  const isWarning = isConnecting || device.connectRefusal != null || isBlockedError;

  const recovery =
    device.connectRefusal == null && isConnecting
      ? device.environment?.connection.recovery?.issue
      : null;
  const heading = recovery
    ? connectDevicePeerOfflineLabel(device, gt)
    : device.connectRefusal === "signed_out"
      ? gt`This computer was signed out on ${{ device: device.name }}`
      : device.connectRefusal === "disconnected"
        ? gt`${{ device: device.name }} disconnected this computer`
        : isReconnecting
          ? gt`Reconnecting…`
          : isConnecting
            ? gt`Connecting to ${{ device: device.name }}…`
            : isBlockedError
              ? (diagnosisHeadline ?? gt`Can’t connect to ${{ device: device.name }}`)
              : connectDevicePeerOfflineLabel(device, gt);

  const description =
    recovery === "authorization"
      ? gt`Connection authorization is unavailable. Bottega will retry automatically.`
      : recovery === "syncing"
        ? gt`Showing cached threads until the update finishes.`
        : device.connectRefusal === "signed_out"
          ? gt`Sign out of your account and sign in again on this computer to reconnect.`
          : device.connectRefusal === "disconnected"
            ? gt`Open Connect settings on ${{ device: device.name }} to allow this computer again.`
            : isConnecting && !recovery
              ? gt`Trying to reconnect. You can browse cached chats while it connects, or retry now.`
              : isBlockedError
                ? gt`Automatic reconnect is paused. Open connection details to see what to try.`
                : gt`Bottega will retry automatically. Cached chats stay available.`;

  return (
    <div className="mx-4 mb-4 overflow-hidden rounded-lg border border-border bg-muted/35">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
        <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
          <p className="flex items-center gap-2 text-xs font-semibold text-foreground">
            {isWarning ? (
              <span aria-hidden="true" className="size-1.75 shrink-0 rounded-full bg-warning" />
            ) : (
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full border-2 border-muted-foreground"
              />
            )}
            <span>{heading}</span>
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            <span>{description}</span>
            {hasDiagnosis ? (
              <>
                {" "}
                <button
                  type="button"
                  aria-expanded={detailsOpen}
                  onClick={onToggleDetails}
                  className="inline-flex cursor-pointer items-center gap-0.5 rounded-sm align-baseline font-medium text-foreground/80 transition-colors outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span>
                    <T>Connection details</T>
                  </span>
                  <ChevronDownIcon
                    aria-hidden="true"
                    className={cn(
                      "size-3 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                      detailsOpen && "rotate-180",
                    )}
                  />
                </button>
              </>
            ) : null}
          </p>
        </div>

        {retryControl && recovery !== "syncing" && recovery !== "authorization" ? (
          <div className="flex shrink-0 items-center gap-1.5">{retryControl}</div>
        ) : null}
      </div>

      {detailsOpen && diagnosisPanel ? (
        <div className="border-t border-border bg-card px-3.5 py-3 [&>div]:mt-0 [&>div]:border-t-0 [&>div]:pt-0">
          {diagnosisPanel}
        </div>
      ) : null}
    </div>
  );
}

function DiagnosedOfflineRecoveryStrip({
  device,
  environment,
  onRetryDevice,
}: {
  readonly device: ConnectDeviceItem;
  readonly environment: EnvironmentPresentation;
  readonly onRetryDevice: (environmentId: EnvironmentId) => Promise<void>;
}) {
  const gt = useGT();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { diagnosis } = useConnectionDiagnosis(environment);

  return (
    <OfflineRecoveryStripShell
      device={device}
      hasDiagnosis={diagnosis !== null}
      diagnosisHeadline={diagnosis?.headline ?? null}
      detailsOpen={detailsOpen}
      onToggleDetails={() => setDetailsOpen((open) => !open)}
      retryControl={
        <RetryConnectionButton
          environmentId={environment.environmentId}
          label={gt`Retry now`}
          size="xs"
          variant="outline"
          onRetry={() => onRetryDevice(environment.environmentId)}
        />
      }
      diagnosisPanel={
        diagnosis ? (
          <ConnectionDiagnosisPanel
            environmentId={environment.environmentId}
            hostLabel={device.name}
            diagnosis={diagnosis}
            onRetry={null}
            onAddRoute={null}
          />
        ) : null
      }
    />
  );
}

export function ConnectDeviceDetailPanel({
  device,
  host,
  hostConfig,
  hostControllerOnly,
  mcpUrl,
  updatingState,
  delegationRows = [],
  layout = "stacked",
  hasAccountSession = true,
  outgoingUnavailableReason = null,
  onSignIn,
  onRetrySignIn,
  onRefreshDiscovery,
  onSetDirection,
  onSetDelegation,
  onDisableDelegation,
  onRetryDevice,
  onSaveIdentity,
  onApprovePending,
  onDenyPending,
  onCopyMcpUrl,
  onCopyDiagnosticId,
  onSignOutDevice,
  canRename = true,
  signOutResolvable = true,
  hostRemoteControlOff = false,
  hostRemoteControlPaused = false,
  remoteControl,
  onTurnOffDeviceRemoteControl,
}: {
  readonly device: ConnectDeviceItem | null;
  readonly host: ConnectDeviceItem | null;
  readonly hostConfig: EnvironmentServerConfig | null;
  readonly hostControllerOnly: boolean;
  readonly mcpUrl: string | null;
  readonly updatingState: ServerUpdateState | null;
  readonly delegationRows?: ReadonlyArray<ConnectDelegationRow>;
  readonly layout?: "stacked" | "split";
  readonly hasAccountSession?: boolean;
  readonly outgoingUnavailableReason?: ConnectOutgoingUnavailableReason | null;
  readonly onSignIn?: (() => void) | undefined;
  readonly onRetrySignIn?: (() => void) | undefined;
  readonly onRefreshDiscovery?: (() => void) | undefined;
  readonly onSetDirection: (
    device: ConnectDeviceItem,
    direction: ConnectDirection,
  ) => Promise<void>;
  readonly onSetDelegation?: (
    row: ConnectDelegationRow,
    access: AuthMcpClientAccess,
  ) => Promise<void>;
  readonly onDisableDelegation?: (row: ConnectDelegationRow) => Promise<void>;
  readonly onRetryDevice: (environmentId: EnvironmentId) => Promise<void>;
  readonly onSaveIdentity: (
    device: ConnectDeviceItem,
    patch: { readonly name: string; readonly icon?: EnvironmentMachineKind },
  ) => Promise<void>;
  readonly onApprovePending: (device: ConnectDeviceItem) => Promise<void>;
  readonly onDenyPending: (device: ConnectDeviceItem) => Promise<void>;
  readonly onCopyMcpUrl: (url: string) => void;
  readonly onCopyDiagnosticId: (id: string) => void;
  readonly onSignOutDevice: (device: ConnectDeviceItem) => Promise<boolean>;
  /** False when neither the peer nor a local host can persist a rename. */
  readonly canRename?: boolean;
  /** False when no identity or eligible connected host can resolve the sign-out target. */
  readonly signOutResolvable?: boolean;
  /** True while this computer's remote control is off; peers then have no incoming side. */
  readonly hostRemoteControlOff?: boolean;
  /** True while the account's plan pauses this computer; `hostRemoteControlOff` is true then. */
  readonly hostRemoteControlPaused?: boolean;
  /** Present only when the remote control row should show on this computer's card. */
  readonly remoteControl?:
    | {
        readonly state: RemoteControlState;
        /** The last turn-on was refused because the account's plan has ended. */
        readonly refusedByPlan?: boolean | undefined;
        /** This computer's own server reported the state. */
        readonly stateFromHost?: boolean | undefined;
        /** This client may turn a paused computer off. */
        readonly canWithdraw?: boolean | undefined;
        readonly busy: boolean;
        readonly unavailableReason: string | null;
        readonly onTurnOn: () => void;
        readonly onTurnOff: () => Promise<RemoteControlTurnOffResult>;
        readonly pending?: RemoteControlOperation | null | undefined;
      }
    | undefined;
  readonly onTurnOffDeviceRemoteControl?:
    | ((device: ConnectDeviceItem) => Promise<RemoteControlTurnOffResult>)
    | undefined;
  /** Starts work on another computer from this one; present only while this computer can open it. */
}) {
  const gt = useGT();
  const messages = useMessages();
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftIcon, setDraftIcon] = useState<EnvironmentMachineKind>("laptop");
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busyDirection, setBusyDirection] = useState(false);

  if (!device) {
    return (
      <div
        className={cn(
          "bg-card px-4 py-3 text-xs text-muted-foreground",
          layout === "split"
            ? "border-t border-border/80 md:border-t-0"
            : "border-t border-border/80",
        )}
      >
        <T>Select any device above to see its details, rename it, or adjust its connection.</T>
      </div>
    );
  }

  const hostSuffix = gt` (This computer)`;
  const hostNameParts =
    device.role === "host" ? splitHostDisplayName(device.name, hostSuffix) : null;
  const canPickComputerIcon =
    device.role === "host" || device.role === "computer" || device.role === "server";
  const canSignOut = canSignOutConnectDevice(device) && signOutResolvable;
  const showComputerMenuItems = device.role === "computer" || device.role === "server";
  const showMoreMenu =
    device.role !== "host" &&
    device.status !== "pending-approval" &&
    (showComputerMenuItems || canSignOut);
  const diagnosticId = device.traceId ?? device.environmentId ?? device.proofKeyThumbprint;
  const serverConfigForUpdate =
    device.role === "host" ? hostConfig : (device.environment?.serverConfig ?? null);
  const showUpdateButton =
    device.online &&
    device.updateVersion !== null &&
    device.environmentId !== null &&
    serverConfigForUpdate !== null &&
    updatingState?.status !== "running";

  const openRenameEditor = () => {
    setDraftName(device.name);
    setDraftIcon(
      device.icon === "phone" || device.icon === "tablet"
        ? "laptop"
        : CONNECT_PICKABLE_ICONS.includes(device.icon as (typeof CONNECT_PICKABLE_ICONS)[number])
          ? device.icon
          : "desktop",
    );
    setRenameOpen((open) => !open);
  };

  const handleRenameSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed || savingIdentity) return;
    setSavingIdentity(true);
    try {
      await onSaveIdentity(device, {
        name: trimmed,
        ...(canPickComputerIcon ? { icon: draftIcon } : {}),
      });
      setRenameOpen(false);
    } catch (error) {
      setSavingIdentity(false);
      throw error;
    }
    setSavingIdentity(false);
  };

  // bottega: for another computer whose remote control is off, the offline word is the
  // remote control state itself (its reachability is unknown); when it is online through
  // its incoming side the state appends as a separate item, as the host's line does.
  const peerRemoteControlOff =
    (device.role === "computer" || device.role === "server") && showsRemoteControlOff(device);
  const remoteControlOffLabel = gt`Remote control off`;
  const statusWord =
    device.role !== "host" && !device.compatible
      ? gt`Update required`
      : device.status === "pending-approval"
        ? gt`Waiting for approval`
        : device.status === "host-controller-only"
          ? gt`Controller only`
          : device.status === "disconnected"
            ? gt`Disconnected`
            : device.status === "connecting"
              ? gt`Connecting…`
              : device.status === "reconnecting"
                ? device.outgoingAvailability === "reconnecting"
                  ? gt`Reconnecting…`
                  : connectDevicePeerOfflineLabel(device, gt)
                : device.connectRefusal === "signed_out"
                  ? gt`Sign in again`
                  : device.connectRefusal === "disconnected"
                    ? gt`Disconnected there`
                    : device.status === "online"
                      ? gt`Online`
                      : peerRemoteControlOff
                        ? remoteControlOffLabel
                        : connectDevicePeerOfflineLabel(device, gt);

  // bottega: the off computer's two-choice tiles manage its incoming side, so they exist
  // only when there is one; an off computer that never used this computer has header + switch.
  const hasIncomingSide = device.incoming !== null || device.incomingBlocked;
  const directions =
    device.role === "computer" &&
    device.remoteControl === "off" &&
    !(showsRemoteControlOff(device) && hasIncomingSide)
      ? []
      : availableDirectionsForRole(device.role, device.remoteControl);
  // A computer whose remote control is off can only use this computer, so it keeps
  // the phone-style choice.
  const phoneStyleChoice =
    device.role === "phone" ||
    device.role === "tablet" ||
    (device.role === "computer" && device.remoteControl === "off");
  // The only grid left is the two-choice one (phones, tablets and off computers).
  const directionLabel = (dir: ConnectDirection): string =>
    dir === "incoming" ? gt`Uses this computer` : gt`Disconnect`;

  const directionDescription = (dir: ConnectDirection): string => {
    if (dir === "incoming") {
      return hostControllerOnly
        ? gt`This computer is set to only control other computers, so this device can't reach it.`
        : hostRemoteControlPaused
          ? gt`Remote control is paused on this computer, so this device can't reach it.`
          : hostRemoteControlOff
            ? gt`Remote control is off on this computer, so this device can't reach it.`
            : gt`This device can view projects and send tasks to this computer.`;
    }
    return gt`Pause access from this device. You can turn it back on anytime.`;
  };

  const isComputerOrServer = device.role === "computer" || device.role === "server";
  const outgoingAvailable = canConnectOutgoing(device, { hasAccountSession });
  const outgoingActive = device.direction === "both" || device.direction === "outgoing";
  const authBlockedOutgoing =
    isComputerOrServer &&
    device.compatible &&
    device.status !== "pending-approval" &&
    !outgoingAvailable &&
    (outgoingUnavailableReason === "signed-out" ||
      outgoingUnavailableReason === "sign-in-failed" ||
      outgoingUnavailableReason === "sign-in-unavailable" ||
      outgoingUnavailableReason === "account-mismatch");
  const showOfflineRecoveryStrip =
    isComputerOrServer &&
    device.compatible &&
    outgoingActive &&
    !authBlockedOutgoing &&
    (device.connectRefusal != null ||
      device.status === "offline" ||
      device.status === "connecting" ||
      device.status === "reconnecting");
  const subtitleParts = [
    device.os,
    showOfflineRecoveryStrip && device.status === "reconnecting" ? null : statusWord,
    device.version ? gt`Bottega ${{ version: device.version }}` : null,
    device.role === "host" && remoteControl?.state === "off" ? gt`Remote control off` : null,
    device.role === "host" && remoteControl?.state === "paused" ? gt`Remote control paused` : null,
    (peerRemoteControlOff || device.managedIssue === "remoteControlOff") &&
    statusWord !== remoteControlOffLabel
      ? remoteControlOffLabel
      : null,
    device.managedIssue === "remoteControlPaused" ? gt`Remote control paused` : null,
  ].filter(Boolean);

  const showDirectionGrid =
    directions.length > 0 &&
    device.compatible &&
    device.status !== "pending-approval" &&
    (!showOfflineRecoveryStrip || device.status === "online");
  const hostedStatic = isHostedStaticApp();
  const outgoingUnavailableNotice = (() => {
    if (
      (!showDirectionGrid && !authBlockedOutgoing) ||
      !isComputerOrServer ||
      outgoingAvailable ||
      !outgoingUnavailableReason
    ) {
      return null;
    }
    switch (outgoingUnavailableReason) {
      case "signed-out":
        return {
          message: gt`Sign in to your account on this computer to connect to ${{ device: device.name }} or use both ways.`,
          action: onSignIn
            ? { label: gt`Sign in`, variant: "default" as const, onClick: onSignIn }
            : null,
          externalUrl: null,
        };
      case "sign-in-failed":
        return {
          message: gt`Account sign-in did not load. Try again to connect to ${{ device: device.name }}.`,
          action: onRetrySignIn
            ? { label: gt`Try again`, variant: "default" as const, onClick: onRetrySignIn }
            : null,
          externalUrl: null,
        };
      case "sign-in-unavailable":
        return {
          message: hostedStatic
            ? gt`Account sign-in is unavailable here.`
            : gt`Open Bottega on this computer or in the web app to sign in and connect to ${{ device: device.name }}.`,
          action: null,
          externalUrl: hostedStatic ? null : configuredHostedAppUrl(),
        };
      case "account-mismatch":
        return {
          message: gt`This app is signed in to a different account, so this computer can't connect to ${{ device: device.name }}.`,
          action: null,
          externalUrl: null,
        };
      case "discovery-loading":
        return {
          message: gt`Checking whether ${{ device: device.name }} is available to connect…`,
          action: null,
          externalUrl: null,
        };
      case "discovery-error":
        return {
          message: gt`Can't load your other devices right now, so this computer can't connect to ${{ device: device.name }}.`,
          action: onRefreshDiscovery
            ? { label: gt`Retry`, variant: "outline" as const, onClick: onRefreshDiscovery }
            : null,
          externalUrl: null,
        };
      case "peer-unavailable":
        return {
          message: gt`${{ device: device.name }} isn't available for this computer to connect to right now.`,
          action: onRefreshDiscovery
            ? { label: gt`Retry`, variant: "outline" as const, onClick: onRefreshDiscovery }
            : null,
          externalUrl: null,
        };
    }
  })();

  // An old direction choice can still block a peer whose use is now automatic;
  // "Connect again" clears it in one step.
  const showConnectAgainNotice =
    isComputerOrServer &&
    device.remoteControl !== "off" &&
    device.status !== "pending-approval" &&
    device.compatible &&
    !outgoingUnavailableNotice &&
    (!outgoingActive || (device.incomingBlocked && !hostRemoteControlOff && !hostControllerOnly));

  const triggerDirectionChange = (dir: ConnectDirection) => {
    if (busyDirection || device.direction === dir) return;
    setBusyDirection(true);
    void onSetDirection(device, dir).finally(() => setBusyDirection(false));
  };

  return (
    <div
      className={cn(
        "relative bg-card",
        layout === "split" ? "border-t border-border md:border-t-0" : "border-t border-border",
      )}
    >
      {/* Header Row — NO inner horizontal divider below it and NO close X button */}
      <div className="flex items-center gap-2.5 px-4 py-3.5">
        <span className="flex size-[34px] shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
          <ConnectDeviceGlyph kind={device.icon} className="size-4" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            {hostNameParts ? (
              <span className="flex min-w-0 items-center">
                <span className="truncate">{hostNameParts.name}</span>
                <span className="shrink-0">{hostNameParts.suffix}</span>
              </span>
            ) : (
              <span className="truncate">{device.name}</span>
            )}
            {device.status !== "pending-approval" && canRename ? (
              <button
                type="button"
                aria-label={gt`Rename device`}
                onClick={openRenameEditor}
                className={cn(
                  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                  renameOpen && "bg-muted text-foreground",
                )}
              >
                <PencilIcon className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {subtitleParts.join(" · ")}
          </p>
        </div>

        {showUpdateButton && device.environmentId && device.updateVersion ? (
          <ServerUpdateAction
            size="sm"
            variant="default"
            environmentId={device.environmentId}
            serverLabel={device.name}
            selfUpdate={resolveServerSelfUpdateCapability(serverConfigForUpdate)}
            installation={serverConfigForUpdate.environment.capabilities.serverInstallation}
            desktopAppUpdate={supportsDesktopAppUpdate(serverConfigForUpdate)}
            targetVersion={device.updateVersion}
            label={gt`Update to ${{ version: device.updateVersion }}`}
          />
        ) : null}

        {showMoreMenu ? (
          <Menu>
            <MenuTrigger
              aria-label={gt`More actions`}
              render={<Button variant="ghost" size="icon-sm" />}
            >
              <EllipsisIcon className="size-4" aria-hidden="true" />
            </MenuTrigger>
            {/* bottega: the portalled menu escapes the clipping panel, so a header-only card
                still reaches its menu items. */}
            <MenuPopup align="end" className="w-[224px]">
              {showComputerMenuItems ? (
                <>
                  {/* bottega: a computer that reads as remote-control-off has no address to
                      copy, so the item goes instead of disabling. */}
                  {!showsRemoteControlOff(device) ? (
                    <MenuItem
                      disabled={!mcpUrl}
                      onClick={() => {
                        if (mcpUrl) onCopyMcpUrl(mcpUrl);
                      }}
                    >
                      <T>Copy address for other AI apps</T>
                    </MenuItem>
                  ) : null}
                  <MenuItem
                    disabled={!diagnosticId}
                    onClick={() => {
                      if (diagnosticId) onCopyDiagnosticId(diagnosticId);
                    }}
                  >
                    <T>Copy diagnostic ID</T>
                  </MenuItem>
                  {canSignOut ? <MenuSeparator /> : null}
                </>
              ) : null}
              {canSignOut ? (
                <MenuItem
                  variant="destructive"
                  onClick={() =>
                    setConfirmation({
                      title: gt`Sign ${{ device: device.name }} out of your account?`,
                      description: gt`It will be removed from all of your devices until you sign in on it again.`,
                      action: gt`Sign it out`,
                      run: async () => {
                        const complete = await onSignOutDevice(device);
                        if (!complete) setConfirmation(null);
                        return complete;
                      },
                    })
                  }
                >
                  <T>Sign it out of my account</T>
                </MenuItem>
              ) : null}
            </MenuPopup>
          </Menu>
        ) : null}
      </div>

      {/* Inline Rename + 4-Icon Picker */}
      {renameOpen ? (
        <form
          onSubmit={(event) => void handleRenameSubmit(event)}
          className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/45 px-3 py-2.5"
        >
          <span className="shrink-0 text-xs text-muted-foreground">
            <T>Name</T>
          </span>
          <input
            type="text"
            value={draftName}
            onChange={(event) => setDraftName(event.currentTarget.value)}
            aria-label={gt`Device name`}
            disabled={savingIdentity}
            className="h-[30px] min-w-[140px] flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:border-foreground"
          />
          {canPickComputerIcon ? (
            <div className="flex items-center gap-1" role="radiogroup" aria-label={gt`Device icon`}>
              {CONNECT_PICKABLE_ICONS.map((iconKind) => (
                <button
                  key={iconKind}
                  type="button"
                  role="radio"
                  aria-checked={draftIcon === iconKind}
                  onClick={() => setDraftIcon(iconKind)}
                  className={cn(
                    "flex size-[30px] cursor-pointer items-center justify-center rounded-md border transition-colors",
                    draftIcon === iconKind
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ConnectDeviceGlyph kind={iconKind} className="size-3.5" />
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="submit"
            disabled={savingIdentity || draftName.trim().length === 0}
            className="h-[30px] shrink-0 cursor-pointer rounded-md bg-foreground px-2.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <T>Save</T>
          </button>
        </form>
      ) : null}

      {/* Another computer with its remote control listed gets the same switch row this computer
          has, directly under the header; turning it off is confirmed here and can only be
          reversed at that computer. */}
      {isComputerOrServer &&
      (device.remoteControl === "on" || device.remoteControl === "off") &&
      hasAccountSession &&
      onTurnOffDeviceRemoteControl ? (
        <>
          <div aria-hidden="true" className="border-t border-border/60" />
          <ConnectRemoteControlRow
            subject="other-computer"
            peerName={device.name}
            environmentId={device.environmentId}
            state={device.remoteControl}
            busy={false}
            unavailableReason={null}
            onTurnOff={() => onTurnOffDeviceRemoteControl(device)}
            variant="panel"
          />
        </>
      ) : null}

      {updatingState && updatingState.status !== "idle" ? (
        <div className="px-4 pb-3">
          <ServerUpdateProgress state={updatingState} />
        </div>
      ) : null}

      {/* Calm Offline / Connecting Recovery Strip (Direction Selector Hidden) */}
      {showOfflineRecoveryStrip ? (
        device.environment ? (
          <DiagnosedOfflineRecoveryStrip
            device={device}
            environment={device.environment}
            onRetryDevice={onRetryDevice}
          />
        ) : (
          <OfflineRecoveryStripShell
            device={device}
            hasDiagnosis={false}
            detailsOpen={false}
            onToggleDetails={() => {}}
            retryControl={null}
            diagnosisPanel={null}
          />
        )
      ) : null}

      {/* Incompatible Version Calm Notice (Direction Selector Hidden) */}
      {!device.compatible && device.role !== "host" ? (
        <div className="mx-4 mb-4 flex items-start gap-2.5 rounded-lg border border-border bg-muted/35 px-3.5 py-3">
          <span aria-hidden="true" className="mt-1.25 size-2 shrink-0 rounded-full bg-warning" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground">
              {device.incompatibility === "client-outdated" ? (
                <T>Update Bottega on this computer</T>
              ) : device.incompatibility === "incompatible" ? (
                <T>Incompatible version of Bottega</T>
              ) : (
                <T>This computer is running an older version of Bottega</T>
              )}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {device.incompatibility === "client-outdated"
                ? device.version
                  ? gt`${{ device: device.name }} is running a newer version of Bottega (${{ version: device.version }}). Update Bottega on this computer to connect.`
                  : gt`${{ device: device.name }} is running a newer version of Bottega. Update Bottega on this computer to connect.`
                : device.incompatibility === "incompatible"
                  ? ((device.environment
                      ? connectionErrorText(device.environment.connection, messages)
                      : null) ??
                    gt`This computer and ${{ device: device.name }} are running incompatible versions of Bottega. Update Bottega to connect.`)
                  : device.version
                    ? gt`Version ${{ version: device.version }} can't connect right now. Open Bottega on ${{ device: device.name }} to update, and it will connect automatically.`
                    : gt`Open Bottega on ${{ device: device.name }} to update, and it will connect automatically.`}
            </p>
          </div>
        </div>
      ) : null}

      {/* Pending Device Approval Body */}
      {device.status === "pending-approval" && device.pendingRequest ? (
        <div className="flex flex-col gap-3 px-4 pt-0.5 pb-4">
          <p className="text-xs text-muted-foreground">
            <T>Check that the code on the other device matches before allowing it to connect:</T>
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
            <span
              data-broadcast-private
              className="font-mono text-base font-semibold tracking-widest text-foreground"
            >
              {device.pendingRequest.connectDeviceRequest?.verificationCode ?? ""}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => void onDenyPending(device)}>
                <T>Deny</T>
              </Button>
              <Button size="sm" onClick={() => void onApprovePending(device)}>
                <T>Allow</T>
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Outgoing unavailable / authentication recovery notice (independent of direction grid) */}
      {outgoingUnavailableNotice ? (
        <div
          className={cn(
            "mx-4 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/35 px-3 py-2.5",
            showDirectionGrid ? "mt-0.5 mb-3" : "mb-4",
          )}
        >
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
            {outgoingUnavailableNotice.message}
          </p>
          {outgoingUnavailableNotice.action ? (
            <Button
              type="button"
              size="xs"
              variant={outgoingUnavailableNotice.action.variant}
              onClick={outgoingUnavailableNotice.action.onClick}
            >
              {outgoingUnavailableNotice.action.label}
            </Button>
          ) : outgoingUnavailableNotice.externalUrl ? (
            <Button
              size="xs"
              variant="outline"
              render={
                <a
                  href={outgoingUnavailableNotice.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <T>Open web app</T>
              <ExternalLinkIcon aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* "Connect again" notice: an old direction choice still blocks an automatic peer */}
      {showConnectAgainNotice ? (
        <div className="mx-4 mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-muted/35 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
            {gt`${{ device: device.name }} is disconnected from this computer.`}
          </p>
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={busyDirection}
            onClick={() => triggerDirectionChange("both")}
          >
            <T>Connect again</T>
          </Button>
        </div>
      ) : null}

      {/* Option D Direction Selector Body (Unified 2-column RadioGroup with full keyboard navigation) */}
      {showDirectionGrid ? (
        <div className="px-4 pt-0.5 pb-4">
          <RadioGroup
            aria-label={gt`Connection direction`}
            value={device.direction}
            disabled={busyDirection}
            onValueChange={(next) => {
              if (
                next === "both" ||
                next === "outgoing" ||
                next === "incoming" ||
                next === "disconnected"
              ) {
                triggerDirectionChange(next);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-2"
          >
            {directions.map((dir) => (
              <DirectionOptionTile
                key={dir}
                direction={dir}
                active={device.direction === dir}
                disabled={
                  busyDirection ||
                  isDirectionDisabled(dir, hostControllerOnly || hostRemoteControlOff, {
                    outgoingAvailable,
                  })
                }
                hostIcon={host?.icon ?? "laptop"}
                peerIcon={device.icon}
                peerFirst={phoneStyleChoice}
                label={directionLabel(dir)}
                description={directionDescription(dir)}
              />
            ))}
          </RadioGroup>
        </div>
      ) : null}

      {/* Host ("This computer"): Remote control leads the controls list, one hairline under
          the header; the delegation section's own top border is the hairline below it. */}
      {device.role === "host" && remoteControl ? (
        <>
          <div aria-hidden="true" className="border-t border-border/60" />
          <ConnectRemoteControlRow
            state={remoteControl.state}
            environmentId={device.environmentId}
            refusedByPlan={remoteControl.refusedByPlan}
            stateFromHost={remoteControl.stateFromHost}
            canWithdraw={remoteControl.canWithdraw}
            busy={remoteControl.busy}
            unavailableReason={remoteControl.unavailableReason}
            onTurnOn={remoteControl.onTurnOn}
            onTurnOff={remoteControl.onTurnOff}
            pending={remoteControl.pending}
            hostControllerOnly={hostControllerOnly}
            variant="panel"
          />
        </>
      ) : null}

      {/* Cross-computer agent handoff & delegation controls (zero pairing codes) */}
      {delegationRows.length > 0 && onSetDelegation && onDisableDelegation ? (
        <ConnectDelegationSection
          rows={delegationRows}
          onSet={onSetDelegation}
          onDisable={onDisableDelegation}
        />
      ) : null}

      {device.role === "host" ? <ConnectHostWslSection /> : null}

      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
