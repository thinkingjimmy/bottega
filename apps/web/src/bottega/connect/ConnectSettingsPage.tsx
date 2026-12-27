/**
 * [INPUT]: SharingHost, SharingAccount, EnvironmentCatalog, relay discovery, PeerLink state, update checks, client settings, and the account's plan while the relay bills.
 * [OUTPUT]: Finalized 3-stage desktop & web Connect page (Signed-Out B3, Stage 2 three-step guide, Stage 3 Unified Map/List + Detail + Cross-Computer Delegation + Advanced), with the plan's notice at its top, the plan dialogs, and the return from the checkout. While the account's plan pauses this computer, its own node and its switch say "paused", and the page tells the computer's server to check the plan when it opens and when the window comes back.
 * [POS]: Single unified Connect settings screen replacing both Environments and Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  connectLinkFailureMessage,
  delegationRouteUpdate,
  countUnattributedPeerLinkBotSessionsFromSnapshot,
  mintAndLinkPeer,
  type ConnectPeerUnlinkOutcome,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import { hasConnectRelayRoute } from "@t3tools/client-runtime/bottega/connect-refusal";
import { isRelayOnlyConnection } from "@t3tools/client-runtime/bottega/connect-compatibility";
import { explainSignOut } from "@t3tools/client-runtime/bottega/connect-revocations";
import { connectRevocations } from "./connectRevocations";
import { Button } from "~/components/ui/button";
import {
  environmentMcpUrl,
  RelayConnectionRegistration,
  RelayConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { linkableMachines, offersLinkedEnvironments } from "@t3tools/client-runtime/link-request";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  type AuthMcpClientAccess,
  AuthSettingsWriteScope,
} from "@t3tools/contracts/auth";
import type { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import type { ConnectDirection } from "@t3tools/shared/bottega/connect";
import { shouldDefaultToListView } from "@t3tools/shared/bottega/connect";
import { useLocation } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { msg, T, useGT, useMessages } from "gt-react";
import { LockIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { useSharingAccount, type RemoteControlTurnOffResult } from "~/bottega/access/AccessAccount";
import { remoteControlStateOf } from "~/bottega/access/remoteControlState";
import {
  pendingRemoteControlSwitchAtom,
  switchReplacedOffIdsAtom,
} from "~/bottega/access/remoteControlSwitchStore";
import { useSharingAccess } from "~/bottega/access/useSharingAccess";
import { useCloudLinkState } from "~/cloud/cloudLinkState";
import { retryClerkLoad } from "~/components/clerk/clerkLoadFailure";
import {
  SettingsPageContainer,
  useSettingsSearchTarget,
  useSettingsSearchTargetId,
} from "~/components/settings/settingsLayout";
import { toastManager } from "~/components/ui/toast";
import { environmentCatalog } from "~/connection/catalog";
import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import { isElectron } from "~/env";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { authEnvironment } from "~/state/auth";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import {
  useEnvironments,
  usePrimaryEnvironment,
  usePrimaryEnvironmentId,
  useRelayEnvironmentDiscovery,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { peerLinkEnvironment } from "~/state/peerLinks";
import { mintPairingCodeOn } from "~/state/peerPairingCode";
import { useEnvironmentQuery } from "~/state/query";
import { relayEnvironmentDiscovery } from "~/state/relay";
import { serverEnvironment } from "~/state/server";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
  usePreparedConnection,
} from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { resolveServerConfigVersionMismatch } from "~/versionSkew";
import { ConnectAccountCard } from "./ConnectAccountCard";
import { useLiveCloudLinkState } from "./useLiveCloudLinkState";
import {
  extractIncomingPeerLinkSessionsFromSnapshot,
  resolveConnectDelegationRows,
  runConnectDelegationTurnOff,
  runConnectDisconnectDelegationCleanup,
  type ConnectDelegationMachineInfo,
  type ConnectDelegationRow,
  type IncomingPeerLinkSessionsByHost,
} from "./connectDelegation.logic";
import { ConnectDeviceDetailPanel } from "./ConnectDeviceDetailPanel";
import { DeviceNoticeHistory } from "./DeviceNotices";
import { ConnectDevicesHeader, ConnectDeviceStage, type ConnectViewMode } from "./ConnectDeviceMap";
import { ConnectMoreSettings } from "./ConnectMoreSettings";
import { ConnectControllerOnlyRow } from "./ConnectControllerOnlyRow";
import { ConnectHostWslSection } from "./ConnectHostWslSection";
import { ConnectNoDevicesView } from "./ConnectNoDevicesView";
import { ConnectPlanDialogs } from "./ConnectPlanDialogs";
import { ConnectSignedOutView } from "./ConnectSignedOutView";
import { useConnectPlan, useHostPlanCheck } from "./useConnectPlan";
import { useConnectPurchaseReturn } from "./useConnectPurchaseReturn";
import { showRemoteControlRecoveryRelisting } from "./connectRelisting";
import { sharingClientMetadata } from "~/bottega/access/accessState";
import {
  buildConnectDeviceList,
  canSignOutConnectDevice,
  type ConnectDeviceItem,
  executeConnectDirectionChange,
  hasOutgoingConnectEntry,
  switchReplacedOffActive,
  turnedOffIdsUnconfirmed,
  resolveConnectStage,
  resolveOutgoingUnavailableReason,
  retainAccountComputersListed,
  showsRemoteControlOff,
} from "./connectDevices.logic";
import { isViewerComputer } from "./connectOnboarding.logic";

const EMPTY_UPDATE_STATE_ATOM = Atom.make(null);
const connectDelegationAccessAtom = environmentAtomList(
  "bottega:connect-delegation:access",
  (environmentId) => authEnvironment.accessChanges({ environmentId, input: null }),
);

function ConnectLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <div className="h-[60px] animate-pulse rounded-xl bg-muted/60" />
      <div className="h-[320px] animate-pulse rounded-xl bg-muted/60" />
    </div>
  );
}

/** The Connect page with the plan dialogs that its account card and its notice open. */
export function ConnectSettingsPage() {
  const primaryId = usePrimaryEnvironmentId();
  const account = useSharingAccount();
  return (
    <ConnectPlanDialogs
      thisEnvironmentId={primaryId}
      // This computer's own turn-off also makes it stop serving its devices at once.
      turnOffThisComputer={account.turnOffRemoteControl}
      turnOffOtherComputer={account.turnOffRemoteControlFor}
    >
      <ConnectSettingsPageContent />
    </ConnectPlanDialogs>
  );
}

function ConnectSettingsPageContent() {
  const gt = useGT();
  const m = useMessages();
  const primaryId = usePrimaryEnvironmentId();
  const primaryEnvironment = usePrimaryEnvironment();
  const { environments, isReady } = useEnvironments();
  const discovery = useRelayEnvironmentDiscovery();

  // bottega: While the page shows a computer the host refused, the recovery watch relists
  // the account — a disconnect the user re-allows there is invisible until the next listing.
  const refusalBlockedShown = environments.some(
    (env) => env.relayManaged && env.connection.retryableHostRefusal === true,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps the relisting registry's count of watched screens in step with this page while mounted.
  useEffect(() => {
    if (!refusalBlockedShown) return;
    return showRemoteControlRecoveryRelisting();
  }, [refusalBlockedShown]);
  const discoveredEnvironments = useRetainedRelayEnvironments();
  const host = useSharingAccess(primaryId, false);
  const account = useSharingAccount();
  const refreshRelayEnvironments = useAtomCommand(relayEnvironmentDiscovery.refresh, {
    reportFailure: false,
  });
  const refreshAccountComputers = useEffectEvent(() => {
    if (!discovery.refreshing) {
      void refreshRelayEnvironments();
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Populate other computers on the signed-in account when Connect opens or sign-in recovers.
  useEffect(() => {
    if (account.signedIn) {
      refreshAccountComputers();
    }
  }, [account.signedIn]);
  // bottega: a computer turned off from another device re-reads its link state while this page
  // is open, so the switch does not stay stale.
  useLiveCloudLinkState(primaryId);
  // bottega: the account's plan is read while this page is open, and a buyer who comes back
  // from the checkout is received here. Both show nothing while the relay does not bill.
  useConnectPlan();
  useConnectPurchaseReturn();
  const removedEnvironmentIds = useAtomValue(environmentCatalog.removedIdsValueAtom);
  const updateHostSettings = useUpdateEnvironmentSettings(primaryId);
  const hashTargetId = useLocation({
    select: (location) => location.hash.replace(/^#/u, "") || null,
  });
  const searchTargetId = useSettingsSearchTargetId() ?? hashTargetId;
  const devicesTarget = useSettingsSearchTarget<HTMLElement>("connect-devices");
  const nowMinute = useNowMinute();

  const approveConnect = useAtomCommand(authEnvironment.approveConnectDevice, {
    reportFailure: false,
  });
  const revokePairing = useAtomCommand(authEnvironment.revokePairingLink, {
    reportFailure: false,
  });
  const revokeConnect = useAtomCommand(authEnvironment.revokeConnectDevice, {
    reportFailure: false,
  });
  const signOutConnect = useAtomCommand(authEnvironment.signOutConnectDevice, {
    reportFailure: false,
  });
  const revokeClient = useAtomCommand(authEnvironment.revokeClient, { reportFailure: false });
  const revokePeerLinkSessions = useAtomCommand(authEnvironment.revokePeerLinkSessions, {
    reportFailure: false,
  });
  const updatePeerRoutes = useAtomCommand(peerLinkEnvironment.updateRoutes, {
    reportFailure: false,
  });
  const peerLinkCommand = useAtomCommand(peerLinkEnvironment.link, {
    // The failure cause holds the request and its one-time code; keep it out of the console.
    reportFailure: false,
    reportDefect: false,
  });
  const peerUnlinkCommand = useAtomCommand(peerLinkEnvironment.unlink, {
    reportFailure: false,
  });
  const pendingSignOuts = useAtomValue(connectRevocations.pending);
  const journalFailed = useAtomValue(connectRevocations.storageFailed);

  const controllerOnly = isLocalEnvironmentDisabled();
  const hostConfig = host.configuration ?? primaryEnvironment?.serverConfig ?? null;

  // Whole-page organization policy lock
  const connectPolicyDenial = managedCapabilityDenial(hostConfig?.managedPolicy, "connect", m);

  const updateVersionsById = new Map<EnvironmentId, string>();
  for (const env of environments) {
    const mismatch = resolveServerConfigVersionMismatch(env.serverConfig);
    if (mismatch) updateVersionsById.set(env.environmentId, mismatch.clientVersion);
  }

  const hostMismatch = resolveServerConfigVersionMismatch(hostConfig);

  // bottega: ids of peers this page turned off, so their rows read off at once instead of
  // flipping back on while the relay listing catches up.
  const [peerTurnedOffIds, setPeerTurnedOffIds] = useState<ReadonlySet<EnvironmentId>>(new Set());

  // "Off" for everything that asks whether a device can reach this computer. A computer that
  // the account's plan paused is not reached either, also while a turn-on is in progress.
  const hostReachable = account.remoteControlReachable ?? account.remoteControlOn;
  const hostRemoteControlOff = account.signedIn && host.account.id !== null && !hostReachable;
  // Only what the user reads tells paused from off: "on" that devices do not reach is paused.
  const hostRemoteControlPaused =
    hostRemoteControlOff && (account.remoteControlPaused === true || account.remoteControlOn);
  // The same reading thisComputerKnowsPlans() makes: the link state of this computer was
  // read. `host.account.loading` would not do — it is also false when the state cannot be
  // read at all, and then the store's gate would drop the check silently.
  const hostLinkState = useCloudLinkState(primaryId);
  // bottega: the server of a paused computer, or of one whose plan has ended, asks the relay
  // now when this page opens and when the window comes back, so it returns without its timer.
  useHostPlanCheck({
    thisComputerPaused: account.remoteControlPaused === true,
    thisComputerKnown: hostLinkState.data !== null,
  });

  // bottega: the overlay holds until the listing itself reads the computer as off. The computer
  // a switch replaces reads off from the moment the user chose the switch; its id is not kept
  // in `peerTurnedOffIds`, because a failed switch puts the computer back. A successful switch
  // adds it to `switchReplacedOffIdsAtom`, which holds until the listing confirms the turn-off.
  const pendingSwitch = useAtomValue(pendingRemoteControlSwitchAtom);
  const switchReplacedId = pendingSwitch?.replacedEnvironmentId ?? null;
  const switchReplacedOffEntries = useAtomValue(switchReplacedOffIdsAtom);
  const relaySession = useAtomValue(managedRelaySessionAtom);
  const switchReplacedOffActiveIds = switchReplacedOffActive(
    switchReplacedOffEntries,
    relaySession,
    discovery.listedAt,
  );
  // A pending switch's replaced computer and a successful one's active overlay read off
  // whatever the listing says; only the turn-offs this page started wait for the listing.
  const overlaidIds = new Set([
    ...peerTurnedOffIds,
    ...(switchReplacedId !== null ? [switchReplacedId] : []),
  ]);
  const unconfirmedTurnedOffIds = new Set([
    ...turnedOffIdsUnconfirmed(overlaidIds, discoveredEnvironments),
    ...switchReplacedOffActiveIds,
  ]);

  const { host: hostNode, peers: livePeers } = buildConnectDeviceList({
    primaryEnvironmentId: primaryId,
    hostEnvironment: primaryEnvironment,
    hostConfig,
    hostControllerOnly: controllerOnly,
    hostRemoteControlOff,
    hostRemoteControlPaused,
    hostUpdateVersion: hostMismatch?.clientVersion ?? null,
    environments,
    discoveredEnvironments,
    listedAt: discovery.listed ? discovery.listedAt : undefined,
    incomingDevices: host.devices,
    pendingRequests: host.requests,
    removedEnvironmentIds,
    turnedOffIds: unconfirmedTurnedOffIds,
    updateVersionsById,
    hostFallbackName: gt`This computer`,
    genericDeviceNames: {
      iphone: "iPhone",
      ipad: "iPad",
      "android-phone": gt`Android phone`,
      "android-tablet": gt`Android tablet`,
      phone: gt`Phone`,
      tablet: gt`Tablet`,
    },
  });

  // Turn-offs this page started end with the listing's own reading; the pending switch's id
  // never enters this set, because a failed switch puts the computer back.
  const unconfirmedKeptIds = new Set(
    [...peerTurnedOffIds].filter((id) => unconfirmedTurnedOffIds.has(id)),
  );
  if (unconfirmedKeptIds.size !== peerTurnedOffIds.size) {
    setPeerTurnedOffIds(unconfirmedKeptIds);
  }

  const peers = livePeers;
  const all = hostNode ? [hostNode, ...peers] : peers;

  // A successful switch's overlay ends with the first discovery listing newer than the
  // success, and with the sign-in it belongs to.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Drops the overlays the sign-in or a fresh listing retires.
  useEffect(() => {
    if (switchReplacedOffActiveIds.size !== switchReplacedOffEntries.size) {
      const kept = new Map(
        [...switchReplacedOffEntries.entries()].filter(([id]) =>
          switchReplacedOffActiveIds.has(id),
        ),
      );
      void appAtomRegistry.set(switchReplacedOffIdsAtom, kept);
    }
  }, [switchReplacedOffEntries, switchReplacedOffActiveIds]);

  // bottega: the guide is about this computer, so it needs one that
  // the signed-in account can share.
  const viewerComputer = isViewerComputer({
    hostEnvironmentId: host.environmentId,
    signedIn: account.signedIn,
    hostAccountId: host.account.id,
    viewerMatchesHost: host.account.viewerMatches,
  });
  const [lastListing, setLastListing] = useState({
    accountId: account.userId,
    listed: discovery.listed,
  });
  const accountComputersListed = retainAccountComputersListed(
    lastListing,
    account.userId,
    discovery,
  );
  if (lastListing.accountId !== account.userId || lastListing.listed !== accountComputersListed) {
    setLastListing({ accountId: account.userId, listed: accountComputersListed });
  }

  const stage = resolveConnectStage({
    signedIn: account.signedIn,
    hostLinked: host.account.id !== null,
    peerCount: peers.length,
    thisComputerReadsOff: viewerComputer && !account.remoteControlOn,
    accountComputersListed,
  });

  const [userViewMode, setUserViewMode] = useState<ConnectViewMode | null>(null);
  const viewMode: ConnectViewMode =
    userViewMode ?? (shouldDefaultToListView(all.length) ? "list" : "map");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const firstPeerMachine = peers.find((item) => item.role === "computer" || item.role === "server");
  const resolvedSelectedId =
    searchTargetId === "wsl-backend"
      ? (hostNode?.id ?? selectedId)
      : searchTargetId === "linked-environments" && firstPeerMachine !== undefined
        ? firstPeerMachine.id
        : selectedId && all.some((item) => item.id === selectedId)
          ? selectedId
          : (peers[0]?.id ?? hostNode?.id ?? null);

  const selectedDevice = all.find((item) => item.id === resolvedSelectedId) ?? null;
  // bottega: rename persists either on the reachable peer itself or in the local host's
  // customizations; with neither destination the pencil would silently discard the edit.
  const selectedDeviceCanRename =
    selectedDevice === null
      ? false
      : selectedDevice.role === "host" ||
        (primaryId !== null && host.canWriteSettings) ||
        (selectedDevice.environmentId !== null &&
          selectedDevice.environment?.connection.phase === "connected" &&
          readEnvironmentScope(selectedDevice.environmentId, AuthSettingsWriteScope));
  const selectedSourceEnvId =
    selectedDevice !== null &&
    (selectedDevice.role === "host" ||
      selectedDevice.role === "computer" ||
      selectedDevice.role === "server")
      ? selectedDevice.environmentId
      : null;
  const selectedPeerEnvId =
    selectedSourceEnvId !== null && selectedSourceEnvId !== primaryId ? selectedSourceEnvId : null;
  const selectedPeerConnected = selectedDevice?.environment?.connection.phase === "connected";

  const canReadHostAccess = useEnvironmentScope(primaryId, AuthAccessReadScope);
  const canWriteHostAccess = useEnvironmentScope(primaryId, AuthAccessWriteScope);
  const canReadPeerAccess = useEnvironmentScope(selectedPeerEnvId, AuthAccessReadScope);
  const peerEnvTargets = peers.flatMap((peer) =>
    peer.environmentId !== null ? [{ environmentId: peer.environmentId }] : [],
  );
  const readablePeerIds = useEnvironmentsWithScope(peerEnvTargets, AuthAccessReadScope);
  const writablePeerIds = useEnvironmentsWithScope(peerEnvTargets, AuthAccessWriteScope);
  const hasAccountSession = account.signedIn && account.signInStatus === "ready";
  const hostOffersLinks = primaryId !== null && offersLinkedEnvironments(hostConfig);
  const selectedPeerOffersLinks =
    selectedPeerEnvId !== null &&
    selectedPeerConnected &&
    offersLinkedEnvironments(selectedDevice?.environment?.serverConfig);

  const hostLinksQuery = useEnvironmentQuery(
    primaryId !== null && hostOffersLinks && canReadHostAccess
      ? peerLinkEnvironment.list({ environmentId: primaryId, input: {} })
      : null,
  );
  const peerLinksQuery = useEnvironmentQuery(
    selectedPeerEnvId !== null && selectedPeerOffersLinks && canReadPeerAccess
      ? peerLinkEnvironment.list({ environmentId: selectedPeerEnvId, input: {} })
      : null,
  );
  const connectedReadablePeerIds = peers.flatMap((peer) =>
    peer.environmentId !== null &&
    peer.environmentId !== primaryId &&
    peer.environment?.connection.phase === "connected" &&
    readablePeerIds.has(peer.environmentId)
      ? [peer.environmentId]
      : [],
  );
  const peerAccessResults = useAtomValue(
    connectDelegationAccessAtom(environmentIdsKey(connectedReadablePeerIds)),
  );
  const { incomingSessionsByHost, unattributedBotSessionsByHost } = (() => {
    const byHost = new Map<
      EnvironmentId,
      ReadonlyMap<EnvironmentId, ReadonlyArray<AuthSessionId>>
    >();
    const unattributedByHost = new Map<EnvironmentId, number>();
    if (primaryId !== null && host.snapshot !== null) {
      byHost.set(primaryId, extractIncomingPeerLinkSessionsFromSnapshot(host.snapshot));
      unattributedByHost.set(
        primaryId,
        countUnattributedPeerLinkBotSessionsFromSnapshot(host.snapshot),
      );
    }
    for (let index = 0; index < connectedReadablePeerIds.length; index += 1) {
      const peerId = connectedReadablePeerIds[index]!;
      const result = peerAccessResults[index];
      if (!result || !AsyncResult.isSuccess(result)) continue;
      if (result.value.type !== "snapshot") continue;
      byHost.set(peerId, extractIncomingPeerLinkSessionsFromSnapshot(result.value.payload));
      unattributedByHost.set(
        peerId,
        countUnattributedPeerLinkBotSessionsFromSnapshot(result.value.payload),
      );
    }
    return {
      incomingSessionsByHost: byHost as IncomingPeerLinkSessionsByHost,
      unattributedBotSessionsByHost: unattributedByHost,
    };
  })();

  const pendingDelegations = [
    ...(primaryId
      ? (hostLinksQuery.data?.pendingRevocations ?? []).map((ref) => ({ from: primaryId, ref }))
      : []),
    ...(selectedPeerEnvId
      ? (peerLinksQuery.data?.pendingRevocations ?? []).map((ref) => ({
          from: selectedPeerEnvId,
          ref,
        }))
      : []),
  ];
  const hostPeerLinks = hostLinksQuery.data?.links ?? [];
  const selectedPeerLinks = peerLinksQuery.data?.links ?? [];

  const reachableMachines = linkableMachines({
    environments,
    threadEnvironmentId: null,
    links: [],
    connect: discoveredEnvironments,
  });
  const reachableById = new Map(
    reachableMachines.map((machine) => [machine.environmentId, machine]),
  );

  const primaryIsSameAccount =
    primaryId !== null &&
    host.account.id !== null &&
    (account.userId === null || host.account.id === account.userId);
  const sameAccountScope = {
    connect: discoveredEnvironments,
    primarySameAccountId: primaryIsSameAccount ? primaryId : null,
  };

  const primaryMachineInfo: ConnectDelegationMachineInfo | null =
    primaryId !== null
      ? {
          environmentId: primaryId,
          name: hostNode?.name ?? primaryEnvironment?.label ?? gt`This computer`,
          role: "host",
          online: true,
          connected: true,
          compatible: true,
          pendingApproval: false,
          direction: "both",
          offersLinks: hostOffersLinks,
          canWriteAccess: canWriteHostAccess,
          hasReachableUrls: (reachableById.get(primaryId)?.urls.length ?? 0) > 0,
        }
      : null;

  const peerMachineInfos: ReadonlyArray<ConnectDelegationMachineInfo> = peers.flatMap((peer) => {
    if (peer.environmentId === null) return [];
    const connected = peer.environment?.connection.phase === "connected";
    return [
      {
        environmentId: peer.environmentId,
        name: peer.name,
        role: peer.role,
        online: peer.online,
        connected,
        compatible: peer.compatible,
        pendingApproval: peer.status === "pending-approval",
        direction: peer.direction,
        offersLinks: connected && offersLinkedEnvironments(peer.environment?.serverConfig),
        canWriteAccess: writablePeerIds.has(peer.environmentId),
        hasReachableUrls: (reachableById.get(peer.environmentId)?.urls.length ?? 0) > 0,
      },
    ];
  });

  const selectedMachineInfo: ConnectDelegationMachineInfo | null =
    selectedDevice === null
      ? null
      : selectedDevice.role === "host"
        ? primaryMachineInfo
        : (peerMachineInfos.find((info) => info.environmentId === selectedDevice.environmentId) ??
          null);

  const selectedDelegationRows = resolveConnectDelegationRows({
    selected: selectedMachineInfo,
    primary: primaryMachineInfo,
    peers: peerMachineInfos,
    hostControllerOnly: controllerOnly,
    now: DateTime.makeUnsafe(nowMinute),
    sameAccountScope,
    primaryLinks: hostPeerLinks,
    selectedLinks: selectedPeerLinks,
    incomingSessionsByHost,
  });
  const routeUpdates = selectedDelegationRows.flatMap((row) => {
    const links = row.sourceEnvironmentId === primaryId ? hostPeerLinks : selectedPeerLinks;
    const link = links.find((item) => item.environmentId === row.targetEnvironmentId);
    if (!link || !row.directionAllowed) return [];
    const update = delegationRouteUpdate({
      sourceEnvironmentId: row.sourceEnvironmentId,
      link,
      scope: sameAccountScope,
      canManage: row.state.canManageRoutes,
      reportedUrls: reachableById.get(row.targetEnvironmentId)?.reportedUrls,
    });
    return update ? [{ environmentId: row.sourceEnvironmentId, input: update }] : [];
  });
  const routeUpdatesKey = routeUpdates.length ? JSON.stringify(routeUpdates) : null;
  const refreshRoutes = useEffectEvent(() => {
    for (const update of routeUpdates) void updatePeerRoutes(update);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronize newly advertised addresses with the granting computer once per revision.
  useEffect(() => {
    if (routeUpdatesKey !== null) refreshRoutes();
  }, [routeUpdatesKey]);
  const selectedUpdateState = useAtomValue(
    selectedDevice?.environmentId
      ? serverEnvironment.updateStateAtom(selectedDevice.environmentId)
      : EMPTY_UPDATE_STATE_ATOM,
  );

  const selectedPrepared = usePreparedConnection(selectedDevice?.environmentId ?? null);
  const selectedMcpUrl = (() => {
    if (!selectedDevice?.environment) return null;
    // bottega: a computer that reads as remote-control-off has no address to offer at all.
    if (showsRemoteControlOff(selectedDevice)) return null;
    const relayHttp = selectedDevice.discovered?.environment.endpoint.httpBaseUrl;
    const connectedTarget =
      selectedDevice.environment.connection.phase === "connected" &&
      selectedPrepared._tag === "Some"
        ? selectedPrepared.value.target
        : null;
    return environmentMcpUrl({
      entry: selectedDevice.environment.entry,
      relayHttpBaseUrl: relayHttp,
      connectedTarget,
    });
  })();

  const loadBalancingEnvironments = environments.filter(
    (env) =>
      env.entry.enabled &&
      env.connection.phase === "connected" &&
      !isDesktopLocalConnectionTarget(env.entry.target),
  );

  const { copyToClipboard: copyText } = useCopyToClipboard({
    target: {
      target: "connect detail",
      unavailableMessage: msg("Clipboard is unavailable."),
      failureMessage: msg("Could not copy to clipboard."),
    },
    onCopy: () => {
      toastManager.add({ type: "success", title: gt`Copied` });
    },
  });

  const runPeerUnlink = async (
    envId: EnvironmentId,
    targetEnvId: EnvironmentId,
  ): Promise<ConnectPeerUnlinkOutcome> => {
    const res = await peerUnlinkCommand({
      environmentId: envId,
      input: { environmentId: targetEnvId },
    });
    if (res._tag === "Success") {
      return {
        ok: true,
        removed: res.value.removed,
        endedThere: res.value.endedThere === true,
      };
    }
    return { ok: false, interrupted: isAtomCommandInterrupted(res) };
  };

  const runRevokePeerLinkSessions = async (
    hostEnvId: EnvironmentId,
    sourceEnvId: EnvironmentId,
  ): Promise<
    | { readonly ok: true; readonly unattributedRemaining?: number }
    | { readonly ok: false; readonly failure: unknown }
  > => {
    const res = await revokePeerLinkSessions({
      environmentId: hostEnvId,
      input: { environmentId: sourceEnvId },
    });
    if (AsyncResult.isSuccess(res)) {
      return {
        ok: true,
        ...(res.value.unattributedRemaining !== undefined
          ? { unattributedRemaining: res.value.unattributedRemaining }
          : {}),
      };
    }
    return { ok: false, failure: squashAtomCommandFailure(res) };
  };

  const runRevokeClientSession = async (
    hostEnvId: EnvironmentId,
    sessionId: AuthSessionId,
  ): Promise<boolean> =>
    AsyncResult.isSuccess(await revokeClient({ environmentId: hostEnvId, input: { sessionId } }));

  const handleSetDirection = async (
    device: ConnectDeviceItem,
    nextDirection: ConnectDirection,
  ): Promise<void> => {
    // The card stays on the device the user acts on, also when the sort order moves it.
    setSelectedId(device.id);
    const wantOutgoing = nextDirection === "both" || nextDirection === "outgoing";
    const wantIncoming = nextDirection === "both" || nextDirection === "incoming";
    const toStepStatus = (
      result: AtomCommandResult<unknown, unknown>,
    ): "ok" | "failed" | "interrupted" =>
      AsyncResult.isSuccess(result)
        ? "ok"
        : isAtomCommandInterrupted(result)
          ? "interrupted"
          : "failed";

    const hasOutgoingEntry = hasOutgoingConnectEntry(device, removedEnvironmentIds);
    const outcome = await executeConnectDirectionChange({
      device,
      nextDirection,
      hasAccountSession,
      canManageHostIncoming:
        primaryId !== null &&
        hostConfig !== null &&
        readEnvironmentScope(primaryId, AuthAccessWriteScope),
      currentBlocked: hostConfig?.settings.blockedConnectPeers ?? [],
      currentDisconnected: hostConfig?.settings.disconnectedConnectDevices ?? [],
      enableOutgoing: async () => {
        if (device.environmentId === null) return "failed";
        const targetEnvId = device.environmentId;
        if (hasOutgoingEntry) {
          return toStepStatus(
            await runAtomCommand(
              appAtomRegistry,
              environmentCatalog.setEnabled,
              { environmentId: targetEnvId, enabled: true },
              { reportFailure: false },
            ),
          );
        }
        if (device.discovered) {
          return toStepStatus(
            await runAtomCommand(
              appAtomRegistry,
              environmentCatalog.register,
              new RelayConnectionRegistration({
                target: new RelayConnectionTarget({
                  environmentId: targetEnvId,
                  label: device.name,
                }),
              }),
              { reportFailure: false },
            ),
          );
        }
        return "failed";
      },
      runDisconnectCleanup: async () => {
        let disableFailed = false;
        const disconnectCleanup = await runConnectDisconnectDelegationCleanup({
          primaryId,
          hostOffersLinks,
          canWritePrimaryAccess:
            primaryId !== null && readEnvironmentScope(primaryId, AuthAccessWriteScope),
          device: {
            environmentId: device.environmentId,
            role: device.role,
            connected: device.environment?.connection.phase === "connected",
            hasEnvironmentEntry: hasOutgoingEntry,
            offersLinks: offersLinkedEnvironments(device.environment?.serverConfig),
            canWriteAccess:
              device.environmentId !== null &&
              readEnvironmentScope(device.environmentId, AuthAccessWriteScope),
          },
          wantOutgoing,
          wantIncoming,
          hostSessionsLoaded: primaryId !== null && incomingSessionsByHost.has(primaryId),
          fallbackHostIncomingSessionIds:
            primaryId !== null && device.environmentId !== null
              ? (incomingSessionsByHost.get(primaryId)?.get(device.environmentId) ?? [])
              : [],
          ...(primaryId !== null && unattributedBotSessionsByHost.has(primaryId)
            ? { hostUnattributedBotSessionCount: unattributedBotSessionsByHost.get(primaryId)! }
            : {}),
          deviceSessionsLoaded:
            device.environmentId !== null && incomingSessionsByHost.has(device.environmentId),
          fallbackDeviceIncomingSessionIds:
            primaryId !== null && device.environmentId !== null
              ? (incomingSessionsByHost.get(device.environmentId)?.get(primaryId) ?? [])
              : [],
          ...(device.environmentId !== null &&
          unattributedBotSessionsByHost.has(device.environmentId)
            ? {
                deviceUnattributedBotSessionCount: unattributedBotSessionsByHost.get(
                  device.environmentId,
                )!,
              }
            : {}),
          peerUnlink: runPeerUnlink,
          revokePeerLinkSessionsOnHost: runRevokePeerLinkSessions,
          revokeClientSession: runRevokeClientSession,
          disableOutgoingEntry: async (targetEnvId) => {
            // A separate pairing with this computer is still authorized.
            const env = environments.find((item) => item.environmentId === targetEnvId);
            const mixed =
              env &&
              hasConnectRelayRoute(env.entry, env.relayManaged) &&
              !isRelayOnlyConnection(env.entry, env.relayManaged);
            const disabled = mixed
              ? await runAtomCommand(
                  appAtomRegistry,
                  environmentCatalog.removeRelayEnvironments,
                  targetEnvId,
                  { reportFailure: false },
                )
              : await runAtomCommand(
                  appAtomRegistry,
                  environmentCatalog.setEnabled,
                  { environmentId: targetEnvId, enabled: false },
                  { reportFailure: false },
                );
            if (disabled._tag !== "Success") {
              disableFailed = true;
            }
          },
        });
        return {
          partialFailure: disconnectCleanup.partialFailure,
          ...(disableFailed ? { disableFailed: true } : {}),
        };
      },
      saveHostAccessPatch: async (patch) => {
        if (primaryId === null) return "failed";
        return toStepStatus(
          await runAtomCommand(
            appAtomRegistry,
            serverEnvironment.updateSettings,
            { environmentId: primaryId, input: { patch } },
            { reportFailure: false },
          ),
        );
      },
      revokeIncoming: async () => {
        if (primaryId === null || !device.incoming) return "ok";
        if (device.incoming.kind === "account") {
          return toStepStatus(
            await revokeConnect({
              environmentId: primaryId,
              input: { proofKeyThumbprint: device.incoming.device.proofKeyThumbprint },
            }),
          );
        }
        return toStepStatus(
          await revokeClient({
            environmentId: primaryId,
            input: { sessionId: device.incoming.session.sessionId },
          }),
        );
      },
    });

    if (outcome.outgoingUnavailable) {
      toastManager.add({
        type: "error",
        title: gt`Can't connect to ${{ device: device.name }}`,
        description: !account.signedIn
          ? gt`Sign in to your account on this computer first.`
          : gt`${{ device: device.name }} isn't available to connect from this computer right now.`,
      });
      return;
    }

    if (outcome.outgoingFailed || outcome.incomingSettingsFailed || outcome.incomingRevokeFailed) {
      toastManager.add({
        type: "error",
        title: gt`Could not update connection for ${{ device: device.name }}`,
        description: gt`Try again in a moment.`,
      });
    }

    if (outcome.delegationPartialFailure) {
      toastManager.add({
        type: "error",
        title: gt`Could not finish revoking agent delegation`,
        description: gt`Some permissions for ${{ device: device.name }} may still be active. Try again in a moment.`,
      });
    }
  };

  const handleSetDelegation = async (
    row: ConnectDelegationRow,
    access: AuthMcpClientAccess,
  ): Promise<void> => {
    const targetMachine = reachableById.get(row.targetEnvironmentId);
    const urls = targetMachine?.urls ?? [];
    if (urls.length === 0) {
      toastManager.add({
        type: "error",
        title: gt`Could not turn on agent delegation`,
        description: gt`Make sure both computers are online and try again.`,
      });
      return;
    }
    const outcome = await mintAndLinkPeer({
      sourceEnvironmentId: row.sourceEnvironmentId,
      targetEnvironmentId: row.targetEnvironmentId,
      targetLabel: row.targetName,
      urls,
      access,
      mintPairingCode: mintPairingCodeOn,
      linkPeer: peerLinkCommand,
    });
    if (!outcome.ok) {
      if (!outcome.interrupted) {
        toastManager.add({
          type: "error",
          title: gt`Could not turn on agent delegation`,
          description: connectLinkFailureMessage(outcome.failure, m),
        });
      }
      return;
    }
    if (outcome.link.previousRevoked === false) {
      toastManager.add({
        type: "warning",
        title: gt`Agent permissions updated, with incomplete cleanup`,
        description: gt`The previous permission could not be ended on ${{ device: row.targetName }}.`,
      });
    }
  };

  const handleDisableDelegation = async (row: ConnectDelegationRow): Promise<void> => {
    const sourceEnv = environments.find((env) => env.environmentId === row.sourceEnvironmentId);
    const sourceOnline =
      row.sourceEnvironmentId === primaryId || sourceEnv?.connection.phase === "connected";
    const targetEnv = environments.find((env) => env.environmentId === row.targetEnvironmentId);
    const targetOnline =
      row.targetEnvironmentId === primaryId || targetEnv?.connection.phase === "connected";
    const result = await runConnectDelegationTurnOff({
      sourceEnvironmentId: row.sourceEnvironmentId,
      targetEnvironmentId: row.targetEnvironmentId,
      canUnlinkSource:
        sourceOnline && readEnvironmentScope(row.sourceEnvironmentId, AuthAccessWriteScope),
      canRevokeAtReceiver:
        targetOnline && readEnvironmentScope(row.targetEnvironmentId, AuthAccessWriteScope),
      receiverSessionsLoaded: incomingSessionsByHost.has(row.targetEnvironmentId),
      fallbackReceiverSessionIds:
        incomingSessionsByHost.get(row.targetEnvironmentId)?.get(row.sourceEnvironmentId) ??
        row.state.revocableSessionIds,
      ...(unattributedBotSessionsByHost.has(row.targetEnvironmentId)
        ? {
            receiverUnattributedBotSessionCount: unattributedBotSessionsByHost.get(
              row.targetEnvironmentId,
            )!,
          }
        : {}),
      peerUnlink: runPeerUnlink,
      revokePeerLinkSessionsOnHost: runRevokePeerLinkSessions,
      revokeClientSession: runRevokeClientSession,
    });
    if (result.partialFailure) {
      toastManager.add({
        type: "error",
        title: gt`Could not turn off agent delegation`,
        description: gt`Try again in a moment.`,
      });
    }
  };

  const handleRetryDevice = async (environmentId: EnvironmentId): Promise<void> => {
    const existing = environments.find((env) => env.environmentId === environmentId);
    if (existing && !existing.entry.enabled) {
      await runAtomCommand(appAtomRegistry, environmentCatalog.setEnabled, {
        environmentId,
        enabled: true,
      });
      return;
    }
    await runAtomCommand(appAtomRegistry, environmentCatalog.retryNow, environmentId);
  };

  const handleSaveIdentity = async (
    device: ConnectDeviceItem,
    patch: { readonly name: string; readonly icon?: EnvironmentMachineKind },
  ): Promise<void> => {
    const trimmed = patch.name.trim();
    if (!trimmed) return;

    if (device.role === "host") {
      await updateHostSettings({
        environmentDisplayName: trimmed,
        ...(patch.icon ? { environmentIcon: patch.icon } : {}),
      });
      return;
    }

    // If it's a connected computer and we have settings:write, persist on that computer so every device updates live!
    if (
      device.environmentId !== null &&
      device.environment?.connection.phase === "connected" &&
      readEnvironmentScope(device.environmentId, AuthSettingsWriteScope)
    ) {
      await runAtomCommand(appAtomRegistry, serverEnvironment.updateSettings, {
        environmentId: device.environmentId,
        input: {
          patch: {
            environmentDisplayName: trimmed,
            ...(patch.icon ? { environmentIcon: patch.icon } : {}),
          },
        },
      });
    }

    // Also store in host's connectDeviceCustomizations so phones/tablets and offline devices keep the new name & icon.
    if (primaryId !== null && host.canWriteSettings) {
      const key = device.environmentId ?? device.proofKeyThumbprint ?? device.id;
      await updateHostSettings({
        connectDeviceCustomizations: {
          [key]: {
            label: trimmed,
            ...(patch.icon ? { icon: patch.icon } : {}),
          },
        },
      });
    }
  };

  const handleApprovePending = async (device: ConnectDeviceItem) => {
    if (!primaryId || !device.pendingRequest) return;
    await approveConnect({
      environmentId: primaryId,
      input: { pairingLinkId: device.pendingRequest.id },
    });
  };

  const handleDenyPending = async (device: ConnectDeviceItem) => {
    if (!primaryId || !device.pendingRequest) return;
    await revokePairing({
      environmentId: primaryId,
      input: { id: device.pendingRequest.id },
    });
  };

  const handleTurnOffDeviceRemoteControl = async (
    device: ConnectDeviceItem,
  ): Promise<RemoteControlTurnOffResult> => {
    const targetId = device.environmentId;
    if (targetId === null) return { ok: false, reason: null };
    const result = await account.turnOffRemoteControlFor(targetId);
    toastManager.add(
      result.ok
        ? {
            type: "success",
            title: gt`Remote control is off for ${{ device: device.name }}.`,
          }
        : {
            type: "error",
            title: gt`Could not turn off remote control for ${{ device: device.name }}.`,
            ...(result.reason !== null ? { description: result.reason } : {}),
          },
    );
    if (result.ok) {
      // The row reads off at once; the overlay ends when a listing confirms the reading itself.
      setPeerTurnedOffIds((current) => new Set(current).add(targetId));
    }
    return result;
  };

  const resolveSignOutProofKey = (device: ConnectDeviceItem): string | null => {
    const rawProofKey =
      device.proofKeyThumbprint ??
      (device.incoming?.kind === "account"
        ? device.incoming.device.proofKeyThumbprint
        : device.incoming?.kind === "session" && device.incoming.method === "connect"
          ? (device.incoming.session.proofKeyThumbprint ?? null)
          : null);
    return rawProofKey !== null && rawProofKey !== device.environmentId ? rawProofKey : null;
  };

  const resolveSignOutSignInId = (device: ConnectDeviceItem): string | undefined =>
    device.signInId ??
    (device.incoming?.kind === "account"
      ? sharingClientMetadata(device.incoming.device)?.signInId
      : device.incoming?.kind === "session" && device.incoming.method === "connect"
        ? sharingClientMetadata(device.incoming.session)?.signInId
        : undefined) ??
    undefined;

  const computerName = (id: EnvironmentId) =>
    discoveredEnvironments.get(id)?.environment.label ??
    environments.find((e) => e.environmentId === id)?.label ??
    id;
  const signOutHosts = () => {
    const ids = new Set(
      [...discoveredEnvironments.values()].map((item) => item.environment.environmentId),
    );
    if (primaryId && primaryIsSameAccount && host.account.id === account.userId) ids.add(primaryId);
    return [...ids].map((environmentId) => {
      const env = environments.find((item) => item.environmentId === environmentId);
      const primary = environmentId === primaryId;
      const result = peerAccessResults[connectedReadablePeerIds.indexOf(environmentId)];
      return {
        host: environmentId,
        environmentId,
        label: computerName(environmentId),
        isSameAccountConnect: true,
        isConnected: env?.connection.phase === "connected" || (primary && hostConfig !== null),
        canWriteAccessAndSettings:
          readEnvironmentScope(environmentId, AuthAccessWriteScope) &&
          readEnvironmentScope(environmentId, AuthSettingsWriteScope),
        snapshot: primary
          ? host.snapshot
          : result && AsyncResult.isSuccess(result) && result.value.type === "snapshot"
            ? result.value.payload
            : null,
      };
    });
  };

  const handleSignOutDevice = async (device: ConnectDeviceItem): Promise<boolean> => {
    const userId = account.userId;
    if (!userId || relaySession?.accountId !== userId || !canSignOutConnectDevice(device))
      return false;
    const login = device.discovered?.environment.connectLogin;
    const proofKeyThumbprint = resolveSignOutProofKey(device);
    const signInId = resolveSignOutSignInId(device);
    const target =
      login &&
      (!proofKeyThumbprint || proofKeyThumbprint === login.proofKeyThumbprint) &&
      (!signInId || signInId === login.signInId)
        ? login
        : {
            ...(proofKeyThumbprint && { proofKeyThumbprint }),
            ...(signInId && { signInId }),
          };
    try {
      const remaining = await connectRevocations.start({
        userId,
        target: { ...target, ...(device.environmentId && { environmentId: device.environmentId }) },
        removeLink: Boolean(device.environmentId && device.relayManaged),
        hosts: signOutHosts(),
        apply: async (environmentId, input) =>
          AsyncResult.isSuccess(await signOutConnect({ environmentId, input })),
      });
      void refreshRelayEnvironments();
      if (remaining) {
        toastManager.add({
          type: "info",
          title: gt`Sign-out is pending`,
          description: explainSignOut(m, remaining, computerName),
        });
        return false;
      }
      toastManager.add({
        type: "success",
        title: gt`${{ device: device.name }} was signed out of your account`,
      });
      return true;
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not save the sign-out request. Try again.`,
      });
      return false;
    }
  };

  const handleToggleControllerOnly = async (nextControllerOnly: boolean): Promise<boolean> => {
    const setEnabled = window.desktopBridge?.setLocalEnvironmentEnabled;
    if (!setEnabled) return false;
    await setEnabled(!nextControllerOnly);
    return true;
  };

  // bottega: with the local environment off there is no primary environment, so the
  // controller-only row renders on its own — it is the way back out.
  const showControllerOnlyToggle =
    typeof window.desktopBridge?.setLocalEnvironmentEnabled === "function";

  const discoveryErrorObj = Option.getOrNull(discovery.error);
  const discoveryError = discoveryErrorObj
    ? (thrownErrorMessage(discoveryErrorObj, m) ?? discoveryErrorObj.message)
    : null;
  const selectedOutgoingUnavailableReason = selectedDevice
    ? resolveOutgoingUnavailableReason({
        device: selectedDevice,
        signInStatus: account.signInStatus,
        viewerSignedIn: account.signedIn,
        viewerUserIdKnown: account.userId !== null,
        hostLinked: host.account.id !== null,
        viewerMatchesHost: host.account.viewerMatches,
        discoveryListed: discovery.listed,
        discoveryRefreshing: discovery.refreshing,
        discoveryOffline: discovery.offline,
        discoveryError,
      })
    : null;

  const loading =
    !isReady || account.signInStatus === "loading" || (host.account.loading && !account.signedIn);

  const pageHeader = (
    <div className={cn(isElectron && "drag-region")}>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">
        <T>Connect</T>
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        <T>Use this computer from any device.</T>
      </p>
    </div>
  );

  const moreSettings =
    primaryId !== null ? (
      <ConnectMoreSettings
        host={host}
        loadBalancingEnvironments={loadBalancingEnvironments}
        onToggleControllerOnly={handleToggleControllerOnly}
      />
    ) : showControllerOnlyToggle ? (
      <div className="rounded-xl border border-border bg-card">
        <ConnectControllerOnlyRow onToggleControllerOnly={handleToggleControllerOnly} />
      </div>
    ) : null;

  if (connectPolicyDenial) {
    return (
      <SettingsPageContainer header={pageHeader}>
        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-4">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
          >
            <LockIcon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">
              <T>Your organization turned off cross-device connections</T>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {connectPolicyDenial}
            </p>
          </div>
        </div>
      </SettingsPageContainer>
    );
  }

  // Stage 1: Signed-out — Option B3 full-focus sign-in with zero settings!
  if (!loading && stage === "signed-out") {
    return (
      <SettingsPageContainer header={<div />} className="gap-0 py-0">
        <DeviceNoticeHistory />
        <ConnectSignedOutView linkHost={!controllerOnly && !account.hostDenial} />
      </SettingsPageContainer>
    );
  }

  return (
    <SettingsPageContainer
      header={pageHeader}
      searchTargetFallbacks={{
        "access-devices": "connect-devices",
        "connections-environment": "connect-devices",
        ...(selectedDelegationRows.length > 0 ? {} : { "linked-environments": "connect-devices" }),
      }}
    >
      {pendingDelegations.map(({ from, ref }) => {
        const source = computerName(from);
        const target = computerName(ref.environmentId);
        const writable = (id: EnvironmentId) =>
          id === primaryId ? canWriteHostAccess : writablePeerIds.has(id);
        return (
          <section
            key={ref.sessionId}
            role="status"
            className="flex items-center gap-3 rounded-xl border border-border bg-card p-4"
          >
            <p className="flex-1 text-sm">{gt`Delegation from ${{ source }} to ${{ target }} may still be active.`}</p>
            <Button
              variant="outline"
              size="sm"
              disabled={!writable(from) || !writable(ref.environmentId)}
              onClick={async () => {
                if (!(await peerLinkEnvironment.retryRevocation(appAtomRegistry, from, ref))) {
                  toastManager.add({
                    type: "error",
                    title: gt`Could not turn off agent delegation`,
                    description: gt`Make sure both computers are online and try again.`,
                  });
                }
              }}
            >
              <T>Retry</T>
            </Button>
          </section>
        );
      })}
      {pendingSignOuts.length || journalFailed ? (
        <section
          role="status"
          className="flex items-start gap-3 rounded-xl border border-border bg-card p-4"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium">
              <T>Sign-out is pending</T>
            </p>
            {journalFailed ? (
              <p className="text-xs text-muted-foreground">
                <T>Could not save the sign-out request. Try again.</T>
              </p>
            ) : null}
            {pendingSignOuts.map((job) => (
              <p
                key={JSON.stringify(job.target)}
                className="text-xs leading-relaxed text-muted-foreground"
              >
                {job.target.environmentId ? (
                  <strong>{computerName(job.target.environmentId)} · </strong>
                ) : null}
                {explainSignOut(m, job, computerName)}
              </p>
            ))}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (account.userId && account.userId === relaySession?.accountId) {
                void connectRevocations.retry({ userId: account.userId, hosts: signOutHosts() });
              }
            }}
          >
            <T>Retry</T>
          </Button>
        </section>
      ) : null}
      <DeviceNoticeHistory />
      {loading ? (
        <ConnectLoadingSkeleton />
      ) : stage === "no-devices" ? (
        <>
          <ConnectNoDevicesView host={host} controllerOnly={controllerOnly} />
          {hostRemoteControlOff ? (
            // bottega: a linked computer with remote control off had its own card and the
            // settings below it before it got the guide; what only they offer stays here.
            <>
              <div className="overflow-hidden rounded-xl border border-border bg-card empty:hidden [&>div]:border-t-0">
                <ConnectHostWslSection />
              </div>
              {moreSettings}
            </>
          ) : showControllerOnlyToggle ? (
            <div className="rounded-xl border border-border bg-card">
              <ConnectControllerOnlyRow onToggleControllerOnly={handleToggleControllerOnly} />
            </div>
          ) : null}
        </>
      ) : (
        <>
          <ConnectAccountCard host={host} controllerOnly={controllerOnly} />

          <section
            id="connect-devices"
            ref={devicesTarget}
            tabIndex={-1}
            className="space-y-2.5 outline-none"
          >
            <ConnectDevicesHeader
              viewMode={viewMode}
              onChangeViewMode={setUserViewMode}
              accountEmail={
                !host.account.id || host.account.viewerMatches
                  ? (account.email ?? host.account.label ?? account.name)
                  : (host.account.label ?? account.email)
              }
            />

            {/* Unified 14px Container: Upper Map + Flush Detail Panel, or Left/Right Split List + Detail Panel */}
            <div
              className={cn(
                "overflow-hidden rounded-xl border border-border bg-card",
                viewMode === "list" && "md:grid md:grid-cols-[252px_minmax(0,1fr)]",
              )}
            >
              <ConnectDeviceStage
                viewMode={viewMode}
                host={hostNode}
                peers={peers}
                all={all}
                selectedId={resolvedSelectedId}
                onSelect={setSelectedId}
              />

              <ConnectDeviceDetailPanel
                key={selectedDevice?.id ?? "none"}
                device={selectedDevice}
                host={hostNode}
                hostConfig={hostConfig}
                hostControllerOnly={controllerOnly}
                mcpUrl={selectedMcpUrl}
                updatingState={selectedUpdateState}
                delegationRows={selectedDelegationRows}
                layout={viewMode === "list" ? "split" : "stacked"}
                hasAccountSession={hasAccountSession}
                outgoingUnavailableReason={selectedOutgoingUnavailableReason}
                onSignIn={
                  account.signInStatus === "ready"
                    ? () => account.activate(!controllerOnly && !account.hostDenial)
                    : undefined
                }
                onRetrySignIn={retryClerkLoad}
                onRefreshDiscovery={() => void refreshRelayEnvironments()}
                onSetDirection={handleSetDirection}
                onSetDelegation={handleSetDelegation}
                onDisableDelegation={handleDisableDelegation}
                onRetryDevice={handleRetryDevice}
                onSaveIdentity={handleSaveIdentity}
                onApprovePending={handleApprovePending}
                onDenyPending={handleDenyPending}
                onCopyMcpUrl={(url) => copyText(url)}
                onCopyDiagnosticId={(id) => copyText(id)}
                onSignOutDevice={handleSignOutDevice}
                canRename={selectedDeviceCanRename}
                signOutResolvable={Boolean(
                  account.userId && relaySession?.accountId === account.userId,
                )}
                hostRemoteControlOff={hostRemoteControlOff}
                hostRemoteControlPaused={hostRemoteControlPaused}
                remoteControl={
                  account.signedIn && (host.account.id === null || host.account.viewerMatches)
                    ? {
                        state: remoteControlStateOf(account),
                        refusedByPlan: account.remoteControlRefusedByPlan,
                        stateFromHost: account.remoteControlFromHost,
                        canWithdraw: account.canWithdrawRemoteControl,
                        busy: account.remoteControlBusy,
                        unavailableReason: account.hostDenial,
                        onTurnOn: () => void account.turnOnRemoteControl(),
                        onTurnOff: account.turnOffRemoteControl,
                        pending: account.remoteControlPending,
                      }
                    : undefined
                }
                onTurnOffDeviceRemoteControl={
                  account.signedIn ? handleTurnOffDeviceRemoteControl : undefined
                }
              />
            </div>
          </section>

          {moreSettings}
        </>
      )}
    </SettingsPageContainer>
  );
}
