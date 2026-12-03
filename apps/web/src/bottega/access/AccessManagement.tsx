/**
 * [INPUT]: The selected host's access snapshot, the Bottega account, and the computers this one controls.
 * [OUTPUT]: The account card, pending approvals, the connected device lists, and the Advanced fold.
 * [POS]: The management view of Sharing & access once anything is connected.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CloudIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useSettingsSearchTarget } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { useCloudLinkState } from "~/cloud/cloudLinkState";
import type { EnvironmentPresentation } from "~/state/environments";
import { useSharingAccount } from "./AccessAccount";
import { AdvancedAccess } from "./parts/AdvancedAccess";
import {
  AccessConfirmation,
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

/** Signed out: a banner that asks to sign in. Signed in: the account and its actions. */
function AccountSection({
  host,
  hosted,
  onSignOut,
}: {
  readonly host: SharingHost;
  readonly hosted: boolean;
  readonly onSignOut: () => void;
}) {
  const gt = useGT();
  const account = useSharingAccount();
  const link = useCloudLinkState(host.environmentId);
  const searchTarget = useSettingsSearchTarget<HTMLElement>("connect-account");
  const hostLinked = link.data?.linked === true && !link.data.linkRevoked;
  const { used, limit } = account.usage;
  if (account.signInStatus === "unavailable") return null;

  let body: ReactNode;
  if (!account.signedIn && hostLinked) {
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
        <Avatar src={null} initial={<CloudIcon className="size-4" />} />
        <div className="grid min-w-48 flex-1">
          <p className="text-sm font-medium">
            <T>This computer has joined a Bottega account</T>
          </p>
          <p className="text-xs text-muted-foreground">
            <T>
              Devices that connect through the account keep working. Sign in here to see the other
              computers on the account.
            </T>
          </p>
        </div>
        <Button size="sm" disabled={account.busy} onClick={() => account.activate(false)}>
          <T>Sign in</T>
        </Button>
      </div>
    );
  } else if (!account.signedIn) {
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
        {account.signInStatus === "loading" ? (
          <StepWaiting>{gt("Checking your account…")}</StepWaiting>
        ) : (
          <Button disabled={account.busy} onClick={() => account.activate(!account.hostDenial)}>
            <T>Sign in or sign up</T>
          </Button>
        )}
      </div>
    );
  } else {
    const detail = hosted
      ? gt("Used to connect the computers on your account")
      : account.active
        ? used !== null && limit !== null
          ? gt("This computer has joined · {used} of {limit} computers used", { used, limit })
          : gt("This computer has joined")
        : account.outOfComputers
          ? gt("Your account has no free computer slot, so this computer hasn’t joined")
          : (account.hostDenial ??
            gt("This computer hasn’t joined yet, so devices can’t connect through the account"));
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
        <Avatar
          src={account.avatar}
          initial={(account.name ?? account.email ?? "B").charAt(0).toUpperCase()}
        />
        <div className="grid min-w-48 flex-1">
          <p className="text-sm font-medium break-all">{account.email ?? account.name}</p>
          <p className="text-xs text-muted-foreground">{detail}</p>
          {account.error && !account.outOfComputers ? (
            <p role="alert" className="text-xs text-destructive">
              {account.error}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {!hosted && !account.active && !account.outOfComputers && !account.hostDenial ? (
            <Button size="sm" disabled={account.busy} onClick={() => account.activate(true)}>
              <T>Let this computer join</T>
            </Button>
          ) : account.manage ? (
            <Button
              size="sm"
              variant={account.outOfComputers ? "outline" : "ghost"}
              onClick={account.manage}
            >
              {account.outOfComputers
                ? gt("Manage computers on your account")
                : gt("Manage account")}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost-destructive" disabled={account.busy} onClick={onSignOut}>
            <T>Sign out</T>
          </Button>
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
      <SectionHeading title={gt("Bottega account")} />
      {body}
    </section>
  );
}

export function AccessManagement({
  host,
  outbound,
  remote,
  onAdd,
  onManage,
}: {
  readonly host: SharingHost;
  readonly outbound: ReadonlyArray<EnvironmentPresentation>;
  readonly remote: boolean;
  readonly onAdd: () => void;
  readonly onManage: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const account = useSharingAccount();
  const devicesTarget = useSettingsSearchTarget<HTMLElement>("access-devices");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const hosted = host.environmentId === null;
  const phase = host.environment?.connection.phase;
  const reconnecting =
    !hosted && host.snapshot !== null && phase !== undefined && phase !== "connected";
  const canAdd = !(remote && !host.canWrite);

  return (
    <>
      {remote ? null : (
        <AccountSection
          host={host}
          hosted={hosted}
          onSignOut={() =>
            setConfirmation({
              title: gt("Sign out of your Bottega account?"),
              description: gt(
                "Devices connected through your account will disconnect, and other computers on the account will no longer appear here. Wi-Fi connections stay available.",
              ),
              action: gt("Sign out"),
              run: account.signOut,
            })
          }
        />
      )}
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
          title={hosted ? gt("Connected computers") : gt("Connected devices")}
          action={
            reconnecting ? (
              <StepWaiting>{gt("Reconnecting. The list below may be out of date.")}</StepWaiting>
            ) : canAdd ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={!hosted && !host.canWrite}
                onClick={onAdd}
              >
                <PlusIcon aria-hidden />
                {hosted ? gt("Connect a computer") : gt("Add device")}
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
              <ul aria-label={gt("Controlling this computer")} className={LIST_CLASS}>
                {host.devices.map((device) => (
                  <DeviceRow key={device.key} host={host} device={device} />
                ))}
              </ul>
            ) : (
              <EmptyList>
                {host.environmentId && !host.canRead
                  ? gt("You don’t have permission to see who can control this computer.")
                  : gt("No devices can control {computer} yet.", {
                      computer: host.environment?.label ?? gt("this computer"),
                    })}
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
            <ul aria-label={gt("Controlled by this computer")} className={LIST_CLASS}>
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
      </section>
      {hosted ? null : <AdvancedAccess host={host} remote={remote} />}
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </>
  );
}
