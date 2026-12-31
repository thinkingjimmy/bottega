/**
 * [INPUT]: Clerk auth/user state, relay discovery, custom auth screen, and connection commands.
 * [OUTPUT]: Bottega Connect custom sign-in, shared connection loader, single-card computer picker, unreachable-computer guidance, and first connection status.
 * [POS]: The managed relay branch of first-environment setup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { signOutAccount } from "../../apps/connect/connectRevocations";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAuth, useUser } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import {
  resolveProtocolIncompatibility,
  type ProtocolIncompatibility,
} from "@t3tools/client-runtime/bottega/connect-compatibility";
import { hasRelayRoute } from "@t3tools/client-runtime/connection";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { openAccount } from "../../layout/account-presentation";
import { privacyPolicyUrl } from "../../settings/lib/legal-document-url";
import * as WebBrowser from "expo-web-browser";
import { useGT, useMessages, useLocale } from "gt-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { environmentCatalog } from "../../../connection/catalog";
import { cn } from "../../../lib/cn";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import { availableCloudEnvironmentPresentation } from "../../cloud/cloudEnvironmentPresentation";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { useRemoteControlPaused } from "../../apps/connect/RemoteControlPausedDetail";
import { useConnectionController, type RelayEnvironmentView } from "../useConnectionController";
import { FirstEnvironmentAuth } from "./FirstEnvironmentAuth";
import {
  heldDiscoveredComputers,
  resolveAccountOnlyCloudPhase,
  sortOnboardingCloudEnvironments,
} from "./FirstEnvironmentLayout.logic";
import { OnboardingButton } from "./FirstEnvironmentPrimitives";
import {
  FirstConnectionLoading,
  FirstEnvironmentScreen,
  SetupNotice,
} from "./FirstEnvironmentScreen";
import { FirstEnvironmentStatus } from "./FirstEnvironmentStatus";

const ADOPTION_WAIT_TIMEOUT_MS = 8_000;

interface DiscoveredComputer {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly availability: RelayEnvironmentView["availability"];
  readonly incompatibility: ProtocolIncompatibility | null;
}

export function FirstEnvironmentCloud(props: {
  readonly busy: boolean;
  readonly setupError: string | null;
  readonly environment: WorkspaceEnvironment | undefined;
  readonly onBack?: (() => void) | undefined;
  readonly onUseWifi: () => void;
  readonly onCancelConnection: () => void;
  readonly runConnection: (operation: () => Promise<void>) => Promise<void>;
}) {
  const gt = useGT();
  const policy = privacyPolicyUrl(useLocale());
  const messages = useMessages();
  const accountOnly = isHidden("non-account-pairing");
  const { themeAppearance } = useAppearancePreferences();
  const onlineDotColor = themeAppearance === "dark" ? "#34d399" : "#059669";
  const { isLoaded, isSignedIn, userId, signOut } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const [error, setError] = useState<string | null>(null);
  const [timedOutAdoptionKey, setTimedOutAdoptionKey] = useState<string | null>(null);
  const [settled, setSettled] = useState<{
    readonly userId: string;
    readonly key: string;
    readonly computers: ReadonlyArray<DiscoveredComputer>;
  } | null>(null);
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const removedIds = useAtomValue(environmentCatalog.removedIdsValueAtom);
  const relaySession = useAtomValue(managedRelaySessionAtom);
  const controller = useConnectionController();
  const environmentPaused = useRemoteControlPaused(props.environment?.environmentId);

  const available = controller.availableRelayEnvironments;
  const listingError = controller.relayDiscovery.error;
  const offline = controller.relayDiscovery.isOffline;
  const hasListingError = listingError !== null || offline;
  const currentUserId = isSignedIn ? (userId ?? null) : null;
  const discoveredNow: ReadonlyArray<DiscoveredComputer> = available.map((entry) => ({
    environmentId: entry.environment.environmentId,
    label: entry.environment.label,
    availability: entry.availability,
    incompatibility: resolveProtocolIncompatibility(entry.status?.descriptor),
  }));
  const checkingNow = discoveredNow.some((entry) => entry.availability === "checking");
  const canSettle = accountOnly && currentUserId !== null && !props.environment;
  const listSettledNow = canSettle && discovery.listed && !discovery.refreshing && !checkingNow;
  const discoveredKey = JSON.stringify(discoveredNow);
  if (currentUserId === null) {
    if (settled !== null) setSettled(null);
  } else if (listSettledNow) {
    if (settled?.userId !== currentUserId || settled.key !== discoveredKey) {
      setSettled({ userId: currentUserId, key: discoveredKey, computers: discoveredNow });
    }
  } else if (canSettle && hasListingError && settled?.userId !== currentUserId) {
    setSettled({ userId: currentUserId, key: "[]", computers: [] });
  }
  const hasSettledDiscovery = currentUserId !== null && settled?.userId === currentUserId;
  const computers = heldDiscoveredComputers({
    current: discoveredNow,
    settled: hasSettledDiscovery ? settled.computers : null,
    listingInFlight: discovery.refreshing || checkingNow,
    hasListingError,
  });
  const hasCheckingEnvironment = computers.some((entry) => entry.availability === "checking");
  const pendingAdoptionIds = computers
    .filter(
      (entry) =>
        entry.availability !== "checking" &&
        entry.incompatibility === null &&
        !catalog.entries.has(entry.environmentId) &&
        !removedIds.has(entry.environmentId),
    )
    .map((entry) => entry.environmentId)
    .sort();
  const pendingAdoptionKey = pendingAdoptionIds.join(",");
  const hasPendingAdoption = pendingAdoptionIds.length > 0;
  const adoptionTimedOut =
    hasPendingAdoption &&
    timedOutAdoptionKey !== null &&
    timedOutAdoptionKey === pendingAdoptionKey;
  const pendingAdoptionEnvironments = available.filter(
    (entry) =>
      entry.availability !== "checking" &&
      !catalog.entries.has(entry.environment.environmentId) &&
      !removedIds.has(entry.environment.environmentId) &&
      resolveProtocolIncompatibility(entry.status?.descriptor) === null,
  );
  const directOnlyAccountEnvironments = available.filter((entry) => {
    const existing = catalog.entries.get(entry.environment.environmentId);
    return (
      existing !== undefined &&
      !hasRelayRoute(existing) &&
      resolveProtocolIncompatibility(entry.status?.descriptor) === null
    );
  });
  const hasDirectOnlyAccountComputers =
    !hasPendingAdoption && directOnlyAccountEnvironments.length > 0;
  const removedCompatibleEnvironments = available.filter(
    (entry) =>
      removedIds.has(entry.environment.environmentId) &&
      resolveProtocolIncompatibility(entry.status?.descriptor) === null,
  );
  const hasRemovedComputersOnly =
    !hasPendingAdoption &&
    !hasDirectOnlyAccountComputers &&
    computers.some(
      (entry) => entry.incompatibility === null && removedIds.has(entry.environmentId),
    ) &&
    computers.every(
      (entry) => entry.incompatibility !== null || removedIds.has(entry.environmentId),
    );
  const clientOutdated = computers
    .filter(
      (entry) =>
        entry.incompatibility === "client-outdated" && !removedIds.has(entry.environmentId),
    )
    .map((entry) => entry.label);
  const hostOutdated = computers
    .filter(
      (entry) => entry.incompatibility === "host-outdated" && !removedIds.has(entry.environmentId),
    )
    .map((entry) => entry.label);
  const unreachable = computers
    .filter(
      (entry) =>
        entry.incompatibility === null &&
        (entry.availability === "offline" || entry.availability === "error") &&
        !removedIds.has(entry.environmentId),
    )
    .map((entry) => entry.label);
  const hasClientOutdatedComputersOnly = clientOutdated.length > 0 && unreachable.length === 0;
  const hasHostOutdatedComputersOnly =
    clientOutdated.length === 0 && hostOutdated.length > 0 && unreachable.length === 0;
  const accountOnlyPhase = resolveAccountOnlyCloudPhase({
    listed: discovery.listed,
    refreshing: discovery.refreshing,
    hasSettledDiscovery,
    hasListingError,
    hasCheckingEnvironment,
    hasPendingAdoption,
    adoptionTimedOut,
    hasDirectOnlyAccountComputers,
    hasRemovedComputersOnly,
    hasClientOutdatedComputersOnly,
    hasHostOutdatedComputersOnly,
    hasUnreachableComputer: unreachable.length > 0,
  });

  // bottega: Bound waiting on background adoption so a failed catalog write exits the loader with a retry action.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bounded timer watches whether background adoption saves pending hosts
  useEffect(() => {
    if (!accountOnly || !isSignedIn || props.environment || !pendingAdoptionKey) {
      return;
    }
    const timer = setTimeout(() => {
      setTimedOutAdoptionKey(pendingAdoptionKey);
    }, ADOPTION_WAIT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [accountOnly, isSignedIn, pendingAdoptionKey, props.environment]);

  const pollDiscovery = useEffectEvent(() => {
    void controller.refreshRelayEnvironments();
  });

  const pollWhileWaiting = useEffectEvent(() => {
    if (!discovery.refreshing) void controller.refreshRelayEnvironments();
  });

  // bottega: Trigger initial account discovery immediately if the session is active and no listing has started yet.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- kicks off external relay discovery once the session becomes active
  useEffect(() => {
    if (
      !accountOnly ||
      !isSignedIn ||
      props.environment ||
      relaySession === null ||
      discovery.listed ||
      discovery.refreshing ||
      hasListingError
    ) {
      return;
    }
    pollDiscovery();
  }, [
    accountOnly,
    discovery.listed,
    discovery.refreshing,
    hasListingError,
    isSignedIn,
    props.environment,
    relaySession,
  ]);

  // bottega: Keep account discovery active during first-run setup until an account host connects, including while showing an offline or direct-only host so a newly signed-in computer is discovered automatically.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls relay discovery while waiting for the first account host to become ready
  useEffect(() => {
    // A paused computer has its own watch (FirstEnvironmentStatus), which asks the relay
    // without clearing the list; this fast poll would do the same work far more often.
    const waitingForReadyHost = props.environment
      ? props.environment.connectionState !== "connected" && !environmentPaused
      : accountOnlyPhase === "waiting-for-computer" ||
        accountOnlyPhase === "computer-unreachable" ||
        accountOnlyPhase === "app-update-required" ||
        accountOnlyPhase === "computer-update-required" ||
        accountOnlyPhase === "add-account-route";
    if (!accountOnly || !isSignedIn || !waitingForReadyHost) {
      return;
    }
    const interval = setInterval(() => {
      pollWhileWaiting();
    }, 2_500);
    return () => clearInterval(interval);
  }, [accountOnly, accountOnlyPhase, environmentPaused, isSignedIn, props.environment]);

  const switchAccount = () => {
    void props.runConnection(async () => {
      setError(null);
      try {
        await signOutAccount(messages, signOut);
      } catch {
        setError(gt`Could not sign out. Try again.`);
      }
    });
  };

  const accountEmail = user?.primaryEmailAddress?.emailAddress ?? null;

  const switchRow = (
    <View className="flex-row items-center justify-center gap-1.5 pt-1">
      {accountEmail ? (
        <>
          <Text
            className="max-w-[210px] text-xs text-foreground-muted"
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            {accountEmail}
          </Text>
          <Text className="text-xs text-foreground-muted/50">·</Text>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={props.busy}
        onPress={switchAccount}
        className="min-h-8 justify-center px-0.5 active:opacity-70"
      >
        <Text className="text-xs font-t3-medium text-foreground underline">
          {gt`Switch account`}
        </Text>
      </Pressable>
    </View>
  );

  const accountFootnote =
    Platform.OS === "ios" ? (
      <View className="items-center">
        {switchRow}
        <View className="flex-row flex-wrap items-center justify-center gap-x-4">
          <Pressable
            accessibilityRole="button"
            onPress={openAccount}
            className="min-h-9 justify-center"
          >
            <Text className="text-xs font-t3-medium text-foreground underline">{gt`Manage or delete account`}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => void WebBrowser.openBrowserAsync(policy)}
            className="min-h-9 justify-center"
          >
            <Text className="text-xs font-t3-medium text-foreground underline">{gt`Privacy Policy`}</Text>
          </Pressable>
        </View>
      </View>
    ) : (
      switchRow
    );

  if (!isLoaded) {
    return (
      <FirstEnvironmentScreen
        welcome={!props.onBack}
        onBack={props.onBack}
        title={gt`Sign in to Bottega`}
        detail={gt`Use the same account as your computer to discover linked devices automatically.`}
      >
        <View className="flex-row items-center gap-3 rounded-[10px] border border-border bg-drawer p-3.5">
          <AppActivityIndicator size="small" colorClassName="accent-foreground-muted" />
          <Text className="text-sm text-foreground-muted">{gt`Preparing sign-in…`}</Text>
        </View>
      </FirstEnvironmentScreen>
    );
  }

  if (!isSignedIn) {
    return <FirstEnvironmentAuth onBack={props.onBack} />;
  }

  if (props.environment) {
    return (
      <FirstEnvironmentStatus
        environment={props.environment}
        setupError={error ?? props.setupError}
        busy={props.busy}
        onCancel={props.onCancelConnection}
        onSignInAgain={switchAccount}
        accountFootnote={accountOnly || Platform.OS === "ios" ? accountFootnote : undefined}
      />
    );
  }

  const loading =
    controller.relayDiscovery.isRefreshing || (!discovery.listed && !listingError && !offline);
  const showEmptyState = !loading && !hasListingError && available.length === 0;

  const refresh = () => {
    setError(null);
    void controller.refreshRelayEnvironments();
  };

  const connect = (environment: RelayClientEnvironmentRecord) => {
    void props.runConnection(async () => {
      setError(null);
      const result = await controller.connectRelayEnvironment(environment);
      if (result._tag === "Failure") {
        setError(
          errorDisplayMessage(squashAtomCommandFailure(result), messages) ?? gt`Could not connect`,
        );
      }
    });
  };

  const sortedItems = sortOnboardingCloudEnvironments(
    available.map((entry) => {
      const presentation = availableCloudEnvironmentPresentation(
        {
          isStatusPending: entry.availability === "checking",
          status: entry.status,
          statusError: entry.error,
          statusErrorTraceId: entry.traceId,
        },
        messages,
      );
      const online =
        entry.availability === "online" && presentation.connectionState !== "unsupported";
      return {
        entry,
        presentation,
        available: online,
        machineKind: resolveEnvironmentMachineKind(
          entry.status?.descriptor === undefined ? null : { environment: entry.status.descriptor },
        ),
      };
    }),
  );

  // bottega: Account-only Connect discovers and auto-adds computers; offer targeted recovery if adoption fails, only direct-route hosts exist, all hosts were removed, or hosts need an update.
  if (accountOnly) {
    if (accountOnlyPhase === "loading") return <FirstConnectionLoading />;

    const connectSingleHost = (entry: RelayEnvironmentView) => {
      void props.runConnection(async () => {
        setError(null);
        const result = await controller.connectRelayEnvironment(entry.environment);
        if (result._tag === "Failure") {
          setError(
            errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
              gt`Could not connect`,
          );
          return;
        }
        const existing = catalog.entries.get(entry.environment.environmentId);
        if (existing && !existing.enabled) {
          await controller.setEnvironmentEnabled(entry.environment.environmentId, true);
        }
      });
    };

    if (accountOnlyPhase === "add-account-route") {
      const routeError = error ?? props.setupError;
      const singleDirect =
        directOnlyAccountEnvironments.length === 1 ? directOnlyAccountEnvironments[0] : undefined;
      return (
        <FirstEnvironmentScreen
          onBack={props.onBack}
          busy={props.busy}
          title={
            singleDirect
              ? gt`Connect ${{ computer: singleDirect.environment.label }} with your account`
              : gt`Connect your saved computers with your account`
          }
          detail={gt`Your existing direct connection stays saved. Adding your Bottega account lets this phone connect from anywhere.`}
          footer={
            <>
              {singleDirect ? (
                <Button
                  fullWidth
                  tone="primary"
                  label={gt`Add account connection`}
                  disabled={props.busy}
                  onPress={() => connectSingleHost(singleDirect)}
                />
              ) : null}
              {accountFootnote}
            </>
          }
        >
          {routeError ? <SetupNotice kind="error" title={routeError} /> : null}
          {singleDirect ? null : (
            <View className="overflow-hidden rounded-[20px] bg-grouped-card">
              {directOnlyAccountEnvironments.map((entry, index) => (
                <Pressable
                  key={entry.environment.environmentId}
                  accessibilityRole="button"
                  disabled={props.busy}
                  onPress={() => connectSingleHost(entry)}
                  className={cn(
                    "flex-row items-center gap-3 px-4 py-3.5 active:opacity-75",
                    index > 0 && "border-t border-border-subtle",
                  )}
                >
                  <EnvironmentMachineSymbol
                    kind={resolveEnvironmentMachineKind(
                      entry.status?.descriptor === undefined
                        ? null
                        : { environment: entry.status.descriptor },
                    )}
                    size={22}
                    tintColorClassName="accent-icon"
                  />
                  <Text
                    className="min-w-0 flex-1 text-[15px] font-t3-medium text-foreground"
                    numberOfLines={1}
                  >
                    {entry.environment.label}
                  </Text>
                  <SymbolView
                    name="chevron.right"
                    size={16}
                    tintColorClassName="accent-chevron"
                    type="monochrome"
                    weight="semibold"
                  />
                </Pressable>
              ))}
            </View>
          )}
        </FirstEnvironmentScreen>
      );
    }

    if (accountOnlyPhase === "retry") {
      const retryError = error ?? props.setupError;
      const isAdoptionRetry = adoptionTimedOut && pendingAdoptionEnvironments.length > 0;
      const targets = isAdoptionRetry ? pendingAdoptionEnvironments : removedCompatibleEnvironments;
      const singleTarget = targets.length === 1 ? targets[0] : undefined;
      const retryPendingAdoption = () => {
        void props.runConnection(async () => {
          setError(null);
          if (targets.length === 0) {
            void controller.refreshRelayEnvironments();
            return;
          }
          for (const entry of targets) {
            const result = await controller.connectRelayEnvironment(entry.environment);
            if (result._tag === "Failure") {
              setError(
                errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
                  gt`Could not connect`,
              );
              return;
            }
          }
        });
      };
      return (
        <FirstEnvironmentScreen
          onBack={props.onBack}
          busy={props.busy}
          title={isAdoptionRetry ? gt`Couldn’t save your computer` : gt`Reconnect your computer`}
          detail={
            isAdoptionRetry
              ? gt`This phone couldn’t finish saving your computer automatically. Try again below.`
              : singleTarget
                ? gt`${{ computer: singleTarget.environment.label }} was disconnected from this phone. Connect again whenever you're ready.`
                : gt`Choose a computer on your account to reconnect on this phone.`
          }
          footer={
            <>
              {isAdoptionRetry || singleTarget !== undefined || targets.length === 0 ? (
                <Button
                  fullWidth
                  tone="primary"
                  icon="arrow.clockwise"
                  label={isAdoptionRetry ? gt`Try again` : gt`Connect again`}
                  disabled={props.busy}
                  onPress={
                    singleTarget ? () => connectSingleHost(singleTarget) : retryPendingAdoption
                  }
                />
              ) : null}
              {accountFootnote}
            </>
          }
        >
          {retryError ? <SetupNotice kind="error" title={retryError} /> : null}
          {!isAdoptionRetry && targets.length > 1 ? (
            <View className="overflow-hidden rounded-[20px] bg-grouped-card">
              {targets.map((entry, index) => (
                <Pressable
                  key={entry.environment.environmentId}
                  accessibilityRole="button"
                  disabled={props.busy}
                  onPress={() => connectSingleHost(entry)}
                  className={cn(
                    "flex-row items-center gap-3 px-4 py-3.5 active:opacity-75",
                    index > 0 && "border-t border-border-subtle",
                  )}
                >
                  <EnvironmentMachineSymbol
                    kind={resolveEnvironmentMachineKind(
                      entry.status?.descriptor === undefined
                        ? null
                        : { environment: entry.status.descriptor },
                    )}
                    size={22}
                    tintColorClassName="accent-icon"
                  />
                  <Text
                    className="min-w-0 flex-1 text-[15px] font-t3-medium text-foreground"
                    numberOfLines={1}
                  >
                    {entry.environment.label}
                  </Text>
                  <SymbolView
                    name="chevron.right"
                    size={16}
                    tintColorClassName="accent-chevron"
                    type="monochrome"
                    weight="semibold"
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
        </FirstEnvironmentScreen>
      );
    }

    const appUpdateRequired = accountOnlyPhase === "app-update-required";
    const clientOutdatedComputer =
      appUpdateRequired && clientOutdated.length === 1 ? clientOutdated[0] : undefined;
    const computerUpdateRequired = accountOnlyPhase === "computer-update-required";
    const hostOutdatedComputer =
      computerUpdateRequired && hostOutdated.length === 1 ? hostOutdated[0] : undefined;
    const computerUnreachable = accountOnlyPhase === "computer-unreachable";
    const unreachableComputer =
      computerUnreachable && unreachable.length === 1 ? unreachable[0] : undefined;
    const pageTitle = appUpdateRequired
      ? gt`Update Bottega on this phone`
      : computerUpdateRequired
        ? hostOutdatedComputer === undefined
          ? gt`Update Bottega on your computers`
          : gt`Update Bottega on ${{ computer: hostOutdatedComputer }}`
        : computerUnreachable
          ? unreachableComputer === undefined
            ? gt`Can’t reach your computers`
            : gt`Can’t reach ${{ computer: unreachableComputer }}`
          : gt`Next step: sign in on your computer`;
    const pageDetail = appUpdateRequired
      ? clientOutdatedComputer === undefined
        ? gt`Your computers are running a newer version of Bottega. Update Bottega on this phone to connect.`
        : gt`${{ computer: clientOutdatedComputer }} is running a newer version of Bottega. Update Bottega on this phone to connect.`
      : computerUpdateRequired
        ? hostOutdatedComputer === undefined
          ? gt`Your computers are running an older version of Bottega. Open Bottega there to update, and this phone will connect automatically.`
          : gt`${{ computer: hostOutdatedComputer }} is running an older version of Bottega. Open Bottega there to update, and this phone will connect automatically.`
        : computerUnreachable
          ? unreachableComputer === undefined
            ? gt`Wake one of them and open Bottega there. This phone will connect automatically.`
            : gt`Wake it and open Bottega there. This phone will connect automatically.`
          : accountEmail
            ? gt`Open Bottega on your computer and sign in with ${{ email: accountEmail }}. This phone will connect automatically.`
            : gt`Open Bottega on your computer and sign in with the same account. This phone will connect automatically.`;

    return (
      <FirstEnvironmentScreen
        onBack={props.onBack}
        busy={props.busy}
        title={pageTitle}
        detail={pageDetail}
        footer={accountFootnote}
      >
        {computerUnreachable || computerUpdateRequired || appUpdateRequired ? null : (
          <View className="gap-1.5 rounded-[12px] border border-border bg-card p-4">
            <Text className="text-[15px] font-t3-semibold text-foreground">
              {gt`Open Bottega on your computer`}
            </Text>
            <Text className="text-sm leading-5 text-foreground-muted">
              {accountEmail
                ? gt`Go to Settings → Connect and sign in with ${{ email: accountEmail }}. Every computer on your account connects here automatically.`
                : gt`Go to Settings → Connect and sign in with the same Bottega account. Every computer on your account connects here automatically.`}
            </Text>
          </View>
        )}
        {hasListingError ? (
          <SetupNotice
            kind="error"
            title={
              offline
                ? gt`Your phone appears to be offline.`
                : gt`Can't reach the account service right now.`
            }
            detail={gt`Check your network connection. It will retry automatically.`}
          />
        ) : null}
        {(error ?? props.setupError) ? (
          <SetupNotice kind="error" title={(error ?? props.setupError)!} />
        ) : null}
      </FirstEnvironmentScreen>
    );
  }

  return (
    <FirstEnvironmentScreen
      title={gt`Choose a computer`}
      detail={gt`Tap an online computer on this account to connect.`}
      onBack={props.onBack}
      busy={props.busy}
      footer={
        hasListingError || showEmptyState ? (
          <>
            <OnboardingButton
              fullWidth
              tone="primary"
              icon="arrow.clockwise"
              label={hasListingError ? gt`Try again` : gt`Refresh environments`}
              loading={loading && available.length === 0}
              disabled={props.busy}
              onPress={refresh}
            />
            <OnboardingButton
              fullWidth
              tone="ghost"
              icon="qrcode.viewfinder"
              label={gt`Use Wi-Fi QR instead`}
              disabled={props.busy}
              onPress={props.onUseWifi}
            />
            {accountFootnote}
          </>
        ) : (
          accountFootnote
        )
      }
    >
      {props.busy ? (
        <View className="flex-row items-center gap-3 rounded-[10px] border border-border bg-drawer p-3.5">
          <AppActivityIndicator size="small" colorClassName="accent-foreground-muted" />
          <Text className="text-sm font-t3-medium text-foreground">{gt`Connecting…`}</Text>
        </View>
      ) : null}

      {loading && available.length === 0 ? (
        <View className="flex-row items-center gap-3 rounded-[10px] border border-border bg-drawer p-3.5">
          <AppActivityIndicator size="small" colorClassName="accent-foreground-muted" />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-sm font-t3-semibold text-foreground">
              {gt`Looking for your computers…`}
            </Text>
            <Text className="text-xs text-foreground-muted">
              {gt`Checking devices linked to your Bottega account.`}
            </Text>
          </View>
        </View>
      ) : null}

      {sortedItems.length > 0 ? (
        <View className="gap-1.5">
          <View className="flex-row items-center justify-between px-0.5">
            <Text className="text-xs font-t3-medium text-foreground-muted">
              {gt`Linked computers`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Refresh environments`}
              disabled={props.busy || loading}
              onPress={refresh}
              className="flex-row items-center gap-1 rounded-md px-1.5 py-1 active:opacity-70"
            >
              <SymbolView
                name="arrow.clockwise"
                size={12}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
              <Text className="text-xs font-t3-medium text-foreground-muted">{gt`Refresh`}</Text>
            </Pressable>
          </View>

          <View className="overflow-hidden rounded-[10px] border border-border bg-card">
            {sortedItems.map((item, index) => {
              const isLast = index === sortedItems.length - 1;
              if (item.available) {
                return (
                  <Pressable
                    key={item.entry.environment.environmentId}
                    accessibilityRole="button"
                    accessibilityLabel={gt`Connect to ${{ environment: item.entry.environment.label }}`}
                    disabled={props.busy}
                    onPress={() => connect(item.entry.environment)}
                    className={cn(
                      "flex-row items-center gap-3 px-3.5 py-3 active:bg-subtle",
                      !isLast && "border-b border-border-subtle",
                    )}
                  >
                    <View className="size-9 items-center justify-center rounded-lg border border-border-subtle bg-subtle">
                      <EnvironmentMachineSymbol
                        kind={item.machineKind}
                        size={17}
                        tintColorClassName="accent-foreground"
                      />
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text
                        className="text-[14.5px] font-t3-semibold text-foreground"
                        numberOfLines={1}
                      >
                        {item.entry.environment.label}
                      </Text>
                      <View className="flex-row items-center gap-1.5">
                        <View
                          className="size-[6.5px] rounded-full"
                          style={{ backgroundColor: onlineDotColor }}
                        />
                        <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                          {gt`Online · Ready to connect`}
                        </Text>
                      </View>
                    </View>
                    <SymbolView
                      name="chevron.right"
                      size={15}
                      tintColorClassName="accent-foreground-muted"
                      type="monochrome"
                    />
                  </Pressable>
                );
              }

              return (
                <View
                  key={item.entry.environment.environmentId}
                  className={cn(
                    "flex-row items-center gap-3 bg-drawer/70 px-3.5 py-3 opacity-65",
                    !isLast && "border-b border-border-subtle",
                  )}
                >
                  <View className="size-9 items-center justify-center rounded-lg border border-border-subtle bg-subtle">
                    <EnvironmentMachineSymbol
                      kind={item.machineKind}
                      size={17}
                      tintColorClassName="accent-foreground-muted"
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      className="text-[14.5px] font-t3-semibold text-foreground"
                      numberOfLines={1}
                    >
                      {item.entry.environment.label}
                    </Text>
                    <View className="flex-row items-center gap-1.5">
                      <View className="size-[6.5px] rounded-full bg-foreground-muted/45" />
                      <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                        {item.presentation.statusText}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-3xs font-t3-medium text-foreground-muted">
                    {gt`Offline`}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {hasListingError ? (
        <SetupNotice
          kind="error"
          title={gt`Could not load devices`}
          detail={
            offline
              ? gt`Check this device’s internet connection and try again.`
              : (listingError ?? undefined)
          }
        />
      ) : showEmptyState ? (
        <SetupNotice
          title={gt`No devices found`}
          detail={gt`Sign in to the same Bottega account in Settings → Sharing & access on your computer.`}
          icon="cloud"
        />
      ) : null}

      {error || props.setupError ? (
        <SetupNotice kind="error" title={error ?? props.setupError!} />
      ) : null}
    </FirstEnvironmentScreen>
  );
}
