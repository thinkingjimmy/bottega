/**
 * [INPUT]: SharingHost, SharingAccount, EnvironmentCatalog, relay discovery, update checks, and client settings.
 * [OUTPUT]: Finalized 3-stage desktop & web Connect page (Signed-Out B3, Stage 2 QR Guidance, Stage 3 Unified Map/List + Detail + Advanced).
 * [POS]: Single unified Connect settings screen replacing both Environments and Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  isUnsupportedConnectSignOutEndpointError,
  selectSameAccountConnectHosts,
  signOutConnectDeviceAcrossHosts,
} from "@t3tools/client-runtime/bottega/connect-sign-out";
import {
  environmentMcpUrl,
  RelayConnectionRegistration,
  RelayConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessWriteScope,
  AuthSettingsWriteScope,
  type AuthSessionId,
  type EnvironmentId,
  type EnvironmentMachineKind,
} from "@t3tools/contracts";
import {
  addRememberedId,
  type ConnectDirection,
  removeDisconnectedDevice,
  removeRememberedId,
  shouldDefaultToListView,
  upsertDisconnectedDevice,
} from "@t3tools/shared/bottega/connect";
import { AsyncResult, Atom } from "effect/reactivity";
import { msg, T, useGT, useMessages } from "gt-react";
import { LockIcon } from "lucide-react";
import { useState } from "react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import { useSharingAccess } from "~/bottega/access/useSharingAccess";
import { deregisterManagedRelayEnvironmentCommand } from "~/cloud/managedRelayState";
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
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { authEnvironment } from "~/state/auth";
import {
  useEnvironments,
  usePrimaryEnvironment,
  usePrimaryEnvironmentId,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, usePreparedConnection } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { resolveServerConfigVersionMismatch } from "~/versionSkew";
import { ConnectAccountCard } from "./ConnectAccountCard";
import { ConnectDeviceDetailPanel } from "./ConnectDeviceDetailPanel";
import { ConnectDevicesHeader, ConnectDeviceStage, type ConnectViewMode } from "./ConnectDeviceMap";
import { ConnectMoreSettings } from "./ConnectMoreSettings";
import { ConnectNoDevicesView } from "./ConnectNoDevicesView";
import { ConnectSignedOutView } from "./ConnectSignedOutView";
import { sharingClientMetadata } from "~/bottega/access/accessState";
import {
  buildConnectDeviceList,
  canSignOutConnectDevice,
  type ConnectDeviceItem,
  mergeIncompleteSignOutDevices,
  resolveConnectStage,
} from "./connectDevices.logic";

const EMPTY_UPDATE_STATE_ATOM = Atom.make(null);

function ConnectLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <div className="h-[60px] animate-pulse rounded-xl bg-muted/60" />
      <div className="h-[320px] animate-pulse rounded-xl bg-muted/60" />
    </div>
  );
}

export function ConnectSettingsPage() {
  const gt = useGT();
  const m = useMessages();
  const primaryId = usePrimaryEnvironmentId();
  const primaryEnvironment = usePrimaryEnvironment();
  const { environments, isReady } = useEnvironments();
  const discoveredEnvironments = useRetainedRelayEnvironments();
  const host = useSharingAccess(primaryId, false);
  const account = useSharingAccount();
  const removedEnvironmentIds = useAtomValue(environmentCatalog.removedIdsValueAtom);
  const updateHostSettings = useUpdateEnvironmentSettings(primaryId);
  const searchTargetId = useSettingsSearchTargetId();
  const devicesTarget = useSettingsSearchTarget<HTMLElement>("connect-devices");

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
  const deregisterRelay = useAtomCommand(deregisterManagedRelayEnvironmentCommand, {
    reportFailure: false,
  });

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

  const [incompleteSignOutDevices, setIncompleteSignOutDevices] = useState<
    ReadonlyArray<ConnectDeviceItem>
  >([]);

  const { host: hostNode, peers: livePeers } = buildConnectDeviceList({
    primaryEnvironmentId: primaryId,
    hostEnvironment: primaryEnvironment,
    hostConfig,
    hostControllerOnly: controllerOnly,
    hostUpdateVersion: hostMismatch?.clientVersion ?? null,
    environments,
    discoveredEnvironments,
    incomingDevices: host.devices,
    pendingRequests: host.requests,
    removedEnvironmentIds,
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

  const { peers, all } = mergeIncompleteSignOutDevices({
    host: hostNode,
    peers: livePeers,
    incompleteDevices: incompleteSignOutDevices,
  });

  const stage = resolveConnectStage({
    signedIn: account.signedIn,
    hostLinked: host.account.id !== null,
    peerCount: peers.length,
  });

  const [userViewMode, setUserViewMode] = useState<ConnectViewMode | null>(null);
  const viewMode: ConnectViewMode =
    userViewMode ?? (shouldDefaultToListView(all.length) ? "list" : "map");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const resolvedSelectedId =
    searchTargetId === "local-environment" || searchTargetId === "wsl-backend"
      ? (hostNode?.id ?? selectedId)
      : selectedId && all.some((item) => item.id === selectedId)
        ? selectedId
        : (peers[0]?.id ?? hostNode?.id ?? null);

  const selectedDevice = all.find((item) => item.id === resolvedSelectedId) ?? null;
  const selectedUpdateState = useAtomValue(
    selectedDevice?.environmentId
      ? serverEnvironment.updateStateAtom(selectedDevice.environmentId)
      : EMPTY_UPDATE_STATE_ATOM,
  );

  const selectedPrepared = usePreparedConnection(selectedDevice?.environmentId ?? null);
  const selectedMcpUrl = (() => {
    if (!selectedDevice?.environment) return null;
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

  const handleSetDirection = async (
    device: ConnectDeviceItem,
    nextDirection: ConnectDirection,
  ): Promise<void> => {
    const wantOutgoing = nextDirection === "both" || nextDirection === "outgoing";
    const wantIncoming = nextDirection === "both" || nextDirection === "incoming";

    // 1. Outgoing computer direction (instant apply)
    if (device.environmentId !== null && (device.role === "computer" || device.role === "server")) {
      const targetEnvId = device.environmentId;
      if (wantOutgoing) {
        if (device.environment) {
          await runAtomCommand(appAtomRegistry, environmentCatalog.setEnabled, {
            environmentId: targetEnvId,
            enabled: true,
          });
        } else if (device.discovered) {
          await runAtomCommand(
            appAtomRegistry,
            environmentCatalog.register,
            new RelayConnectionRegistration({
              target: new RelayConnectionTarget({
                environmentId: targetEnvId,
                label: device.name,
              }),
            }),
          );
        }
      } else if (device.environment) {
        // Keep reversible local disconnects non-destructive so saved direct/SSH routes, credentials, and caches survive.
        await runAtomCommand(appAtomRegistry, environmentCatalog.setEnabled, {
          environmentId: targetEnvId,
          enabled: false,
        });
      }
    }

    // 2. Incoming device direction (instant apply, remembered on host)
    if (
      primaryId !== null &&
      hostConfig !== null &&
      (device.role === "computer" || device.role === "phone" || device.role === "tablet") &&
      readEnvironmentScope(primaryId, AuthAccessWriteScope)
    ) {
      const peerKey = device.proofKeyThumbprint ?? device.environmentId ?? device.id;
      const currentBlocked = hostConfig.settings.blockedConnectPeers;
      const currentDisconnected = hostConfig.settings.disconnectedConnectDevices;

      if (wantIncoming) {
        let nextBlocked = removeRememberedId(currentBlocked, peerKey);
        if (device.environmentId) {
          nextBlocked = removeRememberedId(nextBlocked, device.environmentId);
        }
        const nextDisconnected = removeDisconnectedDevice(currentDisconnected, {
          key: peerKey,
          ...(device.environmentId ? { environmentId: device.environmentId } : {}),
        });
        if (
          nextBlocked.length !== currentBlocked.length ||
          nextDisconnected.length !== currentDisconnected.length
        ) {
          await updateHostSettings({
            blockedConnectPeers: [...nextBlocked],
            disconnectedConnectDevices: [...nextDisconnected],
          });
        }
      } else {
        let nextBlocked = addRememberedId(currentBlocked, peerKey);
        if (device.environmentId) {
          nextBlocked = addRememberedId(nextBlocked, device.environmentId);
        }
        const nextDisconnected = upsertDisconnectedDevice(currentDisconnected, {
          key: peerKey,
          label: device.name,
          deviceType:
            device.role === "phone" ? "mobile" : device.role === "tablet" ? "tablet" : "desktop",
          ...(device.os ? { os: device.os } : {}),
          ...(device.environmentId ? { environmentId: device.environmentId } : {}),
          ...(device.signInId ? { signInId: device.signInId } : {}),
          disconnectedAt: Date.now(),
        });
        await updateHostSettings({
          blockedConnectPeers: [...nextBlocked],
          disconnectedConnectDevices: [...nextDisconnected],
        });
        // Cut off active incoming sessions right away
        if (device.incoming) {
          if (device.incoming.kind === "account") {
            await revokeConnect({
              environmentId: primaryId,
              input: { proofKeyThumbprint: device.incoming.device.proofKeyThumbprint },
            });
          } else {
            await revokeClient({
              environmentId: primaryId,
              input: { sessionId: device.incoming.session.sessionId },
            });
          }
        }
      }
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

  const handleSignOutDevice = async (device: ConnectDeviceItem): Promise<boolean> => {
    if (!canSignOutConnectDevice(device)) {
      if (primaryId !== null && device.incoming?.kind === "session") {
        const revoked = await revokeClient({
          environmentId: primaryId,
          input: { sessionId: device.incoming.session.sessionId },
        });
        return AsyncResult.isSuccess(revoked);
      }
      return false;
    }

    const rawProofKey =
      device.proofKeyThumbprint ??
      (device.incoming?.kind === "account"
        ? device.incoming.device.proofKeyThumbprint
        : device.incoming?.kind === "session" && device.incoming.method === "connect"
          ? (device.incoming.session.proofKeyThumbprint ?? null)
          : null);
    const proofKeyThumbprint =
      rawProofKey !== null && rawProofKey !== device.environmentId ? rawProofKey : null;
    const signInId =
      device.signInId ??
      (device.incoming?.kind === "account"
        ? sharingClientMetadata(device.incoming.device)?.signInId
        : device.incoming?.kind === "session" && device.incoming.method === "connect"
          ? sharingClientMetadata(device.incoming.session)?.signInId
          : undefined) ??
      undefined;

    const primaryIsSameAccount =
      primaryId !== null &&
      host.account.id !== null &&
      (account.userId === null || host.account.id === account.userId);
    const hostCandidates = [
      ...(primaryId !== null
        ? [
            {
              environmentId: primaryId,
              label: hostNode?.name ?? primaryEnvironment?.label ?? gt`This computer`,
              isConnected:
                primaryEnvironment?.connection.phase === "connected" || hostConfig !== null,
              isSameAccountConnect: primaryIsSameAccount,
              canWriteAccessAndSettings:
                readEnvironmentScope(primaryId, AuthAccessWriteScope) &&
                readEnvironmentScope(primaryId, AuthSettingsWriteScope),
              host: {
                environmentId: primaryId,
                localSessionId:
                  device.incoming?.kind === "session" && device.incoming.method === "connect"
                    ? device.incoming.session.sessionId
                    : null,
              },
            },
          ]
        : []),
      ...environments.map((env) => ({
        environmentId: env.environmentId,
        label: env.label,
        isConnected: env.connection.phase === "connected",
        isSameAccountConnect:
          env.environmentId === primaryId
            ? primaryIsSameAccount
            : discoveredEnvironments.has(env.environmentId),
        canWriteAccessAndSettings:
          readEnvironmentScope(env.environmentId, AuthAccessWriteScope) &&
          readEnvironmentScope(env.environmentId, AuthSettingsWriteScope),
        host: {
          environmentId: env.environmentId,
          localSessionId: null as AuthSessionId | null,
        },
      })),
    ];

    const selectedHosts = selectSameAccountConnectHosts({
      candidates: hostCandidates,
      targetEnvironmentId: device.environmentId,
    });

    const accountId = account.userId ?? host.account.id;
    const summary = await signOutConnectDeviceAcrossHosts({
      target: {
        key: device.id,
        proofKeyThumbprint,
        environmentId: device.environmentId,
        signInId,
      },
      hosts: selectedHosts,
      signOutOnHost: async (targetHost, payload) => {
        const atomicResult = await signOutConnect({
          environmentId: targetHost.environmentId,
          input: payload,
        });
        if (AsyncResult.isSuccess(atomicResult)) {
          if (targetHost.localSessionId && !payload.proofKeyThumbprint) {
            const clientRevoke = await revokeClient({
              environmentId: targetHost.environmentId,
              input: { sessionId: targetHost.localSessionId },
            });
            if (!AsyncResult.isSuccess(clientRevoke)) return { ok: false };
          }
          return { ok: true, result: atomicResult.value };
        }
        if (isUnsupportedConnectSignOutEndpointError(squashAtomCommandFailure(atomicResult))) {
          return { ok: false, updateRequired: true };
        }
        return { ok: false };
      },
      revokeClerkSignIn: (targetSignInId) => account.revokeDeviceSignIn(targetSignInId),
      ...(device.environmentId !== null && device.relayManaged && accountId
        ? {
            deregisterRelay: async () => {
              const result = await deregisterRelay({
                accountId,
                environmentId: device.environmentId!,
              });
              return AsyncResult.isSuccess(result);
            },
          }
        : {}),
      ...(device.environmentId !== null && device.environment
        ? {
            removeLocalEnvironment: async () => {
              await runAtomCommand(
                appAtomRegistry,
                environmentCatalog.remove,
                device.environmentId!,
              );
            },
          }
        : {}),
    });

    const matchesTarget = (entry: ConnectDeviceItem) =>
      entry.id === device.id ||
      (device.environmentId !== null && entry.environmentId === device.environmentId) ||
      (proofKeyThumbprint !== null && entry.proofKeyThumbprint === proofKeyThumbprint);

    if (!summary.ok) {
      const retainedDevice: ConnectDeviceItem = {
        ...device,
        online: false,
        status: device.status === "online" ? "offline" : device.status,
        proofKeyThumbprint: summary.resolvedProofKeyThumbprint ?? proofKeyThumbprint,
        signInId: summary.resolvedSignInId ?? signInId ?? null,
      };
      setIncompleteSignOutDevices((prev) => [
        ...prev.filter((entry) => !matchesTarget(entry)),
        retainedDevice,
      ]);
      const details = [
        summary.outdatedHosts.length > 0
          ? gt`Update Bottega on: ${{ computers: summary.outdatedHosts.join(", ") }}.`
          : null,
        summary.failedHosts.length > 0
          ? gt`Still active on: ${{ computers: summary.failedHosts.join(", ") }}.`
          : null,
        summary.identityUnresolved
          ? gt`Could not find this device's sign-in on any connected computer.`
          : null,
        summary.clerkStatus === "failed" ? gt`Could not end its account session.` : null,
        summary.relayFailed ? gt`Could not remove it from your account.` : null,
      ].filter(Boolean);
      toastManager.add({
        type: "error",
        title: gt`Could not finish signing out ${{ device: device.name }}`,
        ...(details.length > 0 ? { description: details.join(" ") } : {}),
      });
      return false;
    }

    setIncompleteSignOutDevices((prev) => prev.filter((entry) => !matchesTarget(entry)));
    toastManager.add({
      type: "success",
      title: gt`${{ device: device.name }} was signed out of your account`,
    });
    return true;
  };

  const handleToggleControllerOnly = async (nextControllerOnly: boolean): Promise<boolean> => {
    const setEnabled = window.desktopBridge?.setLocalEnvironmentEnabled;
    if (!setEnabled) return false;
    await setEnabled(!nextControllerOnly);
    return true;
  };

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
      }}
    >
      {loading ? (
        <ConnectLoadingSkeleton />
      ) : stage === "no-devices" ? (
        <ConnectNoDevicesView host={host} controllerOnly={controllerOnly} />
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
                layout={viewMode === "list" ? "split" : "stacked"}
                onSetDirection={handleSetDirection}
                onRetryDevice={handleRetryDevice}
                onSaveIdentity={handleSaveIdentity}
                onApprovePending={handleApprovePending}
                onDenyPending={handleDenyPending}
                onCopyMcpUrl={(url) => copyText(url)}
                onCopyDiagnosticId={(id) => copyText(id)}
                onSignOutDevice={handleSignOutDevice}
                onToggleControllerOnly={handleToggleControllerOnly}
              />
            </div>
          </section>

          {primaryId !== null ? (
            <ConnectMoreSettings
              host={host}
              loadBalancingEnvironments={loadBalancingEnvironments}
            />
          ) : null}
        </>
      )}
    </SettingsPageContainer>
  );
}
