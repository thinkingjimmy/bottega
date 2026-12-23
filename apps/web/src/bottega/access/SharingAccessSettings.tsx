/**
 * [INPUT]: Settings navigation, the environment catalog, and the live sharing snapshot.
 * [OUTPUT]: The Sharing & access page: header, the connection guide, or the management view.
 * [POS]: Entry point for the desktop and web access settings route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigate, useSearch } from "@tanstack/react-router";
import type { AuthAccessSnapshot } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { ChevronLeftIcon } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";

import { useSettingsBackAction } from "~/bottega/sidebar/SettingsBackAction";
import { connectDeviceName } from "~/components/settings/ConnectionsSettings.logic";
import { SettingsPageContainer } from "~/components/settings/settingsLayout";
import { toastManager } from "~/components/ui/toast";
import {
  useEnvironment,
  useEnvironments,
  usePrimaryEnvironmentId,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { relayEnvironmentDiscovery } from "~/state/relay";
import { useAtomCommand } from "~/state/use-atom-command";
import { SharingAccountProvider, useSharingAccount } from "./AccessAccount";
import { AccessManagement, AccountSection } from "./AccessManagement";
import { AccessOnboarding } from "./AccessOnboarding";
import {
  type AccessGoal,
  type AccessMethod,
  hasPendingSharingAuth,
  readGuideDraft,
  resolveGuideSelection,
  saveGuideDraft,
} from "./accessState";
import {
  availableAccountComputers,
  controlledComputers,
  findNewIncomingDevice,
  hasSharingSetup,
} from "./SharingAccessSettings.logic";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { ConnectAccountFullDialog } from "~/bottega/connect/ConnectAccountFullDialog";
import { ConnectSettingsPage } from "~/bottega/connect/ConnectSettingsPage";
import { useSharingAccess } from "./useSharingAccess";

export function SharingAccessSettings() {
  const localId = usePrimaryEnvironmentId();
  // bottega: Account-only Connect merges Environments and Sharing & access into one page.
  if (isHidden("environments-page")) {
    return (
      <SharingAccountProvider environmentId={localId}>
        <ConnectSettingsPage />
        <AccountFullDialog />
      </SharingAccountProvider>
    );
  }
  return <LegacySharingAccessSettings localId={localId} />;
}

/** The account's offer to switch remote control to this computer, for both pages. */
function AccountFullDialog() {
  const account = useSharingAccount();
  return (
    <ConnectAccountFullDialog
      offer={account.remoteControlSwitchOffer}
      onSwitch={(replacedEnvironmentId) =>
        void account.switchRemoteControlHere(replacedEnvironmentId)
      }
      onCancel={account.dismissRemoteControlSwitchOffer}
    />
  );
}

function LegacySharingAccessSettings({ localId }: { readonly localId: EnvironmentId | null }) {
  const { environments } = useEnvironments();
  const requested = useSearch({
    strict: false,
    select: (search) =>
      typeof search.machine === "string" ? EnvironmentId.make(search.machine) : null,
  });
  const remote =
    requested !== null &&
    requested !== localId &&
    environments.some(({ environmentId }) => environmentId === requested);
  const environmentId = remote ? requested : localId;
  return (
    <SharingAccountProvider environmentId={environmentId}>
      <SharingAccessPage
        key={environmentId ?? "client"}
        environmentId={environmentId}
        localId={localId}
        remote={remote}
      />
      <AccountFullDialog />
    </SharingAccountProvider>
  );
}

/** A path back to this computer's page, with the current page's name after it. */
function Breadcrumb({
  back,
  onBack,
  current,
}: {
  readonly back: string;
  readonly onBack: () => void;
  readonly current: string;
}) {
  const gt = useGT();
  return (
    <nav
      aria-label={gt`Location`}
      className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
    >
      <button
        type="button"
        onClick={onBack}
        className="-ms-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ChevronLeftIcon aria-hidden className="size-3.5" />
        {back}
      </button>
      <span aria-hidden>/</span>
      <span>{current}</span>
    </nav>
  );
}

function SkeletonBar({ width, height = 10 }: { readonly width: number; readonly height?: number }) {
  return <span className="block max-w-full rounded-sm bg-muted" style={{ width, height }} />;
}

/** Mirrors the management layout so nothing jumps when the data arrives. */
function LoadingSkeleton() {
  const gt = useGT();
  const row = (first: number, second: number) => (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <span className="size-[34px] shrink-0 rounded-lg bg-muted" />
      <span className="grid flex-1 gap-1.5">
        <SkeletonBar width={first} height={12} />
        <SkeletonBar width={second} />
      </span>
      <SkeletonBar width={44} />
    </li>
  );
  return (
    <div aria-busy className="grid gap-4">
      <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3">
        <span className="size-[34px] shrink-0 rounded-full bg-muted" />
        <span className="grid gap-1.5">
          <SkeletonBar width={140} height={12} />
          <SkeletonBar width={200} />
        </span>
      </div>
      <h2 className="text-base font-semibold">
        <T>Connected devices</T>
      </h2>
      <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border bg-card">
        {row(120, 150)}
        {row(90, 120)}
        {row(140, 110)}
      </ul>
      <span role="status" className="sr-only">
        {gt`Loading this computer’s access settings`}
      </span>
    </div>
  );
}

function SharingAccessPage({
  environmentId,
  localId,
  remote,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly localId: EnvironmentId | null;
  readonly remote: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const host = useSharingAccess(environmentId, remote);
  const local = useEnvironment(localId);
  const account = useSharingAccount();
  const { environments, isReady } = useEnvironments();
  const relayEnvironments = useRetainedRelayEnvironments();
  const refreshRelayEnvironments = useAtomCommand(relayEnvironmentDiscovery.refresh);
  const outbound = controlledComputers(environments, account.signedIn);
  const accountComputers =
    !remote && account.signedIn
      ? availableAccountComputers([...relayEnvironments.values()], localId, outbound)
      : [];
  const refreshAccountComputers = useEffectEvent(refreshRelayEnvironments);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Populate other computers on the signed-in account when Sharing & access opens.
  useEffect(() => {
    if (!remote && account.signedIn) void refreshAccountComputers();
  }, [remote, account.signedIn]);
  const [draft, setDraft] = useState(
    () =>
      (hasPendingSharingAuth(environmentId) ? readGuideDraft(environmentId) : null) ?? {
        adding: false,
        goal: "phone" as AccessGoal,
        route: "connect" as AccessMethod,
      },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clear any stored guide draft from sessionStorage once the page mounts.
  useEffect(() => {
    saveGuideDraft(environmentId, null);
  }, [environmentId]);
  const { adding, goal, route } = draft;
  const beforeDevices = useRef<Set<string> | null>(null);
  const hasSetup = hasSharingSetup({
    incomingCount: host.devices.length,
    outboundCount: outbound.length,
    remote,
    hostAccountJoined: host.account.id !== null,
    accountComputerCount: accountComputers.length,
  });
  const showGuide = adding || (!remote && !hasSetup);
  const hosted = host.environmentId === null;

  function updateDraft(next: {
    readonly adding: boolean;
    readonly goal: AccessGoal;
    readonly route: AccessMethod;
  }) {
    setDraft(next);
    saveGuideDraft(environmentId, next.adding || !hasSetup ? next : null);
  }

  function finish(name: string) {
    saveGuideDraft(environmentId, null);
    setDraft({ adding: false, goal: "phone", route: "connect" });
    toastManager.add({ type: "success", title: gt`${{ name }} connected` });
  }

  function closeAdding() {
    saveGuideDraft(environmentId, null);
    setDraft((current) => ({ ...current, adding: false }));
  }

  function startAdding() {
    beforeDevices.current = new Set(host.devices.map(({ key }) => key));
    updateDraft({
      adding: true,
      goal: "phone",
      route: host.account.active || account.signedIn || !host.wifiEnabled ? "connect" : "wifi",
    });
  }
  const canCloseAdding = adding && (remote || hasSetup);
  useSettingsBackAction(canCloseAdding ? closeAdding : null);

  const { activeGoal, activeMethod } = resolveGuideSelection({
    goal,
    route,
    hosted,
    remote,
    incomingBlocked: Boolean(host.pairingDenial),
    accountAvailable: account.signInStatus !== "unavailable",
    incomingAccountActive: host.account.active,
    canChangeWifi: host.canChangeWifi,
    wifiEnabled: host.wifiEnabled,
  });

  const recordIncomingConnection = useEffectEvent((snapshot: AuthAccessSnapshot | null) => {
    if (!snapshot) return;
    const previous = beforeDevices.current;
    beforeDevices.current = new Set(host.devices.map(({ key }) => key));
    const match = findNewIncomingDevice(
      host.devices,
      previous,
      showGuide,
      activeGoal,
      activeMethod,
    );
    if (match) finish(connectDeviceName({ client: match.metadata }, m));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Finish the guide only when the host reports a new authorized client.
  useEffect(() => {
    recordIncomingConnection(host.snapshot);
  }, [host.snapshot]);

  function openSharing(machine: EnvironmentId | undefined) {
    void navigate({
      to: "/settings/access",
      search: (previous) => ({ ...previous, machine }),
      hash: "",
    });
  }

  const remoteName = host.environment?.label ?? gt`Computer`;
  const localName = local?.label ?? gt`This computer`;
  const readOnly = remote && !host.canWrite;
  const waitingForData = !isReady || (host.canRead && host.access.isPending && !host.snapshot);
  const crumb: ReactNode = canCloseAdding ? (
    <Breadcrumb
      back={remote ? remoteName : gt`Sharing & access`}
      current={gt`Add device`}
      onBack={closeAdding}
    />
  ) : remote ? (
    <Breadcrumb back={localName} current={remoteName} onBack={() => openSharing(undefined)} />
  ) : null;

  return (
    <SettingsPageContainer
      width="readable"
      searchTargetFallbacks={
        showGuide
          ? {
              "authorized-clients": "access-onboarding",
              "access-devices": "access-onboarding",
              "access-controlled-computers": "access-onboarding",
              "connections-environment": "access-onboarding",
              "connect-account": "access-onboarding",
              "access-connect": "access-onboarding",
              "network-access": "access-onboarding",
              "connect-device-approval": "access-onboarding",
              "hold-webhooks-while-offline": "access-onboarding",
              "preview-tunnel": "access-onboarding",
              "publish-agent-activity": "access-onboarding",
              "access-mcp": "access-onboarding",
            }
          : {
              "authorized-clients": "access-devices",
              "connections-environment": "access-devices",
              "access-controlled-computers": "access-devices",
              ...(remote && { "connect-account": "access-devices" }),
            }
      }
      header={
        <div className="grid gap-1.5">
          {crumb}
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {canCloseAdding ? gt`Add device` : remote ? remoteName : gt`Sharing & access`}
            {readOnly ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                <T>Read only</T>
              </span>
            ) : null}
          </h1>
          {readOnly ? (
            <p className="text-sm text-muted-foreground">
              {gt`You’re connected from ${{ computer: localName }} and can only view. To make changes, use ${{ remote: remoteName }}.`}
            </p>
          ) : null}
        </div>
      }
    >
      {waitingForData ? (
        <LoadingSkeleton />
      ) : showGuide ? (
        <>
          {!adding && !remote && host.account.id ? <AccountSection host={host} /> : null}
          <AccessOnboarding
            host={host}
            remote={remote}
            goal={goal}
            route={route}
            showSignOut={!remote && !hasSetup && !host.account.id}
            onGoal={(nextGoal) => updateDraft({ ...draft, goal: nextGoal })}
            onRoute={(nextRoute) => updateDraft({ ...draft, route: nextRoute })}
            onConnecting={() => {
              if (!adding) updateDraft({ ...draft, adding: true });
            }}
            onConnected={finish}
          />
        </>
      ) : (
        <AccessManagement
          host={host}
          outbound={outbound}
          accountComputers={accountComputers}
          remote={remote}
          onAdd={startAdding}
          onManage={openSharing}
        />
      )}
    </SettingsPageContainer>
  );
}
