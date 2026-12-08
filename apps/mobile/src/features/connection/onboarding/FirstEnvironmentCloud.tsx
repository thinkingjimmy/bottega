/**
 * [INPUT]: Clerk auth/user state, relay discovery, custom auth screen, and connection commands.
 * [OUTPUT]: Bottega Connect custom sign-in, shared connection loader, single-card computer picker, unreachable-computer guidance, and first connection status.
 * [POS]: The managed relay branch of first-environment setup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAuth, useUser } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { resolveEnvironmentMachineKind, type EnvironmentId } from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import { Pressable, View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { environmentCatalog } from "../../../connection/catalog";
import { cn } from "../../../lib/cn";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import { availableCloudEnvironmentPresentation } from "../../cloud/cloudEnvironmentPresentation";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import {
  mobileConnectAutoStateAtom,
  resetMobileConnectAutoAttempts,
  resolveAccountOnlyAutoConnectStatus,
  selectMobileAutoConnectCandidates,
} from "../../apps/connect/mobileConnectAutoState";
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

interface DiscoveredComputer {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly availability: RelayEnvironmentView["availability"];
  readonly protocolVersion: number | undefined;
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
  const messages = useMessages();
  const accountOnly = isHidden("non-account-pairing");
  const { themeAppearance } = useAppearancePreferences();
  const onlineDotColor = themeAppearance === "dark" ? "#34d399" : "#059669";
  const { isLoaded, isSignedIn, userId, signOut } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState<{
    readonly userId: string;
    readonly key: string;
    readonly computers: ReadonlyArray<DiscoveredComputer>;
  } | null>(null);
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const relaySession = useAtomValue(managedRelaySessionAtom);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const autoConnectState = useAtomValue(mobileConnectAutoStateAtom);
  const controller = useConnectionController();

  const available = controller.availableRelayEnvironments;
  const listingError = controller.relayDiscovery.error;
  const offline = controller.relayDiscovery.isOffline;
  const hasListingError = listingError !== null || offline;
  const disconnectedIds = new Set<EnvironmentId>(
    AsyncResult.isSuccess(preferencesResult)
      ? (preferencesResult.value.disconnectedConnectEnvironmentIds ?? [])
      : [],
  );
  const currentUserId = isSignedIn ? (userId ?? null) : null;
  const discoveredNow: ReadonlyArray<DiscoveredComputer> = available.map((entry) => ({
    environmentId: entry.environment.environmentId,
    label: entry.environment.label,
    availability: entry.availability,
    protocolVersion: entry.status?.descriptor?.orchestrationProtocolVersion,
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
  const autoConnectCandidates = selectMobileAutoConnectCandidates({
    discovered: computers,
    catalogEntries: catalog.entries,
    disconnectedEnvironmentIds: disconnectedIds,
  });
  const autoConnectStatus = resolveAccountOnlyAutoConnectStatus({
    userId: currentUserId,
    candidateIds: autoConnectCandidates.map((entry) => entry.environmentId),
    autoState: autoConnectState,
  });
  const unreachable = computers
    .filter(
      (entry) =>
        (entry.availability === "offline" || entry.availability === "error") &&
        !disconnectedIds.has(entry.environmentId),
    )
    .map((entry) => entry.label);
  const accountOnlyPhase = resolveAccountOnlyCloudPhase({
    listed: discovery.listed,
    refreshing: discovery.refreshing,
    hasSettledDiscovery,
    hasListingError,
    hasCheckingEnvironment,
    isAutoConnecting: autoConnectStatus.isConnecting,
    hasRetriableOnlineEnvironment: autoConnectStatus.hasRetriable,
    hasUnreachableComputer: unreachable.length > 0,
  });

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

  // bottega: Poll account discovery every 2.5s while no computer can connect, so the phone connects within 3s of one signing in or waking. A tick is skipped while a listing is in flight.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the relay discovery timer while waiting for the first computer to sign in
  useEffect(() => {
    if (
      !accountOnly ||
      !isSignedIn ||
      props.environment ||
      (accountOnlyPhase !== "waiting-for-computer" && accountOnlyPhase !== "computer-unreachable")
    ) {
      return;
    }
    const interval = setInterval(() => {
      pollWhileWaiting();
    }, 2_500);
    return () => clearInterval(interval);
  }, [accountOnly, accountOnlyPhase, isSignedIn, props.environment]);

  const switchAccount = () => {
    void props.runConnection(async () => {
      setError(null);
      try {
        await signOut();
      } catch {
        setError(gt`Could not sign out. Try again.`);
      }
    });
  };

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
      />
    );
  }

  const loading =
    controller.relayDiscovery.isRefreshing || (!discovery.listed && !listingError && !offline);
  const showEmptyState = !loading && !hasListingError && available.length === 0;
  const accountEmail = user?.primaryEmailAddress?.emailAddress ?? null;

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

  const accountFootnote = (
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

  // bottega: Account-only Connect discovers and auto-connects computers first; offer retry after failure/cancellation instead of spinning forever.
  if (accountOnly) {
    if (accountOnlyPhase === "loading") return <FirstConnectionLoading />;

    if (accountOnlyPhase === "retry") {
      const retryError =
        error ??
        props.setupError ??
        autoConnectStatus.lastError ??
        (autoConnectStatus.hasFailure ? gt`Could not connect` : null);
      const retryAutoConnect = () => {
        setError(null);
        resetMobileConnectAutoAttempts(currentUserId);
        void controller.refreshRelayEnvironments();
      };
      return (
        <FirstEnvironmentScreen
          onBack={props.onBack}
          busy={props.busy}
          title={autoConnectStatus.hasFailure ? gt`Could not connect` : gt`Connection cancelled`}
          detail={
            autoConnectStatus.hasFailure
              ? gt`Your computer may be asleep or Bottega isn’t running there right now.`
              : gt`Your computer is online. You can connect again at any time.`
          }
          footer={
            <>
              <OnboardingButton
                fullWidth
                tone="primary"
                icon="arrow.clockwise"
                label={gt`Try again`}
                disabled={props.busy}
                onPress={retryAutoConnect}
              />
              {accountFootnote}
            </>
          }
        >
          {retryError ? <SetupNotice kind="error" title={retryError} /> : null}
        </FirstEnvironmentScreen>
      );
    }

    const computerUnreachable = accountOnlyPhase === "computer-unreachable";
    const unreachableComputer =
      computerUnreachable && unreachable.length === 1 ? unreachable[0] : undefined;
    const pageTitle = computerUnreachable
      ? unreachableComputer === undefined
        ? gt`Can’t reach your computers`
        : gt`Can’t reach ${{ computer: unreachableComputer }}`
      : gt`Next step: sign in on your computer`;
    const pageDetail = computerUnreachable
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
        {computerUnreachable ? null : (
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
