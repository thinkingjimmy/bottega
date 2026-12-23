/**
 * [INPUT]: A sharing host, its incoming devices and pending requests, and the computers it controls.
 * [OUTPUT]: Device and computer rows, the approval block, and the confirmation dialog they share.
 * [POS]: Row-level actions for Sharing & access management and the guide's approval step.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  RelayConnectionRegistration,
  RelayConnectionTarget,
  connectionErrorText,
} from "@t3tools/client-runtime/connection";
import type { Discovery } from "@t3tools/client-runtime/relay";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessWriteScope,
  type AuthClientMetadata,
  type AuthPairingLink,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import * as DateTime from "effect/DateTime";
import { T, useGT, useMessages } from "gt-react";
import {
  AppWindowIcon,
  CheckIcon,
  CloudIcon,
  EllipsisIcon,
  LaptopIcon,
  PowerIcon,
  ShieldIcon,
  SmartphoneIcon,
  Trash2Icon,
  WifiIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { connectDeviceName } from "~/components/settings/ConnectionsSettings.logic";
import {
  RevokeConnectDeviceDialog,
  type ConnectDeviceRevokeRequest,
} from "~/components/settings/RevokeConnectDeviceDialog";
import {
  AlertDialog,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { environmentCatalog } from "~/connection/catalog";
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { authEnvironment } from "~/state/auth";
import type { EnvironmentPresentation } from "~/state/environments";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { type IncomingDevice, sharingClientMetadata } from "../accessState";
import type { SharingHost } from "../useSharingAccess";
import { PermissionChooser, STANDARD_GRANT, usePermissionLabels } from "./PermissionChooser";

export interface Confirmation {
  readonly title: string;
  readonly description: string;
  readonly action: string;
  /** Defaults to true; a confirmation that only turns something on is not destructive. */
  readonly destructive?: boolean;
  readonly run: () => Promise<boolean>;
}

export function AccessConfirmation({
  request,
  onClose,
}: {
  readonly request: Confirmation | null;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  async function confirm() {
    if (!request || busy) return;
    setBusy(true);
    const success = await request.run().finally(() => setBusy(false));
    if (success) onClose();
  }
  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      {request ? (
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{request.title}</AlertDialogTitle>
            <AlertDialogDescription>{request.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button
              variant={request.destructive === false ? "default" : "destructive"}
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? gt`Working…` : request.action}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      ) : null}
    </AlertDialog>
  );
}

function useAccessMutation(host: SharingHost) {
  const gt = useGT();
  const m = useMessages();
  const [busy, setBusy] = useState(false);
  async function mutate<A, E>(run: () => Promise<AtomCommandResult<A, E>>) {
    const { environmentId } = host;
    if (!environmentId || busy || !readEnvironmentScope(environmentId, AuthAccessWriteScope))
      return false;
    setBusy(true);
    const result = await run().finally(() => setBusy(false));
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Could not update device access`,
        description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
      });
    }
    return false;
  }
  return { busy, mutate };
}

function DeviceIcon({ client }: { readonly client: AuthClientMetadata | undefined }) {
  const Icon =
    client?.deviceType === "mobile" || client?.deviceType === "tablet"
      ? SmartphoneIcon
      : client?.deviceType === "bot"
        ? AppWindowIcon
        : LaptopIcon;
  return <Icon aria-hidden className="size-4" />;
}

function RowIcon({ children }: { readonly children: ReactNode }) {
  return (
    <span className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
      {children}
    </span>
  );
}

function useMethodLabels() {
  const gt = useGT();
  return {
    connect: gt`Through account`,
    wifi: gt`Same Wi-Fi`,
    app: gt`Local app`,
    ssh: "SSH",
  };
}

const METHOD_ICONS = { connect: CloudIcon, wifi: WifiIcon, app: AppWindowIcon } as const;

function Meta({ status, method }: { readonly status: ReactNode; readonly method: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
      {status ? (
        <>
          <span className="inline-flex items-center gap-1.5">{status}</span>
          <span aria-hidden>·</span>
        </>
      ) : null}
      <span className="inline-flex items-center gap-1.5">{method}</span>
    </span>
  );
}

function OnlineDot({ tone }: { readonly tone: "online" | "waiting" }) {
  return (
    <span
      aria-hidden
      className={cn("size-1.5 rounded-full", tone === "online" ? "bg-success" : "bg-warning")}
    />
  );
}

/** One device that controls this computer: name, status, method, permission, and Remove. */
export function DeviceRow({
  host,
  device,
}: {
  readonly host: SharingHost;
  readonly device: IncomingDevice;
}) {
  const gt = useGT();
  const m = useMessages();
  const methods = useMethodLabels();
  const permissions = usePermissionLabels();
  const { busy, mutate } = useAccessMutation(host);
  const revokeSession = useAtomCommand(authEnvironment.revokeClient, { reportFailure: false });
  const revokeDevice = useAtomCommand(authEnvironment.revokeConnectDevice, {
    reportFailure: false,
  });
  const updateSettings = useUpdateEnvironmentSettings(host.environmentId);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [connectRevoke, setConnectRevoke] = useState<ConnectDeviceRevokeRequest | null>(null);
  const name = connectDeviceName({ client: device.metadata }, m);
  const MethodIcon = METHOD_ICONS[device.method];

  function requestRevoke() {
    const environmentId = host.environmentId;
    if (!environmentId) return;
    const title = gt`Remove ${{ name }}?`;
    const run = () =>
      device.kind === "account"
        ? mutate(() =>
            revokeDevice({
              environmentId,
              input: { proofKeyThumbprint: device.device.proofKeyThumbprint },
            }),
          )
        : mutate(() =>
            revokeSession({ environmentId, input: { sessionId: device.session.sessionId } }),
          );
    if (
      device.method === "connect" &&
      host.configuration?.settings.requireConnectDeviceApproval === false &&
      host.canWriteSettings
    ) {
      setConnectRevoke({ title, revoke: async () => void (await run()) });
      return;
    }
    setConfirmation({
      title,
      description:
        device.method === "connect"
          ? gt`It disconnects right away. If it signs in to the same account again, you approve it again.`
          : gt`It disconnects right away. It needs a new pairing code to connect again.`,
      action: gt`Remove`,
      run,
    });
  }

  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <RowIcon>
        <DeviceIcon client={device.metadata} />
      </RowIcon>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
          {name}
          {device.current ? (
            <span className="rounded-full bg-muted px-2 text-xs font-normal text-muted-foreground">
              <T>This device</T>
            </span>
          ) : null}
        </span>
        <Meta
          status={
            device.connected ? (
              <>
                <OnlineDot tone="online" />
                <T>Online</T>
              </>
            ) : device.lastActivity === null ? null : (
              formatRelativeTimeLabel(
                DateTime.formatIso(DateTime.makeUnsafe(device.lastActivity)),
                m,
              )
            )
          }
          method={
            <>
              <MethodIcon aria-hidden className="size-3.5" />
              {methods[device.method]}
            </>
          }
        />
      </span>
      <span className="shrink-0 px-2 text-sm text-muted-foreground">
        {permissions[device.permission]}
      </span>
      {device.current || !host.canWrite ? null : (
        <Button size="xs" variant="ghost-destructive" disabled={busy} onClick={requestRevoke}>
          <T>Remove</T>
        </Button>
      )}
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
      <RevokeConnectDeviceDialog
        request={connectRevoke}
        onClose={() => setConnectRevoke(null)}
        requireApproval={() =>
          new Promise<boolean>((resolve) =>
            updateSettings(
              { requireConnectDeviceApproval: true },
              { onSaved: () => resolve(true), onFailed: () => resolve(false) },
            ),
          )
        }
      />
    </li>
  );
}

/** One computer this computer controls, with its own connection status. */
export function ComputerRow({
  row,
  signedIn,
  onManage,
}: {
  readonly row: EnvironmentPresentation;
  readonly signedIn: boolean;
  readonly onManage: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const methods = useMethodLabels();
  const updateEnabled = useAtomCommand(environmentCatalog.setEnabled);
  const remove = useAtomCommand(environmentCatalog.remove);
  const [changing, setChanging] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const method =
    signedIn && row.relayManaged
      ? "connect"
      : row.entry.target._tag === "SshConnectionTarget"
        ? "ssh"
        : "wifi";
  const MethodIcon = method === "ssh" ? ShieldIcon : METHOD_ICONS[method];
  const awaiting = row.entry.enabled && row.connection.awaitingApproval;
  const online = row.entry.enabled && row.connection.phase === "connected" && !awaiting;
  const detail = row.entry.enabled && !online ? connectionErrorText(row.connection, m) : null;
  const status = !row.entry.enabled
    ? gt`Switched off`
    : awaiting
      ? gt`Waiting for approval on that computer`
      : online
        ? gt`Online`
        : row.connection.phase === "connecting" || row.connection.phase === "reconnecting"
          ? gt`Connecting…`
          : gt`Offline`;

  async function toggle() {
    setChanging(true);
    await updateEnabled({ environmentId: row.environmentId, enabled: !row.entry.enabled }).finally(
      () => setChanging(false),
    );
  }

  return (
    <li className={cn("flex items-center gap-3 px-3.5 py-2.5", !row.entry.enabled && "opacity-60")}>
      <RowIcon>
        <EnvironmentMachineIcon
          aria-hidden
          kind={resolveEnvironmentMachineKind(row.serverConfig)}
          className="size-4"
        />
      </RowIcon>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-sm font-medium">{row.label}</span>
        <Meta
          status={
            <>
              {online ? (
                <OnlineDot tone="online" />
              ) : awaiting ? (
                <OnlineDot tone="waiting" />
              ) : null}
              {status}
            </>
          }
          method={
            <>
              <MethodIcon aria-hidden className="size-3.5" />
              {methods[method]}
            </>
          }
        />
        {detail ? (
          <span className={cn("text-xs", awaiting ? "text-foreground" : "text-destructive")}>
            {detail}
          </span>
        ) : null}
      </span>
      {awaiting ? (
        <Button
          size="xs"
          variant="ghost-destructive"
          onClick={() => void remove(row.environmentId)}
        >
          <T>Cancel request</T>
        </Button>
      ) : (
        <Menu>
          <MenuTrigger
            render={<Button size="icon-sm" variant="ghost-muted" />}
            aria-label={gt`More actions for ${{ computer: row.label }}`}
          >
            <EllipsisIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end" width="content">
            <MenuItem disabled={!online} onClick={() => onManage(row.environmentId)}>
              <ShieldIcon aria-hidden />
              <T>Open its Sharing &amp; access</T>
            </MenuItem>
            <MenuItem disabled={changing} onClick={() => void toggle()}>
              <PowerIcon aria-hidden />
              {row.entry.enabled
                ? gt({ context: "computer connection lifecycle" })`Switch off`
                : gt({ context: "computer connection lifecycle" })`Switch on`}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              variant="destructive"
              onClick={() =>
                setConfirmation({
                  title: gt`Remove ${{ computer: row.label }}?`,
                  description: row.relayManaged
                    ? gt`This computer forgets the connection. You can connect again while it stays on your account.`
                    : gt`This computer forgets the connection. Connecting again needs a new pairing code.`,
                  action: gt`Remove`,
                  run: async () => (await remove(row.environmentId))._tag === "Success",
                })
              }
            >
              <Trash2Icon aria-hidden />
              <T>Remove from this computer</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      )}
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </li>
  );
}

/** One computer discovered on the signed-in Bottega account that is not connected here yet. */
export function AccountComputerRow({
  entry,
}: {
  readonly entry: Discovery.RelayDiscoveredEnvironment;
}) {
  const gt = useGT();
  const m = useMessages();
  const methods = useMethodLabels();
  const register = useAtomCommand(environmentCatalog.register, { reportFailure: false });
  const [connecting, setConnecting] = useState(false);
  const { environment, availability } = entry;
  const online = availability === "online";
  const status = online ? gt`Online` : availability === "checking" ? gt`Checking…` : gt`Offline`;

  async function connect() {
    if (!online || connecting) return;
    setConnecting(true);
    const result = await register(
      new RelayConnectionRegistration({
        target: new RelayConnectionTarget({
          environmentId: environment.environmentId,
          label: environment.label,
        }),
      }),
    ).finally(() => setConnecting(false));
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Could not connect environment`,
        description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
      });
    }
  }

  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <RowIcon>
        <LaptopIcon aria-hidden className="size-4" />
      </RowIcon>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-sm font-medium">{environment.label}</span>
        <Meta
          status={
            <>
              {online ? (
                <OnlineDot tone="online" />
              ) : (
                <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/40" />
              )}
              {status}
            </>
          }
          method={
            <>
              <CloudIcon aria-hidden className="size-3.5" />
              {methods.connect}
            </>
          }
        />
      </span>
      <Button
        size="xs"
        variant="outline"
        disabled={!online || connecting}
        onClick={() => void connect()}
      >
        {connecting ? gt`Connecting…` : gt`Connect`}
      </Button>
    </li>
  );
}

/** Split code cells (two halves, e.g. 4 + 4) so the person can compare at a glance. */
function CodeCells({ code }: { readonly code: string }) {
  const gt = useGT();
  const cells = [...code.replace(/[\s-]/gu, "")].map((character, position) => ({
    character,
    slot: `cell-${position}`,
  }));
  const half = Math.ceil(cells.length / 2);
  const groups = [
    { id: "first", cells: cells.slice(0, half) },
    { id: "second", cells: cells.slice(half) },
  ].filter((group) => group.cells.length > 0);
  return (
    <div
      data-broadcast-private
      role="img"
      aria-label={gt`Verification code ${{ code }}`}
      className="flex items-center gap-2.5"
    >
      {groups.map((group) => (
        <div key={group.id} className="grid flex-1 grid-flow-col auto-cols-fr gap-1.5">
          {group.cells.map((cell) => (
            <span
              key={cell.slot}
              className="grid h-12 place-items-center rounded-lg border border-border bg-muted/40 font-mono text-xl font-semibold"
            >
              {cell.character}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** A device asking to control this computer through the account: compare, then approve. */
export function ApprovalBlock({
  host,
  request,
  framed,
}: {
  readonly host: SharingHost;
  readonly request: AuthPairingLink;
  /** Management shows the request in its own card; the guide shows it inside a step. */
  readonly framed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { busy, mutate } = useAccessMutation(host);
  const approve = useAtomCommand(authEnvironment.approveConnectDevice, { reportFailure: false });
  const deny = useAtomCommand(authEnvironment.revokePairingLink, { reportFailure: false });
  const connectRequest = request.connectDeviceRequest;
  if (!connectRequest) return null;
  const client = sharingClientMetadata(connectRequest);
  const name = connectDeviceName({ client }, m);
  const environmentId = host.environmentId;
  const disabled = !host.canWrite || busy || !environmentId;
  const stack = (
    <div className="grid w-full max-w-[380px] gap-2.5">
      <CodeCells code={connectRequest.verificationCode} />
      {/* Account devices always get full control until the host can store a grant per device. */}
      <PermissionChooser subject={name} grant={STANDARD_GRANT} held={host.scopes} fixed />
      <div className="flex gap-2">
        <Button
          size="lg"
          className="flex-1"
          disabled={disabled}
          onClick={() => {
            if (environmentId)
              void mutate(() => approve({ environmentId, input: { pairingLinkId: request.id } }));
          }}
        >
          <CheckIcon aria-hidden />
          {gt`Approve ${{ device: name }}`}
        </Button>
        <Button
          size="lg"
          variant="ghost"
          disabled={disabled}
          onClick={() => {
            if (environmentId)
              void mutate(() => deny({ environmentId, input: { id: request.id } }));
          }}
        >
          <T>Deny</T>
        </Button>
      </div>
    </div>
  );
  if (!framed) {
    return (
      <>
        <p className="text-muted-foreground">
          {gt`${{ device: name }} wants to control this computer. First check that its screen shows this code:`}
        </p>
        {stack}
      </>
    );
  }
  return (
    <div role="alert" className="grid gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-3">
        <RowIcon>
          <DeviceIcon client={client} />
        </RowIcon>
        <div className="grid min-w-0">
          <p className="text-sm font-medium">
            {gt`${{ device: name }} wants to control this computer`}
          </p>
          <p className="text-xs text-muted-foreground">
            <T>Through your account. Approve only if its screen shows the same code.</T>
          </p>
        </div>
      </div>
      {stack}
    </div>
  );
}
