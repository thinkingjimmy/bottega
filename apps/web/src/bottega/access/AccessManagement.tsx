/**
 * [INPUT]: The selected host's access snapshot, the Bottega account, controlled computers, and other account computers.
 * [OUTPUT]: The account card, pending approvals, the connected device and account-computer lists, and the Advanced fold.
 * [POS]: The management view of Sharing & access once this computer has joined or connected.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Discovery } from "@t3tools/client-runtime/relay";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import type { EnvironmentPresentation } from "~/state/environments";
import { useSharingAccount } from "./AccessAccount";
import { AdvancedAccess } from "./parts/AdvancedAccess";
import {
  AccessConfirmation,
  AccountComputerRow,
  ApprovalBlock,
  ComputerRow,
  type Confirmation,
  DeviceRow,
} from "./parts/ConnectionRows";
import { StepWaiting } from "./parts/StepList";
import type { SharingHost } from "./useSharingAccess";

function SectionHeading({
  title,
  action,
}: {
  readonly title: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {action}
    </div>
  );
}

function GroupLabel({ children }: { readonly children: ReactNode }) {
  return <h3 className="-mb-1 text-xs font-semibold text-muted-foreground">{children}</h3>;
}

const LIST_CLASS =
  "divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card";

function EmptyList({ children }: { readonly children: ReactNode }) {
  return (
    <p className="rounded-xl border border-border bg-card px-4 py-3.5 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function Avatar({ src, initial }: { readonly src: string | null; readonly initial: ReactNode }) {
  return src ? (
    <img src={src} alt="" className="size-[34px] shrink-0 rounded-full" />
  ) : (
    <span
      aria-hidden
      className="grid size-[34px] shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold"
    >
      {initial}
    </span>
  );
}

export function AccountSection({ host }: { readonly host: SharingHost }) {
  const gt = useGT();
  const account = useSharingAccount();
  const linked = host.account;
  const hosted = host.environmentId === null;
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const searchTarget = useSettingsSearchTarget<HTMLElement>("connect-account");
  const hostLinked = linked.id !== null;
  const viewerAccount = !hostLinked || linked.viewerMatches;
  const label = linked.label ?? account.name ?? account.email;
  if (!hostLinked && account.signInStatus === "unavailable") return null;

  let body: ReactNode;
  if (!account.signedIn && !hostLinked) {
    if (hosted) return null;
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5">
        <div className="grid min-w-56 flex-1 gap-0.5">
          <p className="text-sm font-semibold">
            <T>Reach this computer away from your Wi-Fi</T>
          </p>
          <p className="text-sm text-muted-foreground">
            <T>
              Sign in and your devices can connect from any network, and get notified when agents
              finish.
            </T>
          </p>
        </div>
        {account.signInStatus === "loading" || linked.loading ? (
          <StepWaiting>{gt`Checking your account…`}</StepWaiting>
        ) : (
          <Button disabled={account.busy} onClick={() => account.activate(!account.hostDenial)}>
            <T>Sign in or sign up</T>
          </Button>
        )}
      </div>
    );
  } else {
    const detail = hosted
      ? gt`Used to connect the computers on your account`
      : hostLinked
        ? gt`This computer has joined`
        : account.outOfComputers
          ? gt`Your account has no free computer slot, so this computer hasn’t joined`
          : (account.hostDenial ??
            gt`This computer hasn’t joined yet, so devices can’t connect through the account`);
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
        <Avatar
          src={viewerAccount ? account.avatar : null}
          initial={(label ?? "B").charAt(0).toUpperCase()}
        />
        <div className="grid min-w-48 flex-1">
          <p className="text-sm font-medium break-all">
            {linked.id && label === linked.id ? gt`Account ID ${{ id: linked.id }}` : label}
          </p>
          <p className="text-xs text-muted-foreground">{detail}</p>
          {linked.error && !account.outOfComputers ? (
            <p role="alert" className="text-xs text-destructive">
              {linked.error}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {!hosted && !hostLinked && !account.outOfComputers && !account.hostDenial ? (
            <Button size="sm" disabled={account.busy} onClick={() => account.activate(true)}>
              <T>Let this computer join</T>
            </Button>
          ) : (viewerAccount || !account.signedIn) && account.manage ? (
            <Button
              size="sm"
              variant={account.outOfComputers ? "outline" : "ghost"}
              onClick={() => account.manage?.(linked.id ?? undefined)}
            >
              {account.outOfComputers ? gt`Manage computers on your account` : gt`Manage account`}
            </Button>
          ) : null}
          {linked.canSignOut ? (
            <Button
              size="sm"
              variant="ghost-destructive"
              disabled={linked.busy}
              onClick={() =>
                setConfirmation({
                  title: gt`Sign out of your Bottega account?`,
                  description: viewerAccount
                    ? gt`Devices connected through your account will disconnect, and other computers on the account will no longer appear here. Wi-Fi connections stay available.`
                    : gt`This turns off Bottega Connect on this computer. It may still appear in your account’s computer list. Wi-Fi connections stay available.`,
                  action: gt`Sign out`,
                  run: linked.signOut,
                })
              }
            >
              <T>Sign out</T>
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <section
      id="connect-account"
      ref={searchTarget}
      tabIndex={-1}
      className="grid gap-2.5 outline-none"
    >
      <SectionHeading title={gt`Bottega account`} />
      {body}
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </section>
  );
}

export function AccessManagement({
  host,
  outbound,
  accountComputers,
  remote,
  onAdd,
  onManage,
}: {
  readonly host: SharingHost;
  readonly outbound: ReadonlyArray<EnvironmentPresentation>;
  readonly accountComputers: ReadonlyArray<Discovery.RelayDiscoveredEnvironment>;
  readonly remote: boolean;
  readonly onAdd: () => void;
  readonly onManage: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const account = useSharingAccount();
  const devicesTarget = useSettingsSearchTarget<HTMLElement>("access-devices");
  const hosted = host.environmentId === null;
  const phase = host.environment?.connection.phase;
  const reconnecting =
    !hosted && host.snapshot !== null && phase !== undefined && phase !== "connected";
  const canAdd = !(remote && !host.canWrite);

  return (
    <>
      {remote ? null : <AccountSection host={host} />}
      {host.requests.map((request) => (
        <ApprovalBlock key={request.id} host={host} request={request} framed />
      ))}
      <section
        id="access-devices"
        ref={devicesTarget}
        tabIndex={-1}
        className="grid gap-3 outline-none"
      >
        <SectionHeading
          title={hosted ? gt`Connected computers` : gt`Connected devices`}
          action={
            reconnecting ? (
              <StepWaiting>{gt`Reconnecting. The list below may be out of date.`}</StepWaiting>
            ) : canAdd ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={!hosted && !host.canWrite}
                onClick={onAdd}
              >
                <PlusIcon aria-hidden />
                {hosted ? gt`Connect a computer` : gt`Add device`}
              </Button>
            ) : null
          }
        />
        {hosted ? null : (
          <>
            <GroupLabel>
              <T>Controlling this computer</T>
            </GroupLabel>
            {host.devices.length ? (
              <ul aria-label={gt`Controlling this computer`} className={LIST_CLASS}>
                {host.devices.map((device) => (
                  <DeviceRow key={device.key} host={host} device={device} />
                ))}
              </ul>
            ) : (
              <EmptyList>
                {host.environmentId && !host.canRead
                  ? gt`You don’t have permission to see who can control this computer.`
                  : gt`No devices can control ${{ computer: host.environment?.label ?? gt`this computer` }} yet.`}
              </EmptyList>
            )}
            {host.access.error ? (
              <p role="alert" className="text-sm text-destructive">
                {host.access.error}
              </p>
            ) : null}
          </>
        )}
        {!remote && outbound.length ? (
          <>
            {hosted ? null : (
              <GroupLabel>
                <T>Controlled by this computer</T>
              </GroupLabel>
            )}
            <ul aria-label={gt`Controlled by this computer`} className={LIST_CLASS}>
              {outbound.map((row) => (
                <ComputerRow
                  key={row.environmentId}
                  row={row}
                  signedIn={account.signedIn}
                  onManage={onManage}
                />
              ))}
            </ul>
          </>
        ) : null}
        {!remote && account.signedIn && accountComputers.length ? (
          <>
            <GroupLabel>
              <T>Other computers on your account</T>
            </GroupLabel>
            <ul aria-label={gt`Other computers on your account`} className={LIST_CLASS}>
              {accountComputers.map((entry) => (
                <AccountComputerRow key={entry.environment.environmentId} entry={entry} />
              ))}
            </ul>
          </>
        ) : null}
      </section>
      {hosted ? null : <AdvancedAccess host={host} remote={remote} />}
    </>
  );
}
