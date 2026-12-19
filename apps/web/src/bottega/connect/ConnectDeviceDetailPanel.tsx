/**
 * [INPUT]: Selected ConnectDeviceItem, host capabilities, WSL state, delegation state, outgoing availability reason, and direction/delegation/retry/sign-in/rename/update/kick callbacks.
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
import {
  type AuthMcpClientAccess,
  type EnvironmentId,
  type EnvironmentMachineKind,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, EllipsisIcon, ExternalLinkIcon, PencilIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import { RetryConnectionButton } from "~/bottega/composer/RetryConnectionButton";
import {
  ConnectionDiagnosisPanel,
  useConnectionDiagnosis,
} from "~/components/settings/ConnectionDiagnosisDetails";
import { ServerUpdateAction, ServerUpdateProgress } from "~/components/ServerUpdateAction";
import { Button } from "~/components/ui/button";
import { RadioGroup } from "~/components/ui/radio-group";
import { Switch } from "~/components/ui/switch";
import { configuredHostedAppUrl, isHostedStaticApp } from "~/hostedPairing";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { cn } from "~/lib/utils";
import type { EnvironmentPresentation } from "~/state/environments";
import { resolveServerSelfUpdateCapability, supportsDesktopAppUpdate } from "~/versionSkew";
import { ConnectDelegationSection } from "./ConnectDelegationSection";
import type { ConnectDelegationRow } from "./connectDelegation.logic";
import { ConnectDeviceGlyph, type ConnectGlyphKind } from "./ConnectDeviceIcons";
import {
  canConnectOutgoing,
  canSignOutConnectDevice,
  CONNECT_PICKABLE_ICONS,
  type ConnectDeviceItem,
  type ConnectOutgoingUnavailableReason,
} from "./connectDevices.logic";
import { ConnectHostWslSection } from "./ConnectHostWslSection";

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
  busyDisconnect,
  canDisconnect,
  hasDiagnosis,
  diagnosisHeadline,
  detailsOpen,
  onToggleDetails,
  onDisconnect,
  retryControl,
  diagnosisPanel,
}: {
  readonly device: ConnectDeviceItem;
  readonly busyDisconnect: boolean;
  readonly canDisconnect: boolean;
  readonly hasDiagnosis: boolean;
  readonly diagnosisHeadline?: string | null;
  readonly detailsOpen: boolean;
  readonly onToggleDetails: () => void;
  readonly onDisconnect: () => void;
  readonly retryControl: ReactNode;
  readonly diagnosisPanel: ReactNode;
}) {
  const gt = useGT();
  const isReconnecting = device.status === "reconnecting";
  const isConnecting = device.status === "connecting" || isReconnecting;
  const isBlockedError = device.environment?.connection.phase === "error";
  const isWarning = isConnecting || device.connectRefusal != null || isBlockedError;

  const heading =
    device.connectRefusal === "signed_out"
      ? gt`This computer was signed out on ${{ device: device.name }}`
      : device.connectRefusal === "disconnected"
        ? gt`${{ device: device.name }} disconnected this computer`
        : isReconnecting
          ? gt`Reconnecting…`
          : isConnecting
            ? gt`Connecting to ${{ device: device.name }}…`
            : isBlockedError
              ? (diagnosisHeadline ?? gt`Can’t connect to ${{ device: device.name }}`)
              : gt`${{ device: device.name }} is offline`;

  const description =
    device.connectRefusal === "signed_out"
      ? gt`Sign out of your account and sign in again on this computer to reconnect.`
      : device.connectRefusal === "disconnected"
        ? gt`Open Connect settings on ${{ device: device.name }} to allow this computer again.`
        : isConnecting
          ? gt`Trying to reconnect. You can browse cached chats while it connects, or retry now.`
          : isBlockedError
            ? gt`Automatic reconnect is paused. Open connection details to see what to try.`
            : gt`Make sure ${{ device: device.name }} is awake with Bottega open. It will reconnect automatically, and cached chats stay available.`;

  return (
    <div className="mx-4 mb-4 overflow-hidden rounded-lg border border-border bg-muted/35">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
        <div className="min-w-0 flex-1">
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

        {canDisconnect || retryControl ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {canDisconnect ? (
              <Button
                type="button"
                size="xs"
                variant="ghost-muted"
                disabled={busyDisconnect}
                onClick={onDisconnect}
              >
                <T>Disconnect</T>
              </Button>
            ) : null}
            {retryControl}
          </div>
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
  busyDisconnect,
  onDisconnect,
  onRetryDevice,
}: {
  readonly device: ConnectDeviceItem;
  readonly environment: EnvironmentPresentation;
  readonly busyDisconnect: boolean;
  readonly onDisconnect: () => void;
  readonly onRetryDevice: (environmentId: EnvironmentId) => Promise<void>;
}) {
  const gt = useGT();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { diagnosis } = useConnectionDiagnosis(environment);

  return (
    <OfflineRecoveryStripShell
      device={device}
      busyDisconnect={busyDisconnect}
      canDisconnect
      hasDiagnosis={diagnosis !== null}
      diagnosisHeadline={diagnosis?.headline ?? null}
      detailsOpen={detailsOpen}
      onToggleDetails={() => setDetailsOpen((open) => !open)}
      onDisconnect={onDisconnect}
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
  onToggleControllerOnly,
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
  readonly onToggleControllerOnly: (nextControllerOnly: boolean) => Promise<boolean>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftIcon, setDraftIcon] = useState<EnvironmentMachineKind>("laptop");
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busyDirection, setBusyDirection] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the overflow menu popover on outside pointerdown or Escape while open
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !menuRef.current?.contains(target) && !menuBtnRef.current?.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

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
  const canSignOut = canSignOutConnectDevice(device);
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

  const subtitleParts = [
    device.os,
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
                ? gt`Reconnecting…`
                : device.connectRefusal === "signed_out"
                  ? gt`Sign in again`
                  : device.connectRefusal === "disconnected"
                    ? gt`Disconnected there`
                    : device.status === "online"
                      ? gt`Online`
                      : gt`Offline`,
    device.version ? gt`Bottega ${{ version: device.version }}` : null,
  ].filter(Boolean);

  const directions = availableDirectionsForRole(device.role);
  const directionLabel = (dir: ConnectDirection): string => {
    if (device.role === "phone" || device.role === "tablet") {
      return dir === "incoming" ? gt`Uses this computer` : gt`Disconnect`;
    }
    if (device.role === "server") {
      return dir === "outgoing" ? gt`Used by this computer` : gt`Disconnect`;
    }
    switch (dir) {
      case "both":
        return gt`Both ways`;
      case "outgoing":
        return gt`Only this computer uses it`;
      case "incoming":
        return gt`Only it uses this computer`;
      case "disconnected":
        return gt`Disconnect`;
    }
  };

  const directionDescription = (dir: ConnectDirection): string => {
    if (device.role === "phone" || device.role === "tablet") {
      if (dir === "incoming") {
        return hostControllerOnly
          ? gt`This computer is set to only control other computers, so this device can't reach it.`
          : gt`This device can view projects and send tasks to this computer.`;
      }
      return gt`Pause access from this device. You can turn it back on anytime.`;
    }
    if (device.role === "server") {
      return dir === "outgoing"
        ? gt`This computer can run projects and terminals on it.`
        : gt`Disconnect it on this computer. You can turn it back on anytime.`;
    }
    switch (dir) {
      case "both":
        return gt`Both computers can see and work on each other's projects directly.`;
      case "outgoing":
        return gt`This computer can use it, while it cannot connect back to this computer.`;
      case "incoming":
        return gt`It can use this computer, while it stays hidden from this computer's sidebar.`;
      case "disconnected":
        return gt`Neither computer sees the other until you turn it back on here.`;
    }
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

  const triggerDirectionChange = (dir: ConnectDirection) => {
    if (busyDirection || device.direction === dir) return;
    setBusyDirection(true);
    void onSetDirection(device, dir).finally(() => setBusyDirection(false));
  };

  const hasDesktopLocalToggle =
    device.role === "host" &&
    typeof window.desktopBridge?.setLocalEnvironmentEnabled === "function";
  const localDisabled = isLocalEnvironmentDisabled();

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
            {device.status !== "pending-approval" ? (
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
          <button
            ref={menuBtnRef}
            type="button"
            aria-label={gt`More actions`}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className={cn(
              "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              menuOpen && "bg-muted text-foreground",
            )}
          >
            <EllipsisIcon className="size-4" aria-hidden="true" />
          </button>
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

      {/* Borderless Ghost "..." Popover Menu */}
      {menuOpen && showMoreMenu ? (
        <div
          ref={menuRef}
          role="menu"
          className="absolute top-12 right-4 z-20 flex w-[224px] flex-col gap-0.5 rounded-lg border border-border bg-popover p-1.5 shadow-lg"
        >
          {showComputerMenuItems ? (
            <>
              <button
                type="button"
                role="menuitem"
                disabled={!mcpUrl}
                onClick={() => {
                  setMenuOpen(false);
                  if (mcpUrl) onCopyMcpUrl(mcpUrl);
                }}
                className="cursor-pointer rounded-md px-2.5 py-1.5 text-left text-xs text-popover-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-45"
              >
                <T>Copy address for other AI apps</T>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!diagnosticId}
                onClick={() => {
                  setMenuOpen(false);
                  if (diagnosticId) onCopyDiagnosticId(diagnosticId);
                }}
                className="cursor-pointer rounded-md px-2.5 py-1.5 text-left text-xs text-popover-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-45"
              >
                <T>Copy diagnostic ID</T>
              </button>
              {canSignOut ? <div className="mx-1 my-1 h-px bg-border/80" /> : null}
            </>
          ) : null}
          {canSignOut ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setConfirmation({
                  title: gt`Sign ${{ device: device.name }} out of your account?`,
                  description: gt`It will be removed from all of your devices until you sign in on it again.`,
                  action: gt`Sign it out`,
                  run: () => onSignOutDevice(device),
                });
              }}
              className="cursor-pointer rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
            >
              <T>Sign it out of my account</T>
            </button>
          ) : null}
        </div>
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
            busyDisconnect={busyDirection}
            onDisconnect={() => triggerDirectionChange("disconnected")}
            onRetryDevice={onRetryDevice}
          />
        ) : (
          <OfflineRecoveryStripShell
            device={device}
            busyDisconnect={busyDirection}
            canDisconnect={false}
            hasDiagnosis={false}
            detailsOpen={false}
            onToggleDetails={() => {}}
            onDisconnect={() => {}}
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
                  isDirectionDisabled(dir, hostControllerOnly, { outgoingAvailable })
                }
                hostIcon={host?.icon ?? "laptop"}
                peerIcon={device.icon}
                peerFirst={device.role === "phone" || device.role === "tablet"}
                label={directionLabel(dir)}
                description={directionDescription(dir)}
              />
            ))}
          </RadioGroup>
        </div>
      ) : null}

      {/* Cross-computer agent handoff & delegation controls (zero pairing codes) */}
      {delegationRows.length > 0 && onSetDelegation && onDisableDelegation ? (
        <ConnectDelegationSection
          rows={delegationRows}
          onSet={onSetDelegation}
          onDisable={onDisableDelegation}
        />
      ) : null}

      {/* Host ("This computer") Body: Controller-only switch + Windows WSL */}
      {device.role === "host" ? (
        <div className="flex flex-col">
          {hasDesktopLocalToggle ? (
            <div
              id="local-environment"
              className="flex items-center justify-between gap-4 px-4 pt-0.5 pb-4"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">
                  <T>Only control other computers</T>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  <T>
                    When on, this computer won't run agents itself and other devices won't be able
                    to reach it. Changing this restarts Bottega.
                  </T>
                </p>
              </div>
              <Switch
                aria-label={gt`Only control other computers`}
                checked={localDisabled}
                onCheckedChange={(nextControllerOnly) =>
                  setConfirmation({
                    title: nextControllerOnly
                      ? gt`Only control other computers?`
                      : gt`Allow running agents on this computer again?`,
                    description: nextControllerOnly
                      ? gt`Bottega will restart. Running agents and terminals here will stop, and other devices won't be able to connect to this computer.`
                      : gt`Bottega will restart so this computer can run agents and accept connections again.`,
                    action: nextControllerOnly ? gt`Restart and turn on` : gt`Restart and turn off`,
                    destructive: nextControllerOnly,
                    run: () => onToggleControllerOnly(nextControllerOnly),
                  })
                }
              />
            </div>
          ) : null}

          <ConnectHostWslSection />
        </div>
      ) : null}

      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  );
}
