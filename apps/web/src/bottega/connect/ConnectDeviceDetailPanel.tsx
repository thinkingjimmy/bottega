/**
 * [INPUT]: Selected ConnectDeviceItem, host capabilities, WSL state, and direction/rename/update/kick callbacks.
 * [OUTPUT]: Flush attached Detail Panel below the unified Connect device map/list.
 * [POS]: Lower half of the finalized 14px Connect container (straight 1px seam, no inner divider, no close button, borderless ghost "...").
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  availableDirectionsForRole,
  type ConnectDirection,
  isDirectionDisabled,
  splitHostDisplayName,
} from "@t3tools/shared/bottega/connect";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import type { ServerUpdateState } from "@t3tools/client-runtime/state/server";
import { type EnvironmentMachineKind } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { EllipsisIcon, PencilIcon } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { AccessConfirmation, type Confirmation } from "~/bottega/access/parts/ConnectionRows";
import { ServerUpdateAction, ServerUpdateProgress } from "~/components/ServerUpdateAction";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { cn } from "~/lib/utils";
import { resolveServerSelfUpdateCapability, supportsDesktopAppUpdate } from "~/versionSkew";
import { ConnectDeviceGlyph, type ConnectGlyphKind } from "./ConnectDeviceIcons";
import { CONNECT_PICKABLE_ICONS, type ConnectDeviceItem } from "./connectDevices.logic";
import { ConnectHostWslSection } from "./ConnectHostWslSection";

function DirectionOptionTile({
  direction,
  active,
  disabled,
  hostIcon,
  peerIcon,
  peerFirst,
  label,
  onClick,
}: {
  readonly direction: ConnectDirection;
  readonly active: boolean;
  readonly disabled: boolean;
  readonly hostIcon: ConnectGlyphKind;
  readonly peerIcon: ConnectGlyphKind;
  readonly peerFirst: boolean;
  readonly label: string;
  readonly onClick: () => void;
}) {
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

  const hostBadge = (
    <span className="flex size-[22px] items-center justify-center rounded-md bg-foreground text-background">
      <ConnectDeviceGlyph kind={hostIcon} className="size-3" strokeWidth={2} />
    </span>
  );
  const peerBadge = (
    <span
      className={cn(
        "flex size-[22px] items-center justify-center rounded-md border border-border bg-muted/70",
        isOff ? "text-muted-foreground/60" : "text-muted-foreground",
      )}
    >
      <ConnectDeviceGlyph kind={peerIcon} className="size-3" strokeWidth={1.8} />
    </span>
  );

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex cursor-pointer flex-col items-start gap-2 rounded-lg border px-2.75 py-2.5 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45",
        active
          ? "border-foreground bg-muted/45 text-foreground ring-1 ring-inset ring-foreground"
          : "border-border bg-card text-foreground/85 hover:border-foreground/35 hover:bg-muted/35",
      )}
    >
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        {peerFirst ? peerBadge : hostBadge}
        <span
          className={cn(
            "text-2xs font-bold",
            isOff ? "font-normal text-muted-foreground" : "text-success-foreground",
          )}
        >
          {arrow}
        </span>
        {peerFirst ? hostBadge : peerBadge}
      </span>
      <span className={cn("text-xs", active ? "font-semibold" : "font-normal")}>{label}</span>
    </button>
  );
}

export function ConnectDeviceDetailPanel({
  device,
  host,
  hostConfig,
  hostControllerOnly,
  mcpUrl,
  updatingState,
  onSetDirection,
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
  readonly onSetDirection: (
    device: ConnectDeviceItem,
    direction: ConnectDirection,
  ) => Promise<void>;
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
      <div className="border-t border-border/80 bg-card px-4 py-3 text-xs text-muted-foreground">
        <T>Select any device above to see its details, rename it, or adjust its connection.</T>
      </div>
    );
  }

  const hostSuffix = gt` (This computer)`;
  const hostNameParts =
    device.role === "host" ? splitHostDisplayName(device.name, hostSuffix) : null;
  const canPickComputerIcon =
    device.role === "host" || device.role === "computer" || device.role === "server";
  const showMoreMenu = device.role !== "host" && device.status !== "pending-approval";
  const showComputerMenuItems = device.role === "computer" || device.role === "server";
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
    device.status === "online"
      ? gt`Online`
      : device.status === "host-controller-only"
        ? gt`Controller only`
        : device.status === "disconnected"
          ? gt`Disconnected`
          : device.status === "pending-approval"
            ? gt`Waiting for approval`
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

  const directionSummary = (): string => {
    if (device.role === "phone" || device.role === "tablet") {
      if (hostControllerOnly) {
        return gt`This computer is set to only control other computers, so this device can't reach it.`;
      }
      return device.direction === "incoming"
        ? gt`This device can view projects and send tasks to this computer.`
        : gt`Disconnected. Neither side sees the other until you turn it back on.`;
    }
    if (device.role === "server") {
      return device.direction === "outgoing"
        ? gt`This computer can run projects and terminals on it.`
        : gt`Disconnected. Choose the option above to connect again.`;
    }
    switch (device.direction) {
      case "both":
        return gt`Both computers can see and work on each other's projects directly.`;
      case "outgoing":
        return gt`This computer can use it, while it cannot connect back to this computer.`;
      case "incoming":
        return gt`It can use this computer, while it stays hidden from this computer's sidebar.`;
      case "disconnected":
        return gt`Disconnected. Neither computer sees the other until you choose another option.`;
    }
  };

  const hasDesktopLocalToggle =
    device.role === "host" &&
    typeof window.desktopBridge?.setLocalEnvironmentEnabled === "function";
  const localDisabled = isLocalEnvironmentDisabled();

  return (
    <div className="relative border-t border-border bg-card">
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
              <div className="mx-1 my-1 h-px bg-border/80" />
            </>
          ) : null}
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
        </div>
      ) : null}

      {updatingState && updatingState.status !== "idle" ? (
        <div className="px-4 pb-3">
          <ServerUpdateProgress state={updatingState} />
        </div>
      ) : null}

      {/* Outdated Incompatible Version Calm Notice */}
      {!device.compatible && device.role !== "host" ? (
        <div className="border-t border-border/70 bg-muted/35 px-4 py-2.5 text-xs text-muted-foreground">
          <T>
            This computer is running an older version of Bottega and can't connect right now. Update
            it above, or open Bottega on that computer to update.
          </T>
        </div>
      ) : null}

      {/* Pending Device Approval Body */}
      {device.status === "pending-approval" && device.pendingRequest ? (
        <div className="flex flex-col gap-3 px-4 pt-0.5 pb-4">
          <p className="text-xs text-muted-foreground">
            <T>Check that the code on the other device matches before allowing it to connect:</T>
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
            <span className="font-mono text-base font-semibold tracking-widest text-foreground">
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

      {/* Direction Selector Body (Computers = 4 choices, Phones/Servers = 2 choices) */}
      {directions.length > 0 && device.status !== "pending-approval" ? (
        <div className="flex flex-col gap-2.5 px-4 pt-0.5 pb-4">
          <div
            className={cn(
              "grid gap-2",
              directions.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2",
            )}
          >
            {directions.map((dir) => (
              <DirectionOptionTile
                key={dir}
                direction={dir}
                active={device.direction === dir}
                disabled={busyDirection || isDirectionDisabled(dir, hostControllerOnly)}
                hostIcon={host?.icon ?? "laptop"}
                peerIcon={device.icon}
                peerFirst={device.role === "phone" || device.role === "tablet"}
                label={directionLabel(dir)}
                onClick={() => {
                  if (busyDirection || device.direction === dir) return;
                  setBusyDirection(true);
                  void onSetDirection(device, dir).finally(() => setBusyDirection(false));
                }}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{directionSummary()}</p>
        </div>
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
