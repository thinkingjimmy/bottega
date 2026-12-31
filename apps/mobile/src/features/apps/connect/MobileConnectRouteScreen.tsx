/**
 * [INPUT]: Clerk auth/user state, mobile environments, relay discovery, removed environment IDs, and server atoms.
 * [OUTPUT]: Finalized Mobile Connect screen (Account card with the trial line and the paused explanation, Option A SVG bezier tree of the account's computers without those whose remote control is off, Bottom Sheet, Advanced).
 * [POS]: Replaces legacy SettingsEnvironmentsRouteScreen when BOTTEGA_HIDDEN_FEATURES hides environments-page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isOfflineLikeAvailability } from "@t3tools/client-runtime/bottega/environment-availability";
import { useAuth, useUser } from "@clerk/expo";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { explainSignOut } from "@t3tools/client-runtime/bottega/connect-revocations";
import { hasConnectRelayRoute } from "@t3tools/client-runtime/bottega/connect-refusal";
import { isRelayOnlyConnection } from "@t3tools/client-runtime/bottega/connect-compatibility";
import { connectRevocations, signOutAccount } from "./connectRevocations";
import {
  RelayConnectionRegistration,
  RelayConnectionTarget,
  connectionRecoveryText,
} from "@t3tools/client-runtime/connection";
import { managedUpdatesDenial } from "@t3tools/client-runtime/contract-labels";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthSettingsWriteScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import {
  CONNECT_DIMMED_LINE_OPACITY,
  resolveConnectAccountIdentity,
} from "@t3tools/shared/bottega/connect";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Polygon } from "react-native-svg";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { RefreshControl } from "../../../components/ui/RefreshControl";
import { ScreenScrollView as ScrollView } from "../../../components/ui/ScreenScrollView";
import { openAccount } from "../../layout/account-presentation";
import { environmentCatalog } from "../../../connection/catalog";
import { authEnvironment } from "../../../state/auth";
import { useEnvironments } from "../../../state/environments";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import { serverEnvironment } from "../../../state/server";
import { readEnvironmentScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { SettingsScreen } from "../../settings/components/SettingsScreen";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsRow } from "../../settings/components/SettingsRow";
import { supportsEnvironmentUpdate } from "../../settings/environment-maintenance";
import {
  environmentReleaseCheckAtom,
  releaseCheckValue,
} from "../../settings/environmentUpdateCheck";
import { MobileAccountAvatar } from "./MobileAccountAvatar";
import { cachedCloudAccountAtom } from "./cachedCloudAccount";
import { SETTINGS_NESTED_RADIUS } from "../settings/iosSettingsStyle";
import { ListRowSeparator } from "../settings/ListRowSeparator";
import { MobileConnectComputerSheet } from "./MobileConnectComputerSheet";
import { MobileConnectMoreSettings } from "./MobileConnectMoreSettings";
import { MobileConnectTrialNotice } from "./MobileConnectTrialNotice";
import { useRemoteControlPausedDetail } from "./RemoteControlPausedDetail";
import {
  buildMobileComputerList,
  listedMobileComputers,
  resolveMobileConnectorLine,
  resolveMobileDiscoveryNotice,
  type MobileConnectComputer,
} from "./mobileConnect.logic";

function currentDevicePillInfo(gt: ReturnType<typeof useGT>): {
  readonly icon: "iphone";
  readonly label: string;
} {
  if (Platform.OS === "ios" && Platform.isPad) {
    return { icon: "iphone", label: gt`iPad (This device)` };
  }
  if (Platform.OS === "ios") {
    return { icon: "iphone", label: gt`iPhone (This device)` };
  }
  return { icon: "iphone", label: gt`Android (This device)` };
}

export function MobileConnectRouteScreen() {
  const gt = useGT();
  if (!hasCloudPublicConfig()) {
    return (
      <SettingsScreen title={gt`Connect`}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentContainerClassName="px-5 pt-4"
        >
          <SettingsSection>
            <View className="p-4">
              <Text textRole="body" className="font-t3-medium text-foreground">
                {gt`Account connection is unavailable in this build.`}
              </Text>
            </View>
          </SettingsSection>
        </ScrollView>
      </SettingsScreen>
    );
  }
  return <ConfiguredMobileConnectRouteScreen />;
}

const signOutAccess = Atom.family((key: string) =>
  Atom.make((get) =>
    key
      ? (key.split("\n") as EnvironmentId[]).map((environmentId) =>
          get(authEnvironment.accessChanges({ environmentId, input: null })),
        )
      : [],
  ),
);

function ConfiguredMobileConnectRouteScreen() {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const { themeAppearance } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";
  const { isLoaded, isSignedIn, signOut } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const cachedAccount = useAtomValue(cachedCloudAccountAtom);
  const { environments } = useEnvironments();
  const relaySession = useAtomValue(managedRelaySessionAtom);
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const removedIds = useAtomValue(environmentCatalog.removedIdsValueAtom);

  const refreshRelay = useAtomCommand(relayEnvironmentDiscovery.refresh, { reportFailure: false });
  const refreshRelayAfterMutation = useAtomCommand(relayEnvironmentDiscovery.refreshAfterMutation, {
    reportFailure: false,
  });
  const registerEnvironment = useAtomCommand(environmentCatalog.register, { reportFailure: false });
  const removeRelayRoutes = useAtomCommand(environmentCatalog.removeRelayEnvironments, {
    reportFailure: false,
  });
  const setEnvironmentEnabled = useAtomCommand(environmentCatalog.setEnabled, {
    reportFailure: false,
  });
  const retryEnvironment = useAtomCommand(environmentCatalog.retryNow, { reportFailure: false });
  const updateServerSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });
  const signOutConnectDevice = useAtomCommand(authEnvironment.signOutConnectDevice, {
    reportFailure: false,
  });
  const pendingSignOuts = useAtomValue(connectRevocations.pending);
  const journalFailed = useAtomValue(connectRevocations.storageFailed);
  const readable = environments
    .filter(
      (env) =>
        env.connection.phase === "connected" &&
        discovery.environments.has(env.environmentId) &&
        readEnvironmentScope(env.environmentId, AuthAccessReadScope),
    )
    .map((env) => env.environmentId);
  const access = useAtomValue(signOutAccess(readable.join("\n")));

  const [refreshing, setRefreshing] = useState(false);
  const refreshPendingRef = useRef(false);
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(null);
  const [errorDetailsOpen, setErrorDetailsOpen] = useState(false);
  const computers = buildMobileComputerList({
    environments,
    discoveredEnvironments: discovery.environments,
    listedAt: discovery.listed ? discovery.listedAt : undefined,
    removedEnvironmentIds: removedIds,
  });
  // Only "My computers" leaves out a computer whose remote control is off. Advanced and the
  // alerts below it keep every computer of the account.
  const listedComputers = listedMobileComputers(computers);
  const hasPausedComputer = listedComputers.some(
    (computer) => computer.status === "remoteControlPaused",
  );
  // A paused computer with a pairing of its own reads offline here, and also waits for a listing.
  const pausedDetail = useRemoteControlPausedDetail(
    hasPausedComputer ||
      listedComputers.some(
        (computer) => !computer.online && computer.managedIssue === "remoteControlPaused",
      ),
  );

  const selectedComputer = selectedEnvironmentId
    ? (listedComputers.find((item) => item.environmentId === selectedEnvironmentId) ?? null)
    : null;
  // A computer that left the list takes its selection with it: the other rows are not left
  // dimmed, and the sheet does not open again by itself when the computer comes back. A list
  // that is being read again has not decided yet.
  if (
    selectedEnvironmentId !== null &&
    selectedComputer === null &&
    discovery.listed &&
    !discovery.refreshing
  ) {
    setSelectedEnvironmentId(null);
  }

  const onlineCount = computers.filter((item) => item.status === "online").length;

  const handleRefresh = async () => {
    if (refreshPendingRef.current) return;
    refreshPendingRef.current = true;
    setRefreshing(true);
    try {
      await refreshRelay();
    } catch (error) {
      refreshPendingRef.current = false;
      setRefreshing(false);
      throw error;
    }
    refreshPendingRef.current = false;
    setRefreshing(false);
  };

  const handleSignOutAccount = () => {
    const independent = environments
      .filter((env) => !isRelayOnlyConnection(env.entry, env.relayManaged))
      .map((env) => env.label);
    Dialog.confirm({
      title: gt`Sign out of Bottega?`,
      message: independent.length
        ? gt`You can still connect to ${{ computers: independent.join(", ") }} independently.`
        : gt`You can sign back in anytime to reconnect your computers.`,
      confirmText: gt`Sign out`,
      destructive: true,
      onConfirm: () => {
        setSelectedEnvironmentId(null);
        void signOutAccount(messages, signOut);
      },
    });
  };

  const handleToggleUse = async (computer: MobileConnectComputer, nextEnabled: boolean) => {
    if (nextEnabled) {
      if (
        computer.environment &&
        !(computer.discovered && removedIds.has(computer.environmentId))
      ) {
        await setEnvironmentEnabled({
          environmentId: computer.environmentId,
          enabled: true,
        });
      } else if (computer.discovered) {
        await registerEnvironment(
          new RelayConnectionRegistration({
            target: new RelayConnectionTarget({
              environmentId: computer.environmentId,
              label: computer.name,
            }),
          }),
        );
      }
    } else if (computer.environment) {
      const { entry, relayManaged } = computer.environment;
      const result =
        hasConnectRelayRoute(entry, relayManaged) && !isRelayOnlyConnection(entry, relayManaged)
          ? await removeRelayRoutes(computer.environmentId)
          : await setEnvironmentEnabled({ environmentId: computer.environmentId, enabled: false });
      if (result._tag !== "Success") Dialog.alert(gt`Could not remove the local Connect routes.`);
    }
  };

  const handleRetryComputer = async (computer: MobileConnectComputer) => {
    if (computer.environment) {
      if (!computer.environment.entry.enabled) {
        await setEnvironmentEnabled({
          environmentId: computer.environmentId,
          enabled: true,
        });
      } else {
        await retryEnvironment(computer.environmentId);
      }
    } else {
      await refreshRelay();
    }
  };

  const handleSaveIdentity = async (
    computer: MobileConnectComputer,
    patch: { readonly name: string; readonly icon: EnvironmentMachineKind },
  ) => {
    const result = await updateServerSettings({
      environmentId: computer.environmentId,
      input: {
        patch: {
          environmentDisplayName: patch.name,
          environmentIcon: patch.icon,
        },
      },
    });
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      Dialog.alert(
        gt`Could not save changes`,
        cause instanceof Error ? cause.message : gt`Try again in a moment.`,
      );
    }
  };

  const computerName = (id: EnvironmentId) =>
    discovery.environments.get(id)?.environment.label ??
    environments.find((env) => env.environmentId === id)?.label ??
    id;
  const signOutHosts = () =>
    [...discovery.environments.values()].map(({ environment: { environmentId, label } }) => {
      const env = environments.find((item) => item.environmentId === environmentId);
      const result = access[readable.indexOf(environmentId)];
      return {
        host: environmentId,
        environmentId,
        label,
        isSameAccountConnect: true,
        isConnected: env?.connection.phase === "connected",
        canWriteAccessAndSettings:
          readEnvironmentScope(environmentId, AuthAccessWriteScope) &&
          readEnvironmentScope(environmentId, AuthSettingsWriteScope),
        snapshot:
          result && AsyncResult.isSuccess(result) && result.value.type === "snapshot"
            ? result.value.payload
            : null,
      };
    });
  const handleSignOutComputer = async (computer: MobileConnectComputer): Promise<boolean> => {
    const userId = relaySession?.accountId;
    if (!userId || userId !== user?.id) return false;
    const login = computer.discovered?.environment.connectLogin;
    try {
      const remaining = await connectRevocations.start({
        userId,
        target: {
          ...login,
          environmentId: computer.environmentId,
        },
        removeLink: computer.relayManaged,
        hosts: signOutHosts(),
        apply: async (environmentId, input) =>
          AsyncResult.isSuccess(await signOutConnectDevice({ environmentId, input })),
      });
      void refreshRelayAfterMutation();
      if (!remaining) return true;
      Dialog.alert(gt`Sign-out is pending`, explainSignOut(messages, remaining, computerName));
    } catch {
      Dialog.alert(gt`Could not save the sign-out request. Try again.`);
    }
    return false;
  };

  const optimisticSignedIn = !isLoaded && cachedAccount !== null;
  const identity =
    user !== null && user !== undefined
      ? resolveConnectAccountIdentity(user)
      : (cachedAccount ?? resolveConnectAccountIdentity(user));
  const displayName = identity.displayName ?? gt`Bottega account`;
  const signInAccount = identity.email ?? displayName;
  const accountSubtitle = identity.name && identity.email ? identity.email : gt`Bottega account`;
  const discoveryNotice = resolveMobileDiscoveryNotice({
    error: discovery.error,
    offline: discovery.offline,
    onlineComputerCount: onlineCount,
    resolveMessage: messages,
  });
  const discoveryDetailText = discoveryNotice
    ? [discoveryNotice.detail, discoveryNotice.traceId ? `ID: ${discoveryNotice.traceId}` : null]
        .filter(Boolean)
        .join("\n") || null
    : null;
  const retryBusy = refreshing || discovery.refreshing;

  return (
    <SettingsScreen
      title={gt`Connect`}
      refresh={
        relaySession
          ? {
              accessibilityLabel: gt`Refresh computers`,
              disabled: refreshing,
              onPress: () => void handleRefresh(),
            }
          : undefined
      }
    >
      <ScrollView
        alwaysBounceVertical
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 24,
        }}
        refreshControl={
          relaySession ? (
            <RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />
          ) : undefined
        }
      >
        {pendingSignOuts.length || journalFailed ? (
          <SettingsSection title={gt`Sign-out is pending`}>
            <View className="gap-2 p-4">
              {journalFailed ? (
                <Text textRole="footnote">{gt`Could not save the sign-out request. Try again.`}</Text>
              ) : null}
              {pendingSignOuts.map((job) => (
                <Text
                  key={JSON.stringify(job.target)}
                  textRole="footnote"
                  className="text-foreground-muted"
                >
                  {job.target.environmentId ? computerName(job.target.environmentId) + " · " : null}
                  {explainSignOut(messages, job, computerName)}
                </Text>
              ))}
              <Button
                label={gt`Retry`}
                onPress={() => {
                  if (user?.id && user.id === relaySession?.accountId) {
                    void connectRevocations.retry({ userId: user.id, hosts: signOutHosts() });
                  }
                }}
              />
            </View>
          </SettingsSection>
        ) : null}
        {!optimisticSignedIn && (!isLoaded || !isSignedIn) ? (
          <SettingsSection>
            <View className="gap-4 p-4">
              <View className="gap-1.5">
                <Text textRole="headline" className="font-t3-semibold text-foreground">
                  {gt`Sign in to connect`}
                </Text>
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt`Sign in to your Bottega account on your computers and this phone. They connect automatically.`}
                </Text>
              </View>
              <Button
                label={gt`Sign in`}
                tone="contrast"
                fullWidth
                disabled={!isLoaded}
                onPress={openAccount}
              />
            </View>
          </SettingsSection>
        ) : (
          <>
            {/* Account Card */}
            <SettingsSection>
              <View className="flex-row items-center gap-3 px-4 py-3.5">
                <MobileAccountAvatar
                  avatarUrl={identity.avatarUrl}
                  initial={identity.initial}
                  size={44}
                  fontSize={17}
                />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text
                    textRole="body"
                    numberOfLines={1}
                    className="font-t3-semibold text-foreground"
                  >
                    {displayName}
                  </Text>
                  <Text textRole="footnote" numberOfLines={1} className="text-foreground-muted">
                    {accountSubtitle}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={!isLoaded}
                  onPress={handleSignOutAccount}
                  className={
                    isLoaded
                      ? "rounded-full border border-border-subtle bg-card px-3.5 py-1.5 active:opacity-75"
                      : "rounded-full border border-border-subtle bg-card px-3.5 py-1.5 opacity-50"
                  }
                >
                  <Text textRole="label" className="font-t3-medium text-foreground-muted">
                    {gt`Sign out`}
                  </Text>
                </Pressable>
              </View>

              {/* Calm monochrome offline/error strip inside Account Card */}
              {discoveryNotice ? (
                <>
                  <ListRowSeparator inset="content" />
                  <View className="gap-2 px-4 py-3">
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="min-w-0 flex-1 flex-row items-center gap-2">
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 3.5,
                            backgroundColor: "#f59e0b",
                          }}
                        />
                        <Text
                          textRole="footnote"
                          numberOfLines={1}
                          className="text-foreground-muted"
                        >
                          {gt`Couldn’t reach your devices`}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-3">
                        {discoveryDetailText ? (
                          <Pressable
                            accessibilityRole="button"
                            hitSlop={6}
                            onPress={() => setErrorDetailsOpen((open) => !open)}
                          >
                            <Text textRole="label" className="text-foreground-muted">
                              {errorDetailsOpen ? gt`Hide` : gt`Details`}
                            </Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          accessibilityRole="button"
                          hitSlop={6}
                          disabled={retryBusy}
                          onPress={() => void handleRefresh()}
                          className={retryBusy ? "opacity-50" : "active:opacity-70"}
                        >
                          <Text textRole="label" className="font-t3-semibold text-foreground">
                            {gt`Retry`}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                    {errorDetailsOpen && discoveryDetailText ? (
                      <Text selectable textRole="caption" className="text-foreground-muted">
                        {discoveryDetailText}
                      </Text>
                    ) : null}
                  </View>
                </>
              ) : null}

              {/* The account's remote control is paused: said once here, with no button, because the phone cannot end it. */}
              {hasPausedComputer ? (
                <>
                  <ListRowSeparator inset="content" />
                  <View className="flex-row items-start gap-2 px-4 py-3">
                    <View
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 3.5,
                        marginTop: 5,
                        backgroundColor: "#f59e0b",
                      }}
                    />
                    <Text textRole="footnote" className="min-w-0 flex-1 text-foreground-muted">
                      {pausedDetail}
                    </Text>
                  </View>
                </>
              ) : null}

              <MobileConnectTrialNotice />
              {isSignedIn && (
                <SettingsRow
                  icon="person.crop.circle"
                  separated
                  label={gt`Manage or delete account`}
                  onPress={openAccount}
                />
              )}
              <SettingsRow
                icon="doc.text"
                separated
                label={gt`Privacy Policy`}
                fullScreenTarget="SettingsLegal"
              />
            </SettingsSection>

            {/* Stage 2 (0 computers) vs Stage 3 (Option A Bezier Tree) */}
            {listedComputers.length === 0 ? (
              <SettingsSection title={gt`My computers`}>
                {computers.length === 0 ? (
                  <View className="gap-1.5 p-4">
                    <Text textRole="body" className="font-t3-semibold text-foreground">
                      {gt`Next step: sign in on your computer`}
                    </Text>
                    <Text textRole="footnote" className="text-foreground-muted">
                      {gt`Open Bottega on your computer and sign in with ${{ email: signInAccount }}. It will appear here automatically.`}
                    </Text>
                  </View>
                ) : (
                  // Every computer of the account has remote control off: none can be used from here.
                  <View className="p-4">
                    <Text textRole="body" className="text-foreground">
                      {gt`On that computer, open Bottega, sign in, and turn remote control on.`}
                    </Text>
                  </View>
                )}
              </SettingsSection>
            ) : (
              <MobileComputerTreeCard
                computers={listedComputers}
                selectedId={selectedComputer?.environmentId ?? null}
                isDark={isDark}
                onSelect={(computer) => setSelectedEnvironmentId(computer.environmentId)}
              />
            )}
            {computers.length === 0 ? null : (
              <MobileConnectMoreSettings
                computers={computers}
                connectedComputerCount={onlineCount}
              />
            )}
          </>
        )}
      </ScrollView>

      {selectedComputer ? (
        <SelectedComputerSheetController
          key={selectedComputer.environmentId}
          computer={selectedComputer}
          otherComputers={computers}
          onClose={() => setSelectedEnvironmentId(null)}
          onToggleUse={handleToggleUse}
          onRetryComputer={handleRetryComputer}
          onSaveIdentity={handleSaveIdentity}
          onSignOutComputer={handleSignOutComputer}
          onSignOutAccount={handleSignOutAccount}
        />
      ) : null}
    </SettingsScreen>
  );
}

function MobileComputerTreeCard({
  computers,
  selectedId,
  isDark,
  onSelect,
}: {
  readonly computers: ReadonlyArray<MobileConnectComputer>;
  readonly selectedId: EnvironmentId | null;
  readonly isDark: boolean;
  readonly onSelect: (computer: MobileConnectComputer) => void;
}) {
  const messages = useMessages();
  const gt = useGT();
  const selfDevice = currentDevicePillInfo(gt);
  const [treeHeight, setTreeHeight] = useState(0);
  const [pillBottom, setPillBottom] = useState(32);
  const [rowCenters, setRowCenters] = useState<Readonly<Record<string, number>>>({});

  const emeraldColor = isDark ? "#00d492" : "#009966";
  const warningColor = isDark ? "#ffb900" : "#bb4d00";
  const warningHaloColor = isDark ? "rgba(255,185,0,0.28)" : "rgba(187,77,0,0.22)";
  const hollowDotColor = isDark ? "#a1a1a1" : "#6b6b6b";
  const mutedLineColor = isDark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)";
  const mutedDotColor = isDark ? "rgba(255,255,255,0.34)" : "rgba(0,0,0,0.28)";

  const handlePillLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setPillBottom(y + height);
  };

  const handleRowLayout = (id: EnvironmentId) => (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    const center = y + height / 2;
    setRowCenters((prev) => (prev[id] === center ? prev : { ...prev, [id]: center }));
  };

  const svgHeight = Math.max(treeHeight, 120);

  return (
    <SettingsSection
      title={gt`My computers`}
      footer={gt`Want to add another computer? On that computer, open Bottega, sign in, and turn remote control on.`}
    >
      <View className="p-4">
        <View
          className="relative gap-3"
          onLayout={(event) => setTreeHeight(event.nativeEvent.layout.height)}
        >
          {/* Smooth SVG bezier connectors from self pill to each computer tile */}
          <View
            pointerEvents="none"
            style={{ position: "absolute", left: 0, top: 0, width: 44, height: svgHeight }}
          >
            <Svg width={44} height={svgHeight} viewBox={`0 0 44 ${svgHeight}`}>
              {computers.map((computer, index) => {
                const cy = rowCenters[computer.environmentId] ?? pillBottom + 40 + index * 72;
                const prevComputer = index > 0 ? computers[index - 1] : null;
                const prevY =
                  prevComputer && rowCenters[prevComputer.environmentId] !== undefined
                    ? Math.max(pillBottom, rowCenters[prevComputer.environmentId]! - 10)
                    : pillBottom;
                const curveStartY = Math.max(prevY, cy - 12);
                const connector = resolveMobileConnectorLine({
                  environmentId: computer.environmentId,
                  status: computer.status,
                  connectRefusal:
                    computer.status === "remoteControlPaused" ? null : computer.connectRefusal,
                  selected: selectedId === computer.environmentId,
                  dimmed: selectedId !== null && selectedId !== computer.environmentId,
                });
                const d = `M 18 ${prevY} L 18 ${curveStartY} C 18 ${cy - 2}, 23 ${cy}, ${connector.endX} ${cy}`;

                return (
                  <Path
                    key={connector.key}
                    d={d}
                    fill="none"
                    stroke={
                      connector.tone === "active"
                        ? emeraldColor
                        : connector.tone === "warning"
                          ? warningColor
                          : mutedLineColor
                    }
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity={connector.strokeOpacity}
                    strokeWidth={connector.strokeWidth}
                    strokeDasharray={connector.strokeDasharray}
                  />
                );
              })}
              {computers.map((computer, index) => {
                if (computer.status !== "online") return null;
                const cy = rowCenters[computer.environmentId] ?? pillBottom + 40 + index * 72;
                return (
                  <Polygon
                    key={`arrow-${computer.environmentId}`}
                    points={`32,${cy - 3.5} 38,${cy} 32,${cy + 3.5}`}
                    fill={emeraldColor}
                    opacity={
                      selectedId !== null && selectedId !== computer.environmentId
                        ? CONNECT_DIMMED_LINE_OPACITY
                        : 1
                    }
                  />
                );
              })}
            </Svg>
          </View>

          {/* Self device solid inverted pill */}
          <View
            onLayout={handlePillLayout}
            className="self-start flex-row items-center gap-1.5 rounded-full bg-foreground px-3.5 py-1.5"
          >
            <SymbolView
              name={selfDevice.icon}
              size={14}
              tintColorClassName="accent-screen"
              type="monochrome"
            />
            <Text textRole="label" className="font-t3-semibold text-screen">
              {selfDevice.label}
            </Text>
          </View>

          {/* Computer tiles */}
          {computers.map((computer) => {
            const isSelected = selectedId === computer.environmentId;
            const isConnecting =
              computer.status === "connecting" ||
              computer.status === "reconnecting" ||
              computer.status === "authorization" ||
              computer.status === "syncing";
            const isPaused = computer.status === "remoteControlPaused";
            // A pause is the answer about the computer; an earlier refusal adds nothing to it.
            const isRefused = computer.connectRefusal != null && !isPaused;
            const statusText =
              (isPaused
                ? null
                : connectionRecoveryText(
                    computer.environment?.connection.lastKnown ?? computer.environment?.connection,
                    messages,
                  )) ??
              (computer.status === "online"
                ? gt`Online · Ready`
                : computer.status === "reconnecting"
                  ? gt`Reconnecting…`
                  : computer.status === "connecting"
                    ? gt`Connecting…`
                    : computer.status === "incompatible"
                      ? gt`Update required`
                      : computer.status === "disconnected"
                        ? gt`Disconnected`
                        : isPaused
                          ? gt({ context: "connection status" })`Remote control paused`
                          : computer.connectRefusal === "signed_out"
                            ? gt`Sign in again`
                            : computer.connectRefusal === "disconnected"
                              ? gt`Disconnected on computer`
                              : gt`Offline`);
            return (
              <Pressable
                key={computer.environmentId}
                accessibilityRole="button"
                accessibilityLabel={gt`${{ computer: computer.name }}, ${{ status: statusText }}`}
                onLayout={handleRowLayout(computer.environmentId)}
                onPress={() => onSelect(computer)}
                style={{
                  borderRadius: SETTINGS_NESTED_RADIUS,
                  opacity: computer.status === "online" || isConnecting || isRefused ? 1 : 0.65,
                }}
                className={
                  isSelected
                    ? "ml-[40px] flex-row items-center gap-3 border border-foreground/35 border-continuous bg-card px-3.5 py-3 active:opacity-75"
                    : "ml-[40px] flex-row items-center gap-3 border border-border-subtle border-continuous bg-card px-3.5 py-3 active:opacity-75"
                }
              >
                <View className="size-6 items-center justify-center">
                  <EnvironmentMachineSymbol
                    kind={computer.icon}
                    size={22}
                    tintColorClassName="accent-icon"
                  />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text
                    textRole="body"
                    numberOfLines={1}
                    className="font-t3-medium text-foreground"
                  >
                    {computer.name}
                  </Text>
                  <View className="flex-row items-center gap-1.5">
                    {isOfflineLikeAvailability(computer.status) && !isRefused ? (
                      <View
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 3.5,
                          borderWidth: 1.5,
                          borderColor: hollowDotColor,
                        }}
                      />
                    ) : isConnecting ? (
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: warningHaloColor,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <View
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 3,
                            backgroundColor: warningColor,
                          }}
                        />
                      </View>
                    ) : (
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor:
                            computer.status === "online"
                              ? emeraldColor
                              : computer.status === "incompatible" || isRefused
                                ? warningColor
                                : mutedDotColor,
                        }}
                      />
                    )}
                    <Text
                      textRole="footnote"
                      numberOfLines={1}
                      className={
                        isConnecting || isRefused
                          ? "text-warning-foreground"
                          : "text-foreground-muted"
                      }
                    >
                      {statusText}
                    </Text>
                  </View>
                </View>
                <SymbolView
                  name="chevron.right"
                  size={16}
                  tintColorClassName="accent-chevron"
                  type="monochrome"
                  weight="semibold"
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    </SettingsSection>
  );
}

function SelectedComputerSheetController({
  computer,
  otherComputers,
  onClose,
  onToggleUse,
  onRetryComputer,
  onSaveIdentity,
  onSignOutComputer,
  onSignOutAccount,
}: {
  readonly computer: MobileConnectComputer;
  readonly otherComputers: ReadonlyArray<MobileConnectComputer>;
  readonly onClose: () => void;
  readonly onToggleUse: (computer: MobileConnectComputer, nextEnabled: boolean) => Promise<void>;
  readonly onRetryComputer: (computer: MobileConnectComputer) => Promise<void>;
  readonly onSaveIdentity: (
    computer: MobileConnectComputer,
    patch: { readonly name: string; readonly icon: EnvironmentMachineKind },
  ) => Promise<void>;
  readonly onSignOutComputer: (computer: MobileConnectComputer) => Promise<boolean>;
  readonly onSignOutAccount: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const config = useAtomValue(serverEnvironment.configValueAtom(computer.environmentId));
  const updateState = useAtomValue(serverEnvironment.updateStateAtom(computer.environmentId));
  const updateServer = useAtomCommand(serverEnvironment.updateServer, { reportFailure: false });
  const [releaseCheck, checkRelease] = useAtom(
    environmentReleaseCheckAtom(computer.environmentId),
    { mode: "promiseExit" },
  );
  const [updating, setUpdating] = useState(false);

  const serverVersion = config?.environment.serverVersion ?? null;
  const capabilities = config?.environment.capabilities;
  const updatesDenied = Boolean(managedUpdatesDenial(config?.managedPolicy, messages));
  const canUpdate =
    computer.online &&
    serverVersion !== null &&
    capabilities !== undefined &&
    !updatesDenied &&
    supportsEnvironmentUpdate(capabilities);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- triggers a one-shot release check for the selected computer when its sheet opens
  useEffect(() => {
    if (!canUpdate || !serverVersion) return;
    void checkRelease(async () => serverVersion);
  }, [canUpdate, checkRelease, serverVersion]);

  const release = releaseCheckValue(releaseCheck);
  const updateVersion =
    canUpdate && release && release.fromVersion === serverVersion ? release.targetVersion : null;

  const handleRunUpdate = async (target: MobileConnectComputer) => {
    if (!updateVersion || updating) return;
    setUpdating(true);
    const result = await updateServer({
      environmentId: target.environmentId,
      input: { targetVersion: updateVersion },
    });
    setUpdating(false);
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      Dialog.alert(
        gt`Could not install update`,
        cause instanceof Error ? cause.message : gt`Try again in a moment.`,
      );
    }
  };

  return (
    <MobileConnectComputerSheet
      computer={computer}
      otherComputers={otherComputers}
      updateVersion={updateVersion}
      updating={updating || updateState.status === "running"}
      onClose={onClose}
      onToggleUse={onToggleUse}
      onRetryComputer={onRetryComputer}
      onSaveIdentity={onSaveIdentity}
      onRunUpdate={handleRunUpdate}
      onSignOutComputer={onSignOutComputer}
      onSignOutAccount={onSignOutAccount}
    />
  );
}
